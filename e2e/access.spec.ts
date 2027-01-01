import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { expect, FIXTURE_NAMES, ownServerTest, signInAs, test } from "./test";

function filesUnder(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    return statSync(full).isDirectory() ? filesUnder(full) : [full];
  });
}

function expectNoFixtureNames(text: string) {
  for (const name of FIXTURE_NAMES) expect(text).not.toContain(name);
}

test.describe("not signed in (criterion 1)", () => {
  for (const url of ["/", "/admin", "/data/tree.json", "/data/invites.json"]) {
    test(`${url} shows the sign-in screen and no family data`, async ({ page }) => {
      const response = await page.goto(url);
      await expect(page).toHaveURL(/\/signin$/);
      await expect(page.getByRole("button", { name: "Sign in with Google" })).toBeVisible();
      expectNoFixtureNames(await response!.text());
      expectNoFixtureNames(await page.content());
    });
  }

  test("/api/save answers 401 with no family data", async ({ request }) => {
    for (const method of ["GET", "PUT"] as const) {
      const response = await request.fetch("/api/save", { method, data: { file: "tree" } });
      expect(response.status()).toBe(401);
      expectNoFixtureNames(await response.text());
    }
  });

  test("the build output holds no family data", () => {
    const prerendered = filesUnder(".next/server/app").filter((f) => /\.(html|rsc|body|meta|segment\.rsc)$/.test(f));
    for (const file of [...filesUnder(".next/static"), ...prerendered]) expectNoFixtureNames(readFileSync(file, "utf8"));
  });

  test("a signed-in page is sent private and not stored", async ({ page, context }) => {
    await signInAs(context, "ben@example.com");
    const response = await page.goto("/");
    const cacheControl = response!.headers()["cache-control"];
    expect(cacheControl).toContain("private");
    expect(cacheControl).toContain("no-store");
  });
});

test.describe("not invited (criterion 2)", () => {
  test("a valid session for an unlisted email is refused", async ({ page, context }) => {
    await signInAs(context, "stranger@example.com");
    for (const url of ["/", "/admin"]) {
      const response = await page.goto(url);
      await expect(page).toHaveURL(/\/signin$/);
      expectNoFixtureNames(await response!.text());
    }
    expect((await page.request.put("/api/save", { data: {} })).status()).toBe(401);
  });

  test("a refused Google sign-in shows the not-on-the-list message", async ({ page }) => {
    await page.goto("/signin?error=AccessDenied");
    await expect(page.getByRole("main").getByRole("alert")).toHaveText(
      "This email is not on the family list. Try another account, or ask a family admin to add it.",
    );
  });
});

test("a relative with two emails sees the tree with either (criterion 6)", async ({ browser }) => {
  for (const email of ["ada@example.com", "ada.work@example.com"]) {
    const context = await browser.newContext();
    await signInAs(context, email);
    const page = await context.newPage();
    await page.goto("/");
    await expect(page.getByRole("button", { name: "Hana Whitlock, Born 1985" })).toBeVisible();
    await context.close();
  }
});

test.describe("member blocked from admin (criterion 12)", () => {
  test("/admin and /admin?_rsc=1 give 404 and no invite data", async ({ page, context }) => {
    await signInAs(context, "ben@example.com");
    const response = await page.goto("/admin");
    expect(response!.status()).toBe(404);
    expect(await response!.text()).not.toContain("cleo@example.com");
    for (const headers of [{}, { RSC: "1" }] as Record<string, string>[]) {
      const rsc = await page.request.get("/admin?_rsc=1", { headers });
      const body = await rsc.text();
      // Next.js sends RSC payloads with status 200, so the 404 is inside the payload.
      expect(rsc.status() === 404 || body.includes("NEXT_HTTP_ERROR_FALLBACK;404")).toBe(true);
      expect(body).not.toContain("cleo@example.com");
      expect(body).not.toContain("Cleo Example");
    }
  });

  test("only an admin has the Invite list link", async ({ browser }) => {
    const member = await browser.newContext();
    await signInAs(member, "ben@example.com");
    const memberPage = await member.newPage();
    await memberPage.goto("/");
    await expect(memberPage.getByRole("button", { name: "Sign out" })).toBeVisible();
    await expect(memberPage.getByRole("link", { name: "Invite list" })).toHaveCount(0);
    const admin = await browser.newContext();
    await signInAs(admin, "ada@example.com");
    const adminPage = await admin.newPage();
    await adminPage.goto("/");
    await adminPage.getByRole("link", { name: "Invite list" }).click();
    await expect(adminPage.getByRole("heading", { name: "Invite list" })).toBeVisible();
  });
});

ownServerTest("an invite-list save by a member gets 403 (criterion 12)", async ({ page, context, app }) => {
  await signInAs(context, "ben@example.com");
  const invites = JSON.parse(readFileSync("e2e/fixtures/invites.json", "utf8"));
  invites.relatives[1].role = "admin";
  const response = await page.request.put("/api/save", {
    data: { file: "invites", baseSha: "0".repeat(40), data: invites },
  });
  expect(response.status()).toBe(403);
  expect(app.fake.commits).toEqual([]);
});

test("sign out ends the session on this browser (criterion 29)", async ({ page, context }) => {
  await signInAs(context, "ben@example.com");
  await page.goto("/");
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/signin$/);
  const cookies = await context.cookies();
  expect(cookies.find((c) => c.name === "next-auth.session-token")).toBeUndefined();
  for (const url of ["/", "/data/tree.json"]) {
    const response = await page.goto(url);
    await expect(page).toHaveURL(/\/signin$/);
    expectNoFixtureNames(await response!.text());
  }
});
