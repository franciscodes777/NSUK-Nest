import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { adminDb } from "@/lib/firebaseAdmin";
import {
  ESCROW_BADGE_STYLES,
  ESCROW_LABELS,
  formatEscrowDate,
  getBookingEscrowStatus,
  toDate,
  type EscrowStatus,
} from "@/lib/escrowStatus";
import {
  ReleaseNowButton,
  ResolveDisputeForm,
  RunAutoReleaseButton,
} from "@/components/AdminEscrowActions";
import {
  FaBalanceScale,
  FaCheckCircle,
  FaClipboardList,
  FaClock,
  FaCreditCard,
  FaExclamationTriangle,
  FaLock,
  FaMoneyBillWave,
  FaUndo,
} from "react-icons/fa";

export const dynamic = "force-dynamic";

type Booking = {
  id: string;
  studentName?: string;
  studentEmail?: string;
  agentName?: string;
  agentEmail?: string;
  propertyName?: string;
  propertyLocation?: string;
  rentAmount?: number;
  paymentProvider?: string;
  paylukEscrowId?: string;
  paylukPaymentToken?: string;
  paylukStatus?: string;
  paylukState?: string;
  paylukTransactionReference?: string | null;
  paymentStatus?: string;
  status?: string;
  bookingStatus?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
  [key: string]: unknown;
};

type EscrowRow = {
  id: string;
  propertyName: string;
  studentName: string;
  studentEmail: string;
  agentName: string;
  agentEmail: string;
  amount: number;
  escrowStatus: EscrowStatus;
  paidAt: Date | null;
  releaseDueAt: Date | null;
  releasedAt: Date | null;
  releasedBy: string | null;
  disputeReason: string | null;
  disputeOpenedAt: Date | null;
  resolutionNote: string | null;
  createdAt: Date | null;
};

function formatDate(value: unknown): string {
  if (!value) return "—";

  try {
    let date: Date;

    if (
      typeof value === "object" &&
      value !== null &&
      "toDate" in value &&
      typeof value.toDate === "function"
    ) {
      date = value.toDate();
    } else if (value instanceof Date) {
      date = value;
    } else if (
      typeof value === "string" ||
      typeof value === "number"
    ) {
      date = new Date(value);
    } else {
      return "—";
    }

    if (Number.isNaN(date.getTime())) return "—";

    return date.toLocaleString("en-NG", {
      day: "numeric",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return "—";
  }
}

function getTimestamp(value: unknown): number {
  if (!value) return 0;

  try {
    if (
      typeof value === "object" &&
      value !== null &&
      "toDate" in value &&
      typeof value.toDate === "function"
    ) {
      return value.toDate().getTime();
    }

    if (value instanceof Date) {
      return value.getTime();
    }

    if (
      typeof value === "string" ||
      typeof value === "number"
    ) {
      const timestamp = new Date(value).getTime();
      return Number.isNaN(timestamp) ? 0 : timestamp;
    }

    return 0;
  } catch {
    return 0;
  }
}

function formatCurrency(value: unknown): string {
  const amount = Number(value || 0);

  return `₦${(Number.isFinite(amount) ? amount : 0).toLocaleString(
    "en-NG",
    {
      minimumFractionDigits: 0,
      maximumFractionDigits: 2,
    }
  )}`;
}

function getPaymentCategory(booking: Booking) {
  const paymentStatus = String(
    booking.paymentStatus || ""
  ).toLowerCase();

  const bookingStatus = String(
    booking.status || booking.bookingStatus || ""
  ).toLowerCase();

  const paylukStatus = String(
    booking.paylukStatus || ""
  )
    .trim()
    .toUpperCase();

  if (
    paymentStatus === "disputed" ||
    bookingStatus === "disputed" ||
    paylukStatus === "DISPUTED" ||
    paylukStatus === "INVESTIGATING"
  ) {
    return "disputed";
  }

  if (
    paymentStatus === "refunded" ||
    bookingStatus === "refunded" ||
    paylukStatus === "REFUNDED"
  ) {
    return "refunded";
  }

  if (
    paymentStatus === "released" ||
    bookingStatus === "completed" ||
    paylukStatus === "COMPLETED"
  ) {
    return "released";
  }

  if (
    paymentStatus === "paid" ||
    bookingStatus === "inspection_pending" ||
    bookingStatus === "release_requested" ||
    paylukStatus === "ONGOING" ||
    paylukStatus === "CLAIMED"
  ) {
    return "held";
  }

  if (
    paymentStatus === "partially_refunded" ||
    bookingStatus === "resolved" ||
    paylukStatus === "SPLIT"
  ) {
    return "resolved";
  }

  return "pending";
}

function StatusBadge({ status }: { status: string }) {
  const styles: Record<string, string> = {
    held: "bg-blue-50 text-blue-700 ring-blue-600/20",
    released: "bg-green-50 text-green-700 ring-green-600/20",
    disputed: "bg-red-50 text-red-700 ring-red-600/20",
    refunded: "bg-orange-50 text-orange-700 ring-orange-600/20",
    resolved: "bg-purple-50 text-purple-700 ring-purple-600/20",
    pending: "bg-yellow-50 text-yellow-700 ring-yellow-600/20",
  };

  const labels: Record<string, string> = {
    held: "Funds held",
    released: "Released",
    disputed: "Disputed",
    refunded: "Refunded",
    resolved: "Resolved",
    pending: "Pending",
  };

  return (
    <span
      className={`inline-flex items-center rounded-full px-3 py-1 text-xs font-semibold ring-1 ring-inset ${
        styles[status] || styles.pending
      }`}
    >
      {labels[status] || "Pending"}
    </span>
  );
}

function StatCard({
  title,
  value,
  description,
  icon: Icon,
}: {
  title: string;
  value: string;
  description: string;
  icon: React.ComponentType<{ className?: string }>;
}) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="flex items-center justify-between">
        <p className="text-sm font-medium text-slate-500">
          {title}
        </p>

        <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-green-50 text-lg text-green-700">
          <Icon />
        </span>
      </div>

      <p className="mt-4 text-2xl font-bold text-slate-900">
        {value}
      </p>

      <p className="mt-1 text-xs text-slate-500">
        {description}
      </p>
    </div>
  );
}

function naira(amount: number) {
  return `₦${amount.toLocaleString("en-NG")}`;
}

function releasedByLabel(value: string | null) {
  switch (value) {
    case "student":
      return "Student confirmed";
    case "auto":
      return "Auto-released";
    case "admin":
      return "Admin";
    case "agent_claim":
      return "Agent claimed on Payluk";
    default:
      return "Payluk";
  }
}

function Badge({ status }: { status: EscrowStatus }) {
  return (
    <span
      className={`inline-block rounded-full px-3 py-1 text-xs font-semibold ${ESCROW_BADGE_STYLES[status]}`}
    >
      {ESCROW_LABELS[status]}
    </span>
  );
}

function Parties({ row }: { row: EscrowRow }) {
  return (
    <div className="mt-2 grid grid-cols-1 gap-1 text-sm text-slate-600 sm:grid-cols-2">
      <p className="min-w-0 wrap-break-word">
        <span className="text-slate-400">Student:</span>{" "}
        {row.studentName}{" "}
        <span className="text-slate-400">
          ({row.studentEmail})
        </span>
      </p>

      <p className="min-w-0 wrap-break-word">
        <span className="text-slate-400">Agent:</span>{" "}
        {row.agentName}{" "}
        <span className="text-slate-400">
          ({row.agentEmail})
        </span>
      </p>
    </div>
  );
}

export default async function AdminPaymentsPage() {
  const session = await auth();

  if (!session?.user?.email) {
    redirect("/login");
  }

  if (session.user.role !== "admin") {
    redirect("/dashboard");
  }

  const [bookingsSnapshot, paylukSnapshot] =
    await Promise.all([
      adminDb.collection("bookings").get(),
      adminDb
        .collection("bookings")
        .where("paymentProvider", "==", "payluk")
        .get(),
    ]);

  const bookings: Booking[] = bookingsSnapshot.docs.map(
    (document) => ({
      id: document.id,
      ...document.data(),
    })
  ) as Booking[];

  bookings.sort(
    (a, b) =>
      getTimestamp(b.createdAt) -
      getTimestamp(a.createdAt)
  );

  const stats = {
    totalBookings: bookings.length,
    totalVolume: 0,
    fundsHeld: 0,
    fundsReleased: 0,
    disputed: 0,
    refunded: 0,
    pending: 0,
    resolved: 0,
  };

  for (const booking of bookings) {
    const amount = Number(booking.rentAmount || 0);
    const category = getPaymentCategory(booking);

    if (Number.isFinite(amount)) {
      stats.totalVolume += amount;

      if (category === "held") {
        stats.fundsHeld += amount;
      }

      if (category === "released") {
        stats.fundsReleased += amount;
      }
    }

    if (category === "disputed") stats.disputed++;
    if (category === "refunded") stats.refunded++;
    if (category === "pending") stats.pending++;
    if (category === "resolved") stats.resolved++;
  }

  const escrowRows: EscrowRow[] = paylukSnapshot.docs.map(
    (document) => {
      const data = document.data();

      return {
        id: document.id,
        propertyName: String(
          data.propertyName || "Accommodation"
        ),
        studentName: String(data.studentName || "Student"),
        studentEmail: String(data.studentEmail || ""),
        agentName: String(data.agentName || "Agent"),
        agentEmail: String(data.agentEmail || ""),
        amount: Number(data.rentAmount || 0),
        escrowStatus: getBookingEscrowStatus(data),
        paidAt: toDate(data.paidAt),
        releaseDueAt: toDate(data.releaseDueAt),
        releasedAt:
          toDate(data.releasedAt) ||
          toDate(data.completedAt) ||
          toDate(data.refundedAt) ||
          toDate(data.resolvedAt),
        releasedBy:
          typeof data.releasedBy === "string"
            ? data.releasedBy
            : null,
        disputeReason:
          typeof data.dispute?.reason === "string"
            ? data.dispute.reason
            : null,
        disputeOpenedAt: toDate(data.dispute?.openedAt),
        resolutionNote:
          typeof data.resolution?.note === "string"
            ? data.resolution.note
            : null,
        createdAt: toDate(data.createdAt),
      };
    }
  );

  const now = Date.now();

  const disputed = escrowRows
    .filter((row) => row.escrowStatus === "disputed")
    .sort(
      (a, b) =>
        (a.disputeOpenedAt?.getTime() || 0) -
        (b.disputeOpenedAt?.getTime() || 0)
    );

  const held = escrowRows
    .filter((row) => row.escrowStatus === "held")
    .sort(
      (a, b) =>
        (a.releaseDueAt?.getTime() || Infinity) -
        (b.releaseDueAt?.getTime() || Infinity)
    );

  const settled = escrowRows
    .filter((row) =>
      ["released", "refunded", "split"].includes(
        row.escrowStatus
      )
    )
    .sort(
      (a, b) =>
        (b.releasedAt?.getTime() ||
          b.createdAt?.getTime() ||
          0) -
        (a.releasedAt?.getTime() ||
          a.createdAt?.getTime() ||
          0)
    )
    .slice(0, 50);

  const sum = (list: EscrowRow[]) =>
    list.reduce((total, row) => total + row.amount, 0);

  const overdueCount = held.filter(
    (row) =>
      row.releaseDueAt &&
      row.releaseDueAt.getTime() <= now
  ).length;

  return (
    <main className="min-h-screen bg-slate-50 px-4 py-8 sm:px-6 lg:px-8">
      <div className="mx-auto max-w-7xl">
        <div className="mb-8 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-sm font-semibold text-green-700">
              NSUK NEST ADMINISTRATION
            </p>

            <h1 className="mt-2 text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
              Payments &amp; Escrow
            </h1>

            <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-500">
              Monitor accommodation bookings, Payluk escrow
              payments, disputes and transaction statuses.
            </p>
          </div>

          <div className="flex flex-col gap-3 sm:items-end">
            <div className="rounded-xl border border-green-100 bg-green-50 px-4 py-3">
              <p className="text-xs font-medium text-green-700">
                Payment Provider
              </p>

              <p className="mt-1 flex items-center gap-2 font-semibold text-green-900">
                <FaCreditCard />
                Payluk Escrow
              </p>
            </div>

            <RunAutoReleaseButton />
          </div>
        </div>

        {/* Overall Payment Statistics */}
        <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <StatCard
            title="Total Bookings"
            value={stats.totalBookings.toLocaleString("en-NG")}
            description="All accommodation bookings"
            icon={FaClipboardList}
          />

          <StatCard
            title="Total Booking Value"
            value={formatCurrency(stats.totalVolume)}
            description="Combined value of all bookings"
            icon={FaMoneyBillWave}
          />

          <StatCard
            title="Funds Held"
            value={formatCurrency(stats.fundsHeld)}
            description="Payments awaiting resolution"
            icon={FaLock}
          />

          <StatCard
            title="Funds Released"
            value={formatCurrency(stats.fundsReleased)}
            description="Payments marked as completed"
            icon={FaCheckCircle}
          />

          <StatCard
            title="Disputed Bookings"
            value={stats.disputed.toLocaleString("en-NG")}
            description="Bookings requiring attention"
            icon={FaExclamationTriangle}
          />

          <StatCard
            title="Refunded Bookings"
            value={stats.refunded.toLocaleString("en-NG")}
            description="Bookings marked as refunded"
            icon={FaUndo}
          />

          <StatCard
            title="Pending Payments"
            value={stats.pending.toLocaleString("en-NG")}
            description="Awaiting payment confirmation"
            icon={FaClock}
          />

          <StatCard
            title="Resolved Bookings"
            value={stats.resolved.toLocaleString("en-NG")}
            description="Resolved or split transactions"
            icon={FaBalanceScale}
          />
        </section>

        {/* Escrow Summary */}
        <section className="mt-10">
          <h2 className="mb-4 text-lg font-bold text-slate-900">
            Payluk Escrow Management
          </h2>

          <div className="mb-8 grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div className="rounded-2xl border border-slate-100 bg-white p-5 shadow-sm">
              <p className="text-sm text-slate-500">
                Disputes to resolve
              </p>
              <p className="mt-1 text-2xl font-bold text-red-600">
                {disputed.length}
              </p>
              <p className="text-sm text-slate-500">
                {naira(sum(disputed))} frozen
              </p>
            </div>

            <div className="rounded-2xl border border-slate-100 bg-white p-5 shadow-sm">
              <p className="text-sm text-slate-500">
                Payments held
              </p>
              <p className="mt-1 text-2xl font-bold text-blue-700">
                {held.length}
              </p>
              <p className="text-sm text-slate-500">
                {naira(sum(held))}
                {overdueCount > 0 &&
                  ` · ${overdueCount} overdue`}
              </p>
            </div>

            <div className="rounded-2xl border border-slate-100 bg-white p-5 shadow-sm">
              <p className="text-sm text-slate-500">
                Settled (latest 50)
              </p>
              <p className="mt-1 text-2xl font-bold text-[#075e3b]">
                {settled.length}
              </p>
              <p className="text-sm text-slate-500">
                {naira(sum(settled))}
              </p>
            </div>
          </div>
        </section>

        {/* Disputes */}
        <section className="mb-10">
          <h2 className="mb-4 text-lg font-bold text-slate-900">
            Disputes ({disputed.length})
          </h2>

          {disputed.length === 0 ? (
            <p className="rounded-2xl border border-slate-100 bg-white p-6 text-sm text-slate-500 shadow-sm">
              No open disputes.
            </p>
          ) : (
            <div className="space-y-4">
              {disputed.map((row) => (
                <article
                  key={row.id}
                  className="rounded-2xl border border-red-100 bg-white p-5 shadow-sm"
                >
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                    <div className="min-w-0">
                      <h3 className="font-bold text-slate-900">
                        {row.propertyName}
                      </h3>

                      <p className="break-all font-mono text-xs text-slate-400">
                        {row.id}
                      </p>
                    </div>

                    <div className="flex items-center gap-3">
                      <span className="font-bold text-slate-900">
                        {naira(row.amount)}
                      </span>
                      <Badge status={row.escrowStatus} />
                    </div>
                  </div>

                  <Parties row={row} />

                  <div className="mt-4 rounded-xl bg-red-50 p-4">
                    <p className="text-xs font-semibold uppercase tracking-wide text-red-700">
                      Student&apos;s report
                      {row.disputeOpenedAt &&
                        ` · ${formatEscrowDate(
                          row.disputeOpenedAt
                        )}`}
                    </p>

                    <p className="mt-1 whitespace-pre-wrap text-sm text-red-900">
                      {row.disputeReason ||
                        "Dispute opened directly on Payluk (no reason recorded in NSUK Nest)."}
                    </p>
                  </div>

                  <ResolveDisputeForm bookingId={row.id} />
                </article>
              ))}
            </div>
          )}
        </section>

        {/* Held Payments */}
        <section className="mb-10">
          <h2 className="mb-4 text-lg font-bold text-slate-900">
            Held payments ({held.length})
          </h2>

          {held.length === 0 ? (
            <p className="rounded-2xl border border-slate-100 bg-white p-6 text-sm text-slate-500 shadow-sm">
              No payments are being held right now.
            </p>
          ) : (
            <div className="space-y-3">
              {held.map((row) => {
                const overdue =
                  row.releaseDueAt !== null &&
                  row.releaseDueAt.getTime() <= now;

                return (
                  <article
                    key={row.id}
                    className="rounded-2xl border border-slate-100 bg-white p-5 shadow-sm"
                  >
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                      <div className="min-w-0">
                        <h3 className="font-bold text-slate-900">
                          {row.propertyName}{" "}
                          <span className="font-semibold text-slate-500">
                            · {naira(row.amount)}
                          </span>
                        </h3>

                        <p className="mt-1 text-sm text-slate-500">
                          Paid {formatEscrowDate(row.paidAt)} ·
                          Auto-release{" "}
                          <span
                            className={
                              overdue
                                ? "font-semibold text-red-600"
                                : ""
                            }
                          >
                            {formatEscrowDate(row.releaseDueAt)}
                            {overdue && " (overdue)"}
                          </span>
                        </p>
                      </div>

                      <ReleaseNowButton bookingId={row.id} />
                    </div>

                    <Parties row={row} />
                  </article>
                );
              })}
            </div>
          )}
        </section>

        {/* Recently Settled */}
        <section className="mb-10">
          <h2 className="mb-4 text-lg font-bold text-slate-900">
            Recently settled
          </h2>

          {settled.length === 0 ? (
            <p className="rounded-2xl border border-slate-100 bg-white p-6 text-sm text-slate-500 shadow-sm">
              Nothing settled yet.
            </p>
          ) : (
            <div className="overflow-x-auto rounded-2xl border border-slate-100 bg-white shadow-sm">
              <table className="w-full min-w-160 text-left text-sm">
                <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-4 py-3">Property</th>
                    <th className="px-4 py-3">Agent</th>
                    <th className="px-4 py-3">Amount</th>
                    <th className="px-4 py-3">Outcome</th>
                    <th className="px-4 py-3">By</th>
                    <th className="px-4 py-3">Date</th>
                  </tr>
                </thead>

                <tbody className="divide-y divide-slate-100">
                  {settled.map((row) => (
                    <tr key={row.id}>
                      <td className="px-4 py-3 font-medium text-slate-900">
                        {row.propertyName}
                      </td>

                      <td className="px-4 py-3 text-slate-600">
                        {row.agentName}
                      </td>

                      <td className="px-4 py-3 text-slate-900">
                        {naira(row.amount)}
                      </td>

                      <td className="px-4 py-3">
                        <Badge status={row.escrowStatus} />
                      </td>

                      <td className="px-4 py-3 text-slate-600">
                        {row.escrowStatus === "released"
                          ? releasedByLabel(row.releasedBy)
                          : "Admin"}
                      </td>

                      <td className="px-4 py-3 text-slate-600">
                        {formatEscrowDate(
                          row.releasedAt || row.createdAt
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* Booking Transactions */}
        <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="flex flex-col gap-2 border-b border-slate-200 px-5 py-5 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-lg font-bold text-slate-900">
                Booking Transactions
              </h2>

              <p className="mt-1 text-sm text-slate-500">
                Payluk escrow records associated with NSUK Nest bookings.
              </p>
            </div>

            <span className="w-fit rounded-lg bg-slate-100 px-3 py-2 text-xs font-semibold text-slate-600">
              {bookings.length} booking
              {bookings.length === 1 ? "" : "s"}
            </span>
          </div>

          {bookings.length === 0 ? (
            <div className="px-6 py-20 text-center">
              <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-green-50 text-2xl text-green-700">
                <FaCreditCard />
              </div>

              <h3 className="mt-5 text-lg font-semibold text-slate-900">
                No payment records yet
              </h3>

              <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-slate-500">
                Accommodation booking and payment records will
                appear here when students create bookings.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[1150px] text-left text-sm">
                <thead className="bg-slate-50 text-xs uppercase tracking-wider text-slate-500">
                  <tr>
                    <th className="px-5 py-4 font-semibold">Booking</th>
                    <th className="px-5 py-4 font-semibold">Student</th>
                    <th className="px-5 py-4 font-semibold">
                      Accommodation Provider
                    </th>
                    <th className="px-5 py-4 font-semibold">Property</th>
                    <th className="px-5 py-4 font-semibold">Amount</th>
                    <th className="px-5 py-4 font-semibold">
                      Payluk Status
                    </th>
                    <th className="px-5 py-4 font-semibold">Payment</th>
                    <th className="px-5 py-4 font-semibold">Created</th>
                  </tr>
                </thead>

                <tbody className="divide-y divide-slate-100">
                  {bookings.map((booking) => {
                    const category =
                      getPaymentCategory(booking);

                    return (
                      <tr
                        key={booking.id}
                        className="transition hover:bg-slate-50"
                      >
                        <td className="px-5 py-5">
                          <p className="font-semibold text-slate-900">
                            {booking.id.slice(0, 10)}
                          </p>

                          <p className="mt-1 text-xs text-slate-400">
                            {booking.paymentProvider ||
                              "Unknown provider"}
                          </p>
                        </td>

                        <td className="px-5 py-5">
                          <p className="font-medium text-slate-900">
                            {booking.studentName || "Unknown student"}
                          </p>

                          <p className="mt-1 text-xs text-slate-500">
                            {booking.studentEmail || "No email"}
                          </p>
                        </td>

                        <td className="px-5 py-5">
                          <p className="font-medium text-slate-900">
                            {booking.agentName || "Unknown provider"}
                          </p>

                          <p className="mt-1 text-xs text-slate-500">
                            {booking.agentEmail || "No email"}
                          </p>
                        </td>

                        <td className="max-w-[200px] px-5 py-5">
                          <p className="truncate font-medium text-slate-900">
                            {booking.propertyName || "Unnamed property"}
                          </p>

                          <p className="mt-1 truncate text-xs text-slate-500">
                            {booking.propertyLocation ||
                              "Location unavailable"}
                          </p>
                        </td>

                        <td className="whitespace-nowrap px-5 py-5 font-semibold text-slate-900">
                          {formatCurrency(booking.rentAmount)}
                        </td>

                        <td className="px-5 py-5">
                          <p className="font-semibold text-slate-700">
                            {booking.paylukStatus || "—"}
                          </p>

                          <p className="mt-1 text-xs text-slate-500">
                            {booking.paylukState || "—"}
                          </p>
                        </td>

                        <td className="px-5 py-5">
                          <StatusBadge status={category} />
                        </td>

                        <td className="whitespace-nowrap px-5 py-5 text-xs text-slate-500">
                          {formatDate(booking.createdAt)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* Escrow Information */}
        <section className="mt-8 rounded-2xl border border-green-100 bg-green-50 p-5 sm:p-6">
          <div className="flex items-start gap-3">
            <FaLock className="mt-1 shrink-0 text-xl text-green-700" />

            <div>
              <h2 className="font-semibold text-green-950">
                Payluk Escrow Monitoring
              </h2>

              <p className="mt-2 max-w-3xl text-sm leading-6 text-green-900/80">
                Payments are tracked through their Payluk escrow
                status. Funds marked as held are not counted as
                released. Disputed bookings are separated for
                administrative attention. Use the escrow controls
                above to manage releases and dispute resolutions.
              </p>
            </div>
          </div>
        </section>
      </div>
    </main>
  );
}