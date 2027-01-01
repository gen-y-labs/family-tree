import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { gitBlobSha, readInvites, readTree } from "@/lib/data";

describe("baseSha (criterion 21)", () => {
  it.each(["tree.json", "invites.json"])("the blob SHA of e2e/fixtures/%s equals git hash-object", (name) => {
    const file = `e2e/fixtures/${name}`;
    const expected = execFileSync("git", ["hash-object", file], { encoding: "utf8" }).trim();
    expect(gitBlobSha(readFileSync(file))).toBe(expected);
  });

  it("readTree and readInvites read DATA_DIR and give the file's blob SHA", () => {
    const sha = (name: string) => execFileSync("git", ["hash-object", `e2e/fixtures/${name}`], { encoding: "utf8" }).trim();
    expect(readTree().baseSha).toBe(sha("tree.json"));
    expect(readTree().tree.people).toHaveLength(8);
    expect(readInvites().baseSha).toBe(sha("invites.json"));
  });
});
