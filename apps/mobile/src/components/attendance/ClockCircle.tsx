import { Feather, MaterialCommunityIcons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { LinearGradient } from 'expo-linear-gradient';
import * as Speech from 'expo-speech';
import { useEffect, useState } from 'react';
import { Animated, Easing, Pressable, Text, TextInput, View } from 'react-native';
import Svg, { Circle, Defs, Path, RadialGradient, LinearGradient as SvgLinear, Rect, Stop } from 'react-native-svg';
import { api, type RpcResult, type Today } from '../../lib/api';
import { getDeviceId } from '../../lib/device';
import { getFix, LocationError, locationMessages } from '../../lib/location';
import { messageFor } from '../../lib/messages';
import { invalidateAfterClock } from '../../providers/queries';
import { ReasonSheet } from '../ReasonSheet';
import { CLOCK_GREEN, DONE_GREEN, hhmmSeconds, label12, lagosSeconds, time12, useLook, workHoursLong } from './look';
import { useAnimatedValue, useLoop } from './motion';

const SIZE = 150;
const R = 46;
const C = 2 * Math.PI * R;
const RING_R = 48.5;
const RING_C = 2 * Math.PI * RING_R;
const STEPS = ['loc', 'verify'] as const;
type Step = (typeof STEPS)[number];
const STEP_LABEL: Record<Step, string> = { loc: 'Finding your location...', verify: 'Verifying...' };
const EARLY_REASONS = ['Feeling unwell', 'Medical appointment', 'Family emergency', 'Official assignment', 'Other'];

type Phase = 'idle' | 'processing' | 'success' | 'error';
type State = 'in' | 'early' | 'closed' | 'locked' | 'out' | 'done';
class ClockError extends Error {
  constructor(
    message: string,
    public retry = true,
  ) {
    super(message);
  }
}

const AnimatedCircle = Animated.createAnimatedComponent(Circle);
const AnimatedPath = Animated.createAnimatedComponent(Path);

/** FinchTrack's phone clock-in circle: tap to clock in, locked countdown until closing time, tap to clock out. */
export function ClockCircle({ today, firstName, onClocked }: { today: Today; firstName: string; onClocked?: (kind: 'in' | 'out') => void }) {
  const look = useLook();
  const [now, setNow] = useState(() => Date.now());
  const [phase, setPhase] = useState<Phase>('idle');
  const [current, setCurrent] = useState(0);
  const [msg, setMsg] = useState<string | null>(null);
  const [retry, setRetry] = useState(false);
  const [differentBuilding, setDifferentBuilding] = useState<{ building: string; usual: string | null } | null>(null);
  const [earlyOpen, setEarlyOpen] = useState(false);
  const [earlyPick, setEarlyPick] = useState('');
  const [earlyText, setEarlyText] = useState('');

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  const a = today.attendance;
  const inAt = a?.check_in_at ?? null;
  const outAt = a?.check_out_at ?? null;
  const secs = lagosSeconds(new Date(now));
  const opens = hhmmSeconds(today.window.from);
  const closes = hhmmSeconds(today.window.until);
  const outOpens = hhmmSeconds(today.shift.end);

  const state: State = inAt && outAt ? 'done' : inAt ? (secs >= outOpens ? 'out' : 'locked') : secs < opens ? 'early' : secs > closes ? 'closed' : 'in';
  const tappable = phase === 'idle' && (state === 'in' || state === 'out');
  const doneIdle = phase === 'idle' && state === 'done';
  const breathing = tappable;
  const lockedIdle = phase === 'idle' && state === 'locked';

  // Motion
  const breathe = useLoop(breathing, 3200, { yoyo: true });
  const ring = useLoop(breathing, 2000, { curve: 'out' });
  const glow = useLoop(doneIdle, 4000, { yoyo: true });
  const spin = useLoop(phase === 'processing', 1400, { curve: 'linear' });
  const shake = useAnimatedValue(0);
  const burst = useAnimatedValue(0);
  const draw = useAnimatedValue(phase === 'success' ? 0 : 1);
  const progress = useAnimatedValue(0);

  useEffect(() => {
    if (phase === 'error') {
      shake.setValue(0);
      Animated.timing(shake, { toValue: 1, duration: 450, easing: Easing.inOut(Easing.ease), useNativeDriver: true }).start();
    }
    if (phase === 'success') {
      burst.setValue(0);
      draw.setValue(0);
      Animated.timing(burst, { toValue: 1, duration: 700, easing: Easing.out(Easing.ease), useNativeDriver: true }).start();
      Animated.timing(draw, { toValue: 1, duration: 500, easing: Easing.out(Easing.ease), useNativeDriver: false }).start();
    }
  }, [phase, shake, burst, draw]);

  useEffect(() => {
    const target = phase === 'success' ? 1 : phase === 'processing' ? Math.max(current / STEPS.length, 0.08) : 0;
    Animated.timing(progress, { toValue: target, duration: 500, useNativeDriver: false }).start();
  }, [phase, current, progress]);

  async function run(early?: string, reason?: string) {
    if (!early && !tappable) return;
    if (early && !(phase === 'idle' && state === 'locked')) return;
    const kind: 'in' | 'out' = early ? 'out' : state === 'in' ? 'in' : 'out';
    setCurrent(0);
    setMsg(null);
    setRetry(false);
    setPhase('processing');
    try {
      let fix;
      try {
        fix = await getFix();
      } catch (err) {
        throw new ClockError(err instanceof LocationError ? locationMessages[err.code] : locationMessages.timeout);
      }
      setCurrent(1);
      const deviceId = await getDeviceId();
      const payload = { lat: fix.lat, lng: fix.lng, accuracy: fix.accuracy, deviceId, mocked: fix.mocked };
      let res: RpcResult;
      try {
        res = kind === 'in' ? await api.clockIn({ ...payload, reason }) : await api.clockOut({ ...payload, earlyReason: early });
      } catch {
        throw new ClockError("Couldn't reach FinchHR. Check your connection and try again.");
      }
      if (!res.ok) {
        if (res.error === 'reason_required') {
          setDifferentBuilding({ building: String(res.building ?? 'this building'), usual: (res.usual_building as string | null) ?? null });
          setPhase('idle');
          setCurrent(0);
          return;
        }
        if (res.error === 'early_reason_required') {
          setPhase('idle');
          setEarlyOpen(true);
          return;
        }
        throw explain(res, kind, today);
      }
      setCurrent(2);
      setMsg(`${kind === 'in' ? 'Clocked in' : 'Clocked out'} at ${time12(new Date().toISOString())}`);
      setPhase('success');
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
      // Spoken greeting after the tick animation, like FinchTrack.
      setTimeout(() => Speech.speak(`${kind === 'in' ? 'Welcome' : 'Goodbye'}${firstName ? `, ${firstName}` : ''}`, { language: 'en-GB', rate: 0.95 }), 700);
      setTimeout(() => {
        setPhase('idle');
        setMsg(null);
        invalidateAfterClock();
        onClocked?.(kind);
      }, 2200);
    } catch (err) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => undefined);
      setMsg(err instanceof ClockError ? err.message : 'Something went wrong. Try again.');
      setRetry(err instanceof ClockError ? err.retry : true);
      setPhase('error');
    }
  }

  const untilOut = Math.max(0, outOpens - secs);
  const cdMain = `${Math.floor(untilOut / 3600)}h ${String(Math.floor((untilOut % 3600) / 60)).padStart(2, '0')}m`;
  const cdSecs = `${String(untilOut % 60).padStart(2, '0')}s`;
  const inSecs = inAt ? lagosSeconds(new Date(inAt)) : 0;
  const shiftProgress = state === 'locked' && outOpens > inSecs ? Math.min(1, Math.max(0, (secs - inSecs) / (outOpens - inSecs))) : 0;

  const label =
    phase === 'processing'
      ? STEP_LABEL[STEPS[Math.min(current, STEPS.length - 1)]]
      : phase === 'success'
        ? (msg ?? 'Done')
        : phase === 'error'
          ? "Couldn't complete"
          : { in: 'Clock In', out: 'Clock Out', locked: 'Locked', done: 'Day complete', early: `Opens at ${label12(today.window.from)}`, closed: 'Window closed' }[state];

  const showCheck = phase === 'success' || doneIdle;
  const fg = lockedIdle ? look.text : '#FFFFFF';
  const flat = phase === 'error' ? look.danger : state === 'locked' ? look.soft : state === 'early' || state === 'closed' ? look.muted : null;
  const icon =
    phase === 'error' ? <Feather name="x" size={36} color={fg} /> : state === 'early' ? <Feather name="clock" size={34} color={fg} /> : state === 'closed' ? <Feather name="slash" size={34} color={fg} /> : <MaterialCommunityIcons name="fingerprint" size={40} color={fg} />;

  const earlyReason = earlyPick === 'Other' ? earlyText.trim() : earlyPick;
  const shakeX = shake.interpolate({ inputRange: [0, 0.2, 0.4, 0.6, 0.8, 1], outputRange: [0, -10, 10, -10, 10, 0] });

  return (
    <View style={{ alignItems: 'center' }}>
      <ReasonSheet
        visible={!!differentBuilding}
        title="Clocking in at a different building"
        body={`You are at ${differentBuilding?.building ?? ''}, not your usual building${differentBuilding?.usual ? ` (${differentBuilding.usual})` : ''}. Why are you clocking in here? (required)`}
        placeholder="Enter the reason for working at this building"
        confirmLabel="Confirm clock-in"
        onCancel={() => setDifferentBuilding(null)}
        onSubmit={(reason) => {
          setDifferentBuilding(null);
          run(undefined, reason.trim());
        }}
      />

      <View style={{ width: SIZE + 40, height: SIZE + 40, alignItems: 'center', justifyContent: 'center' }}>
        {doneIdle ? (
          <>
            <Animated.View
              pointerEvents="none"
              style={{ position: 'absolute', width: SIZE, height: SIZE, borderRadius: SIZE, backgroundColor: look.success, opacity: glow.interpolate({ inputRange: [0, 1], outputRange: [0.12, 0.26] }), transform: [{ scale: 1.18 }] }}
            />
            <View pointerEvents="none" style={{ position: 'absolute', width: SIZE + 16, height: SIZE + 16, borderRadius: SIZE, borderWidth: 1, borderColor: 'rgba(47,215,135,0.2)' }} />
            <View pointerEvents="none" style={{ position: 'absolute', width: SIZE + 32, height: SIZE + 32, borderRadius: SIZE, borderWidth: 1, borderColor: 'rgba(47,215,135,0.1)' }} />
          </>
        ) : null}

        {state === 'in' || state === 'out' ? (
          <View
            pointerEvents="none"
            style={{ position: 'absolute', width: SIZE + 20, height: SIZE + 20, borderRadius: SIZE, backgroundColor: 'rgba(79,160,122,0.18)', shadowColor: '#4FA07A', shadowOpacity: 0.55, shadowRadius: 22, shadowOffset: { width: 0, height: 0 } }}
          />
        ) : null}

        {breathing ? (
          <Animated.View
            pointerEvents="none"
            style={{
              position: 'absolute',
              width: SIZE,
              height: SIZE,
              borderRadius: SIZE,
              borderWidth: 2,
              borderColor: CLOCK_GREEN[0],
              opacity: ring.interpolate({ inputRange: [0, 1], outputRange: [0.55, 0] }),
              transform: [{ scale: ring.interpolate({ inputRange: [0, 1], outputRange: [1, 1.35] }) }],
            }}
          />
        ) : null}

        {lockedIdle ? (
          <Svg width={SIZE + 16} height={SIZE + 16} viewBox="0 0 100 100" style={{ position: 'absolute', transform: [{ rotate: '-90deg' }] }}>
            <Circle cx={50} cy={50} r={RING_R} fill="none" stroke={look.border} strokeWidth={1.2} />
            <Circle cx={50} cy={50} r={RING_R} fill="none" stroke={look.warning} strokeWidth={1.6} strokeLinecap="round" strokeDasharray={`${RING_C}`} strokeDashoffset={RING_C * (1 - shiftProgress)} />
          </Svg>
        ) : null}

        <Animated.View style={{ transform: [{ translateX: shakeX }, { scale: breathe.interpolate({ inputRange: [0, 1], outputRange: [1, 1.025] }) }] }}>
          <Pressable onPress={() => run()} disabled={!tappable} accessibilityRole="button" accessibilityLabel={label}>
            {({ pressed }) => (
              <View
                style={{
                  width: SIZE,
                  height: SIZE,
                  borderRadius: SIZE,
                  overflow: 'hidden',
                  alignItems: 'center',
                  justifyContent: 'center',
                  opacity: state === 'early' || state === 'closed' ? 0.6 : 1,
                  transform: [{ scale: pressed ? 0.94 : 1 }],
                  backgroundColor: flat ?? CLOCK_GREEN[1],
                }}
              >
                {flat ? null : showCheck ? (
                  <Svg style={{ position: 'absolute', top: 0, left: 0 }} width={SIZE} height={SIZE}>
                    <Defs>
                      <SvgLinear id="done" x1="0.33" y1="0.03" x2="0.67" y2="0.97">
                        <Stop offset="0" stopColor={DONE_GREEN[0]} />
                        <Stop offset="1" stopColor={DONE_GREEN[1]} />
                      </SvgLinear>
                      <RadialGradient id="shine" cx="0.22" cy="0.14" r="0.64">
                        <Stop offset="0" stopColor="#FFFFFF" stopOpacity={0.35} />
                        <Stop offset="1" stopColor="#FFFFFF" stopOpacity={0} />
                      </RadialGradient>
                    </Defs>
                    <Rect width={SIZE} height={SIZE} fill="url(#done)" />
                    <Rect width={SIZE} height={SIZE} fill="url(#shine)" />
                  </Svg>
                ) : (
                  <LinearGradient colors={CLOCK_GREEN} start={{ x: 0.33, y: 0.03 }} end={{ x: 0.67, y: 0.97 }} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} />
                )}
                {doneIdle ? (
                  <>
                    <View pointerEvents="none" style={{ position: 'absolute', top: -SIZE / 2, left: -SIZE / 2, width: SIZE, height: SIZE, backgroundColor: 'rgba(255,255,255,0.1)', transform: [{ rotate: '45deg' }] }} />
                    <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, borderRadius: SIZE, borderWidth: 3, borderColor: 'rgba(255,255,255,0.25)' }} />
                  </>
                ) : null}

                {phase === 'processing' ? (
                  <>
                    <Svg width={SIZE} height={SIZE} viewBox="0 0 100 100" style={{ position: 'absolute', transform: [{ rotate: '-90deg' }] }}>
                      <Circle cx={50} cy={50} r={R} fill="none" stroke={fg} strokeOpacity={0.2} strokeWidth={3} />
                      <AnimatedCircle
                        cx={50}
                        cy={50}
                        r={R}
                        fill="none"
                        stroke={fg}
                        strokeWidth={3}
                        strokeLinecap="round"
                        strokeDasharray={`${C}`}
                        strokeDashoffset={progress.interpolate({ inputRange: [0, 1], outputRange: [C, 0] })}
                      />
                    </Svg>
                    <Animated.View style={{ position: 'absolute', width: SIZE - 16, height: SIZE - 16, transform: [{ rotate: spin.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] }) }] }}>
                      <Svg width={SIZE - 16} height={SIZE - 16} viewBox="0 0 100 100">
                        <Circle cx={50} cy={50} r={48} fill="none" stroke={fg} strokeWidth={2} strokeDasharray="40 262" strokeLinecap="round" />
                      </Svg>
                    </Animated.View>
                  </>
                ) : null}

                <View style={{ alignItems: 'center', gap: 4, paddingHorizontal: 8 }}>
                  {showCheck ? (
                    <Svg width={doneIdle ? 56 : 80} height={doneIdle ? 56 : 80} viewBox="0 0 24 24">
                      <AnimatedPath
                        d="M5 12.5l4.5 4.5L19 7.5"
                        fill="none"
                        stroke="#FFFFFF"
                        strokeWidth={2.5}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeDasharray="60"
                        strokeDashoffset={phase === 'success' ? draw.interpolate({ inputRange: [0, 1], outputRange: [60, 0] }) : 0}
                      />
                    </Svg>
                  ) : lockedIdle ? (
                    <View style={{ alignItems: 'center' }}>
                      <Text style={{ fontSize: 9, letterSpacing: 1.1, color: look.muted, textTransform: 'uppercase' }}>Clock-out in</Text>
                      <Text style={{ marginTop: 4, fontSize: 24, fontWeight: '700', color: look.text, fontVariant: ['tabular-nums'], letterSpacing: -0.5 }}>{cdMain}</Text>
                      <Text style={{ marginTop: 4, fontSize: 12, color: look.muted, fontVariant: ['tabular-nums'] }}>{cdSecs}</Text>
                    </View>
                  ) : (
                    icon
                  )}
                  {!lockedIdle ? (
                    <Text
                      style={
                        doneIdle
                          ? { fontSize: 11, fontWeight: '700', letterSpacing: 1.6, textTransform: 'uppercase', color: fg, opacity: 0.9 }
                          : { fontSize: 14, fontWeight: '500', color: fg, textAlign: 'center' }
                      }
                    >
                      {label}
                    </Text>
                  ) : null}
                  {phase === 'processing' ? (
                    <View style={{ flexDirection: 'row', gap: 6 }}>
                      {STEPS.map((s, i) => (
                        <View key={s} style={{ width: 16, height: 16, borderRadius: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: i < current ? '#FFFFFF' : 'rgba(255,255,255,0.3)' }}>
                          {i < current ? <Feather name="check" size={11} color="#121212" /> : null}
                        </View>
                      ))}
                    </View>
                  ) : null}
                </View>
              </View>
            )}
          </Pressable>
        </Animated.View>

        {phase === 'success'
          ? Array.from({ length: 12 }).map((_, k) => {
              const angle = (k / 12) * Math.PI * 2;
              return (
                <Animated.View
                  key={k}
                  pointerEvents="none"
                  style={{
                    position: 'absolute',
                    width: 8,
                    height: 8,
                    borderRadius: 4,
                    backgroundColor: look.success,
                    opacity: burst.interpolate({ inputRange: [0, 1], outputRange: [1, 0] }),
                    transform: [
                      { translateX: burst.interpolate({ inputRange: [0, 1], outputRange: [0, Math.cos(angle) * 150] }) },
                      { translateY: burst.interpolate({ inputRange: [0, 1], outputRange: [0, Math.sin(angle) * 150] }) },
                      { scale: burst.interpolate({ inputRange: [0, 1], outputRange: [1, 0.3] }) },
                    ],
                  }}
                />
              );
            })
          : null}
      </View>

      <View style={{ marginTop: 8, minHeight: 40, maxWidth: 320, alignItems: 'center', gap: 8 }}>
        {phase === 'error' ? (
          <>
            <Text style={{ color: look.danger, fontSize: 14, textAlign: 'center' }}>{msg}</Text>
            {retry ? <SmallButton label="Try again" onPress={() => { setPhase('idle'); setMsg(null); }} outline /> : null}
          </>
        ) : phase === 'processing' ? (
          <Text style={{ color: look.muted, fontSize: 12 }}>Keep this screen open…</Text>
        ) : phase === 'success' ? null : state === 'locked' ? (
          <>
            <Text style={{ color: look.muted, fontSize: 14, textAlign: 'center' }}>
              {inAt ? (
                <>
                  In at <Text style={{ color: look.text, fontWeight: '600' }}>{time12(inAt)}</Text> ·{' '}
                </>
              ) : null}
              Opens {label12(today.shift.end)}
            </Text>
            {!earlyOpen ? (
              <SmallButton label="Need to leave early?" onPress={() => setEarlyOpen(true)} ghost />
            ) : (
              <View style={{ alignSelf: 'stretch', borderRadius: 12, borderWidth: 1, borderColor: look.border, backgroundColor: look.card, padding: 12, gap: 8, width: 300 }}>
                <Text style={{ fontSize: 12, fontWeight: '600', color: look.text }}>Why are you leaving early?</Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                  {EARLY_REASONS.map((r) => {
                    const on = earlyPick === r;
                    return (
                      <Pressable
                        key={r}
                        onPress={() => setEarlyPick(r)}
                        style={{ borderRadius: 999, borderWidth: 1, borderColor: on ? look.primary : look.border, backgroundColor: on ? look.primary : look.page, paddingHorizontal: 10, paddingVertical: 4 }}
                      >
                        <Text style={{ fontSize: 11, color: on ? look.onPrimary : look.text }}>{r}</Text>
                      </Pressable>
                    );
                  })}
                </View>
                {earlyPick === 'Other' ? (
                  <TextInput
                    value={earlyText}
                    onChangeText={setEarlyText}
                    maxLength={300}
                    multiline
                    placeholder="Type your reason"
                    placeholderTextColor={look.muted}
                    style={{ minHeight: 48, borderRadius: 8, borderWidth: 1, borderColor: look.border, backgroundColor: look.page, paddingHorizontal: 8, paddingVertical: 6, fontSize: 12, color: look.text }}
                  />
                ) : null}
                <Text style={{ fontSize: 10, color: look.muted }}>People & Culture will see your reason.</Text>
                <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 8 }}>
                  <SmallButton
                    label="Cancel"
                    ghost
                    onPress={() => {
                      setEarlyOpen(false);
                      setEarlyPick('');
                      setEarlyText('');
                    }}
                  />
                  <SmallButton
                    label="Clock out now"
                    disabled={earlyReason.length < 3}
                    onPress={() => {
                      const r = earlyReason;
                      setEarlyOpen(false);
                      setEarlyPick('');
                      setEarlyText('');
                      run(r);
                    }}
                  />
                </View>
              </View>
            )}
          </>
        ) : state === 'closed' ? (
          <Text style={{ color: look.muted, fontSize: 14, textAlign: 'center' }}>Clock-in window closed. Contact your admin.</Text>
        ) : state === 'early' ? (
          <Text style={{ color: look.muted, fontSize: 14, textAlign: 'center' }}>Clock-in opens at {label12(today.window.from)}.</Text>
        ) : state === 'done' && inAt && outAt ? (
          <>
            <Text style={{ color: look.muted, fontSize: 14 }}>
              In {time12(inAt)} · Out {time12(outAt)}
            </Text>
            <Text style={{ color: look.text, fontSize: 14, fontWeight: '600' }}>Hours worked: {workHoursLong(inAt, outAt)}</Text>
          </>
        ) : (
          <Text style={{ color: look.muted, fontSize: 14, textAlign: 'center' }}>
            {state === 'in' ? `Window closes at ${label12(today.window.until)}` : `Checking out at ${a?.building ?? today.building ?? 'your building'}`}
          </Text>
        )}
      </View>
    </View>
  );
}

function explain(res: RpcResult, kind: 'in' | 'out', today: Today): ClockError {
  switch (res.error) {
    case 'outside_geofence':
      return new ClockError(`${messageFor(res.error)}${res.nearest ? ` Nearest: ${res.nearest} (${res.distance} m away).` : ''}`);
    case 'window_closed':
      return new ClockError(kind === 'in' ? `The window is closed. Check-in runs ${label12(today.window.from)} to ${label12(today.window.until)}.` : messageFor(res.error), false);
    case 'device_not_registered':
      return new ClockError('Another phone is registered to your account. Ask an admin to reset it.', false);
    case 'reason_too_long':
      return new ClockError('Keep your reason within 300 characters.');
    case 'already_in':
    case 'already_out':
    case 'holiday':
    case 'on_leave':
      invalidateAfterClock();
      return new ClockError(messageFor(res.error), false);
    default:
      return new ClockError(messageFor(res.error, 'Could not complete that. Please try again.'));
  }
}

function SmallButton({ label, onPress, ghost, outline, disabled }: { label: string; onPress: () => void; ghost?: boolean; outline?: boolean; disabled?: boolean }) {
  const look = useLook();
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => ({
        height: 30,
        paddingHorizontal: 12,
        borderRadius: 8,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: ghost || outline ? 'transparent' : look.primary,
        borderWidth: outline ? 1 : 0,
        borderColor: look.border,
        opacity: disabled ? 0.5 : pressed ? 0.8 : 1,
      })}
    >
      <Text style={{ fontSize: 12, fontWeight: '500', color: ghost ? look.muted : outline ? look.text : look.onPrimary }}>{label}</Text>
    </Pressable>
  );
}
