import { hashToken } from "@/lib/submission-crypto";
import { noticeHtmlResponse, noticePage } from "@/lib/notice-page";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

function form(token: string) {
  return noticePage(
    "Confirm opening notice",
    `<h1 style="margin-top:48px;font-size:36px">CONFIRM THE SIGNAL.</h1><p style="line-height:1.7">Confirm that you want exactly one email 24 hours before hellocrawler.world opens.</p><form method="post"><input type="hidden" name="token" value="${token}"><button type="submit" style="margin-top:20px;border:0;background:#ff9933;color:#151936;padding:14px 20px;font-weight:800;cursor:pointer">CONFIRM OPENING NOTICE</button></form>`,
  );
}

export async function GET(request: Request) {
  const token = new URL(request.url).searchParams.get("token") ?? "";
  if (!TOKEN_PATTERN.test(token)) {
    return noticeHtmlResponse(noticePage("Invalid link", "<h1>INVALID SIGNAL.</h1><p>This confirmation link is invalid or incomplete.</p>"), 404);
  }
  return noticeHtmlResponse(form(token));
}

export async function POST(request: Request) {
  const formData = await request.formData();
  const token = formData.get("token");
  if (typeof token !== "string" || !TOKEN_PATTERN.test(token)) {
    return noticeHtmlResponse(noticePage("Invalid link", "<h1>INVALID SIGNAL.</h1><p>This confirmation link is invalid or incomplete.</p>"), 404);
  }

  try {
    const supabase = createSupabaseServerClient();
    const { data, error } = await supabase.rpc("verify_launch_notice", {
      p_verification_token_hash: hashToken(token),
    });

    if (error || data !== true) {
      return noticeHtmlResponse(noticePage("Expired link", "<h1>SIGNAL EXPIRED.</h1><p>This confirmation link has expired or was already used. Submit the sticker form again if you still want the notice.</p>"), 410);
    }

    return noticeHtmlResponse(noticePage("Notice confirmed", "<h1 style=\"color:#e3fa4b\">SIGNAL CONFIRMED.</h1><p>You’ll receive exactly one email 24 hours before hellocrawler.world opens.</p><p><a href=\"/\" style=\"color:#33ffff\">RETURN TO HELLO CRAWLER</a></p>"));
  } catch (error) {
    console.error("Notice verification failed", error);
    return noticeHtmlResponse(noticePage("Temporarily unavailable", "<h1>SYSTEM RECALIBRATING.</h1><p>Try this confirmation link again shortly.</p>"), 503);
  }
}
