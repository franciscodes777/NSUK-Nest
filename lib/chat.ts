import "server-only";

import { auth } from "@/auth";
import { adminDb } from "@/lib/firebaseAdmin";
import type {
  DocumentData,
  DocumentReference,
  DocumentSnapshot,
} from "firebase-admin/firestore";

export type ChatRole = "student" | "agent";

export interface AuthorizedChat {
  bookingId: string;
  booking: DocumentData;
  bookingRef: DocumentReference;
  conversationRef: DocumentReference;
  userEmail: string;
  userRole: ChatRole;
  userName: string;
}

function normalizeEmail(email: unknown): string {
  return typeof email === "string"
    ? email.trim().toLowerCase()
    : "";
}

export function isChatEligibleBooking(
  booking: DocumentData
): boolean {
  const paymentStatus = String(
    booking.paymentStatus ?? ""
  ).toLowerCase();

  const bookingStatus = String(
    booking.status ?? ""
  ).toLowerCase();

  const paylukStatus = String(
    booking.paylukStatus ?? ""
  ).toLowerCase();

  const paylukState = String(
    booking.paylukState ?? ""
  ).toLowerCase();

  // Refunded or partially refunded bookings cannot use chat.
  if (
    paymentStatus === "refunded" ||
    paymentStatus === "partially_refunded" ||
    bookingStatus === "refunded" ||
    bookingStatus === "resolved"
  ) {
    return false;
  }

  // Payment must have been verified.
  if (
    paymentStatus !== "paid" &&
    paymentStatus !== "released"
  ) {
    return false;
  }

  // Payment verified and inspection period active.
  const inspectionAllowed =
    paymentStatus === "paid" &&
    bookingStatus === "inspection_pending" &&
    (
      paylukState === "opened" ||
      paylukStatus === "ongoing"
    );

  // Disputed bookings remain accessible to both participants.
  const disputeAllowed =
    paymentStatus === "paid" &&
    bookingStatus === "disputed" &&
    (
      paylukStatus === "disputed" ||
      paylukStatus === "investigating"
    );

  // Completed bookings retain their previous conversations.
  const completedAllowed =
    paymentStatus === "released" &&
    bookingStatus === "completed" &&
    (
      paylukStatus === "completed" ||
      paylukStatus === "claimed" ||
      paylukState === "closed"
    );

  return (
    inspectionAllowed ||
    disputeAllowed ||
    completedAllowed
  );
}

export async function authorizeBookingChat(
  bookingId: string
): Promise<AuthorizedChat> {
  const session = await auth();

  if (!session?.user?.email) {
    throw new Error("UNAUTHORIZED");
  }

  const role = session.user.role;

  if (role !== "student" && role !== "agent") {
    throw new Error("FORBIDDEN");
  }

  if (
    typeof bookingId !== "string" ||
    !/^[a-zA-Z0-9_-]{1,150}$/.test(bookingId)
  ) {
    throw new Error("INVALID_BOOKING_ID");
  }

  const userEmail = normalizeEmail(
    session.user.email
  );

  const bookingRef = adminDb
    .collection("bookings")
    .doc(bookingId);

  const bookingSnapshot: DocumentSnapshot =
    await bookingRef.get();

  if (!bookingSnapshot.exists) {
    throw new Error("BOOKING_NOT_FOUND");
  }

  const booking = bookingSnapshot.data();

  if (!booking) {
    throw new Error("BOOKING_NOT_FOUND");
  }

  const studentEmail = normalizeEmail(
    booking.studentEmail
  );

  const agentEmail = normalizeEmail(
    booking.agentEmail
  );

  const isParticipant =
    role === "student"
      ? userEmail === studentEmail
      : userEmail === agentEmail;

  if (!isParticipant) {
    throw new Error("FORBIDDEN");
  }

  if (!isChatEligibleBooking(booking)) {
    throw new Error("CHAT_PAYMENT_NOT_VERIFIED");
  }

  const userName =
    typeof session.user.name === "string" &&
    session.user.name.trim()
      ? session.user.name.trim()
      : role === "student"
        ? String(booking.studentName ?? "Student")
        : String(booking.agentName ?? "Agent");

  return {
    bookingId,
    booking,
    bookingRef,
    conversationRef: bookingRef
      .collection("chat")
      .doc("conversation"),
    userEmail,
    userRole: role,
    userName,
  };
}