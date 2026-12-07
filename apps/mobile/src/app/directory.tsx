import { Feather } from '@expo/vector-icons';
import { useMemo, useState } from 'react';
import { FlatList, Linking, Pressable, TextInput, View } from 'react-native';
import { Avatar, Empty, ErrorNote, Loading, T } from '../components/ui';
import { initials } from '../lib/format';
import { useDirectory } from '../providers/queries';
import { radius, space, type, useColors } from '../theme/tokens';

export default function Directory() {
  const c = useColors();
  const directory = useDirectory();
  const [q, setQ] = useState('');

  const people = useMemo(() => {
    const term = q.trim().toLowerCase();
    const all = directory.data ?? [];
    if (!term) return all;
    return all.filter((p) =>
      [p.first_name, p.last_name, p.preferred_name, p.job_title, p.staff_id, p.departments?.name, p.companies?.code]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(term)),
    );
  }, [directory.data, q]);

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <View style={{ padding: space.lg, paddingBottom: space.sm }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, backgroundColor: c.card, borderRadius: radius.md, borderWidth: 1, borderColor: c.border, paddingHorizontal: space.md }}>
          <Feather name="search" size={18} color={c.textFaint} />
          <TextInput
            value={q}
            onChangeText={setQ}
            placeholder="Search name, role, department"
            placeholderTextColor={c.textFaint}
            autoCorrect={false}
            style={[type.body, { flex: 1, color: c.text, minHeight: 46 }]}
          />
        </View>
      </View>
      {directory.isLoading ? (
        <Loading />
      ) : directory.error ? (
        <View style={{ padding: space.lg }}>
          <ErrorNote message="Couldn't load the directory." onRetry={() => directory.refetch()} />
        </View>
      ) : (
        <FlatList
          data={people}
          keyExtractor={(p) => p.id}
          contentContainerStyle={{ paddingHorizontal: space.lg, paddingBottom: space.xxl }}
          ListEmptyComponent={<Empty icon="users" title="No one found" body="Try a different name or department." />}
          renderItem={({ item: p }) => (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.md, borderBottomWidth: 1, borderBottomColor: c.border }}>
              <Avatar name={initials(p.preferred_name || p.first_name, p.last_name)} color={p.companies?.color} />
              <View style={{ flex: 1, gap: 2 }}>
                <T style={{ fontWeight: '600' }}>{`${p.preferred_name || p.first_name} ${p.last_name}`}</T>
                <T v="caption" muted numberOfLines={1}>
                  {[p.job_title, p.departments?.name, p.companies?.code].filter(Boolean).join(' · ')}
                </T>
              </View>
              {p.work_phone ? (
                <Pressable onPress={() => Linking.openURL(`tel:${p.work_phone}`)} hitSlop={8} accessibilityLabel={`Call ${p.first_name}`}>
                  <Feather name="phone" size={18} color={c.primary} />
                </Pressable>
              ) : null}
              {p.work_email ? (
                <Pressable onPress={() => Linking.openURL(`mailto:${p.work_email}`)} hitSlop={8} accessibilityLabel={`Email ${p.first_name}`}>
                  <Feather name="mail" size={18} color={c.primary} />
                </Pressable>
              ) : null}
            </View>
          )}
        />
      )}
    </View>
  );
}
