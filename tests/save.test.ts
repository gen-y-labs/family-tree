import { readFileSync } from "node:fs";
import { getServerSession } from "next-auth";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PUT } from "@/app/api/save/route";
import { gitBlobSha } from "@/lib/data";
import { GITHUB_TIME_LIMIT_MS } from "@/lib/github";
import { sendSave } from "@/lib/save";
import type { Tree } from "@/lib/schema";
import { useFakeGitHub } from "./fake";

vi.mock("next-auth", async (original) => ({ ...(await original<object>()), getServerSession: vi.fn() }));

const treeBytes = readFileSync("e2e/fixtures/tree.json");
const tree: Tree = JSON.parse(treeBytes.toString("utf8"));
const treeSha = gitBlobSha(treeBytes);
const invites = JSON.parse(readFileSync("e2e/fixtures/invites.json", "utf8"));
const invitesSha = gitBlobSha(readFileSync("e2e/fixtures/invites.json"));

function signedInAs(email: string | null) {
  vi.mocked(getServerSession).mockResolvedValue(email ? { user: { email }, expires: "" } : null);
}

function save(body: unknown) {
  return PUT(new Request("https://family.example/api/save", { method: "PUT", body: JSON.stringify(body) }));
}

const renamed = (t: Tree, name: string): Tree => ({
  ...t,
  people: t.people.map((p) => (p.id === "p_ben" ? { ...p, givenName: name } : p)),
});

describe("PUT /api/save", () => {
  const fake = useFakeGitHub();
  beforeEach(() => signedInAs("ben@example.com"));

  describe("other files (criterion 13)", () => {
    it.each(["package.json", "data/tree.json", "../.env", ".github/workflows/deploy.yml", "constructor", "__proto__", "", null, 3])(
      "refuses file %j with 400 and never calls GitHub",
      async (file) => {
        const response = await save({ file, baseSha: treeSha, data: tree });
        expect(response.status).toBe(400);
        expect(fake.current.requests).toEqual([]);
      },
    );
  });

  it("commits with the relative's sign-in email as author and returns the new baseSha (criterion 21)", async () => {
    const next = renamed(tree, "Benjamin");
    const response = await save({ file: "tree", baseSha: treeSha, data: next });
    expect(response.status).toBe(200);
    const saved = fake.current.files.get("data/tree.json")!;
    expect(saved.toString("utf8")).toBe(`${JSON.stringify(next, null, 2)}\n`);
    expect(await response.json()).toEqual({ baseSha: gitBlobSha(saved) });
    expect(fake.current.commits).toMatchObject([{ path: "data/tree.json", authorName: "Ben Example", authorEmail: "ben@example.com" }]);
  });

  it("refuses an invite-list save from a member with 403 (criterion 12)", async () => {
    const response = await save({ file: "invites", baseSha: invitesSha, data: invites });
    expect(response.status).toBe(403);
    expect(fake.current.commits).toEqual([]);
  });

  it("lets an admin save the invite list, and refuses removing the last admin (criterion 11)", async () => {
    signedInAs("ada.work@example.com");
    const noAdmin = { relatives: invites.relatives.filter((r: { role: string }) => r.role !== "admin") };
    const refused = await save({ file: "invites", baseSha: invitesSha, data: noAdmin });
    expect(refused.status).toBe(422);
    expect(await refused.json()).toEqual({ message: "The family needs at least one admin." });
    const withCleoAdmin = { relatives: [...invites.relatives.slice(0, 2), { ...invites.relatives[2], role: "admin" }] };
    expect((await save({ file: "invites", baseSha: invitesSha, data: withCleoAdmin })).status).toBe(200);
  });

  it("checks the caller against the live invite list", async () => {
    const withoutBen = { relatives: invites.relatives.filter((r: { name: string }) => r.name !== "Ben Example") };
    fake.current.files.set("data/invites.json", Buffer.from(JSON.stringify(withoutBen)));
    const response = await save({ file: "tree", baseSha: treeSha, data: renamed(tree, "Benjamin") });
    expect(response.status).toBe(403);
  });

  it("refuses a parent loop with 422 and a plain message (criterion 20)", async () => {
    const looped = { ...tree, parentChild: [...tree.parentChild, { parentId: "p_finn", childId: "p_ada" }] };
    const response = await save({ file: "tree", baseSha: treeSha, data: looped });
    expect(response.status).toBe(422);
    expect((await response.json()).message).toMatch(/their own ancestor/);
    expect(fake.current.commits).toEqual([]);
  });

  describe("stale saves (criterion 23)", () => {
    it("retries when GitHub answers 409 but the file itself is unchanged", async () => {
      fake.current.failNext("PUT", 409);
      const response = await save({ file: "tree", baseSha: treeSha, data: renamed(tree, "Benjamin") });
      expect(response.status).toBe(200);
      expect(fake.current.requests.filter((r) => r.method === "PUT")).toHaveLength(2);
    });

    it("returns 409 with the latest data and its baseSha when the file changed", async () => {
      const theirs = renamed(tree, "Bertie");
      expect((await save({ file: "tree", baseSha: treeSha, data: theirs })).status).toBe(200);
      const response = await save({ file: "tree", baseSha: treeSha, data: renamed(tree, "Benjamin") });
      expect(response.status).toBe(409);
      const body = await response.json();
      expect(body.data).toEqual(theirs);
      expect(body.baseSha).toBe(gitBlobSha(fake.current.files.get("data/tree.json")!));
      expect(fake.current.commits).toHaveLength(1);
    });
  });

  it("answers 502 when GitHub is down", async () => {
    fake.current.failNext("GET", 500);
    expect((await save({ file: "tree", baseSha: treeSha, data: tree })).status).toBe(502);
  });

  it("answers 401 without a session", async () => {
    signedInAs(null);
    expect((await save({ file: "tree", baseSha: treeSha, data: tree })).status).toBe(401);
  });
});

describe("sendSave", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("waits for a save whose two GitHub calls each take the server's full time limit", async () => {
    vi.useFakeTimers();
    const serverWorstCase = 2 * GITHUB_TIME_LIMIT_MS;
    vi.stubGlobal("fetch", (_url: string, init: RequestInit) =>
      new Promise((resolve, reject) => {
        init.signal!.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")));
        setTimeout(() => resolve(Response.json({ baseSha: "b".repeat(40) })), serverWorstCase);
      }),
    );
    const outcome = sendSave("tree", "a".repeat(40), tree);
    await vi.advanceTimersByTimeAsync(serverWorstCase);
    expect(await outcome).toEqual({ kind: "saved", baseSha: "b".repeat(40) });
  });
});
