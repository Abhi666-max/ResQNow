import { useQuery } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Linking,
  Pressable,
  ScrollView,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { RoleHeaderBar } from '@/components/RoleHeaderBar';
import { SimulatedBadge } from '@/components/SimulatedBadge';
import { cancelEmergencyRequest, fetchRequestWithAmbulance } from '@/services/dispatch';
import { useAuthStore } from '@/stores/authStore';

const STATUS_LABELS: Record<string, string> = {
  requested: 'Requesting Ambulance',
  assigned: 'Ambulance Assigned',
  en_route: 'En Route to Pickup',
  arrived: 'Arrived at Pickup',
  in_transit: 'In Transit to Hospital',
  completed: 'Trip Completed',
  cancelled: 'Request Cancelled',
  no_ambulance: 'No Ambulance Available',
};

export default function PatientTrackingScreen() {
  const router = useRouter();
  const { requestId } = useLocalSearchParams<{ requestId?: string }>();
  const signOut = useAuthStore((s) => s.signOut);

  const [signingOut, setSigningOut] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['patient-request', requestId],
    queryFn: () => fetchRequestWithAmbulance(requestId as string),
    enabled: Boolean(requestId),
  });

  const handleSignOut = async () => {
    if (signingOut) return;
    setSigningOut(true);
    try {
      await signOut();
    } finally {
      setSigningOut(false);
    }
  };

  const canCancel =
    data?.request.status === 'assigned' || data?.request.status === 'en_route';

  const handleCancel = () => {
    if (!requestId || !canCancel || cancelling) return;
    Alert.alert(
      'Cancel Request',
      'Are you sure you want to cancel this ambulance request?',
      [
        { text: 'Keep Request', style: 'cancel' },
        {
          text: 'Cancel Request',
          style: 'destructive',
          onPress: () => {
            void (async () => {
              setCancelling(true);
              setCancelError(null);
              try {
                await cancelEmergencyRequest(requestId);
                await refetch();
                router.replace('/(patient)');
              } catch (err) {
                setCancelError(
                  err instanceof Error ? err.message : 'Unable to cancel request.'
                );
              } finally {
                setCancelling(false);
              }
            })();
          },
        },
      ]
    );
  };

  return (
    <SafeAreaView className="flex-1 bg-bgPrimary">
      <RoleHeaderBar
        role="patient"
        onSignOut={handleSignOut}
        isSigningOut={signingOut}
      />

      <ScrollView contentContainerStyle={{ padding: 16, gap: 16 }}>
        {isLoading ? (
          <View className="bg-bgSurface rounded-3xl p-8 border border-slate-200 items-center">
            <ActivityIndicator size="large" color="#E11D48" />
            <Text className="text-sm text-slate-600 mt-3">
              Loading emergency request details...
            </Text>
          </View>
        ) : error || !data ? (
          <View className="bg-rose-50 rounded-3xl p-5 border border-rose-200">
            <Text className="text-base font-bold text-emergencyDark">
              Unable to Load Request
            </Text>
            <Text className="text-sm text-slate-700 mt-1">
              {error instanceof Error ? error.message : 'Request details unavailable.'}
            </Text>
            <Pressable
              onPress={() => router.replace('/(patient)')}
              className="min-h-[48px] bg-bgSurface rounded-xl items-center justify-center mt-4 border border-slate-300"
            >
              <Text className="text-sm font-semibold text-slate-800">
                Back to Patient Home
              </Text>
            </Pressable>
          </View>
        ) : (
          <>
            {/* Status Card */}
            <View className="bg-bgSurface rounded-3xl p-5 border border-slate-200">
              <View className="flex-row items-center justify-between mb-2">
                <Text className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                  Emergency Status
                </Text>
                {data.request.is_simulated ? <SimulatedBadge /> : null}
              </View>
              <Text className="text-2xl font-bold text-slate-900">
                {STATUS_LABELS[data.request.status] ?? data.request.status}
              </Text>
              <Text className="text-sm text-slate-600 mt-1">
                Type: {data.request.emergency_type.toUpperCase()}
                {data.request.distance_meters !== null
                  ? ` • ${(data.request.distance_meters / 1000).toFixed(2)} km away`
                  : ''}
              </Text>
            </View>

            {/* Assigned Simulated Ambulance Card */}
            {data.ambulance ? (
              <View className="bg-bgSurface rounded-3xl p-5 border border-slate-200">
                <View className="flex-row items-center justify-between mb-2">
                  <Text className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                    Assigned Unit
                  </Text>
                  {data.ambulance.is_simulated ? <SimulatedBadge label="SIMULATED UNIT" /> : null}
                </View>
                <Text className="text-xl font-bold text-slate-900">
                  {data.ambulance.vehicle_number} ({data.ambulance.vehicle_type})
                </Text>
                <Text className="text-sm text-slate-600 mt-1">
                  Driver: {data.ambulance.driver_name}
                </Text>
                <Text className="text-xs text-slate-500 mt-2">
                  Live map tracking & dynamic route ETA will be enabled in Phase 3D.
                </Text>
              </View>
            ) : null}

            {cancelError ? (
              <View className="bg-rose-50 border border-rose-200 rounded-2xl p-3.5">
                <Text className="text-sm text-emergencyDark">{cancelError}</Text>
              </View>
            ) : null}

            {/* Pre-arrival Cancel Button */}
            {canCancel ? (
              <Pressable
                onPress={handleCancel}
                disabled={cancelling}
                className="min-h-[52px] rounded-2xl bg-slate-200 items-center justify-center active:bg-slate-300"
              >
                {cancelling ? (
                  <ActivityIndicator color="#0F172A" />
                ) : (
                  <Text className="text-base font-semibold text-slate-800">
                    Cancel Ambulance Request
                  </Text>
                )}
              </Pressable>
            ) : (
              <Pressable
                onPress={() => router.replace('/(patient)')}
                className="min-h-[52px] rounded-2xl bg-info items-center justify-center"
              >
                <Text className="text-base font-bold text-white">
                  Back to Patient Home
                </Text>
              </Pressable>
            )}

            {/* Real Emergency Disclaimer */}
            <View className="bg-amber-50 rounded-2xl p-4 border border-amber-200">
              <Text className="text-xs font-bold text-amber-900">
                PROTOTYPE NOTICE — NOT FOR REAL EMERGENCIES
              </Text>
              <Text className="text-xs text-amber-800 mt-1 leading-4">
                ResQNow is a simulated college demonstration prototype. For real medical emergencies in India, call 108 or 112 immediately.
              </Text>
              <Pressable
                onPress={() => void Linking.openURL('tel:108')}
                className="min-h-[44px] rounded-xl bg-amber-200/80 items-center justify-center mt-3"
              >
                <Text className="text-xs font-bold text-amber-950">
                  Call 108 (Real Emergency)
                </Text>
              </Pressable>
            </View>
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}
