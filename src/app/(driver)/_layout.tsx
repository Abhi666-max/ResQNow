import { Redirect, Stack } from 'expo-router';
import { useAuthStore } from '@/stores/authStore';

export default function DriverLayout() {
  const { status, session, role } = useAuthStore();

  if (status === 'unauthenticated' || (status === 'authenticated' && (!session || role !== 'driver'))) {
    return <Redirect href="/(auth)/welcome" />;
  }

  return <Stack screenOptions={{ headerShown: false }} />;
}
