import { type Href, useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { RoleHeaderBar } from '@/components/RoleHeaderBar';
import { useAuthStore } from '@/stores/authStore';

export default function PatientProfileScreen() {
  const router = useRouter();
  const user = useAuthStore((s) => s.user);
  const profile = useAuthStore((s) => s.profile);
  const signOut = useAuthStore((s) => s.signOut);
  const [signingOut, setSigningOut] = useState(false);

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
            {profile?.full_name ?? 'ResQNow Patient'}
          </Text>
          <Text className="text-sm text-slate-500 mt-0.5">
            {user?.email ?? 'Verified Patient'}
          </Text>
        </View>

        <View className="bg-bgSurface rounded-3xl p-5 border border-slate-200 gap-3">
          <Text className="text-xs font-semibold uppercase tracking-wider text-slate-500">
            Account Details
          </Text>
          <View className="flex-row justify-between py-2 border-b border-slate-100">
            <Text className="text-xs text-slate-500">Full Name</Text>
            <Text className="text-xs font-semibold text-slate-900">
              {profile?.full_name ?? 'Not set'}
            </Text>
          </View>
          <View className="flex-row justify-between py-2 border-b border-slate-100">
            <Text className="text-xs text-slate-500">Mobile Number</Text>
            <Text className="text-xs font-semibold text-slate-900">
              {profile?.phone ?? 'Not set'}
            </Text>
          </View>
          <View className="flex-row justify-between py-2">
            <Text className="text-xs text-slate-500">Role</Text>
            <Text className="text-xs font-semibold text-slate-900 uppercase">
              {profile?.role ?? 'patient'}
            </Text>
          </View>

          <Pressable
            onPress={() => router.push('/(patient)/edit-profile' as Href)}
            className="min-h-[48px] rounded-2xl bg-slate-900 items-center justify-center mt-2"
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
