import "server-only";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import type { Invites, Tree } from "./schema";

// Vercel has no .git folder, so the blob SHA is computed from the raw bytes the way git does.
export function gitBlobSha(bytes: Buffer): string {
  return createHash("sha1").update(`blob ${bytes.length}\0`).update(bytes).digest("hex");
}

// The fixed "data" path lets the build trace the files into every server bundle, including proxy.ts,
// which next.config.ts outputFileTracingIncludes does not reach. DATA_DIR (tests, local) cannot be traced.
function readBytes(name: string): Buffer {
  const dataDir = process.env.DATA_DIR;
  if (!dataDir || dataDir === "data") return readFileSync(path.join(process.cwd(), "data", name));
  return readFileSync(path.resolve(/*turbopackIgnore: true*/ process.cwd(), dataDir, name));
}

function readDataFile(name: string): { data: unknown; baseSha: string } {
  const bytes = readBytes(name);
  return { data: JSON.parse(bytes.toString("utf8")), baseSha: gitBlobSha(bytes) };
}

export function readTree(): { tree: Tree; baseSha: string } {
  const { data, baseSha } = readDataFile("tree.json");
  return { tree: data as Tree, baseSha };
}

export function readInvites(): { invites: Invites; baseSha: string } {
  const { data, baseSha } = readDataFile("invites.json");
  return { invites: data as Invites, baseSha };
}
