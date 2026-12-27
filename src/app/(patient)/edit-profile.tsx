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
import { updateMyMedicalProfile } from '@/services/auth';
import { useAuthStore } from '@/stores/authStore';
import { formatAuthError, validateFullName } from '@/utils/validation';

const BLOOD_GROUPS = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-', 'Unknown'] as const;

export default function PatientEditProfileScreen() {
  const router = useRouter();
  const user = useAuthStore((s) => s.user);
  const profile = useAuthStore((s) => s.profile);
  const setProfile = useAuthStore((s) => s.setProfile);

  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [bloodGroup, setBloodGroup] = useState<string | null>(null);
  const [allergies, setAllergies] = useState('');
  const [conditions, setConditions] = useState('');
  const [medications, setMedications] = useState('');
  const [emergencyName, setEmergencyName] = useState('');
  const [emergencyPhone, setEmergencyPhone] = useState('');
  const [heightCm, setHeightCm] = useState('');
  const [weightKg, setWeightKg] = useState('');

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
    setBloodGroup(profile?.blood_group ?? null);
    setAllergies(profile?.allergies ?? '');
    setConditions(profile?.medical_conditions ?? '');
    setMedications(profile?.current_medications ?? '');
    setEmergencyName(profile?.emergency_contact_name ?? '');
    setEmergencyPhone(profile?.emergency_contact_phone ?? '');
    setHeightCm(profile?.height_cm ? String(profile.height_cm) : '');
    setWeightKg(profile?.weight_kg ? String(profile.weight_kg) : '');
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

    const parsedHeight = heightCm.trim() ? Number.parseInt(heightCm.trim(), 10) : null;
    if (parsedHeight !== null && (Number.isNaN(parsedHeight) || parsedHeight < 30 || parsedHeight > 260)) {
      setFormError('Height must be between 30 and 260 cm.');
      return;
    }

    const parsedWeight = weightKg.trim() ? Number.parseFloat(weightKg.trim()) : null;
    if (parsedWeight !== null && (Number.isNaN(parsedWeight) || parsedWeight < 2 || parsedWeight > 400)) {
      setFormError('Weight must be between 2 and 400 kg.');
      return;
    }

    setSaving(true);
    try {
      const updated = await updateMyMedicalProfile(user.id, {
        full_name: fullName,
        phone: `+91${phone}`,
        blood_group: bloodGroup,
        allergies: allergies || null,
        medical_conditions: conditions || null,
        current_medications: medications || null,
        emergency_contact_name: emergencyName || null,
        emergency_contact_phone: emergencyPhone || null,
        height_cm: parsedHeight,
        weight_kg: parsedWeight,
      });
      setProfile(updated);
      setSavedMessage('Profile and medical details saved.');
    } catch (err) {
      setFormError(formatAuthError(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <SafeAreaView className="flex-1 bg-slate-50">
      <KeyboardAvoidingView
        className="flex-1"
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <View className="flex-row items-center justify-between px-4 py-3 bg-white border-b border-slate-200">
          <Pressable onPress={() => router.back()} className="min-h-[40px] px-2 justify-center">
            <Text className="text-sm font-semibold text-indigo-400">← Back</Text>
          </Pressable>
          <Text className="text-base font-heading font-bold text-slate-900">Edit Profile & Medical</Text>
          <View className="w-12" />
        </View>

        <ScrollView
          contentContainerStyle={{ padding: 16, gap: 14 }}
          keyboardShouldPersistTaps="handled"
        >
          {formError ? (
            <View className="bg-rose-50 border border-rose-200 rounded-2xl p-3">
              <Text className="text-xs text-emergencyDark">{formError}</Text>
            </View>
          ) : null}
          {savedMessage ? (
            <View className="bg-emerald-50 border border-emerald-200 rounded-2xl p-3">
              <Text className="text-xs font-medium text-emerald-900">{savedMessage}</Text>
            </View>
          ) : null}

          <View className="bg-white rounded-3xl p-5 border border-slate-200 gap-3">
            <Text className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Basic Information
            </Text>

            <AuthTextField
              label="Full Name"
              value={fullName}
              onChangeText={(t) => {
                setFullName(t);
                if (nameError) setNameError(null);
              }}
              placeholder="Aarav Sharma"
              error={nameError}
            />

            <View>
              <Text className="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-1.5">
                Mobile Number
              </Text>
              <View className="flex-row items-center rounded-2xl border border-slate-300 bg-slate-50 px-3 min-h-[48px]">
                <Text className="text-sm font-bold text-slate-700 mr-2">+91</Text>
                <TextInput
                  value={phone}
                  onChangeText={(t) => {
                    setPhone(t.replace(/\D/g, '').slice(0, 10));
                    if (phoneError) setPhoneError(null);
                  }}
                  keyboardType="phone-pad"
                  maxLength={10}
                  placeholder="9876543210"
                  placeholderTextColor="#94A3B8"
                  className="flex-1 text-sm text-slate-900"
                />
              </View>
              {phoneError ? (
                <Text className="text-xs text-emergencyDark mt-1">{phoneError}</Text>
              ) : null}
            </View>
          </View>

          <View className="bg-white rounded-3xl p-5 border border-slate-200 gap-3">
            <Text className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Medical Information (Private)
            </Text>

            <View>
              <Text className="text-xs font-semibold text-slate-600 mb-2">Blood Group</Text>
              <View className="flex-row flex-wrap gap-2">
                {BLOOD_GROUPS.map((bg) => {
                  const selected = bloodGroup === bg;
                  return (
                    <Pressable
                      key={bg}
                      onPress={() => setBloodGroup(bg)}
                      className={`px-3 py-1.5 rounded-full border ${
                        selected
                          ? 'bg-emergency border-emergency'
                          : 'bg-slate-100 border-slate-200'
                      }`}
                    >
                      <Text
                        className={`text-xs font-bold ${
                          selected ? 'text-white' : 'text-slate-700'
                        }`}
                      >
                        {bg}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>

            <AuthTextField
              label="Known Allergies (optional)"
              value={allergies}
              onChangeText={setAllergies}
              placeholder="e.g. Penicillin, Peanuts"
            />

            <AuthTextField
              label="Existing Medical Conditions (optional)"
              value={conditions}
              onChangeText={setConditions}
              placeholder="e.g. Asthma, Diabetes"
            />

            <AuthTextField
              label="Current Medications (optional)"
              value={medications}
              onChangeText={setMedications}
              placeholder="e.g. Inhaler, Metformin"
            />

            <View className="flex-row gap-3">
              <View className="flex-1">
                <AuthTextField
                  label="Height (cm, opt.)"
                  value={heightCm}
                  onChangeText={(t) => setHeightCm(t.replace(/\D/g, '').slice(0, 3))}
                  keyboardType="numeric"
                  placeholder="170"
                />
              </View>
              <View className="flex-1">
                <AuthTextField
                  label="Weight (kg, opt.)"
                  value={weightKg}
                  onChangeText={(t) => setWeightKg(t.replace(/[^0-9.]/g, '').slice(0, 5))}
                  keyboardType="numeric"
                  placeholder="68"
                />
              </View>
            </View>
          </View>

          <View className="bg-white rounded-3xl p-5 border border-slate-200 gap-3">
            <Text className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Emergency Contact (Optional)
            </Text>
            <AuthTextField
              label="Contact Name"
              value={emergencyName}
              onChangeText={setEmergencyName}
              placeholder="Parent / Spouse / Guardian"
            />
            <AuthTextField
              label="Contact Phone"
              value={emergencyPhone}
              onChangeText={(t) => setEmergencyPhone(t.replace(/[^0-9+]/g, '').slice(0, 15))}
              keyboardType="phone-pad"
              placeholder="+919876543210"
            />
          </View>

          <Pressable
            onPress={() => void handleSave()}
            disabled={saving}
            className="min-h-[52px] rounded-2xl bg-info items-center justify-center mb-4 shadow-lg"
          >
            {saving ? (
              <ActivityIndicator color="#FFFFFF" />
            ) : (
              <Text className="text-sm font-bold text-white">Save Profile</Text>
            )}
          </Pressable>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
