import { type Href, useRouter } from 'expo-router';
import { Pressable, ScrollView, Switch, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AppButton } from '@/components/AppButton';
import type { AppLanguage } from '@/i18n/driverStrings';
import { useDriverPrefsStore } from '@/stores/driverPrefsStore';

const LANGUAGES: Array<{ code: AppLanguage; label: string }> = [
  { code: 'en', label: 'English' },
  { code: 'hi', label: 'हिन्दी (Hindi)' },
  { code: 'mr', label: 'मराठी (Marathi)' },
];

export default function DriverSettingsScreen() {
  const router = useRouter();
  const spokenLanguages = useDriverPrefsStore((s) => s.spokenLanguages);
  const toggleSpokenLanguage = useDriverPrefsStore((s) => s.toggleSpokenLanguage);
  const inAppAlertsEnabled = useDriverPrefsStore((s) => s.inAppAlertsEnabled);
  const setInAppAlertsEnabled = useDriverPrefsStore((s) => s.setInAppAlertsEnabled);

  return (
    <SafeAreaView className="flex-1 bg-slate-50">
      <View className="flex-row items-center justify-between px-4 py-3 bg-white border-b border-slate-200">
        <AppButton
          label="← Back"
          variant="outline"
          size="sm"
          fullWidth={false}
          onPress={() => router.back()}
        />
        <Text className="text-base font-heading font-bold text-slate-900">Driver Settings</Text>
        <View className="w-12" />
      </View>

      <ScrollView contentContainerStyle={{ padding: 16, gap: 16 }}>
        <View className="bg-white rounded-3xl p-5 border border-slate-200 gap-3">
          <Text className="text-xs font-semibold uppercase tracking-wider text-slate-500">
            Languages Spoken
          </Text>
          <Text className="text-xs text-slate-500">
            Select all languages you can speak with patients
          </Text>
          {LANGUAGES.map((lang) => {
            const selected = spokenLanguages.includes(lang.code);
            return (
              <Pressable
                key={lang.code}
                onPress={() => toggleSpokenLanguage(lang.code)}
                className={`min-h-[46px] px-4 rounded-2xl border flex-row items-center justify-between ${
                  selected
                    ? 'bg-emerald-50 border-emerald-600'
                    : 'bg-slate-100 border-slate-200'
                }`}
              >
                <Text
                  className={`text-sm font-semibold ${
                    selected ? 'text-emerald-900' : 'text-slate-700'
                  }`}
                >
                  {lang.label}
                </Text>
                {selected ? (
                  <Text className="text-xs font-bold text-emerald-700">✓ Selected</Text>
                ) : null}
              </Pressable>
            );
          })}
        </View>

        <View className="bg-white rounded-3xl p-5 border border-slate-200 flex-row items-center justify-between">
          <View className="flex-1 pr-3">
            <Text className="text-sm font-bold text-slate-900">
              In-App Dispatch Alerts
            </Text>
            <Text className="text-xs text-slate-500 mt-0.5">
              Foreground popup for incoming dispatch offers
            </Text>
          </View>
          <Switch
            value={inAppAlertsEnabled}
            onValueChange={setInAppAlertsEnabled}
            trackColor={{ false: '#CBD5E1', true: '#10B981' }}
            thumbColor="#FFFFFF"
          />
        </View>

        <Pressable
          onPress={() => router.push('/(driver)/profile' as Href)}
          className="bg-white rounded-2xl p-4 border border-slate-200 flex-row items-center justify-between"
        >
          <Text className="text-sm font-bold text-slate-900">Driver Profile</Text>
          <Text className="text-sm font-bold text-info">›</Text>
        </Pressable>
      </ScrollView>
    </SafeAreaView>
  );
}
