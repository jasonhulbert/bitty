import type { User } from "@supabase/supabase-js";
import { useEffect, useState } from "react";
import { SignIn } from "./SignIn.tsx";
import { supabase } from "./supabase.ts";
import { Workspace } from "./Workspace.tsx";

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

  if (user === undefined) return null;
  return user ? <Workspace key={user.id} /> : <SignIn />;
}
