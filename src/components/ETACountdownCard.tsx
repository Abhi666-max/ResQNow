import { Text, View } from 'react-native';
import type { EmergencyRequestStatus } from '@/types/domain';
import { formatDistance, formatEta } from '@/utils/geo';

interface ETACountdownCardProps {
  etaSeconds: number | null;
  distanceMeters: number | null;
  source: 'ors' | 'osrm' | 'fallback';
  status: EmergencyRequestStatus | string;
}

const STEPS: Array<{ key: EmergencyRequestStatus; label: string }> = [
  { key: 'assigned', label: 'Assigned' },
  { key: 'en_route', label: 'En Route' },
  { key: 'arrived', label: 'Arrived' },
  { key: 'in_transit', label: 'In Transit' },
];

export function ETACountdownCard({
  etaSeconds,
  distanceMeters,
  source,
  status,
}: ETACountdownCardProps) {
  const activeIndex = STEPS.findIndex((s) => s.key === status);
  const headlineEta =
    status === 'completed'
      ? 'Completed'
      : status === 'arrived'
        ? 'Arrived'
        : status === 'cancelled'
          ? 'Cancelled'
          : formatEta(etaSeconds);
  const headlineDistance =
    status === 'completed' || status === 'arrived'
      ? '0 km'
      : formatDistance(distanceMeters);

  return (
    <View className="bg-bgSurface rounded-3xl p-4 border border-slate-200">
      <View className="flex-row items-baseline justify-between">
        <View className="flex-row items-baseline gap-2">
          <Text
            style={{ fontVariant: ['tabular-nums'] }}
            className="text-3xl font-bold text-slate-900"
          >
            {headlineEta}
          </Text>
          <Text
            style={{ fontVariant: ['tabular-nums'] }}
            className="text-sm font-semibold text-slate-600"
          >
            • {headlineDistance}
          </Text>
        </View>

        <View className="px-2.5 py-1 rounded-full bg-slate-100">
          <Text className="text-[11px] font-semibold text-slate-700">
            {source === 'fallback' ? 'Est. Route' : `Live (${source.toUpperCase()})`}
          </Text>
        </View>
      </View>

      {/* 4-Step Progress Bar */}
      <View className="flex-row gap-1.5 mt-3.5">
        {STEPS.map((step, idx) => {
          const isCompletedOrActive = activeIndex >= idx;
          return (
            <View key={step.key} className="flex-1">
              <View
                className={`h-1.5 rounded-full ${
                  isCompletedOrActive ? 'bg-emergency' : 'bg-slate-200'
                }`}
              />
              <Text
                className={`text-[10px] mt-1 text-center font-semibold ${
                  isCompletedOrActive ? 'text-slate-800' : 'text-slate-400'
                }`}
              >
                {step.label}
              </Text>
            </View>
          );
        })}
      </View>
    </View>
  );
}
