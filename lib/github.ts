import "server-only";

const REPO = "gen-y-labs/family-tree";
const BRANCH = "main";
export const GITHUB_TIME_LIMIT_MS = 10_000;

function callGitHub(route: string, init: { method?: string; body?: unknown } = {}): Promise<Response> {
  const base = process.env.GITHUB_API_URL ?? "https://api.github.com";
  return fetch(`${base}/repos/${REPO}${route}`, {
    method: init.method ?? "GET",
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${process.env.GITHUB_TOKEN}`,
      "Content-Type": "application/json",
      "X-GitHub-Api-Version": "2022-11-28",
    },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
    cache: "no-store",
    signal: AbortSignal.timeout(GITHUB_TIME_LIMIT_MS),
  });
}

export async function readRepoFile(path: string): Promise<{ text: string; sha: string }> {
  const response = await callGitHub(`/contents/${path}?ref=${BRANCH}`);
  if (!response.ok) throw new Error(`GitHub read of ${path} failed with status ${response.status}`);
  const body = (await response.json()) as { content: string; sha: string };
  return { text: Buffer.from(body.content, "base64").toString("utf8"), sha: body.sha };
}

export async function commitRepoFile(file: {
  path: string;
  text: string;
  baseSha: string;
  message: string;
  author: { name: string; email: string };
}): Promise<{ status: "saved"; sha: string } | { status: "conflict" }> {
  const response = await callGitHub(`/contents/${file.path}`, {
    method: "PUT",
    body: {
      message: file.message,
      content: Buffer.from(file.text, "utf8").toString("base64"),
      sha: file.baseSha,
      branch: BRANCH,
      author: file.author,
    },
  });
  if (response.status === 409) return { status: "conflict" };
  if (!response.ok) throw new Error(`GitHub commit of ${file.path} failed with status ${response.status}`);
  const body = (await response.json()) as { content: { sha: string } };
  return { status: "saved", sha: body.content.sha };
}

export async function createRef(ref: string, sha: string): Promise<number> {
  const response = await callGitHub("/git/refs", { method: "POST", body: { ref, sha } });
  return response.status;
}
