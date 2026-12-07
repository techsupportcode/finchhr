import * as Haptics from 'expo-haptics';
import { useState } from 'react';
import { Linking, Pressable, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { ReasonSheet } from '../components/ReasonSheet';
import { Button, Card, Empty, ErrorNote, Loading, Pill, Screen, T } from '../components/ui';
import { api, type PendingApproval } from '../lib/api';
import { attachmentUrl } from '../lib/attachments';
import { shortRange } from '../lib/format';
import { messageFor } from '../lib/messages';
import { invalidateLeave, useApprovals } from '../providers/queries';
import { space, useColors } from '../theme/tokens';

export default function Approvals() {
  const c = useColors();
  const approvals = useApprovals();
  const [busy, setBusy] = useState<string | null>(null);
  const [declining, setDeclining] = useState<PendingApproval | null>(null);
  const [error, setError] = useState<string | null>(null);

  const decide = async (item: PendingApproval, approve: boolean, note?: string) => {
    setBusy(item.id);
    setError(null);
    try {
      const res = await api.decideLeave(item.id, approve, note);
      if (!res.ok) {
        setError(messageFor(res.error));
        return;
      }
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
      setDeclining(null);
      await invalidateLeave();
    } catch {
      setError("Couldn't reach FinchHR. Try again.");
    } finally {
      setBusy(null);
    }
  };

  const items = approvals.data ?? [];

  const openDoc = async (path: string) => {
    try {
      await Linking.openURL(await attachmentUrl(path));
    } catch {
      setError("Couldn't open the document.");
    }
  };

  return (
    <Screen edges={[]} refreshing={approvals.isRefetching} onRefresh={() => approvals.refetch()}>
      {error ? <ErrorNote message={error} /> : null}
      {approvals.isLoading ? (
        <Loading />
      ) : items.length === 0 ? (
        <Empty icon="check-circle" title="All caught up" body="Leave requests that need your decision show up here." />
      ) : (
        items.map((r) => (
          <Card key={r.id}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
              <View style={{ flex: 1 }}>
                <T v="heading">{r.employee_name}</T>
                <T v="caption" muted>
                  {r.staff_id}
                </T>
              </View>
              <Pill label={r.stage === 'hr' ? 'HR approval' : 'Your approval'} tone={r.stage === 'hr' ? 'info' : 'warning'} />
            </View>
            <T style={{ fontWeight: '600' }}>
              {r.leave_type_name} leave · {Number(r.working_days)} {Number(r.working_days) === 1 ? 'day' : 'days'}
            </T>
            <T muted>{shortRange(r.start_date, r.end_date)}</T>
            <View style={{ backgroundColor: c.cardAlt, borderRadius: 10, padding: space.md }}>
              <T v="caption" muted>
                “{r.reason}”
              </T>
            </View>
            {r.attachment_path ? (
              <Pressable onPress={() => openDoc(r.attachment_path!)} style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
                <Feather name="paperclip" size={16} color={c.primary} />
                <T v="label" color={c.primary}>
                  View document
                </T>
              </Pressable>
            ) : null}
            <View style={{ flexDirection: 'row', gap: space.md }}>
              <Button title="Decline" variant="danger" onPress={() => setDeclining(r)} disabled={busy === r.id} style={{ flex: 1 }} />
              <Button title={r.stage === 'hr' ? 'Approve' : 'Recommend'} icon="check" onPress={() => decide(r, true)} loading={busy === r.id} style={{ flex: 1 }} />
            </View>
          </Card>
        ))
      )}

      <ReasonSheet
        visible={!!declining}
        title={`Decline ${declining?.employee_name ?? ''}'s leave`}
        body="They'll see this note."
        placeholder="e.g. Busy season, please pick dates after the 20th"
        confirmLabel="Decline"
        onCancel={() => setDeclining(null)}
        onSubmit={(note) => (declining ? decide(declining, false, note) : undefined)}
      />
    </Screen>
  );
}
