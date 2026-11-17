import type { User } from "@supabase/supabase-js";
import { lazy, useEffect, useState } from "react";
import { SignIn } from "./SignIn.tsx";
import { supabase } from "./supabase.ts";
import { Workspace } from "./Workspace.tsx";

// Look prototypes, at /#lab while developing. Loaded on demand so it adds nothing to the app.
const Lab = lazy(() => import("./lab/Lab.tsx").then((module) => ({ default: module.Lab })));
const showLab = import.meta.env.DEV && window.location.hash === "#lab";

export function App() {
  // undefined while we check for a saved sign-in, null when signed out.
  const [user, setUser] = useState<User | null | undefined>(undefined);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setUser(data.session?.user ?? null));
    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      setUser(session?.user ?? null);
    });
    return () => data.subscription.unsubscribe();
  }, []);

  if (showLab) return <Lab />;
  if (user === undefined) return null;
  return user ? <Workspace key={user.id} /> : <SignIn />;
}
