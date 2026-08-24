export function noticePage(title: string, content: string) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>${title} · Hello Crawler</title></head><body style="margin:0;min-height:100vh;display:grid;place-items:center;background:#151936;color:#fff;font-family:Arial,sans-serif"><main style="width:min(560px,calc(100% - 40px));padding:40px 0"><a href="/" style="color:#33ffff;text-decoration:none;font-weight:700">HELLOCRAWLER.WORLD</a>${content}</main></body></html>`;
}

export function noticeHtmlResponse(html: string, status = 200) {
  return new Response(html, {
    status,
    headers: {
      "Cache-Control": "private, no-store, max-age=0",
      "Content-Type": "text/html; charset=utf-8",
      "X-Robots-Tag": "noindex, nofollow, noarchive",
    },
  });
}
