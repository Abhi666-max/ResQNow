import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { EditProfileModal } from '@/components/EditProfileModal';
import { type DriverAmbulanceRow, fetchDriverAmbulance } from '@/services/driver';
import { useAuthStore } from '@/stores/authStore';

export default function DriverProfileScreen() {
  const router = useRouter();
  const user = useAuthStore((s) => s.user);
  const profile = useAuthStore((s) => s.profile);
  const signOut = useAuthStore((s) => s.signOut);

  const [ambulance, setAmbulance] = useState<DriverAmbulanceRow | null>(null);
  const [loading, setLoading] = useState(true);
  const [editVisible, setEditVisible] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  useEffect(() => {
    if (!user?.id) return;
    void fetchDriverAmbulance(user.id)
      .then(setAmbulance)
      .finally(() => setLoading(false));
  }, [user?.id]);

  const initials = (profile?.full_name ?? user?.email ?? 'D')
    .split(' ')
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  const completedFields = [
    Boolean(profile?.full_name),
    Boolean(profile?.phone),
    Boolean(user?.email),
    Boolean(ambulance?.vehicle_number),
  ].filter(Boolean).length;
  const completionPct = Math.round((completedFields / 4) * 100);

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
      <View className="flex-row items-center justify-between px-4 py-3 bg-bgSurface border-b border-slate-200">
        <Pressable onPress={() => router.back()} className="min-h-[40px] px-2 justify-center">
          <Text className="text-sm font-semibold text-info">← Back</Text>
        </Pressable>
        <Text className="text-base font-bold text-slate-900">Driver Profile</Text>
        <View className="w-12" />
      </View>

      <ScrollView contentContainerStyle={{ padding: 16, gap: 16 }}>
        <View className="bg-bgSurface rounded-3xl p-6 border border-slate-200 items-center">
          <View className="w-16 h-16 rounded-full bg-slate-900 items-center justify-center mb-3">
            <Text className="text-xl font-extrabold text-white">{initials}</Text>
          </View>
          <Text className="text-xl font-bold text-slate-900">
            {profile?.full_name ?? 'ResQNow Driver'}
          </Text>
          <Text className="text-sm text-slate-500 mt-0.5">
            {user?.email ?? 'Verified Driver'}
          </Text>
          <View className="mt-3 px-3 py-1 rounded-full bg-slate-100">
            <Text className="text-xs font-semibold text-slate-700">
              Profile Completion: {completionPct}%
            </Text>
          </View>
        </View>

        <View className="bg-bgSurface rounded-3xl p-5 border border-slate-200 gap-2.5">
          <Text className="text-xs font-semibold uppercase tracking-wider text-slate-500">
            Account & Vehicle
          </Text>
          {loading ? (
            <ActivityIndicator color="#0F172A" />
          ) : (
            <>
              <View className="flex-row justify-between py-1.5 border-b border-slate-100">
                <Text className="text-xs text-slate-500">Phone</Text>
                <Text className="text-xs font-semibold text-slate-900">
                  {profile?.phone ?? 'Not set'}
                </Text>
              </View>
              <View className="flex-row justify-between py-1.5 border-b border-slate-100">
                <Text className="text-xs text-slate-500">Assigned Vehicle</Text>
                <Text className="text-xs font-semibold text-slate-900">
                  {ambulance ? `${ambulance.vehicle_number} (${ambulance.vehicle_type})` : 'Unassigned'}
                </Text>
              </View>
              <View className="flex-row justify-between py-1.5">
                <Text className="text-xs text-slate-500">Account Status</Text>
                <Text className="text-xs font-semibold text-slate-900 uppercase">
                  {ambulance?.is_active ? 'Active' : 'Inactive / Unlinked'}
                </Text>
              </View>
            </>
          )}
          <Pressable
            onPress={() => setEditVisible(true)}
            className="min-h-[46px] rounded-2xl bg-slate-900 items-center justify-center mt-2"
          >
            <Text className="text-sm font-bold text-white">Edit Profile</Text>
          </Pressable>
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

      <EditProfileModal visible={editVisible} onClose={() => setEditVisible(false)} />
    </SafeAreaView>
  );
}
