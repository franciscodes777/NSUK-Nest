import { auth } from "@/auth";
import { redirect } from "next/navigation";
import ChatInbox from "@/components/ChatInbox";

export const dynamic = "force-dynamic";

export default async function ChatPage() {
  const session = await auth();

  if (!session?.user) {
    redirect("/login");
  }

  const role = session.user.role;

  if (role !== "student" && role !== "agent") {
    redirect("/dashboard");
  }

  return (
    <div className="min-h-screen bg-gray-50 px-4 py-8 sm:px-6 lg:px-8">
      <ChatInbox role={role} />
    </div>
  );
}