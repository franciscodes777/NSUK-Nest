import "server-only";

import {
  paylukRequest,
  type PaylukEscrow,
  type PaylukDisputeEntry,
} from "@/lib/payluk";

/**
 * Additional fields returned by Payluk's escrow verification endpoint.
 */
export type PaylukVerifiedEscrow = PaylukEscrow & {
  isSeller?: boolean;
  dispute?: PaylukDisputeEntry[] | null;
};

/**
 * Response returned after a student submits a dispute.
 */
export type PaylukDisputeSubmissionResponse =
  PaylukEscrow & {
    dispute?: PaylukDisputeEntry[] | null;
  };

/**
 * Verify an escrow using its payment token.
 *
 * Payluk endpoint:
 * GET /v1/escrow/verify/{paymentToken}
 *
 * This operation does not create a dispute or move funds.
 */
export async function verifyPaylukEscrow(
  paymentToken: string
): Promise<PaylukVerifiedEscrow> {
  const normalizedToken = paymentToken.trim();

  if (!normalizedToken) {
    throw new Error(
      "A Payluk payment token is required."
    );
  }

  return paylukRequest<PaylukVerifiedEscrow>(
    `/v1/escrow/verify/${encodeURIComponent(
      normalizedToken
    )}`
  );
}

/**
 * Submit a buyer dispute to Payluk.
 *
 * Payluk endpoint:
 * POST /v1/escrow/submit-dispute/{paymentToken}
 *
 * Required:
 * - Payment token
 * - Buyer's Payluk customer ID
 * - Dispute message
 *
 * Optional:
 * - Evidence file
 *
 * The customer-id header identifies the buyer submitting
 * the dispute.
 *
 * This function does not resolve, refund, or release escrow funds.
 */
export async function submitPaylukDispute(
  paymentToken: string,
  buyerCustomerId: string,
  message: string,
  file?: File | null
): Promise<PaylukDisputeSubmissionResponse> {
  const normalizedToken = paymentToken.trim();
  const normalizedCustomerId = buyerCustomerId.trim();
  const normalizedMessage = message.trim();

  if (!normalizedToken) {
    throw new Error(
      "A Payluk payment token is required."
    );
  }

  if (!normalizedCustomerId) {
    throw new Error(
      "The buyer's Payluk customer ID is required."
    );
  }

  if (normalizedMessage.length < 10) {
    throw new Error(
      "Please provide a dispute explanation of at least 10 characters."
    );
  }

  if (normalizedMessage.length > 3000) {
    throw new Error(
      "Your dispute explanation cannot exceed 3000 characters."
    );
  }

  const formData = new FormData();

  formData.append("message", normalizedMessage);

  if (file && file.size > 0) {
    formData.append("file", file);
  }

  return paylukRequest<PaylukDisputeSubmissionResponse>(
    `/v1/escrow/submit-dispute/${encodeURIComponent(
      normalizedToken
    )}`,
    {
      method: "POST",
      headers: {
        "customer-id": normalizedCustomerId,
      },
      body: formData,
    }
  );
}