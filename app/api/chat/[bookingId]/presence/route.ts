
import { authorizeBookingChat } from "@/lib/chat";
import { FieldValue } from "firebase-admin/firestore";
import { NextRequest, NextResponse } from "next/server";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{
    bookingId: string;
  }>;
}

const ONLINE_TIMEOUT_MS = 45_000;

function getErrorResponse(error: unknown) {
  const message =
    error instanceof Error
      ? error.message
      : "UNKNOWN_ERROR";

  if (message === "UNAUTHORIZED") {
    return NextResponse.json(
      { error: "Unauthorized" },
      { status: 401 }
    );
  }

  if (message === "BOOKING_NOT_FOUND") {
    return NextResponse.json(
      { error: "Booking not found." },
      { status: 404 }
    );
  }

  if (message === "CHAT_PAYMENT_NOT_VERIFIED") {
    return NextResponse.json(
      {
        error:
          "Chat is unavailable because the booking payment is not eligible.",
      },
      { status: 403 }
    );
  }

  if (
    message === "FORBIDDEN" ||
    message === "INVALID_BOOKING_ID"
  ) {
    return NextResponse.json(
      {
        error:
          "You cannot access this conversation.",
      },
      { status: 403 }
    );
  }

  console.error("Chat presence API error:", error);

  return NextResponse.json(
    { error: "Something went wrong." },
    { status: 500 }
  );
}

function isValidSessionId(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^[a-zA-Z0-9_-]{20,80}$/.test(value)
  );
}

function getSessionId(request: NextRequest) {
  const sessionId = request.nextUrl.searchParams.get(
    "sessionId"
  );

  return isValidSessionId(sessionId)
    ? sessionId
    : null;
}

function getPresenceDocumentId(
  role: "student" | "agent",
  sessionId: string
) {
  return `${role}_${sessionId}`;
}

/**
 * Register or refresh the current participant's presence.
 */
export async function POST(
  request: NextRequest,
  context: RouteContext
) {
  try {
    const { bookingId } = await context.params;

    const chat = await authorizeBookingChat(
      bookingId
    );

    const body = await request.json();

    const sessionId = body?.sessionId;

    if (!isValidSessionId(sessionId)) {
      return NextResponse.json(
        { error: "Invalid presence session." },
        { status: 400 }
      );
    }

    const presenceRef = chat.conversationRef
      .collection("presence")
      .doc(
        getPresenceDocumentId(
          chat.userRole,
          sessionId
        )
      );

    await presenceRef.set(
      {
        bookingId,
        email: chat.userEmail,
        role: chat.userRole,
        online: true,
        lastSeen: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true }
    );

    return NextResponse.json(
      { success: true },
      {
        headers: {
          "Cache-Control": "no-store",
        },
      }
    );
  } catch (error) {
    return getErrorResponse(error);
  }
}

/**
 * Check whether the other participant has an active session.
 */
export async function GET(
  request: NextRequest,
  context: RouteContext
) {
  try {
    const { bookingId } = await context.params;

    const chat = await authorizeBookingChat(
      bookingId
    );

    const counterpartEmail =
      chat.userRole === "student"
        ? chat.booking.agentEmail
        : chat.booking.studentEmail;

    if (
      typeof counterpartEmail !== "string" ||
      !counterpartEmail.trim()
    ) {
      return NextResponse.json(
        { online: false },
        {
          headers: {
            "Cache-Control": "no-store",
          },
        }
      );
    }

    const normalizedCounterpartEmail =
      counterpartEmail.trim().toLowerCase();

    const presenceSnapshot =
      await chat.conversationRef
        .collection("presence")
        .get();

    const cutoff =
      Date.now() - ONLINE_TIMEOUT_MS;

    const online = presenceSnapshot.docs.some(
      (document) => {
        const presence = document.data();

        if (
          presence.online !== true ||
          typeof presence.email !== "string" ||
          presence.email.trim().toLowerCase() !==
            normalizedCounterpartEmail ||
          presence.role === chat.userRole
        ) {
          return false;
        }

        const lastSeen =
          presence.lastSeen?.toDate?.();

        if (
          !(lastSeen instanceof Date) ||
          Number.isNaN(lastSeen.getTime())
        ) {
          return false;
        }

        return lastSeen.getTime() > cutoff;
      }
    );

    return NextResponse.json(
      { online },
      {
        headers: {
          "Cache-Control": "no-store",
        },
      }
    );
  } catch (error) {
    return getErrorResponse(error);
  }
}

/**
 * Mark this browser session offline.
 */
export async function DELETE(
  request: NextRequest,
  context: RouteContext
) {
  try {
    const { bookingId } = await context.params;

    const chat = await authorizeBookingChat(
      bookingId
    );

    const sessionId = getSessionId(request);

    if (!sessionId) {
      return NextResponse.json(
        { error: "Invalid presence session." },
        { status: 400 }
      );
    }

    const presenceRef = chat.conversationRef
      .collection("presence")
      .doc(
        getPresenceDocumentId(
          chat.userRole,
          sessionId
        )
      );

    await presenceRef.set(
      {
        bookingId,
        email: chat.userEmail,
        role: chat.userRole,
        online: false,
        lastSeen: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true }
    );

    return NextResponse.json(
      { success: true },
      {
        headers: {
          "Cache-Control": "no-store",
        },
      }
    );
  } catch (error) {
    return getErrorResponse(error);
  }
}
