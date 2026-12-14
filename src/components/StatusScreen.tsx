import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

interface StatusScreenProps {
  title: string;
  subtitle?: string;
  isLoading?: boolean;
  errorMessage?: string | null;
  onRetry?: () => void;
  onSignOut?: () => void;
}

export function StatusScreen({
  title,
  subtitle,
  isLoading = false,
  errorMessage,
  onRetry,
  onSignOut,
}: StatusScreenProps) {
  return (
    <SafeAreaView className="flex-1 bg-bgPrimary justify-center px-6">
      <View className="bg-bgSurface rounded-3xl p-6 border border-slate-200 items-center">
        <View className="w-12 h-12 rounded-2xl bg-rose-50 items-center justify-center mb-4">
          <Text className="text-xl font-bold text-emergency">RQ</Text>
        </View>

        <Text className="text-xl font-bold text-slate-900 text-center">{title}</Text>

        {subtitle ? (
          <Text className="text-sm text-slate-600 text-center mt-2">{subtitle}</Text>
        ) : null}

        {isLoading ? (
          <View className="mt-6">
            <ActivityIndicator size="large" color="#E11D48" />
          </View>
        ) : null}

        {errorMessage ? (
          <View className="w-full bg-rose-50 border border-rose-200 rounded-2xl p-3.5 mt-4">
            <Text className="text-sm text-emergencyDark text-center">{errorMessage}</Text>
          </View>
        ) : null}

        {onRetry ? (
          <Pressable
            onPress={onRetry}
            className="w-full min-h-[48px] bg-info rounded-2xl items-center justify-center mt-5 px-4 active:opacity-90"
          >
            <Text className="text-base font-semibold text-white">Retry Verification</Text>
          </Pressable>
        ) : null}

        {onSignOut ? (
          <Pressable
            onPress={onSignOut}
            className="w-full min-h-[48px] bg-slate-100 rounded-2xl items-center justify-center mt-3 px-4 active:opacity-80"
          >
            <Text className="text-base font-semibold text-slate-800">Sign Out</Text>
          </Pressable>
        ) : null}
      </View>
    </SafeAreaView>
  );
}
