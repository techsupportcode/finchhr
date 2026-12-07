"use client";

import type { Session } from "@supabase/supabase-js";
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { api, CONSOLE_ROLES, type Me } from "@/lib/api";
import { messageFor } from "@/lib/messages";
import { browserId, callAuthFunction, supabase } from "@/lib/supabase";

const SESSION_LIMIT_MS = 8 * 60 * 60 * 1000; // console sessions end after 8 hours
const SIGNED_IN_AT = "finchhr-console-signed-in-at";

type Status = "loading" | "signed_out" | "no_access" | "ready";
type Challenge = { id: string; staffId: string; maskedPhone: string | null; firstName: string | null; devCode?: string };

type Ctx = {
  status: Status;
  me: Me | null;
  challenge: Challenge | null;
  start: (staffId: string) => Promise<string | null>;
  verify: (code: string) => Promise<string | null>;
  reset: () => void;
  signOut: () => Promise<void>;
  can: (...roles: Me["roles"]) => boolean;
};

const AuthCtx = createContext<Ctx | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<Status>("loading");
  const [me, setMe] = useState<Me | null>(null);
  const [challenge, setChallenge] = useState<Challenge | null>(null);

  const load = useCallback(async (session: Session | null) => {
    if (!session) {
      setMe(null);
      setStatus("signed_out");
      return;
    }
    const at = Number(window.localStorage.getItem(SIGNED_IN_AT) ?? 0);
    if (!at || Date.now() - at > SESSION_LIMIT_MS) {
      await supabase.auth.signOut({ scope: "local" });
      setStatus("signed_out");
      return;
    }
    try {
      const profile = await api.me();
      if (!profile || !profile.roles.some((r) => CONSOLE_ROLES.includes(r))) {
        setMe(profile ?? null);
        setStatus("no_access");
        return;
      }
      setMe(profile);
      setStatus("ready");
    } catch {
      setStatus("signed_out");
    }
  }, []);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => load(data.session));
    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === "SIGNED_OUT") {
        setMe(null);
        setStatus("signed_out");
      } else if (event === "SIGNED_IN") {
        load(session);
      }
    });
    // Enforce the 8-hour limit while the tab stays open.
    const timer = window.setInterval(() => {
      const at = Number(window.localStorage.getItem(SIGNED_IN_AT) ?? 0);
      if (at && Date.now() - at > SESSION_LIMIT_MS) supabase.auth.signOut({ scope: "local" });
    }, 60_000);
    return () => {
      sub.subscription.unsubscribe();
      window.clearInterval(timer);
    };
  }, [load]);

  const start = useCallback(async (raw: string) => {
    const staffId = raw.trim().toUpperCase();
    const res = await callAuthFunction<{ ok: boolean; error?: string; challenge_id?: string; masked_phone?: string | null; first_name?: string | null; dev_code?: string }>(
      "auth-start",
      { staff_id: staffId, device_id: browserId() },
    );
    if (!res.ok || !res.challenge_id) return messageFor(res.error);
    setChallenge({ id: res.challenge_id, staffId, maskedPhone: res.masked_phone ?? null, firstName: res.first_name ?? null, devCode: res.dev_code });
    return null;
  }, []);

  const verify = useCallback(
    async (code: string) => {
      if (!challenge) return messageFor("invalid_challenge");
      const res = await callAuthFunction<{ ok: boolean; error?: string; attempts_left?: number; session?: { access_token: string; refresh_token: string } }>(
        "auth-verify",
        { challenge_id: challenge.id, code, device: { id: browserId(), platform: "web" } },
      );
      if (!res.ok || !res.session) {
        if (res.error === "wrong_code" && typeof res.attempts_left === "number") {
          return res.attempts_left > 0 ? `That code isn't right. ${res.attempts_left} ${res.attempts_left === 1 ? "try" : "tries"} left.` : messageFor("too_many_attempts");
        }
        return messageFor(res.error);
      }
      window.localStorage.setItem(SIGNED_IN_AT, String(Date.now()));
      const { error } = await supabase.auth.setSession(res.session);
      if (error) return messageFor("server_error");
      setChallenge(null);
      return null;
    },
    [challenge],
  );

  const signOut = useCallback(async () => {
    window.localStorage.removeItem(SIGNED_IN_AT);
    await supabase.auth.signOut({ scope: "local" });
  }, []);

  const can = useCallback((...roles: Me["roles"]) => !!me?.roles.some((r) => roles.includes(r)), [me]);

  const value = useMemo(
    () => ({ status, me, challenge, start, verify, reset: () => setChallenge(null), signOut, can }),
    [status, me, challenge, start, verify, signOut, can],
  );
  return <AuthCtx.Provider value={value}>{children}</AuthCtx.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthCtx);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}
