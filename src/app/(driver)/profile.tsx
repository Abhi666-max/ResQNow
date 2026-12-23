import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  Switch,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { EditProfileModal } from '@/components/EditProfileModal';
import { type AppLanguage, DRIVER_STRINGS } from '@/i18n/driverStrings';
import type { EmergencyRequestRow } from '@/services/dispatch';
import {
  type DriverAmbulanceRow,
  fetchDriverAmbulance,
  fetchDriverTripHistory,
} from '@/services/driver';
import {
  type DriverFeedbackSummary,
  fetchDriverFeedbackSummary,
} from '@/services/feedback';
import { useAuthStore } from '@/stores/authStore';
import { useDriverPrefsStore } from '@/stores/driverPrefsStore';

const LANGUAGES: Array<{ code: AppLanguage; label: string }> = [
  { code: 'en', label: 'English' },
  { code: 'hi', label: 'हिंदी' },
  { code: 'mr', label: 'मराठी' },
];

export default function DriverProfileScreen() {
  const router = useRouter();
  const user = useAuthStore((s) => s.user);
  const profile = useAuthStore((s) => s.profile);
  const signOut = useAuthStore((s) => s.signOut);

  const language = useDriverPrefsStore((s) => s.language);
  const setLanguage = useDriverPrefsStore((s) => s.setLanguage);
  const inAppAlertsEnabled = useDriverPrefsStore((s) => s.inAppAlertsEnabled);
  const setInAppAlertsEnabled = useDriverPrefsStore((s) => s.setInAppAlertsEnabled);
  const autoTranslateEnabled = useDriverPrefsStore((s) => s.autoTranslateEnabled);
  const setAutoTranslateEnabled = useDriverPrefsStore((s) => s.setAutoTranslateEnabled);
  const t = DRIVER_STRINGS[language];

  const [ambulance, setAmbulance] = useState<DriverAmbulanceRow | null>(null);
  const [tripHistory, setTripHistory] = useState<EmergencyRequestRow[]>([]);
  const [feedbackSummary, setFeedbackSummary] = useState<DriverFeedbackSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [editVisible, setEditVisible] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  useEffect(() => {
    if (!user?.id) return;
    let active = true;
    setLoading(true);
    void fetchDriverAmbulance(user.id)
      .then(async (amb) => {
        if (!active) return;
        setAmbulance(amb);
        if (amb?.id) {
          try {
            const [history, feedback] = await Promise.all([
              fetchDriverTripHistory(amb.id),
              fetchDriverFeedbackSummary(user.id).catch(() => null),
            ]);
            if (active) {
              setTripHistory(history);
              setFeedbackSummary(feedback);
            }
          } catch (err) {
            if (active) {
              setHistoryError(err instanceof Error ? err.message : 'Unable to load trip history.');
            }
          }
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [user?.id]);

  const initials = (profile?.full_name ?? user?.email ?? 'D')
    .split(' ')
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  const confirmSignOut = () => {
    if (signingOut) return;
    Alert.alert('Sign Out', 'Are you sure you want to sign out of your driver account?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Sign Out',
        style: 'destructive',
        onPress: () => {
          setSigningOut(true);
          void signOut().finally(() => setSigningOut(false));
        },
      },
    ]);
  };

  return (
    <SafeAreaView className="flex-1 bg-bgPrimary">
      <View className="flex-row items-center justify-between px-4 py-3 bg-bgSurface border-b border-slate-200">
        <Pressable onPress={() => router.back()} className="min-h-[40px] px-2 justify-center">
          <Text className="text-sm font-semibold text-info">← Back</Text>
        </Pressable>
        <Text className="text-base font-bold text-slate-900">{t.profile}</Text>
        <View className="w-12" />
      </View>

      <ScrollView contentContainerStyle={{ padding: 16, gap: 16 }}>
        <View className="bg-bgSurface rounded-3xl p-6 border border-slate-200 items-center">
          <View className="w-16 h-16 rounded-full bg-slate-900 items-center justify-center mb-3">
            <Text className="text-xl font-extrabold text-white">{initials}</Text>
          </View>
          <Text className="text-xl font-bold text-slate-900">
            {profile?.full_name ?? 'ResQNow Driver'}
          </Text>
          {user?.email ? (
            <Text className="text-sm text-slate-500 mt-0.5">{user.email}</Text>
          ) : null}
          {profile?.phone ? (
            <Text className="text-xs font-medium text-slate-500 mt-0.5">{profile.phone}</Text>
          ) : null}
        </View>

        <View className="bg-bgSurface rounded-3xl p-5 border border-slate-200 gap-2.5">
          <Text className="text-xs font-semibold uppercase tracking-wider text-slate-500">
            Account & Vehicle
          </Text>
          {loading ? (
            <ActivityIndicator color="#0F172A" />
          ) : (
            <>
              <View className="flex-row justify-between py-1.5 border-b border-slate-100">
                <Text className="text-xs text-slate-500">Phone</Text>
                <Text className="text-xs font-semibold text-slate-900">
                  {profile?.phone ?? 'Not set'}
                </Text>
              </View>
              <View className="flex-row justify-between py-1.5 border-b border-slate-100">
                <Text className="text-xs text-slate-500">Assigned Vehicle</Text>
                <Text className="text-xs font-semibold text-slate-900">
                  {ambulance ? `${ambulance.vehicle_number} (${ambulance.vehicle_type})` : 'Unassigned'}
                </Text>
              </View>
              <View className="flex-row justify-between py-1.5">
                <Text className="text-xs text-slate-500">Account Status</Text>
                <Text className="text-xs font-semibold text-slate-900 uppercase">
                  {ambulance?.is_active ? 'Active' : 'Inactive / Unlinked'}
                </Text>
              </View>
            </>
          )}
          <Pressable
            onPress={() => setEditVisible(true)}
            className="min-h-[46px] rounded-2xl bg-slate-900 items-center justify-center mt-2"
          >
            <Text className="text-sm font-bold text-white">Edit Profile</Text>
          </Pressable>
        </View>

        <View className="bg-bgSurface rounded-3xl p-5 border border-slate-200 gap-3">
          <Text className="text-xs font-semibold uppercase tracking-wider text-slate-500">
            {t.settings}
          </Text>

          <View className="gap-2">
            <Text className="text-xs font-semibold text-slate-700">Language</Text>
            <View className="flex-row gap-2">
              {LANGUAGES.map((lang) => {
                const selected = language === lang.code;
                return (
                  <Pressable
                    key={lang.code}
                    onPress={() => setLanguage(lang.code)}
                    className={`flex-1 min-h-[40px] rounded-xl border items-center justify-center ${
                      selected
                        ? 'bg-slate-900 border-slate-900'
                        : 'bg-slate-50 border-slate-200'
                    }`}
                  >
                    <Text
                      className={`text-xs font-bold ${
                        selected ? 'text-white' : 'text-slate-700'
                      }`}
                    >
                      {lang.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>

          <View className="flex-row items-center justify-between pt-2 border-t border-slate-100">
            <View className="flex-1 pr-3">
              <Text className="text-xs font-semibold text-slate-900">
                In-App Dispatch Alerts
              </Text>
              <Text className="text-[11px] text-slate-500">
                Show incoming 30s offer popups while online
              </Text>
            </View>
            <Switch
              value={inAppAlertsEnabled}
              onValueChange={setInAppAlertsEnabled}
              trackColor={{ false: '#CBD5E1', true: '#0F172A' }}
            />
          </View>

          <View className="flex-row items-center justify-between pt-2 border-t border-slate-100">
            <View className="flex-1 pr-3">
              <Text className="text-xs font-semibold text-slate-900">
                Auto-Translate Messages
              </Text>
              <Text className="text-[11px] text-slate-500">
                Translate received patient messages into your selected language
              </Text>
            </View>
            <Switch
              value={autoTranslateEnabled}
              onValueChange={setAutoTranslateEnabled}
              trackColor={{ false: '#CBD5E1', true: '#0F172A' }}
            />
          </View>
        </View>

        <View className="bg-bgSurface rounded-3xl p-5 border border-slate-200 gap-2.5">
          <Text className="text-xs font-semibold uppercase tracking-wider text-slate-500">
            Ratings & Feedback
          </Text>
          {loading ? (
            <ActivityIndicator color="#0F172A" />
          ) : !feedbackSummary || feedbackSummary.totalRatings === 0 ? (
            <Text className="text-xs text-slate-500">No ratings received yet.</Text>
          ) : (
            <View className="gap-2">
              <Text className="text-sm font-extrabold text-slate-900">
                ★ {feedbackSummary.averageRating} / 5 ({feedbackSummary.totalRatings} ratings)
              </Text>
              {feedbackSummary.items.slice(0, 5).map((fb) => (
                <View
                  key={fb.id}
                  className="rounded-2xl bg-slate-50 border border-slate-200 p-3 gap-1"
                >
                  <View className="flex-row items-center justify-between">
                    <Text className="text-xs font-bold text-amber-600">
                      {'★'.repeat(fb.rating)}{'☆'.repeat(5 - fb.rating)}
                    </Text>
                    <Text className="text-[10px] text-slate-400">
                      {new Date(fb.created_at).toLocaleDateString()}
                    </Text>
                  </View>
                  {fb.comment ? (
                    <Text className="text-xs text-slate-700">{fb.comment}</Text>
                  ) : null}
                </View>
              ))}
            </View>
          )}
        </View>

        <View className="bg-bgSurface rounded-3xl p-5 border border-slate-200 gap-2.5">
          <Text className="text-xs font-semibold uppercase tracking-wider text-slate-500">
            Recent Trips ({tripHistory.length})
          </Text>
          {loading ? (
            <ActivityIndicator color="#0F172A" />
          ) : historyError ? (
            <Text className="text-xs text-emergencyDark">{historyError}</Text>
          ) : tripHistory.length === 0 ? (
            <Text className="text-xs text-slate-500">No completed or cancelled trips yet.</Text>
          ) : (
            tripHistory.map((item) => (
              <View
                key={item.id}
                className="rounded-2xl bg-slate-50 border border-slate-200 p-3 flex-row items-center justify-between"
              >
                <View className="flex-1 pr-2">
                  <Text className="text-xs font-bold text-slate-900 uppercase">
                    {item.emergency_type} • {item.status.replace('_', ' ')}
                  </Text>
                  <Text className="text-[11px] text-slate-500 mt-0.5">
                    {item.hospital_name ?? `${item.pickup_lat.toFixed(3)}, ${item.pickup_lng.toFixed(3)}`}
                  </Text>
                </View>
                <Text className="text-[10px] font-semibold text-slate-400">
                  {new Date(item.requested_at).toLocaleDateString()}
                </Text>
              </View>
            ))
          )}
        </View>

        <Pressable
          onPress={confirmSignOut}
          disabled={signingOut}
          className="min-h-[48px] rounded-2xl bg-rose-50 border border-rose-200 items-center justify-center mb-4"
        >
          <Text className="text-sm font-bold text-emergencyDark">
            {signingOut ? 'Signing out...' : 'Sign Out'}
          </Text>
        </Pressable>
      </ScrollView>

      <EditProfileModal visible={editVisible} onClose={() => setEditVisible(false)} />
    </SafeAreaView>
  );
}
