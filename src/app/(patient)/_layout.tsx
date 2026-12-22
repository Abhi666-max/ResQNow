import { Redirect, Stack } from 'expo-router';
import { useAuthStore } from '@/stores/authStore';

export default function PatientLayout() {
  const { status, session, role } = useAuthStore();

  if (status === 'unauthenticated' || (status === 'authenticated' && (!session || role !== 'patient'))) {
    return <Redirect href="/(auth)/welcome" />;
  }

  return <Stack screenOptions={{ headerShown: false }} />;
}
