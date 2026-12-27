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
import { type Href, useRouter } from 'expo-router';
import { AuthTextField } from '@/components/AuthTextField';
import { ResQNowLogo } from '@/components/ResQNowLogo';
import { requestPasswordReset } from '@/services/auth';

export default function ForgotPasswordScreen() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [emailError, setEmailError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async () => {
    if (submitting) return;
    const trimmed = email.trim();
    if (!trimmed || !trimmed.includes('@')) {
      setEmailError('Enter a valid email address.');
      return;
    }

    setEmailError(null);
    setFormError(null);
    setSubmitting(true);
    try {
      await requestPasswordReset(trimmed);
      setSent(true);
    } catch (err) {
      setFormError(
        err instanceof Error && err.message
          ? err.message
          : 'Unable to send password reset email. Please try again.'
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
          <Pressable
            onPress={() => router.replace('/(auth)/login' as Href)}
            className="self-start min-h-[40px] px-3 rounded-full bg-white border border-slate-200 justify-center mb-5"
          >
            <Text className="text-xs font-semibold text-slate-700">← Back to Login</Text>
          </Pressable>

          <View className="items-center mb-6">
            <ResQNowLogo size="lg" />
            <Text className="text-2xl font-extrabold text-[#172033] mt-3">
              Reset Password
            </Text>
            <Text className="text-xs font-medium text-slate-500 mt-1 text-center">
              Enter your registered email to receive a recovery link
            </Text>
          </View>

          <View className="bg-white rounded-3xl p-6 border border-slate-200">
            {formError ? (
              <View className="bg-rose-50 border border-rose-200 rounded-2xl p-3.5 mb-4">
                <Text className="text-sm text-rose-700">{formError}</Text>
              </View>
            ) : null}

            {sent ? (
              <View className="gap-4">
                <View className="bg-emerald-50 border border-emerald-200 rounded-2xl p-4">
                  <Text className="text-sm font-semibold text-emerald-800">
                    Reset link sent
                  </Text>
                  <Text className="text-xs text-emerald-700 mt-1 leading-5">
                    Check your inbox for a password reset link. Open it to set a new password.
                  </Text>
                </View>
                <Pressable
                  onPress={() => router.replace('/(auth)/login' as Href)}
                  className="min-h-[50px] rounded-2xl bg-[#4338CA] items-center justify-center"
                >
                  <Text className="text-sm font-bold text-white">Return to Sign In</Text>
                </Pressable>
              </View>
            ) : (
              <>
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

                <Pressable
                  onPress={handleSubmit}
                  disabled={submitting}
                  className={`min-h-[54px] rounded-2xl items-center justify-center mt-2 ${
                    submitting ? 'bg-rose-400' : 'bg-[#E11D48]'
                  }`}
                >
                  {submitting ? (
                    <ActivityIndicator color="#FFFFFF" />
                  ) : (
                    <Text className="text-base font-bold text-white">Send Reset Link</Text>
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
