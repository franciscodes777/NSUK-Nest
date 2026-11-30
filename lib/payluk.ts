import "server-only";

import {
  FieldValue,
  Timestamp,
  type DocumentReference,
} from "firebase-admin/firestore";
import {
  getEscrowStatusFromPayluk,
  toDate,
} from "@/lib/escrowStatus";

type PaylukEnvelope<T> = {
  status?: number;
  message?: string;
  data?: T;
  error?: string | {
    message?: string;
    code?: string;
  };
  code?: string;
};

export type PaylukEscrow = {
  id?: string;
  amount?: number;
  paymentToken?: string;
  status?: string;
  state?: string;
  paidAt?: string | number | null;
  paymentDetails?: {
    status?: string;
    reference?: string;
  } | null;
  [key: string]: unknown;
};

export type PaylukCustomer = {
  customerId?: string;
  id?: string;
  firstname?: string;
  lastname?: string;
  email?: string;
  phone?: string;
  status?: string;
  permissions?: {
    canWithdraw?: boolean;
    canBuy?: boolean;
    canSell?: boolean;
  };
};

type PaylukCustomerList = {
  pagination?: {
    count?: number;
    pages?: number;
    isLastPage?: boolean;
    nextPage?: number | null;
    previousPage?: number | null;
  };
  data?: PaylukCustomer[];
};

export type PaylukCustomerPermissions = {
  canBuy: boolean;
  canSell: boolean;
  canWithdraw?: boolean;
};

export type EnsurePaylukCustomerInput = {
  email: string;
  name: string;
  phone: string;
  countryId?: string;
  existingCustomerId?: string | null;
  permissions: PaylukCustomerPermissions;
};

/* -------------------------------------------------------
   PAYLUK DISPUTE TYPES
------------------------------------------------------- */

export type PaylukDisputeEntry = {
  name?: string;
  profile?: string;
  message?: string;
  proofUrl?: string;
  type?: string;
  createdAt?: string | number | null;
};

export type PaylukDisputeRecord = PaylukEscrow & {
  dispute?: PaylukDisputeEntry[];
  description?: string;
  purpose?: string;
  whoPays?: string;
  fee?: number;
  imageUrl?: string;
  maxDelivery?: number;
  deliveryTimeline?: unknown;
  totalQuantity?: number;
  settlementType?: string;
  milestones?: unknown[];
};

export type PaylukDisputeListResponse = {
  data?: PaylukDisputeRecord[];
  pagination?: {
    count?: number;
    pages?: number;
    total?: number;
    totalPages?: number;
    isLastPage?: boolean;
    nextPage?: number | null;
    previousPage?: number | null;
  };
};

export type PaylukDisputeResolutionStatus =
  | "COMPLETED"
  | "REFUNDED"
  | "SPLIT";

export type ResolvePaylukDisputeInput = {
  resolution: string;
  status: PaylukDisputeResolutionStatus;
  sellerAmount?: number;
  buyerAmount?: number;
  additionalFeeRefundable?: boolean;
  file?: File | Blob;
};

export type PaylukDisputeResolutionResponse = PaylukEscrow & {
  dispute?: PaylukDisputeEntry[];
};

/* -------------------------------------------------------
   PAYLUK ERRORS
------------------------------------------------------- */

export class PaylukApiError extends Error {
  statusCode: number;
  endpoint: string;
  method: string;
  apiStatus?: number;
  errorCode?: string;

  constructor(
    message: string,
    statusCode: number,
    endpoint = "",
    method = "GET",
    apiStatus?: number,
    errorCode?: string
  ) {
    super(message);

    this.name = "PaylukApiError";
    this.statusCode = statusCode;
    this.endpoint = endpoint;
    this.method = method;
    this.apiStatus = apiStatus;
    this.errorCode = errorCode;
  }
}

/* -------------------------------------------------------
   PAYLUK CONFIGURATION
------------------------------------------------------- */

export function getPaylukConfig() {
  const secretKey = process.env.PAYLUK_SECRET_KEY?.trim();

  if (!secretKey) {
    throw new Error(
      "PAYLUK_SECRET_KEY is not configured on the server."
    );
  }

  const isTestKey = secretKey.startsWith("sk_test_");
  const isLiveKey = secretKey.startsWith("sk_live_");

  if (!isTestKey && !isLiveKey) {
    throw new Error(
      "PAYLUK_SECRET_KEY must start with sk_test_ or sk_live_."
    );
  }

  const defaultBaseUrl = isTestKey
    ? "https://staging.api.payluk.ng"
    : "https://api.payluk.ng";

  const baseUrl = (
    process.env.PAYLUK_API_BASE_URL?.trim() || defaultBaseUrl
  ).replace(/\/+$/, "");

  if (
    isTestKey &&
    !baseUrl.includes("staging.api.payluk.ng")
  ) {
    throw new Error(
      "A Payluk test key must use https://staging.api.payluk.ng."
    );
  }

  if (
    isLiveKey &&
    baseUrl.includes("staging.api.payluk.ng")
  ) {
    throw new Error(
      "A Payluk live key cannot use the staging API."
    );
  }

  return {
    secretKey,
    baseUrl,
    environment: isTestKey ? "test" : "live",
  };
}

/* -------------------------------------------------------
   SAFE ERROR HANDLING
------------------------------------------------------- */

function getSafeErrorDetails(body: unknown): {
  message?: string;
  code?: string;
  apiStatus?: number;
} {
  if (!body || typeof body !== "object") {
    return {};
  }

  const response = body as Record<string, unknown>;

  const nestedError =
    response.error &&
    typeof response.error === "object"
      ? (response.error as Record<string, unknown>)
      : null;

  const message =
    typeof response.message === "string"
      ? response.message
      : typeof response.error === "string"
        ? response.error
        : typeof nestedError?.message === "string"
          ? nestedError.message
          : undefined;

  const code =
    typeof response.code === "string"
      ? response.code
      : typeof nestedError?.code === "string"
        ? nestedError.code
        : undefined;

  const apiStatus =
    typeof response.status === "number"
      ? response.status
      : undefined;

  return {
    message,
    code,
    apiStatus,
  };
}

/* -------------------------------------------------------
   PAYLUK REQUEST HELPER
------------------------------------------------------- */

export async function paylukRequest<T>(
  path: string,
  init: RequestInit = {}
): Promise<T> {
  const { secretKey, baseUrl, environment } =
    getPaylukConfig();

  const method = (init.method || "GET").toUpperCase();
  const endpoint = path.split("?")[0];

  const headers = new Headers(init.headers);

  headers.set("Authorization", `Bearer ${secretKey}`);

  let response: Response;

  try {
    response = await fetch(`${baseUrl}${path}`, {
      ...init,
      headers,
      cache: "no-store",
      signal: AbortSignal.timeout(20000),
    });
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : "Unknown network error";

    console.error("[Payluk] Network request failed", {
      environment,
      method,
      endpoint,
      errorName:
        error instanceof Error
          ? error.name
          : "UnknownError",
      message,
    });

    throw error;
  }

  let body: PaylukEnvelope<T> | null = null;

  try {
    body = (await response.json()) as PaylukEnvelope<T>;
  } catch {
    body = null;
  }

  const safeDetails = getSafeErrorDetails(body);

  if (!response.ok || !body) {
    const message =
      safeDetails.message ||
      `Payluk request failed with HTTP ${response.status}.`;

    console.error("[Payluk] HTTP request rejected", {
      environment,
      method,
      endpoint,
      httpStatus: response.status,
      httpStatusText: response.statusText,
      apiStatus: safeDetails.apiStatus ?? null,
      errorCode: safeDetails.code ?? null,
      message,
      responseWasValidJson: body !== null,
    });

    throw new PaylukApiError(
      message,
      response.status,
      endpoint,
      method,
      safeDetails.apiStatus,
      safeDetails.code
    );
  }

  if (
    typeof body.status === "number" &&
    body.status >= 400
  ) {
    const message =
      safeDetails.message ||
      "Payluk rejected the request.";

    console.error("[Payluk] API-level request rejected", {
      environment,
      method,
      endpoint,
      httpStatus: response.status,
      httpStatusText: response.statusText,
      apiStatus: body.status,
      errorCode: safeDetails.code ?? null,
      message,
    });

    throw new PaylukApiError(
      message,
      response.status,
      endpoint,
      method,
      body.status,
      safeDetails.code
    );
  }

  return body.data as T;
}

/* -------------------------------------------------------
   CUSTOMER MANAGEMENT
------------------------------------------------------- */

export async function findPaylukCustomerByEmail(
  email: string
): Promise<PaylukCustomer | null> {
  const normalizedEmail = email.trim().toLowerCase();

  if (!normalizedEmail) {
    throw new Error(
      "An email address is required to find a Payluk customer."
    );
  }

  const query = new URLSearchParams({
    email: normalizedEmail,
  });

  try {
    const result = await paylukRequest<
      PaylukCustomerList | PaylukCustomer[]
    >(`/v1/customers?${query.toString()}`);

    const customers = Array.isArray(result)
      ? result
      : Array.isArray(result?.data)
        ? result.data
        : [];

    return (
      customers.find(
        (customer) =>
          customer.email?.trim().toLowerCase() ===
          normalizedEmail
      ) || null
    );
  } catch (error) {
    if (
      error instanceof PaylukApiError &&
      error.statusCode === 400
    ) {
      return null;
    }

    throw error;
  }
}

export async function createPaylukCustomer(input: {
  email: string;
  name: string;
  phone: string;
  countryId?: string;
}): Promise<PaylukCustomer> {
  const email = input.email.trim().toLowerCase();

  const nameParts = input.name
    .trim()
    .split(/\s+/)
    .filter(Boolean);

  const firstname = nameParts[0] || "";
  const lastname = nameParts.slice(1).join(" ") || firstname;

  const phone = input.phone.replace(/\D/g, "");

  if (!email) {
    throw new Error(
      "An email address is required to create a Payluk customer."
    );
  }

  if (!firstname) {
    throw new Error(
      "A name is required to create a Payluk customer."
    );
  }

  if (!phone) {
    throw new Error(
      "Add a valid phone number to your profile before continuing with Payluk."
    );
  }

  const payload = {
    firstname,
    lastname,
    email,
    phone,
  };

  const customer = await paylukRequest<PaylukCustomer>(
    "/v1/customer/create",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
    }
  );

  const customerId = customer?.customerId || customer?.id;

  if (!customerId) {
    throw new Error(
      "Payluk did not return a customer ID."
    );
  }

  return {
    ...customer,
    customerId,
  };
}

export async function setPaylukCustomerPermissions(
  customerId: string,
  permissions: PaylukCustomerPermissions
): Promise<PaylukCustomer | null> {
  if (!customerId.trim()) {
    throw new Error(
      "A Payluk customer ID is required to update permissions."
    );
  }

  const result = await paylukRequest<PaylukCustomer>(
    `/v1/customer/permissions/${encodeURIComponent(customerId)}`,
    {
      method: "PUT",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        canBuy: permissions.canBuy,
        canSell: permissions.canSell,
        ...(permissions.canWithdraw !== undefined
          ? { canWithdraw: permissions.canWithdraw }
          : {}),
      }),
    }
  );

  return result || null;
}

export async function ensurePaylukCustomer(
  input: EnsurePaylukCustomerInput
): Promise<string> {
  let customer: PaylukCustomer | null = null;

  if (input.existingCustomerId?.trim()) {
    const customerId = input.existingCustomerId.trim();

    await setPaylukCustomerPermissions(
      customerId,
      input.permissions
    );

    return customerId;
  }

  const existing = await findPaylukCustomerByEmail(
    input.email
  );

  customer = existing;

  if (!customer) {
    customer = await createPaylukCustomer({
      email: input.email,
      name: input.name,
      phone: input.phone,
    });
  }

  const customerId = customer.customerId || customer.id;

  if (!customerId) {
    throw new Error(
      "Payluk did not return a customer ID."
    );
  }

  const currentPermissions = customer.permissions;

  const permissionsNeedUpdating =
    !currentPermissions ||
    currentPermissions.canBuy !== input.permissions.canBuy ||
    currentPermissions.canSell !== input.permissions.canSell ||
    (input.permissions.canWithdraw !== undefined &&
      currentPermissions.canWithdraw !==
        input.permissions.canWithdraw);

  if (permissionsNeedUpdating) {
    await setPaylukCustomerPermissions(
      customerId,
      input.permissions
    );
  }

  return customerId;
}

/* -------------------------------------------------------
   ADMIN DISPUTE MANAGEMENT
------------------------------------------------------- */

/**
 * Fetch the current escrow state directly from Payluk.
 */
export async function verifyPaylukEscrow(
  paymentToken: string
): Promise<PaylukEscrow> {
  return paylukRequest<PaylukEscrow>(
    `/v1/escrow/verify/${encodeURIComponent(paymentToken)}`
  );
}

/**
 * Buyer confirms they are satisfied. Payluk releases the held
 * funds to the seller and closes the escrow.
 */
export async function confirmPaylukEscrow(
  escrowId: string,
  buyerCustomerId: string
): Promise<PaylukEscrow> {
  return paylukRequest<PaylukEscrow>(
    `/v1/escrow/confirm-payment/${encodeURIComponent(escrowId)}`,
    {
      method: "POST",
      headers: {
        "customer-id": buyerCustomerId,
      },
    }
  );
}

/**
 * Buyer opens a dispute. Funds stay frozen until the merchant
 * resolves it.
 */
export async function submitPaylukDispute(
  paymentToken: string,
  buyerCustomerId: string,
  message: string
): Promise<PaylukEscrow> {
  const form = new FormData();
  form.append("message", message);

  return paylukRequest<PaylukEscrow>(
    `/v1/escrow/submit-dispute/${encodeURIComponent(paymentToken)}`,
    {
      method: "POST",
      headers: {
        "customer-id": buyerCustomerId,
      },
      body: form,
    }
  );
}

/**
 * Retrieve disputes across the merchant account.
 *
 * Diagnostic logging records only response structure and
 * pagination metadata, not customer or payment information.
 */
export async function listPaylukDisputes(
  page = 1,
  limit = 10
): Promise<PaylukDisputeListResponse> {
  if (!Number.isInteger(page) || page < 1) {
    throw new Error("Dispute page must be a positive integer.");
  }

  if (
    !Number.isInteger(limit) ||
    limit < 1 ||
    limit > 20
  ) {
    throw new Error(
      "Dispute limit must be between 1 and 20."
    );
  }

  const query = new URLSearchParams({
    page: String(page),
    limit: String(limit),
  });

  const result = await paylukRequest<PaylukDisputeListResponse>(
    `/v1/escrow/all-dispute?${query.toString()}`
  );

  const resultObject =
    result && typeof result === "object"
      ? (result as unknown as Record<string, unknown>)
      : null;

  const records = Array.isArray(result?.data)
    ? result.data
    : [];

  const firstRecord = records[0] as
    | Record<string, unknown>
    | undefined;

  const dispute = firstRecord?.dispute;

  let disputeShape = "missing";
  let disputeKeys: string[] = [];
  let evidenceEntryKeys: string[] = [];

  if (Array.isArray(dispute)) {
    disputeShape = "array";

    const firstEntry = dispute[0];

    if (
      firstEntry &&
      typeof firstEntry === "object"
    ) {
      evidenceEntryKeys = Object.keys(firstEntry);
    }
  } else if (
    dispute &&
    typeof dispute === "object"
  ) {
    disputeShape = "object";

    disputeKeys = Object.keys(dispute);

    const firstValue = Object.values(dispute)[0];

    if (
      firstValue &&
      typeof firstValue === "object"
    ) {
      evidenceEntryKeys = Object.keys(firstValue);
    }
  } else if (dispute === null) {
    disputeShape = "null";
  }

  const participantKeys = [
    "buyer",
    "seller",
    "admin",
  ].filter(
    (key) =>
      firstRecord?.[key] !== null &&
      typeof firstRecord?.[key] === "object"
  );

  const candidateArrayCounts = resultObject
    ? Object.fromEntries(
        ["data", "disputes", "items", "records", "results"].map(
          (key) => [
            key,
            Array.isArray(resultObject[key])
              ? (resultObject[key] as unknown[]).length
              : null,
          ]
        )
      )
    : {};

  const pagination = result?.pagination;

  console.info("[Payluk] Dispute response structure", {
    page,
    limit,

    resultShape: Array.isArray(result)
      ? "array"
      : resultObject
        ? "object"
        : typeof result,

    resultKeys: resultObject
      ? Object.keys(resultObject)
      : [],

    dataShape: Array.isArray(resultObject?.data)
      ? "array"
      : resultObject?.data === null
        ? "null"
        : typeof resultObject?.data,

    dataKeys:
      resultObject?.data &&
      typeof resultObject.data === "object" &&
      !Array.isArray(resultObject.data)
        ? Object.keys(
            resultObject.data as Record<string, unknown>
          )
        : [],

    candidateArrayCounts,
    recordCount: records.length,

    pagination: pagination
      ? {
          count: pagination.count ?? null,
          pages: pagination.pages ?? null,
          total: pagination.total ?? null,
          totalPages: pagination.totalPages ?? null,
          isLastPage: pagination.isLastPage ?? null,
          nextPage: pagination.nextPage ?? null,
          previousPage: pagination.previousPage ?? null,
        }
      : null,

    firstRecordKeys: firstRecord
      ? Object.keys(firstRecord)
      : [],

    disputeShape,
    disputeKeys,
    evidenceEntryKeys,
    topLevelParticipantKeys: participantKeys,
  });

  return result;
}

/**
 * Resolve a Payluk dispute.
 *
 * COMPLETED: releases funds to the seller.
 * REFUNDED: returns funds to the buyer.
 * SPLIT: divides the remaining escrow balance.
 *
 * The caller must verify the current Payluk escrow status
 * and remaining held balance before calling this.
 */
export async function resolvePaylukDispute(
  escrowId: string,
  input: ResolvePaylukDisputeInput
): Promise<PaylukDisputeResolutionResponse> {
  const normalizedEscrowId = escrowId.trim();
  const resolution = input.resolution.trim();

  if (!normalizedEscrowId) {
    throw new Error(
      "A Payluk escrow ID is required to resolve a dispute."
    );
  }

  if (!resolution) {
    throw new Error(
      "A resolution explanation is required."
    );
  }

  if (
    !["COMPLETED", "REFUNDED", "SPLIT"].includes(
      input.status
    )
  ) {
    throw new Error(
      "Invalid Payluk dispute resolution status."
    );
  }

  if (input.status === "SPLIT") {
    const { sellerAmount, buyerAmount } = input;

    if (
      typeof sellerAmount !== "number" ||
      typeof buyerAmount !== "number" ||
      !Number.isFinite(sellerAmount) ||
      !Number.isFinite(buyerAmount) ||
      sellerAmount < 0 ||
      buyerAmount < 0
    ) {
      throw new Error(
        "Valid seller and buyer amounts are required for a split resolution."
      );
    }

    const hasMoreThanTwoDecimals = (amount: number) =>
      Math.abs(amount * 100 - Math.round(amount * 100)) >
      0.000001;

    if (
      hasMoreThanTwoDecimals(sellerAmount) ||
      hasMoreThanTwoDecimals(buyerAmount)
    ) {
      throw new Error(
        "Split amounts cannot contain more than two decimal places."
      );
    }
  }

  const formData = new FormData();

  formData.append("resolution", resolution);
  formData.append("status", input.status);

  if (input.status === "SPLIT") {
    formData.append(
      "sellerAmount",
      String(input.sellerAmount)
    );

    formData.append(
      "buyerAmount",
      String(input.buyerAmount)
    );
  }

  if (input.additionalFeeRefundable !== undefined) {
    formData.append(
      "additionalFeeRefundable",
      String(input.additionalFeeRefundable)
    );
  }

  if (input.file) {
    formData.append("file", input.file);
  }

  return paylukRequest<PaylukDisputeResolutionResponse>(
    `/v1/escrow/dispute/resolve/${encodeURIComponent(
      normalizedEscrowId
    )}`,
    {
      method: "POST",
      body: formData,
    }
  );
}

/* -------------------------------------------------------
   BOOKING STATUS SYNCHRONIZATION
------------------------------------------------------- */

function getDefaultInspectionDays(): number {
  const days = Number(
    process.env.PAYLUK_INSPECTION_DAYS?.trim() || 7
  );

  return Number.isInteger(days) && days >= 1 && days <= 365
    ? days
    : 7;
}

type BookingSyncResult = {
  status: string;
  paymentStatus: string;
  contactUnlocked: boolean;
  escrowStatus?: string;
  ignored?: boolean;
};

/**
 * Synchronize a booking with Payluk's server-side escrow status.
 *
 * A browser checkout callback alone must never unlock agent contact.
 * Only a recognized funded escrow status unlocks contact.
 *
 * Older Payluk statuses cannot overwrite newer booking statuses.
 *
 * The payment date and release deadline are recorded only once.
 */
export async function syncBookingFromEscrow(
  bookingRef: DocumentReference,
  escrow: PaylukEscrow
): Promise<BookingSyncResult> {
  const paylukStatus = (escrow.status || "")
    .trim()
    .toUpperCase();

  const paylukState = (escrow.state || "")
    .trim()
    .toUpperCase();

  const escrowStatus =
    getEscrowStatusFromPayluk(paylukStatus);

  const common = {
    paylukStatus: paylukStatus || "UNKNOWN",
    paylukState: paylukState || "UNKNOWN",
    escrowStatus,
    paymentCheckedAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
  };

  const statusPriority: Record<string, number> = {
    PENDING: 0,
    ONGOING: 1,
    CLAIMED: 2,
    DISPUTED: 3,
    INVESTIGATING: 3,
    COMPLETED: 4,
    REFUNDED: 4,
    SPLIT: 4,
  };

  return bookingRef.firestore.runTransaction(
    async (transaction): Promise<BookingSyncResult> => {
      const snapshot = await transaction.get(bookingRef);

      if (!snapshot.exists) {
        throw new Error(
          "Cannot synchronize Payluk status: booking does not exist."
        );
      }

      const current = snapshot.data() || {};

      const currentPaylukStatus = String(
        current.paylukStatus || ""
      )
        .trim()
        .toUpperCase();

      const incomingPriority =
        statusPriority[paylukStatus];

      const currentPriority =
        statusPriority[currentPaylukStatus];

      if (incomingPriority === undefined) {
        transaction.update(bookingRef, {
          ...common,
          paylukUnknownStatus: paylukStatus || "UNKNOWN",
        });

        return {
          status: String(current.status || "unknown"),
          paymentStatus: String(
            current.paymentStatus || "unknown"
          ),
          contactUnlocked: current.contactUnlocked === true,
          escrowStatus: String(
            current.escrowStatus || "unknown"
          ),
          ignored: true,
        };
      }

      if (
        currentPriority !== undefined &&
        incomingPriority < currentPriority
      ) {
        transaction.update(bookingRef, common);

        return {
          status: String(current.status || "unknown"),
          paymentStatus: String(
            current.paymentStatus || "unknown"
          ),
          contactUnlocked: current.contactUnlocked === true,
          escrowStatus: String(
            current.escrowStatus || "unknown"
          ),
          ignored: true,
        };
      }

      if (
        ["COMPLETED", "REFUNDED", "SPLIT"].includes(
          currentPaylukStatus
        ) &&
        paylukStatus !== currentPaylukStatus
      ) {
        transaction.update(bookingRef, common);

        return {
          status: String(current.status || "unknown"),
          paymentStatus: String(
            current.paymentStatus || "unknown"
          ),
          contactUnlocked: current.contactUnlocked === true,
          escrowStatus: String(
            current.escrowStatus || "unknown"
          ),
          ignored: true,
        };
      }

      /*
       * Record the payment time and release deadline only
       * the first time Payluk reports a funded escrow.
       */
      const fundingFields: Record<string, unknown> = {};

      const isFunded =
        escrowStatus !== "awaiting_payment";

      const existingPaidAt = toDate(current.paidAt);
      const paylukPaidAt = toDate(escrow.paidAt);

      if (isFunded && !existingPaidAt) {
        const paidAt = paylukPaidAt || new Date();

        fundingFields.paidAt = Timestamp.fromDate(paidAt);
      }

      if (isFunded && !current.releaseDueAt) {
        const paidAt =
          existingPaidAt ||
          paylukPaidAt ||
          new Date();

        const configuredDays =
          Number(current.inspectionPeriodDays);

        const days =
          Number.isInteger(configuredDays) &&
          configuredDays >= 1 &&
          configuredDays <= 365
            ? configuredDays
            : getDefaultInspectionDays();

        fundingFields.releaseDueAt = Timestamp.fromMillis(
          paidAt.getTime() +
            days * 24 * 60 * 60 * 1000
        );
      }

      if (paylukStatus === "REFUNDED") {
        transaction.update(bookingRef, {
          ...common,
          ...fundingFields,
          status: "refunded",
          bookingStatus: "refunded",
          paymentStatus: "refunded",
          inspectionStatus: "refunded",
          contactUnlocked: false,
          refundedAt:
            current.refundedAt ||
            FieldValue.serverTimestamp(),
          paylukUnknownStatus: FieldValue.delete(),
        });

        return {
          status: "refunded",
          paymentStatus: "refunded",
          contactUnlocked: false,
          escrowStatus,
        };
      }

      if (paylukStatus === "SPLIT") {
        transaction.update(bookingRef, {
          ...common,
          ...fundingFields,
          status: "resolved",
          paymentStatus: "partially_refunded",
          contactUnlocked: false,
          resolvedAt:
            current.resolvedAt ||
            FieldValue.serverTimestamp(),
          paylukUnknownStatus: FieldValue.delete(),
        });

        return {
          status: "resolved",
          paymentStatus: "partially_refunded",
          contactUnlocked: false,
          escrowStatus,
        };
      }

      if (
        paylukStatus === "DISPUTED" ||
        paylukStatus === "INVESTIGATING"
      ) {
        transaction.update(bookingRef, {
          ...common,
          ...fundingFields,
          status: "disputed",
          paymentStatus: "paid",
          inspectionStatus: "disputed",
          contactUnlocked: false,
          disputedAt:
            current.disputedAt ||
            FieldValue.serverTimestamp(),
          paylukUnknownStatus: FieldValue.delete(),
        });

        return {
          status: "disputed",
          paymentStatus: "paid",
          contactUnlocked: false,
          escrowStatus,
        };
      }

      if (paylukStatus === "COMPLETED") {
        transaction.update(bookingRef, {
          ...common,
          ...fundingFields,
          status: "completed",
          bookingStatus: "completed",
          paymentStatus: "released",
          inspectionStatus: "completed",
          contactUnlocked: true,
          releasedAt:
            current.releasedAt ||
            FieldValue.serverTimestamp(),
          releasedBy:
            current.releasedBy ||
            "payluk",
          completedAt:
            current.completedAt ||
            FieldValue.serverTimestamp(),
          paylukUnknownStatus: FieldValue.delete(),
        });

        return {
          status: "completed",
          paymentStatus: "released",
          contactUnlocked: true,
          escrowStatus,
        };
      }

      if (paylukStatus === "CLAIMED") {
        transaction.update(bookingRef, {
          ...common,
          ...fundingFields,
          status: "release_requested",
          paymentStatus: "paid",
          contactUnlocked: true,
          claimedAt:
            current.claimedAt ||
            FieldValue.serverTimestamp(),
          paylukUnknownStatus: FieldValue.delete(),
        });

        return {
          status: "release_requested",
          paymentStatus: "paid",
          contactUnlocked: true,
          escrowStatus,
        };
      }

      if (paylukStatus === "ONGOING") {
        transaction.update(bookingRef, {
          ...common,
          ...fundingFields,
          status: "inspection_pending",
          paymentStatus: "paid",
          contactUnlocked: true,
          paylukUnknownStatus: FieldValue.delete(),
        });

        return {
          status: "inspection_pending",
          paymentStatus: "paid",
          contactUnlocked: true,
          escrowStatus,
        };
      }

      transaction.update(bookingRef, {
        ...common,
        status: "pending_payment",
        paymentStatus: "pending",
        contactUnlocked: false,
        paylukUnknownStatus: FieldValue.delete(),
      });

      return {
        status: "pending_payment",
        paymentStatus: "pending",
        contactUnlocked: false,
        escrowStatus,
      };
    }
  );
}