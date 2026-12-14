import { Link } from 'expo-router';
import { useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AuthTextField } from '@/components/AuthTextField';
import { signInWithEmail } from '@/services/auth';
import { isSupabaseConfigured } from '@/services/supabase';
import { useAuthStore } from '@/stores/authStore';
import { formatAuthError, validateEmail, validatePassword } from '@/utils/validation';

export default function LoginScreen() {
  const refreshRoleAndProfile = useAuthStore((s) => s.refreshRoleAndProfile);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [emailError, setEmailError] = useState<string | null>(null);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleLogin = async () => {
    if (submitting) return;

    const eErr = validateEmail(email);
    const pErr = validatePassword(password);
    setEmailError(eErr);
    setPasswordError(pErr);
    setFormError(null);

    if (eErr || pErr) return;

    if (!isSupabaseConfigured) {
      setFormError('Supabase environment is not configured.');
      return;
    }

    setSubmitting(true);
    try {
      const session = await signInWithEmail(email, password);
      await refreshRoleAndProfile(session);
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
          <View className="items-center mb-8">
            <View className="w-14 h-14 rounded-2xl bg-emergency items-center justify-center mb-3">
              <Text className="text-2xl font-bold text-white">RQ</Text>
            </View>
            <Text className="text-2xl font-bold text-slate-900">ResQNow</Text>
            <Text className="text-sm text-slate-600 mt-1">
              One Tap. Smarter Emergency Response.
            </Text>
          </View>

          <View className="bg-bgSurface rounded-3xl p-6 border border-slate-200">
            <Text className="text-xl font-bold text-slate-900 mb-1">Sign In</Text>
            <Text className="text-sm text-slate-600 mb-5">
              Access your Patient, Driver, or Admin workspace
            </Text>

            {formError ? (
              <View className="bg-rose-50 border border-rose-200 rounded-2xl p-3.5 mb-4">
                <Text className="text-sm text-emergencyDark">{formError}</Text>
              </View>
            ) : null}

            <AuthTextField
              label="Email Address"
              value={email}
              onChangeText={(text) => {
                setEmail(text);
                if (emailError) setEmailError(null);
              }}
              placeholder="you@example.com"
              keyboardType="email-address"
              autoCapitalize="none"
              autoComplete="email"
              error={emailError}
              editable={!submitting}
            />

            <AuthTextField
              label="Password"
              value={password}
              onChangeText={(text) => {
                setPassword(text);
                if (passwordError) setPasswordError(null);
              }}
              placeholder="Minimum 8 characters"
              isPassword
              autoCapitalize="none"
              autoComplete="password"
              error={passwordError}
              editable={!submitting}
            />

            <Pressable
              onPress={handleLogin}
              disabled={submitting}
              className={`min-h-[54px] rounded-2xl items-center justify-center mt-2 ${
                submitting ? 'bg-rose-400' : 'bg-emergency active:bg-emergencyDark'
              }`}
            >
              {submitting ? (
                <ActivityIndicator color="#FFFFFF" />
              ) : (
                <Text className="text-base font-bold text-white">Sign In</Text>
              )}
            </Pressable>

            <View className="flex-row justify-center items-center mt-5 gap-1.5">
              <Text className="text-sm text-slate-600">New to ResQNow?</Text>
              <Link href="/(auth)/register" asChild>
                <Pressable className="min-h-[48px] justify-center px-1">
                  <Text className="text-sm font-semibold text-info">Create Patient Account</Text>
                </Pressable>
              </Link>
            </View>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
