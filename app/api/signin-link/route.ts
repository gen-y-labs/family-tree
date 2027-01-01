import { after, NextResponse } from "next/server";
import { findRelative } from "@/lib/invites";
import { normalizeEmail } from "@/lib/schema";
import { sendSignInLink } from "@/lib/signin-link";

// The reply is sent before the lookup, so neither its text nor its timing shows who is invited.
export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  const email = typeof body?.email === "string" ? normalizeEmail(body.email) : "";
  after(async () => {
    if (email && findRelative(email)) await sendSignInLink(email);
  });
  return NextResponse.json({ message: "If that email is invited, a link is on its way." });
}
