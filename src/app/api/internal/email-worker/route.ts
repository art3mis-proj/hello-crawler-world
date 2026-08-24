import { timingSafeEqual } from "node:crypto";

import { sendLaunchNoticeEmail } from "@/lib/notice-email";
import { createNoticeActionToken } from "@/lib/notice-tokens";
import { apiJson } from "@/lib/api-response";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const maxDuration = 60;

type DueNotice = { claim_id: string; email_address: string };

function authorized(request: Request) {
  const expected = process.env.EMAIL_WORKER_SECRET;
  const supplied = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
  if (!expected || expected.length < 32) return false;
  const expectedBytes = Buffer.from(expected);
  const suppliedBytes = Buffer.from(supplied);
  return expectedBytes.length === suppliedBytes.length && timingSafeEqual(expectedBytes, suppliedBytes);
}

export async function POST(request: Request) {
  if (!authorized(request)) return apiJson({ ok: false }, 404);

  const siteUrl = process.env.NOTICE_SITE_URL;
  const launchAt = process.env.LAUNCH_AT;
  if (!siteUrl) return apiJson({ ok: false, message: "Notice site URL is missing." }, 503);

  const supabase = createSupabaseServerClient();
  const { data: cleaned, error: cleanupError } = await supabase.rpc("cleanup_expired_notice_data");
  if (cleanupError) return apiJson({ ok: false, message: "Notice cleanup failed." }, 503);

  if (!launchAt) {
    return apiJson({ ok: true, launchConfigured: false, cleaned: cleaned ?? 0, sent: 0 }, 200);
  }

  const launchDate = new Date(launchAt);
  if (Number.isNaN(launchDate.getTime())) {
    return apiJson({ ok: false, message: "Launch date is invalid." }, 503);
  }

  const { data, error } = await supabase.rpc("claim_due_launch_notices", {
    p_launch_at: launchDate.toISOString(),
    p_limit: 20,
  });
  if (error) return apiJson({ ok: false, message: "Notice queue failed." }, 503);

  const notices = (data ?? []) as DueNotice[];
  let sent = 0;
  let failed = 0;

  await Promise.all(
    notices.map(async (notice) => {
      const unsubscribeToken = createNoticeActionToken(notice.claim_id, "unsubscribe");
      const unsubscribeUrl = new URL("/api/notices/unsubscribe", siteUrl);
      unsubscribeUrl.searchParams.set("token", unsubscribeToken);

      try {
        const messageId = await sendLaunchNoticeEmail({
          to: notice.email_address,
          siteUrl,
          unsubscribeUrl: unsubscribeUrl.toString(),
          idempotencyKey: `launch-${notice.claim_id}-${launchDate.toISOString()}`,
        });
        const { data: recorded, error: recordError } = await supabase.rpc(
          "mark_launch_notice_sent",
          { p_claim_id: notice.claim_id, p_message_id: messageId },
        );
        if (recordError || recorded !== true) throw new Error("Delivery could not be recorded.");
        sent += 1;
      } catch (error) {
        failed += 1;
        console.error("Launch notice delivery failed", { claimId: notice.claim_id, error });
        await supabase.rpc("release_launch_notice", { p_claim_id: notice.claim_id });
      }
    }),
  );

  return apiJson({ ok: failed === 0, launchConfigured: true, cleaned: cleaned ?? 0, sent, failed }, failed === 0 ? 200 : 503);
}
