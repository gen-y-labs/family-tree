import { encode } from "next-auth/jwt";
import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import { proxy } from "@/proxy";

async function sessionCookie(email: string) {
  const token = await encode({ token: { email, name: email }, secret: process.env.NEXTAUTH_SECRET! });
  return `__Secure-next-auth.session-token=${token}`;
}

function request(url: string, headers: Record<string, string> = {}) {
  return new NextRequest(url, { headers: { host: new URL(url).host, ...headers } });
}

describe("proxy host check (criterion 7)", () => {
  it("redirects a wrong host to the real host, keeping the path", async () => {
    const response = await proxy(request("https://family-tree-old123.vercel.app/admin?x=1"));
    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe("https://family.example/admin?x=1");
  });

  it("keeps //evil.example/login on the real host", async () => {
    const response = await proxy(request("https://family-tree-old123.vercel.app//evil.example/login"));
    const location = new URL(response.headers.get("location")!, "https://unused.example");
    expect(location.host).toBe("family.example");
    expect(location.pathname).toBe("//evil.example/login");
  });
});

describe("proxy session check (criteria 1, 2, 7)", () => {
  it("lets through the sign-in paths without a session", async () => {
    for (const path of ["/signin", "/signin/link", "/api/auth/csrf", "/api/signin-link"]) {
      expect((await proxy(request(`https://family.example${path}`))).headers.get("x-middleware-next")).toBe("1");
    }
  });

  it("sends pages to /signin and gives API calls 401 without a session", async () => {
    const page = await proxy(request("https://family.example/data/tree.json"));
    expect(page.headers.get("location")).toBe("https://family.example/signin");
    expect((await proxy(request("https://family.example/api/save"))).status).toBe(401);
  });

  it("refuses a valid session whose email is not on the list", async () => {
    const cookie = await sessionCookie("removed@example.com");
    const response = await proxy(request("https://family.example/", { cookie }));
    expect(response.headers.get("location")).toBe("https://family.example/signin");
  });

  it("lets a listed relative through", async () => {
    const cookie = await sessionCookie("ben@example.com");
    expect((await proxy(request("https://family.example/", { cookie }))).headers.get("x-middleware-next")).toBe("1");
  });
});
