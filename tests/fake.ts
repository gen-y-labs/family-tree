import { readFileSync } from "node:fs";
import { afterEach, beforeEach, vi } from "vitest";
import { startFakeServices, type FakeServices } from "@/e2e/fake-services";

export function useFakeGitHub(files = { tree: "tree.json", invites: "invites.json" }) {
  const fake = { current: undefined as unknown as FakeServices };
  beforeEach(async () => {
    fake.current = await startFakeServices({
      "data/tree.json": readFileSync(`e2e/fixtures/${files.tree}`),
      "data/invites.json": readFileSync(`e2e/fixtures/${files.invites}`),
    });
    vi.stubEnv("GITHUB_API_URL", fake.current.url);
    vi.stubEnv("RESEND_API_URL", fake.current.url);
  });
  afterEach(async () => {
    vi.unstubAllEnvs();
    await fake.current.close();
  });
  return fake;
}
