import { spawn, type ChildProcess } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { FAKE_COMMIT_SHA } from "./fake-services";

export const TEST_NEXTAUTH_SECRET = "e2e-nextauth-secret";
export const SHARED_PORT = 3100;

export function serverEnv(port: number, settings: { dataDir: string; fakeUrl?: string; firstAdmin?: string }) {
  // Port 9 refuses connections, so the shared server cannot reach any GitHub.
  const fakeUrl = settings.fakeUrl ?? "http://127.0.0.1:9";
  return {
    ...process.env,
    NODE_ENV: "production" as const,
    NEXT_TELEMETRY_DISABLED: "1",
    NEXTAUTH_URL: `http://localhost:${port}`,
    NEXTAUTH_SECRET: TEST_NEXTAUTH_SECRET,
    SIGNIN_LINK_SECRET: "e2e-link-secret",
    COMMIT_SHA: FAKE_COMMIT_SHA,
    DATA_DIR: settings.dataDir,
    GITHUB_API_URL: fakeUrl,
    GITHUB_TOKEN: "fake-token",
    RESEND_API_URL: fakeUrl,
    RESEND_API_KEY: "fake-key",
    EMAIL_FROM: "Family Tree <signin@example.com>",
    GOOGLE_CLIENT_ID: "fake-client-id",
    GOOGLE_CLIENT_SECRET: "fake-client-secret",
    FIRST_ADMIN_EMAIL: settings.firstAdmin ?? "",
  };
}

export function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      server.close(() => (typeof address === "object" && address ? resolve(address.port) : reject(new Error("No port"))));
    });
  });
}

// Copies the files a fake GitHub holds into a new folder, the way a deploy takes them from the commit.
export function writeDataDir(files: Map<string, Buffer>): string {
  const dir = mkdtempSync(path.join(tmpdir(), "family-tree-data-"));
  writeFileSync(path.join(dir, "tree.json"), files.get("data/tree.json")!);
  writeFileSync(path.join(dir, "invites.json"), files.get("data/invites.json")!);
  return dir;
}

const nextBin = createRequire(import.meta.url).resolve("next/dist/bin/next");

export async function startNext(port: number, env: NodeJS.ProcessEnv): Promise<ChildProcess> {
  const child = spawn(process.execPath, [nextBin, "start", "--port", String(port)], { env, stdio: ["ignore", "pipe", "pipe"] });
  let output = "";
  child.stdout!.on("data", (chunk) => (output += chunk));
  child.stderr!.on("data", (chunk) => (output += chunk));
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error(`next start exited early:\n${output}`);
    try {
      const response = await fetch(`http://localhost:${port}/signin`);
      if (response.ok) return child;
    } catch {
      // Not listening yet.
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  child.kill();
  throw new Error(`next start did not answer on port ${port}:\n${output}`);
}

export function stopNext(child: ChildProcess): Promise<void> {
  if (child.exitCode !== null) return Promise.resolve();
  return new Promise((resolve) => {
    child.once("exit", () => resolve());
    child.kill("SIGTERM");
  });
}
