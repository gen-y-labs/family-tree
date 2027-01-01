import type { CredentialsConfig } from "next-auth/providers/credentials";
import { describe, expect, it, vi } from "vitest";
import { authOptions } from "@/lib/auth";
import { checkLinkToken, createLinkToken, claimLinkOnce } from "@/lib/signin-link";
import { useFakeGitHub } from "./fake";

const signIn = authOptions.callbacks!.signIn!;
const google = (email: string, verified: boolean) =>
  signIn({
    user: { id: email, email },
    account: { provider: "google", type: "oauth", providerAccountId: "1" },
    profile: { email, email_verified: verified } as never,
  });
const emailLink = (email: string) =>
  signIn({ user: { id: email, email }, account: { provider: "email-link", type: "credentials", providerAccountId: email } });

const authorize = (token: string) => {
  const provider = authOptions.providers.find((p) => (p as CredentialsConfig).options?.id === "email-link") as CredentialsConfig;
  return provider.options.authorize({ token }, {} as never);
};

describe("Google sign-in (criteria 2, 3, 6)", () => {
  it("lets in a verified, listed email", async () => {
    expect(await google("ben@example.com", true)).toBe(true);
  });
  it("refuses an unverified email", async () => {
    expect(await google("ben@example.com", false)).toBe(false);
  });
  it("refuses an email not on the list", async () => {
    expect(await google("stranger@example.com", true)).toBe(false);
  });
  it("lets in either of a relative's two emails, ignoring case", async () => {
    expect(await google("ada@example.com", true)).toBe(true);
    expect(await google(" Ada.Work@Example.com ", true)).toBe(true);
  });
});

describe("email-link sign-in (criteria 2, 4, 6)", () => {
  const fake = useFakeGitHub();

  it("the signIn callback refuses an email not on the list", async () => {
    expect(await emailLink("stranger@example.com")).toBe(false);
    expect(await emailLink("ada.work@example.com")).toBe(true);
  });

  it("a link signs in once, then is refused", async () => {
    const token = createLinkToken("ben@example.com");
    await expect(authorize(token)).resolves.toMatchObject({ email: "ben@example.com", name: "Ben Example" });
    await expect(authorize(token)).rejects.toThrow("LinkExpired");
    expect([...fake.current.refs]).toHaveLength(1);
    expect([...fake.current.refs][0]).toMatch(/^refs\/signin-used\/\d+-[0-9a-f]{32}$/);
  });

  it("refuses an unlisted email without using the link", async () => {
    await expect(authorize(createLinkToken("stranger@example.com"))).resolves.toBeNull();
    expect(fake.current.refs.size).toBe(0);
  });

  it("is refused after 15 minutes", async () => {
    const issued = Date.now();
    const token = createLinkToken("ben@example.com", issued);
    expect(checkLinkToken(token, issued + 14 * 60 * 1000).status).toBe("valid");
    expect(checkLinkToken(token, issued + 15 * 60 * 1000 + 1).status).toBe("expired");
    vi.useFakeTimers({ now: issued + 16 * 60 * 1000, toFake: ["Date"] });
    try {
      await expect(authorize(token)).rejects.toThrow("LinkExpired");
    } finally {
      vi.useRealTimers();
    }
  });

  it("refuses a changed token", () => {
    const token = createLinkToken("ben@example.com");
    const [payload, signature] = token.split(".");
    const forged = Buffer.from(JSON.stringify({ email: "ada@example.com", id: "x", expires: Date.now() + 1e6 })).toString("base64url");
    expect(checkLinkToken(`${forged}.${signature}`).status).toBe("invalid");
    expect(checkLinkToken(`${payload}.${signature.slice(1)}`).status).toBe("invalid");
    expect(checkLinkToken("nonsense").status).toBe("invalid");
  });

  it("20 simultaneous uses of one link give exactly one success", async () => {
    const results = await Promise.all(Array.from({ length: 20 }, () => claimLinkOnce(1234, "abc")));
    expect(results.filter((r) => r === "first-use")).toHaveLength(1);
    expect(results.filter((r) => r === "used")).toHaveLength(19);
  });

  it("refuses when GitHub gives any other answer", async () => {
    fake.current.failNext("POST", 500);
    expect(await claimLinkOnce(1234, "def")).toBe("failed");
    const token = createLinkToken("ben@example.com");
    fake.current.failNext("POST", 503);
    await expect(authorize(token)).rejects.toThrow("LinkFailed");
  });
});
