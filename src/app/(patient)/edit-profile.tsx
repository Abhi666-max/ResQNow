import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AuthTextField } from '@/components/AuthTextField';
import { updateMyProfile } from '@/services/auth';
import { useAuthStore } from '@/stores/authStore';
import { formatAuthError, validateFullName } from '@/utils/validation';

export default function PatientEditProfileScreen() {
  const router = useRouter();
  const user = useAuthStore((s) => s.user);
  const profile = useAuthStore((s) => s.profile);
  const setProfile = useAuthStore((s) => s.setProfile);

  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [nameError, setNameError] = useState<string | null>(null);
  const [phoneError, setPhoneError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [savedMessage, setSavedMessage] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setFullName(profile?.full_name ?? '');
    const raw = (profile?.phone ?? '').replace(/\D/g, '');
    const tenDigits = raw.startsWith('91') && raw.length > 10 ? raw.slice(-10) : raw.slice(0, 10);
    setPhone(tenDigits);
  }, [profile]);

  const handleSave = async () => {
    if (saving || !user?.id) return;
    const nErr = validateFullName(fullName);
    const pErr =
      phone.length !== 10 ? 'Enter a valid 10-digit Indian mobile number.' : null;
    setNameError(nErr);
    setPhoneError(pErr);
    setFormError(null);
    setSavedMessage(null);
    if (nErr || pErr) return;

    setSaving(true);
    try {
      const updated = await updateMyProfile(user.id, fullName, `+91${phone}`);
      setProfile(updated);
      setSavedMessage('Profile updated successfully.');
    } catch (err) {
      setFormError(formatAuthError(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <SafeAreaView className="flex-1 bg-bgPrimary">
      <KeyboardAvoidingView
        className="flex-1"
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <View className="flex-row items-center justify-between px-4 py-3 bg-bgSurface border-b border-slate-200">
          <Pressable onPress={() => router.back()} className="min-h-[40px] px-2 justify-center">
            <Text className="text-sm font-semibold text-info">Back</Text>
          </Pressable>
          <Text className="text-base font-bold text-slate-900">Edit Details</Text>
          <View className="w-12" />
        </View>

        <ScrollView
          contentContainerStyle={{ padding: 16, gap: 12 }}
          keyboardShouldPersistTaps="handled"
        >
          <View className="bg-bgSurface rounded-3xl p-5 border border-slate-200">
            {formError ? (
              <View className="bg-rose-50 border border-rose-200 rounded-2xl p-3 mb-4">
                <Text className="text-xs text-emergencyDark">{formError}</Text>
              </View>
            ) : null}
            {savedMessage ? (
              <View className="bg-emerald-50 border border-emerald-200 rounded-2xl p-3 mb-4">
                <Text className="text-xs font-medium text-emerald-900">{savedMessage}</Text>
              </View>
            ) : null}

            <AuthTextField
              label="Full Name"
              value={fullName}
              onChangeText={(t) => {
                setFullName(t);
                if (nameError) setNameError(null);
              }}
              placeholder="Aarav Sharma"
              error={nameError}
              editable={!saving}
            />

            <View className="mb-4">
              <Text className="text-sm font-semibold text-slate-800 mb-1.5">
                Mobile Number
              </Text>
              <View
                className={`flex-row items-center bg-bgSurface border rounded-2xl px-4 min-h-[52px] ${
                  phoneError ? 'border-emergency' : 'border-slate-300'
                }`}
              >
                <View className="pr-3 mr-3 border-r border-slate-200">
                  <Text className="text-base font-bold text-slate-700">+91</Text>
                </View>
                <TextInput
                  className="flex-1 text-base text-slate-900 py-3"
                  value={phone}
                  onChangeText={(t) => {
                    setPhone(t.replace(/\D/g, '').slice(0, 10));
                    if (phoneError) setPhoneError(null);
                  }}
                  placeholder="9876543210"
                  placeholderTextColor="#94A3B8"
                  keyboardType="number-pad"
                  maxLength={10}
                  editable={!saving}
                />
              </View>
              {phoneError ? (
                <Text className="text-xs text-emergency mt-1.5">{phoneError}</Text>
              ) : null}
            </View>

            <Pressable
              onPress={() => void handleSave()}
              disabled={saving}
              className={`min-h-[50px] rounded-2xl items-center justify-center ${
                saving ? 'bg-rose-400' : 'bg-emergency active:bg-emergencyDark'
              }`}
            >
              {saving ? (
                <ActivityIndicator color="#FFFFFF" />
              ) : (
                <Text className="text-base font-bold text-white">Save Changes</Text>
              )}
            </Pressable>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
