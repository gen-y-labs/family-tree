import type { Browser, Page } from "@playwright/test";
import { expect, ownServerTest, signInAs } from "./test";

type Invites = { relatives: { name: string; role: string; emails: string[] }[] };

const savedInvites = (files: Map<string, Buffer>): Invites => JSON.parse(files.get("data/invites.json")!.toString("utf8"));
const statusRegion = (page: Page) => page.locator("main > .messages [role=status]");
const alertRegion = (page: Page) => page.locator("main > .messages [role=alert]");
const SAVED = "Saved. Others will see it in a few minutes.";

async function pageAs(browser: Browser, url: string, email: string) {
  const context = await browser.newContext({ baseURL: url });
  await signInAs(context, email);
  return context.newPage();
}

// What a person gets on the tree and on /admin: the page, a 404, or the sign-in screen.
async function access(browser: Browser, url: string, email: string) {
  const page = await pageAs(browser, url, email);
  const visit = async (path: string) => {
    const response = await page.goto(path);
    return page.url().endsWith("/signin") ? "signin" : response!.status();
  };
  const result = { tree: await visit("/"), admin: await visit("/admin") };
  await page.context().close();
  return result;
}

async function addRelative(page: Page, name: string, role: "Member" | "Admin", email: string) {
  await page.getByRole("button", { name: "Add relative" }).click();
  await page.getByLabel("Name").fill(name);
  await page.getByLabel("Role").selectOption({ label: role });
  await page.getByLabel("Email 1").fill(email);
  await page.getByRole("button", { name: "Save" }).click();
  await expect(statusRegion(page)).toHaveText(SAVED);
  await expect(page.getByRole("button", { name: "Add relative" })).toBeFocused();
}

ownServerTest("a removed relative's existing session is refused after the redeploy (criterion 7)", async ({ page, context, browser, app }) => {
  const ben = await pageAs(browser, app.url, "ben@example.com");
  await ben.goto("/");
  await expect(ben.getByRole("button", { name: "Ben Example, Born 1958" })).toBeVisible();

  await signInAs(context, "ada@example.com");
  await page.goto("/admin");
  await page.getByRole("button", { name: "Remove Ben Example" }).click();
  const dialog = page.getByRole("dialog", { name: "Remove Ben Example from the family list? They will lose access after the site updates." });
  await dialog.getByRole("button", { name: "Remove" }).click();
  await expect(statusRegion(page)).toHaveText(SAVED);

  await app.redeploy();
  await ben.goto("/");
  await expect(ben).toHaveURL(/\/signin$/);
  expect((await ben.request.put("/api/save", { data: {} })).status()).toBe(401);
});

ownServerTest.describe("first admin (criterion 8)", () => {
  ownServerTest.use({ data: { tree: "tree.json", invites: "invites-empty.json", firstAdmin: "Owner@Example.com" } });

  ownServerTest("FIRST_ADMIN_EMAIL opens /admin while the list is empty, and the first save writes it", async ({ page, context, browser, app }) => {
    await signInAs(context, "owner@example.com");
    const response = await page.goto("/admin");
    expect(response!.status()).toBe(200);
    await expect(page.getByRole("cell", { name: "owner@example.com" }).first()).toBeVisible();
    await addRelative(page, "Dan Example", "Member", "dan@example.com");
    expect(savedInvites(app.fake.files).relatives).toEqual([
      { name: "owner@example.com", role: "admin", emails: ["owner@example.com"] },
      { name: "Dan Example", role: "member", emails: ["dan@example.com"] },
    ]);
    expect(await access(browser, app.url, "stranger@example.com")).toEqual({ tree: "signin", admin: "signin" });
  });
});

ownServerTest("added emails sign in with their role after the redeploy (criterion 9)", async ({ page, context, browser, app }) => {
  expect(await access(browser, app.url, "dan@example.com")).toEqual({ tree: "signin", admin: "signin" });
  await signInAs(context, "ada@example.com");
  await page.goto("/admin");
  await addRelative(page, "Dan Example", "Member", "dan@example.com");
  await addRelative(page, "Erin Example", "Admin", "erin@example.com");

  await app.redeploy();
  expect(await access(browser, app.url, "dan@example.com")).toEqual({ tree: 200, admin: 404 });
  expect(await access(browser, app.url, "erin@example.com")).toEqual({ tree: 200, admin: 200 });
});

ownServerTest("role changes both ways apply after the redeploy (criterion 10)", async ({ page, context, browser, app }) => {
  await signInAs(context, "ada@example.com");
  await page.goto("/admin");
  await page.getByRole("button", { name: "Edit Ben Example" }).click();
  await page.getByLabel("Role").selectOption({ label: "Admin" });
  await page.getByRole("button", { name: "Save" }).click();
  await expect(statusRegion(page)).toHaveText(SAVED);

  await page.getByRole("button", { name: "Edit Ada Example" }).click();
  await page.getByLabel("Role").selectOption({ label: "Member" });
  await page.getByRole("button", { name: "Save" }).click();
  const dialog = page.getByRole("dialog", { name: "Make yourself a member? You will lose access to this page." });
  await dialog.getByRole("button", { name: "Make me a member" }).click();
  await expect(statusRegion(page)).toHaveText(SAVED);

  expect(await access(browser, app.url, "ben@example.com")).toEqual({ tree: 200, admin: 404 });
  await app.redeploy();
  expect(await access(browser, app.url, "ben@example.com")).toEqual({ tree: 200, admin: 200 });
  expect(await access(browser, app.url, "ada@example.com")).toEqual({ tree: 200, admin: 404 });
});

ownServerTest("the last admin cannot be removed or made a member (criterion 11)", async ({ page, context, app }) => {
  await page.setViewportSize({ width: 390, height: 600 });
  await signInAs(context, "ada@example.com");
  await page.goto("/admin");
  await page.getByRole("button", { name: "Remove Ada Example" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Remove" }).click();
  await expect(alertRegion(page)).toHaveText("The family needs at least one admin.");

  await page.getByRole("button", { name: "Edit Ada Example" }).click();
  await page.getByLabel("Role").selectOption({ label: "Member" });
  await page.getByRole("button", { name: "Save" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Make me a member" }).click();
  await expect(alertRegion(page)).toHaveText("The family needs at least one admin.");
  await expect(alertRegion(page)).toBeInViewport();
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByRole("button", { name: "Edit Ada Example" })).toBeFocused();
  expect(app.fake.commits).toEqual([]);
});

ownServerTest("a stale invite-list save is refused, and Load latest keeps both changes (criterion 23)", async ({ page, context, browser, app }) => {
  await signInAs(context, "ada@example.com");
  await page.goto("/admin");
  const b = await pageAs(browser, app.url, "ada.work@example.com");
  await b.goto("/admin");

  await page.getByRole("button", { name: "Edit Cleo Example" }).click();
  await b.getByRole("button", { name: "Edit Cleo Example" }).click();
  await b.getByLabel("Name").fill("Cleo Quinn");
  await b.getByRole("button", { name: "Save" }).click();
  await expect(statusRegion(b)).toHaveText(SAVED);

  await page.getByLabel("Role").selectOption({ label: "Admin" });
  await page.getByRole("button", { name: "Save" }).click();
  await expect(alertRegion(page)).toContainText(
    "Not saved yet. The invite list changed since you opened it. Load the latest, then save again. Your typing is kept.",
  );
  expect(savedInvites(app.fake.files).relatives[2]).toEqual({ name: "Cleo Quinn", role: "member", emails: ["cleo@example.com"] });

  await page.getByRole("button", { name: "Load latest" }).click();
  await expect(page.getByLabel("Name")).toHaveValue("Cleo Quinn");
  await expect(page.getByLabel("Role")).toHaveValue("admin");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(statusRegion(page)).toHaveText(SAVED);
  expect(savedInvites(app.fake.files).relatives[2]).toEqual({ name: "Cleo Quinn", role: "admin", emails: ["cleo@example.com"] });
  await expect(page.getByRole("button", { name: "Edit Cleo Quinn" })).toBeFocused();
  await b.context().close();
});

ownServerTest("after Load latest, a relative removed by someone else is reported", async ({ page, context, browser, app }) => {
  await signInAs(context, "ada@example.com");
  await page.goto("/admin");
  const b = await pageAs(browser, app.url, "ada.work@example.com");
  await b.goto("/admin");
  await page.getByRole("button", { name: "Edit Cleo Example" }).click();
  await b.getByRole("button", { name: "Remove Cleo Example" }).click();
  await b.getByRole("dialog").getByRole("button", { name: "Remove" }).click();
  await expect(statusRegion(b)).toHaveText(SAVED);

  await page.getByLabel("Role").selectOption({ label: "Admin" });
  await page.getByRole("button", { name: "Save" }).click();
  await page.getByRole("button", { name: "Load latest" }).click();
  await expect(page.locator(".relative-form").getByRole("alert")).toHaveText(
    "Cleo Example was changed or removed by someone else. Your changes were not saved. Check the list before adding them again.",
  );
  await expect(page.getByRole("button", { name: "Save" })).toBeDisabled();
  expect(savedInvites(app.fake.files).relatives.map((r) => r.name)).toEqual(["Ada Example", "Ben Example"]);
  await b.context().close();
});
