
"use client";

import {
  ChangeEvent,
  FormEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";

import Link from "next/link";

import {
  FiArrowLeft,
  FiCheck,
  FiCheckCircle,
  FiLoader,
  FiMessageCircle,
  FiPaperclip,
  FiSend,
} from "react-icons/fi";

interface ChatMessage {
  id: string;
  senderEmail: string;
  senderRole: string;
  senderName: string;
  type: "text" | "image";
  text: string;
  imageUrl: string;
  createdAt: string | null;
  readByStudent: boolean;
  readByAgent: boolean;
}

interface BookingInformation {
  id: string;
  propertyName: string;
  propertyLocation: string;
  counterpartName: string;
}

interface CurrentUser {
  email: string;
  role: "student" | "agent";
}

interface BookingChatProps {
  bookingId: string;
}

const MAX_IMAGE_SIZE = 5 * 1024 * 1024;

const PRESENCE_INTERVAL = 15_000;

function formatMessageTime(
  value: string | null
): string {
  if (!value) return "";

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) return "";

  return date.toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
  });
}

export default function BookingChat({
  bookingId,
}: BookingChatProps) {
  const [messages, setMessages] = useState<
    ChatMessage[]
  >([]);

  const [booking, setBooking] =
    useState<BookingInformation | null>(null);

  const [currentUser, setCurrentUser] =
    useState<CurrentUser | null>(null);

  const [messageText, setMessageText] = useState("");
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");

  const [counterpartOnline, setCounterpartOnline] =
    useState(false);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const loadingRequestRef = useRef(false);
  const initialLoadRef = useRef(true);

  const presenceSessionRef = useRef<string | null>(
    null
  );

  const scrollToBottom = useCallback(
    (smooth = true) => {
      messagesEndRef.current?.scrollIntoView({
        behavior: smooth ? "smooth" : "auto",
      });
    },
    []
  );

  const loadMessages = useCallback(
    async (showLoader = false) => {
      if (loadingRequestRef.current) return;

      loadingRequestRef.current = true;

      if (showLoader) {
        setLoading(true);
      }

      try {
        const response = await fetch(
          `/api/chat/${encodeURIComponent(bookingId)}`,
          {
            method: "GET",
            cache: "no-store",
          }
        );

        const data = await response.json();

        if (!response.ok) {
          throw new Error(
            data.error || "Unable to load messages."
          );
        }

        setMessages(data.messages ?? []);
        setBooking(data.booking ?? null);
        setCurrentUser(data.currentUser ?? null);
        setError("");
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : "Unable to load messages."
        );
      } finally {
        setLoading(false);
        loadingRequestRef.current = false;
      }
    },
    [bookingId]
  );

  useEffect(() => {
    loadMessages(true);

    const interval = setInterval(() => {
      loadMessages();
    }, 5000);

    return () => clearInterval(interval);
  }, [loadMessages]);

  /*
   * Online presence.
   *
   * Every browser tab receives its own session ID.
   * This prevents one tab from marking another tab offline.
   */
  useEffect(() => {
    if (!currentUser) return;

    let active = true;

    if (!presenceSessionRef.current) {
      presenceSessionRef.current =
        crypto.randomUUID();
    }

    const sessionId = presenceSessionRef.current;

    const presenceUrl =
      `/api/chat/${encodeURIComponent(
        bookingId
      )}/presence`;

    const registerPresence = async () => {
      try {
        const response = await fetch(presenceUrl, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            sessionId,
          }),
          cache: "no-store",
        });

        if (!response.ok) {
          console.error(
            "Unable to update online presence."
          );
        }
      } catch (error) {
        console.error(
          "Presence heartbeat failed:",
          error
        );
      }
    };

    const checkCounterpartPresence = async () => {
      try {
        const response = await fetch(
          `${presenceUrl}?check=1`,
          {
            method: "GET",
            cache: "no-store",
          }
        );

        if (!response.ok) return;

        const data = await response.json();

        if (active) {
          setCounterpartOnline(
            data.online === true
          );
        }
      } catch (error) {
        console.error(
          "Unable to check participant presence:",
          error
        );
      }
    };

    const updatePresence = async () => {
      await Promise.all([
        registerPresence(),
        checkCounterpartPresence(),
      ]);
    };

    updatePresence();

    const interval = setInterval(
      updatePresence,
      PRESENCE_INTERVAL
    );

    const markOffline = () => {
      const url =
        `${presenceUrl}?sessionId=${encodeURIComponent(
          sessionId
        )}`;

      void fetch(url, {
        method: "DELETE",
        keepalive: true,
        cache: "no-store",
      }).catch(() => {
        // The 45-second server timeout handles
        // unexpected browser closures.
      });
    };

    window.addEventListener(
      "pagehide",
      markOffline
    );

    return () => {
      active = false;

      clearInterval(interval);

      window.removeEventListener(
        "pagehide",
        markOffline
      );

      markOffline();
    };
  }, [bookingId, currentUser]);

  useEffect(() => {
    if (!loading && initialLoadRef.current) {
      scrollToBottom(false);
      initialLoadRef.current = false;
    } else if (messages.length > 0) {
      scrollToBottom();
    }
  }, [messages, loading, scrollToBottom]);

  const sendTextMessage = async (
    event: FormEvent<HTMLFormElement>
  ) => {
    event.preventDefault();

    const text = messageText.trim();

    if (!text || sending || !currentUser) return;

    setSending(true);
    setError("");

    try {
      const response = await fetch(
        `/api/chat/${encodeURIComponent(bookingId)}`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            type: "text",
            text,
          }),
        }
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(
          data.error || "Unable to send message."
        );
      }

      setMessageText("");

      await loadMessages();
      scrollToBottom();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to send message."
      );
    } finally {
      setSending(false);
    }
  };

  const uploadImage = async (
    event: ChangeEvent<HTMLInputElement>
  ) => {
    const file = event.target.files?.[0];

    if (!file) return;

    event.target.value = "";

    if (!file.type.startsWith("image/")) {
      setError("Please select a valid image.");
      return;
    }

    if (file.size > MAX_IMAGE_SIZE) {
      setError("Images must not exceed 5 MB.");
      return;
    }

    if (uploading || sending) return;

    setUploading(true);
    setError("");

    try {
      const signatureResponse = await fetch(
        "/api/cloudinary/sign",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            type: "chat",
            bookingId,
          }),
        }
      );

      const signatureData =
        await signatureResponse.json();

      if (!signatureResponse.ok) {
        throw new Error(
          signatureData.error ||
            "Unable to authorize image upload."
        );
      }

      const formData = new FormData();

      formData.append("file", file);
      formData.append(
        "api_key",
        signatureData.apiKey
      );
      formData.append(
        "timestamp",
        String(signatureData.timestamp)
      );
      formData.append(
        "signature",
        signatureData.signature
      );
      formData.append(
        "folder",
        signatureData.folder
      );

      const uploadResponse = await fetch(
        `https://api.cloudinary.com/v1_1/${signatureData.cloudName}/image/upload`,
        {
          method: "POST",
          body: formData,
        }
      );

      const uploadData = await uploadResponse.json();

      if (!uploadResponse.ok) {
        throw new Error(
          uploadData.error?.message ||
            "Image upload failed."
        );
      }

      if (!uploadData.secure_url) {
        throw new Error(
          "Cloudinary did not return an image URL."
        );
      }

      const messageResponse = await fetch(
        `/api/chat/${encodeURIComponent(bookingId)}`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            type: "image",
            imageUrl: uploadData.secure_url,
          }),
        }
      );

      const messageData =
        await messageResponse.json();

      if (!messageResponse.ok) {
        throw new Error(
          messageData.error ||
            "Unable to send image."
        );
      }

      await loadMessages();
      scrollToBottom();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Image upload failed."
      );
    } finally {
      setUploading(false);
    }
  };

  const isOwnMessage = (
    message: ChatMessage
  ) => {
    return (
      message.senderEmail.toLowerCase() ===
      currentUser?.email.toLowerCase()
    );
  };

  const isMessageRead = (
    message: ChatMessage
  ) => {
    if (currentUser?.role === "student") {
      return message.readByAgent;
    }

    return message.readByStudent;
  };

  if (loading && !booking) {
    return (
      <div className="flex min-h-[60vh] flex-col items-center justify-center">
        <FiLoader
          className="animate-spin text-green-700"
          size={32}
        />

        <p className="mt-4 text-sm text-gray-500">
          Opening conversation...
        </p>
      </div>
    );
  }

  if (error && !booking) {
    return (
      <div className="mx-auto max-w-xl rounded-2xl border border-red-200 bg-red-50 p-6 text-center">
        <h2 className="font-semibold text-red-800">
          Unable to open conversation
        </h2>

        <p className="mt-2 text-sm text-red-700">
          {error}
        </p>

        <Link
          href="/dashboard/chat"
          className="mt-5 inline-flex items-center gap-2 rounded-lg bg-green-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-green-800"
        >
          <FiArrowLeft />
          Back to messages
        </Link>
      </div>
    );
  }

  if (!booking || !currentUser) {
    return null;
  }

  return (
    <div className="mx-auto flex h-[calc(100dvh-140px)] min-h-[500px] max-w-5xl flex-col overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-sm">
      {/* Conversation header */}
      <div className="flex shrink-0 items-center gap-3 border-b border-gray-200 px-4 py-4 sm:px-6">
        <Link
          href="/dashboard/chat"
          aria-label="Back to messages"
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-gray-600 transition hover:bg-gray-100"
        >
          <FiArrowLeft size={21} />
        </Link>

        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-green-100 font-semibold text-green-800">
          {booking.counterpartName
            .trim()
            .charAt(0)
            .toUpperCase() || "U"}
        </div>

        <div className="min-w-0 flex-1">
          <h1 className="truncate font-semibold text-gray-900">
            {booking.counterpartName}
          </h1>

          <div className="mt-0.5 flex items-center gap-1.5">
            <span
              className={`h-2 w-2 shrink-0 rounded-full ${
                counterpartOnline
                  ? "bg-green-500"
                  : "bg-gray-400"
              }`}
              aria-label={
                counterpartOnline
                  ? "Online"
                  : "Offline"
              }
            />

            <span
              className={`text-xs ${
                counterpartOnline
                  ? "font-medium text-green-600"
                  : "text-gray-500"
              }`}
            >
              {counterpartOnline
                ? "Online"
                : "Offline"}
            </span>
          </div>

          <p className="mt-1 truncate text-xs text-gray-500">
            {booking.propertyName}
            {booking.propertyLocation
              ? ` · ${booking.propertyLocation}`
              : ""}
          </p>
        </div>

        <div className="hidden items-center gap-1.5 rounded-full bg-green-50 px-3 py-1.5 text-xs font-medium text-green-700 sm:flex">
          <FiCheckCircle size={14} />
          Verified booking
        </div>
      </div>

      {/* Error notification */}
      {error && (
        <div className="shrink-0 border-b border-red-100 bg-red-50 px-4 py-2 text-sm text-red-700">
          {error}
          <button
            type="button"
            onClick={() => setError("")}
            className="ml-3 font-semibold underline"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Messages */}
      <div className="flex-1 space-y-4 overflow-y-auto bg-gray-50 px-4 py-5 sm:px-6">
        {messages.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center text-center">
            <div className="flex h-16 w-16 items-center justify-center rounded-full bg-green-100 text-green-700">
              <FiMessageCircle size={28} />
            </div>

            <h2 className="mt-4 font-semibold text-gray-900">
              Start your conversation
            </h2>

            <p className="mt-2 max-w-sm text-sm leading-6 text-gray-500">
              Send a message to discuss your booking
              and accommodation arrangements.
            </p>
          </div>
        ) : (
          messages.map((message) => {
            const own = isOwnMessage(message);

            return (
              <div
                key={message.id}
                className={`flex ${
                  own ? "justify-end" : "justify-start"
                }`}
              >
                <div
                  className={`max-w-[85%] rounded-2xl px-4 py-3 shadow-sm sm:max-w-[70%] ${
                    own
                      ? "rounded-br-sm bg-green-700 text-white"
                      : "rounded-bl-sm border border-gray-200 bg-white text-gray-900"
                  }`}
                >
                  {!own && (
                    <p className="mb-1 text-xs font-semibold text-green-700">
                      {message.senderName}
                    </p>
                  )}

                  {message.type === "image" ? (
                    <a
                      href={message.imageUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="block"
                    >
                      <img
                        src={message.imageUrl}
                        alt="Shared chat image"
                        className="max-h-80 w-full rounded-lg object-contain"
                        loading="lazy"
                      />
                    </a>
                  ) : (
                    <p className="whitespace-pre-wrap break-words text-sm leading-6">
                      {message.text}
                    </p>
                  )}

                  <div
                    className={`mt-2 flex items-center justify-end gap-1.5 text-[10px] ${
                      own
                        ? "text-green-100"
                        : "text-gray-400"
                    }`}
                  >
                    <span>
                      {formatMessageTime(
                        message.createdAt
                      )}
                    </span>

                    {own && (
                      isMessageRead(message) ? (
                        <span
                          title="Read"
                          className="flex items-center"
                        >
                          <FiCheckCircle size={13} />
                        </span>
                      ) : (
                        <span
                          title="Sent"
                          className="flex items-center"
                        >
                          <FiCheck size={13} />
                        </span>
                      )
                    )}
                  </div>
                </div>
              </div>
            );
          })
        )}

        <div ref={messagesEndRef} />
      </div>

      {/* Message composer */}
      <div className="shrink-0 border-t border-gray-200 bg-white p-3 sm:p-4">
        <form
          onSubmit={sendTextMessage}
          className="flex items-end gap-2"
        >
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={uploadImage}
          />

          <button
            type="button"
            title="Attach image"
            aria-label="Attach image"
            disabled={uploading || sending}
            onClick={() =>
              fileInputRef.current?.click()
            }
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-gray-200 text-gray-600 transition hover:bg-gray-50 hover:text-green-700 disabled:opacity-50"
          >
            {uploading ? (
              <FiLoader
                className="animate-spin"
                size={19}
              />
            ) : (
              <FiPaperclip size={20} />
            )}
          </button>

          <div className="flex min-h-11 flex-1 items-center rounded-xl border border-gray-200 bg-gray-50 px-3 focus-within:border-green-600 focus-within:ring-2 focus-within:ring-green-100">
            <textarea
              value={messageText}
              onChange={(event) =>
                setMessageText(event.target.value)
              }
              onKeyDown={(event) => {
                if (
                  event.key === "Enter" &&
                  !event.shiftKey
                ) {
                  event.preventDefault();

                  if (messageText.trim()) {
                    event.currentTarget.form?.requestSubmit();
                  }
                }
              }}
              placeholder="Write a message..."
              rows={1}
              maxLength={2000}
              disabled={sending || uploading}
              className="max-h-28 min-h-9 w-full resize-y bg-transparent py-2 text-sm text-gray-900 outline-none placeholder:text-gray-400"
            />
          </div>

          <button
            type="submit"
            disabled={
              !messageText.trim() ||
              sending ||
              uploading
            }
            aria-label="Send message"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-green-700 text-white transition hover:bg-green-800 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {sending ? (
              <FiLoader
                className="animate-spin"
                size={19}
              />
            ) : (
              <FiSend size={19} />
            )}
          </button>
        </form>

        <div className="mt-2 flex items-center justify-between px-1">
          <p className="text-[11px] text-gray-400">
            Press Enter to send. Shift + Enter for a new line.
          </p>

          <p className="text-[11px] text-gray-400">
            {messageText.length}/2000
          </p>
        </div>

        <p className="mt-2 text-center text-[10px] text-gray-400">
          Private conversation between the student and assigned agent.
        </p>
      </div>
    </div>
  );
}
