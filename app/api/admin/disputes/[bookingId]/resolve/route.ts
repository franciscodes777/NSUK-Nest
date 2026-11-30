import { NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { FieldValue } from "firebase-admin/firestore";

import { auth } from "@/auth";
import { adminDb } from "@/lib/firebaseAdmin";
import {
  paylukRequest,
  resolvePaylukDispute,
  syncBookingFromEscrow,
} from "@/lib/payluk";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type ResolutionStatus = "COMPLETED" | "REFUNDED";

type BookingData = {
  paylukEscrowId?: string;
  paylukSellerCustomerId?: string;
  disputeResolution?: {
    status?: string;
    resolution?: string;
    lockId?: string;
  };
};

type PaylukDispute = {
  id?: string;
  status?: string;
  state?: string;
  amount?: number;
  [key: string]: unknown;
};

function normalize(value?: string) {
  return (value || "").trim().toUpperCase();
}

async function getPaylukDispute(
  escrowId: string,
  sellerCustomerId: string
) {
  return paylukRequest<PaylukDispute>(
    `/v1/escrow/dispute/get/${encodeURIComponent(escrowId)}`,
    {
      headers: {
        "customer-id": sellerCustomerId,
      },
    }
  );
}

async function saveResolutionFailure(
  bookingRef: FirebaseFirestore.DocumentReference,
  lockId: string,
  status: "failed" | "verification_required",
  message: string
) {
  await adminDb.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(bookingRef);

    if (!snapshot.exists) return;

    const booking = snapshot.data() as BookingData;
    const currentResolution = booking.disputeResolution;

    if (
      currentResolution?.lockId === lockId &&
      ["processing", "finalizing"].includes(
        currentResolution.status || ""
      )
    ) {
      transaction.update(bookingRef, {
        "disputeResolution.status": status,
        "disputeResolution.message": message,
        "disputeResolution.updatedAt": FieldValue.serverTimestamp(),
      });
    }
  });
}

async function completeResolution(
  bookingRef: FirebaseFirestore.DocumentReference,
  escrowId: string,
  verifiedDispute: PaylukDispute,
  resolutionStatus: ResolutionStatus,
  reason: string,
  adminEmail: string,
  lockId: string
) {
  const actualStatus = normalize(verifiedDispute.status);

  if (actualStatus !== resolutionStatus) {
    throw new Error(
      "Payluk has not confirmed the requested resolution. Check the dispute status before trying again."
    );
  }

  // First verify ownership of the resolution lock.
  // Mark it as finalizing before synchronizing the booking.
  await adminDb.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(bookingRef);

    if (!snapshot.exists) {
      throw new Error("The booking no longer exists.");
    }

    const booking = snapshot.data() as BookingData;
    const currentResolution = booking.disputeResolution;

    if (currentResolution?.lockId !== lockId) {
      throw new Error(
        "The resolution lock has changed. Please refresh the dispute page."
      );
    }

    if (currentResolution.status !== "processing") {
      throw new Error(
        "This resolution is no longer in the processing state."
      );
    }

    transaction.update(bookingRef, {
      "disputeResolution.status": "finalizing",
      "disputeResolution.updatedAt": FieldValue.serverTimestamp(),
    });
  });

  // Synchronize only after confirming this request owns the lock.
  await syncBookingFromEscrow(bookingRef, verifiedDispute);

  const auditRef = adminDb.collection("adminDisputeAudits").doc();

  // Verify lock ownership again before recording completion.
  await adminDb.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(bookingRef);

    if (!snapshot.exists) {
      throw new Error("The booking no longer exists.");
    }

    const booking = snapshot.data() as BookingData;
    const currentResolution = booking.disputeResolution;

    if (
      currentResolution?.lockId !== lockId ||
      currentResolution.status !== "finalizing"
    ) {
      throw new Error(
        "The resolution lock has changed. The final result requires verification."
      );
    }

    transaction.update(bookingRef, {
      disputeResolution: {
        status: "completed",
        resolution: resolutionStatus,
        reason,
        adminEmail,
        escrowId,
        lockId,
        confirmedPaylukStatus: actualStatus,
        completedAt: FieldValue.serverTimestamp(),
      },
      updatedAt: FieldValue.serverTimestamp(),
    });

    transaction.set(auditRef, {
      bookingId: bookingRef.id,
      escrowId,
      resolution: resolutionStatus,
      reason,
      adminEmail,
      paylukStatus: actualStatus,
      createdAt: FieldValue.serverTimestamp(),
    });
  });
}

export async function POST(
  request: Request,
  context: { params: Promise<{ bookingId: string }> }
) {
  let bookingRef: FirebaseFirestore.DocumentReference | null = null;
  let lockId: string | null = null;
  let resolutionAttempted = false;

  try {
    const session = await auth();

    if (!session?.user?.email) {
      return NextResponse.json(
        { error: "Please sign in to continue." },
        { status: 401 }
      );
    }

    if (session.user.role !== "admin") {
      return NextResponse.json(
        { error: "Only administrators can resolve disputes." },
        { status: 403 }
      );
    }

    const { bookingId } = await context.params;

    if (!bookingId?.trim()) {
      return NextResponse.json(
        { error: "A booking ID is required." },
        { status: 400 }
      );
    }

    const body = (await request.json().catch(() => null)) as
      | {
          status?: ResolutionStatus;
          reason?: string;
          confirmed?: boolean;
        }
      | null;

    const resolutionStatus = body?.status;
    const reason = body?.reason?.trim();

    if (
      resolutionStatus !== "COMPLETED" &&
      resolutionStatus !== "REFUNDED"
    ) {
      return NextResponse.json(
        { error: "Invalid dispute resolution." },
        { status: 400 }
      );
    }

    if (!body?.confirmed) {
      return NextResponse.json(
        { error: "You must confirm the resolution." },
        { status: 400 }
      );
    }

    if (!reason || reason.length < 5 || reason.length > 1000) {
      return NextResponse.json(
        {
          error:
            "Enter a resolution reason between 5 and 1000 characters.",
        },
        { status: 400 }
      );
    }

    bookingRef = adminDb.collection("bookings").doc(bookingId);

    const bookingSnapshot = await bookingRef.get();

    if (!bookingSnapshot.exists) {
      return NextResponse.json(
        { error: "Booking not found." },
        { status: 404 }
      );
    }

    const booking = bookingSnapshot.data() as BookingData;
    const escrowId = booking.paylukEscrowId;
    const sellerCustomerId = booking.paylukSellerCustomerId;

    if (!escrowId || !sellerCustomerId) {
      return NextResponse.json(
        {
          error:
            "This booking is missing its Payluk escrow or seller customer information.",
        },
        { status: 400 }
      );
    }

    lockId = randomUUID();

    await adminDb.runTransaction(async (transaction) => {
      const snapshot = await transaction.get(bookingRef!);

      if (!snapshot.exists) {
        throw new Error("Booking not found.");
      }

      const currentBooking = snapshot.data() as BookingData;
      const currentResolution = currentBooking.disputeResolution;

      if (
        currentResolution?.status === "processing" ||
        currentResolution?.status === "finalizing" ||
        currentResolution?.status === "verification_required"
      ) {
        throw new Error(
          "A resolution is already processing or awaiting verification. Do not submit another resolution."
        );
      }

      if (currentResolution?.status === "completed") {
        throw new Error(
          "This booking's dispute has already been resolved."
        );
      }

      transaction.update(bookingRef!, {
        disputeResolution: {
          status: "processing",
          resolution: resolutionStatus,
          reason,
          adminEmail: session.user.email,
          lockId,
          startedAt: FieldValue.serverTimestamp(),
        },
      });
    });

    // Confirm the latest dispute status directly with Payluk.
    const currentDispute = await getPaylukDispute(
      escrowId,
      sellerCustomerId
    );

    const currentStatus = normalize(currentDispute.status);
    const currentState = normalize(currentDispute.state);

    if (
      !["DISPUTED", "INVESTIGATING"].includes(currentStatus) ||
      currentState !== "OPENED"
    ) {
      await saveResolutionFailure(
        bookingRef,
        lockId,
        "failed",
        "Payluk did not report an active, open dispute."
      );

      return NextResponse.json(
        {
          error:
            "This escrow is not currently an open dispute. No resolution was submitted.",
          paylukStatus: currentStatus,
          paylukState: currentState,
        },
        { status: 409 }
      );
    }

    // From this point, Payluk may receive a money-moving request.
    resolutionAttempted = true;

    await resolvePaylukDispute(escrowId, {
      resolution: reason,
      status: resolutionStatus,
    });

    // Re-fetch Payluk's authoritative status after resolution.
    const verifiedDispute = await getPaylukDispute(
      escrowId,
      sellerCustomerId
    );

    await completeResolution(
      bookingRef,
      escrowId,
      verifiedDispute,
      resolutionStatus,
      reason,
      session.user.email,
      lockId
    );

    return NextResponse.json({
      success: true,
      message:
        resolutionStatus === "COMPLETED"
          ? "Payluk confirmed the release to the seller."
          : "Payluk confirmed the refund to the student.",
      status: resolutionStatus,
    });
  } catch (error) {
    console.error("Admin Payluk dispute resolution error:", error);

    const message =
      error instanceof Error
        ? error.message
        : "Unable to resolve this dispute.";

    if (bookingRef && lockId) {
      if (resolutionAttempted) {
        // A timeout may happen after Payluk has already processed the request.
        // Keep the lock until the Payluk status can be checked.
        await saveResolutionFailure(
          bookingRef,
          lockId,
          "verification_required",
          "The resolution request may have reached Payluk, but its final status could not be verified. Check Payluk before attempting anything again."
        ).catch((lockError) => {
          console.error(
            "Could not update dispute verification lock:",
            lockError
          );
        });
      } else {
        await saveResolutionFailure(
          bookingRef,
          lockId,
          "failed",
          message
        ).catch((lockError) => {
          console.error(
            "Could not release dispute processing lock:",
            lockError
          );
        });
      }
    }

    return NextResponse.json(
      {
        error: resolutionAttempted
          ? "The result could not be verified. Do not submit another resolution until the Payluk dispute status has been checked."
          : message,
      },
      { status: resolutionAttempted ? 503 : 500 }
    );
  }
}