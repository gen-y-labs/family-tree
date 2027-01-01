import { readFileSync, rmSync } from "node:fs";
import path from "node:path";
import { test as base, expect, type BrowserContext, type Page } from "@playwright/test";
import { encode } from "next-auth/jwt";
import { startFakeServices, type FakeServices } from "./fake-services";
import { freePort, serverEnv, startNext, stopNext, TEST_NEXTAUTH_SECRET, writeDataDir } from "./server";

export { expect };

export const FIXTURE_NAMES = ["Whitlock", "Quarrington", "Leeds", "ada@example.com", "cleo@example.com"];

export async function signInAs(context: BrowserContext, email: string) {
  const value = await encode({ token: { email, name: email, sub: email }, secret: TEST_NEXTAUTH_SECRET });
  await context.addCookies([
    { name: "next-auth.session-token", value, domain: "localhost", path: "/", httpOnly: true, sameSite: "Lax" },
  ]);
}

export function personButton(page: Page, name: string) {
  return page.locator(".card .person", { has: page.locator(".name", { hasText: new RegExp(`^${name}$`) }) });
}

export const test = base;

type Data = { tree: string; invites: string; firstAdmin?: string };
type App = { url: string; fake: FakeServices; redeploy: () => Promise<void> };

// A test that saves, redeploys, or needs other starting data gets its own server and fake services.
// The fake GitHub starts from the same fixture files as the server's DATA_DIR folder.
export const ownServerTest = base.extend<{ data: Data; app: App }>({
  data: [{ tree: "tree.json", invites: "invites.json" }, { option: true }],
  app: async ({ data }, provide) => {
    const read = (name: string) => readFileSync(path.join("e2e/fixtures", name));
    const fake = await startFakeServices({ "data/tree.json": read(data.tree), "data/invites.json": read(data.invites) });
    const port = await freePort();
    const dirs = [writeDataDir(fake.files)];
    const start = (dataDir: string) => startNext(port, serverEnv(port, { dataDir, fakeUrl: fake.url, firstAdmin: data.firstAdmin }));
    let server = await start(dirs[0]);
    await provide({
      url: `http://localhost:${port}`,
      fake,
      redeploy: async () => {
        await stopNext(server);
        dirs.push(writeDataDir(fake.files));
        server = await start(dirs[dirs.length - 1]);
      },
    });
    await stopNext(server);
    await fake.close();
    for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
  },
  baseURL: async ({ app }, provide) => provide(app.url),
});
