import { wireProfileChanged } from "@/lib/profileChanged";
import { forgetPages } from "@/lib/pageMemory";
import { setActivityViewer } from "@/lib/memberActivityStore";
import { createContext, useContext, useEffect, useState, ReactNode } from "react";
import { supabase } from "@/integrations/supabase/client";
import { TUTORIAL_DEMO_USER, useTutorialMode } from "@/lib/tutorialMode";
import type { Session, User } from "@supabase/supabase-js";
import { forgetSharedReads } from "@/lib/sharedRead";
import { readOwnProfile } from "@/lib/ownProfile";

type Profile = { id: string; username: string; is_seller: boolean; avatar_url: string | null; interests?: string[]; onboarding_reasons?: string[]; collector_goals?: string[]; onboarding_completed?: boolean; created_at?: string; current_streak?: number; longest_streak?: number; last_login_date?: string | null };

type Ctx = {
  user: User | null;
  session: Session | null;
  profile: Profile | null;
  loading: boolean;
  signOut: () => Promise<void>;
};

const AuthContext = createContext<Ctx>({} as Ctx);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    // Sign-in events repeat (start-up, tab focus, token refresh). The same member keeps the same
    // objects, so pages do not reload their data each time, and the profile is read once per member.
    let loadedFor: string | null = null;
    const apply = (s: Session | null) => {
      setSession((prev) => (prev?.access_token === s?.access_token ? prev : s));
      setUser((prev) => (prev && s?.user && prev.id === s.user.id && prev.updated_at === s.user.updated_at && prev.email === s.user.email ? prev : s?.user ?? null));
    };
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => {
      apply(s);
      const id = s?.user?.id ?? null;
      if (id === loadedFor) return;
      loadedFor = id; forgetSharedReads();
      if (id) {
        setTimeout(() => {
          // Bump daily login streak (no-op if already today); the profile does not wait for it.
          void Promise.resolve((supabase.rpc as any)("bump_login_streak")).then(() => {}, () => {});
          void readOwnProfile(id).then(({ data }) => { if (loadedFor === id) setProfile(data as Profile | null); });
        }, 0);
      } else {
        setProfile(null);
      }
    });
    supabase.auth.getSession().then(({ data }) => {
      apply(data.session);
      setLoading(false);
    });
    // A saved profile picture or name refreshes the copy every page reads.
    const reload = async () => {
      const { data: current } = await supabase.auth.getSession();
      const id = current.session?.user.id; if (!id) return;
      const { data } = await readOwnProfile(id, true);
      if (data) setProfile(data as Profile);
    };
    // The same signal reaches this tab, the member's other tabs and (through ProfileChangeSync) their other devices.
    const unwire = wireProfileChanged(() => { void reload(); });
    return () => { sub.subscription.unsubscribe(); unwire(); };
  }, []);

  useEffect(() => { setActivityViewer(user?.id ?? null); }, [user?.id]);
  const tutorial = useTutorialMode();
  const effectiveUser = (tutorial && !user) ? ({ id: TUTORIAL_DEMO_USER.id, email: TUTORIAL_DEMO_USER.email } as unknown as User) : user;
  const effectiveProfile = (tutorial && !profile) ? (TUTORIAL_DEMO_USER as unknown as Profile) : profile;

  return (
    <AuthContext.Provider value={{ user: effectiveUser, session, profile: effectiveProfile, loading, signOut: async () => {
      // This device only: other phones and computers stay signed in. The activity record is told first, so the
      // member goes offline at once unless another device is still active.
      try { await (supabase.rpc as any)("activity_sign_out"); } catch { /* not applied yet, or offline: sign out anyway */ }
      await supabase.auth.signOut({ scope: "local" });
      forgetPages();
    } }}>
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => useContext(AuthContext);
