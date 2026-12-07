import { router } from 'expo-router';
import { useState } from 'react';
import { Alert, Pressable, ScrollView, View } from 'react-native';
import { Button, Card, Empty, ErrorNote, Loading, Screen, SectionHeader, StatusPill, T } from '../../components/ui';
import { api } from '../../lib/api';
import { shortRange } from '../../lib/format';
import { messageFor } from '../../lib/messages';
import { invalidateLeave, useBalances, useMyLeave, useProfile } from '../../providers/queries';
import { radius, space, useColors } from '../../theme/tokens';

export default function Leave() {
  const c = useColors();
  const profile = useProfile();
  const balances = useBalances();
  const mine = useMyLeave(profile.data?.id);
  const [cancelling, setCancelling] = useState<string | null>(null);

  const cancel = (id: string) =>
    Alert.alert('Cancel this request?', 'The days go back to your balance.', [
      { text: 'Keep it', style: 'cancel' },
      {
        text: 'Cancel request',
        style: 'destructive',
        onPress: async () => {
          setCancelling(id);
          try {
            const res = await api.cancelLeave(id);
            if (!res.ok) Alert.alert('Not cancelled', messageFor(res.error));
            await invalidateLeave();
          } finally {
            setCancelling(null);
          }
        },
      },
    ]);

  const shown = (balances.data ?? []).filter((b) => b.counts_balance);

  return (
    <Screen
      refreshing={balances.isRefetching || mine.isRefetching}
      onRefresh={() => {
        balances.refetch();
        mine.refetch();
      }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <T v="title">Leave</T>
        <T v="caption" muted>
          {new Date().getFullYear()}
        </T>
      </View>

      {balances.isLoading ? (
        <Loading />
      ) : balances.error ? (
        <ErrorNote message="Couldn't load your balances." onRetry={() => balances.refetch()} />
      ) : (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.md, paddingRight: space.lg }} style={{ marginHorizontal: -space.lg, paddingLeft: space.lg }}>
          {shown.map((b) => {
            const used = Number(b.taken) + Number(b.pending);
            const pct = Number(b.entitled) > 0 ? Math.min(1, used / Number(b.entitled)) : 0;
            return (
              <Card key={b.leave_type} style={{ width: 150, gap: space.sm }}>
                <T v="label" muted>
                  {b.name}
                </T>
                <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 4 }}>
                  <T v="title">{String(Number(b.remaining))}</T>
                  <T v="caption" muted>
                    of {Number(b.entitled)} left
                  </T>
                </View>
                <View style={{ height: 6, borderRadius: radius.pill, backgroundColor: c.cardAlt, overflow: 'hidden' }}>
                  <View style={{ width: `${pct * 100}%`, height: 6, backgroundColor: c.primary }} />
                </View>
                {Number(b.pending) > 0 ? (
                  <T v="caption" color={c.warning}>
                    {Number(b.pending)} pending
                  </T>
                ) : (
                  <T v="caption" faint>
                    {Number(b.taken)} taken
                  </T>
                )}
              </Card>
            );
          })}
        </ScrollView>
      )}

      <Button title="Request leave" icon="plus" onPress={() => router.push('/leave-request')} />

      <SectionHeader title="My requests" />
      {mine.isLoading ? (
        <Loading />
      ) : (mine.data ?? []).length === 0 ? (
        <Card>
          <Empty icon="sun" title="No leave requests yet" body="Requests you make show up here with their status." />
        </Card>
      ) : (
        mine.data!.map((r) => (
          <Card key={r.id} style={{ gap: space.sm }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
              <T v="heading" style={{ flex: 1 }}>
                {r.leave_types?.name ?? r.leave_type} leave
              </T>
              <StatusPill status={r.status} />
            </View>
            <T muted>
              {shortRange(r.start_date, r.end_date)} · {Number(r.working_days)} working {Number(r.working_days) === 1 ? 'day' : 'days'}
              {r.attachment_path ? '  ·  Document attached' : ''}
            </T>
            {r.status === 'declined' && (r.hr_note || r.manager_note) ? (
              <T v="caption" color={c.danger}>
                {r.hr_note || r.manager_note}
              </T>
            ) : null}
            {r.status === 'pending' || r.status === 'manager_approved' ? (
              <Pressable onPress={() => cancel(r.id)} disabled={cancelling === r.id} style={{ alignSelf: 'flex-start' }}>
                <T v="label" color={c.danger}>
                  {cancelling === r.id ? 'Cancelling…' : 'Cancel request'}
                </T>
              </Pressable>
            ) : null}
          </Card>
        ))
      )}
    </Screen>
  );
}
