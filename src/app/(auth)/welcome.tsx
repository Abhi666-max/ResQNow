import { type Href, useRouter } from 'expo-router';
import { Pressable, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ResQNowLogo } from '@/components/ResQNowLogo';

export default function WelcomeScreen() {
  const router = useRouter();

  return (
    <SafeAreaView className="flex-1 bg-white px-6 justify-between py-12">
      <View className="mt-6">
        <ResQNowLogo size="lg" />
        <Text className="text-4xl font-extrabold tracking-tight text-slate-900 mt-5">
          ResQ<Text className="text-emergency">Now</Text>
        </Text>
        <Text className="text-base font-medium text-slate-500 mt-2 leading-6">
          Rapid emergency dispatch and real-time ambulance tracking.
        </Text>
      </View>

      <View className="gap-3.5">
        <Pressable
          onPress={() => router.push('/(auth)/login' as Href)}
          className="bg-emergency rounded-2xl px-5 py-4 active:bg-emergencyDark flex-row items-center justify-between"
        >
          <View className="flex-1 pr-3">
            <Text className="text-base font-bold text-white">Continue as User</Text>
            <Text className="text-xs text-rose-100 mt-0.5">
              Request an ambulance and track arrival
            </Text>
          </View>
          <Text className="text-lg font-bold text-white">→</Text>
        </Pressable>

        <Pressable
          onPress={() => router.push('/(auth)/driver-login' as Href)}
          className="bg-slate-900 rounded-2xl px-5 py-4 active:bg-slate-800 flex-row items-center justify-between"
        >
          <View className="flex-1 pr-3">
            <Text className="text-base font-bold text-white">Continue as Driver</Text>
            <Text className="text-xs text-slate-300 mt-0.5">
              Manage availability and accept dispatch offers
            </Text>
          </View>
          <Text className="text-lg font-bold text-white">→</Text>
        </Pressable>
      </View>

      <Text className="text-[11px] font-medium text-slate-400 text-center">
        ResQNow • Emergency Mobility Platform
      </Text>
    </SafeAreaView>
  );
}
