import '../global.css';
import {
  PlusJakartaSans_400Regular,
  PlusJakartaSans_500Medium,
  PlusJakartaSans_600SemiBold,
  PlusJakartaSans_700Bold,
} from '@expo-google-fonts/plus-jakarta-sans';
import { Sora_600SemiBold, Sora_700Bold } from '@expo-google-fonts/sora';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useFonts } from 'expo-font';
import { type Href, Stack, useRouter, useSegments } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { StatusScreen } from '@/components/StatusScreen';
import { useAuthStore } from '@/stores/authStore';
import type { UserRole } from '@/types/domain';

function getHomeGroupForRole(role: UserRole): '(patient)' | '(driver)' | '(admin)' {
  switch (role) {
    case 'patient':
      return '(patient)';
    case 'driver':
      return '(driver)';
    case 'admin':
      return '(admin)';
  }
}

function AuthNavigationGate() {
  const router = useRouter();
  const segments = useSegments();

  const status = useAuthStore((s) => s.status);
  const role = useAuthStore((s) => s.role);
  const session = useAuthStore((s) => s.session);
  const errorMessage = useAuthStore((s) => s.errorMessage);
  const initialize = useAuthStore((s) => s.initialize);
  const refreshRoleAndProfile = useAuthStore((s) => s.refreshRoleAndProfile);
  const signOut = useAuthStore((s) => s.signOut);

  useEffect(() => {
    const cleanup = initialize();
    return cleanup;
  }, [initialize]);

  useEffect(() => {
    const topSegment = segments[0];

    if (status === 'initializing' || status === 'role_loading' || status === 'role_error') {
      return;
    }

    if (status === 'unauthenticated') {
      const isAuthCallback =
        (topSegment as string) === 'auth' &&
        ((segments[1] as string) === 'callback' || (segments[1] as string) === 'reset-password');
      if (topSegment !== '(auth)' && !isAuthCallback) {
        router.replace('/(auth)/welcome' as never);
      }
      return;
    }

    if (status === 'authenticated' && role) {
      const targetGroup = getHomeGroupForRole(role);
      if (topSegment !== targetGroup) {
        router.replace(`/${targetGroup}` as Href);
      }
    }
  }, [status, role, segments, router]);

  if (status === 'initializing') {
    return (
      <StatusScreen
        title="Starting ResQNow"
        subtitle="Restoring your secure session..."
        isLoading
      />
    );
  }

  if (status === 'role_loading') {
    return (
      <StatusScreen
        title="Verifying Account"
        subtitle="Checking your verified role permissions..."
        isLoading
      />
    );
  }

  if (status === 'role_error') {
    return (
      <StatusScreen
        title="Access Verification Failed"
        subtitle="We could not verify your account role from the server."
        errorMessage={errorMessage}
        onRetry={session ? () => void refreshRoleAndProfile(session) : undefined}
        onSignOut={() => void signOut()}
      />
    );
  }

  return <Stack screenOptions={{ headerShown: false }} />;
}

export default function RootLayout() {
  useFonts({
    Sora_600SemiBold,
    Sora_700Bold,
    PlusJakartaSans_400Regular,
    PlusJakartaSans_500Medium,
    PlusJakartaSans_600SemiBold,
    PlusJakartaSans_700Bold,
  });
  const userId = useAuthStore((s) => s.user?.id ?? null);
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            retry: 1,
            staleTime: 10_000,
          },
        },
      })
  );

  useEffect(() => {
    queryClient.clear();
  }, [userId, queryClient]);

  return (
    <QueryClientProvider client={queryClient}>
      <StatusBar style="dark" />
      <AuthNavigationGate />
    </QueryClientProvider>
  );
}
