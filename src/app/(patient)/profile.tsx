import { useQuery } from '@tanstack/react-query';
import { type Href, useRouter } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { RoleHeaderBar } from '@/components/RoleHeaderBar';
import { type EmergencyRequestRow, fetchPatientRequestHistory } from '@/services/dispatch';
import { useAuthStore } from '@/stores/authStore';

export default function PatientProfileScreen() {
  const router = useRouter();
  const user = useAuthStore((s) => s.user);
  const profile = useAuthStore((s) => s.profile);
  const signOut = useAuthStore((s) => s.signOut);
  const [signingOut, setSigningOut] = useState(false);

  const {
    data: recentTrips = [],
    isLoading: historyLoading,
    error: historyError,
  } = useQuery<EmergencyRequestRow[]>({
    queryKey: ['patient-history', user?.id],
    queryFn: () => fetchPatientRequestHistory(user!.id),
    enabled: Boolean(user?.id),
    staleTime: 30_000,
  });

  const initials = (profile?.full_name ?? user?.email ?? 'P')
    .split(' ')
    .map((part) => part[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  const handleSignOut = async () => {
    if (signingOut) return;
    setSigningOut(true);
    try {
      await signOut();
    } finally {
      setSigningOut(false);
    }
  };

  return (
    <SafeAreaView className="flex-1 bg-bgPrimary">
      <RoleHeaderBar
        role="patient"
        onSignOut={handleSignOut}
        isSigningOut={signingOut}
      />

      <ScrollView contentContainerStyle={{ padding: 16, gap: 16 }}>
        <View className="bg-bgSurface rounded-3xl p-6 border border-slate-200 items-center">
          <View className="w-16 h-16 rounded-full bg-emergency items-center justify-center mb-3">
            <Text className="text-xl font-extrabold text-white">{initials}</Text>
          </View>
          <Text className="text-xl font-bold text-slate-900">
            {profile?.full_name || 'Your Profile'}
          </Text>
          {user?.email ? (
            <Text className="text-sm text-slate-500 mt-0.5">{user.email}</Text>
          ) : null}
          {profile?.phone ? (
            <Text className="text-xs font-medium text-slate-500 mt-0.5">{profile.phone}</Text>
          ) : null}
        </View>

        <View className="bg-bgSurface rounded-3xl p-5 border border-slate-200 gap-3">
          <Text className="text-xs font-semibold uppercase tracking-wider text-slate-500">
            Basic Information
          </Text>
          <View className="flex-row justify-between py-2 border-b border-slate-100">
            <Text className="text-xs text-slate-500">Full Name</Text>
            <Text className="text-xs font-semibold text-slate-900">
              {profile?.full_name || 'Not set'}
            </Text>
          </View>
          <View className="flex-row justify-between py-2 border-b border-slate-100">
            <Text className="text-xs text-slate-500">Mobile Number</Text>
            <Text className="text-xs font-semibold text-slate-900">
              {profile?.phone || 'Not set'}
            </Text>
          </View>
          <View className="flex-row justify-between py-2">
            <Text className="text-xs text-slate-500">Email</Text>
            <Text className="text-xs font-semibold text-slate-900">
              {user?.email || 'Not set'}
            </Text>
          </View>
        </View>

        <View className="bg-bgSurface rounded-3xl p-5 border border-slate-200 gap-3">
          <Text className="text-xs font-semibold uppercase tracking-wider text-slate-500">
            Medical Information
          </Text>
          <View className="flex-row justify-between py-2 border-b border-slate-100">
            <Text className="text-xs text-slate-500">Blood Group</Text>
            <Text className="text-xs font-bold text-emergencyDark">
              {profile?.blood_group || 'Not set'}
            </Text>
          </View>
          <View className="flex-row justify-between py-2 border-b border-slate-100">
            <Text className="text-xs text-slate-500">Known Allergies</Text>
            <Text className="text-xs font-semibold text-slate-900 max-w-[60%] text-right">
              {profile?.allergies || 'None listed'}
            </Text>
          </View>
          <View className="flex-row justify-between py-2 border-b border-slate-100">
            <Text className="text-xs text-slate-500">Medical Conditions</Text>
            <Text className="text-xs font-semibold text-slate-900 max-w-[60%] text-right">
              {profile?.medical_conditions || 'None listed'}
            </Text>
          </View>
          <View className="flex-row justify-between py-2 border-b border-slate-100">
            <Text className="text-xs text-slate-500">Current Medications</Text>
            <Text className="text-xs font-semibold text-slate-900 max-w-[60%] text-right">
              {profile?.current_medications || 'None listed'}
            </Text>
          </View>
          <View className="flex-row justify-between py-2">
            <Text className="text-xs text-slate-500">Height / Weight</Text>
            <Text className="text-xs font-semibold text-slate-900">
              {profile?.height_cm ? `${profile.height_cm} cm` : '—'} •{' '}
              {profile?.weight_kg ? `${profile.weight_kg} kg` : '—'}
            </Text>
          </View>
        </View>

        <View className="bg-bgSurface rounded-3xl p-5 border border-slate-200 gap-3">
          <Text className="text-xs font-semibold uppercase tracking-wider text-slate-500">
            Emergency Contact
          </Text>
          <View className="flex-row justify-between py-2 border-b border-slate-100">
            <Text className="text-xs text-slate-500">Contact Name</Text>
            <Text className="text-xs font-semibold text-slate-900">
              {profile?.emergency_contact_name || 'Not set'}
            </Text>
          </View>
          <View className="flex-row justify-between py-2">
            <Text className="text-xs text-slate-500">Contact Phone</Text>
            <Text className="text-xs font-semibold text-slate-900">
              {profile?.emergency_contact_phone || 'Not set'}
            </Text>
          </View>

          <Pressable
            onPress={() => router.push('/(patient)/edit-profile' as Href)}
            className="min-h-[48px] rounded-2xl bg-slate-900 items-center justify-center mt-2"
          >
            <Text className="text-sm font-bold text-white">Edit Profile & Medical Info</Text>
          </Pressable>
        </View>

        <View className="bg-bgSurface rounded-3xl p-5 border border-slate-200 gap-2.5">
          <Text className="text-xs font-semibold uppercase tracking-wider text-slate-500">
            Recent Trips
          </Text>
          {historyLoading ? (
            <ActivityIndicator color="#0F172A" />
          ) : historyError ? (
            <Text className="text-xs text-emergencyDark">
              Unable to load recent trips.
            </Text>
          ) : recentTrips.length === 0 ? (
            <Text className="text-xs text-slate-500">No past trips yet.</Text>
          ) : (
            recentTrips.map((trip) => (
              <Pressable
                key={trip.id}
                onPress={() =>
                  router.push(`/(patient)/tracking?requestId=${trip.id}` as Href)
                }
                className="rounded-xl bg-slate-50 border border-slate-200 px-3 py-2.5 flex-row items-center justify-between active:bg-slate-100"
              >
                <View className="flex-1 pr-2">
                  <Text className="text-xs font-bold text-slate-800 uppercase">
                    {trip.emergency_type} • {trip.status.replace('_', ' ')}
                  </Text>
                  <Text className="text-[11px] text-slate-500 mt-0.5">
                    {trip.hospital_name ?? `${trip.pickup_lat.toFixed(3)}, ${trip.pickup_lng.toFixed(3)}`}
                  </Text>
                </View>
                <Text className="text-[10px] font-semibold text-info">
                  {new Date(trip.requested_at).toLocaleDateString()} ›
                </Text>
              </Pressable>
            ))
          )}
        </View>

        <Pressable
          onPress={() => void handleSignOut()}
          disabled={signingOut}
          className="min-h-[48px] rounded-2xl bg-rose-50 border border-rose-200 items-center justify-center"
        >
          <Text className="text-sm font-bold text-emergencyDark">
            {signingOut ? 'Signing out...' : 'Sign Out'}
          </Text>
        </Pressable>
      </ScrollView>

      {/* Bottom Navigation (Icon-Only) */}
      <View className="flex-row bg-bgSurface border-t border-slate-200 px-4 py-2">
        <Pressable
          accessibilityLabel="Home"
          onPress={() => router.replace('/(patient)' as Href)}
          className="flex-1 min-h-[44px] items-center justify-center"
        >
          <Text className="text-xl text-slate-400">⌂</Text>
        </Pressable>
        <Pressable
          accessibilityLabel="Profile"
          className="flex-1 min-h-[44px] items-center justify-center"
        >
          <Text className="text-lg text-emergency">👤</Text>
        </Pressable>
      </View>
    </SafeAreaView>
  );
}
