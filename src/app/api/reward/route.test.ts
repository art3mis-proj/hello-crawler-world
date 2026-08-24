import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { resetRequestRateLimitForTests } from "@/lib/request-security";

const mocks = vi.hoisted(() => ({
  actionToken: vi.fn(() => "claim.signature"),
  createDownloadToken: vi.fn(),
  rpc: vi.fn(),
  sendVerificationEmail: vi.fn(),
}));

vi.mock("@/lib/submission-crypto", () => ({
  createDownloadToken: mocks.createDownloadToken,
  hashEmail: vi.fn(() => "e".repeat(64)),
  hashToken: vi.fn((token: string) => (token === "download-token" ? "d" : "v").repeat(64)),
  SubmissionConfigurationError: class extends Error {},
}));

vi.mock("@/lib/notice-email", () => ({
  sendVerificationEmail: mocks.sendVerificationEmail,
}));

vi.mock("@/lib/notice-tokens", () => ({
  createNoticeActionToken: mocks.actionToken,
}));

vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: () => ({ rpc: mocks.rpc }),
  SupabaseConfigurationError: class extends Error {},
}));

import { POST } from "@/app/api/reward/route";

const CLAIM_ID = "123e4567-e89b-42d3-a456-426614174000";

function request(launchNotice: boolean) {
  return new Request("https://hellocrawler.world/api/reward", {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: "https://hellocrawler.world" },
    body: JSON.stringify({ email: "crawler@example.com", launchNotice, website: "" }),
  });
}

describe("reward notice consent", () => {
  beforeEach(() => {
    mocks.actionToken.mockClear();
    mocks.createDownloadToken.mockReset();
    mocks.rpc.mockReset();
    mocks.sendVerificationEmail.mockReset();
    resetRequestRateLimitForTests();
    vi.stubEnv("NOTICE_SITE_URL", "https://hellocrawler.world");
    mocks.createDownloadToken
      .mockReturnValueOnce("download-token")
      .mockReturnValueOnce("verification-token");
  });

  afterEach(() => vi.unstubAllEnvs());

  it("sends double opt-in while preserving the immediate download", async () => {
    mocks.rpc
      .mockResolvedValueOnce({ data: CLAIM_ID, error: null })
      .mockResolvedValueOnce({ data: true, error: null });
    mocks.sendVerificationEmail.mockResolvedValue("message-1");

    const response = await POST(request(true));
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body).toMatchObject({
      ok: true,
      downloadUrl: "/api/stickers/download?token=download-token",
      noticeStatus: "verification_sent",
    });
    expect(mocks.sendVerificationEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "crawler@example.com",
        downloadUrl: "https://hellocrawler.world/api/stickers/download?token=download-token",
      }),
    );
  });

  it("unlocks the sticker even when verification delivery fails", async () => {
    mocks.rpc.mockResolvedValueOnce({ data: CLAIM_ID, error: null });
    mocks.sendVerificationEmail.mockRejectedValue(new Error("provider unavailable"));

    const response = await POST(request(true));
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.noticeStatus).toBe("verification_unavailable");
    expect(body.downloadUrl).toBe("/api/stickers/download?token=download-token");
  });

  it("does not retain or transmit raw email without notice consent", async () => {
    mocks.rpc.mockResolvedValueOnce({ data: CLAIM_ID, error: null });

    const response = await POST(request(false));

    expect(response.status).toBe(200);
    expect(mocks.rpc).toHaveBeenCalledWith(
      "claim_sticker_v2",
      expect.objectContaining({ p_email: null, p_verification_token_hash: null }),
    );
    expect(mocks.sendVerificationEmail).not.toHaveBeenCalled();
  });
});
