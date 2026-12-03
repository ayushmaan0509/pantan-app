import type { Session } from '@supabase/supabase-js';
import { createContext, type ReactNode, useContext, useEffect, useState } from 'react';

import { supabase } from '@/lib/supabase';

type Auth = {
  /** Undefined while the stored session is being read. */
  session: Session | null | undefined;
  email: string;
  signIn: (email: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
};

const Ctx = createContext<Auth | null>(null);

/** Admins carry `app_metadata.role = 'admin'` (ADR-0009 §11, ADR-0011 §2). */
export const isAdmin = (s: Session | null | undefined) => s?.user.app_metadata?.role === 'admin';

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null | undefined>(undefined);

  useEffect(() => {
    void supabase.auth.getSession().then(({ data }) => {
      // A non-admin session (e.g. an app user's) is never kept here.
      if (data.session && !isAdmin(data.session)) void supabase.auth.signOut();
      setSession(isAdmin(data.session) ? data.session : null);
    });
    const { data } = supabase.auth.onAuthStateChange((_event, s) => setSession(isAdmin(s) ? s : null));
    return () => data.subscription.unsubscribe();
  }, []);

  const signIn = async (email: string, password: string) => {
    const { data, error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    if (error) throw new Error(error.message === 'Invalid login credentials' ? 'Wrong email or password.' : error.message);
    if (!isAdmin(data.session)) {
      await supabase.auth.signOut();
      throw new Error("This account isn't an admin.");
    }
  };

  const signOut = async () => {
    await supabase.auth.signOut();
  };

  return (
    <Ctx.Provider value={{ session, email: session?.user.email ?? '', signIn, signOut }}>{children}</Ctx.Provider>
  );
}

export function useAuth(): Auth {
  const v = useContext(Ctx);
  if (!v) throw new Error('useAuth outside AuthProvider');
  return v;
}
