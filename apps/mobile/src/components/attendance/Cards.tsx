import { Feather, MaterialCommunityIcons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { LinearGradient } from 'expo-linear-gradient';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Animated, Pressable, Text, TextInput, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import { api, type Today } from '../../lib/api';
import { getDeviceId } from '../../lib/device';
import { addDays, lagosToday } from '../../lib/format';
import { getFix } from '../../lib/location';
import { messageFor } from '../../lib/messages';
import { invalidateAfterClock } from '../../providers/queries';
import { dayMonth, hhmmSeconds, lagosSeconds, REMOTE_PURPLE, time24, useLook, weekday, workHours } from './look';
import { useAnimatedValue, useLoop } from './motion';

const TZ = 'Africa/Lagos';

/** "08.42", ticking every second. */
export function LiveTime() {
  const look = useLook();
  const [t, setT] = useState(() => new Date());
  useEffect(() => {
    const i = setInterval(() => setT(new Date()), 1000);
    return () => clearInterval(i);
  }, []);
  const v = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false }).format(t).replace(':', '.');
  return <Text style={{ marginTop: 8, textAlign: 'center', fontSize: 24, fontWeight: '600', letterSpacing: -0.4, color: look.text, fontVariant: ['tabular-nums'] }}>{v}</Text>;
}

/** On time, late or "check in by" banner, as in FinchTrack. */
export function LateBanner({ today }: { today: Today }) {
  const look = useLook();
  const [, tick] = useState(0);
  useEffect(() => {
    const i = setInterval(() => tick((n) => n + 1), 30_000);
    return () => clearInterval(i);
  }, []);
  const a = today.attendance;
  const cutSecs = hhmmSeconds(today.shift.start) + today.shift.grace * 60;
  const cutoff = `${String(Math.floor(cutSecs / 3600) % 24).padStart(2, '0')}:${String(Math.floor((cutSecs % 3600) / 60)).padStart(2, '0')}`;
  const now = lagosSeconds();
  const red = { bg: 'rgba(241,77,92,0.1)', fg: look.danger };
  let tone = { bg: 'rgba(16,185,129,0.1)', fg: '#059669' };
  let text: string;
  if (a?.status === 'absent' && !a.check_in_at) {
    tone = red;
    text = 'Marked absent today';
  } else if (a?.check_in_at) {
    if (a.status === 'late') {
      tone = red;
      text = `You were late today. Checked in at ${time24(a.check_in_at)} (cutoff ${cutoff})`;
    } else text = `On time. Checked in at ${time24(a.check_in_at)}`;
  } else if (now >= hhmmSeconds(today.shift.end)) {
    tone = { bg: look.soft, fg: look.muted };
    text = 'No clock-in recorded today';
  } else if (now > cutSecs) {
    tone = red;
    text = `You're late. Check-in cutoff was ${cutoff}`;
  } else {
    tone = { bg: 'rgba(245,158,11,0.1)', fg: '#D97706' };
    const left = Math.ceil((cutSecs - now) / 60);
    text = `Check in by ${cutoff} to be on time (${Math.floor(left / 60) ? `${Math.floor(left / 60)}h ` : ''}${left % 60}m left)`;
  }
  return (
    <View style={{ borderRadius: 16, paddingHorizontal: 16, paddingVertical: 12, backgroundColor: tone.bg }}>
      <Text style={{ textAlign: 'center', fontSize: 14, fontWeight: '500', color: tone.fg }}>{text}</Text>
    </View>
  );
}

/** Clock In / Clock Out / Work Hours card. */
export function TodaySummary({ today }: { today: Today }) {
  const look = useLook();
  const a = today.attendance;
  const items: [string, string][] = [
    ['Clock In', time24(a?.check_in_at)],
    ['Clock Out', time24(a?.check_out_at)],
    ['Work Hours', workHours(a?.check_in_at, a?.check_out_at)],
  ];
  return (
    <View style={{ flexDirection: 'row', gap: 8, paddingHorizontal: 16, paddingVertical: 16, borderRadius: 18, backgroundColor: look.card, borderWidth: 1, borderColor: look.border }}>
      {items.map(([k, v]) => (
        <View key={k} style={{ flex: 1, minWidth: 0 }}>
          <Text numberOfLines={1} style={{ fontSize: 11, color: look.muted }}>
            {k}
          </Text>
          <Text style={{ marginTop: 6, fontSize: 15, fontWeight: '600', color: look.text, fontVariant: ['tabular-nums'] }}>{v}</Text>
        </View>
      ))}
    </View>
  );
}

export type LogRow = { work_date: string; check_in_at: string | null; check_out_at: string | null; status: string | null; leave?: string | null };
type Range = '5' | 'month' | '30';
const RANGE_LABEL: Record<Range, string> = { '5': 'Last 5 days', month: 'This month', '30': 'Last 30 days' };
const STATUS_TEXT: Record<string, string> = { on_leave: 'On leave', holiday: 'Public holiday', absent: 'Absent' };

/** FinchTrack's Attendance Log table with its range picker. */
export function AttendanceLog({ rows }: { rows: LogRow[] }) {
  const look = useLook();
  const [range, setRange] = useState<Range>('5');
  const [open, setOpen] = useState(false);
  const today = lagosToday();
  const fiveAgo = addDays(today, -4);
  const monthPrefix = today.slice(0, 7);
  const shown = range === '5' ? rows.filter((r) => r.work_date >= fiveAgo) : range === 'month' ? rows.filter((r) => r.work_date.startsWith(monthPrefix)) : rows;
  const cols = [1.25, 1, 1, 1];

  return (
    <View style={{ paddingTop: 16, zIndex: 2 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12, zIndex: 3 }}>
        <Text style={{ fontSize: 19, fontWeight: '600', letterSpacing: -0.3, color: look.text }}>Attendance Log</Text>
        <View>
          <Pressable
            onPress={() => setOpen((o) => !o)}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 6, borderRadius: 999, borderWidth: 1, borderColor: look.border, backgroundColor: look.card, paddingLeft: 16, paddingRight: 12, paddingVertical: 8 }}
          >
            <Text style={{ fontSize: 13, color: look.text }}>{RANGE_LABEL[range]}</Text>
            <Feather name="chevron-down" size={16} color={look.text} />
          </Pressable>
          {open ? (
            <View
              style={{
                position: 'absolute',
                top: 42,
                right: 0,
                width: 160,
                borderRadius: 12,
                borderWidth: 1,
                borderColor: look.border,
                backgroundColor: look.card,
                paddingVertical: 4,
                shadowColor: '#000',
                shadowOpacity: 0.12,
                shadowRadius: 12,
                shadowOffset: { width: 0, height: 6 },
                elevation: 6,
              }}
            >
              {(Object.keys(RANGE_LABEL) as Range[]).map((k) => (
                <Pressable
                  key={k}
                  onPress={() => {
                    setRange(k);
                    setOpen(false);
                  }}
                  style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 14, paddingVertical: 10, backgroundColor: pressed ? look.soft : 'transparent' })}
                >
                  <Text style={{ fontSize: 13, color: look.text }}>{RANGE_LABEL[k]}</Text>
                  {k === range ? <Feather name="check" size={14} color={look.primary} /> : null}
                </Pressable>
              ))}
            </View>
          ) : null}
        </View>
      </View>

      <View style={{ borderRadius: 16, overflow: 'hidden' }}>
        <View style={{ flexDirection: 'row', paddingHorizontal: 16, paddingVertical: 12, backgroundColor: look.logHeader }}>
          {['Date', 'Clock In', 'Clock Out', 'Work Hours'].map((h, i) => (
            <Text key={h} style={{ flex: cols[i], fontSize: 13, color: '#FFFFFF' }}>
              {h}
            </Text>
          ))}
        </View>
        <View style={{ backgroundColor: look.card, paddingHorizontal: 16 }}>
          {shown.length === 0 ? <Text style={{ paddingVertical: 24, textAlign: 'center', fontSize: 14, color: look.muted }}>No records yet</Text> : null}
          {shown.map((r, i) => {
            const label = r.leave ? `${r.leave}` : !r.check_in_at && r.status ? STATUS_TEXT[r.status] : null;
            return (
              <View key={r.work_date} style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 14, borderBottomWidth: i === shown.length - 1 ? 0 : 1, borderBottomColor: look.border }}>
                <Text style={{ flex: cols[0], fontSize: 13.5, color: look.text }}>
                  <Text style={{ color: look.muted }}>{weekday(r.work_date, 'short')}, </Text>
                  <Text style={{ fontWeight: '600' }}>{dayMonth(r.work_date)}</Text>
                </Text>
                {label && r.status !== 'absent' ? (
                  <Text style={{ flex: cols[1] + cols[2] + cols[3], fontSize: 13.5, color: look.muted }}>{label}</Text>
                ) : (
                  <>
                    <Cell flex={cols[1]} value={time24(r.check_in_at)} />
                    <Cell flex={cols[2]} value={time24(r.check_out_at)} />
                    <Cell flex={cols[3]} value={workHours(r.check_in_at, r.check_out_at)} />
                  </>
                )}
              </View>
            );
          })}
        </View>
      </View>
    </View>
  );
}

function Cell({ flex, value }: { flex: number; value: string }) {
  const look = useLook();
  return <Text style={{ flex, fontSize: 13.5, fontWeight: '600', color: look.text, fontVariant: ['tabular-nums'] }}>{value}</Text>;
}

const WEEKEND_LINES = [
  'No clock-in today. Your couch is calling 🛋️📞',
  'Attendance off. Coffee on. ☕✨',
  'The office misses you, but not that much. Enjoy! 🎉',
  'Out of office, into joy. See you Monday! 🌴',
];
const HOLIDAY_LINES = ['Not a working day. Go enjoy yourself! 🥳', 'Today is a rest day. Recharge fully! 🔋', "No clock-in needed today. You're free as a bird 🐦"];

/** Weekend or public holiday: nothing to clock. */
export function WeekendCard({ holiday, firstName }: { holiday: string | null; firstName: string }) {
  const look = useLook();
  const isWeekend = !holiday;
  const pool = isWeekend ? WEEKEND_LINES : HOLIDAY_LINES;
  const line = pool[new Date().getDate() % pool.length];
  const title = isWeekend ? `Happy weekend, ${firstName}!` : `Happy ${holiday}, ${firstName}!`;
  return (
    <View style={{ alignItems: 'center', paddingVertical: 64, paddingHorizontal: 8 }}>
      <Text style={{ fontSize: 48, marginBottom: 12 }}>{isWeekend ? '🌞' : '🎈'}</Text>
      <Text style={{ fontSize: 18, fontWeight: '600', color: look.text, textAlign: 'center' }}>{title}</Text>
      {!isWeekend ? <Text style={{ marginTop: 4, fontSize: 12, fontWeight: '600', letterSpacing: 1, textTransform: 'uppercase', color: look.primary }}>Public holiday</Text> : null}
      <Text style={{ marginTop: 8, fontSize: 14, color: look.muted, textAlign: 'center' }}>{line}</Text>
      <Text style={{ marginTop: 16, fontSize: 11, color: look.muted, textAlign: 'center' }}>No check-in is required today. We&apos;ll see you on the next working day.</Text>
    </View>
  );
}

/** "You're on leave" hero with a live countdown to the day you're back. */
export function OnLeaveCard({ leave, firstName }: { leave: NonNullable<Today['leave']>; firstName: string }) {
  const look = useLook();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const bounce = useLoop(true, 2500, { yoyo: true });
  const start = new Date(`${leave.start_date}T00:00:00+01:00`).getTime();
  const end = new Date(`${addDays(leave.end_date, 1)}T00:00:00+01:00`).getTime();
  const left = Math.max(0, end - now);
  const pct = Math.min(100, Math.max(0, ((now - start) / (end - start)) * 100));
  const d = Math.floor(left / 864e5);
  const h = Math.floor((left % 864e5) / 36e5);
  const m = Math.floor((left % 36e5) / 6e4);
  const s = Math.floor((left % 6e4) / 1e3);
  const C = 2 * Math.PI * 70;
  // First weekday after the leave ends.
  let back = addDays(leave.end_date, 1);
  while ([0, 6].includes(new Date(`${back}T12:00:00Z`).getUTCDay())) back = addDays(back, 1);
  const backLabel = new Date(`${back}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'short', timeZone: 'UTC' });
  const range = `${new Date(`${leave.start_date}T12:00:00Z`).toLocaleDateString('en-GB', { month: 'short', day: 'numeric', timeZone: 'UTC' })} to ${new Date(`${leave.end_date}T12:00:00Z`).toLocaleDateString('en-GB', { month: 'short', day: 'numeric', timeZone: 'UTC' })}`;

  return (
    <View style={{ alignItems: 'center', paddingVertical: 32 }}>
      <View style={{ width: 176, height: 176, alignItems: 'center', justifyContent: 'center' }}>
        <Svg width={176} height={176} viewBox="0 0 160 160" style={{ position: 'absolute', transform: [{ rotate: '-90deg' }] }}>
          <Circle cx={80} cy={80} r={70} fill="none" stroke={look.soft} strokeWidth={10} />
          <Circle cx={80} cy={80} r={70} fill="none" stroke={look.primary} strokeWidth={10} strokeLinecap="round" strokeDasharray={`${C}`} strokeDashoffset={C * (pct / 100)} />
        </Svg>
        <Animated.View style={{ transform: [{ translateY: bounce.interpolate({ inputRange: [0, 1], outputRange: [0, -6] }) }] }}>
          <MaterialCommunityIcons name="palm-tree" size={28} color={look.primary} />
        </Animated.View>
        <Text style={{ fontSize: 36, fontWeight: '700', color: look.text, fontVariant: ['tabular-nums'], marginTop: 2 }}>{d}</Text>
        <Text style={{ fontSize: 12, color: look.muted }}>{d === 1 ? 'day to go' : 'days to go'}</Text>
      </View>
      <Text style={{ marginTop: 20, fontSize: 24, fontWeight: '600', letterSpacing: -0.4, color: look.text, textAlign: 'center' }}>Enjoy your time off, {firstName}</Text>
      <Text style={{ marginTop: 4, fontSize: 14, color: look.muted }}>
        {leave.name} · {range}
      </Text>
      <View style={{ marginTop: 20, flexDirection: 'row', gap: 8, width: 300 }}>
        {(
          [
            [d, 'Days'],
            [h, 'Hrs'],
            [m, 'Min'],
            [s, 'Sec'],
          ] as const
        ).map(([v, l]) => (
          <View key={l} style={{ flex: 1, alignItems: 'center', borderRadius: 12, backgroundColor: look.soft, paddingVertical: 8 }}>
            <Text style={{ fontSize: 18, fontWeight: '600', color: look.text, fontVariant: ['tabular-nums'] }}>{String(v).padStart(2, '0')}</Text>
            <Text style={{ fontSize: 10, letterSpacing: 1, textTransform: 'uppercase', color: look.muted }}>{l}</Text>
          </View>
        ))}
      </View>
      <Text style={{ marginTop: 20, fontSize: 14, color: look.text }}>
        Welcome back on <Text style={{ fontWeight: '600' }}>{backLabel}</Text>
      </Text>
      <Text style={{ marginTop: 4, fontSize: 12, color: look.muted, textAlign: 'center' }}>No need to clock in. Attendance is paused while you&apos;re away.</Text>
    </View>
  );
}

/** Remote day: start and end work from anywhere, with an optional note. */
export function RemotePanel({ today, onClocked }: { today: Today; onClocked?: (kind: 'in' | 'out') => void }) {
  const look = useLook();
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState<'in' | 'out' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const a = today.attendance;

  async function act(kind: 'in' | 'out') {
    setBusy(kind);
    setError(null);
    try {
      const fix = await getFix(8000).catch(() => null);
      const payload = { lat: fix?.lat ?? null, lng: fix?.lng ?? null, accuracy: fix?.accuracy ?? null, deviceId: await getDeviceId(), mocked: fix?.mocked ?? false };
      const res = kind === 'in' ? await api.clockIn({ ...payload, reason: note.trim() || undefined }) : await api.clockOut(payload);
      if (!res.ok) {
        setError(messageFor(res.error));
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => undefined);
        return;
      }
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
      setNote('');
      await invalidateAfterClock();
      onClocked?.(kind);
    } catch {
      setError("Couldn't reach FinchHR. Check your connection and try again.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <View>
      <Text style={{ fontSize: 20, fontWeight: '600', color: look.text, marginTop: 12, marginBottom: 24 }}>Remote attendance</Text>
      {!a?.check_in_at ? (
        <View style={{ gap: 12 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Feather name="home" size={16} color={look.muted} />
            <Text style={{ fontSize: 14, color: look.muted }}>Working remotely today?</Text>
          </View>
          <TextInput
            value={note}
            onChangeText={setNote}
            maxLength={200}
            placeholder="What are you working on today? (optional)"
            placeholderTextColor={look.muted}
            style={{ height: 44, borderRadius: 10, borderWidth: 1, borderColor: look.border, backgroundColor: look.card, paddingHorizontal: 12, fontSize: 14, color: look.text }}
          />
          <Pressable onPress={() => act('in')} disabled={busy !== null} style={({ pressed }) => ({ opacity: pressed ? 0.95 : 1, transform: [{ scale: pressed ? 0.97 : 1 }] })}>
            <LinearGradient
              colors={REMOTE_PURPLE}
              start={{ x: 0, y: 0.5 }}
              end={{ x: 1, y: 0.5 }}
              style={{ height: 56, borderRadius: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, shadowColor: '#7C4DD6', shadowOpacity: 0.3, shadowRadius: 12, shadowOffset: { width: 0, height: 6 } }}
            >
              {busy === 'in' ? <ActivityIndicator color="#FFFFFF" /> : <Feather name="map-pin" size={20} color="#FFFFFF" />}
              <Text style={{ fontSize: 16, fontWeight: '600', color: '#FFFFFF' }}>{busy === 'in' ? 'Checking in…' : 'Check In Remotely'}</Text>
            </LinearGradient>
          </Pressable>
          <Text style={{ fontSize: 11, color: look.muted, textAlign: 'center' }}>Your location will be captured to confirm remote presence.</Text>
        </View>
      ) : !a.check_out_at ? (
        <Pressable
          onPress={() => act('out')}
          disabled={busy !== null}
          style={({ pressed }) => ({ height: 56, borderRadius: 12, borderWidth: 1, borderColor: look.border, backgroundColor: look.card, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, opacity: pressed ? 0.85 : 1 })}
        >
          {busy === 'out' ? <ActivityIndicator color={look.text} /> : <Feather name="log-out" size={20} color={look.text} />}
          <Text style={{ fontSize: 16, fontWeight: '600', color: look.text }}>{busy === 'out' ? 'Checking out…' : 'Check Out'}</Text>
        </Pressable>
      ) : (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: 12, padding: 16, backgroundColor: look.dark ? 'rgba(76,139,245,0.08)' : 'rgba(0,174,238,0.05)', borderWidth: 1, borderColor: look.dark ? 'rgba(76,139,245,0.2)' : 'rgba(0,174,238,0.15)' }}>
          <Feather name="log-out" size={24} color={look.primary} />
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 14, fontWeight: '600', color: look.text }}>Day complete</Text>
            <Text style={{ fontSize: 12, color: look.muted }}>
              {time24(a.check_in_at)} → {time24(a.check_out_at)} · {((new Date(a.check_out_at).getTime() - new Date(a.check_in_at).getTime()) / 36e5).toFixed(1)}h
            </Text>
          </View>
        </View>
      )}
      {error ? <Text style={{ marginTop: 12, fontSize: 14, color: look.danger, textAlign: 'center' }}>{error}</Text> : null}
    </View>
  );
}

/** Full-screen "You're checked in!" moment after a clock-in or clock-out lands. */
export function Celebrate({ kind }: { kind: 'in' | 'out' }) {
  const look = useLook();
  const pop = useAnimatedValue(0);
  useEffect(() => {
    Animated.spring(pop, { toValue: 1, useNativeDriver: true, friction: 6, tension: 120 }).start();
  }, [pop]);
  const tone = kind === 'in' ? look.success : look.primary;
  return (
    <Animated.View
      pointerEvents="none"
      style={{
        position: 'absolute',
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        zIndex: 100,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: look.dark ? 'rgba(11,13,16,0.82)' : 'rgba(255,255,255,0.82)',
        opacity: pop.interpolate({ inputRange: [0, 1], outputRange: [0, 1], extrapolate: 'clamp' }),
      }}
    >
      <Animated.View style={{ alignItems: 'center', gap: 16, transform: [{ scale: pop.interpolate({ inputRange: [0, 1], outputRange: [0.8, 1] }) }] }}>
        <View style={{ width: 144, height: 144, borderRadius: 72, alignItems: 'center', justifyContent: 'center', backgroundColor: `${tone}33` }}>
          <View style={{ width: 128, height: 128, borderRadius: 64, alignItems: 'center', justifyContent: 'center', backgroundColor: `${tone}26` }}>
            <Feather name="check-circle" size={80} color={tone} />
          </View>
        </View>
        <Text style={{ fontSize: 24, fontWeight: '600', letterSpacing: -0.4, color: look.text }}>{kind === 'in' ? "You're checked in!" : "You're checked out"}</Text>
        <Text style={{ fontSize: 14, color: look.muted }}>{kind === 'in' ? 'Have a productive day 🎉' : 'See you next time 👋'}</Text>
      </Animated.View>
    </Animated.View>
  );
}
