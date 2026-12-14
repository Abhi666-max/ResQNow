import {
  Camera,
  type CameraRef,
  GeoJSONSource,
  Layer,
  Map,
} from '@maplibre/maplibre-react-native';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { EditProfileModal } from '@/components/EditProfileModal';
import { EmergencyTypeChips } from '@/components/EmergencyTypeChips';
import { RoleHeaderBar } from '@/components/RoleHeaderBar';
import { useLocation } from '@/hooks/useLocation';
import { fetchNearbyAmbulanceSummary } from '@/services/ambulances';
import { useAuthStore } from '@/stores/authStore';
import type { EmergencyType } from '@/types/domain';

const OPENFREEMAP_STYLE_URL = 'https://tiles.openfreemap.org/styles/liberty';

export default function PatientHomeScreen() {
  const profile = useAuthStore((s) => s.profile);
  const user = useAuthStore((s) => s.user);
  const signOut = useAuthStore((s) => s.signOut);

  const cameraRef = useRef<CameraRef>(null);
  const [signingOut, setSigningOut] = useState(false);
  const [editVisible, setEditVisible] = useState(false);
  const [emergencyType, setEmergencyType] = useState<EmergencyType>('general');

  const {
    status: locationStatus,
    coords,
    hasFix,
    error: locationError,
    refreshLocation,
    setManualLocation,
  } = useLocation();

  const canQueryNearby =
    hasFix && (locationStatus === 'granted' || locationStatus === 'manual');

  useEffect(() => {
    if (locationStatus === 'granted' && hasFix) {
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

          {/* Emergency Type Selection */}
          <View>
            <Text className="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-1.5">
              Emergency Type
            </Text>
            <EmergencyTypeChips selected={emergencyType} onSelect={setEmergencyType} />
          </View>

          {/* SOS Button (Dispatch Intentionally Unwired) */}
          <View className="bg-rose-50 rounded-2xl p-3.5 border border-rose-200">
            <View className="min-h-[52px] rounded-2xl bg-slate-200 items-center justify-center">
              <Text className="text-base font-bold text-slate-600">
                SOS Dispatch (Coming Soon — Guarded)
              </Text>
            </View>
            <Text className="text-[11px] text-slate-600 text-center mt-2">
              Selected: {emergencyType.toUpperCase()} • Live dispatch is disabled until simulated-only backend guard is enabled.
            </Text>
          </View>
        </ScrollView>
      </View>

      <EditProfileModal
        visible={editVisible}
        onClose={() => setEditVisible(false)}
      />
    </SafeAreaView>
  );
}
