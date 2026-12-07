import { View } from 'react-native';
import { ClockCard } from '../../components/ClockCard';
import { Card, Empty, ErrorNote, Loading, Screen, SectionHeader, StatusPill, T } from '../../components/ui';
import { dayLabel, duration, timeOf } from '../../lib/format';
import { useHistory, useProfile, useToday } from '../../providers/queries';
import { space, useColors } from '../../theme/tokens';

export default function Attendance() {
  const c = useColors();
  const profile = useProfile();
  const today = useToday();
  const history = useHistory(profile.data?.id, 60);

  const rows = history.data ?? [];
  const thisMonth = today.data?.date.slice(0, 7);
  const month = rows.filter((r) => r.work_date.startsWith(thisMonth ?? '----'));
  const count = (s: string) => month.filter((r) => r.status === s).length;

  return (
    <Screen
      refreshing={history.isRefetching}
      onRefresh={() => {
        today.refetch();
        history.refetch();
      }}
    >
      <T v="title">Attendance</T>
      {today.data ? <ClockCard today={today.data} /> : today.isLoading ? <Loading /> : null}

      <SectionHeader title="This month" />
      <View style={{ flexDirection: 'row', gap: space.md }}>
        <Tile label="On time" value={count('on_time') + count('grace')} color={c.success} />
        <Tile label="Late" value={count('late')} color={c.danger} />
        <Tile label="Remote" value={count('remote')} color={c.info} />
      </View>

      <SectionHeader title="Last 60 days" />
      {history.isLoading ? (
        <Loading />
      ) : history.error ? (
        <ErrorNote message="Couldn't load your attendance history." onRetry={() => history.refetch()} />
      ) : rows.length === 0 ? (
        <Card>
          <Empty icon="calendar" title="No records yet" body="Your clock-ins will show up here." />
        </Card>
      ) : (
        <Card style={{ paddingVertical: space.xs }}>
          {rows.map((r, i) => (
            <View
              key={r.id}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: space.md,
                paddingVertical: space.md,
                borderBottomWidth: i === rows.length - 1 ? 0 : 1,
                borderBottomColor: c.border,
              }}
            >
              <View style={{ flex: 1, gap: 2 }}>
                <T style={{ fontWeight: '600' }}>{dayLabel(r.work_date)}</T>
                <T v="caption" muted>
                  {timeOf(r.check_in_at)} – {timeOf(r.check_out_at)}
                  {r.check_in_at && r.check_out_at ? `  ·  ${duration(r.check_in_at, r.check_out_at)}` : ''}
                  {r.mode === 'remote' ? '  ·  Remote' : r.buildings?.name ? `  ·  ${r.buildings.name}` : ''}
                </T>
              </View>
              <StatusPill status={r.status} />
            </View>
          ))}
        </Card>
      )}
    </Screen>
  );
}

function Tile({ label, value, color }: { label: string; value: number; color: string }) {
  return (
    <Card style={{ flex: 1, gap: 2, alignItems: 'flex-start' }}>
      <T v="title" color={color}>
        {String(value)}
      </T>
      <T v="caption" muted>
        {label}
      </T>
    </Card>
  );
}
