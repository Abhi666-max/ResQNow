import { type Href, useRouter } from 'expo-router';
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
import { ResQNowLogo } from '@/components/ResQNowLogo';
import { signInWithEmail } from '@/services/auth';
import { isSupabaseConfigured, supabase } from '@/services/supabase';
import { useAuthStore } from '@/stores/authStore';
import { formatAuthError, validateEmail, validatePassword } from '@/utils/validation';

export default function DriverLoginScreen() {
  const router = useRouter();
  const refreshRoleAndProfile = useAuthStore((s) => s.refreshRoleAndProfile);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [emailError, setEmailError] = useState<string | null>(null);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleDriverLogin = async () => {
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
      const { data: role } = await supabase.rpc('get_my_role');
      if (role !== 'driver') {
        await supabase.auth.signOut();
        setFormError('Access denied: this portal is for verified driver accounts only.');
        return;
      }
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
          <Pressable
            onPress={() => router.replace('/(auth)/welcome' as Href)}
            className="self-start min-h-[40px] px-3 rounded-full bg-bgSurface border border-slate-200 justify-center mb-5"
          >
            <Text className="text-xs font-semibold text-slate-700">← Back</Text>
          </Pressable>

          <View className="items-center mb-6">
            <ResQNowLogo size="lg" />
            <Text className="text-3xl font-extrabold tracking-tight text-slate-900 mt-3">
              ResQ<Text className="text-emergency">Now</Text>
            </Text>
            <Text className="text-xs font-medium text-slate-500 mt-1">
              Fleet Operations • Driver Portal
            </Text>
          </View>

          <View className="bg-bgSurface rounded-3xl p-6 border border-slate-200">
            <View className="self-start px-2.5 py-1 rounded-full bg-slate-100 border border-slate-200 mb-3">
              <Text className="text-[10px] font-bold uppercase tracking-wider text-slate-800">
                Driver Account
              </Text>
            </View>
            <Text className="text-2xl font-extrabold text-slate-900 mb-1">Driver Login</Text>
            <Text className="text-sm text-slate-500 mb-5">
              Sign in with your provisioned driver credentials
            </Text>

            {formError ? (
              <View className="bg-rose-50 border border-rose-200 rounded-2xl p-3.5 mb-4">
                <Text className="text-xs font-medium text-emergencyDark">{formError}</Text>
              </View>
            ) : null}

            <AuthTextField
              label="Driver Email"
              value={email}
              onChangeText={setEmail}
              placeholder="driver@resqnow.app"
              keyboardType="email-address"
              autoCapitalize="none"
              autoCorrect={false}
              error={emailError}
              editable={!submitting}
            />

            <AuthTextField
              label="Password"
              value={password}
              onChangeText={setPassword}
              placeholder="Enter your password"
              isPassword
              autoCapitalize="none"
              error={passwordError}
              editable={!submitting}
            />

            <Pressable
              onPress={handleDriverLogin}
              disabled={submitting}
              className={`min-h-[54px] rounded-2xl items-center justify-center mt-2 ${submitting ? 'bg-slate-400' : 'bg-slate-900 active:bg-slate-800'
                }`}
            >
              {submitting ? (
                <ActivityIndicator color="#FFFFFF" />
              ) : (
                <Text className="text-base font-bold text-white">Sign In as Driver</Text>
              )}
            </Pressable>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
