import type { Browser } from "@playwright/test";
import type { FakeServices } from "./fake-services";
import { expect, ownServerTest, test } from "./test";

async function requestLink(url: string, email: string) {
  const response = await fetch(`${url}/api/signin-link`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email }),
  });
  return { status: response.status, body: await response.text() };
}

async function linkFor(fake: FakeServices, email: string): Promise<string> {
  await expect.poll(() => fake.emails.filter((e) => e.to.includes(email)).length).toBe(1);
  const text = fake.emails.find((e) => e.to.includes(email))!.text;
  return /(http\S+\/signin\/link\?token=\S+)/.exec(text)![1];
}

async function pressSignIn(browser: Browser, link: string) {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto(link);
  return { context, page, press: () => page.getByRole("button", { name: "Sign in" }).click() };
}

ownServerTest("a link signs in once, and cannot be used again (criterion 4)", async ({ page, browser, app }) => {
  await page.goto("/signin");
  await page.getByLabel("Or get a sign-in link by email").fill("Ben@Example.com");
  await page.getByRole("button", { name: "Send link" }).click();
  await expect(page.getByRole("main").getByRole("status")).toHaveText("If that email is invited, a link is on its way.");
  const link = await linkFor(app.fake, "ben@example.com");
  expect(link.startsWith(`${app.url}/signin/link?token=`)).toBe(true);

  const first = await pressSignIn(browser, link);
  await first.press();
  await expect(first.page.getByRole("button", { name: "Ben Example, Born 1958" })).toBeVisible();
  await first.context.close();

  const second = await pressSignIn(browser, link);
  await second.press();
  await expect(second.page.getByRole("main").getByRole("alert")).toHaveText("This link no longer works. Ask for a new one.");
  await expect(second.page).toHaveURL(/\/signin\/link/);
  const back = (await second.page.getByRole("link", { name: "Back to sign-in" }).boundingBox())!;
  expect(back.height).toBeGreaterThanOrEqual(44);
  await second.context.close();
});

ownServerTest("opening a link does not use it; only the button does (criterion 4)", async ({ browser, app }) => {
  await requestLink(app.url, "cleo@example.com");
  const link = await linkFor(app.fake, "cleo@example.com");
  const scanner = await pressSignIn(browser, link);
  await scanner.context.close();
  expect(app.fake.refs.size).toBe(0);
  const person = await pressSignIn(browser, link);
  await person.press();
  await expect(person.page.getByRole("button", { name: "Sign out" })).toBeVisible();
  await person.context.close();
});

ownServerTest("two presses of one link at once give one sign-in (criterion 4)", async ({ browser, app }) => {
  await requestLink(app.url, "ben@example.com");
  const link = await linkFor(app.fake, "ben@example.com");
  const [a, b] = await Promise.all([pressSignIn(browser, link), pressSignIn(browser, link)]);
  await Promise.all([a.press(), b.press()]);
  const outcome = async (page: typeof a.page) => {
    const signedIn = page.getByRole("button", { name: "Sign out" });
    const refused = page.getByText("This link no longer works. Ask for a new one.");
    await expect(signedIn.or(refused)).toBeVisible();
    return (await signedIn.isVisible()) ? "signed in" : "refused";
  };
  expect([await outcome(a.page), await outcome(b.page)].sort()).toEqual(["refused", "signed in"]);
  await a.context.close();
  await b.context.close();
});

ownServerTest("a failed single-use check can be tried again", async ({ browser, app }) => {
  await requestLink(app.url, "ben@example.com");
  const link = await linkFor(app.fake, "ben@example.com");
  app.fake.failNext("POST", 502);
  const person = await pressSignIn(browser, link);
  await person.press();
  await expect(person.page.getByRole("main").getByRole("alert")).toHaveText("Could not sign you in. Try again, or use Google.");
  await expect(person.page.getByRole("button", { name: "Sign in" })).toBeEnabled();
  await person.press();
  await expect(person.page.getByRole("button", { name: "Sign out" })).toBeVisible();
  await person.context.close();
});

ownServerTest("the form gives the same answer for listed and unlisted emails (criterion 5)", async ({ app }) => {
  const listed = await requestLink(app.url, "ben@example.com");
  const unlisted = await requestLink(app.url, "stranger@example.com");
  expect(unlisted).toEqual(listed);
  expect(listed.status).toBe(200);
  await linkFor(app.fake, "ben@example.com");
  await new Promise((resolve) => setTimeout(resolve, 500));
  expect(app.fake.emails.map((e) => e.to)).toEqual([["ben@example.com"]]);
});

ownServerTest("a refused email still gets the usual answer (Resend fails)", async ({ app }) => {
  app.fake.failNext("POST", 500);
  const answer = await requestLink(app.url, "ben@example.com");
  expect(answer.status).toBe(200);
  expect(JSON.parse(answer.body).message).toBe("If that email is invited, a link is on its way.");
  await expect.poll(() => app.fake.requests.some((r) => r.method === "POST" && r.path === "/emails")).toBe(true);
  expect(app.fake.emails).toEqual([]);
});

test("a firewall 429 shows the wait message", async ({ page }) => {
  await page.route("**/api/signin-link", (route) => route.fulfill({ status: 429, body: "" }));
  await page.goto("/signin");
  await page.getByLabel("Or get a sign-in link by email").fill("ben@example.com");
  await page.getByRole("button", { name: "Send link" }).click();
  await expect(page.getByRole("main").getByRole("alert")).toHaveText("Too many tries. Wait a minute.");
});
