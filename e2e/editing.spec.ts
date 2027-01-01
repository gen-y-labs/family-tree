import type { Browser, Page } from "@playwright/test";
import { expect, ownServerTest, personButton, signInAs, test } from "./test";

type Tree = { people: { id: string; givenName: string; familyName: string; [key: string]: unknown }[]; parentChild: unknown[]; partners: unknown[] };

const savedTree = (files: Map<string, Buffer>): Tree => JSON.parse(files.get("data/tree.json")!.toString("utf8"));
const statusRegion = (page: Page) => page.locator(".tree-screen > [role=status]");
const alertRegion = (page: Page) => page.locator(".tree-screen .messages [role=alert]");

async function openPerson(page: Page, name: string) {
  await personButton(page, name).click();
  await expect(page.getByRole("heading", { level: 2, name })).toBeVisible();
}

async function openAs(browser: Browser, baseURL: string, email: string) {
  const context = await browser.newContext({ baseURL });
  await signInAs(context, email);
  const page = await context.newPage();
  await page.goto("/");
  return page;
}

async function deletePerson(page: Page, name: string) {
  await openPerson(page, name);
  await page.getByRole("button", { name: "Delete" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete" }).click();
  await expect(statusRegion(page)).toHaveText("Saved. Others will see it in a few minutes.");
}

async function box(page: Page, name: string) {
  return (await personButton(page, name).boundingBox())!;
}

async function cardBox(page: Page, name: string) {
  return (await personButton(page, name).locator("..").boundingBox())!;
}

type Point = { x: number; y: number };

// Where each drawn line starts and ends, in the same page coordinates as boundingBox().
async function lineEnds(page: Page): Promise<{ start: Point; end: Point }[]> {
  return page.locator("svg.lines path").evaluateAll((paths) =>
    paths.map((element) => {
      const path = element as SVGPathElement;
      const m = path.getScreenCTM()!;
      const at = (length: number) => {
        const p = path.getPointAtLength(length);
        return { x: m.a * p.x + m.c * p.y + m.e, y: m.b * p.x + m.d * p.y + m.f };
      };
      return { start: at(0), end: at(path.getTotalLength()) };
    }),
  );
}

const near = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y) < 2;

ownServerTest.describe("add a person (criteria 14, 15)", () => {
  ownServerTest.use({ data: { tree: "tree-empty.json", invites: "invites.json" } });

  ownServerTest("from an empty tree, with every field", async ({ page, context, app }) => {
    await signInAs(context, "ben@example.com");
    await page.goto("/");
    await expect(page.getByText("No one here yet. Add the first person.")).toBeVisible();
    await page.locator(".empty").getByRole("button", { name: "Add person" }).click();

    await page.getByLabel("Given name").fill("Ivy");
    await page.getByLabel("Family name").fill("Nakamura");
    const birth = page.getByRole("group", { name: "Birth date" });
    await birth.getByLabel("Year").fill("1932");
    await birth.getByLabel("Month").selectOption({ label: "March" });
    await page.getByLabel("Birth place").fill("Osaka");
    await page.getByLabel("Deceased").check();
    const death = page.getByRole("group", { name: "Death date" });
    await death.getByLabel("Year").fill("2001");
    await death.getByLabel("Month").selectOption({ label: "June" });
    await death.getByLabel("Day").fill("9");
    await page.getByLabel("Death place").fill("Kobe");
    await page.getByRole("button", { name: "Save" }).click();

    await expect(statusRegion(page)).toHaveText("Saved. Others will see it in a few minutes.");
    await expect(page.getByRole("button", { name: "Ivy Nakamura, 1932 to 2001" })).toBeVisible();
    const details = page.locator(".details");
    await expect(details).toContainText("March 1932, Osaka");
    await expect(details).toContainText("9 June 2001, Kobe");
    expect(savedTree(app.fake.files).people).toEqual([
      expect.objectContaining({
        givenName: "Ivy",
        familyName: "Nakamura",
        birthDate: "1932-03",
        birthPlace: "Osaka",
        deathDate: "2001-06-09",
        deathPlace: "Kobe",
        living: false,
      }),
    ]);
  });

  ownServerTest("a year and month show as entered, and a year alone stays a year", async ({ page, context, app }) => {
    await signInAs(context, "ben@example.com");
    await page.goto("/");
    await page.locator(".toolbar").getByRole("button", { name: "Add person" }).click();
    await page.getByLabel("Given name").fill("Jon");
    await page.getByLabel("Family name").fill("Park");
    const birth = page.getByRole("group", { name: "Birth date" });
    await birth.getByLabel("Year").fill("1932");
    await birth.getByLabel("Month").selectOption({ label: "March" });
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.locator(".details")).toContainText("March 1932");
    expect(savedTree(app.fake.files).people[0].birthDate).toBe("1932-03");

    await page.getByRole("button", { name: "Edit" }).click();
    await birth.getByLabel("Month").selectOption({ label: "No month" });
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.locator(".details dd").nth(2)).toHaveText("1932");
    expect(savedTree(app.fake.files).people[0].birthDate).toBe("1932");
  });

  ownServerTest("a failed check shows field errors and focuses the first wrong field", async ({ page, context }) => {
    await signInAs(context, "ben@example.com");
    await page.goto("/");
    await page.locator(".toolbar").getByRole("button", { name: "Add person" }).click();
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.getByLabel("Given name")).toBeFocused();
    await expect(page.getByLabel("Given name")).toHaveAccessibleDescription("Enter a given name.");

    await page.getByLabel("Given name").fill("Kay");
    await page.getByLabel("Family name").fill("Lee");
    const birth = page.getByRole("group", { name: "Birth date" });
    await birth.getByLabel("Year").fill("1932");
    await birth.getByLabel("Day").fill("4");
    await page.getByRole("button", { name: "Save" }).click();
    await expect(birth.getByText("Pick a month before adding a day.")).toBeVisible();
    await expect(birth.getByLabel("Day")).toBeFocused();
    await expect(birth.getByLabel("Day")).toHaveAttribute("aria-invalid", "true");
    await expect(birth.getByLabel("Year")).not.toHaveAttribute("aria-invalid");
    await expect(birth.getByLabel("Year")).toHaveAccessibleDescription("Pick a month before adding a day.");
  });
});

ownServerTest("add a child who is already in the tree (criterion 16)", async ({ page, context, app }) => {
  await signInAs(context, "ben@example.com");
  await page.goto("/");
  await openPerson(page, "Eve Quarrington");
  await page.getByRole("button", { name: "Add child" }).click();
  await page.getByRole("button", { name: "Someone already in the tree" }).click();
  await page.getByLabel("Find them by name").fill("hana");
  await page.locator(".sheet").getByRole("button", { name: "Hana Whitlock, born 1985" }).click();
  await expect(page.getByText("Eve Quarrington is the parent of Hana Whitlock.")).toBeVisible();
  await page.locator(".sheet").getByRole("button", { name: "Save" }).click();
  await expect(statusRegion(page)).toHaveText("Saved. Others will see it in a few minutes.");
  expect(savedTree(app.fake.files).parentChild).toContainEqual({ parentId: "p_eve", childId: "p_hana" });
  await page.getByRole("button", { name: "Close" }).click();
  expect((await box(page, "Hana Whitlock")).y).toBeGreaterThan((await box(page, "Eve Quarrington")).y);
  const [eve, hana] = [await cardBox(page, "Eve Quarrington"), await cardBox(page, "Hana Whitlock")];
  const eveBottom = { x: eve.x + eve.width / 2, y: eve.y + eve.height };
  const hanaTop = { x: hana.x + hana.width / 2, y: hana.y };
  expect((await lineEnds(page)).some(({ start, end }) => near(start, eveBottom) && near(end, hanaTop))).toBe(true);
});

ownServerTest("link two people as partners (criterion 17)", async ({ page, context, app }) => {
  await signInAs(context, "ben@example.com");
  await page.goto("/");
  await openPerson(page, "Dora Example");
  await page.getByRole("button", { name: "Add partner" }).click();
  await page.getByRole("button", { name: "A new person" }).click();
  await page.getByLabel("Given name").fill("Omar");
  await page.getByLabel("Family name").fill("Haddad");
  await expect(page.getByText("Dora Example and Omar Haddad are partners.")).toBeVisible();
  await page.getByRole("button", { name: "Save" }).click();
  await expect(statusRegion(page)).toHaveText("Saved. Others will see it in a few minutes.");
  const omar = savedTree(app.fake.files).people.find((p) => p.givenName === "Omar")!;
  expect(savedTree(app.fake.files).partners).toContainEqual({ a: "p_dora", b: omar.id });
  await page.getByRole("button", { name: "Close" }).click();
  const [dora, omarBox] = [await box(page, "Dora Example"), await box(page, "Omar Haddad")];
  expect(Math.abs(dora.y - omarBox.y)).toBeLessThan(1);
  expect(Math.abs(dora.x - omarBox.x)).toBeLessThan(260);
  const [left, right] = [await cardBox(page, "Dora Example"), await cardBox(page, "Omar Haddad")].sort((a, b) => a.x - b.x);
  const leftEdge = { x: left.x + left.width, y: left.y + left.height / 2 };
  const rightEdge = { x: right.x, y: right.y + right.height / 2 };
  expect((await lineEnds(page)).some(({ start, end }) => near(start, leftEdge) && near(end, rightEdge))).toBe(true);
});

ownServerTest("delete a person through the panel (criterion 18)", async ({ page, context, app }) => {
  await signInAs(context, "ben@example.com");
  await page.goto("/");
  await openPerson(page, "Gus Example");
  await page.getByRole("button", { name: "Delete" }).click();
  const dialog = page.getByRole("dialog", { name: "Delete Gus Example? This also removes 2 links. This cannot be undone in the app." });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Cancel" })).toBeFocused();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole("button", { name: "Delete" })).toBeFocused();
  expect(app.fake.commits).toEqual([]);

  await statusRegion(page).evaluate((region) => region.setAttribute("data-before-delete", ""));
  await page.getByRole("button", { name: "Delete" }).click();
  await dialog.getByRole("button", { name: "Delete" }).click();
  await expect(statusRegion(page)).toHaveText("Saved. Others will see it in a few minutes.");
  await expect(statusRegion(page)).toHaveAttribute("data-before-delete");
  await expect(page.locator(".tree-screen > .messages .status")).toHaveText("Saved. Others will see it in a few minutes.");
  await expect(personButton(page, "Gus Example")).toHaveCount(0);
  await expect(personButton(page, "Ben Example")).toBeFocused();
  await expect(personButton(page, "Finn Example")).toBeVisible();
  expect(savedTree(app.fake.files).people.map((p) => p.id)).toEqual(["p_ada", "p_carl", "p_ben", "p_dora", "p_eve", "p_finn", "p_hana"]);
});

ownServerTest("Back closes the delete dialog with the panel and deletes nothing", async ({ page, context, app }) => {
  await signInAs(context, "ben@example.com");
  await page.goto("/");
  await openPerson(page, "Hana Whitlock");
  await page.getByRole("button", { name: "Delete" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.goBack();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.locator(".sheet")).toHaveCount(0);
  await expect(page).toHaveURL(/\/$/);
  await expect(personButton(page, "Hana Whitlock")).toBeVisible();
  expect(app.fake.commits).toEqual([]);
});

ownServerTest("unlink asks first and removes one link", async ({ page, context, app }) => {
  await signInAs(context, "ben@example.com");
  await page.goto("/");
  await openPerson(page, "Hana Whitlock");
  await page.getByRole("button", { name: "Remove the link: Dora Example is the parent of Hana Whitlock" }).click();
  const dialog = page.getByRole("dialog", { name: "Remove the link: Dora Example is the parent of Hana Whitlock?" });
  await dialog.getByRole("button", { name: "Remove" }).click();
  await expect(statusRegion(page)).toHaveText("Saved. Others will see it in a few minutes.");
  expect(savedTree(app.fake.files).parentChild).not.toContainEqual({ parentId: "p_dora", childId: "p_hana" });
});

ownServerTest("edit a person (criterion 19)", async ({ page, context, app }) => {
  await signInAs(context, "ben@example.com");
  await page.goto("/");
  await openPerson(page, "Ben Example");
  await page.getByRole("button", { name: "Edit" }).click();
  await page.getByLabel("Birth place").fill("Whitby");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.locator(".details")).toContainText("14 July 1958, Whitby");
  expect(savedTree(app.fake.files).people.find((p) => p.id === "p_ben")!.birthPlace).toBe("Whitby");
  await expect(page.locator(".sheet .messages .status")).toHaveText("Saved. Others will see it in a few minutes.");
  await page.getByRole("button", { name: "Edit" }).click();
  await expect(statusRegion(page)).toHaveText("");
});

ownServerTest("a person cannot become their own ancestor (criterion 20)", async ({ page, context, app }) => {
  await signInAs(context, "ben@example.com");
  await page.goto("/");
  const tree = savedTree(app.fake.files);
  const looped = { ...tree, parentChild: [...tree.parentChild, { parentId: "p_finn", childId: "p_ada" }] };
  const response = await page.request.put("/api/save", {
    data: { file: "tree", baseSha: "0".repeat(40), data: looped },
  });
  expect(response.status()).toBe(422);
  expect((await response.json()).message).toBe("This would make Ada Example their own ancestor.");

  await openPerson(page, "Ada Example");
  await page.getByRole("button", { name: "Add parent" }).click();
  await page.getByRole("button", { name: "Someone already in the tree" }).click();
  await page.getByLabel("Find them by name").fill("finn");
  await page.locator(".sheet").getByRole("button", { name: "Finn Example, born 1990" }).click();
  await page.locator(".sheet").getByRole("button", { name: "Save" }).click();
  await expect(alertRegion(page)).toHaveText("This would make Ada Example their own ancestor.");
  expect(app.fake.commits).toEqual([]);
});

ownServerTest("a save commits with the member's email and shows at once (criterion 21)", async ({ page, context, app }) => {
  await signInAs(context, "ben@example.com");
  await page.goto("/");
  let saves = 0;
  page.on("request", (request) => {
    if (request.url().endsWith("/api/save")) saves++;
  });
  await openPerson(page, "Dora Example");
  await page.getByRole("button", { name: "Edit" }).click();
  await page.getByLabel("Given name").fill("Dorothy");
  await page.getByRole("button", { name: "Save" }).dblclick();
  await expect(statusRegion(page)).toHaveText("Saved. Others will see it in a few minutes.");
  await expect(page.getByRole("button", { name: "Dorothy Example, Born 1961" })).toBeVisible();
  expect(saves).toBe(1);
  expect(app.fake.commits).toMatchObject([{ path: "data/tree.json", authorName: "Ben Example", authorEmail: "ben@example.com" }]);
});

ownServerTest("others see a save after the redeploy (criterion 22)", async ({ page, context, browser, app }) => {
  await signInAs(context, "ben@example.com");
  await page.goto("/");
  await openPerson(page, "Finn Example");
  await page.getByRole("button", { name: "Edit" }).click();
  await page.getByLabel("Birth place").fill("Harrogate");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(statusRegion(page)).toHaveText("Saved. Others will see it in a few minutes.");

  await app.redeploy();
  const cleo = await openAs(browser, app.url, "cleo@example.com");
  await openPerson(cleo, "Finn Example");
  await expect(cleo.locator(".details")).toContainText("1990, Harrogate");
  await cleo.context().close();
});

ownServerTest("a stale save is refused, and Load latest keeps both changes (criterion 23)", async ({ page, context, browser, app }) => {
  await signInAs(context, "ben@example.com");
  await page.goto("/");
  const b = await openAs(browser, app.url, "cleo@example.com");

  await openPerson(page, "Dora Example");
  await page.getByRole("button", { name: "Edit" }).click();
  await openPerson(b, "Dora Example");
  await b.getByRole("button", { name: "Edit" }).click();

  await b.getByLabel("Birth place").fill("Hull");
  await b.getByRole("button", { name: "Save" }).click();
  await expect(statusRegion(b)).toHaveText("Saved. Others will see it in a few minutes.");

  await page.getByLabel("Given name").fill("Dorothy");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(alertRegion(page)).toContainText(
    "Not saved yet. The tree changed since you opened it. Load the latest, then save again. Your typing is kept.",
  );
  await expect(page.getByLabel("Given name")).toHaveValue("Dorothy");
  expect(savedTree(app.fake.files).people.find((p) => p.id === "p_dora")).toMatchObject({ givenName: "Dora", birthPlace: "Hull" });

  await page.getByRole("button", { name: "Load latest" }).click();
  await expect(page.getByLabel("Given name")).toHaveValue("Dorothy");
  await expect(page.getByLabel("Birth place")).toHaveValue("Hull");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(statusRegion(page)).toHaveText("Saved. Others will see it in a few minutes.");
  expect(savedTree(app.fake.files).people.find((p) => p.id === "p_dora")).toMatchObject({ givenName: "Dorothy", birthPlace: "Hull" });
  await b.context().close();
});

ownServerTest("after Load latest, a field both changed keeps the editor's value and says the latest one", async ({ page, context, browser, app }) => {
  await signInAs(context, "ben@example.com");
  await page.goto("/");
  const b = await openAs(browser, app.url, "cleo@example.com");
  await openPerson(page, "Ada Example");
  await page.getByRole("button", { name: "Edit" }).click();
  await openPerson(b, "Ada Example");
  await b.getByRole("button", { name: "Edit" }).click();
  await b.getByLabel("Birth place").fill("Hull");
  await b.getByLabel("Death place").fill("");
  await b.getByRole("button", { name: "Save" }).click();
  await expect(statusRegion(b)).toHaveText("Saved. Others will see it in a few minutes.");

  await page.getByLabel("Birth place").fill("Bradford");
  await page.getByLabel("Death place").fill("Scarborough");
  await page.getByRole("button", { name: "Save" }).click();
  await page.getByRole("button", { name: "Load latest" }).click();
  await expect(page.getByLabel("Birth place")).toHaveValue("Bradford");
  await expect(page.getByLabel("Birth place")).toHaveAccessibleDescription("Someone else changed this to: Hull.");
  await expect(page.getByLabel("Death place")).toHaveAccessibleDescription("Someone else cleared this.");
  await expect(statusRegion(page)).toHaveText("Someone else also changed 2 fields. Check them, then press Save again.");
  await b.context().close();
});

ownServerTest("after Load latest, a date both changed keeps the editor's whole date", async ({ page, context, browser, app }) => {
  await signInAs(context, "ben@example.com");
  await page.goto("/");
  const b = await openAs(browser, app.url, "cleo@example.com");
  await openPerson(page, "Dora Example");
  await page.getByRole("button", { name: "Edit" }).click();
  await openPerson(b, "Dora Example");
  await b.getByRole("button", { name: "Edit" }).click();

  const otherBirth = b.getByRole("group", { name: "Birth date" });
  await otherBirth.getByLabel("Month").selectOption({ label: "March" });
  await b.getByRole("button", { name: "Save" }).click();
  await expect(statusRegion(b)).toHaveText("Saved. Others will see it in a few minutes.");

  const birth = page.getByRole("group", { name: "Birth date" });
  await birth.getByLabel("Year").fill("1962");
  await birth.getByLabel("Month").selectOption({ label: "May" });
  await birth.getByLabel("Day").fill("3");
  await page.getByRole("button", { name: "Save" }).click();
  await page.getByRole("button", { name: "Load latest" }).click();
  await expect(birth.getByLabel("Year")).toHaveValue("1962");
  await expect(birth.getByLabel("Month")).toHaveValue("5");
  await expect(birth.getByLabel("Day")).toHaveValue("3");
  await expect(birth.getByLabel("Year")).toHaveAccessibleDescription("Someone else changed this to: March 1961.");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(statusRegion(page)).toHaveText("Saved. Others will see it in a few minutes.");
  expect(savedTree(app.fake.files).people.find((p) => p.id === "p_dora")!.birthDate).toBe("1962-05-03");
  await b.context().close();
});

ownServerTest("after Load latest, a person someone else deleted is reported", async ({ page, context, browser, app }) => {
  await signInAs(context, "ben@example.com");
  await page.goto("/");
  await openPerson(page, "Gus Example");
  await page.getByRole("button", { name: "Edit" }).click();

  const b = await openAs(browser, app.url, "cleo@example.com");
  await deletePerson(b, "Gus Example");

  await page.getByLabel("Birth place").fill("Ripon");
  await page.getByRole("button", { name: "Save" }).click();
  await page.getByRole("button", { name: "Load latest" }).click();
  await expect(page.locator(".person-form").getByRole("alert")).toHaveText(
    "Gus Example was deleted by someone else. Your changes were not saved.",
  );
  await expect(page.getByRole("button", { name: "Save" })).toBeDisabled();
  expect(savedTree(app.fake.files).people.some((p) => p.id === "p_gus")).toBe(false);
  await b.context().close();
});

ownServerTest("Load latest leaves focus when someone else deleted the focused person", async ({ page, context, browser, app }) => {
  await signInAs(context, "ben@example.com");
  await page.goto("/");
  await openPerson(page, "Gus Example");
  await page.getByRole("button", { name: "Focus" }).click();
  await expect(page.getByText("Showing Gus Example's family")).toBeVisible();

  const b = await openAs(browser, app.url, "cleo@example.com");
  await deletePerson(b, "Gus Example");

  await openPerson(page, "Ben Example");
  await page.getByRole("button", { name: "Edit" }).click();
  await page.getByLabel("Birth place").fill("Ripon");
  await page.getByRole("button", { name: "Save" }).click();
  await page.getByRole("button", { name: "Load latest" }).click();
  await expect(page.getByText("Showing Gus Example's family")).toHaveCount(0);
  await expect(personButton(page, "Dora Example")).toBeVisible();
  await b.context().close();
});

ownServerTest("after Load latest, a death detail someone else changed shows while Living is picked", async ({ page, context, browser, app }) => {
  await signInAs(context, "ben@example.com");
  await page.goto("/");
  const b = await openAs(browser, app.url, "cleo@example.com");
  await openPerson(page, "Ada Example");
  await page.getByRole("button", { name: "Edit" }).click();
  await openPerson(b, "Ada Example");
  await b.getByRole("button", { name: "Edit" }).click();
  await b.getByLabel("Death place").fill("Whitby");
  await b.getByRole("button", { name: "Save" }).click();
  await expect(statusRegion(b)).toHaveText("Saved. Others will see it in a few minutes.");

  await page.getByLabel("Living", { exact: true }).check();
  await page.getByRole("button", { name: "Save" }).click();
  await page.getByRole("button", { name: "Load latest" }).click();
  await expect(page.getByRole("group", { name: "Living or deceased" })).toHaveAccessibleDescription(
    "Death place: Someone else changed this to: Whitby.",
  );
  await b.context().close();
});

// The next save commits on the server, but its answer never reaches the browser, which gives up.
async function saveButLoseTheAnswer(page: Page) {
  let committed!: () => void;
  const done = new Promise<void>((resolve) => (committed = resolve));
  await page.route(
    "**/api/save",
    async (route) => {
      await route.fetch();
      committed();
    },
    { times: 1 },
  );
  await page.getByRole("button", { name: "Save" }).click();
  await done;
  await page.clock.fastForward(25_000);
  await expect(alertRegion(page)).toHaveText("Could not save. Check your connection and press Save again.");
}

async function saveAgainAfterLoadLatest(page: Page) {
  await page.getByRole("button", { name: "Save" }).click();
  await expect(alertRegion(page)).toContainText("Not saved yet. The tree changed since you opened it.");
  await page.getByRole("button", { name: "Load latest" }).click();
  await page.getByRole("button", { name: "Save" }).click();
  await expect(statusRegion(page)).toHaveText("Saved. Others will see it in a few minutes.");
}

ownServerTest.describe("an add that saved but timed out in the browser", () => {
  ownServerTest("Load latest and Save again adds the person once", async ({ page, context, app }) => {
    await page.clock.install();
    await signInAs(context, "ben@example.com");
    await page.goto("/");
    await page.locator(".toolbar").getByRole("button", { name: "Add person" }).click();
    await page.getByLabel("Given name").fill("Ivy");
    await page.getByLabel("Family name").fill("Nakamura");
    await saveButLoseTheAnswer(page);
    await saveAgainAfterLoadLatest(page);
    expect(savedTree(app.fake.files).people.filter((p) => p.givenName === "Ivy")).toHaveLength(1);
  });

  ownServerTest("Load latest and Save again adds the relative and the link once", async ({ page, context, app }) => {
    await page.clock.install();
    await signInAs(context, "ben@example.com");
    await page.goto("/");
    await openPerson(page, "Dora Example");
    await page.getByRole("button", { name: "Add partner" }).click();
    await page.getByRole("button", { name: "A new person" }).click();
    await page.getByLabel("Given name").fill("Omar");
    await page.getByLabel("Family name").fill("Haddad");
    await saveButLoseTheAnswer(page);
    await saveAgainAfterLoadLatest(page);
    const saved = savedTree(app.fake.files);
    const omars = saved.people.filter((p) => p.givenName === "Omar");
    expect(omars).toHaveLength(1);
    expect(saved.partners.filter((l) => JSON.stringify(l) === JSON.stringify({ a: "p_dora", b: omars[0].id }))).toHaveLength(1);
  });
});

// Holds every save until the test calls the returned function.
async function holdSaves(page: Page) {
  let release!: () => void;
  const released = new Promise<void>((resolve) => (release = resolve));
  await page.route("**/api/save", async (route) => {
    await released;
    await route.continue();
  });
  return release;
}

ownServerTest.describe("while a save runs, the panel stays", () => {
  ownServerTest("Close, Escape, Back, and Focus wait for a delete, which then stays in the app", async ({ page, context, app }) => {
    await signInAs(context, "ben@example.com");
    await page.goto("/");
    const release = await holdSaves(page);
    await openPerson(page, "Gus Example");
    await page.getByRole("button", { name: "Delete" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Delete" }).click();
    await expect(statusRegion(page)).toHaveText("Saving...");

    await page.getByRole("button", { name: "Close" }).click();
    await expect(page.getByRole("heading", { level: 2, name: "Gus Example" })).toBeVisible();
    await page.keyboard.press("Escape");
    await page.goBack();
    await page.getByRole("button", { name: "Focus" }).click();
    await expect(page.getByRole("heading", { level: 2, name: "Gus Example" })).toBeVisible();
    await expect(page.getByText("Showing Gus Example's family")).toHaveCount(0);

    release();
    await expect(statusRegion(page)).toHaveText("Saved. Others will see it in a few minutes.");
    await expect(page.locator(".sheet")).toHaveCount(0);
    await expect(personButton(page, "Gus Example")).toHaveCount(0);
    await openPerson(page, "Ben Example");
    await page.getByRole("button", { name: "Close" }).click();
    await expect(page).toHaveURL(/\/$/);
    await expect(personButton(page, "Ben Example")).toBeVisible();
    expect(app.fake.commits).toHaveLength(1);
  });

  ownServerTest("Close and Back do not offer Discard for a form that is saving", async ({ page, context, app }) => {
    await signInAs(context, "ben@example.com");
    await page.goto("/");
    const release = await holdSaves(page);
    await page.locator(".toolbar").getByRole("button", { name: "Add person" }).click();
    await page.getByLabel("Given name").fill("Ivy");
    await page.getByLabel("Family name").fill("Nakamura");
    await page.getByRole("button", { name: "Save" }).click();
    await expect(statusRegion(page)).toHaveText("Saving...");

    await page.getByRole("button", { name: "Close" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await page.getByRole("button", { name: "Cancel" }).click();
    await page.goBack();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.getByLabel("Given name")).toHaveValue("Ivy");

    release();
    await expect(page.getByRole("heading", { level: 2, name: "Ivy Nakamura" })).toBeVisible();
    expect(savedTree(app.fake.files).people.some((p) => p.givenName === "Ivy")).toBe(true);
    await page.getByRole("button", { name: "Close" }).click();
    await expect(page.locator(".sheet")).toHaveCount(0);
    await expect(page).toHaveURL(/\/$/);
    await expect(personButton(page, "Ivy Nakamura")).toBeVisible();
  });

  ownServerTest("no other person or form opens while a save runs, so the save cannot replace it", async ({ page, context }) => {
    await signInAs(context, "ben@example.com");
    await page.goto("/");
    const releaseEdit = await holdSaves(page);
    await openPerson(page, "Finn Example");
    await page.getByRole("button", { name: "Edit" }).click();
    await page.getByLabel("Birth place").fill("Harrogate");
    await page.getByRole("button", { name: "Save" }).click();
    await expect(statusRegion(page)).toHaveText("Saving...");
    await personButton(page, "Dora Example").click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await page.locator(".toolbar").getByRole("button", { name: "Add person" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.getByRole("heading", { level: 2, name: "Edit Finn Example" })).toBeVisible();
    releaseEdit();
    await expect(statusRegion(page)).toHaveText("Saved. Others will see it in a few minutes.");

    const releaseLink = await holdSaves(page);
    await openPerson(page, "Eve Quarrington");
    await page.getByRole("button", { name: "Add child" }).click();
    await page.getByRole("button", { name: "Someone already in the tree" }).click();
    await page.getByLabel("Find them by name").fill("hana");
    await page.locator(".sheet").getByRole("button", { name: "Hana Whitlock, born 1985" }).click();
    await page.locator(".sheet").getByRole("button", { name: "Save" }).click();
    await expect(statusRegion(page)).toHaveText("Saving...");
    await personButton(page, "Dora Example").click();
    await expect(page.getByRole("heading", { level: 2, name: "Add child for Eve Quarrington" })).toBeVisible();
    releaseLink();
    await expect(page.getByRole("heading", { level: 2, name: "Eve Quarrington", exact: true })).toBeVisible();

    await openPerson(page, "Dora Example");
    await page.getByRole("button", { name: "Edit" }).click();
    await page.getByLabel("Birth place").fill("Hull");
    await expect(page.getByRole("heading", { level: 2, name: "Edit Dora Example" })).toBeVisible();
    await expect(page.getByLabel("Birth place")).toHaveValue("Hull");
  });

  ownServerTest("pressing a relative's name does not move the tree or take the return focus", async ({ page, context }) => {
    await signInAs(context, "ben@example.com");
    await page.goto("/");
    await openPerson(page, "Ben Example");
    const viewport = page.locator(".react-flow__viewport");
    const before = await viewport.evaluate((el) => (el as HTMLElement).style.transform);
    const release = await holdSaves(page);
    await page.getByRole("button", { name: "Remove the link: Ben Example is the parent of Gus Example" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Remove" }).click();
    await expect(statusRegion(page)).toHaveText("Saving...");

    await page.locator(".sheet").getByRole("button", { name: "Ada Example", exact: true }).click();
    expect(await viewport.evaluate((el) => (el as HTMLElement).style.transform)).toBe(before);

    release();
    await expect(statusRegion(page)).toHaveText("Saved. Others will see it in a few minutes.");
    await expect(page.getByRole("heading", { level: 2, name: "Ben Example" })).toBeVisible();
    await page.getByRole("button", { name: "Close" }).click();
    await expect(personButton(page, "Ben Example")).toBeFocused();
  });
});

test.describe("save errors", () => {
  test("a 401 keeps the form open with the typing", async ({ page, context }) => {
    await signInAs(context, "ben@example.com");
    await page.goto("/");
    await openPerson(page, "Ben Example");
    await page.getByRole("button", { name: "Edit" }).click();
    await page.getByLabel("Birth place").fill("Ripon");
    await context.clearCookies();
    await page.getByRole("button", { name: "Save" }).click();
    await expect(alertRegion(page)).toHaveText("You are signed out. Sign in in a new tab, then press Save again.");
    await expect(page.getByLabel("Birth place")).toHaveValue("Ripon");
    await page.getByRole("button", { name: "Close" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Discard" }).click();
    await expect(page.locator(".sheet")).toHaveCount(0);
    await expect(alertRegion(page)).toHaveText("");
  });

  test("a network failure keeps the form open with the typing", async ({ page, context }) => {
    await signInAs(context, "ben@example.com");
    await page.goto("/");
    await page.route("**/api/save", (route) => route.abort("internetdisconnected"));
    await openPerson(page, "Ben Example");
    await page.getByRole("button", { name: "Edit" }).click();
    await page.getByLabel("Birth place").fill("Ripon");
    await page.getByRole("button", { name: "Save" }).click();
    await expect(alertRegion(page)).toHaveText("Could not save. Check your connection and press Save again.");
    await expect(page.getByLabel("Birth place")).toHaveValue("Ripon");
    await expect(page.getByRole("button", { name: "Save" })).toBeEnabled();
  });

  test("a save with no answer stops waiting, keeps the typing, and frees the panel", async ({ page, context }) => {
    await page.clock.install();
    await signInAs(context, "ben@example.com");
    await page.goto("/");
    await page.route("**/api/save", () => {});
    await openPerson(page, "Ben Example");
    await page.getByRole("button", { name: "Edit" }).click();
    await page.getByLabel("Birth place").fill("Ripon");
    await page.getByRole("button", { name: "Save" }).click();
    await expect(statusRegion(page)).toHaveText("Saving...");
    await page.clock.fastForward(25_000);
    await expect(alertRegion(page)).toHaveText("Could not save. Check your connection and press Save again.");
    await expect(page.getByLabel("Birth place")).toHaveValue("Ripon");
    await page.getByRole("button", { name: "Close" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Discard" }).click();
    await expect(page.locator(".sheet")).toHaveCount(0);
  });

  test("closing a form with changes asks first", async ({ page, context }) => {
    await signInAs(context, "ben@example.com");
    await page.goto("/");
    await openPerson(page, "Ben Example");
    await page.getByRole("button", { name: "Edit" }).click();
    await page.getByLabel("Birth place").fill("Ripon");
    await page.getByRole("button", { name: "Close" }).click();
    const dialog = page.getByRole("dialog", { name: "Discard your changes?" });
    await dialog.getByRole("button", { name: "Keep editing" }).click();
    await expect(page.getByLabel("Birth place")).toHaveValue("Ripon");
    await page.getByRole("button", { name: "Close" }).click();
    await dialog.getByRole("button", { name: "Discard" }).click();
    await expect(page.locator(".sheet")).toHaveCount(0);
    await expect(personButton(page, "Ben Example")).toBeFocused();
  });

  test("opening another person or Add person from a form with changes asks first", async ({ page, context }) => {
    await signInAs(context, "ben@example.com");
    await page.goto("/");
    await openPerson(page, "Ben Example");
    await page.getByRole("button", { name: "Edit" }).click();
    await page.getByLabel("Birth place").fill("Ripon");
    const dialog = page.getByRole("dialog", { name: "Discard your changes?" });

    await personButton(page, "Ada Example").click();
    await dialog.getByRole("button", { name: "Keep editing" }).click();
    await expect(page.getByLabel("Birth place")).toHaveValue("Ripon");

    await page.locator(".toolbar").getByRole("button", { name: "Add person" }).click();
    await dialog.getByRole("button", { name: "Keep editing" }).click();
    await expect(page.getByLabel("Birth place")).toHaveValue("Ripon");

    await personButton(page, "Ada Example").click();
    await dialog.getByRole("button", { name: "Discard" }).click();
    await expect(page.getByRole("heading", { level: 2, name: "Ada Example" })).toBeVisible();
    await page.getByRole("button", { name: "Close" }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.locator(".sheet")).toHaveCount(0);
  });

  test("Add person over another form starts empty, and Discard clears the typing", async ({ page, context }) => {
    await signInAs(context, "ben@example.com");
    await page.goto("/");
    const addPerson = page.locator(".toolbar").getByRole("button", { name: "Add person" });
    const dialog = page.getByRole("dialog", { name: "Discard your changes?" });

    await openPerson(page, "Ben Example");
    await page.getByRole("button", { name: "Edit" }).click();
    await expect(page.getByLabel("Given name")).toHaveValue("Ben");
    await addPerson.click();
    await expect(page.getByRole("heading", { level: 2, name: "Add person" })).toBeVisible();
    await expect(page.getByLabel("Given name")).toHaveValue("");

    await page.getByLabel("Given name").fill("Zed");
    await addPerson.click();
    await dialog.getByRole("button", { name: "Discard" }).click();
    await expect(page.getByLabel("Given name")).toHaveValue("");
    await page.getByLabel("Given name").fill("Yan");
    await page.getByRole("button", { name: "Close" }).click();
    await expect(dialog).toBeVisible();
  });
});

test("each Add relative step takes focus, and Escape still closes the form", async ({ page, context }) => {
  await signInAs(context, "ben@example.com");
  await page.goto("/");
  await openPerson(page, "Eve Quarrington");
  await page.getByRole("button", { name: "Add child" }).click();
  await page.getByRole("button", { name: "Someone already in the tree" }).click();
  await expect(page.getByLabel("Find them by name")).toBeFocused();
  await page.getByLabel("Find them by name").fill("hana");
  await page.locator(".sheet").getByRole("button", { name: "Hana Whitlock, born 1985" }).click();
  await expect(page.getByRole("heading", { level: 2, name: "Add child for Eve Quarrington" })).toBeFocused();
  await page.getByRole("button", { name: "Pick someone else" }).click();
  await expect(page.getByLabel("Find them by name")).toBeFocused();

  await page.getByRole("button", { name: "Close" }).click();
  await openPerson(page, "Eve Quarrington");
  await page.getByRole("button", { name: "Add child" }).click();
  await page.getByRole("button", { name: "A new person" }).click();
  await expect(page.getByRole("heading", { level: 2, name: "Add child: a new person" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.locator(".sheet")).toHaveCount(0);
});

test("focus comes back after Add person and moves to a person picked in search", async ({ page, context }) => {
  await signInAs(context, "ben@example.com");
  await page.goto("/");
  const addPerson = page.locator(".toolbar").getByRole("button", { name: "Add person" });
  await addPerson.click();
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(page.locator(".sheet")).toHaveCount(0);
  await expect(addPerson).toBeFocused();

  await page.getByRole("searchbox", { name: "Search" }).fill("gus");
  await page.locator(".search-results").getByRole("button", { name: "Gus Example, born 1993" }).click();
  await expect(personButton(page, "Gus Example")).toBeFocused();
});
