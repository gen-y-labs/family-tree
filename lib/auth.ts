import "server-only";
import { getServerSession, type NextAuthOptions } from "next-auth";
import CredentialsProvider from "next-auth/providers/credentials";
import GoogleProvider, { type GoogleProfile } from "next-auth/providers/google";
import { redirect } from "next/navigation";
import { findRelative } from "./invites";
import type { Relative } from "./schema";
import { checkLinkToken, claimLinkOnce } from "./signin-link";

export const authOptions: NextAuthOptions = {
  providers: [
    GoogleProvider({
      clientId: process.env.GOOGLE_CLIENT_ID ?? "",
      clientSecret: process.env.GOOGLE_CLIENT_SECRET ?? "",
    }),
    CredentialsProvider({
      id: "email-link",
      name: "Email link",
      credentials: { token: { type: "text" } },
      // Thrown messages reach the /signin/link page as the error code.
      async authorize(credentials) {
        const link = checkLinkToken(credentials?.token ?? "");
        if (link.status !== "valid") throw new Error("LinkExpired");
        const relative = findRelative(link.email);
        if (!relative) return null;
        const use = await claimLinkOnce(link.expires, link.id);
        if (use === "used") throw new Error("LinkExpired");
        if (use === "failed") throw new Error("LinkFailed");
        return { id: link.email, email: link.email, name: relative.name };
      },
    }),
  ],
  session: { strategy: "jwt" },
  pages: { signIn: "/signin", error: "/signin" },
  callbacks: {
    async signIn({ user, account, profile }) {
      if (account?.provider === "google" && (profile as GoogleProfile | undefined)?.email_verified !== true) return false;
      return Boolean(user.email && findRelative(user.email));
    },
  },
};

export async function requireRelative(): Promise<{ email: string; relative: Relative }> {
  const session = await getServerSession(authOptions);
  const email = session?.user?.email;
  const relative = email ? findRelative(email) : undefined;
  if (!email || !relative) redirect("/signin");
  return { email, relative };
}
