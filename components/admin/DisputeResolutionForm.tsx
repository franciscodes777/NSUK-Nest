"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  FaCheckCircle,
  FaExclamationTriangle,
  FaSpinner,
  FaUndoAlt,
} from "react-icons/fa";

type ResolutionStatus = "COMPLETED" | "REFUNDED";

type Props = {
  bookingId: string;
};

export default function DisputeResolutionForm({
  bookingId,
}: Props) {
  const router = useRouter();

  const [reason, setReason] = useState("");
  const [loading, setLoading] = useState<ResolutionStatus | null>(null);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  async function submitResolution(status: ResolutionStatus) {
    setError("");
    setSuccess("");

    const trimmedReason = reason.trim();

    if (trimmedReason.length < 5) {
      setError("Please enter a resolution reason of at least 5 characters.");
      return;
    }

    if (trimmedReason.length > 1000) {
      setError("The resolution reason cannot exceed 1000 characters.");
      return;
    }

    const action =
      status === "COMPLETED"
        ? "release the escrow funds to the seller"
        : "refund the escrow funds to the student";

    const confirmed = window.confirm(
      `Are you sure you want to ${action}?\n\nThis action moves escrow funds through Payluk and may not be reversible.`
    );

    if (!confirmed) return;

    try {
      setLoading(status);

      const response = await fetch(
        `/api/admin/disputes/${encodeURIComponent(bookingId)}/resolve`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            status,
            reason: trimmedReason,
            confirmed: true,
          }),
        }
      );

      const data = await response.json().catch(() => null);

      if (!response.ok) {
        throw new Error(
          data?.error || "The dispute resolution could not be completed."
        );
      }

      setSuccess(data?.message || "Dispute resolution confirmed.");
      setReason("");

      router.refresh();
    } catch (error) {
      setError(
        error instanceof Error
          ? error.message
          : "Something went wrong while resolving the dispute."
      );
    } finally {
      setLoading(null);
    }
  }

  return (
    <div className="mt-6 rounded-xl border border-slate-200 bg-white p-5">
      <div className="flex items-start gap-3">
        <div className="rounded-lg bg-amber-100 p-2 text-amber-700">
          <FaExclamationTriangle size={18} />
        </div>

        <div>
          <h3 className="font-semibold text-slate-900">
            Resolve this dispute
          </h3>

          <p className="mt-1 text-sm leading-6 text-slate-600">
            Review the evidence before choosing an outcome. Payluk will
            process the selected resolution.
          </p>
        </div>
      </div>

      <div className="mt-5">
        <label
          htmlFor={`resolution-reason-${bookingId}`}
          className="mb-2 block text-sm font-medium text-slate-700"
        >
          Resolution reason
        </label>

        <textarea
          id={`resolution-reason-${bookingId}`}
          value={reason}
          onChange={(event) => setReason(event.target.value)}
          maxLength={1000}
          rows={4}
          placeholder="Explain why this dispute is being resolved this way..."
          disabled={loading !== null}
          className="w-full rounded-xl border border-slate-300 px-4 py-3 text-sm text-slate-800 outline-none transition focus:border-[#075e3b] focus:ring-2 focus:ring-[#075e3b]/10 disabled:bg-slate-100"
        />

        <p className="mt-1 text-right text-xs text-slate-400">
          {reason.length}/1000
        </p>
      </div>

      {error && (
        <div className="mt-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          {error}
        </div>
      )}

      {success && (
        <div className="mt-4 flex items-start gap-2 rounded-lg border border-green-200 bg-green-50 p-3 text-sm text-green-700">
          <FaCheckCircle className="mt-0.5 shrink-0" />
          <span>{success}</span>
        </div>
      )}

      <div className="mt-5 grid gap-3 sm:grid-cols-2">
        <button
          type="button"
          onClick={() => submitResolution("COMPLETED")}
          disabled={loading !== null}
          className="flex items-center justify-center gap-2 rounded-xl bg-[#075e3b] px-4 py-3 text-sm font-semibold text-white transition hover:bg-[#064b30] disabled:cursor-not-allowed disabled:opacity-60"
        >
          {loading === "COMPLETED" ? (
            <FaSpinner className="animate-spin" />
          ) : (
            <FaCheckCircle />
          )}

          Release to Seller
        </button>

        <button
          type="button"
          onClick={() => submitResolution("REFUNDED")}
          disabled={loading !== null}
          className="flex items-center justify-center gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold text-red-700 transition hover:bg-red-100 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {loading === "REFUNDED" ? (
            <FaSpinner className="animate-spin" />
          ) : (
            <FaUndoAlt />
          )}

          Refund Student
        </button>
      </div>

      <p className="mt-4 text-xs leading-5 text-slate-500">
        If Payluk's response cannot be verified, the request will be
        locked for verification. Do not submit another resolution until
        the escrow status has been checked.
      </p>
    </div>
  );
}