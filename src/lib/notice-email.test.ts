import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { sendLaunchNoticeEmail, sendVerificationEmail } from "@/lib/notice-email";

describe("notice email delivery", () => {
  beforeEach(() => {
    vi.stubEnv("RESEND_API_KEY", "re_test");
    vi.stubEnv("NOTICE_FROM_EMAIL", "Hello Crawler <systemai@notify.hellocrawler.world>");
    vi.stubEnv("NOTICE_REPLY_TO", "systemai@hellocrawler.world");
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ id: "message-1" }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      ),
    );
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("sends the confirmation and the already-unlocked download link", async () => {
    await sendVerificationEmail({
      to: "crawler@example.com",
      verificationUrl: "https://hellocrawler.world/api/notices/verify?token=verify",
      downloadUrl: "https://hellocrawler.world/api/stickers/download?token=download",
      unsubscribeUrl: "https://hellocrawler.world/api/notices/unsubscribe?token=remove",
      idempotencyKey: "verify-1",
    });

    const request = vi.mocked(fetch).mock.calls[0];
    const body = JSON.parse(String(request?.[1]?.body));
    expect(request?.[0]).toBe("https://api.resend.com/emails");
    expect(body.text).toContain("token=verify");
    expect(body.text).toContain("token=download");
    expect(body.headers).toBeUndefined();
  });

  it("adds standard one-click removal headers only to the launch notice", async () => {
    const unsubscribeUrl = "https://hellocrawler.world/api/notices/unsubscribe?token=remove";
    await sendLaunchNoticeEmail({
      to: "crawler@example.com",
      siteUrl: "https://hellocrawler.world",
      unsubscribeUrl,
      idempotencyKey: "launch-1",
    });

    const request = vi.mocked(fetch).mock.calls[0];
    const body = JSON.parse(String(request?.[1]?.body));
    expect(body.headers).toEqual({
      "List-Unsubscribe": `<${unsubscribeUrl}>`,
      "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
    });
  });

  it("surfaces a bounded provider error for production diagnostics", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(
      new Response(JSON.stringify({ message: "Invalid sender\nfield" }), {
        status: 400,
        headers: { "Content-Type": "application/json" },
      }),
    );

    await expect(
      sendVerificationEmail({
        to: "crawler@example.com",
        verificationUrl: "https://hellocrawler.world/api/notices/verify?token=verify",
        downloadUrl: "https://hellocrawler.world/api/stickers/download?token=download",
        unsubscribeUrl: "https://hellocrawler.world/api/notices/unsubscribe?token=remove",
        idempotencyKey: "verify-1",
      }),
    ).rejects.toThrow("Email provider rejected the request (400): Invalid sender field");
  });
});
