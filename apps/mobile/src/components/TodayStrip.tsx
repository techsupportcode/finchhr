import { Feather } from '@expo/vector-icons';
import { router } from 'expo-router';
import { View } from 'react-native';
import type { Today } from '../lib/api';
import { duration, timeOf } from '../lib/format';
import { radius, space, useColors } from '../theme/tokens';
import { Card, StatusPill, T } from './ui';

/** Today's attendance at a glance on Home. Clocking in happens on the Attendance tab. */
export function TodayStrip({ today }: { today: Today }) {
  const c = useColors();
  const a = today.attendance;
  const clockedIn = !!a?.check_in_at && !a?.check_out_at;

  let headline: string;
  let sub: string;
  let icon: 'map-pin' | 'clock' | 'check-circle' | 'home' | 'sun' = 'map-pin';
  if (today.on_leave) {
    headline = "You're on leave today";
    sub = 'Enjoy your time off.';
    icon = 'sun';
  } else if (today.holiday || !today.working_day) {
    headline = today.holiday ?? 'Not a working day';
    sub = 'No clock-in needed today.';
    icon = 'sun';
  } else if (!a?.check_in_at) {
    headline = today.remote_today ? 'Ready to start work?' : 'Not clocked in yet';
    sub = today.remote_today ? 'Remote day. Tap to check in.' : `Tap to clock in. Shift starts ${today.shift.start}.`;
    icon = today.remote_today ? 'home' : 'map-pin';
  } else if (clockedIn) {
    headline = `In since ${timeOf(a.check_in_at)}`;
    sub = `${a.mode === 'remote' ? 'Working remotely' : (a.building ?? 'At work')} · ${duration(a.check_in_at)} so far`;
    icon = 'clock';
  } else {
    headline = `${timeOf(a!.check_in_at)} to ${timeOf(a!.check_out_at)}`;
    sub = `Done for today · ${duration(a!.check_in_at!, a!.check_out_at)} worked`;
    icon = 'check-circle';
  }

  return (
    <Card onPress={() => router.navigate('/')}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
        <View style={{ width: 44, height: 44, borderRadius: radius.md, backgroundColor: c.primarySoft, alignItems: 'center', justifyContent: 'center' }}>
          <Feather name={icon} size={20} color={c.primary} />
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <T v="heading">{headline}</T>
          <T muted v="caption" style={{ fontSize: 13 }}>
            {sub}
          </T>
        </View>
        {a?.status ? <StatusPill status={a.status} /> : <Feather name="chevron-right" size={20} color={c.textFaint} />}
      </View>
    </Card>
  );
}
