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
        <Character form={BITTY.form} hue={BITTY.hue} size={132} />
        <h1>Bitty</h1>
        <p className="sign-in-note">
          {isNew ? "Create an account to get started." : "Sign in to pick up where you left off."}
        </p>
        <label className="field">
          <span className="field-label">Email</span>
          <input
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </label>
        <label className="field">
          <span className="field-label">Password</span>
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
        <button type="submit" className="button" disabled={busy}>
          {isNew ? "Create account" : "Sign in"}
        </button>
        <button type="button" className="ghost-button" onClick={() => setIsNew(!isNew)}>
          {isNew ? "Already have an account? Sign in" : "New here? Create an account"}
        </button>
      </form>
    </main>
  );
}
