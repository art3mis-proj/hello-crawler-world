import { afterEach, describe, expect, it, vi } from "vitest";

import { createNoticeActionToken, verifyNoticeActionToken } from "@/lib/notice-tokens";

const CLAIM_ID = "123e4567-e89b-42d3-a456-426614174000";

describe("notice action tokens", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("signs a non-personal claim ID and rejects tampering", () => {
    vi.stubEnv("SUBMISSION_HASH_SECRET", "test-secret-that-is-at-least-thirty-two-characters");

    const token = createNoticeActionToken(CLAIM_ID, "unsubscribe");

    expect(verifyNoticeActionToken(token, "unsubscribe")).toBe(CLAIM_ID);
    expect(verifyNoticeActionToken(`${token.slice(0, -1)}A`, "unsubscribe")).toBeNull();
  });
});
