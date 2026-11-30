import { randomUUID } from "node:crypto";
import {
  FieldValue,
  type DocumentReference,
} from "firebase-admin/firestore";
import { NextResponse } from "next/server";

import { auth } from "@/auth";
import { adminDb } from "@/lib/firebaseAdmin";
import {
  submitPaylukDispute,
  verifyPaylukEscrow,
} from "@/lib/payluk-disputes";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_FILE_SIZE = 5 * 1024 * 1024;

const ALLOWED_FILE_TYPES = [
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/webp",
];

type RouteContext = {
  params: Promise<{
    bookingId: string;
  }>;
};

type BookingData = {
  studentEmail?: string;
  paymentProvider?: string;
  paymentStatus?: string;
  status?: string;
  bookingStatus?: string;

  paylukEscrowId?: string;
  paylukPaymentToken?: string;
  paylukBuyerCustomerId?: string;

  disputeSubmissionStatus?: string;
  disputeSubmissionId?: string;
};

type VerifiedDisputeEscrow = {
  id?: string;
  paymentToken?: string;
  status?: string;
  state?: string;
  isSeller?: boolean;
  paidAt?: string | number | null;
  paymentDetails?: {
    status?: string;
  } | null;
  dispute?: unknown;
};

function errorResponse(
  message: string,
  status: number
) {
  return NextResponse.json(
    {
      success: false,
      error: message,
    },
    { status }
  );
}

function normalize(value?: string) {
  return (value || "").trim().toUpperCase();
}

/**
 * Checks whether Payluk reports an existing dispute.
 */
function hasConfirmedDispute(
  escrow: VerifiedDisputeEscrow
): boolean {
  const status = normalize(escrow.status);

  if (status === "DISPUTED") {
    return true;
  }

  const dispute = escrow.dispute;

  if (Array.isArray(dispute)) {
    return dispute.length > 0;
  }

  if (
    dispute !== null &&
    typeof dispute === "object"
  ) {
    return true;
  }

  return false;
}

/**
 * READ-ONLY VERIFICATION
 *
 * Checks an existing booking and verifies its escrow
 * directly with Payluk.
 *
 * This handler NEVER submits a dispute or moves funds.
 */
export async function GET(
  _request: Request,
  context: RouteContext
) {
  try {
    // 1. Authenticate student

    const session = await auth();

    if (!session?.user?.email) {
      return errorResponse(
        "You must be logged in to verify this booking.",
        401
      );
    }

    if (session.user.role !== "student") {
      return errorResponse(
        "Only students can verify their accommodation bookings.",
        403
      );
    }

    const studentEmail = session.user.email
      .trim()
      .toLowerCase();

    // 2. Get booking ID

    const { bookingId } = await context.params;

    if (!bookingId?.trim()) {
      return errorResponse(
        "A valid booking reference is required.",
        400
      );
    }

    const bookingRef = adminDb
      .collection("bookings")
      .doc(bookingId);

    const bookingSnapshot = await bookingRef.get();

    if (!bookingSnapshot.exists) {
      return errorResponse(
        "The requested booking could not be found.",
        404
      );
    }

    const booking =
      bookingSnapshot.data() as BookingData;

    // 3. Verify ownership

    const bookingStudentEmail = String(
      booking.studentEmail || ""
    )
      .trim()
      .toLowerCase();

    if (bookingStudentEmail !== studentEmail) {
      return errorResponse(
        "You are not authorized to access this booking.",
        403
      );
    }

    // 4. Verify Payluk information

    if (
      String(booking.paymentProvider || "")
        .trim()
        .toLowerCase() !== "payluk"
    ) {
      return errorResponse(
        "This booking was not created through Payluk.",
        400
      );
    }

    const paymentToken = String(
      booking.paylukPaymentToken || ""
    ).trim();

    const escrowId = String(
      booking.paylukEscrowId || ""
    ).trim();

    const buyerCustomerId = String(
      booking.paylukBuyerCustomerId || ""
    ).trim();

    if (
      !paymentToken ||
      !escrowId ||
      !buyerCustomerId
    ) {
      return errorResponse(
        "The Payluk escrow information for this booking is incomplete.",
        400
      );
    }

    // 5. Verify escrow directly with Payluk

    const verifiedEscrow =
      await verifyPaylukEscrow(paymentToken);

    const verifiedEscrowId = String(
      verifiedEscrow.id || ""
    ).trim();

    const verifiedPaymentToken = String(
      verifiedEscrow.paymentToken || ""
    ).trim();

    const escrowStatus = normalize(
      verifiedEscrow.status
    );

    const escrowState = normalize(
      verifiedEscrow.state
    );

    const paymentDetailsStatus = String(
      verifiedEscrow.paymentDetails?.status || ""
    ).toLowerCase();

    const isFunded =
      Boolean(verifiedEscrow.paidAt) ||
      paymentDetailsStatus === "success";

    const isBuyer =
      verifiedEscrow.isSeller === false;

    const escrowMatches =
      verifiedEscrowId === escrowId &&
      (
        !verifiedPaymentToken ||
        verifiedPaymentToken === paymentToken
      );

    const disputeExists =
      hasConfirmedDispute(verifiedEscrow);

    // 6. Check local booking status

    const bookingStatus = String(
      booking.status ||
      booking.bookingStatus ||
      ""
    ).toLowerCase();

    const paymentStatus = String(
      booking.paymentStatus || ""
    ).toLowerCase();

    const bookingPaid =
      paymentStatus === "paid";

    const bookingAlreadyRefunded =
      bookingStatus === "refunded" ||
      paymentStatus === "refunded" ||
      paymentStatus === "partially_refunded";

    const bookingAlreadyReleased =
      bookingStatus === "completed" ||
      paymentStatus === "completed" ||
      paymentStatus === "released";

    const bookingAlreadyDisputed =
      bookingStatus === "disputed" ||
      paymentStatus === "disputed" ||
      disputeExists;

    const submissionStatus = String(
      booking.disputeSubmissionStatus || ""
    ).toLowerCase();

    const submissionBlocked = [
      "submitting",
      "submitted",
      "needs_review",
    ].includes(submissionStatus);

    // 7. Determine eligibility

    const escrowOpen =
      escrowStatus === "ONGOING" &&
      escrowState === "OPENED";

    const eligible =
      escrowMatches &&
      isBuyer &&
      isFunded &&
      escrowOpen &&
      !bookingAlreadyRefunded &&
      !bookingAlreadyReleased &&
      !bookingAlreadyDisputed &&
      !submissionBlocked &&
      bookingPaid;

    // 8. Return safe diagnostic information

    return NextResponse.json({
      success: true,

      verification: {
        eligible,

        escrowMatches,
        isBuyer,
        isFunded,
        escrowOpen,

        bookingPaid,
        disputeExists,

        bookingAlreadyRefunded,
        bookingAlreadyReleased,
        bookingAlreadyDisputed,

        submissionBlocked,
      },

      payluk: {
        status: escrowStatus || null,
        state: escrowState || null,
        paymentStatus:
          paymentDetailsStatus || null,
      },

      booking: {
        paymentStatus,
        bookingStatus,
        disputeSubmissionStatus:
          submissionStatus || null,
      },

      message: eligible
        ? "The existing Payluk escrow passed the read-only dispute eligibility checks."
        : "The escrow was verified, but one or more conditions prevent dispute submission.",
    });

  } catch (error) {
    console.error(
      "[NSUK Nest] Read-only Payluk dispute verification failed.",
      error
    );

    return errorResponse(
      "Unable to verify the Payluk escrow. Please try again later.",
      502
    );
  }
}

/**
 * Marks an uncertain submission for manual verification.
 */
async function markSubmissionNeedsReview(
  bookingRef: DocumentReference,
  submissionId: string,
  message: string
) {
  await adminDb.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(bookingRef);

    if (!snapshot.exists) {
      return;
    }

    const booking = snapshot.data() as BookingData;

    if (
      booking.disputeSubmissionId !== submissionId
    ) {
      return;
    }

    transaction.update(bookingRef, {
      disputeSubmissionStatus: "needs_review",
      disputeSubmissionReviewMessage: message,
      disputeSubmissionReviewAt:
        FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });
  });
}

/**
 * Records a confirmed Payluk dispute in NSUK Nest.
 */
async function synchronizeConfirmedDispute(
  bookingRef: DocumentReference,
  submissionId: string,
  message: string
) {
  await adminDb.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(bookingRef);

    if (!snapshot.exists) {
      throw new Error(
        "BOOKING_NOT_FOUND_AFTER_SUBMISSION"
      );
    }

    const booking = snapshot.data() as BookingData;

    if (
      booking.disputeSubmissionId !== submissionId
    ) {
      throw new Error(
        "DISPUTE_SUBMISSION_LOCK_CHANGED"
      );
    }

    transaction.update(bookingRef, {
      disputeSubmissionStatus: "submitted",
      disputeSubmissionId: FieldValue.delete(),

      disputeSubmissionReviewMessage:
        FieldValue.delete(),

      disputeMessage: message,
      disputedAt: FieldValue.serverTimestamp(),

      status: "disputed",
      bookingStatus: "disputed",
      paymentStatus: "paid",

      paylukStatus: "DISPUTED",
      paylukState: "OPENED",

      contactUnlocked: false,

      updatedAt: FieldValue.serverTimestamp(),
    });
  });
}

export async function POST(
  request: Request,
  context: RouteContext
) {
  let bookingRef: DocumentReference | null = null;

  let submissionId = "";
  let paymentToken = "";
  let disputeMessage = "";

  let submissionReserved = false;
  let submissionAttempted = false;

  try {
    // 1. Authenticate student

    const session = await auth();

    if (!session?.user?.email) {
      return errorResponse(
        "You must be logged in to submit a dispute.",
        401
      );
    }

    if (session.user.role !== "student") {
      return errorResponse(
        "Only students can submit accommodation disputes.",
        403
      );
    }

    const studentEmail = session.user.email
      .trim()
      .toLowerCase();

    // 2. Get booking ID

    const { bookingId } = await context.params;

    if (!bookingId?.trim()) {
      return errorResponse(
        "A valid booking reference is required.",
        400
      );
    }

    bookingRef = adminDb
      .collection("bookings")
      .doc(bookingId);

    // 3. Validate submitted form

    const formData = await request.formData();

    disputeMessage = String(
      formData.get("message") || ""
    ).trim();

    const uploadedFile = formData.get("file");

    if (disputeMessage.length < 10) {
      return errorResponse(
        "Please explain your dispute using at least 10 characters.",
        400
      );
    }

    if (disputeMessage.length > 3000) {
      return errorResponse(
        "Your dispute explanation cannot exceed 3000 characters.",
        400
      );
    }

    let evidenceFile: File | null = null;

    if (uploadedFile instanceof File) {
      if (uploadedFile.size > MAX_FILE_SIZE) {
        return errorResponse(
          "Evidence files cannot exceed 5 MB.",
          400
        );
      }

      if (
        uploadedFile.size > 0 &&
        !ALLOWED_FILE_TYPES.includes(
          uploadedFile.type
        )
      ) {
        return errorResponse(
          "Only PDF, JPG, PNG and WEBP evidence files are accepted.",
          400
        );
      }

      if (uploadedFile.size > 0) {
        evidenceFile = uploadedFile;
      }
    } else if (uploadedFile !== null) {
      return errorResponse(
        "Invalid evidence attachment.",
        400
      );
    }

    // 4. Verify booking ownership

    const bookingSnapshot = await bookingRef.get();

    if (!bookingSnapshot.exists) {
      return errorResponse(
        "The requested booking could not be found.",
        404
      );
    }

    const booking =
      bookingSnapshot.data() as BookingData;

    const bookingStudentEmail = String(
      booking.studentEmail || ""
    )
      .trim()
      .toLowerCase();

    if (bookingStudentEmail !== studentEmail) {
      return errorResponse(
        "You are not authorized to dispute this booking.",
        403
      );
    }

    // 5. Validate Payluk information

    const paymentProvider = String(
      booking.paymentProvider || ""
    ).toLowerCase();

    if (paymentProvider !== "payluk") {
      return errorResponse(
        "This booking was not created through Payluk.",
        400
      );
    }

    paymentToken = String(
      booking.paylukPaymentToken || ""
    ).trim();

    const escrowId = String(
      booking.paylukEscrowId || ""
    ).trim();

    const buyerCustomerId = String(
      booking.paylukBuyerCustomerId || ""
    ).trim();

    if (
      !paymentToken ||
      !escrowId ||
      !buyerCustomerId
    ) {
      return errorResponse(
        "The Payluk escrow information for this booking is incomplete.",
        400
      );
    }

    // 6. Prevent invalid booking states

    const bookingStatus = String(
      booking.status ||
      booking.bookingStatus ||
      ""
    ).toLowerCase();

    const paymentStatus = String(
      booking.paymentStatus || ""
    ).toLowerCase();

    if (
      bookingStatus === "refunded" ||
      paymentStatus === "refunded" ||
      paymentStatus === "partially_refunded"
    ) {
      return errorResponse(
        "This booking has already been refunded or partially refunded.",
        409
      );
    }

    if (
      bookingStatus === "completed" ||
      paymentStatus === "released" ||
      paymentStatus === "completed"
    ) {
      return errorResponse(
        "This booking has already been completed or released.",
        409
      );
    }

    if (
      bookingStatus === "disputed" ||
      paymentStatus === "disputed" ||
      booking.disputeSubmissionStatus === "submitted"
    ) {
      return errorResponse(
        "A dispute has already been submitted for this booking.",
        409
      );
    }

    if (
      booking.disputeSubmissionStatus === "submitting" ||
      booking.disputeSubmissionStatus === "needs_review"
    ) {
      return errorResponse(
        "A previous dispute submission is still being processed or requires verification. Contact support before trying again.",
        409
      );
    }

    // 7. Verify escrow directly with Payluk

    const verifiedEscrow =
      await verifyPaylukEscrow(paymentToken);

    const verifiedEscrowId = String(
      verifiedEscrow.id || ""
    ).trim();

    const verifiedPaymentToken = String(
      verifiedEscrow.paymentToken || ""
    ).trim();

    const escrowStatus = normalize(
      verifiedEscrow.status
    );

    const escrowState = normalize(
      verifiedEscrow.state
    );

    const paymentDetailsStatus = String(
      verifiedEscrow.paymentDetails?.status || ""
    ).toLowerCase();

    const isFunded =
      Boolean(verifiedEscrow.paidAt) ||
      paymentDetailsStatus === "success";

    if (
      verifiedEscrowId !== escrowId ||
      (
        verifiedPaymentToken &&
        verifiedPaymentToken !== paymentToken
      )
    ) {
      return errorResponse(
        "The Payluk escrow verification did not match this booking.",
        409
      );
    }

    if (verifiedEscrow.isSeller !== false) {
      return errorResponse(
        "Payluk could not verify this account as the escrow buyer.",
        403
      );
    }

    if (!isFunded) {
      return errorResponse(
        "This escrow has not been confirmed as funded. Complete payment before submitting a dispute.",
        409
      );
    }

    if (
      escrowStatus !== "ONGOING" ||
      escrowState !== "OPENED"
    ) {
      return errorResponse(
        "This escrow is not currently in a state that accepts buyer disputes.",
        409
      );
    }

    if (
      Array.isArray(verifiedEscrow.dispute) &&
      verifiedEscrow.dispute.length > 0
    ) {
      return errorResponse(
        "A dispute already exists on this Payluk escrow.",
        409
      );
    }

    if (
      verifiedEscrow.dispute !== null &&
      verifiedEscrow.dispute !== undefined &&
      !Array.isArray(verifiedEscrow.dispute)
    ) {
      return errorResponse(
        "Payluk returned an unexpected dispute record. Please contact support.",
        409
      );
    }

    // 8. Reserve dispute submission in Firestore

    submissionId = randomUUID();

    await adminDb.runTransaction(
      async (transaction) => {
        const currentSnapshot =
          await transaction.get(bookingRef!);

        if (!currentSnapshot.exists) {
          throw new Error("BOOKING_NOT_FOUND");
        }

        const current =
          currentSnapshot.data() as BookingData;

        const currentEmail = String(
          current.studentEmail || ""
        )
          .trim()
          .toLowerCase();

        if (currentEmail !== studentEmail) {
          throw new Error(
            "BOOKING_OWNERSHIP_CHANGED"
          );
        }

        if (
          current.disputeSubmissionStatus === "submitted" ||
          String(current.status || "").toLowerCase() ===
            "disputed"
        ) {
          throw new Error(
            "DISPUTE_ALREADY_SUBMITTED"
          );
        }

        if (
          current.disputeSubmissionStatus === "submitting" ||
          current.disputeSubmissionStatus === "needs_review"
        ) {
          throw new Error(
            "DISPUTE_SUBMISSION_IN_PROGRESS"
          );
        }

        const currentPaymentStatus = String(
          current.paymentStatus || ""
        ).toLowerCase();

        if (
          currentPaymentStatus === "refunded" ||
          currentPaymentStatus === "partially_refunded" ||
          currentPaymentStatus === "released" ||
          currentPaymentStatus === "completed"
        ) {
          throw new Error(
            "BOOKING_NO_LONGER_DISPUTABLE"
          );
        }

        if (
          String(current.paylukPaymentToken || "").trim() !==
            paymentToken ||
          String(current.paylukBuyerCustomerId || "").trim() !==
            buyerCustomerId ||
          String(current.paylukEscrowId || "").trim() !==
            escrowId
        ) {
          throw new Error(
            "BOOKING_PAYLUK_DETAILS_CHANGED"
          );
        }

        transaction.update(bookingRef!, {
          disputeSubmissionStatus: "submitting",
          disputeSubmissionId: submissionId,
          disputeSubmissionStartedAt:
            FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        });
      }
    );

    submissionReserved = true;

    // 9. Submit dispute to Payluk

    submissionAttempted = true;

    const paylukResponse = await submitPaylukDispute(
      paymentToken,
      buyerCustomerId,
      disputeMessage,
      evidenceFile
    );

    // 10. Confirm Payluk accepted the dispute

    const returnedStatus = normalize(
      paylukResponse.status
    );

    if (returnedStatus !== "DISPUTED") {
      console.error(
        "[NSUK Nest] Payluk returned an unexpected dispute submission status.",
        {
          returnedStatus: returnedStatus || "UNKNOWN",
        }
      );

      await markSubmissionNeedsReview(
        bookingRef,
        submissionId,
        "Payluk returned an unexpected status. Verify the escrow before retrying."
      );

      return errorResponse(
        "Payluk received the dispute request, but its final status could not be confirmed. Please contact support before trying again.",
        502
      );
    }

    // 11. Update booking after Payluk confirmation

    await synchronizeConfirmedDispute(
      bookingRef,
      submissionId,
      disputeMessage
    );

    return NextResponse.json({
      success: true,
      message:
        "Your dispute has been successfully submitted to Payluk.",
    });

  } catch (error) {
    console.error(
      "[NSUK Nest] Student dispute submission failed.",
      error
    );

    const errorMessage =
      error instanceof Error
        ? error.message
        : "";

    // 12. Handle uncertain Payluk submission

    if (
      submissionAttempted &&
      bookingRef &&
      submissionId
    ) {
      try {
        const verifiedAfterError =
          await verifyPaylukEscrow(paymentToken);

        const verifiedStatus = normalize(
          verifiedAfterError.status
        );

        if (
          hasConfirmedDispute(
            verifiedAfterError as VerifiedDisputeEscrow
          )
        ) {
          await synchronizeConfirmedDispute(
            bookingRef,
            submissionId,
            disputeMessage
          );

          return NextResponse.json({
            success: true,
            message:
              "Payluk confirmed your dispute. Your booking has been updated.",
          });
        }

        await markSubmissionNeedsReview(
          bookingRef,
          submissionId,
          `The submission response was uncertain. Payluk currently reports ${verifiedStatus || "an unknown status"}. Manual verification is required before another attempt.`
        );

      } catch (verificationError) {
        console.error(
          "[NSUK Nest] Payluk verification after submission error failed.",
          verificationError
        );

        await markSubmissionNeedsReview(
          bookingRef,
          submissionId,
          "The submission result could not be verified with Payluk. Manual verification is required before another attempt."
        ).catch((lockError) => {
          console.error(
            "[NSUK Nest] Could not preserve dispute verification lock.",
            lockError
          );
        });
      }

      return errorResponse(
        "We could not confirm the final result of your dispute submission. Your request may have reached Payluk. Please contact NSUK Nest support before trying again.",
        503
      );
    }

    // 13. Handle errors before Payluk submission

    if (
      submissionReserved &&
      bookingRef &&
      submissionId
    ) {
      try {
        await adminDb.runTransaction(
          async (transaction) => {
            const snapshot =
              await transaction.get(bookingRef!);

            if (!snapshot.exists) {
              return;
            }

            const current =
              snapshot.data() as BookingData;

            if (
              current.disputeSubmissionId ===
              submissionId
            ) {
              transaction.update(bookingRef!, {
                disputeSubmissionStatus: "failed",
                disputeSubmissionId:
                  FieldValue.delete(),
                disputeSubmissionFailedAt:
                  FieldValue.serverTimestamp(),
                updatedAt:
                  FieldValue.serverTimestamp(),
              });
            }
          }
        );
      } catch (cleanupError) {
        console.error(
          "[NSUK Nest] Failed to clear pre-submission reservation.",
          cleanupError
        );
      }
    }

    // 14. Return specific validation errors

    if (errorMessage === "BOOKING_NOT_FOUND") {
      return errorResponse(
        "The booking could not be found.",
        404
      );
    }

    if (
      errorMessage === "BOOKING_OWNERSHIP_CHANGED"
    ) {
      return errorResponse(
        "You are not authorized to dispute this booking.",
        403
      );
    }

    if (
      errorMessage === "DISPUTE_ALREADY_SUBMITTED"
    ) {
      return errorResponse(
        "A dispute has already been submitted.",
        409
      );
    }

    if (
      errorMessage === "DISPUTE_SUBMISSION_IN_PROGRESS"
    ) {
      return errorResponse(
        "A dispute submission is already in progress or requires verification.",
        409
      );
    }

    if (
      errorMessage === "BOOKING_NO_LONGER_DISPUTABLE"
    ) {
      return errorResponse(
        "This booking is no longer eligible for a dispute.",
        409
      );
    }

    if (
      errorMessage === "BOOKING_PAYLUK_DETAILS_CHANGED"
    ) {
      return errorResponse(
        "The booking's Payluk information has changed. Please refresh and try again.",
        409
      );
    }

    if (
      errorMessage === "BOOKING_NOT_FOUND_AFTER_SUBMISSION" ||
      errorMessage === "DISPUTE_SUBMISSION_LOCK_CHANGED"
    ) {
      return errorResponse(
        "Payluk may have received your dispute, but the booking could not be synchronized. Contact support before retrying.",
        500
      );
    }

    return errorResponse(
      "We could not submit your dispute. Please try again later.",
      500
    );
  }
}