import MapLibre from '@/utils/maplibre';
import { useQuery } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
import { ETACountdownCard } from '@/components/ETACountdownCard';
import { RoleHeaderBar } from '@/components/RoleHeaderBar';
import { SimulatedBadge } from '@/components/SimulatedBadge';
import { AppButton } from '@/components/AppButton';
import { TripChatModal } from '@/components/TripChatModal';
import { TripMap } from '@/components/TripMap';
import { TripFeedbackCard } from '@/components/TripFeedbackCard';
import { useRealtimeTrip } from '@/hooks/useRealtimeTrip';
import { useSimulationTicker } from '@/hooks/useSimulationTicker';
import {
  cancelEmergencyRequest,
  expireStaleOfferForRequest,
  fetchRequestWithAmbulance,
  selectHospitalForRequest,
  startSimulatedHospitalTransit,
} from '@/services/dispatch';
import { fetchRouteEta, type RouteEtaResult } from '@/services/routing';
import { supabase } from '@/services/supabase';
import { useAuthStore } from '@/stores/authStore';
import {
  calculateBearingDegrees,
  computeRouteRemainingMeters,
  estimateEtaSeconds,
  haversineDistanceMeters,
  trimRouteFromPosition,
} from '@/utils/geo';

const OPENFREEMAP_STYLE_URL = 'https://tiles.openfreemap.org/styles/liberty';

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
  const user = useAuthStore((s) => s.user);

  const [signingOut, setSigningOut] = useState(false);
  const [chatVisible, setChatVisible] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [startingTransit, setStartingTransit] = useState(false);
  const [hospitalAddress, setHospitalAddress] = useState<string | null>(null);
  const [cancelError, setCancelError] = useState<string | null>(null);
  const [routeEta, setRouteEta] = useState<RouteEtaResult | null>(null);
  const lastRouteFetchRef = useRef<number>(0);
  const initializedSimRef = useRef<boolean>(false);
  const prevAmbulanceRef = useRef<{ lat: number; lng: number } | null>(null);
  const bearingRef = useRef<number>(0);
  const isExpiringRef = useRef<boolean>(false);

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['patient-request', requestId],
    queryFn: () => fetchRequestWithAmbulance(requestId as string),
    enabled: Boolean(requestId),
  });

  const driverId = data?.ambulance?.driver_id ?? null;
  const { data: driverProfile } = useQuery<{ full_name: string | null; phone: string | null } | null>({
    queryKey: ['driver-contact', requestId, driverId],
    enabled: Boolean(requestId && driverId),
    queryFn: async () => {
      const { data: row, error } = await supabase.rpc('get_assigned_driver_contact', {
        p_request_id: requestId!,
      });
      if (error || !row || typeof row !== 'object') {
        return null;
      }
      const contact = row as { full_name?: string | null; phone?: string | null };
      return {
        full_name: contact.full_name ?? null,
        phone: contact.phone ?? null,
      };
    },
  });

  const handleRealtimeUpdate = useCallback(() => {
    void refetch();
  }, [refetch]);

  const { realtimeStatus } = useRealtimeTrip({
    requestId,
    ambulanceId: data?.request.ambulance_id,
    onUpdate: handleRealtimeUpdate,
  });

  useSimulationTicker({
    requestId,
    isSimulated: Boolean(data?.request.is_simulated),
    status: data?.request.status,
    routePoints: routeEta?.route_points ?? null,
    onStepped: handleRealtimeUpdate,
  });

  // Cascade expired driver offers while searching ('requested')
  useEffect(() => {
    if (!requestId || data?.request.status !== 'requested') return;
    const id = setInterval(() => {
      if (isExpiringRef.current) return;
      isExpiringRef.current = true;
      void expireStaleOfferForRequest(requestId)
        .then(() => refetch())
        .catch(() => {
          // Non-fatal; next interval or Realtime update will reconcile
        })
        .finally(() => {
          isExpiringRef.current = false;
        });
    }, 5000);
    return () => clearInterval(id);
  }, [requestId, data?.request.status, refetch]);

  const lastRouteStatusRef = useRef<string | null>(null);

  // Fetch route & ETA on dispatch, immediately on status change (e.g. arrived -> in_transit),
  // and every 20 seconds while active.
  useEffect(() => {
    const req = data?.request;
    const amb = data?.ambulance;
    if (!req || !amb) return;
    if (req.status !== 'assigned' && req.status !== 'en_route' && req.status !== 'in_transit') {
      lastRouteStatusRef.current = req.status;
      setRouteEta(null);
      return;
    }

    const statusChanged = lastRouteStatusRef.current !== req.status;
    const now = Date.now();
    if (!statusChanged && lastRouteFetchRef.current > 0 && now - lastRouteFetchRef.current < 20_000) {
      return;
    }
    lastRouteFetchRef.current = now;
    lastRouteStatusRef.current = req.status;

    const isHospitalLeg = req.status === 'in_transit';
    const destLat = isHospitalLeg ? req.hospital_lat : req.pickup_lat;
    const destLng = isHospitalLeg ? req.hospital_lng : req.pickup_lng;
    if (destLat == null || destLng == null) {
      setRouteEta(null);
      return;
    }

    if (statusChanged) {
      setRouteEta(null);
    }

    const shouldInit = false;

    let active = true;
    void fetchRouteEta({
      originLat: amb.lat,
      originLng: amb.lng,
      destLat,
      destLng,
      requestId: req.id,
      initSimulation: shouldInit,
    })
      .then((res) => {
        if (active) setRouteEta(res);
      })
      .catch(() => {
        if (active && statusChanged) setRouteEta(null);
      });

    return () => {
      active = false;
    };
  }, [
    data?.request?.id,
    data?.request?.status,
    data?.request?.is_simulated,
    data?.request?.pickup_lat,
    data?.request?.pickup_lng,
    data?.request?.hospital_lat,
    data?.request?.hospital_lng,
    data?.ambulance?.lat,
    data?.ambulance?.lng,
  ]);

  const routeGeoJson = useMemo(() => {
    const status = data?.request?.status;
    if (
      status === 'arrived' ||
      status === 'completed' ||
      status === 'cancelled' ||
      !routeEta ||
      routeEta.route_points.length < 2
    ) {
      return {
        type: 'FeatureCollection' as const,
        features: [],
      };
    }

    const coords = data?.ambulance
      ? trimRouteFromPosition(routeEta.route_points, data.ambulance.lng, data.ambulance.lat)
      : routeEta.route_points;

    return {
      type: 'FeatureCollection' as const,
      features:
        coords.length >= 2
          ? [
              {
                type: 'Feature' as const,
                geometry: {
                  type: 'LineString' as const,
                  coordinates: coords,
                },
                properties: {},
              },
            ]
          : [],
    };
  }, [routeEta, data?.ambulance?.lat, data?.ambulance?.lng, data?.request?.status]);

  const { liveDistanceMeters, liveEtaSeconds } = useMemo(() => {
    const req = data?.request;
    const amb = data?.ambulance;
    const status = req?.status;

    if (status === 'completed' || status === 'arrived') {
      return { liveDistanceMeters: 0, liveEtaSeconds: 0 };
    }
    if (!req || status === 'cancelled' || status === 'no_ambulance') {
      return { liveDistanceMeters: null, liveEtaSeconds: null };
    }

    const coords = routeGeoJson.features[0]?.geometry.coordinates;
    if (coords && coords.length >= 2) {
      const dist = computeRouteRemainingMeters(coords as Array<[number, number]>);
      return { liveDistanceMeters: dist, liveEtaSeconds: estimateEtaSeconds(dist) };
    }

    if (amb) {
      const destLat = status === 'in_transit' ? req.hospital_lat : req.pickup_lat;
      const destLng = status === 'in_transit' ? req.hospital_lng : req.pickup_lng;
      if (destLat != null && destLng != null) {
        const dist = haversineDistanceMeters(amb.lat, amb.lng, destLat, destLng);
        return { liveDistanceMeters: dist, liveEtaSeconds: estimateEtaSeconds(dist) };
      }
    }

    return { liveDistanceMeters: null, liveEtaSeconds: null };
  }, [data?.request, data?.ambulance, routeGeoJson]);

  const pickupGeoJson = useMemo(
    () => ({
      type: 'FeatureCollection' as const,
      features: data?.request
        ? [
            {
              type: 'Feature' as const,
              geometry: {
                type: 'Point' as const,
                coordinates: [data.request.pickup_lng, data.request.pickup_lat],
              },
              properties: {},
            },
          ]
        : [],
    }),
    [data?.request]
  );

  const hospitalGeoJson = useMemo(
    () => ({
      type: 'FeatureCollection' as const,
      features:
        data?.request?.status === 'in_transit' &&
        data.request.hospital_lng != null &&
        data.request.hospital_lat != null
          ? [
              {
                type: 'Feature' as const,
                geometry: {
                  type: 'Point' as const,
                  coordinates: [data.request.hospital_lng, data.request.hospital_lat],
                },
                properties: {},
              },
            ]
          : [],
    }),
    [data?.request?.status, data?.request?.hospital_lng, data?.request?.hospital_lat]
  );

  const ambulanceGeoJson = useMemo(() => {
    const amb = data?.ambulance;
    if (amb) {
      const prev = prevAmbulanceRef.current;
      if (prev && (prev.lat !== amb.lat || prev.lng !== amb.lng)) {
        bearingRef.current = calculateBearingDegrees(prev.lat, prev.lng, amb.lat, amb.lng);
      }
      prevAmbulanceRef.current = { lat: amb.lat, lng: amb.lng };
    }
    return {
      type: 'FeatureCollection' as const,
      features: amb
        ? [
            {
              type: 'Feature' as const,
              geometry: {
                type: 'Point' as const,
                coordinates: [amb.lng, amb.lat],
              },
              properties: {
                bearing: bearingRef.current,
              },
            },
          ]
        : [],
    };
  }, [data?.ambulance]);

  const handleSignOut = async () => {
    if (signingOut) return;
    setSigningOut(true);
    try {
      await signOut();
    } finally {
      setSigningOut(false);
    }
  };

  const handleStartHospitalTransit = async () => {
    if (!requestId || !data?.request?.is_simulated || data.request.status !== 'arrived' || startingTransit) {
      return;
    }
    setStartingTransit(true);
    setCancelError(null);
    try {
      const hospital = await selectHospitalForRequest(requestId);
      if (!hospital) {
        setCancelError(
          'No verified hospital with matching capability is currently available.'
        );
        return;
      }
      if (hospital.branch_address) {
        setHospitalAddress(hospital.branch_address);
      }

      const originLat = data.ambulance?.lat ?? data.request.pickup_lat;
      const originLng = data.ambulance?.lng ?? data.request.pickup_lng;
      const route = await fetchRouteEta({
        originLat,
        originLng,
        destLat: hospital.lat,
        destLng: hospital.lng,
      });
      if (route.source === 'fallback' || route.route_points.length < 2) {
        throw new Error('Route unavailable. Unable to start hospital transit without a valid road route.');
      }
      await startSimulatedHospitalTransit(requestId, hospital.id, route.route_points);
      lastRouteFetchRef.current = Date.now();
      setRouteEta(route);
      await refetch();
    } catch (err) {
      setCancelError(
        err instanceof Error ? err.message : 'Unable to start hospital transit.'
      );
    } finally {
      setStartingTransit(false);
    }
  };

  const canCancel =
    data?.request.status === 'requested' ||
    data?.request.status === 'assigned' ||
    data?.request.status === 'en_route' ||
    data?.request.status === 'arrived';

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
    <SafeAreaView className="flex-1 bg-[#F4F6FA]">
      <View className="flex-row items-center justify-between px-4 py-3 bg-white border-b border-slate-200">
        <AppButton
          label="← Back"
          variant="outline"
          size="sm"
          fullWidth={false}
          onPress={() => router.replace('/(patient)')}
        />
        <Text className="text-base font-heading font-bold text-[#172033]">
          Live Tracking
        </Text>
        <View className="px-2.5 py-1 rounded-full bg-slate-100 border border-slate-200">
          <Text className="text-[10px] font-bold uppercase text-slate-700">
            {data?.request.status ? (STATUS_LABELS[data.request.status] ?? data.request.status) : 'Active'}
          </Text>
        </View>
      </View>

      {isLoading ? (
        <View className="flex-1 justify-center items-center px-6">
          <ActivityIndicator size="large" color="#E11D48" />
          <Text className="text-sm text-slate-600 mt-3">
            Loading live tracking...
          </Text>
        </View>
      ) : error || !data ? (
        <View className="p-4">
          <View className="bg-rose-50 rounded-3xl p-5 border border-rose-200">
            <Text className="text-base font-bold text-emergencyDark">
              Unable to Load Request
            </Text>
            <Text className="text-sm text-slate-700 mt-1">
              {error instanceof Error ? error.message : 'Request details unavailable.'}
            </Text>
            <AppButton
              label="Back to Patient Home"
              variant="outline"
              size="md"
              className="mt-4"
              onPress={() => router.replace('/(patient)')}
            />
          </View>
        </View>
      ) : (
        <View className="flex-1">
          {/* Live MapLibre Tracking Map */}
          <View className="flex-1 min-h-[240px] relative">
            <TripMap
              ambulance={
                data.ambulance
                  ? { lat: data.ambulance.lat, lng: data.ambulance.lng }
                  : null
              }
              pickup={{ lat: data.request.pickup_lat, lng: data.request.pickup_lng }}
              hospital={
                data.request.hospital_lat != null && data.request.hospital_lng != null
                  ? { lat: data.request.hospital_lat, lng: data.request.hospital_lng }
                  : null
              }
              status={data.request.status}
              routeCoords={routeEta?.route_points ?? null}
            />

            {/* Realtime Connection Pill */}
            <View className="absolute top-3 left-3 right-3 flex-row justify-between items-center">
              <View className="bg-white/95 rounded-full px-3 py-1.5 border border-slate-200 flex-row items-center gap-2">
                <View
                  className={`w-2 h-2 rounded-full ${
                    realtimeStatus === 'connected'
                      ? 'bg-available'
                      : realtimeStatus === 'reconnecting'
                        ? 'bg-enRoute'
                        : 'bg-slate-400'
                  }`}
                />
                <Text className="text-xs font-semibold text-slate-900">
                  {realtimeStatus === 'connected'
                    ? 'Live Tracking'
                    : realtimeStatus === 'reconnecting'
                      ? 'Reconnecting...'
                      : 'Connecting...'}
                </Text>
              </View>
              {data.request.is_simulated ? <SimulatedBadge /> : null}
            </View>
          </View>

          {/* Bottom Tracking Sheet */}
          <ScrollView
            className="max-h-[52%] bg-slate-50 border-t border-slate-200"
            contentContainerStyle={{ padding: 16, gap: 12 }}
          >
            {data.request.status === 'arrived' ? (
              <View className="bg-emerald-50 border border-emerald-200 rounded-2xl p-3.5">
                <Text className="text-sm font-bold text-emerald-900">
                  Ambulance Has Arrived at Pickup!
                </Text>
                <Text className="text-xs text-emerald-800 mt-0.5">
                  {data.ambulance?.vehicle_number} is at your selected pickup location.
                </Text>
              </View>
            ) : null}

            {data.request.status === 'requested' ? (
              <View className="bg-white rounded-3xl p-4 border border-slate-200 flex-row items-center gap-3">
                <ActivityIndicator color="#E11D48" />
                <View className="flex-1">
                  <Text className="text-base font-bold text-slate-900">
                    Searching for nearby driver...
                  </Text>
                  <Text className="text-xs text-slate-600 mt-0.5">
                    Matching you with the nearest suitable simulated ambulance.
                  </Text>
                </View>
              </View>
            ) : data.request.status === 'no_ambulance' ? (
              <View className="bg-rose-50 rounded-3xl p-4 border border-rose-200 gap-2.5">
                <Text className="text-base font-bold text-emergencyDark">
                  No Ambulance Available
                </Text>
                <Text className="text-xs text-slate-700">
                  No eligible driver accepted this request. Please try again or dial 108 for real emergencies.
                </Text>
                <AppButton
                  label="Try Again"
                  variant="primary"
                  size="sm"
                  onPress={() => router.replace('/(patient)')}
                />
              </View>
            ) : (
              <ETACountdownCard
                etaSeconds={liveEtaSeconds}
                distanceMeters={liveDistanceMeters}
                source={routeEta?.source ?? 'fallback'}
                status={data.request.status}
              />
            )}

            {data.ambulance ? (
              <View className="bg-white rounded-2xl p-4 border border-slate-200">
                <View className="flex-row items-center justify-between">
                  <View>
                    <Text className="text-base font-bold text-slate-900">
                      {data.ambulance.vehicle_number} ({data.ambulance.vehicle_type})
                    </Text>
                    <Text className="text-xs text-slate-600 mt-0.5">
                      Driver: {driverProfile?.full_name || data.ambulance.driver_name || 'Assigned Driver'} •{' '}
                      {STATUS_LABELS[data.request.status] ?? data.request.status}
                    </Text>
                  </View>
                  {data.ambulance.is_simulated ? <SimulatedBadge label="SIM" /> : null}
                </View>
                {['assigned', 'en_route', 'arrived', 'in_transit'].includes(data.request.status) ? (
                  <View className="flex-row gap-2.5 mt-3">
                    <AppButton
                      label="Message Driver"
                      variant="info"
                      size="sm"
                      fullWidth={false}
                      className="flex-1"
                      onPress={() => setChatVisible(true)}
                    />
                    <AppButton
                      label={driverProfile?.phone?.trim() ? 'Call Driver' : 'Call Unavailable'}
                      variant={driverProfile?.phone?.trim() ? 'success' : 'outline'}
                      size="sm"
                      fullWidth={false}
                      className="flex-1"
                      onPress={() => {
                        const phone = driverProfile?.phone?.trim();
                        if (!phone) {
                          Alert.alert('Unavailable', 'Driver phone number is not available.');
                          return;
                        }
                        void Linking.openURL(`tel:${phone}`);
                      }}
                    />
                  </View>
                ) : null}
              </View>
            ) : null}

            {cancelError ? (
              <View className="bg-rose-50 border border-rose-200 rounded-2xl p-3">
                <Text className="text-xs text-emergencyDark">{cancelError}</Text>
              </View>
            ) : null}

            {canCancel ? (
              <AppButton
                label="Cancel Ambulance Request"
                variant="secondary"
                size="md"
                loading={cancelling}
                onPress={handleCancel}
              />
            ) : data.request.status === 'arrived' ? (
              <View className="min-h-[48px] rounded-2xl bg-teal-50 border border-teal-200 items-center justify-center px-4 py-2.5">
                <Text className="text-xs font-bold text-available text-center">
                  Ambulance Arrived at Pickup
                </Text>
                <Text className="text-[11px] text-slate-600 text-center mt-0.5">
                  Waiting for driver to start trip to hospital
                </Text>
              </View>
            ) : data.request.status === 'in_transit' ? (
              <View className="min-h-[48px] rounded-2xl bg-blue-50 border border-blue-200 items-center justify-center px-4 py-2.5">
                <Text className="text-xs font-bold text-info text-center">
                  In Transit to {data.request.hospital_name ?? 'Verified Hospital'}
                </Text>
                {hospitalAddress ? (
                  <Text className="text-[11px] text-slate-600 text-center mt-0.5">
                    {hospitalAddress}
                  </Text>
                ) : null}
              </View>
            ) : (
              <View className="gap-2.5">
                {data.request.status === 'completed' ? (
                  <View className="gap-2.5">
                    <View className="rounded-2xl bg-emerald-50 border border-emerald-200 p-3 items-center">
                      <Text className="text-sm font-bold text-emerald-800 text-center">
                        Completed at {data.request.hospital_name ?? 'Verified Hospital'}
                      </Text>
                    </View>
                    {data.ambulance?.driver_id && user?.id ? (
                      <TripFeedbackCard
                        requestId={data.request.id}
                        patientId={user.id}
                        driverId={data.ambulance.driver_id}
                      />
                    ) : null}
                  </View>
                ) : null}
                <AppButton
                  label="Back to Patient Home"
                  variant="info"
                  size="md"
                  onPress={() => router.replace('/(patient)')}
                />
              </View>
            )}

            <View className="flex-row items-center justify-between px-1 pt-1">
              <Text className="text-[11px] text-slate-500">
                Simulated trip • For real emergencies, dial 108
              </Text>
              <AppButton
                label="Call 108"
                variant="outline"
                size="sm"
                fullWidth={false}
                onPress={() => void Linking.openURL('tel:108')}
              />
            </View>
          </ScrollView>
        </View>
      )}

      {requestId && user?.id ? (
        <TripChatModal
          visible={chatVisible}
          onClose={() => setChatVisible(false)}
          requestId={requestId}
          userId={user.id}
          senderRole="patient"
          canSend={['assigned', 'en_route', 'arrived', 'in_transit'].includes(
            data?.request.status ?? ''
          )}
          title="Chat with Driver"
        />
      ) : null}
    </SafeAreaView>
  );
}
