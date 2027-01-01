export const COULD_NOT_SAVE = "Could not save. Check your connection and press Save again.";
export const SIGNED_OUT = "You are signed out. Sign in in a new tab, then press Save again.";
export const SAVED = "Saved. Others will see it in a few minutes.";

export type SaveOutcome<T> =
  | { kind: "saved"; baseSha: string }
  | { kind: "stale"; data: T; baseSha: string }
  | { kind: "error"; message: string };

// Longer than the server's 10 s limit on one GitHub call, so a slow GitHub gets its own answer first.
const SAVE_TIME_LIMIT_MS = 15_000;

export async function sendSave<T>(file: "tree" | "invites", baseSha: string, data: T): Promise<SaveOutcome<T>> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), SAVE_TIME_LIMIT_MS);
  try {
    const response = await fetch("/api/save", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ file, baseSha, data }),
      signal: controller.signal,
    });
    if (response.status === 401) return { kind: "error", message: SIGNED_OUT };
    const body = await response.json().catch(() => ({}));
    // The catch above also swallows a time-out while the body is read.
    if (controller.signal.aborted) return { kind: "error", message: COULD_NOT_SAVE };
    if (response.status === 200) return { kind: "saved", baseSha: body.baseSha };
    if (response.status === 409) return { kind: "stale", data: body.data, baseSha: body.baseSha };
    if ([400, 403, 422].includes(response.status) && body.message) return { kind: "error", message: body.message };
    return { kind: "error", message: COULD_NOT_SAVE };
  } catch {
    return { kind: "error", message: COULD_NOT_SAVE };
  } finally {
    clearTimeout(timer);
  }
}
