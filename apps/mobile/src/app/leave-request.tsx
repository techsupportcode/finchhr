import { Feather } from '@expo/vector-icons';
import { useQuery } from '@tanstack/react-query';
import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { useState } from 'react';
import { Alert, Pressable, View } from 'react-native';
import { RangeCalendar } from '../components/RangeCalendar';
import { Button, Card, ErrorNote, Field, Notice, Screen, T } from '../components/ui';
import { api } from '../lib/api';
import { chooseFile, takePhoto, uploadLeaveAttachment, type PickedFile } from '../lib/attachments';
import { lagosToday, shortRange } from '../lib/format';
import { messageFor } from '../lib/messages';
import { invalidateLeave, useBalances, useLeaveTypes, useProfile } from '../providers/queries';
import { supabase } from '../lib/supabase';
import { radius, space, useColors } from '../theme/tokens';

export default function LeaveRequest() {
  const c = useColors();
  const profile = useProfile();
  const balances = useBalances();
  const today = lagosToday();

  const [type, setType] = useState<string>('annual');
  const [start, setStart] = useState<string | null>(null);
  const [end, setEnd] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [file, setFile] = useState<PickedFile | null>(null);
  const [uploaded, setUploaded] = useState<{ uri: string; path: string } | null>(null);
  const leaveTypes = useLeaveTypes();

  const holidays = useQuery({
    queryKey: ['holidays', today.slice(0, 4)],
    queryFn: async () => {
      const { data, error: e } = await supabase.from('public_holidays').select('holiday_date').gte('holiday_date', today);
      if (e) throw new Error(e.message);
      return (data ?? []).map((h) => h.holiday_date as string);
    },
    staleTime: 60 * 60_000,
  });

  const last = end ?? start;
  const companyId = profile.data?.company.id;
  const workingDays = useQuery({
    queryKey: ['working-days', companyId, start, last],
    queryFn: () => api.workingDays(companyId!, start!, last!),
    enabled: !!companyId && !!start && !!last,
    staleTime: 60 * 60_000,
  });
  const days = start && workingDays.data !== undefined ? workingDays.data : null;

  const types = balances.data ?? [];
  const selected = types.find((t) => t.leave_type === type);
  const over = !!selected?.counts_balance && days !== null && days > Number(selected.remaining);
  const needsDoc = !!leaveTypes.data?.find((t) => t.code === type)?.requires_attachment;

  const pick = async (how: 'camera' | 'file') => {
    setError(null);
    try {
      const picked = how === 'camera' ? await takePhoto() : await chooseFile();
      if (picked === 'denied') {
        Alert.alert('Camera access needed', 'Allow camera access for FinchHR in Settings, or choose a file instead.');
        return;
      }
      if (picked) setFile(picked);
    } catch {
      setError("Couldn't open that. Try again.");
    }
  };

  const submit = async () => {
    if (!start) return setError('Pick your dates on the calendar.');
    if (reason.trim().length < 3) return setError('Add a short reason.');
    if (needsDoc && !file) return setError(messageFor('attachment_required'));
    setBusy(true);
    setError(null);
    try {
      let attachmentPath: string | null = null;
      if (file && profile.data) {
        if (uploaded?.uri === file.uri) attachmentPath = uploaded.path;
        else {
          attachmentPath = await uploadLeaveAttachment(profile.data.id, file);
          setUploaded({ uri: file.uri, path: attachmentPath });
        }
      }
      const res = await api.requestLeave({ type, start, end: last!, reason: reason.trim(), attachmentPath });
      if (!res.ok) {
        setError(
          res.error === 'insufficient_balance'
            ? `${messageFor(res.error)} You have ${res.remaining} and asked for ${res.requested}.`
            : messageFor(res.error),
        );
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => undefined);
        return;
      }
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
      await invalidateLeave();
      router.back();
    } catch (err) {
      setError(err instanceof Error && err.message.length < 120 ? err.message : "Couldn't reach FinchHR. Try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen edges={[]}>
      <View style={{ gap: space.sm }}>
        <T v="label" muted>
          Type
        </T>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
          {types.map((t) => {
            const active = t.leave_type === type;
            return (
              <Pressable
                key={t.leave_type}
                onPress={() => setType(t.leave_type)}
                style={{
                  paddingHorizontal: space.md,
                  paddingVertical: space.sm,
                  borderRadius: radius.pill,
                  borderWidth: 1,
                  borderColor: active ? c.primary : c.border,
                  backgroundColor: active ? c.primarySoft : c.card,
                }}
              >
                <T v="label" color={active ? c.primary : c.text}>
                  {t.name}
                  {t.counts_balance ? `  ·  ${Number(t.remaining)}` : ''}
                </T>
              </Pressable>
            );
          })}
        </View>
      </View>

      <Card>
        <RangeCalendar
          start={start}
          end={end}
          minDate={today}
          holidays={holidays.data ?? []}
          onChange={(s, e) => {
            setStart(s);
            setEnd(e);
            setError(null);
          }}
        />
        <View style={{ borderTopWidth: 1, borderTopColor: c.border, paddingTop: space.md, gap: 2 }}>
          <T style={{ fontWeight: '600' }}>{start ? shortRange(start, last!) : 'Tap a start date, then an end date'}</T>
          <T v="caption" muted>
            {days === null ? (start ? 'Counting working days…' : 'Weekends and public holidays are not counted.') : `${days} working ${days === 1 ? 'day' : 'days'}`}
          </T>
        </View>
      </Card>

      {over ? (
        <Notice tone="warning" icon="alert-triangle">
          {`That's more than the ${Number(selected!.remaining)} ${selected!.name.toLowerCase()} days you have left.`}
        </Notice>
      ) : null}

      <Field label="Reason" placeholder="e.g. Family trip to Abuja" value={reason} onChangeText={setReason} multiline maxLength={1000} />

      <View style={{ gap: space.sm }}>
        <T v="label" muted>
          Supporting document {needsDoc ? '(required)' : '(optional)'}
        </T>
        {file ? (
          <Card style={{ flexDirection: 'row', alignItems: 'center', padding: space.md }}>
            <Feather name={file.mimeType === 'application/pdf' ? 'file-text' : 'image'} size={20} color={c.primary} />
            <T numberOfLines={1} style={{ flex: 1 }}>
              {file.name}
            </T>
            <Pressable onPress={() => setFile(null)} hitSlop={10} accessibilityLabel="Remove document">
              <Feather name="x" size={20} color={c.textMuted} />
            </Pressable>
          </Card>
        ) : (
          <View style={{ flexDirection: 'row', gap: space.md }}>
            <Button title="Take photo" icon="camera" variant="secondary" onPress={() => pick('camera')} style={{ flex: 1 }} />
            <Button title="Choose file" icon="paperclip" variant="secondary" onPress={() => pick('file')} style={{ flex: 1 }} />
          </View>
        )}
      </View>

      {error ? <ErrorNote message={error} /> : null}

      <Button title="Send request" icon="send" onPress={submit} loading={busy} disabled={!start || over} />
      <T v="caption" muted center>
        Goes to {profile.data?.line_manager?.name ?? 'HR'} first{profile.data?.line_manager ? ', then HR' : ''}.
      </T>
    </Screen>
  );
}
