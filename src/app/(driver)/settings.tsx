import { type Href, useRouter } from 'expo-router';
import { Pressable, ScrollView, Switch, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { AppLanguage } from '@/i18n/driverStrings';
import { useDriverPrefsStore } from '@/stores/driverPrefsStore';

const LANGUAGES: Array<{ code: AppLanguage; label: string }> = [
  { code: 'en', label: 'English' },
  { code: 'hi', label: 'हिन्दी (Hindi)' },
  { code: 'mr', label: 'मराठी (Marathi)' },
];

export default function DriverSettingsScreen() {
  const router = useRouter();
  const language = useDriverPrefsStore((s) => s.language);
  const setLanguage = useDriverPrefsStore((s) => s.setLanguage);
  const inAppAlertsEnabled = useDriverPrefsStore((s) => s.inAppAlertsEnabled);
  const setInAppAlertsEnabled = useDriverPrefsStore((s) => s.setInAppAlertsEnabled);

  return (
    <SafeAreaView className="flex-1 bg-bgPrimary">
      <View className="flex-row items-center justify-between px-4 py-3 bg-bgSurface border-b border-slate-200">
        <Pressable onPress={() => router.back()} className="min-h-[40px] px-2 justify-center">
          <Text className="text-sm font-semibold text-info">← Back</Text>
        </Pressable>
        <Text className="text-base font-bold text-slate-900">Driver Settings</Text>
        <View className="w-12" />
      </View>

      <ScrollView contentContainerStyle={{ padding: 16, gap: 16 }}>
        <View className="bg-bgSurface rounded-3xl p-5 border border-slate-200 gap-3">
          <Text className="text-xs font-semibold uppercase tracking-wider text-slate-500">
            Language Preference
          </Text>
          {LANGUAGES.map((lang) => (
            <Pressable
              key={lang.code}
              onPress={() => setLanguage(lang.code)}
              className={`min-h-[46px] px-4 rounded-2xl border flex-row items-center justify-between ${
                language === lang.code
                  ? 'bg-slate-900 border-slate-900'
                  : 'bg-slate-50 border-slate-200'
              }`}
            >
              <Text
                className={`text-sm font-semibold ${
                  language === lang.code ? 'text-white' : 'text-slate-800'
                }`}
              >
                {lang.label}
              </Text>
              {language === lang.code ? (
                <Text className="text-xs font-bold text-emerald-400">Selected</Text>
              ) : null}
            </Pressable>
          ))}
        </View>

        <View className="bg-bgSurface rounded-3xl p-5 border border-slate-200 flex-row items-center justify-between">
          <View className="flex-1 pr-3">
            <Text className="text-sm font-bold text-slate-900">
              In-App Dispatch Alerts
            </Text>
            <Text className="text-xs text-slate-500 mt-0.5">
              Foreground popup for incoming dispatch offers
            </Text>
          </View>
          <Switch value={inAppAlertsEnabled} onValueChange={setInAppAlertsEnabled} />
        </View>

        <Pressable
          onPress={() => router.push('/(driver)/profile' as Href)}
          className="bg-bgSurface rounded-2xl p-4 border border-slate-200 flex-row items-center justify-between"
        >
          <Text className="text-sm font-bold text-slate-900">Driver Profile</Text>
          <Text className="text-sm font-bold text-info">›</Text>
        </Pressable>
      </ScrollView>
    </SafeAreaView>
  );
}
