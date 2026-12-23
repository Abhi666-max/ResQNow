import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Alert, Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAuthStore } from '@/stores/authStore';

export default function AdminProfileScreen() {
  const router = useRouter();
  const user = useAuthStore((s) => s.user);
  const profile = useAuthStore((s) => s.profile);
  const signOut = useAuthStore((s) => s.signOut);
  const [signingOut, setSigningOut] = useState(false);

  const initial = (profile?.full_name?.trim()?.[0] ?? user?.email?.[0] ?? 'A').toUpperCase();

  const handleSignOut = () => {
    if (signingOut) return;
    Alert.alert('Sign Out', 'Are you sure you want to sign out of the Admin Console?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Sign Out',
        style: 'destructive',
        onPress: () => {
          setSigningOut(true);
          void signOut().finally(() => setSigningOut(false));
        },
      },
    ]);
  };

  return (
    <SafeAreaView className="flex-1 bg-bgPrimary">
      <View className="flex-row items-center justify-between px-4 py-3.5 bg-slate-900 border-b border-slate-800">
        <Pressable onPress={() => router.back()} className="min-h-[38px] px-2 justify-center">
          <Text className="text-sm font-semibold text-blue-300">← Back</Text>
        </Pressable>
        <Text className="text-base font-bold text-white">Admin Profile</Text>
        <View className="w-12" />
      </View>

      <ScrollView contentContainerStyle={{ padding: 16, gap: 16 }}>
        <View className="bg-bgSurface rounded-3xl p-6 border border-slate-200 items-center">
          <View className="w-16 h-16 rounded-full bg-slate-900 items-center justify-center mb-3">
            <Text className="text-xl font-extrabold text-white">{initial}</Text>
          </View>
          {profile?.full_name ? (
            <Text className="text-xl font-bold text-slate-900">{profile.full_name}</Text>
          ) : null}
          {user?.email ? (
            <Text className="text-sm text-slate-500 mt-0.5">{user.email}</Text>
          ) : null}
          <View className="mt-3 px-3 py-1 rounded-full bg-blue-50 border border-blue-200">
            <Text className="text-[11px] font-bold uppercase tracking-wider text-info">
              {profile?.role ?? 'admin'}
            </Text>
          </View>
        </View>

        <View className="bg-bgSurface rounded-3xl p-5 border border-slate-200 gap-3">
          <Text className="text-xs font-semibold uppercase tracking-wider text-slate-500">
            Account Information
          </Text>
          <View className="flex-row justify-between py-2 border-b border-slate-100">
            <Text className="text-xs text-slate-500">Name</Text>
            <Text className="text-xs font-semibold text-slate-900">
              {profile?.full_name || 'Not set'}
            </Text>
          </View>
          <View className="flex-row justify-between py-2 border-b border-slate-100">
            <Text className="text-xs text-slate-500">Email</Text>
            <Text className="text-xs font-semibold text-slate-900">
              {user?.email || 'Not set'}
            </Text>
          </View>
          <View className="flex-row justify-between py-2">
            <Text className="text-xs text-slate-500">Access Role</Text>
            <Text className="text-xs font-bold uppercase text-slate-900">
              {profile?.role ?? 'admin'}
            </Text>
          </View>
        </View>

        <Pressable
          onPress={handleSignOut}
          disabled={signingOut}
          className="min-h-[48px] rounded-2xl bg-rose-50 border border-rose-200 items-center justify-center mb-4"
        >
          <Text className="text-sm font-bold text-emergencyDark">
            {signingOut ? 'Signing out...' : 'Sign Out'}
          </Text>
        </Pressable>
      </ScrollView>
    </SafeAreaView>
  );
}
