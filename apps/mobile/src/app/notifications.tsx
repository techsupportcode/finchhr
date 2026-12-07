import { Feather } from '@expo/vector-icons';
import { useEffect, useMemo } from 'react';
import { View } from 'react-native';
import { Card, Empty, Loading, Screen, T } from '../components/ui';
import { api } from '../lib/api';
import { relativeTime } from '../lib/format';
import { keys, queryClient, useNotifications } from '../providers/queries';
import { space, useColors } from '../theme/tokens';

const ICON: Record<string, 'sun' | 'check-square' | 'smartphone' | 'bell'> = {
  leave_request: 'check-square',
  leave_update: 'sun',
  device_reset: 'smartphone',
};

export default function Notifications() {
  const c = useColors();
  const list = useNotifications();
  const items = useMemo(() => list.data ?? [], [list.data]);

  // Opening the screen marks everything as read.
  useEffect(() => {
    const unread = items.filter((n) => !n.read_at).map((n) => n.id);
    if (unread.length === 0) return;
    const t = setTimeout(() => {
      api.markAllRead(unread).then(() => queryClient.invalidateQueries({ queryKey: keys.notifications })).catch(() => undefined);
    }, 1500);
    return () => clearTimeout(t);
  }, [items]);

  return (
    <Screen edges={[]} refreshing={list.isRefetching} onRefresh={() => list.refetch()}>
      {list.isLoading ? (
        <Loading />
      ) : items.length === 0 ? (
        <Empty icon="bell" title="Nothing yet" body="Leave decisions and updates from HR will show up here." />
      ) : (
        items.map((n) => (
          <Card key={n.id} style={{ flexDirection: 'row', gap: space.md, alignItems: 'flex-start', borderColor: n.read_at ? c.border : c.primary }}>
            <Feather name={ICON[n.kind] ?? 'bell'} size={18} color={n.read_at ? c.textMuted : c.primary} style={{ marginTop: 2 }} />
            <View style={{ flex: 1, gap: 2 }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: space.sm }}>
                <T style={{ fontWeight: '600', flex: 1 }}>{n.title}</T>
                <T v="caption" faint>
                  {relativeTime(n.created_at)}
                </T>
              </View>
              {n.body ? <T muted>{n.body}</T> : null}
            </View>
          </Card>
        ))
      )}
    </Screen>
  );
}
