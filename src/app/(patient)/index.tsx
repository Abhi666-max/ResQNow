import {
  Camera,
  type CameraRef,
  GeoJSONSource,
  Layer,
  Map,
} from '@maplibre/maplibre-react-native';
import { useQuery } from '@tanstack/react-query';
import { type Href, useRouter } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  Linking,
  Modal,
  Pressable,
  ScrollView,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { EmergencySOSButton } from '@/components/EmergencySOSButton';
import { EmergencyTypeChips } from '@/components/EmergencyTypeChips';
import { HospitalVerificationModal } from '@/components/HospitalVerificationModal';
import { PickupLocationModal } from '@/components/PickupLocationModal';
import { ResQNowLogo } from '@/components/ResQNowLogo';
import { useLocation } from '@/hooks/useLocation';
import { fetchNearbyAmbulanceSummary } from '@/services/ambulances';
import {
  type EmergencyRequestRow,
  fetchActivePatientRequest,
  fetchPatientRequestHistory,
  requestSimulatedAmbulance,
} from '@/services/dispatch';
import { useAuthStore } from '@/stores/authStore';
import type { EmergencyType } from '@/types/domain';

const OPENFREEMAP_STYLE_URL = 'https://tiles.openfreemap.org/styles/liberty';

export default function PatientHomeScreen() {
  const profile = useAuthStore((s) => s.profile);
  const user = useAuthStore((s) => s.user);
  const signOut = useAuthStore((s) => s.signOut);

  const router = useRouter();
  const cameraRef = useRef<CameraRef>(null);
  const lastCheckSeqRef = useRef(0);
  const bookingInFlightRef = useRef(false);
  const [signingOut, setSigningOut] = useState(false);
  const [pickupModalVisible, setPickupModalVisible] = useState(false);
  const [hospitalVerifyVisible, setHospitalVerifyVisible] = useState(false);
  const [confirmSosVisible, setConfirmSosVisible] = useState(false);
  const [emergencyType, setEmergencyType] = useState<EmergencyType>('general');
  const [dispatching, setDispatching] = useState(false);
  const [dispatchError, setDispatchError] = useState<string | null>(null);
  const [noAmbulance, setNoAmbulance] = useState(false);

  const {
    status: locationStatus,
    coords,
    hasFix,
    locationLabel,
    error: locationError,
    refreshLocation,
    setManualLocation,
  } = useLocation();

  const canQueryNearby =
    hasFix &&
    (locationStatus === 'granted' ||
      locationStatus === 'manual' ||
      locationStatus === 'demo');

  useEffect(() => {
    if (
      hasFix &&
      (locationStatus === 'granted' ||
        locationStatus === 'demo' ||
        locationStatus === 'manual')
    ) {
      cameraRef.current?.flyTo({
        center: [coords.lng, coords.lat],
        zoom: 14,
        duration: 500,
      });
    }
  }, [locationStatus, hasFix, coords.lat, coords.lng]);

  const {
    data: nearbyAmbulances = [],
    isLoading: nearbyLoading,
    error: nearbyError,
    refetch: refetchNearby,
  } = useQuery({
    queryKey: ['nearby-ambulances', coords.lat.toFixed(3), coords.lng.toFixed(3)],
    queryFn: () => fetchNearbyAmbulanceSummary(coords.lat, coords.lng),
    enabled: canQueryNearby,
    staleTime: 15_000,
  });

  const {
    data: recentTrips = [],
    isLoading: historyLoading,
    error: historyError,
  } = useQuery<EmergencyRequestRow[]>({
    queryKey: ['patient-history', user?.id],
    queryFn: () => fetchPatientRequestHistory(user!.id),
    enabled: Boolean(user?.id),
    staleTime: 30_000,
  });

  const patientGeoJson = useMemo(
    () => ({
      type: 'FeatureCollection' as const,
      features: hasFix
        ? [
            {
              type: 'Feature' as const,
              geometry: {
                type: 'Point' as const,
                coordinates: [coords.lng, coords.lat],
              },
              properties: { kind: locationStatus === 'manual' ? 'manual' : 'gps' },
            },
          ]
        : [],
    }),
    [hasFix, coords.lat, coords.lng, locationStatus]
  );

  const ambulancesGeoJson = useMemo(
    () => ({
      type: 'FeatureCollection' as const,
      features: nearbyAmbulances.map((amb, idx) => ({
        type: 'Feature' as const,
        id: `amb-${idx}`,
        geometry: {
          type: 'Point' as const,
          coordinates: [amb.approx_lng, amb.approx_lat],
        },
        properties: {
          vehicle_type: amb.vehicle_type,
          is_simulated: amb.is_simulated ? 1 : 0,
        },
      })),
    }),
    [nearbyAmbulances]
  );

  useEffect(() => {
    if (!user?.id) return;
    let cancelled = false;

    const checkActive = async () => {
      if (bookingInFlightRef.current) return;
      const seq = ++lastCheckSeqRef.current;
      try {
        const active = await fetchActivePatientRequest(user.id);
        if (cancelled || bookingInFlightRef.current || seq !== lastCheckSeqRef.current) {
          return;
        }
        if (active) {
          router.replace(`/(patient)/tracking?requestId=${active.id}` as Href);
        }
      } catch {
        // Non-blocking check on mount/resume
      }
    };

    void checkActive();
    const sub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        void checkActive();
      }
    });
    return () => {
      cancelled = true;
      sub.remove();
    };
  }, [user?.id, router]);

  const handleSOS = async () => {
    if (dispatching || !hasFix) return;
    bookingInFlightRef.current = true;
    lastCheckSeqRef.current += 1;
    setDispatching(true);
    setDispatchError(null);
    setNoAmbulance(false);

    try {
      const result = await requestSimulatedAmbulance({
        lat: coords.lat,
        lng: coords.lng,
        emergencyType,
      });

      if (result.reason === 'DUPLICATE_ACTIVE_REQUEST' && result.request_id) {
        router.replace(`/(patient)/tracking?requestId=${result.request_id}` as Href);
        return;
      }

      if (result.assigned && result.request_id) {
        router.replace(`/(patient)/tracking?requestId=${result.request_id}` as Href);
        return;
      }

      if (result.status === 'no_ambulance' || result.reason === 'NO_AMBULANCE_AVAILABLE') {
        setNoAmbulance(true);
        return;
      }

      setDispatchError('Unable to assign a simulated ambulance. Please try again.');
    } catch (err) {
      setDispatchError(
        err instanceof Error ? err.message : 'Emergency dispatch failed. Please retry.'
      );
    } finally {
      bookingInFlightRef.current = false;
      setDispatching(false);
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

  const getStatusTitle = (): string => {
    switch (locationStatus) {
      case 'loading':
        return 'Getting Location...';
      case 'granted':
        return `GPS Active • ${nearbyAmbulances.length} nearby unit(s)`;
      case 'demo':
        return `Keystone Campus Selected • ${nearbyAmbulances.length} nearby unit(s)`;
      case 'manual':
        return `Manual Pin Selected • ${nearbyAmbulances.length} nearby unit(s)`;
      case 'denied':
      case 'permanently_denied':
        return 'GPS Permission Denied';
      case 'unavailable':
        return 'Location Unavailable';
    }
  };

  return (
    <SafeAreaView className="flex-1 bg-bgPrimary">
      <View className="px-4 py-3 flex-row items-center justify-between bg-bgSurface border-b border-slate-200">
        <View className="flex-row items-center gap-2.5">
          <ResQNowLogo size="sm" />
          <Text className="text-lg font-extrabold text-slate-900">
            Emergency Assistance
          </Text>
        </View>
        <Pressable
          onPress={() => router.push('/(patient)/profile' as Href)}
          accessibilityLabel="Open Profile"
          className="w-10 h-10 rounded-full bg-slate-100 border border-slate-200 items-center justify-center active:bg-slate-200"
        >
          <Text className="text-sm font-bold text-slate-800">
            {(profile?.full_name?.[0] ?? user?.email?.[0] ?? 'U').toUpperCase()}
          </Text>
        </Pressable>
      </View>

      <View className="flex-1">
        {/* MapLibre Patient & Nearby Ambulance Map */}
        <View className="flex-1 min-h-[260px] relative">
          <Map
            style={{ flex: 1 }}
            mapStyle={OPENFREEMAP_STYLE_URL}
            onPress={(e) => {
              const lngLat = e.nativeEvent?.lngLat;
              if (lngLat && lngLat.length === 2) {
                setManualLocation({ lat: lngLat[1], lng: lngLat[0] });
              }
            }}
          >
            <Camera
              ref={cameraRef}
              initialViewState={{
                center: [coords.lng, coords.lat],
                zoom: 13.5,
              }}
            />

            <GeoJSONSource id="patient-location-source" data={patientGeoJson}>
              <Layer
                id="patient-location-halo"
                type="circle"
                paint={{
                  'circle-radius': 14,
                  'circle-color': locationStatus === 'manual' ? '#F59E0B' : '#2563EB',
                  'circle-opacity': 0.22,
                }}
              />
              <Layer
                id="patient-location-dot"
                type="circle"
                paint={{
                  'circle-radius': 7,
                  'circle-color': locationStatus === 'manual' ? '#F59E0B' : '#2563EB',
                  'circle-stroke-width': 2.5,
                  'circle-stroke-color': '#FFFFFF',
                }}
              />
            </GeoJSONSource>

            <GeoJSONSource id="nearby-ambulances-source" data={ambulancesGeoJson}>
              <Layer
                id="nearby-ambulances-layer"
                type="circle"
                paint={{
                  'circle-radius': 8,
                  'circle-color': [
                    'case',
                    ['==', ['get', 'is_simulated'], 1],
                    '#7C3AED',
                    '#10B981',
                  ],
                  'circle-stroke-width': 2,
                  'circle-stroke-color': '#FFFFFF',
                }}
              />
            </GeoJSONSource>
          </Map>

          {/* Floating GPS / Manual Pin Status Pill */}
          <View
            pointerEvents="box-none"
            className="absolute top-3 left-3 right-3"
          >
            <View className="bg-bgSurface/95 rounded-2xl px-3.5 py-2.5 border border-slate-200 flex-row items-center justify-between">
              <View className="flex-1 pr-2">
                <Text className="text-xs font-semibold text-slate-900">
                  {getStatusTitle()}
                </Text>
                {hasFix ? (
                  <Text className="text-[11px] text-slate-500 mt-0.5">
                    {coords.lat.toFixed(5)}, {coords.lng.toFixed(5)} • Tap map to move pin
                  </Text>
                ) : null}
                {locationError ? (
                  <Text className="text-[11px] text-emergencyDark mt-0.5">
                    {locationError}
                  </Text>
                ) : nearbyError ? (
                  <Text className="text-[11px] text-emergencyDark mt-0.5">
                    {nearbyError instanceof Error ? nearbyError.message : 'Nearby lookup failed'}
                  </Text>
                ) : null}
              </View>

              <Pressable
                onPress={() => {
                  void refreshLocation();
                  if (canQueryNearby) void refetchNearby();
                }}
                disabled={locationStatus === 'loading'}
                className="min-h-[44px] px-3.5 rounded-xl bg-slate-100 items-center justify-center active:bg-slate-200"
              >
                {locationStatus === 'loading' || nearbyLoading ? (
                  <ActivityIndicator size="small" color="#0F172A" />
                ) : (
                  <Text className="text-xs font-semibold text-slate-800">Refresh GPS</Text>
                )}
              </Pressable>
            </View>
          </View>
        </View>

        {/* Bottom Action Sheet */}
        <ScrollView
          className="max-h-[46%] bg-bgSurface border-t border-slate-200 rounded-t-3xl"
          contentContainerStyle={{ padding: 16, gap: 14 }}
        >

          {/* Pickup Location Selector Card */}
          <View className="flex-row items-center justify-between bg-blue-50 rounded-2xl p-3.5 border border-blue-200">
            <View className="flex-1 pr-2">
              <Text className="text-xs font-semibold uppercase tracking-wider text-blue-900">
                {locationStatus === 'demo'
                  ? 'Demo Pickup Location'
                  : locationStatus === 'manual'
                    ? 'Manual Pickup Location'
                    : 'GPS Pickup Location'}
              </Text>
              <Text className="text-xs text-slate-700 mt-0.5">
                {locationLabel ? `${locationLabel} • ` : ''}
                {hasFix
                  ? `${coords.lat.toFixed(4)}, ${coords.lng.toFixed(4)}`
                  : 'No location selected yet'}
              </Text>
            </View>
            <Pressable
              onPress={() => setPickupModalVisible(true)}
              className="min-h-[44px] px-3.5 rounded-xl bg-info items-center justify-center active:opacity-90"
            >
              <Text className="text-xs font-bold text-white">Set Pickup Location</Text>
            </Pressable>
          </View>

          {/* Emergency Type Selection */}
          <View>
            <View className="flex-row items-center justify-between mb-1.5">
              <Text className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Emergency Type
              </Text>
              <Pressable onPress={() => setHospitalVerifyVisible(true)}>
                <Text className="text-xs font-semibold text-info">
                  Verify Hospital Pins
                </Text>
              </Pressable>
            </View>
            <EmergencyTypeChips selected={emergencyType} onSelect={setEmergencyType} />
          </View>

          {/* SOS Dispatch Action */}
          <View className="gap-2.5">
            {dispatchError ? (
              <View className="bg-rose-50 border border-rose-200 rounded-2xl p-3">
                <Text className="text-xs text-emergencyDark">{dispatchError}</Text>
              </View>
            ) : null}

            {noAmbulance ? (
              <View className="bg-amber-50 border border-amber-200 rounded-2xl p-3.5">
                <Text className="text-sm font-bold text-amber-900">
                  No Simulated Ambulance Available
                </Text>
                <Text className="text-xs text-amber-800 mt-1">
                  No simulated units are currently available within 25 km. For real emergencies, call 108 or 112.
                </Text>
                <Pressable
                  onPress={() => void Linking.openURL('tel:108')}
                  className="min-h-[44px] rounded-xl bg-amber-200/80 items-center justify-center mt-2.5"
                >
                  <Text className="text-xs font-bold text-amber-950">
                    Call 108 (Real Emergency)
                  </Text>
                </Pressable>
              </View>
            ) : null}

            <EmergencySOSButton
              onPress={() => setConfirmSosVisible(true)}
              disabled={!hasFix}
              loading={dispatching}
            />

            <View className="mt-2 pt-3 border-t border-slate-100 gap-2">
              <Text className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Recent Trips
              </Text>
              {historyLoading ? (
                <ActivityIndicator color="#0F172A" />
              ) : historyError ? (
                <Text className="text-xs text-emergencyDark">
                  Unable to load recent trips.
                </Text>
              ) : recentTrips.length === 0 ? (
                <Text className="text-xs text-slate-500">No past trips yet.</Text>
              ) : (
                recentTrips.map((trip) => (
                  <Pressable
                    key={trip.id}
                    onPress={() =>
                      router.push(`/(patient)/tracking?requestId=${trip.id}` as Href)
                    }
                    className="rounded-xl bg-slate-50 border border-slate-200 px-3 py-2 flex-row items-center justify-between active:bg-slate-100"
                  >
                    <View className="flex-1 pr-2">
                      <Text className="text-xs font-bold text-slate-800 uppercase">
                        {trip.emergency_type} • {trip.status.replace('_', ' ')}
                      </Text>
                      <Text className="text-[11px] text-slate-500">
                        {trip.hospital_name ?? `${trip.pickup_lat.toFixed(3)}, ${trip.pickup_lng.toFixed(3)}`}
                      </Text>
                    </View>
                    <Text className="text-[10px] font-semibold text-info">
                      {new Date(trip.requested_at).toLocaleDateString()} ›
                    </Text>
                  </Pressable>
                ))
              )}
            </View>
          </View>
        </ScrollView>
      </View>

      <PickupLocationModal
        visible={pickupModalVisible}
        currentCoords={coords}
        onClose={() => setPickupModalVisible(false)}
        onUseGps={() => void refreshLocation()}
        onConfirmManual={setManualLocation}
      />

      <HospitalVerificationModal
        visible={hospitalVerifyVisible}
        onClose={() => setHospitalVerifyVisible(false)}
      />

      <Modal
        visible={confirmSosVisible}
        transparent
        animationType="fade"
        onRequestClose={() => (dispatching ? undefined : setConfirmSosVisible(false))}
      >
        <View className="flex-1 bg-black/50 justify-center p-5">
          <View className="bg-bgSurface rounded-3xl p-6 border border-slate-200 gap-4">
            <View className="flex-row items-center justify-between">
              <Text className="text-lg font-extrabold text-slate-900">
                Confirm Emergency Request
              </Text>
              <Pressable
                onPress={() => setConfirmSosVisible(false)}
                disabled={dispatching}
                className="w-8 h-8 rounded-full bg-slate-100 items-center justify-center"
              >
                <Text className="text-xs font-bold text-slate-700">✕</Text>
              </Pressable>
            </View>

            <View className="rounded-2xl bg-slate-50 border border-slate-200 p-3.5 gap-1.5">
              <Text className="text-xs text-slate-500">
                Category:{' '}
                <Text className="font-bold text-slate-900 uppercase">
                  {emergencyType === 'trauma' ? 'Accident / Trauma' : emergencyType}
                </Text>
              </Text>
              <Text className="text-xs text-slate-500">
                Pickup:{' '}
                <Text className="font-semibold text-slate-800">
                  {coords.lat.toFixed(4)}, {coords.lng.toFixed(4)}
                </Text>
              </Text>
            </View>

            <Pressable
              onPress={() => {
                setConfirmSosVisible(false);
                void handleSOS();
              }}
              disabled={dispatching}
              className="min-h-[52px] rounded-2xl bg-emergency items-center justify-center active:bg-emergencyDark"
            >
              {dispatching ? (
                <ActivityIndicator color="#FFFFFF" />
              ) : (
                <Text className="text-sm font-bold text-white">
                  Confirm Emergency Request
                </Text>
              )}
            </Pressable>

            <Pressable
              onPress={() => setConfirmSosVisible(false)}
              disabled={dispatching}
              className="min-h-[42px] rounded-xl bg-slate-100 items-center justify-center"
            >
              <Text className="text-xs font-semibold text-slate-700">Cancel</Text>
            </Pressable>
          </View>
        </View>
      </Modal>

      {/* Bottom Navigation (Icon-Only) */}
      <View className="flex-row bg-bgSurface border-t border-slate-200 px-4 py-2">
        <Pressable
          accessibilityLabel="Home"
          className="flex-1 min-h-[44px] items-center justify-center"
        >
          <Text className="text-xl text-emergency">⌂</Text>
        </Pressable>
        <Pressable
          accessibilityLabel="Profile"
          onPress={() => router.push('/(patient)/profile' as Href)}
          className="flex-1 min-h-[44px] items-center justify-center"
        >
          <Text className="text-lg text-slate-400">👤</Text>
        </Pressable>
      </View>
    </SafeAreaView>
  );
}
