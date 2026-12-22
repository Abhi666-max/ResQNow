import { Redirect, Stack } from 'expo-router';
import { useAuthStore } from '@/stores/authStore';

export default function AdminLayout() {
  const { status, session, role } = useAuthStore();

  if (status === 'unauthenticated' || (status === 'authenticated' && (!session || role !== 'admin'))) {
    return <Redirect href="/(auth)/welcome" />;
  }

  return <Stack screenOptions={{ headerShown: false }} />;
}
