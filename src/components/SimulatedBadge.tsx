import { Text, View } from 'react-native';

interface SimulatedBadgeProps {
  label?: string;
}

export function SimulatedBadge({ label = 'SIMULATED' }: SimulatedBadgeProps) {
  return (
    <View className="px-2.5 py-1 rounded-full bg-purple-100 border border-purple-200 self-start">
      <Text className="text-[11px] font-bold tracking-wider text-simulated">
        {label}
      </Text>
    </View>
  );
}
