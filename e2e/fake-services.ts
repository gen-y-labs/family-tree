import { createHash, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";

// Stands in for GitHub and Resend in tests and local development. Start it by hand with:
//   node e2e/fake-services.ts
// It reads its starting files from DATA_DIR (default e2e/fixtures) and listens on port 4010.

export const FAKE_COMMIT_SHA = "0000000000000000000000000000000000000001";

export type FakeCommit = { path: string; message: string; authorName: string; authorEmail: string; sha: string };
export type FakeEmail = { from: string; to: string[]; subject: string; text: string };

export type FakeServices = {
  url: string;
  files: Map<string, Buffer>;
  commits: FakeCommit[];
  refs: Set<string>;
  emails: FakeEmail[];
  requests: { method: string; path: string }[];
  failNext(method: "GET" | "PUT" | "POST", status: number): void;
  close(): Promise<void>;
};

function blobSha(bytes: Buffer): string {
  return createHash("sha1").update(`blob ${bytes.length}\0`).update(bytes).digest("hex");
}

async function readBody(request: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(chunk as Buffer);
  return chunks.length ? JSON.parse(Buffer.concat(chunks).toString("utf8")) : {};
}

function send(response: ServerResponse, status: number, body: unknown) {
  response.writeHead(status, { "Content-Type": "application/json" });
  response.end(JSON.stringify(body));
}

// Keys of `files` are repo paths, such as data/tree.json.
export async function startFakeServices(files: Record<string, Buffer>, port = 0): Promise<FakeServices> {
  const state = {
    files: new Map(Object.entries(files)),
    commits: [] as FakeCommit[],
    knownCommits: new Set([FAKE_COMMIT_SHA]),
    refs: new Set<string>(),
    emails: [] as FakeEmail[],
    requests: [] as { method: string; path: string }[],
    failures: [] as { method: string; status: number }[],
  };

  const server = createServer(async (request, response) => {
    const url = new URL(request.url ?? "/", "http://fake");
    const method = request.method ?? "GET";
    state.requests.push({ method, path: url.pathname });

    if (method === "POST" && url.pathname === "/emails") {
      const body = await readBody(request);
      state.emails.push({
        from: String(body.from),
        to: body.to as string[],
        subject: String(body.subject),
        text: String(body.text),
      });
      return send(response, 200, { id: randomBytes(8).toString("hex") });
    }

    if (!request.headers.authorization?.startsWith("Bearer ")) return send(response, 401, { message: "Bad credentials" });
    const failure = state.failures.findIndex((f) => f.method === method);
    if (failure >= 0) {
      const [{ status }] = state.failures.splice(failure, 1);
      return send(response, status, { message: "Fake failure" });
    }

    const contents = /^\/repos\/[^/]+\/[^/]+\/contents\/(.+)$/.exec(url.pathname);
    if (contents && method === "GET") {
      const bytes = state.files.get(contents[1]);
      if (!bytes) return send(response, 404, { message: "Not Found" });
      return send(response, 200, { type: "file", encoding: "base64", content: bytes.toString("base64"), sha: blobSha(bytes) });
    }
    if (contents && method === "PUT") {
      const body = await readBody(request);
      const current = state.files.get(contents[1]);
      if (current && body.sha !== blobSha(current)) {
        return send(response, 409, { message: `${contents[1]} does not match ${body.sha}` });
      }
      const bytes = Buffer.from(String(body.content), "base64");
      const author = body.author as { name: string; email: string };
      const commitSha = randomBytes(20).toString("hex");
      state.files.set(contents[1], bytes);
      state.knownCommits.add(commitSha);
      state.commits.push({
        path: contents[1],
        message: String(body.message),
        authorName: author.name,
        authorEmail: author.email,
        sha: commitSha,
      });
      return send(response, 200, { content: { path: contents[1], sha: blobSha(bytes) }, commit: { sha: commitSha } });
    }

    if (method === "POST" && /^\/repos\/[^/]+\/[^/]+\/git\/refs$/.test(url.pathname)) {
      const body = await readBody(request);
      const ref = String(body.ref);
      if (!state.knownCommits.has(String(body.sha))) return send(response, 422, { message: "Object does not exist" });
      if (state.refs.has(ref)) return send(response, 422, { message: "Reference already exists" });
      state.refs.add(ref);
      return send(response, 201, { ref, object: { sha: body.sha, type: "commit" } });
    }

    send(response, 404, { message: "Not Found" });
  });

  await new Promise<void>((resolve) => server.listen(port, "127.0.0.1", resolve));
  const { port: actualPort } = server.address() as AddressInfo;

  return {
    url: `http://127.0.0.1:${actualPort}`,
    files: state.files,
    commits: state.commits,
    refs: state.refs,
    emails: state.emails,
    requests: state.requests,
    failNext: (method, status) => state.failures.push({ method, status }),
    close: () => new Promise((resolve) => server.close(() => resolve())),
  };
}

if (import.meta.main) {
  const dataDir = process.env.DATA_DIR ?? "e2e/fixtures";
  const files = {
    "data/tree.json": readFileSync(path.join(dataDir, "tree.json")),
    "data/invites.json": readFileSync(path.join(dataDir, "invites.json")),
  };
  const fake = await startFakeServices(files, 4010);
  console.log(`Fake GitHub and Resend on ${fake.url}, starting from ${dataDir}. Sign-in emails are printed here.`);
  setInterval(() => {
    for (const email of fake.emails.splice(0)) console.log(`Email to ${email.to.join(", ")}:\n${email.text}\n`);
  }, 500);
}
