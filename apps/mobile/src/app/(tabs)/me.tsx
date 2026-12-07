import { router } from 'expo-router';
import { Alert, View } from 'react-native';
import { Avatar, Card, ErrorNote, Loading, Pill, Row, Screen, SectionHeader, T } from '../../components/ui';
import { initials } from '../../lib/format';
import { useAuth } from '../../providers/AuthProvider';
import { useProfile } from '../../providers/queries';
import { space } from '../../theme/tokens';

const MODE: Record<string, string> = { onsite: 'In the office', hybrid: 'Hybrid', remote: 'Remote' };

export default function Me() {
  const { signOut } = useAuth();
  const profile = useProfile();
  const p = profile.data;

  const confirmSignOut = () =>
    Alert.alert('Sign out?', "You'll need a new code to sign back in on this phone.", [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Sign out', style: 'destructive', onPress: signOut },
    ]);

  return (
    <Screen refreshing={profile.isRefetching} onRefresh={() => profile.refetch()}>
      {profile.isLoading ? (
        <Loading />
      ) : profile.error || !p ? (
        <ErrorNote message="Couldn't load your profile." onRetry={() => profile.refetch()} />
      ) : (
        <>
          <View style={{ alignItems: 'center', gap: space.sm, paddingTop: space.md }}>
            <Avatar name={initials(p.preferred_name || p.first_name, p.last_name)} size={84} color={p.company.color} />
            <T v="title" center>
              {(p.preferred_name || p.first_name) + ' ' + p.last_name}
            </T>
            <T muted center>
              {p.job_title ?? 'Staff'}
            </T>
            <View style={{ flexDirection: 'row', gap: space.sm }}>
              <Pill label={p.staff_id} tone="primary" />
              <Pill label={p.company.code} />
            </View>
          </View>

          <SectionHeader title="Work" />
          <Card style={{ paddingVertical: space.xs, gap: 0 }}>
            <Row icon="briefcase" label="Company" value={p.company.name} />
            <Row icon="grid" label="Department" value={p.department ?? 'Not set'} />
            <Row icon="map-pin" label="Building" value={p.roving ? 'Roving (any building)' : p.building ?? 'Not set'} />
            <Row icon="user-check" label="Line manager" value={p.line_manager?.name ?? 'Not set'} />
            <Row icon="monitor" label="Work mode" value={MODE[p.work_mode] ?? p.work_mode} />
            <Row icon="award" label="Grade" value={p.grade ?? 'Not set'} />
            <Row icon="calendar" label="Joined" value={p.date_joined ? new Date(p.date_joined).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : 'Not set'} last />
          </Card>
          <T v="caption" muted>
            Work details are kept by People & Culture. Your personal details can be changed under Personal details.
          </T>

          <SectionHeader title="More" />
          <Card style={{ paddingVertical: space.xs, gap: 0 }}>
            <Row icon="lock" label="Personal details" onPress={() => router.push('/my-details')} />
            <Row icon="bell" label="Notifications" onPress={() => router.push('/notifications')} />
            <Row icon="book-open" label="Staff directory" onPress={() => router.push('/directory')} />
            {p.is_manager ? <Row icon="check-square" label="Approvals" onPress={() => router.push('/approvals')} /> : null}
            <Row icon="log-out" label="Sign out" onPress={confirmSignOut} last />
          </Card>
        </>
      )}
    </Screen>
  );
}
