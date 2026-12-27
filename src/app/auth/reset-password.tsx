import { useEffect, useState } from 'react';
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
import { type Href, useRouter } from 'expo-router';
import { AuthTextField } from '@/components/AuthTextField';
import { ResQNowLogo } from '@/components/ResQNowLogo';
import { supabase } from '@/services/supabase';
import { updateUserPassword } from '@/services/auth';

export default function ResetPasswordScreen() {
  const router = useRouter();
  const [checkingSession, setCheckingSession] = useState(true);
  const [hasRecoverySession, setHasRecoverySession] = useState(false);
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [updated, setUpdated] = useState(false);

  useEffect(() => {
    let active = true;
    const verifySession = async () => {
      try {
        const { data } = await supabase.auth.getSession();
        if (!active) return;
        setHasRecoverySession(Boolean(data.session));
      } catch {
        if (!active) return;
        setHasRecoverySession(false);
      } finally {
        if (active) setCheckingSession(false);
      }
    };
    void verifySession();
    return () => {
      active = false;
    };
  }, []);

  const handleUpdate = async () => {
    if (submitting || !hasRecoverySession) return;
    if (password.length < 8) {
      setFormError('Password must be at least 8 characters.');
      return;
    }
    if (password !== confirmPassword) {
      setFormError('Passwords do not match.');
      return;
    }

    setFormError(null);
    setSubmitting(true);
    try {
      await updateUserPassword(password);
      setUpdated(true);
      setPassword('');
      setConfirmPassword('');
    } catch (err) {
      setFormError(
        err instanceof Error && err.message
          ? err.message
          : 'Unable to update password. Please request a new reset link.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <SafeAreaView className="flex-1 bg-[#F4F6FA]">
      <KeyboardAvoidingView
        className="flex-1"
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <ScrollView
          contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', padding: 20 }}
          keyboardShouldPersistTaps="handled"
        >
          <View className="items-center mb-6">
            <ResQNowLogo size="lg" />
            <Text className="text-2xl font-extrabold text-[#172033] mt-3">
              Set New Password
            </Text>
          </View>

          <View className="bg-white rounded-3xl p-6 border border-slate-200">
            {checkingSession ? (
              <View className="py-6 items-center gap-3">
                <ActivityIndicator size="large" color="#4338CA" />
                <Text className="text-sm text-slate-500">Verifying recovery session...</Text>
              </View>
            ) : !hasRecoverySession ? (
              <View className="gap-4">
                <View className="bg-rose-50 border border-rose-200 rounded-2xl p-4">
                  <Text className="text-sm font-semibold text-rose-800">
                    Invalid or expired recovery link
                  </Text>
                  <Text className="text-xs text-rose-700 mt-1 leading-5">
                    Please request a new password reset link from the login screen.
                  </Text>
                </View>
                <Pressable
                  onPress={() => router.replace('/(auth)/forgot-password' as Href)}
                  className="min-h-[50px] rounded-2xl bg-[#4338CA] items-center justify-center"
                >
                  <Text className="text-sm font-bold text-white">Request New Link</Text>
                </Pressable>
              </View>
            ) : updated ? (
              <View className="gap-4">
                <View className="bg-emerald-50 border border-emerald-200 rounded-2xl p-4">
                  <Text className="text-sm font-semibold text-emerald-800">
                    Password updated
                  </Text>
                  <Text className="text-xs text-emerald-700 mt-1 leading-5">
                    Your password has been changed successfully.
                  </Text>
                </View>
                <Pressable
                  onPress={() => router.replace('/(patient)' as Href)}
                  className="min-h-[50px] rounded-2xl bg-[#4338CA] items-center justify-center"
                >
                  <Text className="text-sm font-bold text-white">Continue to ResQNow</Text>
                </Pressable>
              </View>
            ) : (
              <>
                {formError ? (
                  <View className="bg-rose-50 border border-rose-200 rounded-2xl p-3.5 mb-4">
                    <Text className="text-sm text-rose-700">{formError}</Text>
                  </View>
                ) : null}

                <AuthTextField
                  label="New Password"
                  value={password}
                  onChangeText={setPassword}
                  placeholder="Minimum 8 characters"
                  isPassword
                  autoCapitalize="none"
                  editable={!submitting}
                />

                <AuthTextField
                  label="Confirm Password"
                  value={confirmPassword}
                  onChangeText={setConfirmPassword}
                  placeholder="Re-enter new password"
                  isPassword
                  autoCapitalize="none"
                  editable={!submitting}
                />

                <Pressable
                  onPress={handleUpdate}
                  disabled={submitting}
                  className={`min-h-[54px] rounded-2xl items-center justify-center mt-2 ${
                    submitting ? 'bg-rose-400' : 'bg-[#E11D48]'
                  }`}
                >
                  {submitting ? (
                    <ActivityIndicator color="#FFFFFF" />
                  ) : (
                    <Text className="text-base font-bold text-white">Update Password</Text>
                  )}
                </Pressable>
              </>
            )}
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
