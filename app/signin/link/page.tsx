"use client";

import { signIn } from "next-auth/react";
import { useRouter } from "next/navigation";
import { use, useState } from "react";

const MESSAGES: Record<string, string> = {
  LinkExpired: "This link no longer works. Ask for a new one.",
  CredentialsSignin: "This email is not on the family list. Ask a family admin to add it.",
  AccessDenied: "This email is not on the family list. Ask a family admin to add it.",
};
const COULD_NOT_SIGN_IN = "Could not sign you in. Try again, or use Google.";

// Only pressing the button uses the link, so mail scanners that open links do not use it up.
export default function SignInLinkPage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { token = "" } = use(searchParams);
  const router = useRouter();
  const [state, setState] = useState<"ready" | "signing-in" | "done">("ready");
  const [alert, setAlert] = useState("");

  async function signInWithLink() {
    setState("signing-in");
    setAlert("");
    const result = await signIn("email-link", { token, redirect: false }).catch(() => undefined);
    if (result?.ok && !result.error) {
      router.push("/");
      return;
    }
    const code = result?.error ?? "";
    const message = MESSAGES[code];
    setAlert(message ?? COULD_NOT_SIGN_IN);
    setState(message ? "done" : "ready");
  }

  return (
    <main className="signin">
      <h1>Family tree</h1>
      <p>Press the button to sign in.</p>
      <button type="button" className="primary" disabled={state !== "ready"} onClick={signInWithLink}>
        {state === "signing-in" ? "Signing in..." : "Sign in"}
      </button>
      <p role="alert">{alert}</p>
      <p>
        <a href="/signin">Back to sign-in</a>
      </p>
    </main>
  );
}
