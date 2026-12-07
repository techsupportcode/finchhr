import { Feather } from '@expo/vector-icons';
import { router } from 'expo-router';
import { View } from 'react-native';
import { Avatar, Card, Empty, ErrorNote, Loading, Screen, SectionHeader, StatusPill, T } from '../../components/ui';
import { initials, timeOf } from '../../lib/format';
import { useApprovals, useProfile, useTeam } from '../../providers/queries';
import { space, useColors } from '../../theme/tokens';

export default function Team() {
  const c = useColors();
  const profile = useProfile();
  const team = useTeam(!!profile.data?.is_manager);
  const approvals = useApprovals();

  const members = team.data ?? [];
  const inNow = members.filter((m) => ['on_time', 'grace', 'late', 'remote'].includes(m.status)).length;
  const late = members.filter((m) => m.status === 'late').length;
  const away = members.filter((m) => m.status === 'on_leave').length;
  const notIn = members.filter((m) => m.status === 'not_in').length;
  const pending = approvals.data?.length ?? 0;

  return (
    <Screen
      refreshing={team.isRefetching}
      onRefresh={() => {
        team.refetch();
        approvals.refetch();
      }}
    >
      <T v="title">My team</T>

      {pending > 0 ? (
        <Card onPress={() => router.push('/approvals')} style={{ flexDirection: 'row', alignItems: 'center', borderColor: c.warning }}>
          <Feather name="check-square" size={20} color={c.warning} />
          <View style={{ flex: 1 }}>
            <T v="heading">
              {pending} leave {pending === 1 ? 'request' : 'requests'} waiting
            </T>
            <T v="caption" muted>
              Tap to review
            </T>
          </View>
          <Feather name="chevron-right" size={20} color={c.textFaint} />
        </Card>
      ) : null}

      <View style={{ flexDirection: 'row', gap: space.sm }}>
        <Count label="In" value={inNow} color={c.success} />
        <Count label="Late" value={late} color={c.danger} />
        <Count label="On leave" value={away} color={c.info} />
        <Count label="Not in" value={notIn} color={c.textMuted} />
      </View>

      <SectionHeader title="Today" />
      {team.isLoading ? (
        <Loading />
      ) : team.error ? (
        <ErrorNote message="Couldn't load your team." onRetry={() => team.refetch()} />
      ) : members.length === 0 ? (
        <Card>
          <Empty icon="users" title="No one reports to you yet" body="People & Culture sets line managers in FinchHR." />
        </Card>
      ) : (
        <Card style={{ paddingVertical: space.xs }}>
          {members.map((m, i) => {
            const [first, ...rest] = m.name.split(' ');
            return (
              <View
                key={m.employee_id}
                style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.md, borderBottomWidth: i === members.length - 1 ? 0 : 1, borderBottomColor: c.border }}
              >
                <Avatar name={initials(first, rest.join(' '))} />
                <View style={{ flex: 1, gap: 2 }}>
                  <T style={{ fontWeight: '600' }}>{m.name}</T>
                  <T v="caption" muted numberOfLines={1}>
                    {m.check_in_at ? `In ${timeOf(m.check_in_at)}${m.building ? ` · ${m.building}` : ''}` : m.job_title ?? m.staff_id}
                  </T>
                </View>
                <StatusPill status={m.status} />
              </View>
            );
          })}
        </Card>
      )}
    </Screen>
  );
}

function Count({ label, value, color }: { label: string; value: number; color: string }) {
  return (
    <Card style={{ flex: 1, padding: space.md, gap: 0, alignItems: 'center' }}>
      <T v="title" color={color}>
        {String(value)}
      </T>
      <T v="caption" muted>
        {label}
      </T>
    </Card>
  );
}
