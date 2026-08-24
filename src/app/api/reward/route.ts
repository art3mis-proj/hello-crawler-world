import { apiJson, rejectUnsafeSubmission } from "@/lib/api-response";
import { parseRewardPayload } from "@/lib/experience";
import {
  checkRequestRateLimit,
  isAllowedSameOriginRequest,
  PayloadTooLargeError,
  readLimitedJson,
} from "@/lib/request-security";
import {
  createDownloadToken,
  hashEmail,
  hashToken,
  SubmissionConfigurationError,
} from "@/lib/submission-crypto";
import { sendVerificationEmail } from "@/lib/notice-email";
import { createNoticeActionToken } from "@/lib/notice-tokens";
import {
  createSupabaseServerClient,
  SupabaseConfigurationError,
} from "@/lib/supabase/server";

const SAFE_ERROR = "The reward system is recalibrating. Try again shortly.";

export async function POST(request: Request) {
  if (!isAllowedSameOriginRequest(request)) {
    return apiJson({ ok: false, message: "Request rejected." }, 403);
  }

  const contentTypeError = rejectUnsafeSubmission(request);
  if (contentTypeError) return contentTypeError;

  const rateLimit = checkRequestRateLimit(request);
  if (!rateLimit.allowed) {
    return apiJson(
      { ok: false, message: "Too many attempts. Wait a moment and try again." },
      429,
      { "Retry-After": String(rateLimit.retryAfterSeconds) },
    );
  }

  let payload: unknown;

  try {
    payload = await readLimitedJson(request);
  } catch (error) {
    return apiJson(
      {
        ok: false,
        message:
          error instanceof PayloadTooLargeError
            ? "Reward request is too large."
            : "Send a valid reward request.",
      },
      error instanceof PayloadTooLargeError ? 413 : 400,
    );
  }

  const parsed = parseRewardPayload(payload);
  if (parsed.kind === "invalid") return apiJson({ ok: false, message: parsed.message }, 400);
  if (parsed.kind === "bot") return apiJson({ ok: true, downloadUrl: null }, 200);

  try {
    const token = createDownloadToken();
    const verificationToken = parsed.data.launchNotice ? createDownloadToken() : null;
    const emailHash = hashEmail(parsed.data.email);
    const supabase = createSupabaseServerClient();
    const { data: claimId, error } = await supabase.rpc("claim_sticker_v2", {
      p_download_token_hash: hashToken(token),
      p_email: parsed.data.launchNotice ? parsed.data.email : null,
      p_email_hash: emailHash,
      p_verification_token_hash: verificationToken ? hashToken(verificationToken) : null,
      p_wants_launch_notice: parsed.data.launchNotice,
    });

    if (error || typeof claimId !== "string") {
      console.error("Sticker claim failed", {
        code: error?.code ?? "invalid_response",
        message: error?.message ?? "Claim ID was not returned.",
      });
      return apiJson({ ok: false, message: SAFE_ERROR }, 503);
    }

    const downloadUrl = `/api/stickers/download?token=${encodeURIComponent(token)}`;
    let noticeStatus = parsed.data.launchNotice ? "verification_unavailable" : "not_requested";

    if (parsed.data.launchNotice && verificationToken) {
      try {
        const siteUrl = process.env.NOTICE_SITE_URL;
        if (!siteUrl) throw new Error("Notice site URL is missing.");

        const verificationUrl = new URL("/api/notices/verify", siteUrl);
        verificationUrl.searchParams.set("token", verificationToken);
        const unsubscribeUrl = new URL("/api/notices/unsubscribe", siteUrl);
        unsubscribeUrl.searchParams.set(
          "token",
          createNoticeActionToken(claimId, "unsubscribe"),
        );

        const messageId = await sendVerificationEmail({
          to: parsed.data.email,
          verificationUrl: verificationUrl.toString(),
          downloadUrl: new URL(downloadUrl, siteUrl).toString(),
          unsubscribeUrl: unsubscribeUrl.toString(),
          idempotencyKey: `verify-${claimId}-${hashToken(verificationToken).slice(0, 16)}`,
        });
        const { data: recorded, error: recordError } = await supabase.rpc(
          "record_notice_verification_sent",
          { p_claim_id: claimId, p_message_id: messageId },
        );
        if (recordError || recorded !== true) throw new Error("Verification send was not recorded.");
        noticeStatus = "verification_sent";
      } catch (emailError) {
        console.error("Notice verification delivery failed", emailError);
      }
    }

    return apiJson(
      { ok: true, downloadUrl, noticeStatus },
      200,
    );
  } catch (error) {
    if (error instanceof SupabaseConfigurationError || error instanceof SubmissionConfigurationError) {
      console.error(error.message);
    } else {
      console.error("Unexpected sticker claim error", error);
    }
    return apiJson({ ok: false, message: SAFE_ERROR }, 503);
  }
}
