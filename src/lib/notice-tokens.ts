import "server-only";

import { createHmac, timingSafeEqual } from "node:crypto";

import { SubmissionConfigurationError } from "@/lib/submission-crypto";

const CLAIM_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SIGNATURE_PATTERN = /^[A-Za-z0-9_-]{43}$/;

function noticeSecret() {
  const secret = process.env.SUBMISSION_HASH_SECRET;
  if (!secret || secret.length < 32) throw new SubmissionConfigurationError();
  return secret;
}

function signature(claimId: string, purpose: string) {
  return createHmac("sha256", noticeSecret())
    .update(`hello-crawler:${purpose}:${claimId}`)
    .digest("base64url");
}

export function createNoticeActionToken(claimId: string, purpose: "unsubscribe") {
  if (!CLAIM_ID_PATTERN.test(claimId)) throw new Error("Invalid notice claim ID.");
  return `${claimId}.${signature(claimId, purpose)}`;
}

export function verifyNoticeActionToken(token: string, purpose: "unsubscribe") {
  const [claimId, suppliedSignature, extra] = token.split(".");
  if (extra || !claimId || !suppliedSignature) return null;
  if (!CLAIM_ID_PATTERN.test(claimId) || !SIGNATURE_PATTERN.test(suppliedSignature)) return null;

  const expected = Buffer.from(signature(claimId, purpose));
  const supplied = Buffer.from(suppliedSignature);
  if (expected.length !== supplied.length || !timingSafeEqual(expected, supplied)) return null;
  return claimId;
}
