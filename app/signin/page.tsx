"use client";

import { signIn } from "next-auth/react";
import { use, useState, type FormEvent } from "react";

const NOT_ON_LIST = "This email is not on the family list. Try another account, or ask a family admin to add it.";
const COULD_NOT_SIGN_IN = "Could not sign you in. Try again, or use Google.";

export default function SignInPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = use(searchParams);
  const [email, setEmail] = useState("");
  const [sending, setSending] = useState(false);
  const [status, setStatus] = useState("");
  const [alert, setAlert] = useState(error === "AccessDenied" ? NOT_ON_LIST : error ? COULD_NOT_SIGN_IN : "");

  async function sendLink(event: FormEvent) {
    event.preventDefault();
    setSending(true);
    setStatus("");
    setAlert("");
    try {
      const response = await fetch("/api/signin-link", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });
      if (response.status === 429) setAlert("Too many tries. Wait a minute.");
      else if (response.ok) setStatus((await response.json()).message);
      else setAlert("Could not send the link. Try again.");
    } catch {
      setAlert("Could not send the link. Check your connection and try again.");
    } finally {
      setSending(false);
    }
  }

  return (
    <main className="signin">
      <h1>Family tree</h1>
      <p>Sign in to see the family tree.</p>
      <button type="button" className="primary" onClick={() => signIn("google", { callbackUrl: "/" })}>
        Sign in with Google
      </button>
      <p className="hint">If Google sign-in fails, open this page in Safari or Chrome, or use the email link.</p>
      <form onSubmit={sendLink}>
        <label htmlFor="signin-email">Or get a sign-in link by email</label>
        <input
          id="signin-email"
          type="email"
          autoComplete="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
        <button type="submit" disabled={sending}>
          {sending ? "Sending..." : "Send link"}
        </button>
      </form>
      <p role="status">{status}</p>
      <p role="alert">{alert}</p>
    </main>
  );
}
