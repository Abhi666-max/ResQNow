import { useEffect } from 'react';
import { ActivityIndicator, Pressable, Text, Vibration, View } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';

interface EmergencySOSButtonProps {
  onPress: () => void;
  disabled?: boolean;
  loading?: boolean;
  label?: string;
}

export function EmergencySOSButton({
  onPress,
  disabled = false,
  loading = false,
  label = 'REQUEST AMBULANCE NOW',
}: EmergencySOSButtonProps) {
  const pulse = useSharedValue(1);

  useEffect(() => {
    if (!disabled && !loading) {
      pulse.value = withRepeat(withTiming(1.06, { duration: 1200 }), -1, true);
    } else {
      pulse.value = 1;
    }
  }, [disabled, loading, pulse]);

  const haloStyle = useAnimatedStyle(() => ({
    transform: [{ scale: pulse.value }],
  }));

  const handlePress = () => {
    if (disabled || loading) return;
    Vibration.vibrate(50);
    onPress();
  };

  return (
    <View className="items-center">
      <Animated.View style={[{ width: '100%' }, haloStyle]}>
        <Pressable
          onPress={handlePress}
          disabled={disabled || loading}
          className={`min-h-[56px] w-full rounded-2xl items-center justify-center px-4 ${
            disabled || loading
              ? 'bg-rose-300'
              : 'bg-emergency active:bg-emergencyDark'
          }`}
        >
          {loading ? (
            <View className="flex-row items-center gap-2.5">
              <ActivityIndicator color="#FFFFFF" />
              <Text className="text-base font-bold text-white">Dispatching...</Text>
            </View>
          ) : (
            <Text className="text-base font-bold text-white tracking-wide">
              {label}
            </Text>
          )}
        </Pressable>
      </Animated.View>
    </View>
  );
}
