import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, View } from 'react-native';
import { Button, ErrorNote, Field, Notice, Screen, SectionHeader } from '../components/ui';
import { api } from '../lib/api';
import { messageFor } from '../lib/messages';
import { FIELD_LABELS, PROFILE_GROUPS, type FieldKey } from '../lib/profileFields';
import { invalidateProfile, usePrivateDetails, useProfile } from '../providers/queries';
import { space } from '../theme/tokens';

export default function ChangeDetails() {
  const profile = useProfile();
  const details = usePrivateDetails(profile.data?.id);
  const [edits, setEdits] = useState<Partial<Record<FieldKey, string>>>({});
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ message: string; field?: string } | null>(null);

  const current = (k: FieldKey) => details.data?.[k] ?? '';
  const valueOf = (k: FieldKey) => edits[k] ?? current(k);

  const changed = Object.fromEntries(
    Object.entries(edits).filter(([k, v]) => v !== undefined && v.trim() !== '' && v.trim() !== current(k as FieldKey)),
  ) as Record<string, string>;
  const count = Object.keys(changed).length;

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await api.submitProfileChange(changed, note.trim() || undefined);
      if (!res.ok) {
        const field = typeof res.field === 'string' ? res.field : undefined;
        setError({ message: messageFor(res.error) + (field && FIELD_LABELS[field] ? ` (${FIELD_LABELS[field]})` : ''), field });
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => undefined);
        return;
      }
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
      await invalidateProfile();
      router.back();
    } catch {
      setError({ message: "Couldn't reach FinchHR. Try again." });
    } finally {
      setBusy(false);
    }
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Screen edges={[]}>
        <Notice icon="info">{"Change only what's wrong or missing. HR checks it before it's saved."}</Notice>

        {PROFILE_GROUPS.map((group) => (
          <View key={group.title} style={{ gap: space.md }}>
            <SectionHeader title={group.title} />
            {group.fields.map((f) => (
              <Field
                key={f.key}
                label={f.label}
                value={valueOf(f.key)}
                onChangeText={(v) => setEdits((e) => ({ ...e, [f.key]: v }))}
                placeholder={f.placeholder}
                keyboardType={f.keyboard}
                multiline={f.multiline}
                autoCapitalize={f.keyboard === 'email-address' ? 'none' : 'sentences'}
                autoCorrect={false}
                hint={f.hint}
                error={error?.field === f.key ? error.message : null}
              />
            ))}
          </View>
        ))}

        <Field label="Note for HR (optional)" value={note} onChangeText={setNote} multiline placeholder="e.g. I moved house in November" />

        {error && !error.field ? <ErrorNote message={error.message} /> : null}

        <Button
          title={count === 0 ? 'No changes yet' : `Send ${count} ${count === 1 ? 'change' : 'changes'} to HR`}
          icon="send"
          onPress={submit}
          loading={busy}
          disabled={count === 0}
        />
      </Screen>
    </KeyboardAvoidingView>
  );
}
