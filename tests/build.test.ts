import { afterEach, describe, expect, it, vi } from "vitest";

describe("next.config.ts COMMIT_SHA check (criterion 4)", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it.each([undefined, "", "abc1234", "0000000000000000000000000000000000000001x", "ABCDEF0000000000000000000000000000000001"])(
    "stops the build when COMMIT_SHA is %j",
    async (value) => {
      vi.stubEnv("COMMIT_SHA", value);
      await expect(import("@/next.config")).rejects.toThrow(/COMMIT_SHA/);
    },
  );

  it("copies a valid COMMIT_SHA into the server code", async () => {
    vi.stubEnv("COMMIT_SHA", "0123456789abcdef0123456789abcdef01234567");
    const { default: config } = await import("@/next.config");
    expect(config.env).toEqual({ COMMIT_SHA: "0123456789abcdef0123456789abcdef01234567" });
  });
});
