import * as Location from 'expo-location';
import { type Href, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  Linking,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { RoleHeaderBar } from '@/components/RoleHeaderBar';
import { SimulatedBadge } from '@/components/SimulatedBadge';
import { TripChatModal } from '@/components/TripChatModal';
import { DRIVER_STRINGS } from '@/i18n/driverStrings';
import {
  acceptDispatchOffer,
  advanceDriverTripStatus,
  type DriverActiveRequestRow,
  type DriverAmbulanceRow,
  fetchActiveDriverRequest,
  fetchDriverAmbulance,
  fetchDriverTripHistory,
  fetchPendingOfferForAmbulance,
  type PendingDispatchOffer,
  rejectAssignedDriverTrip,
  rejectOrExpireDispatchOffer,
  setDriverAvailability,
  updateDriverLocation,
} from '@/services/driver';
import { supabase } from '@/services/supabase';
import { useAuthStore } from '@/stores/authStore';
import { useDriverPrefsStore } from '@/stores/driverPrefsStore';

export default function DriverHomeScreen() {
  const router = useRouter();
  const profile = useAuthStore((s) => s.profile);
  const user = useAuthStore((s) => s.user);
  const signOut = useAuthStore((s) => s.signOut);
  const language = useDriverPrefsStore((s) => s.language);
  const t = DRIVER_STRINGS[language];

  const [signingOut, setSigningOut] = useState(false);
  const [loading, setLoading] = useState(true);
  const [toggling, setToggling] = useState(false);
  const [responding, setResponding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ambulance, setAmbulance] = useState<DriverAmbulanceRow | null>(null);
  const [pendingOffer, setPendingOffer] = useState<PendingDispatchOffer | null>(null);
  const [secondsLeft, setSecondsLeft] = useState<number>(0);
  const [activeTrip, setActiveTrip] = useState<DriverActiveRequestRow | null>(null);
  const [tripHistory, setTripHistory] = useState<DriverActiveRequestRow[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const [advancingTrip, setAdvancingTrip] = useState(false);
  const [chatVisible, setChatVisible] = useState(false);
  const [gpsStatus, setGpsStatus] = useState<'checking' | 'active' | 'denied'>('checking');
  const [locModalVisible, setLocModalVisible] = useState(false);
  const [manualLat, setManualLat] = useState('');
  const [manualLng, setManualLng] = useState('');
  const [manualLocError, setManualLocError] = useState<string | null>(null);
  const [savingLoc, setSavingLoc] = useState(false);
  const [locSource, setLocSource] = useState<'gps' | 'manual'>('gps');
  const expiredSentRef = useRef<string | null>(null);

  const refreshDriverState = useCallback(async (isRefresh = false) => {
    if (!user?.id) return;
    if (isRefresh) setRefreshing(true);
    try {
      const amb = await fetchDriverAmbulance(user.id);
      setAmbulance(amb);
      if (amb) {
        const [offer, trip, history] = await Promise.all([
          fetchPendingOfferForAmbulance(amb.id),
          fetchActiveDriverRequest(amb.id),
          fetchDriverTripHistory(amb.id),
        ]);
        setPendingOffer(offer);
        setActiveTrip(trip);
        setTripHistory(history);
      } else {
        setPendingOffer(null);
        setActiveTrip(null);
        setTripHistory([]);
      }
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load driver state.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [user?.id]);

  useEffect(() => {
    void refreshDriverState();
    const sub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        void refreshDriverState();
      }
    });
    return () => sub.remove();
  }, [refreshDriverState]);

  useEffect(() => {
    if (!ambulance?.id) return;
    const channel = supabase
      .channel(`driver-offers-${ambulance.id}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'dispatch_offers',
          filter: `ambulance_id=eq.${ambulance.id}`,
        },
        () => {
          void refreshDriverState();
        }
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'emergency_requests',
          filter: `ambulance_id=eq.${ambulance.id}`,
        },
        () => {
          void refreshDriverState();
        }
      )
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          void refreshDriverState();
        }
      });

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [ambulance?.id, refreshDriverState]);

  useEffect(() => {
    if (!pendingOffer) {
      setSecondsLeft(0);
      return;
    }

    const updateCountdown = () => {
      const remaining = Math.max(
        0,
        Math.ceil((new Date(pendingOffer.expires_at).getTime() - Date.now()) / 1000)
      );
      setSecondsLeft(remaining);
      if (remaining === 0 && expiredSentRef.current !== pendingOffer.id && !responding) {
        expiredSentRef.current = pendingOffer.id;
        void rejectOrExpireDispatchOffer(pendingOffer.id, 'OFFER_EXPIRED')
          .then(() => refreshDriverState())
          .catch(() => {
            // Non-fatal: next refresh will reconcile
          });
      }
    };

    updateCountdown();
    const id = setInterval(updateCountdown, 1000);
    return () => clearInterval(id);
  }, [pendingOffer, responding, refreshDriverState]);

  // Foreground GPS heartbeat every 10s while online so last_location_at stays fresh (< 60s)
  useEffect(() => {
    if (!ambulance?.id || ambulance.driver_availability !== 'online') return;
    let active = true;

    const sendHeartbeat = async () => {
      try {
        const perm = await Location.getForegroundPermissionsAsync();
        if (perm.status !== 'granted') {
          setGpsStatus('denied');
          return;
        }
        setGpsStatus('active');
        const pos = await Location.getCurrentPositionAsync({
          accuracy: Location.Accuracy.Balanced,
        });
        if (!active) return;
        await updateDriverLocation(
          ambulance.id,
          pos.coords.latitude,
          pos.coords.longitude,
          pos.coords.heading ?? 0
        );
      } catch {
        // Non-fatal heartbeat failure; next interval will retry
      }
    };

    void sendHeartbeat();
    const id = setInterval(() => {
      void sendHeartbeat();
    }, 10_000);

    return () => {
      active = false;
      clearInterval(id);
    };
  }, [ambulance?.id, ambulance?.driver_availability]);

  const handleToggleAvailability = async () => {
    if (!ambulance || toggling) return;
    setToggling(true);
    setError(null);
    try {
      const nextOnline = ambulance.driver_availability !== 'online';
      await setDriverAvailability(nextOnline);
      await refreshDriverState();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update availability.');
    } finally {
      setToggling(false);
    }
  };

  const handleAccept = async () => {
    if (!pendingOffer || responding) return;
    setResponding(true);
    setError(null);
    try {
      const res = await acceptDispatchOffer(pendingOffer.id);
      if (!res.accepted) {
        setError(res.reason ?? 'Offer is no longer available.');
      }
      await refreshDriverState();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to accept offer.');
    } finally {
      setResponding(false);
    }
  };

  const handleReject = async () => {
    if (!pendingOffer || responding) return;
    setResponding(true);
    setError(null);
    try {
      await rejectOrExpireDispatchOffer(pendingOffer.id, 'DRIVER_REJECTED');
      await refreshDriverState();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reject offer.');
    } finally {
      setResponding(false);
    }
  };

  const getNextTripStep = (
    status: string
  ): { next: 'en_route' | 'arrived' | 'in_transit' | 'completed'; label: string } | null => {
    if (status === 'assigned') return { next: 'en_route', label: 'Start En Route to Pickup' };
    if (status === 'en_route') return { next: 'arrived', label: 'Mark Arrived at Pickup' };
    if (status === 'arrived') return { next: 'in_transit', label: 'Start Hospital Transit' };
    if (status === 'in_transit') return { next: 'completed', label: 'Complete Trip at Hospital' };
    return null;
  };

  const handleAdvanceTrip = async () => {
    if (!activeTrip || advancingTrip) return;
    const step = getNextTripStep(activeTrip.status);
    if (!step) return;
    setAdvancingTrip(true);
    setError(null);
    try {
      await advanceDriverTripStatus(activeTrip.id, step.next);
      await refreshDriverState();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to advance trip status.');
    } finally {
      setAdvancingTrip(false);
    }
  };

  const handleRequestGps = async () => {
    const perm = await Location.requestForegroundPermissionsAsync();
    setGpsStatus(perm.status === 'granted' ? 'active' : 'denied');
  };

  const handleSaveManualLocation = async () => {
    if (!ambulance?.id || savingLoc) return;
    const lat = Number(manualLat.trim());
    const lng = Number(manualLng.trim());
    if (!Number.isFinite(lat) || lat < -90 || lat > 90) {
      setManualLocError('Latitude must be between -90 and 90.');
      return;
    }
    if (!Number.isFinite(lng) || lng < -180 || lng > 180) {
      setManualLocError('Longitude must be between -180 and 180.');
      return;
    }
    setSavingLoc(true);
    setManualLocError(null);
    try {
      await updateDriverLocation(ambulance.id, lat, lng, 0);
      setLocSource('manual');
      setLocModalVisible(false);
      await refreshDriverState(true);
    } catch (err) {
      setManualLocError(err instanceof Error ? err.message : 'Unable to update location.');
    } finally {
      setSavingLoc(false);
    }
  };

  const handleRejectAssignedTrip = async () => {
    if (!activeTrip || activeTrip.status !== 'assigned' || advancingTrip) return;
    setAdvancingTrip(true);
    setError(null);
    try {
      await rejectAssignedDriverTrip(activeTrip.id);
      await refreshDriverState();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reject assigned trip.');
    } finally {
      setAdvancingTrip(false);
    }
  };

  const handleSignOut = async () => {
    if (signingOut) return;
    setSigningOut(true);
    try {
      await signOut();
    } finally {
      setSigningOut(false);
    }
  };

  const isOnline = ambulance?.driver_availability === 'online';

  return (
    <SafeAreaView className="flex-1 bg-slate-50">
      <View className="flex-row items-center justify-between px-4 py-3 bg-white border-b border-slate-200">
        <View className="flex-row items-center gap-2.5">
          <Text className="text-lg font-heading font-extrabold text-slate-900">
            {t.driverConsole}
          </Text>
          <View
            className={`px-2.5 py-0.5 rounded-full ${
              isOnline ? 'bg-emerald-100' : 'bg-slate-100'
            }`}
          >
            <Text
              className={`text-[10px] font-extrabold uppercase tracking-wider ${
                isOnline ? 'text-emerald-800' : 'text-slate-600'
              }`}
            >
              {isOnline ? 'Online' : 'Offline'}
            </Text>
          </View>
        </View>

        <View className="flex-row items-center gap-2">
          <Pressable
            accessibilityLabel="Driver Profile"
            onPress={() => router.push('/(driver)/profile' as Href)}
            className="w-10 h-10 rounded-full bg-info items-center justify-center shadow-sm"
          >
            <Text className="text-sm font-extrabold text-white">
              {(profile?.full_name?.[0] ?? user?.email?.[0] ?? 'D').toUpperCase()}
            </Text>
          </Pressable>
        </View>
      </View>

      <ScrollView
        contentContainerStyle={{ padding: 16, gap: 16 }}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => void refreshDriverState(true)}
          />
        }
      >
        {/* 1. Driver Welcome & Availability Status */}
        <View className="bg-white rounded-3xl p-5 border border-slate-200 gap-4">
          <View className="flex-row items-center justify-between">
            <View className="flex-1 pr-3">
              <Text className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Welcome back
              </Text>
              <Text className="text-xl font-heading font-extrabold text-slate-900 mt-0.5">
                {profile?.full_name ?? 'ResQNow Driver'}
              </Text>
            </View>
            <View
              className={`px-3 py-1.5 rounded-full border ${
                isOnline
                  ? 'bg-emerald-50 border-emerald-200'
                  : 'bg-slate-100 border-slate-200'
              }`}
            >
              <Text
                className={`text-xs font-extrabold uppercase tracking-wider ${
                  isOnline ? 'text-emerald-700' : 'text-slate-600'
                }`}
              >
                {isOnline ? 'YOU ARE ONLINE' : 'OFFLINE'}
              </Text>
            </View>
          </View>

          {/* 2. Large Online / Offline Control */}
          {loading ? (
            <ActivityIndicator color="#0F172A" style={{ marginTop: 4 }} />
          ) : ambulance ? (
            <Pressable
              onPress={() => void handleToggleAvailability()}
              disabled={toggling}
              className={`min-h-[56px] rounded-2xl items-center justify-center shadow-sm ${
                isOnline
                  ? 'bg-slate-900 active:bg-slate-800'
                  : 'bg-emerald-600 active:bg-emerald-700'
              }`}
            >
              {toggling ? (
                <ActivityIndicator color="#FFFFFF" />
              ) : (
                <Text className="text-base font-extrabold text-white tracking-wide">
                  {isOnline ? 'GO OFFLINE' : 'GO ONLINE'}
                </Text>
              )}
            </Pressable>
          ) : null}
        </View>

        {/* 3. Assigned Ambulance Information Card */}
        <View className="bg-white rounded-3xl p-5 border border-slate-200 gap-3">
          <View className="flex-row items-center justify-between">
            <Text className="text-xs font-bold uppercase tracking-wider text-slate-500">
              Assigned Ambulance
            </Text>
            {ambulance ? (
              <View className="px-2.5 py-1 rounded-full bg-blue-50 border border-blue-200">
                <Text className="text-[11px] font-bold text-info uppercase">
                  {ambulance.vehicle_type}
                </Text>
              </View>
            ) : null}
          </View>

          {loading ? (
            <ActivityIndicator color="#0F172A" />
          ) : ambulance ? (
            <View className="rounded-2xl bg-slate-100 border border-slate-200 p-4 gap-2">
              <View className="flex-row items-center justify-between">
                <Text className="text-lg font-heading font-extrabold text-slate-900">
                  {ambulance.vehicle_number}
                </Text>
                <Text className="text-xs font-bold uppercase text-slate-700">
                  {ambulance.status.replace('_', ' ')}
                </Text>
              </View>
              <Text className="text-xs text-slate-600">
                ID: {ambulance.id.slice(0, 8)} • {ambulance.is_active ? 'Active Unit' : 'Inactive Unit'}
              </Text>
            </View>
          ) : (
            <View className="rounded-2xl bg-slate-100 border border-slate-200 p-4">
              <Text className="text-sm font-bold text-slate-800">
                Vehicle details unavailable
              </Text>
              <Text className="text-xs text-slate-500 mt-1">
                Contact your ResQNow administrator to link an ambulance to your driver account.
              </Text>
            </View>
          )}
        </View>

        {/* 4. Current Location Card */}
        {ambulance ? (
          <View className="bg-white rounded-3xl p-5 border border-slate-200 gap-3">
            <View className="flex-row items-center justify-between">
              <Text className="text-xs font-bold uppercase tracking-wider text-slate-500">
                Current Location
              </Text>
              <View
                className={`px-2.5 py-0.5 rounded-full border ${
                  gpsStatus === 'active'
                    ? 'bg-emerald-50 border-emerald-200'
                    : gpsStatus === 'denied'
                      ? 'bg-rose-50 border-rose-200'
                      : 'bg-slate-100 border-slate-200'
                }`}
              >
                <Text
                  className={`text-[10px] font-bold uppercase ${
                    gpsStatus === 'active'
                      ? 'text-emerald-700'
                      : gpsStatus === 'denied'
                        ? 'text-emergencyDark'
                        : 'text-slate-600'
                  }`}
                >
                  {locSource === 'manual'
                    ? 'Manual'
                    : gpsStatus === 'active'
                      ? 'Live GPS'
                      : gpsStatus === 'denied'
                        ? 'GPS Denied'
                        : 'Checking GPS'}
                </Text>
              </View>
            </View>

            <View className="rounded-2xl bg-slate-100 border border-slate-200 p-3.5 gap-1">
              <Text
                style={{ fontVariant: ['tabular-nums'] }}
                className="text-sm font-bold text-slate-900"
              >
                {ambulance.lat.toFixed(5)}, {ambulance.lng.toFixed(5)}
              </Text>
              <Text className="text-[11px] text-slate-500">
                Updated {new Date(ambulance.last_location_at).toLocaleTimeString()}
              </Text>
            </View>

            <View className="flex-row gap-2.5">
              <Pressable
                onPress={() => void handleRequestGps()}
                className="flex-1 min-h-[44px] rounded-xl bg-info items-center justify-center px-3"
              >
                <Text className="text-xs font-bold text-white">USE CURRENT LOCATION</Text>
              </Pressable>
              <Pressable
                onPress={() => {
                  setManualLat(String(ambulance.lat));
                  setManualLng(String(ambulance.lng));
                  setManualLocError(null);
                  setLocModalVisible(true);
                }}
                className="flex-1 min-h-[44px] rounded-xl bg-slate-100 border border-slate-200 items-center justify-center px-3"
              >
                <Text className="text-xs font-bold text-slate-800">CHOOSE LOCATION</Text>
              </Pressable>
            </View>
          </View>
        ) : null}

        {error ? (
          <View className="bg-rose-50 border border-rose-200 rounded-2xl p-3.5">
            <Text className="text-xs font-medium text-emergencyDark">{error}</Text>
          </View>
        ) : null}

        {pendingOffer ? (
          <View className="bg-white rounded-3xl p-5 border-2 border-emergency gap-3">
            <View className="flex-row items-center justify-between">
              <Text className="text-base font-bold text-slate-900">
                Incoming Dispatch Offer
              </Text>
              <View className="px-3 py-1 rounded-full bg-rose-100">
                <Text
                  style={{ fontVariant: ['tabular-nums'] }}
                  className="text-xs font-bold text-emergencyDark"
                >
                  {secondsLeft}s
                </Text>
              </View>
            </View>

            <Text className="text-sm font-semibold text-slate-800 uppercase">
              Emergency: {pendingOffer.emergency_type ?? 'general'}
            </Text>
            <Text className="text-xs text-slate-600">
              Pickup:{' '}
              {pendingOffer.pickup_address ??
                (pendingOffer.pickup_lat != null && pendingOffer.pickup_lng != null
                  ? `${pendingOffer.pickup_lat.toFixed(4)}, ${pendingOffer.pickup_lng.toFixed(4)}`
                  : 'Coordinates pending')}
            </Text>

            <View className="flex-row gap-3 mt-1">
              <Pressable
                onPress={() => void handleReject()}
                disabled={responding}
                className="flex-1 min-h-[48px] rounded-2xl bg-slate-200 items-center justify-center"
              >
                <Text className="text-sm font-bold text-slate-800">Reject</Text>
              </Pressable>
              <Pressable
                onPress={() => void handleAccept()}
                disabled={responding}
                className="flex-1 min-h-[48px] rounded-2xl bg-emerald-600 items-center justify-center"
              >
                {responding ? (
                  <ActivityIndicator color="#FFFFFF" />
                ) : (
                  <Text className="text-sm font-bold text-white">Accept</Text>
                )}
              </Pressable>
            </View>
          </View>
        ) : activeTrip ? (
          <View className="bg-white rounded-3xl p-5 border border-available/60 gap-3">
            <View className="flex-row items-center justify-between">
              <Text className="text-base font-bold text-slate-900">
                Active Assignment
              </Text>
              <View className="px-2.5 py-1 rounded-full bg-emerald-100">
                <Text className="text-[11px] font-bold text-emerald-900 uppercase">
                  {activeTrip.status.replace('_', ' ')}
                </Text>
              </View>
            </View>
            <Text className="text-xs font-semibold text-slate-700 uppercase">
              Emergency: {activeTrip.emergency_type}
            </Text>
            <Text className="text-xs text-slate-600">
              Pickup:{' '}
              {activeTrip.pickup_address ??
                `${activeTrip.pickup_lat.toFixed(4)}, ${activeTrip.pickup_lng.toFixed(4)}`}
            </Text>
            {activeTrip.hospital_name ? (
              <Text className="text-xs text-slate-600">
                Hospital: {activeTrip.hospital_name}
              </Text>
            ) : null}
            {(() => {
              const navLat =
                activeTrip.status === 'in_transit' && activeTrip.hospital_lat != null
                  ? activeTrip.hospital_lat
                  : activeTrip.pickup_lat;
              const navLng =
                activeTrip.status === 'in_transit' && activeTrip.hospital_lng != null
                  ? activeTrip.hospital_lng
                  : activeTrip.pickup_lng;
              const navLabel =
                activeTrip.status === 'in_transit' ? 'Navigate to Hospital' : 'Navigate to Pickup';
              return (
                <Pressable
                  onPress={() => void Linking.openURL(`geo:${navLat},${navLng}?q=${navLat},${navLng}`)}
                  className="min-h-[42px] rounded-2xl bg-slate-100 border border-slate-200 items-center justify-center"
                >
                  <Text className="text-xs font-bold text-slate-700">{navLabel}</Text>
                </Pressable>
              );
            })()}
            {(() => {
              const step = getNextTripStep(activeTrip.status);
              if (!step) return null;
              return (
                <Pressable
                  onPress={() => void handleAdvanceTrip()}
                  disabled={advancingTrip}
                  className="min-h-[48px] rounded-2xl bg-info items-center justify-center mt-1"
                >
                  {advancingTrip ? (
                    <ActivityIndicator color="#FFFFFF" />
                  ) : (
                    <Text className="text-sm font-bold text-white">{step.label}</Text>
                  )}
                </Pressable>
              );
            })()}
            {activeTrip.status === 'assigned' ? (
              <Pressable
                onPress={() => void handleRejectAssignedTrip()}
                disabled={advancingTrip}
                className="min-h-[42px] rounded-2xl bg-slate-100 border border-slate-200 items-center justify-center"
              >
                <Text className="text-xs font-semibold text-slate-600">
                  Release / Reassign Trip
                </Text>
              </Pressable>
            ) : null}
            <Pressable
              onPress={() => router.push(`/(driver)/chat?requestId=${activeTrip.id}` as Href)}
              className="min-h-[42px] rounded-2xl bg-slate-900 items-center justify-center"
            >
              <Text className="text-xs font-bold text-white">Message User</Text>
            </Pressable>
          </View>
        ) : (
          <View className="bg-white rounded-3xl p-5 border border-slate-200">
            <Text className="text-sm font-semibold text-slate-700">
              {isOnline
                ? 'Waiting for incoming simulated dispatch offers...'
                : 'Go Online to receive incoming simulated dispatch offers.'}
            </Text>
          </View>
        )}
      </ScrollView>

      {/* Ride-Hailing Style Incoming Dispatch Offer Popup */}
      <Modal visible={Boolean(pendingOffer)} transparent animationType="slide">
        <View className="flex-1 bg-black/55 justify-end p-4">
          <View className="bg-white rounded-3xl p-6 border-2 border-emergency gap-4">
            <View className="flex-row items-center justify-between">
              <View>
                <Text className="text-xs font-bold uppercase tracking-wider text-emergency">
                  Incoming Dispatch Offer
                </Text>
                <Text className="text-xl font-extrabold text-slate-900 mt-0.5 uppercase">
                  {pendingOffer?.emergency_type ?? 'general'} Emergency
                </Text>
              </View>
              <View className="px-3.5 py-1.5 rounded-full bg-rose-100">
                <Text
                  style={{ fontVariant: ['tabular-nums'] }}
                  className="text-sm font-extrabold text-emergencyDark"
                >
                  {secondsLeft}s
                </Text>
              </View>
            </View>

            <View className="rounded-2xl bg-slate-100 border border-slate-200 p-3.5 gap-1">
              <Text className="text-xs font-semibold text-slate-500">Pickup Location</Text>
              <Text className="text-sm font-bold text-slate-900">
                {pendingOffer?.pickup_address ??
                  (pendingOffer?.pickup_lat != null && pendingOffer?.pickup_lng != null
                    ? `${pendingOffer.pickup_lat.toFixed(4)}, ${pendingOffer.pickup_lng.toFixed(4)}`
                    : 'Coordinates pending')}
              </Text>
            </View>

            <View className="flex-row gap-3">
              <Pressable
                onPress={() => void handleReject()}
                disabled={responding}
                className="flex-1 min-h-[54px] rounded-2xl bg-slate-200 items-center justify-center"
              >
                <Text className="text-base font-bold text-slate-800">Decline</Text>
              </Pressable>
              <Pressable
                onPress={() => void handleAccept()}
                disabled={responding}
                className="flex-1 min-h-[54px] rounded-2xl bg-emerald-600 items-center justify-center"
              >
                {responding ? (
                  <ActivityIndicator color="#FFFFFF" />
                ) : (
                  <Text className="text-base font-bold text-white">Accept</Text>
                )}
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>

      {/* Manual Coordinate Update Modal */}
      <Modal
        visible={locModalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => (savingLoc ? undefined : setLocModalVisible(false))}
      >
        <View className="flex-1 bg-black/50 justify-center p-5">
          <View className="bg-white rounded-3xl p-5 border border-slate-200 gap-3">
            <Text className="text-lg font-bold text-slate-900">
              Update Ambulance Location
            </Text>
            {manualLocError ? (
              <Text className="text-xs font-medium text-emergencyDark">{manualLocError}</Text>
            ) : null}
            <View className="flex-row gap-2 mb-1">
              <Pressable
                onPress={() => {
                  setManualLat('18.4555');
                  setManualLng('73.9329');
                }}
                className="flex-1 py-2 px-3 rounded-xl bg-slate-100 border border-slate-200 items-center"
              >
                <Text className="text-xs font-semibold text-slate-700">Handewadi Chowk</Text>
              </Pressable>
              <Pressable
                onPress={() => {
                  setManualLat('18.472233');
                  setManualLng('73.935759');
                }}
                className="flex-1 py-2 px-3 rounded-xl bg-slate-100 border border-slate-200 items-center"
              >
                <Text className="text-xs font-semibold text-slate-700">JSPM Chowk</Text>
              </Pressable>
            </View>
            <View>
              <Text className="text-xs font-semibold text-slate-600 mb-1">Latitude</Text>
              <TextInput
                value={manualLat}
                onChangeText={setManualLat}
                keyboardType="numeric"
                placeholder="18.4555"
                className="rounded-xl border border-slate-300 px-3 py-2.5 text-sm text-slate-900"
              />
            </View>
            <View>
              <Text className="text-xs font-semibold text-slate-600 mb-1">Longitude</Text>
              <TextInput
                value={manualLng}
                onChangeText={setManualLng}
                keyboardType="numeric"
                placeholder="73.9329"
                className="rounded-xl border border-slate-300 px-3 py-2.5 text-sm text-slate-900"
              />
            </View>
            <View className="flex-row gap-3 mt-1">
              <Pressable
                onPress={() => setLocModalVisible(false)}
                disabled={savingLoc}
                className="flex-1 min-h-[46px] rounded-xl bg-slate-100 items-center justify-center"
              >
                <Text className="text-sm font-semibold text-slate-800">Cancel</Text>
              </Pressable>
              <Pressable
                onPress={() => void handleSaveManualLocation()}
                disabled={savingLoc}
                className="flex-1 min-h-[46px] rounded-xl bg-info items-center justify-center"
              >
                {savingLoc ? (
                  <ActivityIndicator color="#FFFFFF" />
                ) : (
                  <Text className="text-sm font-bold text-white">Save</Text>
                )}
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>

      {activeTrip && user?.id ? (
        <TripChatModal
          visible={chatVisible}
          onClose={() => setChatVisible(false)}
          requestId={activeTrip.id}
          userId={user.id}
          senderRole="driver"
          canSend={['assigned', 'en_route', 'arrived', 'in_transit'].includes(activeTrip.status)}
          title="Chat with User"
        />
      ) : null}
    </SafeAreaView>
  );
}
