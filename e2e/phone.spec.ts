import type { Page } from "@playwright/test";
import { expect, ownServerTest, personButton, signInAs, test } from "./test";

async function viewport(page: Page) {
  const transform = await page.locator(".react-flow__viewport").evaluate((el) => (el as HTMLElement).style.transform);
  const [, x, y, zoom] = /translate\((-?[\d.]+)px, ?(-?[\d.]+)px\) scale\(([\d.]+)\)/.exec(transform)!.map(Number);
  return { x, y, zoom };
}

async function expectCentred(page: Page, name: string) {
  const canvas = (await page.locator(".canvas").boundingBox())!;
  await expect
    .poll(async () => {
      const card = (await personButton(page, name).locator("..").boundingBox())!;
      return Math.hypot(card.x + card.width / 2 - (canvas.x + canvas.width / 2), card.y + card.height / 2 - (canvas.y + canvas.height / 2));
    })
    .toBeLessThan(4);
}

// Playwright has no multi-touch API, and WebKit has no Touch constructor, so the pinch is sent as touch
// events carrying the fields the zoom library reads.
async function touch(page: Page, type: "touchstart" | "touchmove" | "touchend", points: [number, number][]) {
  await page.locator(".react-flow__pane").evaluate(
    (pane, { type, points }) => {
      const touches = points.map(([clientX, clientY], identifier) => ({ identifier, target: pane, clientX, clientY, pageX: clientX, pageY: clientY }));
      const event = new Event(type, { bubbles: true, cancelable: true });
      const active = type === "touchend" ? [] : touches;
      Object.defineProperties(event, {
        touches: { value: active },
        targetTouches: { value: active },
        changedTouches: { value: touches },
      });
      pane.dispatchEvent(event);
    },
    { type, points },
  );
}

test.describe("phone @phone", () => {
  test.beforeEach(async ({ context, page }) => {
    await signInAs(context, "ben@example.com");
    await page.goto("/");
    await expect(personButton(page, "Ada Example")).toBeVisible();
  });

  test("drag and two-finger pinch move the view; +, - and Back to top work (criterion 25)", async ({ page }) => {
    const start = await viewport(page);
    const canvas = (await page.locator(".canvas").boundingBox())!;
    const [cx, cy] = [canvas.x + canvas.width / 2, canvas.y + canvas.height / 2];

    await page.mouse.move(cx, cy + 100);
    await page.mouse.down();
    await page.mouse.move(cx - 80, cy + 20, { steps: 8 });
    await page.mouse.up();
    const dragged = await viewport(page);
    expect(dragged.x).toBeLessThan(start.x - 40);
    expect(dragged.y).toBeLessThan(start.y - 40);

    await touch(page, "touchstart", [[cx - 20, cy + 150], [cx + 20, cy + 150]]);
    for (let spread = 30; spread <= 120; spread += 15) {
      await touch(page, "touchmove", [[cx - spread, cy + 150], [cx + spread, cy + 150]]);
    }
    await touch(page, "touchend", [[cx - 120, cy + 150], [cx + 120, cy + 150]]);
    await expect.poll(async () => (await viewport(page)).zoom).toBeGreaterThan(dragged.zoom * 1.5);

    const pinched = (await viewport(page)).zoom;
    await page.getByRole("button", { name: "Zoom out" }).click();
    await expect.poll(async () => (await viewport(page)).zoom).toBeLessThan(pinched);
    const zoomedOut = (await viewport(page)).zoom;
    await page.getByRole("button", { name: "Zoom in" }).click();
    await expect.poll(async () => (await viewport(page)).zoom).toBeGreaterThan(zoomedOut);

    await page.getByRole("button", { name: "Back to top" }).click();
    await expect.poll(() => viewport(page)).toEqual(start);
  });

  test("search centres the picked person, even inside a collapsed branch (criterion 26)", async ({ page }) => {
    const search = page.getByRole("searchbox", { name: "Search" });
    await search.fill("GUS");
    await page.locator(".search-results").getByRole("button", { name: "Gus Example, born 1993" }).click();
    await expectCentred(page, "Gus Example");

    await page.getByRole("button", { name: "Back to top" }).click();
    await page.getByRole("button", { name: "Hide Dora Example's descendants" }).click();
    await expect(personButton(page, "Hana Whitlock")).toHaveCount(0);
    await search.fill("whit");
    await page.locator(".search-results").getByRole("button", { name: "Hana Whitlock, born 1985" }).click();
    await expect(personButton(page, "Hana Whitlock")).toBeVisible();
    await expectCentred(page, "Hana Whitlock");

    await search.fill("Zebedee");
    await expect(page.getByText("No one found. Check the spelling.")).toBeVisible();

    await search.fill("");
    await personButton(page, "Dora Example").click();
    await page.getByRole("button", { name: "Focus" }).click();
    await expect(page.getByText("Showing Dora Example's family")).toBeVisible();
    await expect(personButton(page, "Gus Example")).toHaveCount(0);
    await search.fill("gus");
    await page.locator(".search-results").getByRole("button", { name: "Gus Example, born 1993" }).click();
    await expect(page.getByText("Showing Dora Example's family")).toHaveCount(0);
    await expectCentred(page, "Gus Example");
  });

  test("focus shows ancestors and descendants; branches collapse and expand (criterion 27)", async ({ page }) => {
    const ben = async () => (await personButton(page, "Ben Example").boundingBox())!;
    const opened = await ben();
    await page.getByRole("button", { name: "Hide Ben Example's descendants" }).click();
    await expect(personButton(page, "Finn Example")).toHaveCount(0);
    await expect(personButton(page, "Gus Example")).toHaveCount(0);
    await expect.poll(async () => Math.hypot((await ben()).x - opened.x, (await ben()).y - opened.y)).toBeLessThan(1);
    await page.getByRole("button", { name: "Show Ben Example's descendants" }).click();
    await expect.poll(async () => Math.hypot((await ben()).x - opened.x, (await ben()).y - opened.y)).toBeLessThan(1);
    // Only on-screen cards are drawn, and Finn is off screen on a narrow phone.
    await expect(personButton(page, "Gus Example")).toBeVisible();

    await personButton(page, "Dora Example").click();
    await page.getByRole("button", { name: "Focus" }).click();
    await expect(page.getByText("Showing Dora Example's family")).toBeVisible();
    await expect(personButton(page, "Hana Whitlock")).toBeVisible();
    await expect(personButton(page, "Ada Example")).toBeVisible();
    await expect(personButton(page, "Ben Example")).toHaveCount(0);
    await page.getByRole("button", { name: "Show everyone" }).click();
    await expect(page.getByText("Showing Dora Example's family")).toHaveCount(0);
    await expect(personButton(page, "Ben Example")).toBeVisible();
  });

  test("details show every field, and relative links open that person (criterion 28)", async ({ page }) => {
    await personButton(page, "Ada Example").click();
    const details = page.locator(".details");
    await expect(details.getByRole("heading", { name: "Ada Example" })).toBeVisible();
    for (const text of ["Ada", "Example", "March 1932, Leeds", "Deceased", "2001, York"]) {
      await expect(details.locator("dd", { hasText: new RegExp(`^${text}$`) })).toHaveCount(1);
    }
    await expect(details.getByRole("region", { name: "Parents" })).toContainText("None recorded.");
    await details.getByRole("region", { name: "Partners" }).getByRole("button", { name: "Carl Example", exact: true }).click();
    await expect(details.getByRole("heading", { name: "Carl Example" })).toBeVisible();
    await details.getByRole("region", { name: "Children" }).getByRole("button", { name: "Dora Example", exact: true }).click();
    await expect(details.getByRole("heading", { name: "Dora Example" })).toBeVisible();
    await details.getByRole("region", { name: "Children" }).getByRole("button", { name: "Hana Whitlock", exact: true }).click();
    await expect(details.getByRole("heading", { name: "Hana Whitlock" })).toBeVisible();
  });

  test("Back closes the panel and stays on the tree", async ({ page }) => {
    await personButton(page, "Ben Example").click();
    await expect(page.locator(".sheet")).toBeVisible();
    await page.goBack();
    await expect(page.locator(".sheet")).toHaveCount(0);
    await expect(page).toHaveURL(/\/$/);
    await expect(personButton(page, "Ben Example")).toBeVisible();
  });

  test("Back from a form with changes asks first and keeps the typing", async ({ page }) => {
    await personButton(page, "Ben Example").click();
    await page.getByRole("button", { name: "Edit" }).click();
    await page.getByLabel("Birth place").fill("Ripon");
    await page.goBack();
    const dialog = page.getByRole("dialog", { name: "Discard your changes?" });
    await dialog.getByRole("button", { name: "Keep editing" }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByLabel("Birth place")).toHaveValue("Ripon");
    await expect(page).toHaveURL(/\/$/);
  });

  test("the menu has Sign out, and Invite list for admins (criterion 29)", async ({ page, context }) => {
    await page.getByRole("button", { name: "Menu" }).click();
    await expect(page.getByRole("link", { name: "Invite list" })).toHaveCount(0);
    await page.getByRole("button", { name: "Sign out" }).click();
    await expect(page).toHaveURL(/\/signin$/);

    await signInAs(context, "ada@example.com");
    await page.goto("/");
    await page.getByRole("button", { name: "Menu" }).click();
    await page.getByRole("link", { name: "Invite list" }).click();
    await expect(page).toHaveURL(/\/admin$/);
  });

  test("the menu closes on Escape and on a tap outside it", async ({ page }) => {
    const menu = page.getByRole("button", { name: "Menu" });
    await menu.click();
    await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("button", { name: "Sign out" })).toBeHidden();
    await expect(menu).toBeFocused();

    await menu.click();
    await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();
    const canvas = (await page.locator(".canvas").boundingBox())!;
    await page.mouse.click(canvas.x + 10, canvas.y + canvas.height - 10);
    await expect(page.getByRole("button", { name: "Sign out" })).toBeHidden();
  });

  test("controls are at least 44 by 44 px at the opening zoom", async ({ page }) => {
    const expectTappable = async (selector: string) => {
      let checked = 0;
      for (const target of await page.locator(selector).all()) {
        if (!(await target.isVisible())) continue;
        const size = (await target.boundingBox())!;
        expect(Math.min(size.width, size.height), await target.getAttribute("aria-label") ?? (await target.textContent()) ?? "").toBeGreaterThanOrEqual(44);
        checked++;
      }
      expect(checked, selector).toBeGreaterThan(0);
    };
    await expectTappable(".card button, .toolbar button, .zoom-group button");

    const search = page.getByRole("searchbox", { name: "Search" });
    await search.fill("example");
    await expectTappable(".search-results button");
    await search.fill("");

    await personButton(page, "Dora Example").click();
    await expectTappable(".sheet-top button");
    await expectTappable(".relatives button");
    await page.getByRole("button", { name: "Focus" }).click();
    await expectTappable(".focus-bar button");
  });
});

ownServerTest.describe("300 people (criterion 24) @phone", () => {
  ownServerTest.use({ data: { tree: "tree-300.json", invites: "invites.json" } });

  ownServerTest("usable within 3 seconds on a phone over 4G", async ({ page, context, browserName }) => {
    await signInAs(context, "ben@example.com");
    await page.request.get("/");
    const cdp = browserName === "chromium" ? await context.newCDPSession(page) : null;
    if (cdp) {
      await cdp.send("Network.enable");
      await cdp.send("Network.emulateNetworkConditions", {
        offline: false,
        latency: 150,
        downloadThroughput: (1.6 * 1024 * 1024) / 8,
        uploadThroughput: (750 * 1024) / 8,
      });
      await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
    }

    const started = Date.now();
    await page.goto("/");
    const first = page.locator(".card .person").first();
    await first.click();
    await expect(page.locator(".sheet")).toBeVisible();
    expect(Date.now() - started).toBeLessThan(3000);
    await page.getByRole("button", { name: "Close" }).click();
    await expect(page.locator(".sheet")).toHaveCount(0);

    if (!cdp) return;
    await page.evaluate(() => {
      const w = window as unknown as { frames_: number[] };
      w.frames_ = [];
      let last = performance.now();
      const tick = (now: number) => {
        w.frames_.push(now - last);
        last = now;
        if (w.frames_.length < 400) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
    const canvas = (await page.locator(".canvas").boundingBox())!;
    const before = await viewport(page);
    await page.mouse.move(canvas.x + canvas.width / 2, canvas.y + canvas.height - 40);
    await page.mouse.down();
    for (let i = 0; i < 60; i++) {
      await page.mouse.move(canvas.x + canvas.width / 2 - i * 12, canvas.y + canvas.height - 40 - (i % 20) * 6);
    }
    await page.mouse.up();
    expect((await viewport(page)).x).toBeLessThan(before.x - 200);
    const frames = (await page.evaluate(() => (window as unknown as { frames_: number[] }).frames_)).slice(1);
    const sorted = [...frames].sort((a, b) => a - b);
    const p95 = sorted[Math.floor(sorted.length * 0.95)];
    expect(p95).toBeLessThan(33);
  });
});
