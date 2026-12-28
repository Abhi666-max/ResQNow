import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Alert, Image, Modal, Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { supabase } from '@/services/supabase';
import { useAuthStore } from '@/stores/authStore';

export default function AdminProfileScreen() {
  const router = useRouter();
  const user = useAuthStore((s) => s.user);
  const profile = useAuthStore((s) => s.profile);
  const setProfile = useAuthStore((s) => s.setProfile);
  const signOut = useAuthStore((s) => s.signOut);
  const [signingOut, setSigningOut] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [editName, setEditName] = useState(profile?.full_name ?? '');
  const [editPhone, setEditPhone] = useState(profile?.phone ?? '');
  const [saving, setSaving] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);

  const handleSaveProfile = async () => {
    if (!user?.id || !editName.trim() || saving) return;
    setSaving(true);
    setEditError(null);
    try {
      const { error } = await supabase
        .from('profiles')
        .update({
          full_name: editName.trim(),
          phone: editPhone.trim() || null,
        })
        .eq('id', user.id);
      if (error) throw new Error(error.message);
      if (profile) {
        setProfile({
          ...profile,
          full_name: editName.trim(),
          phone: editPhone.trim() || null,
        });
      }
      setEditOpen(false);
    } catch (err) {
      setEditError(err instanceof Error ? err.message : 'Unable to update profile.');
    } finally {
      setSaving(false);
    }
  };

  const isAdminRole = profile?.role === 'admin';

  const handleSignOut = () => {
    if (signingOut) return;
    if (Platform.OS === 'web') {
      const confirmed =
        typeof window !== 'undefined'
          ? window.confirm('Are you sure you want to sign out of your administrator account?')
          : true;
      if (!confirmed) return;
      setSigningOut(true);
      void signOut()
        .then(() => {
          router.replace('/(auth)/welcome');
        })
        .finally(() => setSigningOut(false));
      return;
    }
    Alert.alert('Sign Out', 'Are you sure you want to sign out of your administrator account?', [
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
    <SafeAreaView className="flex-1 bg-[#F8FAFC]">
      <View className="flex-row items-center justify-between px-4 py-3 bg-white border-b border-[#E2E8F0]">
        <Pressable onPress={() => router.back()} className="min-h-[38px] px-2 justify-center">
          <Text className="text-sm font-semibold text-emerald-700">← Back</Text>
        </Pressable>
        <View className="items-center">
          <Text className="text-base font-heading font-bold text-[#172033]">
            System Administration
          </Text>
          <Text className="text-[11px] text-[#64748B]">
            Administrator account &amp; platform access
          </Text>
        </View>
        <View className="w-12" />
      </View>

      <ScrollView
        contentContainerStyle={{ padding: 16, gap: 16, maxWidth: 640, width: '100%', alignSelf: 'center' }}
      >
        {/* Administrator Identity Card */}
        <View className="bg-white rounded-2xl p-5 border border-[#E2E8F0] flex-row items-center gap-4">
          <Image
            source={require('../../../assets/images/admin-avatar.jpg')}
            style={{ width: 56, height: 56, borderRadius: 16 }}
            className="w-14 h-14 rounded-2xl border border-emerald-200"
            resizeMode="cover"
          />
          <View className="flex-1">
            <View className="flex-row items-center gap-2 flex-wrap">
              {profile?.full_name ? (
                <Text className="text-base font-heading font-bold text-[#172033]">
                  {profile.full_name}
                </Text>
              ) : null}
              {isAdminRole ? (
                <View className="px-2.5 py-0.5 rounded-full bg-emerald-50 border border-emerald-200">
                  <Text className="text-[10px] font-bold uppercase tracking-wider text-emerald-800">
                    ADMINISTRATOR
                  </Text>
                </View>
              ) : null}
            </View>
            <Text className="text-xs font-semibold text-emerald-700 mt-0.5">
              System Administrator
            </Text>
            {user?.email ? (
              <Text className="text-xs text-[#475569] mt-0.5">{user.email}</Text>
            ) : null}
          </View>
        </View>

        {/* Administrator Identity */}
        <View className="bg-white rounded-2xl p-5 border border-[#E2E8F0] gap-1">
          <View className="flex-row items-center justify-between mb-2">
            <Text className="text-xs font-bold uppercase tracking-wider text-[#64748B]">
              Administrator Identity
            </Text>
            <Pressable
              onPress={() => {
                setEditName(profile?.full_name ?? '');
                setEditPhone(profile?.phone ?? '');
                setEditError(null);
                setEditOpen(true);
              }}
              className="px-3 py-1 rounded-lg bg-emerald-50 border border-emerald-200"
            >
              <Text className="text-[11px] font-bold text-emerald-700">Edit Profile</Text>
            </Pressable>
          </View>
          <View className="flex-row justify-between py-2.5 border-b border-[#E2E8F0]">
            <Text className="text-xs text-[#475569]">Administrator Name</Text>
            <Text className="text-xs font-semibold text-[#172033]">
              {profile?.full_name || 'Not set'}
            </Text>
          </View>
          <View className="flex-row justify-between py-2.5 border-b border-[#E2E8F0]">
            <Text className="text-xs text-[#475569]">Official Account Email</Text>
            <Text className="text-xs font-semibold text-[#172033]">
              {user?.email || 'Not set'}
            </Text>
          </View>
          <View className="flex-row justify-between py-2.5 border-b border-[#E2E8F0]">
            <Text className="text-xs text-[#475569]">Administrative Role</Text>
            <Text className="text-xs font-bold text-[#172033]">
              {isAdminRole ? 'ADMINISTRATOR' : profile?.role ?? 'Unknown'}
            </Text>
          </View>
          {user?.id ? (
            <View className="flex-row justify-between py-2.5">
              <Text className="text-xs text-[#475569]">Account ID</Text>
              <Text className="text-xs font-mono text-[#64748B]">
                {user.id.slice(0, 8)}...{user.id.slice(-4)}
              </Text>
            </View>
          ) : null}
        </View>

        {/* Security & Session */}
        <View className="bg-white rounded-2xl p-5 border border-[#E2E8F0] gap-3">
          <Text className="text-xs font-bold uppercase tracking-wider text-[#64748B]">
            Security &amp; Session
          </Text>
          <Pressable
            onPress={handleSignOut}
            disabled={signingOut}
            className="min-h-[46px] rounded-xl bg-rose-50 border border-rose-200 items-center justify-center active:bg-rose-100"
          >
            <Text className="text-sm font-bold text-emergencyDark">
              {signingOut ? 'Signing out...' : 'Sign Out'}
            </Text>
          </Pressable>
        </View>
      </ScrollView>

      <Modal visible={editOpen} transparent animationType="fade" onRequestClose={() => setEditOpen(false)}>
        <View className="flex-1 bg-black/50 justify-center p-5">
          <View className="bg-white rounded-2xl p-5 border border-[#E2E8F0] gap-3">
            <Text className="text-base font-heading font-bold text-[#172033]">
              Edit Administrator Profile
            </Text>
            {editError ? (
              <Text className="text-xs font-medium text-emergencyDark">{editError}</Text>
            ) : null}
            <View>
              <Text className="text-xs font-semibold text-[#475569] mb-1">Full Name</Text>
              <TextInput
                value={editName}
                onChangeText={setEditName}
                placeholder="Administrator Name"
                placeholderTextColor="#94A3B8"
                className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2.5 text-sm text-[#172033]"
              />
            </View>
            <View>
              <Text className="text-xs font-semibold text-[#475569] mb-1">Phone</Text>
              <TextInput
                value={editPhone}
                onChangeText={setEditPhone}
                keyboardType="phone-pad"
                placeholder="Phone number"
                placeholderTextColor="#94A3B8"
                className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2.5 text-sm text-[#172033]"
              />
            </View>
            <View className="flex-row gap-3 mt-1">
              <Pressable
                onPress={() => setEditOpen(false)}
                className="flex-1 min-h-[44px] rounded-xl bg-slate-100 border border-[#E2E8F0] items-center justify-center"
              >
                <Text className="text-sm font-semibold text-[#475569]">Cancel</Text>
              </Pressable>
              <Pressable
                onPress={() => void handleSaveProfile()}
                disabled={saving}
                className="flex-1 min-h-[44px] rounded-xl bg-emerald-600 items-center justify-center"
              >
                <Text className="text-sm font-bold text-white">
                  {saving ? 'Saving...' : 'Save'}
                </Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}
