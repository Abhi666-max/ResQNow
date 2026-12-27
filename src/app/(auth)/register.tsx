import { Link, useRouter } from 'expo-router';
import { useState } from 'react';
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
import { signUpPatient } from '@/services/auth';
import { isSupabaseConfigured } from '@/services/supabase';
import { useAuthStore } from '@/stores/authStore';
import {
  formatAuthError,
  validateEmail,
  validateFullName,
  validatePassword,
  validatePhone,
} from '@/utils/validation';

export default function RegisterScreen() {
  const router = useRouter();
  const refreshRoleAndProfile = useAuthStore((s) => s.refreshRoleAndProfile);

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  const [errors, setErrors] = useState<Record<string, string | null>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [confirmationMessage, setConfirmationMessage] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleRegister = async () => {
    if (submitting) return;

    const nextErrors: Record<string, string | null> = {
      fullName: validateFullName(fullName),
      email: validateEmail(email),
      phone: phone.length !== 10 ? 'Enter a valid 10-digit Indian mobile number.' : null,
      password: validatePassword(password),
      confirmPassword:
        confirmPassword !== password ? 'Passwords do not match.' : null,
    };

    setErrors(nextErrors);
    setFormError(null);
    setConfirmationMessage(null);

    if (Object.values(nextErrors).some(Boolean)) return;

    if (!isSupabaseConfigured) {
      setFormError('Supabase environment is not configured.');
      return;
    }

    setSubmitting(true);
    try {
      const result = await signUpPatient({
        fullName,
        email,
        phone: `+91${phone}`,
        password,
      });

      if (result.requiresEmailConfirmation || !result.session) {
        setConfirmationMessage(
          'Account created! Please check your email to confirm your address, then sign in.'
        );
      } else {
        await refreshRoleAndProfile(result.session);
      }
    } catch (err) {
      setFormError(formatAuthError(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <SafeAreaView className="flex-1 bg-bgPrimary">
      <KeyboardAvoidingView
        className="flex-1"
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <ScrollView
          contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', padding: 20 }}
          keyboardShouldPersistTaps="handled"
        >
          <View className="bg-bgSurface rounded-3xl p-6 border border-slate-200">
            <Text className="text-xl font-bold text-slate-900 mb-1">
              Create Patient Account
            </Text>
            <Text className="text-sm text-slate-600 mb-5">
              Public registration creates a Patient account. Driver and Admin accounts are provisioned by your fleet administrator.
            </Text>

            {formError ? (
              <View className="bg-rose-50 border border-rose-200 rounded-2xl p-3.5 mb-4">
                <Text className="text-sm text-emergencyDark">{formError}</Text>
              </View>
            ) : null}

            {confirmationMessage ? (
              <View className="bg-emerald-50 border border-emerald-200 rounded-2xl p-4 mb-4">
                <Text className="text-sm text-emerald-900 font-medium">
                  {confirmationMessage}
                </Text>
                <Pressable
                  onPress={() => router.replace('/(auth)/login')}
                  className="min-h-[48px] bg-available rounded-xl items-center justify-center mt-3"
                >
                  <Text className="text-sm font-bold text-white">Go to Sign In</Text>
                </Pressable>
              </View>
            ) : null}

            <AuthTextField
              label="Full Name"
              value={fullName}
              onChangeText={(t) => {
                setFullName(t);
                if (errors.fullName) setErrors((e) => ({ ...e, fullName: null }));
              }}
              placeholder="Aarav Sharma"
              autoComplete="name"
              error={errors.fullName}
              editable={!submitting}
            />

            <AuthTextField
              label="Email Address"
              value={email}
              onChangeText={(t) => {
                setEmail(t);
                if (errors.email) setErrors((e) => ({ ...e, email: null }));
              }}
              placeholder="you@example.com"
              keyboardType="email-address"
              autoCapitalize="none"
              autoComplete="email"
              error={errors.email}
              editable={!submitting}
            />

            <View className="mb-4">
              <Text className="text-xs font-semibold uppercase tracking-wider text-slate-600 mb-1.5">
                Mobile Number
              </Text>
              <View className="flex-row items-center rounded-2xl border border-slate-200 bg-bgSurface overflow-hidden">
                <View className="px-3.5 py-3.5 bg-slate-100 border-r border-slate-200">
                  <Text className="text-sm font-bold text-slate-700">+91</Text>
                </View>
                <TextInput
                  value={phone}
                  onChangeText={(t) => {
                    setPhone(t.replace(/\D/g, '').slice(0, 10));
                    if (errors.phone) setErrors((e) => ({ ...e, phone: null }));
                  }}
                  placeholder="9876543210"
                  placeholderTextColor="#94A3B8"
                  keyboardType="phone-pad"
                  maxLength={10}
                  editable={!submitting}
                  className="flex-1 px-3.5 py-3.5 text-sm text-slate-900"
                />
              </View>
              {errors.phone ? (
                <Text className="text-xs text-emergencyDark mt-1">{errors.phone}</Text>
              ) : null}
            </View>

            <AuthTextField
              label="Password"
              value={password}
              onChangeText={(t) => {
                setPassword(t);
                if (errors.password) setErrors((e) => ({ ...e, password: null }));
              }}
              placeholder="Minimum 8 characters"
              isPassword
              autoCapitalize="none"
              error={errors.password}
              editable={!submitting}
            />

            <AuthTextField
              label="Confirm Password"
              value={confirmPassword}
              onChangeText={(t) => {
                setConfirmPassword(t);
                if (errors.confirmPassword) {
                  setErrors((e) => ({ ...e, confirmPassword: null }));
                }
              }}
              placeholder="Re-enter password"
              isPassword
              autoCapitalize="none"
              error={errors.confirmPassword}
              editable={!submitting}
            />

            <Pressable
              onPress={handleRegister}
              disabled={submitting}
              className={`min-h-[54px] rounded-2xl items-center justify-center mt-2 ${
                submitting ? 'bg-rose-400' : 'bg-emergency active:bg-emergencyDark'
              }`}
            >
              {submitting ? (
                <ActivityIndicator color="#FFFFFF" />
              ) : (
                <Text className="text-base font-bold text-white">Create Account</Text>
              )}
            </Pressable>

            <View className="flex-row justify-center items-center mt-5 gap-1.5">
              <Text className="text-sm text-slate-600">Already have an account?</Text>
              <Link href="/(auth)/login" asChild>
                <Pressable className="min-h-[48px] justify-center px-1">
                  <Text className="text-sm font-semibold text-info">Sign In</Text>
                </Pressable>
              </Link>
            </View>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
