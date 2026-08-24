import { verifyNoticeActionToken } from "@/lib/notice-tokens";
import { noticeHtmlResponse, noticePage } from "@/lib/notice-page";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const TOKEN_PATTERN = /^[0-9a-f-]{36}\.[A-Za-z0-9_-]{43}$/i;

function getToken(request: Request) {
  return new URL(request.url).searchParams.get("token") ?? "";
}

export async function GET(request: Request) {
  const token = getToken(request);
  if (!TOKEN_PATTERN.test(token) || !verifyNoticeActionToken(token, "unsubscribe")) {
    return noticeHtmlResponse(noticePage("Invalid link", "<h1>INVALID SIGNAL.</h1><p>This removal link is invalid.</p>"), 404);
  }

  return noticeHtmlResponse(noticePage("Remove opening notice", `<h1 style="margin-top:48px">REMOVE THE SIGNAL?</h1><p style="line-height:1.7">This immediately erases the raw notice email address. Your anonymous sticker claim remains.</p><form method="post"><input type="hidden" name="token" value="${token}"><button type="submit" style="margin-top:20px;border:0;background:#ff9933;color:#151936;padding:14px 20px;font-weight:800;cursor:pointer">REMOVE MY ADDRESS</button></form>`));
}

export async function POST(request: Request) {
  const contentType = request.headers.get("content-type") ?? "";
  const token = contentType.startsWith("application/x-www-form-urlencoded")
    ? String((await request.formData()).get("token") ?? getToken(request))
    : getToken(request);
  const claimId = TOKEN_PATTERN.test(token)
    ? verifyNoticeActionToken(token, "unsubscribe")
    : null;

  if (!claimId) {
    return noticeHtmlResponse(noticePage("Invalid link", "<h1>INVALID SIGNAL.</h1><p>This removal link is invalid.</p>"), 404);
  }

  try {
    const supabase = createSupabaseServerClient();
    const { data, error } = await supabase.rpc("unsubscribe_launch_notice", {
      p_claim_id: claimId,
    });

    if (error || data !== true) {
      return noticeHtmlResponse(noticePage("Invalid link", "<h1>INVALID SIGNAL.</h1><p>This address is already gone or the removal link is invalid.</p>"), 404);
    }

    return noticeHtmlResponse(noticePage("Address removed", "<h1 style=\"color:#e3fa4b\">ADDRESS REMOVED.</h1><p>You will not receive the opening notice. Your anonymous sticker claim remains.</p><p><a href=\"/\" style=\"color:#33ffff\">RETURN TO HELLO CRAWLER</a></p>"));
  } catch (error) {
    console.error("Notice removal failed", error);
    return noticeHtmlResponse(noticePage("Temporarily unavailable", "<h1>SYSTEM RECALIBRATING.</h1><p>Try this removal link again shortly.</p>"), 503);
  }
}
