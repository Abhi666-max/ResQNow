import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native';
import { AuthTextField } from '@/components/AuthTextField';
import { updateMyProfile } from '@/services/auth';
import { useAuthStore } from '@/stores/authStore';
import { formatAuthError, validateFullName } from '@/utils/validation';

interface EditProfileModalProps {
  visible: boolean;
  onClose: () => void;
}

export function EditProfileModal({ visible, onClose }: EditProfileModalProps) {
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
    if (visible) {
      setFullName(profile?.full_name ?? '');
      const raw = (profile?.phone ?? '').replace(/\D/g, '');
      const tenDigits = raw.startsWith('91') && raw.length > 10 ? raw.slice(-10) : raw.slice(0, 10);
      setPhone(tenDigits);
      setNameError(null);
      setPhoneError(null);
      setFormError(null);
      setSavedMessage(null);
    }
  }, [visible, profile]);

  const handlePhoneChange = (text: string) => {
    const digits = text.replace(/\D/g, '').slice(0, 10);
    setPhone(digits);
    if (phoneError) setPhoneError(null);
  };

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
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={saving ? undefined : onClose}
    >
      <KeyboardAvoidingView
        className="flex-1 bg-black/50 justify-end"
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <View className="bg-bgSurface rounded-t-3xl p-6 border-t border-slate-200">
          <ScrollView keyboardShouldPersistTaps="handled">
            <View className="flex-row items-center justify-between mb-4">
              <Text className="text-xl font-bold text-slate-900">Edit Profile</Text>
              <Pressable
                onPress={onClose}
                disabled={saving}
                className="min-h-[48px] px-3 justify-center"
              >
                <Text className="text-sm font-semibold text-slate-600">Close</Text>
              </Pressable>
            </View>

            {formError ? (
              <View className="bg-rose-50 border border-rose-200 rounded-2xl p-3.5 mb-4">
                <Text className="text-sm text-emergencyDark">{formError}</Text>
              </View>
            ) : null}

            {savedMessage ? (
              <View className="bg-emerald-50 border border-emerald-200 rounded-2xl p-3.5 mb-4">
                <Text className="text-sm font-medium text-emerald-900">{savedMessage}</Text>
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
              autoComplete="name"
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
                  onChangeText={handlePhoneChange}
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

            <View className="flex-row gap-3 mt-2">
              <Pressable
                onPress={onClose}
                disabled={saving}
                className="flex-1 min-h-[50px] rounded-2xl bg-slate-100 items-center justify-center active:bg-slate-200"
              >
                <Text className="text-base font-semibold text-slate-800">Cancel</Text>
              </Pressable>

              <Pressable
                onPress={handleSave}
                disabled={saving}
                className={`flex-1 min-h-[50px] rounded-2xl items-center justify-center ${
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
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}
