import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Platform, Pressable, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { type Href, useLocalSearchParams, useRouter } from 'expo-router';
import type { EmailOtpType } from '@supabase/supabase-js';
import { supabase } from '@/services/supabase';

type CallbackState = 'loading' | 'success' | 'error';

export default function AuthCallbackScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{
    code?: string;
    token_hash?: string;
    type?: string;
    error_description?: string;
    error?: string;
  }>();
  const processedRef = useRef(false);
  const [state, setState] = useState<CallbackState>('loading');
  const [message, setMessage] = useState<string>('Confirming your email address...');

  useEffect(() => {
    if (processedRef.current) return;
    processedRef.current = true;

    const completeAuth = async () => {
      try {
        let code = typeof params.code === 'string' ? params.code : undefined;
        let tokenHash = typeof params.token_hash === 'string' ? params.token_hash : undefined;
        let otpType = typeof params.type === 'string' ? params.type : undefined;
        let accessToken: string | undefined;
        let refreshToken: string | undefined;
        let errDesc =
          typeof params.error_description === 'string'
            ? params.error_description
            : typeof params.error === 'string'
              ? params.error
              : undefined;

        if (Platform.OS === 'web' && typeof window !== 'undefined') {
          const search = new URLSearchParams(window.location.search);
          const hash = new URLSearchParams(window.location.hash.replace(/^#/, ''));
          code = code ?? search.get('code') ?? undefined;
          tokenHash = tokenHash ?? search.get('token_hash') ?? undefined;
          otpType = otpType ?? search.get('type') ?? hash.get('type') ?? undefined;
          accessToken = hash.get('access_token') ?? undefined;
          refreshToken = hash.get('refresh_token') ?? undefined;
          errDesc =
            errDesc ??
            search.get('error_description') ??
            hash.get('error_description') ??
            search.get('error') ??
            hash.get('error') ??
            undefined;
        }

        if (errDesc) {
          throw new Error(errDesc);
        }

        if (code) {
          const { error } = await supabase.auth.exchangeCodeForSession(code);
          if (error) throw error;
        } else if (tokenHash && otpType) {
          const { error } = await supabase.auth.verifyOtp({
            token_hash: tokenHash,
            type: otpType as EmailOtpType,
          });
          if (error) throw error;
        } else if (accessToken && refreshToken) {
          const { error } = await supabase.auth.setSession({
            access_token: accessToken,
            refresh_token: refreshToken,
          });
          if (error) throw error;
        } else {
          const { data } = await supabase.auth.getSession();
          if (!data.session) {
            throw new Error('This confirmation link is invalid or has expired.');
          }
        }

        setState('success');
        if (otpType === 'recovery') {
          setMessage('Recovery link verified! Redirecting to reset password...');
          setTimeout(() => {
            router.replace('/auth/reset-password' as Href);
          }, 800);
        } else {
          setMessage('Email confirmed! Redirecting to ResQNow...');
          setTimeout(() => {
            router.replace('/(patient)');
          }, 800);
        }
      } catch (err) {
        setState('error');
        setMessage(
          err instanceof Error && err.message
            ? err.message
            : 'Unable to verify your email. The link may have expired.'
        );
      }
    };

    void completeAuth();
  }, [params, router]);

  return (
    <SafeAreaView className="flex-1 bg-[#F4F6FA] justify-center px-6">
      <View className="rounded-2xl bg-white p-6 border border-[#D5DDE8] items-center gap-4">
        {state === 'loading' && <ActivityIndicator size="large" color="#4338CA" />}

        <Text className="font-heading text-xl font-bold text-[#172033] text-center">
          {state === 'loading'
            ? 'Verifying Account'
            : state === 'success'
              ? 'Email Confirmed'
              : 'Verification Failed'}
        </Text>

        <Text className="font-body text-sm text-[#475569] text-center leading-5">
          {message}
        </Text>

        {state === 'error' && (
          <Pressable
            onPress={() => router.replace('/(auth)/login')}
            className="w-full min-h-[46px] rounded-xl bg-[#4338CA] items-center justify-center mt-2"
          >
            <Text className="font-body text-sm font-bold text-white">Back to Sign In</Text>
          </Pressable>
        )}
      </View>
    </SafeAreaView>
  );
}
