import "server-only";
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { createRef } from "./github";

const LINK_LIFETIME_MS = 15 * 60 * 1000;

export type LinkCheck =
  | { status: "valid"; email: string; id: string; expires: number }
  | { status: "expired" }
  | { status: "invalid" };

function sign(payload: string): Buffer {
  return createHmac("sha256", process.env.SIGNIN_LINK_SECRET!).update(payload).digest();
}

export function createLinkToken(email: string, now = Date.now()): string {
  const payload = Buffer.from(
    JSON.stringify({ email, id: randomBytes(16).toString("hex"), expires: now + LINK_LIFETIME_MS }),
  ).toString("base64url");
  return `${payload}.${sign(payload).toString("base64url")}`;
}

export function checkLinkToken(token: string, now = Date.now()): LinkCheck {
  const [payload, signature, extra] = token.split(".");
  if (!payload || !signature || extra !== undefined) return { status: "invalid" };
  const given = Buffer.from(signature, "base64url");
  const expected = sign(payload);
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return { status: "invalid" };
  const { email, id, expires } = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
  if (now > expires) return { status: "expired" };
  return { status: "valid", email, id, expires };
}

// A git ref name can exist only once, so GitHub's 201 on create is the single-use record.
export async function claimLinkOnce(expires: number, id: string): Promise<"first-use" | "used" | "failed"> {
  try {
    const status = await createRef(`refs/signin-used/${expires}-${id}`, process.env.COMMIT_SHA!);
    if (status === 201) return "first-use";
    return status === 422 ? "used" : "failed";
  } catch (error) {
    console.error("Single-use check for a sign-in link failed", error);
    return "failed";
  }
}

export async function sendSignInLink(email: string): Promise<void> {
  const link = `${process.env.NEXTAUTH_URL}/signin/link?token=${createLinkToken(email)}`;
  const response = await fetch(`${process.env.RESEND_API_URL ?? "https://api.resend.com"}/emails`, {
    method: "POST",
    headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: process.env.EMAIL_FROM,
      to: [email],
      subject: "Your sign-in link for the family tree",
      text: `Open this link to sign in to the family tree. It works once, for 15 minutes.\n\n${link}\n\nIf you did not ask for it, you can ignore this email.`,
    }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) console.error(`Resend refused a sign-in email with status ${response.status}`);
}
