import { auth } from "@/auth";
import { adminDb } from "@/lib/firebaseAdmin";
import { isChatEligibleBooking } from "@/lib/chat";
import { NextResponse } from "next/server";
import type { DocumentData } from "firebase-admin/firestore";

export const dynamic = "force-dynamic";

function normalizeEmail(email: unknown): string {
  return typeof email === "string"
    ? email.trim().toLowerCase()
    : "";
}

function toIso(value: unknown): string | null {
  if (
    value &&
    typeof value === "object" &&
    "toDate" in value &&
    typeof value.toDate === "function"
  ) {
    return value.toDate().toISOString();
  }

  return null;
}

export async function GET() {
  try {
    const session = await auth();

    if (!session?.user?.email) {
      return NextResponse.json(
        { error: "Unauthorized" },
        { status: 401 }
      );
    }

    const role = session.user.role;

    if (role !== "student" && role !== "agent") {
      return NextResponse.json(
        {
          error:
            "Only students and agents can access chat.",
        },
        { status: 403 }
      );
    }

    const email = normalizeEmail(
      session.user.email
    );

    const field =
      role === "student"
        ? "studentEmail"
        : "agentEmail";

    const emailVariants = Array.from(
      new Set([
        session.user.email.trim(),
        email,
      ])
    );

    const snapshots = await Promise.all(
      emailVariants.map((emailVariant) =>
        adminDb
          .collection("bookings")
          .where(field, "==", emailVariant)
          .limit(100)
          .get()
      )
    );

    const bookingMap = new Map<
      string,
      DocumentData
    >();

    for (const snapshot of snapshots) {
      for (const document of snapshot.docs) {
        bookingMap.set(document.id, {
          id: document.id,
          ...document.data(),
        });
      }
    }

    const eligibleBookings = Array.from(
      bookingMap.values()
    ).filter((booking) => {
      const participantEmail =
        role === "student"
          ? booking.studentEmail
          : booking.agentEmail;

      return (
        normalizeEmail(participantEmail) === email &&
        isChatEligibleBooking(booking)
      );
    });

    const conversations = await Promise.all(
      eligibleBookings.map(async (booking) => {
        const conversationSnapshot = await adminDb
          .collection("bookings")
          .doc(String(booking.id))
          .collection("chat")
          .doc("conversation")
          .get();

        const conversation =
          conversationSnapshot.exists
            ? conversationSnapshot.data() ?? {}
            : {};

        const counterpartName =
          role === "student"
            ? booking.agentName ?? "Agent"
            : booking.studentName ?? "Student";

        const counterpartEmail =
          role === "student"
            ? booking.agentEmail ?? ""
            : booking.studentEmail ?? "";

        const unreadField =
          role === "student"
            ? "unreadCountStudent"
            : "unreadCountAgent";

        return {
          bookingId: booking.id,

          propertyName:
            booking.propertyName ?? "Property",

          propertyLocation:
            booking.propertyLocation ?? "",

          counterpartName,

          counterpartEmail,

          lastMessage:
            conversation.lastMessage ?? "",

          lastMessageType:
            conversation.lastMessageType ?? "text",

          lastMessageAt:
            toIso(conversation.lastMessageAt),

          unreadCount: Number(
            conversation[unreadField] ?? 0
          ),

          hasConversation:
            conversationSnapshot.exists,

          paymentStatus:
            booking.paymentStatus ?? "pending",

          bookingStatus:
            booking.status ?? "pending",
        };
      })
    );

    conversations.sort((a, b) => {
      const aTime = a.lastMessageAt
        ? new Date(a.lastMessageAt).getTime()
        : 0;

      const bTime = b.lastMessageAt
        ? new Date(b.lastMessageAt).getTime()
        : 0;

      return bTime - aTime;
    });

    return NextResponse.json(
      { conversations },
      {
        headers: {
          "Cache-Control": "no-store",
        },
      }
    );
  } catch (error) {
    console.error("Chat inbox error:", error);

    return NextResponse.json(
      {
        error: "Unable to load conversations.",
      },
      { status: 500 }
    );
  }
}