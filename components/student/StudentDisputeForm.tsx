"use client";

import { useRef, useState } from "react";
import {
  FiAlertCircle,
  FiCheckCircle,
  FiFile,
  FiLoader,
  FiPaperclip,
  FiSend,
  FiShield,
  FiX,
} from "react-icons/fi";

type StudentDisputeFormProps = {
  bookingId: string;
};

export default function StudentDisputeForm({
  bookingId,
}: StudentDisputeFormProps) {
  const [message, setMessage] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const MAX_FILE_SIZE = 5 * 1024 * 1024;

  const ALLOWED_FILE_TYPES = [
    "application/pdf",
    "image/jpeg",
    "image/png",
    "image/webp",
  ];

  function handleFileChange(
    event: React.ChangeEvent<HTMLInputElement>
  ) {
    setError("");

    const selectedFile = event.target.files?.[0];

    if (!selectedFile) {
      setFile(null);
      return;
    }

    if (!ALLOWED_FILE_TYPES.includes(selectedFile.type)) {
      setError(
        "Only PDF, JPG, PNG and WEBP files are accepted."
      );

      event.target.value = "";
      setFile(null);
      return;
    }

    if (selectedFile.size > MAX_FILE_SIZE) {
      setError("Evidence files cannot exceed 5 MB.");

      event.target.value = "";
      setFile(null);
      return;
    }

    setFile(selectedFile);
  }

  function removeFile() {
    setFile(null);

    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  }

  async function handleSubmit(
    event: React.FormEvent<HTMLFormElement>
  ) {
    event.preventDefault();

    setError("");
    setSuccess(false);

    const trimmedMessage = message.trim();

    if (trimmedMessage.length < 10) {
      setError(
        "Please explain your dispute using at least 10 characters."
      );
      return;
    }

    if (trimmedMessage.length > 3000) {
      setError(
        "Your explanation cannot exceed 3000 characters."
      );
      return;
    }

    if (!bookingId.trim()) {
      setError("The booking reference is missing.");
      return;
    }

    const formData = new FormData();

    formData.append("message", trimmedMessage);

    if (file) {
      formData.append("file", file);
    }

    setIsSubmitting(true);

    try {
      const response = await fetch(
        `/api/student/bookings/${encodeURIComponent(
          bookingId
        )}/disputes`,
        {
          method: "POST",
          body: formData,
        }
      );

      const result = await response.json();

      if (!response.ok || !result.success) {
        throw new Error(
          result.error ||
            "Unable to submit your dispute."
        );
      }

      setSuccess(true);
      setMessage("");
      setFile(null);

      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Something went wrong while submitting your dispute."
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  if (success) {
    return (
      <section className="rounded-2xl border border-emerald-200 bg-emerald-50 p-6">
        <div className="flex items-start gap-4">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-emerald-700">
            <FiCheckCircle size={25} />
          </div>

          <div>
            <h3 className="text-lg font-bold text-emerald-900">
              Dispute submitted successfully
            </h3>

            <p className="mt-2 text-sm leading-6 text-emerald-800">
              Your dispute has been submitted to Payluk.
              Your booking is now marked as disputed, and
              contact access remains locked while the
              dispute is being handled.
            </p>

            <p className="mt-3 text-sm font-medium text-emerald-800">
              You can check your booking details for the
              latest dispute status.
            </p>
          </div>
        </div>
      </section>
    );
  }

  return (
    <section className="overflow-hidden rounded-2xl border border-amber-200 bg-white shadow-sm">
      <div className="border-b border-amber-100 bg-amber-50 px-5 py-5 sm:px-6">
        <div className="flex items-start gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-700">
            <FiShield size={22} />
          </div>

          <div>
            <h3 className="text-lg font-bold text-slate-900">
              Report a booking dispute
            </h3>

            <p className="mt-1 text-sm leading-6 text-slate-600">
              Having a problem with this accommodation?
              Submit a dispute through Payluk for review.
            </p>
          </div>
        </div>
      </div>

      <form
        onSubmit={handleSubmit}
        className="space-y-5 p-5 sm:p-6"
      >
        <div>
          <label
            htmlFor="dispute-message"
            className="mb-2 block text-sm font-semibold text-slate-800"
          >
            Explain your dispute
          </label>

          <textarea
            id="dispute-message"
            value={message}
            onChange={(event) =>
              setMessage(event.target.value)
            }
            placeholder="Describe the problem with your accommodation, payment, inspection or agreement..."
            rows={6}
            maxLength={3000}
            disabled={isSubmitting}
            required
            className="w-full resize-y rounded-xl border border-slate-300 bg-white px-4 py-3 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-emerald-600 focus:ring-2 focus:ring-emerald-100 disabled:bg-slate-100"
          />

          <div className="mt-2 flex justify-between gap-3">
            <p className="text-xs text-slate-500">
              Provide clear and accurate information.
            </p>

            <span className="shrink-0 text-xs text-slate-500">
              {message.length}/3000
            </span>
          </div>
        </div>

        <div>
          <label className="mb-2 block text-sm font-semibold text-slate-800">
            Supporting evidence
            <span className="ml-2 font-normal text-slate-400">
              (Optional)
            </span>
          </label>

          <input
            ref={fileInputRef}
            type="file"
            accept=".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp"
            onChange={handleFileChange}
            disabled={isSubmitting}
            className="hidden"
          />

          {!file ? (
            <button
              type="button"
              onClick={() =>
                fileInputRef.current?.click()
              }
              disabled={isSubmitting}
              className="flex w-full items-center justify-center gap-2 rounded-xl border-2 border-dashed border-slate-300 px-4 py-5 text-sm font-medium text-slate-600 transition hover:border-emerald-500 hover:bg-emerald-50 hover:text-emerald-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <FiPaperclip size={18} />
              Attach evidence
            </button>
          ) : (
            <div className="flex items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-3">
              <div className="flex min-w-0 items-center gap-3">
                <FiFile
                  size={22}
                  className="shrink-0 text-emerald-700"
                />

                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-slate-800">
                    {file.name}
                  </p>

                  <p className="text-xs text-slate-500">
                    {(file.size / 1024 / 1024).toFixed(2)} MB
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={removeFile}
                disabled={isSubmitting}
                aria-label="Remove attachment"
                className="rounded-lg p-2 text-slate-500 transition hover:bg-red-100 hover:text-red-600"
              >
                <FiX size={18} />
              </button>
            </div>
          )}

          <p className="mt-2 text-xs text-slate-500">
            Accepted formats: PDF, JPG, PNG and WEBP.
            Maximum file size: 5 MB.
          </p>
        </div>

        {error && (
          <div
            role="alert"
            className="flex items-start gap-3 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700"
          >
            <FiAlertCircle
              size={19}
              className="mt-0.5 shrink-0"
            />

            <p>{error}</p>
          </div>
        )}

        <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
          <div className="flex items-start gap-3">
            <FiShield
              size={19}
              className="mt-0.5 shrink-0 text-emerald-700"
            />

            <p className="text-xs leading-6 text-slate-600">
              Submitting a dispute sends your complaint to
              Payluk for review. It does not automatically
              refund your payment or release funds to the
              agent. Contact access remains locked while
              the dispute is being processed.
            </p>
          </div>
        </div>

        <button
          type="submit"
          disabled={
            isSubmitting ||
            message.trim().length < 10
          }
          className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-700 px-5 py-3.5 text-sm font-semibold text-white transition hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {isSubmitting ? (
            <>
              <FiLoader
                size={18}
                className="animate-spin"
              />
              Submitting dispute...
            </>
          ) : (
            <>
              <FiSend size={18} />
              Submit dispute to Payluk
            </>
          )}
        </button>
      </form>
    </section>
  );
}