import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";
import { authOptions } from "@/lib/auth";
import { commitRepoFile, readRepoFile } from "@/lib/github";
import { findRelativeIn } from "@/lib/invites";
import { validateInvites, validateTree, type Invites } from "@/lib/schema";

const FILES = {
  tree: { path: "data/tree.json", validate: validateTree, message: "Update family tree" },
  invites: { path: "data/invites.json", validate: validateInvites, message: "Update invite list" },
};

const RETRIES = 3;
const COULD_NOT_SAVE = "Could not save. Check your connection and press Save again.";

function reply(status: number, body: object) {
  return NextResponse.json(body, { status });
}

export async function PUT(request: Request) {
  const session = await getServerSession(authOptions);
  const email = session?.user?.email;
  if (!email) return reply(401, { message: "You are signed out." });

  const body = await request.json().catch(() => null);
  if (body?.file !== "tree" && body?.file !== "invites") {
    return reply(400, { message: "Only the tree and the invite list can be saved." });
  }
  if (typeof body.baseSha !== "string" || !/^[0-9a-f]{40}$/.test(body.baseSha)) {
    return reply(400, { message: "The save is missing the version it started from." });
  }
  const file = FILES[body.file as keyof typeof FILES];
  const baseSha: string = body.baseSha;

  try {
    // The live list, not the built one, so a removed or demoted person cannot save before the redeploy.
    const liveInvites = JSON.parse((await readRepoFile(FILES.invites.path)).text) as Invites;
    const caller = findRelativeIn(liveInvites, email);
    if (!caller) return reply(403, { message: "This email is not on the family list." });
    if (body.file === "invites" && caller.role !== "admin") {
      return reply(403, { message: "Only a family admin can change the invite list." });
    }

    const checked = file.validate(body.data);
    if (!checked.ok) return reply(422, { message: checked.message });
    const text = `${JSON.stringify(checked.data, null, 2)}\n`;

    for (let attempt = 0; attempt <= RETRIES; attempt++) {
      const result = await commitRepoFile({
        path: file.path,
        text,
        baseSha,
        message: file.message,
        author: { name: caller.name, email },
      });
      if (result.status === "saved") return reply(200, { baseSha: result.sha });
      // GitHub also answers 409 when the other data file changed at the same moment; only then retry.
      const latest = await readRepoFile(file.path);
      if (latest.sha !== baseSha) {
        return reply(409, { message: "The file changed since it was opened.", data: JSON.parse(latest.text), baseSha: latest.sha });
      }
    }
    return reply(503, { message: COULD_NOT_SAVE });
  } catch (error) {
    console.error("Save failed", error);
    return reply(502, { message: COULD_NOT_SAVE });
  }
}
