import { useEffect, useState } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native';
import type { Coordinates } from '@/hooks/useLocation';

interface PickupLocationModalProps {
  visible: boolean;
  currentCoords: Coordinates;
  onClose: () => void;
  onUseGps: () => void;
  onSelectKeystone: () => void;
  onConfirmManual: (coords: Coordinates) => void;
}

export function PickupLocationModal({
  visible,
  currentCoords,
  onClose,
  onUseGps,
  onSelectKeystone,
  onConfirmManual,
}: PickupLocationModalProps) {
  const [latInput, setLatInput] = useState('');
  const [lngInput, setLngInput] = useState('');
  const [coordError, setCoordError] = useState<string | null>(null);

  useEffect(() => {
    if (visible) {
      setLatInput(currentCoords.lat.toFixed(4));
      setLngInput(currentCoords.lng.toFixed(4));
      setCoordError(null);
    }
  }, [visible, currentCoords.lat, currentCoords.lng]);

  const handleConfirmManual = () => {
    const trimmedLat = latInput.trim();
    const trimmedLng = lngInput.trim();

    if (!trimmedLat || !trimmedLng) {
      setCoordError('Both latitude and longitude are required.');
      return;
    }

    const parsedLat = Number(trimmedLat);
    const parsedLng = Number(trimmedLng);

    if (!Number.isFinite(parsedLat) || !Number.isFinite(parsedLng)) {
      setCoordError('Enter valid numeric coordinates.');
      return;
    }

    if (parsedLat < -90 || parsedLat > 90) {
      setCoordError('Latitude must be between -90 and 90.');
      return;
    }

    if (parsedLng < -180 || parsedLng > 180) {
      setCoordError('Longitude must be between -180 and 180.');
      return;
    }

    setCoordError(null);
    onConfirmManual({ lat: parsedLat, lng: parsedLng });
    onClose();
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
    >
      <KeyboardAvoidingView
        className="flex-1 bg-black/50 justify-end"
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <View className="bg-bgSurface rounded-t-3xl p-6 border-t border-slate-200 max-h-[85%]">
          <ScrollView keyboardShouldPersistTaps="handled">
            <View className="flex-row items-center justify-between mb-4">
              <Text className="text-xl font-bold text-slate-900">
                Set Pickup Location
              </Text>
              <Pressable
                onPress={onClose}
                className="min-h-[44px] px-3 justify-center"
              >
                <Text className="text-sm font-semibold text-slate-600">Close</Text>
              </Pressable>
            </View>

            {/* Option A: Use Current GPS */}
            <Pressable
              onPress={() => {
                onUseGps();
                onClose();
              }}
              className="bg-blue-50 border border-blue-200 rounded-2xl p-4 mb-3 active:opacity-90"
            >
              <Text className="text-sm font-bold text-slate-900">
                Use Current GPS
              </Text>
              <Text className="text-xs text-slate-600 mt-0.5">
                Detect your device&apos;s live foreground GPS coordinates
              </Text>
            </Pressable>

            {/* Option B: Keystone Campus (Demo) */}
            <Pressable
              onPress={() => {
                onSelectKeystone();
                onClose();
              }}
              className="bg-purple-50 border border-purple-200 rounded-2xl p-4 mb-4 active:opacity-90"
            >
              <View className="flex-row items-center justify-between">
                <Text className="text-sm font-bold text-slate-900">
                  Keystone School of Engineering
                </Text>
                <View className="px-2 py-0.5 rounded-full bg-purple-100 border border-purple-200">
                  <Text className="text-[10px] font-bold text-simulated">
                    DEMO PRESET
                  </Text>
                </View>
              </View>
              <Text className="text-xs text-slate-600 mt-0.5">
                College Demo Location • 18.4470, 73.9374
              </Text>
            </Pressable>

            {/* Option C: Enter Coordinates */}
            <View className="bg-bgPrimary border border-slate-200 rounded-2xl p-4">
              <Text className="text-sm font-bold text-slate-900 mb-3">
                Enter Coordinates Manually
              </Text>

              {coordError ? (
                <View className="bg-rose-50 border border-rose-200 rounded-xl p-2.5 mb-3">
                  <Text className="text-xs text-emergencyDark">{coordError}</Text>
                </View>
              ) : null}

              <View className="flex-row gap-3 mb-3">
                <View className="flex-1">
                  <Text className="text-xs font-semibold text-slate-700 mb-1">
                    Latitude (-90 to 90)
                  </Text>
                  <TextInput
                    value={latInput}
                    onChangeText={(t) => {
                      setLatInput(t);
                      if (coordError) setCoordError(null);
                    }}
                    keyboardType="numbers-and-punctuation"
                    placeholder="18.4470"
                    className="bg-bgSurface border border-slate-300 rounded-xl px-3 min-h-[48px] text-sm text-slate-900"
                  />
                </View>

                <View className="flex-1">
                  <Text className="text-xs font-semibold text-slate-700 mb-1">
                    Longitude (-180 to 180)
                  </Text>
                  <TextInput
                    value={lngInput}
                    onChangeText={(t) => {
                      setLngInput(t);
                      if (coordError) setCoordError(null);
                    }}
                    keyboardType="numbers-and-punctuation"
                    placeholder="73.9374"
                    className="bg-bgSurface border border-slate-300 rounded-xl px-3 min-h-[48px] text-sm text-slate-900"
                  />
                </View>
              </View>

              <Pressable
                onPress={handleConfirmManual}
                className="min-h-[48px] bg-slate-900 rounded-xl items-center justify-center active:opacity-90"
              >
                <Text className="text-sm font-bold text-white">
                  Confirm Location
                </Text>
              </Pressable>
            </View>
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}
