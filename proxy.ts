import { getToken } from "next-auth/jwt";
import { NextResponse, type NextRequest } from "next/server";
import { findRelative } from "@/lib/invites";

const OPEN_PATHS = [/^\/signin$/, /^\/signin\/link$/, /^\/api\/auth\//, /^\/api\/signin-link$/];

export async function proxy(request: NextRequest) {
  // Old Vercel deployments stay reachable with their old invite list, so only the real host may serve pages.
  // Only protocol and host change: joining the path onto a base URL would let "//evil.example" replace the host.
  const site = new URL(process.env.NEXTAUTH_URL!);
  if (request.headers.get("host") !== site.host) {
    const url = request.nextUrl.clone();
    url.protocol = site.protocol;
    url.host = site.host;
    return NextResponse.redirect(url);
  }

  const { pathname } = request.nextUrl;
  if (OPEN_PATHS.some((open) => open.test(pathname))) return NextResponse.next();

  const token = await getToken({ req: request, secret: process.env.NEXTAUTH_SECRET });
  if (typeof token?.email === "string" && findRelative(token.email)) return NextResponse.next();

  if (pathname.startsWith("/api/")) return NextResponse.json({ message: "You are signed out." }, { status: 401 });
  return NextResponse.redirect(new URL("/signin", request.url));
}

export const config = {
  matcher: ["/((?!_next/static/|favicon.ico).*)"],
};
