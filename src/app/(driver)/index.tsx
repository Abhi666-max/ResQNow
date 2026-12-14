import { useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { RoleHeaderBar } from '@/components/RoleHeaderBar';
import { useAuthStore } from '@/stores/authStore';

export default function DriverHomeScreen() {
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
        role="driver"
        dark
        onSignOut={handleSignOut}
        isSigningOut={signingOut}
      />

      <ScrollView contentContainerStyle={{ padding: 16, gap: 16 }}>
        <View className="bg-bgSurface rounded-3xl p-5 border border-slate-200">
          <Text className="text-xs font-semibold uppercase tracking-wider text-slate-500">
            Driver Console
          </Text>
          <Text className="text-2xl font-bold text-slate-900 mt-1">
            {profile?.full_name ?? 'ResQNow Driver'}
          </Text>
          <Text className="text-sm text-slate-600 mt-1">
            {user?.email ?? 'Verified Driver Account'}
          </Text>
          {profile?.phone ? (
            <Text className="text-sm text-slate-500 mt-0.5">{profile.phone}</Text>
          ) : null}
        </View>

        <View className="bg-bgSurface rounded-3xl p-5 border border-slate-200">
          <View className="flex-row items-center justify-between mb-2">
            <Text className="text-lg font-bold text-slate-900">
              Driver Operations
            </Text>
            <View className="px-2.5 py-1 rounded-full bg-slate-100">
              <Text className="text-[11px] font-semibold text-slate-700">
                PHASE 4
              </Text>
            </View>
          </View>
          <Text className="text-sm text-slate-600 leading-5">
            Online/offline availability toggle, live GPS broadcasting, incoming dispatch alerts, and trip state progression will be enabled in Phase 4.
          </Text>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}
