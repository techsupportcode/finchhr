import { Feather } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { api, type RpcResult, type Today } from '../lib/api';
import { getDeviceId } from '../lib/device';
import { duration, timeOf } from '../lib/format';
import { getFix, LocationError, locationMessages, type Fix } from '../lib/location';
import { messageFor } from '../lib/messages';
import { invalidateAfterClock } from '../providers/queries';
import { radius, space, useColors } from '../theme/tokens';
import { ReasonSheet } from './ReasonSheet';
import { Button, Card, ErrorNote, Notice, StatusPill, T } from './ui';

type Pending = { kind: 'in' | 'out'; fix: Fix | null; title: string; body: string };

function describe(res: RpcResult): string {
  if (res.error === 'outside_geofence' && res.nearest) {
    return `${messageFor(res.error)} Nearest is ${res.nearest}, about ${res.distance} m away.`;
  }
  if (res.error === 'window_closed' && res.from) {
    return `Clock-in is open from ${res.from} to ${res.until}.`;
  }
  return messageFor(res.error);
}

export function ClockCard({ today }: { today: Today }) {
  const c = useColors();
  const [busy, setBusy] = useState<'in' | 'out' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const [, tick] = useState(0);

  const a = today.attendance;
  const isRemote = today.remote_today;
  const clockedIn = !!a?.check_in_at && !a?.check_out_at;

  // Keep the "time worked" counter moving while clocked in.
  useEffect(() => {
    if (!clockedIn) return;
    const t = setInterval(() => tick((n) => n + 1), 30_000);
    return () => clearInterval(t);
  }, [clockedIn]);

  async function locate(): Promise<Fix | null> {
    try {
      return await getFix();
    } catch (err) {
      if (isRemote) return null; // remote work doesn't need a location
      throw err;
    }
  }

  async function run(kind: 'in' | 'out', reason?: string, fixOverride?: Fix | null) {
    setBusy(kind);
    setError(null);
    setSuccess(null);
    try {
      const fix = fixOverride !== undefined ? fixOverride : await locate();
      const deviceId = await getDeviceId();
      const payload = { lat: fix?.lat ?? null, lng: fix?.lng ?? null, accuracy: fix?.accuracy ?? null, deviceId, mocked: fix?.mocked ?? false };
      const res = kind === 'in' ? await api.clockIn({ ...payload, reason }) : await api.clockOut({ ...payload, earlyReason: reason });

      if (res.ok) {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
        setPending(null);
        if (kind === 'in') {
          setSuccess(
            res.mode === 'remote'
              ? 'Work started. Have a good day.'
              : res.status === 'late'
                ? `Clocked in at ${res.building}. You're late today.`
                : `Clocked in at ${res.building}.`,
          );
        } else {
          setSuccess('Clocked out. See you tomorrow.');
        }
        await invalidateAfterClock();
        return;
      }

      if (res.error === 'reason_required') {
        setPending({
          kind: 'in',
          fix,
          title: `You're at ${res.building}`,
          body: `Your usual building is ${res.usual_building ?? 'somewhere else'}. Tell us why you're here today.`,
        });
        return;
      }
      if (res.error === 'early_reason_required') {
        setPending({ kind: 'out', fix, title: 'Leaving early?', body: `Closing time is ${res.shift_end}. Tell us why you're leaving now.` });
        return;
      }
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => undefined);
      setPending(null);
      setError(describe(res));
    } catch (err) {
      setPending(null);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => undefined);
      setError(err instanceof LocationError ? locationMessages[err.code] : "Couldn't reach FinchHR. Check your connection and try again.");
    } finally {
      setBusy(null);
    }
  }

  let headline: string;
  let sub: string;
  if (today.on_leave) {
    headline = "You're on leave today";
    sub = 'Enjoy your time off.';
  } else if (today.holiday) {
    headline = today.holiday;
    sub = 'Public holiday. No clock-in needed.';
  } else if (!a?.check_in_at) {
    headline = isRemote ? 'Ready to start work?' : 'Not clocked in yet';
    sub = isRemote ? 'Remote day: start work from anywhere.' : `Clock-in is open ${today.window.from} to ${today.window.until}. Shift starts ${today.shift.start}.`;
  } else if (clockedIn) {
    headline = `In since ${timeOf(a.check_in_at)}`;
    sub = `${a.mode === 'remote' ? 'Working remotely' : a.building ?? 'At work'} · ${duration(a.check_in_at)} so far`;
  } else {
    headline = `${timeOf(a!.check_in_at)} – ${timeOf(a!.check_out_at)}`;
    sub = `Done for today · ${duration(a!.check_in_at!, a!.check_out_at)} worked`;
  }

  return (
    <Card style={{ gap: space.lg }}>
      <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: space.md }}>
        <View style={{ width: 44, height: 44, borderRadius: radius.md, backgroundColor: c.primarySoft, alignItems: 'center', justifyContent: 'center' }}>
          <Feather name={clockedIn ? 'clock' : a?.check_out_at ? 'check-circle' : isRemote ? 'home' : 'map-pin'} size={20} color={c.primary} />
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <T v="heading">{headline}</T>
          <T muted v="caption" style={{ fontSize: 13 }}>
            {sub}
          </T>
        </View>
        {a?.status ? <StatusPill status={a.status} /> : null}
      </View>

      {success ? (
        <Notice tone="success" icon="check-circle">
          {success}
        </Notice>
      ) : null}
      {error ? <ErrorNote message={error} /> : null}

      {!today.on_leave && !today.holiday && !a?.check_in_at ? (
        <Button title={isRemote ? 'Start work' : 'Clock in'} icon="log-in" onPress={() => run('in')} loading={busy === 'in'} />
      ) : null}
      {clockedIn ? (
        <Button title={a?.mode === 'remote' ? 'End work' : 'Clock out'} icon="log-out" variant="secondary" onPress={() => run('out')} loading={busy === 'out'} />
      ) : null}

      <ReasonSheet
        visible={!!pending}
        title={pending?.title ?? ''}
        body={pending?.body}
        placeholder={pending?.kind === 'in' ? 'e.g. Meeting with the FCM team' : 'e.g. Hospital appointment'}
        confirmLabel={pending?.kind === 'in' ? 'Clock in' : 'Clock out'}
        onCancel={() => setPending(null)}
        onSubmit={(reason) => (pending ? run(pending.kind, reason, pending.fix) : undefined)}
      />
    </Card>
  );
}
