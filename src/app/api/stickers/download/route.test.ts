import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  createSignedUrl: vi.fn(),
  from: vi.fn(),
  rpc: vi.fn(),
}));

vi.mock("@/lib/submission-crypto", () => ({
  hashToken: vi.fn(() => "a".repeat(64)),
}));

vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: () => ({
    rpc: mocks.rpc,
    storage: { from: mocks.from },
  }),
}));

import { GET } from "@/app/api/stickers/download/route";

const VALID_TOKEN = "A".repeat(43);

describe("private sticker downloads", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.from.mockReturnValue({ createSignedUrl: mocks.createSignedUrl });
  });

  it("rejects unknown permanent tokens without signing a Storage URL", async () => {
    mocks.rpc.mockResolvedValue({ data: false, error: null });

    const response = await GET(
      new NextRequest(`https://hellocrawler.world/api/stickers/download?token=${VALID_TOKEN}`),
    );

    expect(response.status).toBe(404);
    expect(mocks.createSignedUrl).not.toHaveBeenCalled();
  });

  it("exchanges a valid permanent token for a short-lived private download URL", async () => {
    mocks.rpc.mockResolvedValue({ data: true, error: null });
    mocks.createSignedUrl.mockResolvedValue({
      data: { signedUrl: "https://project.storage.supabase.co/signed/sticker.pdf?token=short" },
      error: null,
    });

    const response = await GET(
      new NextRequest(`https://hellocrawler.world/api/stickers/download?token=${VALID_TOKEN}`),
    );

    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe(
      "https://project.storage.supabase.co/signed/sticker.pdf?token=short",
    );
    expect(response.headers.get("cache-control")).toBe("private, no-store, max-age=0");
    expect(mocks.from).toHaveBeenCalledWith("sticker-downloads");
    expect(mocks.createSignedUrl).toHaveBeenCalledWith(
      "777004b14638342a905fb74dd91dc9b4e2ad08e61280c4037a32110d0d016fdd.pdf",
      60,
      { download: "hello-crawler-stickers.pdf" },
    );
  });

  it("fails closed if Supabase cannot sign the private object", async () => {
    mocks.rpc.mockResolvedValue({ data: true, error: null });
    mocks.createSignedUrl.mockResolvedValue({
      data: null,
      error: { message: "Object not found" },
    });

    const response = await GET(
      new NextRequest(`https://hellocrawler.world/api/stickers/download?token=${VALID_TOKEN}`),
    );

    expect(response.status).toBe(503);
    expect(response.headers.get("cache-control")).toBe("no-store");
  });
});
