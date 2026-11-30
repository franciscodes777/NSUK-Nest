import { authorizeBookingChat } from "@/lib/chat";
import { adminDb } from "@/lib/firebaseAdmin";
import {
  FieldValue,
} from "firebase-admin/firestore";
import type {
  QueryDocumentSnapshot,
} from "firebase-admin/firestore";
import { NextRequest, NextResponse } from "next/server";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{
    bookingId: string;
  }>;
}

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

  console.error("Chat API error:", error);

  return NextResponse.json(
    { error: "Something went wrong." },
    { status: 500 }
  );
}

function timestampToIso(value: unknown): string | null {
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

export async function GET(
  request: NextRequest,
  context: RouteContext
) {
  try {
    const { bookingId } = await context.params;

    const chat = await authorizeBookingChat(
      bookingId
    );

    const {
      conversationRef,
      userEmail,
      userRole,
      booking,
    } = chat;

    const messagesRef =
      conversationRef.collection("messages");

    const messagesSnapshot = await messagesRef
      .orderBy("createdAt", "desc")
      .limit(100)
      .get();

    const messages =
      messagesSnapshot.docs.reverse();

    const readField =
      userRole === "student"
        ? "readByStudent"
        : "readByAgent";

    const unreadField =
      userRole === "student"
        ? "unreadCountStudent"
        : "unreadCountAgent";

    const batch = adminDb.batch();

    for (const message of messages) {
      const data = message.data();

      if (
        data.senderEmail !== userEmail &&
        data[readField] !== true
      ) {
        batch.update(message.ref, {
          [readField]: true,
        });
      }
    }

    batch.set(
      conversationRef,
      {
        [unreadField]: 0,

        [`${userRole}LastReadAt`]:
          FieldValue.serverTimestamp(),

        updatedAt:
          FieldValue.serverTimestamp(),
      },
      { merge: true }
    );

    await batch.commit();

    return NextResponse.json(
      {
        booking: {
          id: bookingId,

          propertyName:
            booking.propertyName ?? "Property",

          propertyLocation:
            booking.propertyLocation ?? "",

          counterpartName:
            userRole === "student"
              ? booking.agentName ?? "Agent"
              : booking.studentName ?? "Student",
        },

        currentUser: {
          email: userEmail,
          role: userRole,
        },

        messages: messages.map(
          (message: QueryDocumentSnapshot) => {
            const data = message.data();

            return {
              id: message.id,

              senderEmail:
                data.senderEmail ?? "",

              senderRole:
                data.senderRole ?? "",

              senderName:
                data.senderName ?? "",

              type:
                data.type ?? "text",

              text:
                data.text ?? "",

              imageUrl:
                data.imageUrl ?? "",

              createdAt:
                timestampToIso(data.createdAt),

              readByStudent:
                data.readByStudent === true,

              readByAgent:
                data.readByAgent === true,
            };
          }
        ),
      },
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

    const type = body?.type;

    if (type !== "text" && type !== "image") {
      return NextResponse.json(
        { error: "Invalid message type." },
        { status: 400 }
      );
    }

    let text = "";
    let imageUrl = "";

    if (type === "text") {
      text =
        typeof body.text === "string"
          ? body.text.trim()
          : "";

      if (!text) {
        return NextResponse.json(
          { error: "Message cannot be empty." },
          { status: 400 }
        );
      }

      if (text.length > 2000) {
        return NextResponse.json(
          {
            error:
              "Messages cannot exceed 2,000 characters.",
          },
          { status: 400 }
        );
      }
    }

    if (type === "image") {
      imageUrl =
        typeof body.imageUrl === "string"
          ? body.imageUrl.trim()
          : "";

      const cloudName =
        process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME;

      if (!cloudName) {
        return NextResponse.json(
          {
            error:
              "Image uploads are unavailable.",
          },
          { status: 500 }
        );
      }

      const expectedPrefix =
        `https://res.cloudinary.com/${cloudName}/image/upload/`;

      const expectedFolder =
        `/nsuk-nest/chat/${bookingId}/`;

      if (
        !imageUrl.startsWith(expectedPrefix) ||
        !imageUrl.includes(expectedFolder)
      ) {
        return NextResponse.json(
          {
            error: "Invalid chat image URL.",
          },
          { status: 400 }
        );
      }
    }

    const {
      conversationRef,
      userEmail,
      userRole,
      userName,
      booking,
    } = chat;

    const messagesRef =
      conversationRef.collection("messages");

    const messageRef = messagesRef.doc();

    const recipientUnreadField =
      userRole === "student"
        ? "unreadCountAgent"
        : "unreadCountStudent";

    const senderReadField =
      userRole === "student"
        ? "readByStudent"
        : "readByAgent";

    const recipientReadField =
      userRole === "student"
        ? "readByAgent"
        : "readByStudent";

    const messageData = {
      senderEmail: userEmail,
      senderRole: userRole,
      senderName: userName,

      type,
      text,
      imageUrl,

      createdAt:
        FieldValue.serverTimestamp(),

      [senderReadField]: true,
      [recipientReadField]: false,
    };

    const batch = adminDb.batch();

    batch.set(messageRef, messageData);

    batch.set(
      conversationRef,
      {
        bookingId,

        studentEmail:
          booking.studentEmail ?? "",

        agentEmail:
          booking.agentEmail ?? "",

        lastMessage:
          type === "text"
            ? text
            : "Image",

        lastMessageType: type,

        lastMessageSenderEmail: userEmail,

        lastMessageAt:
          FieldValue.serverTimestamp(),

        [recipientUnreadField]:
          FieldValue.increment(1),

        updatedAt:
          FieldValue.serverTimestamp(),
      },
      { merge: true }
    );

    await batch.commit();

    return NextResponse.json(
      {
        success: true,
        messageId: messageRef.id,
      },
      { status: 201 }
    );
  } catch (error) {
    return getErrorResponse(error);
  }
}