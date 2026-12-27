import { useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { supabase } from '@/services/supabase';
import MapLibre from '@/utils/maplibre';

const OPENFREEMAP_STYLE_URL = 'https://tiles.openfreemap.org/styles/liberty';

interface HospitalVerificationItem {
  id: string;
  name: string;
  branch_address: string;
  lat: number;
  lng: number;
  verification_status: string;
}

interface HospitalVerificationModalProps {
  visible: boolean;
  onClose: () => void;
}

export function HospitalVerificationModal({
  visible,
  onClose,
}: HospitalVerificationModalProps) {
  const {
    data: hospitals = [],
    isLoading,
    error,
    refetch,
  } = useQuery({
    queryKey: ['patient-nearby-hospitals'],
    enabled: visible,
    queryFn: async () => {
      const { data, error: queryError } = await supabase
        .from('hospitals' as never)
        .select('id, name, branch_address, lat, lng, verification_status')
        .eq('is_active', true)
        .order('name', { ascending: true });
      if (queryError) {
        throw new Error(queryError.message);
      }
      return (data ?? []) as unknown as HospitalVerificationItem[];
    },
  });

  const hospitalsGeoJson = useMemo(
    () => ({
      type: 'FeatureCollection' as const,
      features: hospitals.map((h) => ({
        type: 'Feature' as const,
        id: h.id,
        geometry: {
          type: 'Point' as const,
          coordinates: [h.lng, h.lat],
        },
        properties: {
          name: h.name,
        },
      })),
    }),
    [hospitals]
  );

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <SafeAreaView className="flex-1 bg-bgPrimary">
        <View className="flex-row items-center justify-between px-4 py-3 border-b border-slate-200 bg-bgSurface">
          <View className="flex-1 pr-3">
            <Text className="text-base font-bold text-slate-900">
              Hospital Verification Map
            </Text>
          </View>
          <Pressable
            onPress={onClose}
            className="min-h-[40px] px-4 rounded-xl bg-slate-200 items-center justify-center"
          >
            <Text className="text-xs font-bold text-slate-800">Close</Text>
          </Pressable>
        </View>

        <View className="flex-1 min-h-[260px]">
          {MapLibre ? (
            <MapLibre.Map style={{ flex: 1 }} mapStyle={OPENFREEMAP_STYLE_URL}>
              <MapLibre.Camera
                initialViewState={{
                  center: [73.902, 18.517],
                  zoom: 12,
                }}
              />
              <MapLibre.GeoJSONSource id="verify-hospitals-source" data={hospitalsGeoJson}>
                <MapLibre.Layer
                  id="verify-hospitals-layer"
                  type="circle"
                  paint={{
                    'circle-radius': 10,
                    'circle-color': '#F59E0B',
                    'circle-stroke-width': 2.5,
                    'circle-stroke-color': '#FFFFFF',
                  }}
                />
              </MapLibre.GeoJSONSource>
            </MapLibre.Map>
          ) : (
            <View className="flex-1 items-center justify-center bg-slate-100">
              <Text className="text-xs text-slate-600">
                Interactive map preview is available on mobile.
              </Text>
            </View>
          )}
        </View>

        <ScrollView className="max-h-[42%] bg-bgSurface border-t border-slate-200 p-4">
          <View className="gap-3 pb-4">
            {isLoading ? (
              <View className="py-6 items-center justify-center gap-2">
                <ActivityIndicator color="#4338CA" />
                <Text className="text-xs text-slate-600">Loading active hospitals...</Text>
              </View>
            ) : error ? (
              <View className="rounded-2xl border border-rose-200 bg-rose-50 p-4 gap-2">
                <Text className="text-xs font-semibold text-emergencyDark">
                  {error instanceof Error ? error.message : 'Unable to load hospitals.'}
                </Text>
                <Pressable
                  onPress={() => void refetch()}
                  className="self-start px-3 py-1.5 rounded-xl bg-info"
                >
                  <Text className="text-xs font-bold text-white">Retry</Text>
                </Pressable>
              </View>
            ) : hospitals.length === 0 ? (
              <Text className="text-xs text-slate-600 py-4 text-center">
                No active hospitals found.
              </Text>
            ) : (
              hospitals.map((h) => {
                const isVerified = h.verification_status === 'verified';
                return (
                  <View
                    key={h.id}
                    className="rounded-2xl border border-slate-200 bg-slate-50 p-3.5"
                  >
                    <View className="flex-row items-start justify-between gap-2">
                      <Text className="flex-1 text-sm font-bold text-slate-900">
                        {h.name}
                      </Text>
                      <View
                        className={`px-2.5 py-1 rounded-full border ${
                          isVerified
                            ? 'bg-emerald-50 border-emerald-200'
                            : 'bg-amber-100 border-amber-300'
                        }`}
                      >
                        <Text
                          className={`text-[10px] font-bold ${
                            isVerified ? 'text-emerald-800' : 'text-amber-900'
                          }`}
                        >
                          {isVerified ? 'Verified' : 'Pending Verification'}
                        </Text>
                      </View>
                    </View>
                    <Text className="text-xs text-slate-600 mt-1">
                      {h.branch_address}
                    </Text>
                    <Text
                      style={{ fontVariant: ['tabular-nums'] }}
                      className="text-[11px] font-semibold text-slate-500 mt-1.5"
                    >
                      Coords: {h.lat}, {h.lng}
                    </Text>
                  </View>
                );
              })
            )}
          </View>
        </ScrollView>
      </SafeAreaView>
    </Modal>
  );
}
