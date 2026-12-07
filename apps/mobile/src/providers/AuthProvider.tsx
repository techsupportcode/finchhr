import type { Session } from '@supabase/supabase-js';
import * as LocalAuthentication from 'expo-local-authentication';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';
import { api } from '../lib/api';
import { getDeviceId, getDeviceInfo } from '../lib/device';
import { messageFor } from '../lib/messages';
import { registerForPush } from '../lib/push';
import { callAuthFunction, supabase } from '../lib/supabase';

type Status = 'loading' | 'signed_out' | 'locked' | 'ready';

type Challenge = {
  challengeId: string;
  staffId: string;
  maskedPhone: string | null;
  firstName: string | null;
  channel: string;
  devCode?: string;
};

type StartResponse = {
  ok: boolean;
  error?: string;
  challenge_id?: string;
  channel?: string;
  masked_phone?: string | null;
  first_name?: string | null;
  dev_code?: string;
};

type VerifyResponse = {
  ok: boolean;
  error?: string;
  attempts_left?: number;
  session?: { access_token: string; refresh_token: string };
};

type AuthContext = {
  status: Status;
  session: Session | null;
  challenge: Challenge | null;
  lockReason: string | null;
  startSignIn: (staffId: string) => Promise<string | null>;
  verifyCode: (code: string) => Promise<string | null>;
  resendCode: () => Promise<string | null>;
  unlock: () => Promise<void>;
  signOut: () => Promise<void>;
};

const Ctx = createContext<AuthContext | null>(null);

const LOCK_AFTER_MS = 2 * 60 * 1000;

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<Status>('loading');
  const [session, setSession] = useState<Session | null>(null);
  const [challenge, setChallenge] = useState<Challenge | null>(null);
  const [lockReason, setLockReason] = useState<string | null>(null);
  const backgroundedAt = useRef<number | null>(null);

  // Restore the stored session; a restored session always starts locked.
  useEffect(() => {
    let mounted = true;
    supabase.auth.getSession().then(({ data }) => {
      if (!mounted) return;
      setSession(data.session);
      setStatus(data.session ? 'locked' : 'signed_out');
    });
    const { data: sub } = supabase.auth.onAuthStateChange((event, next) => {
      setSession(next);
      if (event === 'SIGNED_OUT' || !next) setStatus('signed_out');
    });
    return () => {
      mounted = false;
      sub.subscription.unsubscribe();
    };
  }, []);

  // Lock again after two minutes in the background.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'background') backgroundedAt.current = Date.now();
      if (state === 'active' && backgroundedAt.current) {
        const away = Date.now() - backgroundedAt.current;
        backgroundedAt.current = null;
        setStatus((s) => (s === 'ready' && away > LOCK_AFTER_MS ? 'locked' : s));
      }
    });
    return () => sub.remove();
  }, []);

  // Tell the server this phone's push token and app version (best effort).
  useEffect(() => {
    if (status !== 'ready') return;
    (async () => {
      const d = await getDeviceInfo();
      const token = await registerForPush().catch(() => null);
      await api.registerDevice(d.id, token, d.app_version, d.os_version);
    })().catch(() => undefined);
  }, [status]);

  const startSignIn = useCallback(async (rawStaffId: string) => {
    const staffId = rawStaffId.trim().toUpperCase();
    const res = await callAuthFunction<StartResponse>('auth-start', { staff_id: staffId, device_id: await getDeviceId() });
    if (!res.ok || !res.challenge_id) return messageFor(res.error);
    setChallenge({
      challengeId: res.challenge_id,
      staffId,
      maskedPhone: res.masked_phone ?? null,
      firstName: res.first_name ?? null,
      channel: res.channel ?? 'sms',
      devCode: res.dev_code,
    });
    return null;
  }, []);

  const resendCode = useCallback(async () => {
    if (!challenge) return messageFor('invalid_challenge');
    return startSignIn(challenge.staffId);
  }, [challenge, startSignIn]);

  const verifyCode = useCallback(
    async (code: string) => {
      if (!challenge) return messageFor('invalid_challenge');
      const res = await callAuthFunction<VerifyResponse>('auth-verify', {
        challenge_id: challenge.challengeId,
        code,
        device: await getDeviceInfo(),
      });
      if (!res.ok || !res.session) {
        if (res.error === 'wrong_code' && typeof res.attempts_left === 'number') {
          return res.attempts_left > 0
            ? `${messageFor('wrong_code')} ${res.attempts_left} ${res.attempts_left === 1 ? 'try' : 'tries'} left.`
            : messageFor('too_many_attempts');
        }
        return messageFor(res.error);
      }
      const { error } = await supabase.auth.setSession(res.session);
      if (error) return messageFor('server_error');
      setChallenge(null);
      setStatus('ready');
      return null;
    },
    [challenge],
  );

  const unlock = useCallback(async () => {
    setLockReason(null);
    const level = await LocalAuthentication.getEnrolledLevelAsync();
    if (level === LocalAuthentication.SecurityLevel.NONE) {
      setLockReason('Set a screen lock (passcode, fingerprint or Face ID) on this phone to use FinchHR.');
      return;
    }
    const result = await LocalAuthentication.authenticateAsync({
      promptMessage: 'Unlock FinchHR',
      cancelLabel: 'Cancel',
      disableDeviceFallback: false,
    });
    if (result.success) setStatus('ready');
    else if (result.error !== 'user_cancel' && result.error !== 'system_cancel' && result.error !== 'app_cancel') {
      setLockReason("Couldn't confirm it's you. Try again.");
    }
  }, []);

  const signOut = useCallback(async () => {
    await supabase.auth.signOut({ scope: 'local' });
    setChallenge(null);
    setStatus('signed_out');
  }, []);

  const value = useMemo(
    () => ({ status, session, challenge, lockReason, startSignIn, verifyCode, resendCode, unlock, signOut }),
    [status, session, challenge, lockReason, startSignIn, verifyCode, resendCode, unlock, signOut],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
