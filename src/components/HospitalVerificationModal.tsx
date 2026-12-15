import { Camera, GeoJSONSource, Layer, Map } from '@maplibre/maplibre-react-native';
import { useMemo } from 'react';
import { Modal, Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

const OPENFREEMAP_STYLE_URL = 'https://tiles.openfreemap.org/styles/liberty';

interface HospitalVerificationItem {
  id: string;
  name: string;
  branchAddress: string;
  lat: number;
  lng: number;
  statusLabel: string;
}

const SEEDED_HOSPITALS_PREVIEW: HospitalVerificationItem[] = [
  {
    id: 'noble-hadapsar',
    name: 'Noble Hospitals & Research Centre',
    branchAddress: '153, Magarpatta City Road, Hadapsar, Pune - 411013',
    lat: 18.504991,
    lng: 73.9272,
    statusLabel: 'Pending Verification',
  },
  {
    id: 'jehangir-sassoon',
    name: 'Jehangir Hospital',
    branchAddress: '32, Sassoon Road, Pune - 411001',
    lat: 18.5303448,
    lng: 73.8767266,
    statusLabel: 'Pending Verification',
  },
];

interface HospitalVerificationModalProps {
  visible: boolean;
  onClose: () => void;
}

export function HospitalVerificationModal({
  visible,
  onClose,
}: HospitalVerificationModalProps) {
  const hospitalsGeoJson = useMemo(
    () => ({
      type: 'FeatureCollection' as const,
      features: SEEDED_HOSPITALS_PREVIEW.map((h) => ({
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
    []
  );

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <SafeAreaView className="flex-1 bg-bgPrimary">
        <View className="flex-row items-center justify-between px-4 py-3 border-b border-slate-200 bg-bgSurface">
          <View className="flex-1 pr-3">
            <Text className="text-base font-bold text-slate-900">
              Hospital Verification Map
            </Text>
            <Text className="text-xs text-slate-500 mt-0.5">
              Approximate property locations (not entrance-verified)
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
          <Map style={{ flex: 1 }} mapStyle={OPENFREEMAP_STYLE_URL}>
            <Camera
              initialViewState={{
                center: [73.902, 18.517],
                zoom: 12,
              }}
            />
            <GeoJSONSource id="verify-hospitals-source" data={hospitalsGeoJson}>
              <Layer
                id="verify-hospitals-layer"
                type="circle"
                paint={{
                  'circle-radius': 10,
                  'circle-color': '#F59E0B',
                  'circle-stroke-width': 2.5,
                  'circle-stroke-color': '#FFFFFF',
                }}
              />
            </GeoJSONSource>
          </Map>
        </View>

        <ScrollView className="max-h-[42%] bg-bgSurface border-t border-slate-200 p-4">
          <View className="gap-3 pb-4">
            {SEEDED_HOSPITALS_PREVIEW.map((h) => (
              <View
                key={h.id}
                className="rounded-2xl border border-slate-200 bg-slate-50 p-3.5"
              >
                <View className="flex-row items-start justify-between gap-2">
                  <Text className="flex-1 text-sm font-bold text-slate-900">
                    {h.name}
                  </Text>
                  <View className="px-2.5 py-1 rounded-full bg-amber-100 border border-amber-300">
                    <Text className="text-[10px] font-bold text-amber-900">
                      {h.statusLabel}
                    </Text>
                  </View>
                </View>
                <Text className="text-xs text-slate-600 mt-1">
                  {h.branchAddress}
                </Text>
                <Text
                  style={{ fontVariant: ['tabular-nums'] }}
                  className="text-[11px] font-semibold text-slate-500 mt-1.5"
                >
                  Coords: {h.lat}, {h.lng}
                </Text>
              </View>
            ))}
          </View>
        </ScrollView>
      </SafeAreaView>
    </Modal>
  );
}
