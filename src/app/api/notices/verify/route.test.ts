import { describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ rpc: vi.fn() }));

vi.mock("@/lib/submission-crypto", () => ({ hashToken: vi.fn(() => "v".repeat(64)) }));
vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: () => ({ rpc: mocks.rpc }),
}));

import { GET, POST } from "@/app/api/notices/verify/route";

const TOKEN = "A".repeat(43);

describe("notice verification", () => {
  it("requires an explicit POST instead of confirming on an email-scanner GET", async () => {
    const response = await GET(
      new Request(`https://hellocrawler.world/api/notices/verify?token=${TOKEN}`),
    );

    expect(response.status).toBe(200);
    expect(await response.text()).toContain("CONFIRM OPENING NOTICE");
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it("confirms a valid token once", async () => {
    mocks.rpc.mockResolvedValueOnce({ data: true, error: null });
    const body = new URLSearchParams({ token: TOKEN });
    const response = await POST(
      new Request("https://hellocrawler.world/api/notices/verify", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body,
      }),
    );

    expect(response.status).toBe(200);
    expect(await response.text()).toContain("SIGNAL CONFIRMED");
  });
});
