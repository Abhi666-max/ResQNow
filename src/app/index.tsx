import { Camera, Map } from '@maplibre/maplibre-react-native';
import { useState } from 'react';
import { Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { isSupabaseConfigured } from '@/services/supabase';

// MapLibre v11+ does not require an access token for OpenFreeMap vector tiles.

const OPENFREEMAP_STYLE_URL = 'https://tiles.openfreemap.org/styles/liberty';
const KEYSTONE_COORDS: [number, number] = [73.896, 18.458];

export default function Phase1VerificationScreen() {
  const [mapLoaded, setMapLoaded] = useState(false);
  const [mapError, setMapError] = useState<string | null>(null);

  return (
    <SafeAreaView className="flex-1 bg-bgPrimary">
      <View className="px-4 py-3 bg-bgConsole">
        <Text className="text-lg font-bold text-white">
          ResQNow — Phase 1 Dev Verification
        </Text>
        <Text className="text-xs text-slate-300 mt-0.5">
          MapLibre + OpenFreeMap • Supabase:{' '}
          {isSupabaseConfigured ? 'Configured' : 'Awaiting .env'}
        </Text>
      </View>

      <View className="flex-1 relative">
        <Map
          style={{ flex: 1 }}
          mapStyle={OPENFREEMAP_STYLE_URL}
          onDidFinishLoadingMap={() => {
            setMapLoaded(true);
            setMapError(null);
          }}
          onDidFailLoadingMap={() => {
            setMapError('Failed to load OpenFreeMap vector style');
          }}
        >
          <Camera
            initialViewState={{
              center: KEYSTONE_COORDS,
              zoom: 13,
            }}
          />
        </Map>

        <View className="absolute bottom-4 left-4 right-4 bg-bgSurface rounded-2xl p-4 border border-slate-200">
          <Text className="text-sm font-semibold text-slate-900">
            Map Status:{' '}
            {mapError ? 'Error' : mapLoaded ? 'Rendered (OpenFreeMap)' : 'Loading...'}
          </Text>
          {mapError ? (
            <Text className="text-xs text-emergency mt-1">{mapError}</Text>
          ) : null}
        </View>
      </View>
    </SafeAreaView>
  );
}
