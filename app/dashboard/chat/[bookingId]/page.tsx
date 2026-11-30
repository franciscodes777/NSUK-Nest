import { auth } from "@/auth";
import { authorizeBookingChat } from "@/lib/chat";
import { redirect, notFound } from "next/navigation";
import BookingChat from "@/components/BookingChat";

export const dynamic = "force-dynamic";

interface PageProps {
  params: Promise<{
    bookingId: string;
  }>;
}

export default async function BookingChatPage({
  params,
}: PageProps) {
  const session = await auth();

  if (!session?.user) {
    redirect("/login");
  }

  if (
    session.user.role !== "student" &&
    session.user.role !== "agent"
  ) {
    redirect("/dashboard");
  }

  const { bookingId } = await params;

  try {
    await authorizeBookingChat(bookingId);
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : "";

    if (message === "BOOKING_NOT_FOUND") {
      notFound();
    }

    if (message === "UNAUTHORIZED") {
      redirect("/login");
    }

    redirect("/dashboard/chat");
  }

  return (
    <div className="min-h-screen bg-gray-50 px-3 py-5 sm:px-6 sm:py-8">
      <BookingChat bookingId={bookingId} />
    </div>
  );
}