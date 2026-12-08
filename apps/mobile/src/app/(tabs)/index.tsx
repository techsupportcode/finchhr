import { useEffect, useMemo, useRef, useState } from 'react';
import { RefreshControl, ScrollView, Text, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AttendanceLog, Celebrate, LateBanner, LiveTime, OnLeaveCard, RemotePanel, TodaySummary, WeekendCard, type LogRow } from '../../components/attendance/Cards';
import { ClockCircle } from '../../components/attendance/ClockCircle';
import { useLook, weekday } from '../../components/attendance/look';
import { WeatherBackdrop } from '../../components/attendance/WeatherBackdrop';
import { ErrorNote } from '../../components/ui';
import { addDays, greeting, lagosToday } from '../../lib/format';
import { useHistory, useMyLeave, useProfile, useToday } from '../../providers/queries';

/** Staff attendance, built to look and work exactly like FinchTrack's. */
export default function Attendance() {
  const look = useLook();
  const { height } = useWindowDimensions();
  const profile = useProfile();
  const today = useToday();
  const history = useHistory(profile.data?.id, 30);
  const leave = useMyLeave(profile.data?.id);
  const [celebrate, setCelebrate] = useState<'in' | 'out' | null>(null);

  const p = profile.data;
  const t = today.data;
  const firstName = p ? p.preferred_name || p.first_name : '';

  // The "You're checked in!" moment once a clock-in or clock-out lands.
  const celebrateTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onClocked = (kind: 'in' | 'out') => {
    if (celebrateTimer.current) clearTimeout(celebrateTimer.current);
    setCelebrate(kind);
    celebrateTimer.current = setTimeout(() => setCelebrate(null), 2200);
  };
  useEffect(() => () => {
    if (celebrateTimer.current) clearTimeout(celebrateTimer.current);
  }, []);

  // Attendance records plus approved leave days, newest first.
  const rows = useMemo<LogRow[]>(() => {
    const todayStr = lagosToday();
    const since = addDays(todayStr, -29);
    const out: LogRow[] = (history.data ?? [])
      .filter((r) => r.work_date >= since)
      .map((r) => ({ work_date: r.work_date, check_in_at: r.check_in_at, check_out_at: r.check_out_at, status: r.status }));
    const seen = new Set(out.map((r) => r.work_date));
    for (const l of leave.data ?? []) {
      if (l.status !== 'approved') continue;
      for (let d = l.start_date < since ? since : l.start_date; d <= l.end_date && d <= todayStr; d = addDays(d, 1)) {
        if (seen.has(d)) continue;
        seen.add(d);
        out.push({ work_date: d, check_in_at: null, check_out_at: null, status: 'on_leave', leave: l.leave_types?.name ? `${l.leave_types.name}` : 'On leave' });
      }
    }
    return out.sort((a, b) => (a.work_date < b.work_date ? 1 : -1));
  }, [history.data, leave.data]);

  const refreshing = today.isRefetching || history.isRefetching;
  const refresh = () => {
    today.refetch();
    history.refetch();
    leave.refetch();
  };

  const place = t ? (t.attendance?.building ?? (t.remote_today ? 'Remote' : t.building)) : null;
  const subtitle = [place, t ? weekday(t.date) : null].filter(Boolean).join(' · ');
  const hideLate = !t || !t.working_day || !!t.holiday || t.on_leave || t.remote_today;

  let main = null;
  if (t) {
    if (t.on_leave && t.leave) main = <OnLeaveCard leave={t.leave} firstName={firstName} />;
    else if (!t.working_day || t.holiday) main = <WeekendCard holiday={t.holiday} firstName={firstName} />;
    else if (t.remote_today || t.attendance?.mode === 'remote') main = <RemotePanel today={t} onClocked={onClocked} />;
    else
      main = (
        <View style={{ paddingTop: 8 }}>
          <ClockCircle today={t} firstName={firstName} onClocked={onClocked} />
          <LiveTime />
        </View>
      );
  }

  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: look.page }}>
      <ScrollView
        contentContainerStyle={{ paddingBottom: 48, minHeight: height }}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={look.muted} />}
      >
        <WeatherBackdrop height={height} />
        <View style={{ paddingHorizontal: 20, paddingTop: 20, alignItems: 'center' }}>
          <Text style={{ fontSize: 22, fontWeight: '600', letterSpacing: -0.3, color: look.text }}>Attendance</Text>
          <Text style={{ marginTop: 4, fontSize: 14, color: look.muted, textAlign: 'center' }}>
            {greeting()}
            {firstName ? `, ${firstName}` : ''}
            {subtitle ? ` · ${subtitle}` : ''}
          </Text>
        </View>

        <View style={{ paddingHorizontal: 20, paddingTop: 12, gap: 12 }}>
          {today.isLoading ? (
            <View style={{ alignItems: 'center', paddingVertical: 40 }}>
              <View style={{ width: 150, height: 150, borderRadius: 75, backgroundColor: look.soft }} />
            </View>
          ) : today.error ? (
            <ErrorNote message="Couldn't load today's attendance." onRetry={() => today.refetch()} />
          ) : (
            main
          )}
          {t ? (
            <>
              {hideLate ? null : <LateBanner today={t} />}
              <TodaySummary today={t} />
            </>
          ) : null}
          {history.error ? <ErrorNote message="Couldn't load your attendance history." onRetry={() => history.refetch()} /> : <AttendanceLog rows={rows} />}
        </View>
      </ScrollView>
      {celebrate ? <Celebrate kind={celebrate} /> : null}
    </SafeAreaView>
  );
}
