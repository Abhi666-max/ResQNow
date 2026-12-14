import { useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { RoleHeaderBar } from '@/components/RoleHeaderBar';
import { useAuthStore } from '@/stores/authStore';

export default function PatientHomeScreen() {
  const profile = useAuthStore((s) => s.profile);
  const user = useAuthStore((s) => s.user);
  const signOut = useAuthStore((s) => s.signOut);
  const [signingOut, setSigningOut] = useState(false);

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
        <View className="bg-bgSurface rounded-3xl p-5 border border-slate-200">
          <Text className="text-xs font-semibold uppercase tracking-wider text-slate-500">
            Welcome Back
          </Text>
          <Text className="text-2xl font-bold text-slate-900 mt-1">
            {profile?.full_name ?? 'ResQNow Patient'}
          </Text>
          <Text className="text-sm text-slate-600 mt-1">
            {user?.email ?? 'Verified Patient Account'}
          </Text>
          {profile?.phone ? (
            <Text className="text-sm text-slate-500 mt-0.5">{profile.phone}</Text>
          ) : null}
        </View>

        <View className="bg-rose-50 rounded-3xl p-5 border border-rose-200">
          <View className="flex-row items-center justify-between mb-2">
            <Text className="text-lg font-bold text-slate-900">
              One-Tap Emergency SOS
            </Text>
            <View className="px-2.5 py-1 rounded-full bg-rose-100">
              <Text className="text-[11px] font-semibold text-emergencyDark">
                PHASE 3
              </Text>
            </View>
          </View>
          <Text className="text-sm text-slate-700 leading-5">
            Live GPS lock, nearby ambulance availability, and atomic one-tap dispatch will be enabled here in Phase 3.
          </Text>
          <View className="min-h-[52px] rounded-2xl bg-slate-200 items-center justify-center mt-4">
            <Text className="text-base font-bold text-slate-500">
              SOS Dispatch (Coming in Phase 3)
            </Text>
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}
