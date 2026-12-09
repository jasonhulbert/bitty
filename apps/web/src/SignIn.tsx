import { type FormEvent, useState } from "react";
import { Character } from "./characters/Character.tsx";
import { BITTY } from "./participants.ts";
import { supabase } from "./supabase.ts";

export function SignIn() {
  const [isNew, setIsNew] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    const credentials = { email, password };
    const { error } = isNew
      ? await supabase.auth.signUp(credentials)
      : await supabase.auth.signInWithPassword(credentials);
    if (error) {
      setError(
        isNew
          ? "We couldn't create that account. Try another email, or a longer password."
          : "That email and password don't match. Try again.",
      );
    }
    setBusy(false);
  }

  return (
    <main className="sign-in">
      <form onSubmit={submit}>
        <Character form={BITTY.form} hue={BITTY.hue} size={200} />
        <h1>Bitty</h1>
        <p>
          {isNew ? "Create an account to get started." : "Sign in to pick up where you left off."}
        </p>
        <label>
          Email
          <input
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </label>
        <label>
          Password
          <input
            type="password"
            autoComplete={isNew ? "new-password" : "current-password"}
            required
            minLength={6}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </label>
        {error && <p role="alert">{error}</p>}
        <button type="submit" className="primary" disabled={busy}>
          {isNew ? "Create account" : "Sign in"}
        </button>
        <button type="button" className="link" onClick={() => setIsNew(!isNew)}>
          {isNew ? "Already have an account? Sign in" : "New here? Create an account"}
        </button>
      </form>
    </main>
  );
}
