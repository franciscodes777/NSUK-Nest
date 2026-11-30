import { auth } from "@/auth";
import { adminDb } from "@/lib/firebaseAdmin";
import { listPaylukDisputes } from "@/lib/payluk";
import DisputeResolutionForm from "@/components/admin/DisputeResolutionForm";
import { redirect } from "next/navigation";
import {
  FaExclamationTriangle,
  FaFileAlt,
  FaExternalLinkAlt,
  FaInbox,
} from "react-icons/fa";

export const dynamic = "force-dynamic";

type BookingRecord = {
  id: string;
  paylukEscrowId?: string;
  studentName?: string;
  studentEmail?: string;
  agentName?: string;
  propertyName?: string;
  rentAmount?: number;
};

type DisputeEntry = {
  name?: string;
  profile?: string;
  message?: string;
  proofUrl?: string;
  type?: string;
  createdAt?: string | number | null;
};

type DisputeRecord = {
  id?: string;
  amount?: number;
  purpose?: string;
  description?: string;
  status?: string;
  state?: string;
  createdAt?: string | number | null;

  dispute?:
    | DisputeEntry[]
    | Record<string, DisputeEntry>
    | null;

  buyer?: DisputeEntry;
  seller?: DisputeEntry;
  admin?: DisputeEntry;
};

function formatDate(value?: string | number | null) {
  if (value === undefined || value === null || value === "") {
    return "Not available";
  }

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return "Not available";
  }

  return date.toLocaleString("en-NG", {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

function formatAmount(value?: number) {
  const amount = Number(value || 0);

  return `₦${amount.toLocaleString("en-NG")}`;
}

function statusStyle(status?: string) {
  const normalized = (status || "").toUpperCase();

  if (normalized === "DISPUTED") {
    return "bg-red-100 text-red-700";
  }

  if (normalized === "INVESTIGATING") {
    return "bg-amber-100 text-amber-700";
  }

  return "bg-slate-100 text-slate-700";
}

/**
 * Normalize Payluk dispute evidence.
 *
 * Supports:
 * 1. Existing array-based dispute entries.
 * 2. Participant-based buyer/seller/admin objects.
 * 3. Individual participant objects.
 *
 * This keeps the UI compatible with different response shapes.
 */
function getDisputeEntries(
  dispute: DisputeRecord
): DisputeEntry[] {
  const raw = dispute.dispute;

  if (Array.isArray(raw)) {
    return raw;
  }

  if (raw && typeof raw === "object") {
    const participants = ["buyer", "seller", "admin"];

    const participantEntries = participants.flatMap((role) => {
      const value = raw[role];

      if (!value || typeof value !== "object") {
        return [];
      }

      return [
        {
          ...(value as DisputeEntry),
          type: (value as DisputeEntry).type || role,
        },
      ];
    });

    if (participantEntries.length > 0) {
      return participantEntries;
    }

    const singleEntry = raw as DisputeEntry;

    if (
      singleEntry.message ||
      singleEntry.proofUrl ||
      singleEntry.name
    ) {
      return [singleEntry];
    }

    return Object.entries(raw).flatMap(([role, value]) => {
      if (!value || typeof value !== "object") {
        return [];
      }

      return [
        {
          ...(value as DisputeEntry),
          type: (value as DisputeEntry).type || role,
        },
      ];
    });
  }

  const topLevelParticipants = [
    { role: "buyer", entry: dispute.buyer },
    { role: "seller", entry: dispute.seller },
    { role: "admin", entry: dispute.admin },
  ];

  return topLevelParticipants.flatMap(({ role, entry }) => {
    if (!entry) return [];

    return [
      {
        ...entry,
        type: entry.type || role,
      },
    ];
  });
}

export default async function AdminDisputesPage() {
  const session = await auth();

  if (!session?.user?.email) {
    redirect("/login");
  }

  if (session.user.role !== "admin") {
    redirect("/dashboard");
  }

  let disputes: DisputeRecord[] = [];
  let bookings: BookingRecord[] = [];
  let errorMessage = "";

  try {
    const [disputeResponse, bookingSnapshot] = await Promise.all([
      listPaylukDisputes(1, 20),
      adminDb.collection("bookings").get(),
    ]);

    disputes = disputeResponse.data ?? [];

    bookings = bookingSnapshot.docs.map((doc) => ({
      id: doc.id,
      ...(doc.data() as Omit<BookingRecord, "id">),
    }));
  } catch (error) {
    console.error("Admin dispute queue error:", error);

    errorMessage =
      error instanceof Error
        ? error.message
        : "Unable to retrieve Payluk disputes.";
  }

  const bookingByEscrowId = new Map<string, BookingRecord>(
    bookings
      .filter((booking) => booking.paylukEscrowId)
      .map((booking) => [
        booking.paylukEscrowId as string,
        booking,
      ])
  );

  const activeDisputes = disputes.filter((dispute) => {
    const status = (dispute.status || "").toUpperCase();

    return (
      status === "DISPUTED" ||
      status === "INVESTIGATING"
    );
  });

  const linkedBookings = activeDisputes.filter((dispute) =>
    bookingByEscrowId.has(String(dispute.id || ""))
  ).length;

  return (
    <main className="min-h-screen bg-slate-50 px-4 py-8 sm:px-6 lg:px-8">
      <div className="mx-auto max-w-7xl">

        <div className="mb-8">
          <div className="flex items-center gap-3">
            <div className="rounded-xl bg-red-100 p-3 text-red-700">
              <FaExclamationTriangle size={22} />
            </div>

            <div>
              <h1 className="text-2xl font-bold text-slate-900 sm:text-3xl">
                Escrow Disputes
              </h1>

              <p className="mt-1 text-sm text-slate-500">
                Review Payluk disputes and supporting evidence.
              </p>
            </div>
          </div>
        </div>

        <section className="mb-8 grid gap-4 sm:grid-cols-3">

          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <p className="text-sm text-slate-500">
              Total Disputes Retrieved
            </p>

            <p className="mt-2 text-3xl font-bold text-slate-900">
              {disputes.length}
            </p>
          </div>

          <div className="rounded-2xl border border-red-100 bg-white p-5 shadow-sm">
            <p className="text-sm text-slate-500">
              Active Disputes
            </p>

            <p className="mt-2 text-3xl font-bold text-red-600">
              {activeDisputes.length}
            </p>
          </div>

          <div className="rounded-2xl border border-green-100 bg-white p-5 shadow-sm">
            <p className="text-sm text-slate-500">
              Linked NSUK Nest Bookings
            </p>

            <p className="mt-2 text-3xl font-bold text-[#075e3b]">
              {linkedBookings}
            </p>
          </div>

        </section>

        {errorMessage && (
          <div className="mb-6 rounded-xl border border-red-200 bg-red-50 p-4">
            <div className="flex items-start gap-3 text-red-700">
              <FaExclamationTriangle className="mt-1 shrink-0" />

              <div>
                <p className="font-semibold">
                  Could not load Payluk disputes
                </p>

                <p className="mt-1 text-sm">
                  {errorMessage}
                </p>
              </div>
            </div>
          </div>
        )}

        <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">

          <div className="border-b border-slate-100 px-6 py-5">
            <h2 className="font-semibold text-slate-900">
              Active Dispute Queue
            </h2>

            <p className="mt-1 text-sm text-slate-500">
              Only disputes currently marked DISPUTED or INVESTIGATING
              are displayed here.
            </p>
          </div>

          {activeDisputes.length === 0 ? (
            <div className="px-6 py-16 text-center">
              <FaInbox
                size={34}
                className="mx-auto text-slate-300"
              />

              <h3 className="mt-4 font-semibold text-slate-800">
                No active disputes
              </h3>

              <p className="mt-2 text-sm text-slate-500">
                New Payluk disputes will appear here when retrieved.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100">

              {activeDisputes.map((dispute, index) => {
                const escrowId = String(dispute.id || "");

                const booking = bookingByEscrowId.get(escrowId);

                const entries = getDisputeEntries(dispute);

                return (
                  <article
                    key={escrowId || index}
                    className="p-6"
                  >

                    <div className="flex flex-col justify-between gap-4 lg:flex-row">

                      <div>
                        <div className="flex flex-wrap items-center gap-3">

                          <span
                            className={`rounded-full px-3 py-1 text-xs font-semibold ${statusStyle(dispute.status)}`}
                          >
                            {dispute.status || "UNKNOWN"}
                          </span>

                          <span className="text-xs text-slate-400">
                            {formatDate(dispute.createdAt)}
                          </span>

                        </div>

                        <h3 className="mt-3 text-lg font-semibold text-slate-900">
                          {dispute.purpose || "Accommodation escrow"}
                        </h3>

                        <p className="mt-1 break-all font-mono text-xs text-slate-500">
                          Escrow ID: {escrowId || "Not provided"}
                        </p>
                      </div>

                      <div className="lg:text-right">
                        <p className="text-sm text-slate-500">
                          Escrow Amount
                        </p>

                        <p className="mt-1 text-2xl font-bold text-slate-900">
                          {formatAmount(dispute.amount)}
                        </p>
                      </div>

                    </div>

                    <div className="mt-6 grid gap-4 rounded-xl bg-slate-50 p-4 sm:grid-cols-2 lg:grid-cols-4">

                      <div>
                        <p className="text-xs text-slate-500">
                          Student
                        </p>

                        <p className="mt-1 text-sm font-medium text-slate-900">
                          {booking?.studentName || "Not linked"}
                        </p>

                        <p className="mt-1 break-all text-xs text-slate-500">
                          {booking?.studentEmail || ""}
                        </p>
                      </div>

                      <div>
                        <p className="text-xs text-slate-500">
                          Agent
                        </p>

                        <p className="mt-1 text-sm font-medium text-slate-900">
                          {booking?.agentName || "Not linked"}
                        </p>
                      </div>

                      <div>
                        <p className="text-xs text-slate-500">
                          Property
                        </p>

                        <p className="mt-1 text-sm font-medium text-slate-900">
                          {booking?.propertyName || "Not linked"}
                        </p>
                      </div>

                      <div>
                        <p className="text-xs text-slate-500">
                          Payluk Escrow State
                        </p>

                        <p className="mt-1 text-sm font-medium text-slate-900">
                          {dispute.state || "Not provided"}
                        </p>
                      </div>

                    </div>

                    {dispute.description && (
                      <div className="mt-5">
                        <p className="text-sm font-semibold text-slate-800">
                          Escrow Description
                        </p>

                        <p className="mt-2 text-sm leading-6 text-slate-600">
                          {dispute.description}
                        </p>
                      </div>
                    )}

                    <div className="mt-6">

                      <h4 className="flex items-center gap-2 font-semibold text-slate-900">
                        <FaFileAlt className="text-slate-400" />
                        Dispute Messages and Evidence
                      </h4>

                      {entries.length === 0 ? (
                        <p className="mt-3 text-sm text-slate-500">
                          No dispute messages or evidence were returned by Payluk.
                        </p>
                      ) : (
                        <div className="mt-4 space-y-4">

                          {entries.map((entry, entryIndex) => (
                            <div
                              key={`${escrowId}-${entryIndex}`}
                              className="rounded-xl border border-slate-200 p-4"
                            >

                              <div className="flex flex-wrap items-center justify-between gap-2">

                                <div>
                                  <p className="text-sm font-semibold text-slate-900">
                                    {entry.name || "Unknown participant"}
                                  </p>

                                  <p className="mt-1 text-xs capitalize text-slate-500">
                                    {entry.type || "Participant"}
                                  </p>
                                </div>

                                <span className="text-xs text-slate-400">
                                  {formatDate(entry.createdAt)}
                                </span>

                              </div>

                              {entry.message && (
                                <p className="mt-3 whitespace-pre-wrap text-sm leading-6 text-slate-700">
                                  {entry.message}
                                </p>
                              )}

                              {entry.proofUrl && (
                                <a
                                  href={entry.proofUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="mt-4 inline-flex items-center gap-2 text-sm font-medium text-[#075e3b] hover:underline"
                                >
                                  View supporting evidence
                                  <FaExternalLinkAlt size={11} />
                                </a>
                              )}

                            </div>
                          ))}

                        </div>
                      )}

                    </div>

                    {booking ? (
                      <div className="mt-6">
                        <DisputeResolutionForm
                          bookingId={booking.id}
                        />
                      </div>
                    ) : (
                      <div className="mt-6 rounded-xl border border-amber-200 bg-amber-50 p-4">
                        <p className="text-sm leading-6 text-amber-800">
                          This Payluk dispute is not linked to an NSUK Nest
                          booking. Resolution controls are unavailable because
                          the associated booking could not be identified.
                        </p>
                      </div>
                    )}

                  </article>
                );
              })}

            </div>
          )}

        </section>

        <p className="mt-5 text-xs leading-5 text-slate-400">
          Dispute information is retrieved from Payluk. Resolution controls
          are available only for disputes linked to NSUK Nest bookings.
          Payluk must verify the dispute before any release or refund is
          processed.
        </p>

      </div>
    </main>
  );
}