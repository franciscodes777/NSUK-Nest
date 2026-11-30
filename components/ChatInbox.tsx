"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  FiMessageCircle,
  FiMessageSquare,
  FiRefreshCw,
  FiArrowRight,
} from "react-icons/fi";

interface Conversation {
  bookingId: string;
  propertyName: string;
  propertyLocation: string;
  counterpartName: string;
  counterpartEmail: string;
  lastMessage: string;
  lastMessageType: string;
  lastMessageAt: string | null;
  unreadCount: number;
  hasConversation: boolean;
  paymentStatus: string;
  bookingStatus: string;
}

interface ChatInboxProps {
  role: "student" | "agent";
}

function formatDate(value: string | null): string {
  if (!value) return "";

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) return "";

  const now = new Date();

  const sameDay =
    date.getDate() === now.getDate() &&
    date.getMonth() === now.getMonth() &&
    date.getFullYear() === now.getFullYear();

  if (sameDay) {
    return date.toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
    });
  }

  return date.toLocaleDateString([], {
    day: "numeric",
    month: "short",
  });
}

export default function ChatInbox({
  role,
}: ChatInboxProps) {
  const [conversations, setConversations] = useState<
    Conversation[]
  >([]);

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");

  const loadConversations = useCallback(
    async (showLoader = false) => {
      if (showLoader) {
        setRefreshing(true);
      }

      try {
        const response = await fetch("/api/chat", {
          method: "GET",
          cache: "no-store",
        });

        const data = await response.json();

        if (!response.ok) {
          throw new Error(
            data.error || "Unable to load conversations."
          );
        }

        setConversations(data.conversations ?? []);
        setError("");
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : "Unable to load conversations."
        );
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    []
  );

  useEffect(() => {
    loadConversations();

    const interval = setInterval(() => {
      loadConversations();
    }, 10000);

    return () => clearInterval(interval);
  }, [loadConversations]);

  const totalUnread = conversations.reduce(
    (total, conversation) =>
      total + conversation.unreadCount,
    0
  );

  return (
    <div className="mx-auto w-full max-w-5xl">
      <div className="mb-7 flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="mb-2 flex items-center gap-3">
            <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-green-100 text-green-700">
              <FiMessageCircle size={23} />
            </div>

            <div>
              <h1 className="text-2xl font-bold text-gray-900">
                Messages
              </h1>

              <p className="text-sm text-gray-500">
                Your private booking conversations
              </p>
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={() => loadConversations(true)}
          disabled={refreshing}
          className="flex items-center gap-2 rounded-lg border border-gray-200 px-4 py-2.5 text-sm font-medium text-gray-700 transition hover:bg-gray-50 disabled:opacity-50"
        >
          <FiRefreshCw
            className={refreshing ? "animate-spin" : ""}
          />
          Refresh
        </button>
      </div>

      {totalUnread > 0 && (
        <div className="mb-5 rounded-xl border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-800">
          You have{" "}
          <strong>{totalUnread}</strong>{" "}
          unread message{totalUnread === 1 ? "" : "s"}.
        </div>
      )}

      {error && (
        <div className="mb-5 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
          {error}
        </div>
      )}

      <div className="overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-sm">
        {loading ? (
          <div className="flex flex-col items-center justify-center py-20">
            <div className="h-9 w-9 animate-spin rounded-full border-4 border-green-100 border-t-green-700" />

            <p className="mt-4 text-sm text-gray-500">
              Loading your conversations...
            </p>
          </div>
        ) : conversations.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-20 text-center">
            <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-gray-100 text-gray-400">
              <FiMessageSquare size={28} />
            </div>

            <h2 className="text-lg font-semibold text-gray-900">
              No conversations yet
            </h2>

            <p className="mt-2 max-w-md text-sm leading-6 text-gray-500">
              {role === "student"
                ? "Your conversations with property agents will appear here after your booking payment has been verified."
                : "Conversations with students who have verified bookings will appear here."}
            </p>
          </div>
        ) : (
          <div className="divide-y divide-gray-100">
            {conversations.map((conversation) => (
              <Link
                key={conversation.bookingId}
                href={`/dashboard/chat/${conversation.bookingId}`}
                className="group flex items-center gap-4 px-4 py-5 transition hover:bg-gray-50 sm:px-6"
              >
                <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-green-100 font-semibold text-green-800">
                  {conversation.counterpartName
                    .trim()
                    .charAt(0)
                    .toUpperCase() || "U"}
                </div>

                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="truncate font-semibold text-gray-900">
                      {conversation.counterpartName}
                    </h3>

                    <span className="shrink-0 text-xs text-gray-400">
                      {formatDate(
                        conversation.lastMessageAt
                      )}
                    </span>
                  </div>

                  <p className="mt-0.5 truncate text-sm text-gray-500">
                    {conversation.propertyName}
                  </p>

                  <p className="mt-1 truncate text-sm text-gray-600">
                    {conversation.lastMessage
                      ? conversation.lastMessageType === "image"
                        ? "Image"
                        : conversation.lastMessage
                      : "Start a conversation"}
                  </p>
                </div>

                <div className="flex shrink-0 items-center gap-3">
                  {conversation.unreadCount > 0 && (
                    <span className="flex h-6 min-w-6 items-center justify-center rounded-full bg-green-700 px-1.5 text-xs font-semibold text-white">
                      {conversation.unreadCount > 99
                        ? "99+"
                        : conversation.unreadCount}
                    </span>
                  )}

                  <FiArrowRight
                    className="text-gray-400 transition group-hover:translate-x-1 group-hover:text-green-700"
                    size={19}
                  />
                </div>
              </Link>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}