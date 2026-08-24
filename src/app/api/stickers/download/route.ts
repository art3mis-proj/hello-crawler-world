import { NextResponse, type NextRequest } from "next/server";

import { hashToken } from "@/lib/submission-crypto";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;
const STICKER_BUCKET = "sticker-downloads";
const STICKER_OBJECT = "777004b14638342a905fb74dd91dc9b4e2ad08e61280c4037a32110d0d016fdd.pdf";
const STICKER_FILENAME = "hello-crawler-stickers.pdf";
const SIGNED_URL_TTL_SECONDS = 60;

function unavailableResponse() {
  return new NextResponse("Download temporarily unavailable.", {
    status: 503,
    headers: { "Cache-Control": "no-store", "X-Robots-Tag": "noindex" },
  });
}

export async function GET(request: NextRequest) {
  const token = request.nextUrl.searchParams.get("token") ?? "";

  if (!TOKEN_PATTERN.test(token)) {
    return new NextResponse("Download link is invalid.", {
      status: 404,
      headers: { "Cache-Control": "no-store", "X-Robots-Tag": "noindex" },
    });
  }

  try {
    const supabase = createSupabaseServerClient();
    const { data, error } = await supabase.rpc("validate_sticker_download", {
      p_download_token_hash: hashToken(token),
    });

    if (error || data !== true) {
      return new NextResponse("Download link is invalid.", {
        status: 404,
        headers: { "Cache-Control": "no-store", "X-Robots-Tag": "noindex" },
      });
    }

    const { data: signedDownload, error: signingError } = await supabase.storage
      .from(STICKER_BUCKET)
      .createSignedUrl(STICKER_OBJECT, SIGNED_URL_TTL_SECONDS, {
        download: STICKER_FILENAME,
      });

    if (signingError || !signedDownload?.signedUrl) {
      console.error("Sticker download signing failed", {
        message: signingError?.message ?? "No signed URL returned.",
      });
      return unavailableResponse();
    }

    const response = NextResponse.redirect(signedDownload.signedUrl, 303);
    response.headers.set("Cache-Control", "private, no-store, max-age=0");
    response.headers.set("X-Robots-Tag", "noindex");
    return response;
  } catch (error) {
    console.error("Sticker download validation failed", error);
    return unavailableResponse();
  }
}
