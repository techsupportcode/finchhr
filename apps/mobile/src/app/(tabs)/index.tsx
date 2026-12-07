import { Feather } from '@expo/vector-icons';
import { router } from 'expo-router';
import { Pressable, RefreshControl, ScrollView, View } from 'react-native';
import { Hero } from '../../components/Brand';
import { ClockCard } from '../../components/ClockCard';
import { Card, ErrorNote, Loading, Pill, SectionHeader, T } from '../../components/ui';
import { greeting, longDate, relativeTime } from '../../lib/format';
import { useAnnouncements, useApprovals, useBalances, useNotifications, useProfile, useToday } from '../../providers/queries';
import { radius, space, useColors } from '../../theme/tokens';

export default function Home() {
  const c = useColors();
  const profile = useProfile();
  const today = useToday();
  const balances = useBalances();
  const approvals = useApprovals();
  const notifications = useNotifications();
  const announcements = useAnnouncements();

  const refreshing = today.isRefetching || profile.isRefetching;
  const refresh = () => {
    profile.refetch();
    today.refetch();
    balances.refetch();
    approvals.refetch();
    notifications.refetch();
    announcements.refetch();
  };

  const p = profile.data;
  const name = p ? p.preferred_name || p.first_name : '';
  const unread = (notifications.data ?? []).filter((n) => !n.read_at).length;
  const annual = balances.data?.find((b) => b.leave_type === 'annual');
  const pendingCount = approvals.data?.length ?? 0;

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: c.bg }}
      contentContainerStyle={{ paddingBottom: space.xxl * 2 }}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor="#FFFFFF" />}
    >
      <Hero compact>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          {p ? <Pill label={p.company.name} tone="neutral" /> : <View />}
          <Pressable onPress={() => router.push('/notifications')} hitSlop={10} accessibilityLabel="Notifications">
            <Feather name="bell" size={22} color="#FFFFFF" />
            {unread > 0 ? (
              <View style={{ position: 'absolute', top: -4, right: -6, minWidth: 16, height: 16, borderRadius: 8, backgroundColor: '#E2862F', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 3 }}>
                <T v="caption" color="#FFFFFF" style={{ fontSize: 10, fontWeight: '700' }}>
                  {unread > 9 ? '9+' : String(unread)}
                </T>
              </View>
            ) : null}
          </Pressable>
        </View>
        <View style={{ gap: 2, marginTop: space.sm }}>
          <T color="rgba(255,255,255,0.8)">{today.data ? longDate(today.data.date) : ' '}</T>
          <T v="hero" color="#FFFFFF">
            {name ? `${greeting()}, ${name}` : greeting()}
          </T>
        </View>
      </Hero>

      <View style={{ padding: space.lg, gap: space.lg, marginTop: -space.xxl }}>
        {today.isLoading ? (
          <Card>
            <Loading />
          </Card>
        ) : today.error ? (
          <ErrorNote message="Couldn't load today's attendance." onRetry={() => today.refetch()} />
        ) : today.data ? (
          <ClockCard today={today.data} />
        ) : null}

        <View style={{ flexDirection: 'row', gap: space.md }}>
          <Stat
            icon="sun"
            label="Annual leave left"
            value={annual ? `${Number(annual.remaining)}` : '–'}
            suffix={annual ? `of ${Number(annual.entitled)}` : ''}
            onPress={() => router.push('/leave')}
          />
          {p?.is_manager || pendingCount > 0 ? (
            <Stat icon="check-square" label="Waiting on you" value={String(pendingCount)} suffix={pendingCount === 1 ? 'request' : 'requests'} onPress={() => router.push('/approvals')} highlight={pendingCount > 0} />
          ) : (
            <Stat icon="clock" label="Shift" value={today.data?.shift.start ?? '–'} suffix={today.data ? `to ${today.data.shift.end}` : ''} onPress={() => router.push('/attendance')} />
          )}
        </View>

        <View style={{ flexDirection: 'row', gap: space.md }}>
          <Quick icon="plus-circle" label="Request leave" onPress={() => router.push('/leave-request')} />
          <Quick icon="book-open" label="Directory" onPress={() => router.push('/directory')} />
          <Quick icon="calendar" label="My attendance" onPress={() => router.push('/attendance')} />
        </View>

        <SectionHeader title="Announcements" />
        {announcements.isLoading ? (
          <Loading />
        ) : (announcements.data ?? []).length === 0 ? (
          <Card>
            <T muted>No announcements right now.</T>
          </Card>
        ) : (
          announcements.data!.map((a) => (
            <Card key={a.id}>
              <View style={{ flexDirection: 'row', gap: space.sm, alignItems: 'center' }}>
                {a.pinned ? <Feather name="bookmark" size={14} color={c.primary} /> : null}
                <T v="heading" style={{ flex: 1 }}>
                  {a.title}
                </T>
                <T v="caption" faint>
                  {relativeTime(a.published_at)}
                </T>
              </View>
              <T muted numberOfLines={4}>
                {a.body}
              </T>
            </Card>
          ))
        )}
      </View>
    </ScrollView>
  );
}

function Stat({ icon, label, value, suffix, onPress, highlight }: { icon: 'sun' | 'check-square' | 'clock'; label: string; value: string; suffix: string; onPress: () => void; highlight?: boolean }) {
  const c = useColors();
  return (
    <Card onPress={onPress} style={{ flex: 1, gap: space.sm, borderColor: highlight ? c.warning : c.border }}>
      <Feather name={icon} size={18} color={highlight ? c.warning : c.primary} />
      <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 6 }}>
        <T v="title">{value}</T>
        <T v="caption" muted>
          {suffix}
        </T>
      </View>
      <T v="caption" muted>
        {label}
      </T>
    </Card>
  );
}

function Quick({ icon, label, onPress }: { icon: 'plus-circle' | 'book-open' | 'calendar'; label: string; onPress: () => void }) {
  const c = useColors();
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => ({
        flex: 1,
        alignItems: 'center',
        gap: space.sm,
        paddingVertical: space.md,
        borderRadius: radius.lg,
        backgroundColor: c.card,
        borderWidth: 1,
        borderColor: c.border,
        opacity: pressed ? 0.8 : 1,
      })}
    >
      <Feather name={icon} size={20} color={c.primary} />
      <T v="caption" style={{ fontWeight: '600' }}>
        {label}
      </T>
    </Pressable>
  );
}
