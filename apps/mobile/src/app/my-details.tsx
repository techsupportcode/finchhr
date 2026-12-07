import { router } from 'expo-router';
import { useState } from 'react';
import { Alert, View } from 'react-native';
import { Button, Card, ErrorNote, Loading, Notice, Row, Screen, SectionHeader, T } from '../components/ui';
import { api } from '../lib/api';
import { relativeTime } from '../lib/format';
import { messageFor } from '../lib/messages';
import { FIELD_LABELS, mask, PROFILE_GROUPS } from '../lib/profileFields';
import { invalidateProfile, useMyChanges, usePrivateDetails, useProfile } from '../providers/queries';
import { space, useColors } from '../theme/tokens';

export default function MyDetails() {
  const c = useColors();
  const profile = useProfile();
  const details = usePrivateDetails(profile.data?.id);
  const changes = useMyChanges(profile.data?.id);
  const [cancelling, setCancelling] = useState(false);

  const pending = changes.data?.find((r) => r.status === 'pending');
  const lastDecided = changes.data?.find((r) => r.status === 'approved' || r.status === 'declined');

  const cancel = () =>
    Alert.alert('Cancel this change?', 'HR will no longer see it.', [
      { text: 'Keep it', style: 'cancel' },
      {
        text: 'Cancel change',
        style: 'destructive',
        onPress: async () => {
          if (!pending) return;
          setCancelling(true);
          try {
            const res = await api.cancelProfileChange(pending.id);
            if (!res.ok) Alert.alert('Not cancelled', messageFor(res.error));
            await invalidateProfile();
          } finally {
            setCancelling(false);
          }
        },
      },
    ]);

  if (details.isLoading || changes.isLoading) {
    return (
      <Screen edges={[]}>
        <Loading />
      </Screen>
    );
  }

  return (
    <Screen
      edges={[]}
      refreshing={details.isRefetching}
      onRefresh={() => {
        details.refetch();
        changes.refetch();
      }}
    >
      {details.error ? <ErrorNote message="Couldn't load your details." onRetry={() => details.refetch()} /> : null}

      {pending ? (
        <Card style={{ borderColor: c.warning }}>
          <T v="heading">Waiting for HR</T>
          <T muted>
            You asked to update: {Object.keys(pending.changes).map((k) => FIELD_LABELS[k] ?? k).join(', ')}. Sent {relativeTime(pending.created_at)}.
          </T>
          <Button title="Cancel change" variant="danger" onPress={cancel} loading={cancelling} />
        </Card>
      ) : lastDecided?.status === 'declined' ? (
        <Notice tone="danger" icon="x-circle">
          {`Your last change wasn't approved${lastDecided.review_note ? `: ${lastDecided.review_note}` : '.'}`}
        </Notice>
      ) : null}

      <Notice icon="lock">Only you and People & Culture can see these details.</Notice>

      {PROFILE_GROUPS.map((group) => (
        <View key={group.title} style={{ gap: space.sm }}>
          <SectionHeader title={group.title} />
          <Card style={{ paddingVertical: space.xs, gap: 0 }}>
            {group.fields.map((f, i) => {
              const raw = details.data?.[f.key] ?? null;
              const value = raw ? (f.sensitive ? mask(raw) : raw) : 'Not set';
              return <Row key={f.key} label={f.label} value={value} last={i === group.fields.length - 1} />;
            })}
          </Card>
        </View>
      ))}

      <Button title="Request a change" icon="edit-2" onPress={() => router.push('/change-details')} disabled={!!pending} />
    </Screen>
  );
}
