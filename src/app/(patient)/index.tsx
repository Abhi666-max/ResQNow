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
  Pressable,
  ScrollView,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { EditProfileModal } from '@/components/EditProfileModal';
import { EmergencySOSButton } from '@/components/EmergencySOSButton';
import { EmergencyTypeChips } from '@/components/EmergencyTypeChips';
import { HospitalVerificationModal } from '@/components/HospitalVerificationModal';
import { PickupLocationModal } from '@/components/PickupLocationModal';
import { RoleHeaderBar } from '@/components/RoleHeaderBar';
import { useLocation } from '@/hooks/useLocation';
import { fetchNearbyAmbulanceSummary } from '@/services/ambulances';
import {
  fetchActivePatientRequest,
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
  const [editVisible, setEditVisible] = useState(false);
  const [pickupModalVisible, setPickupModalVisible] = useState(false);
  const [hospitalVerifyVisible, setHospitalVerifyVisible] = useState(false);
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
    setDemoLocation,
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
      <RoleHeaderBar
        role="patient"
        onSignOut={handleSignOut}
        isSigningOut={signingOut}
      />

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

        {/* Bottom Action & Profile Sheet */}
        <ScrollView
          className="max-h-[46%] bg-bgSurface border-t border-slate-200 rounded-t-3xl"
          contentContainerStyle={{ padding: 16, gap: 14 }}
        >
          {/* Patient Profile Summary (Phase 3A Preserved) */}
          <View className="flex-row items-center justify-between bg-bgPrimary rounded-2xl p-3.5 border border-slate-200">
            <View className="flex-1 pr-2">
              <Text className="text-sm font-bold text-slate-900">
                {profile?.full_name || 'ResQNow Patient'}
              </Text>
              <Text className="text-xs text-slate-600">
                {user?.email ?? 'No email'} • {profile?.phone || 'No phone'}
              </Text>
            </View>
            <Pressable
              onPress={() => setEditVisible(true)}
              className="min-h-[44px] px-3.5 rounded-xl bg-bgSurface border border-slate-300 items-center justify-center"
            >
              <Text className="text-xs font-semibold text-slate-800">Edit Profile</Text>
            </Pressable>
          </View>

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
              onPress={() => void handleSOS()}
              disabled={!hasFix}
              loading={dispatching}
            />

            <Text className="text-[11px] text-slate-500 text-center">
              Simulated prototype • Dispatches only SIMULATED units • Real emergency: dial 108 / 112
            </Text>
          </View>
        </ScrollView>
      </View>

      <EditProfileModal
        visible={editVisible}
        onClose={() => setEditVisible(false)}
      />

      <PickupLocationModal
        visible={pickupModalVisible}
        currentCoords={coords}
        onClose={() => setPickupModalVisible(false)}
        onUseGps={() => void refreshLocation()}
        onSelectKeystone={setDemoLocation}
        onConfirmManual={setManualLocation}
      />

      <HospitalVerificationModal
        visible={hospitalVerifyVisible}
        onClose={() => setHospitalVerifyVisible(false)}
      />
    </SafeAreaView>
  );
}
