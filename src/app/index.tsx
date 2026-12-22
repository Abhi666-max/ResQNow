import { useEffect } from 'react';
import { Text, View } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { ResQNowLogo } from '@/components/ResQNowLogo';

export default function Index() {
  const scale = useSharedValue(0.86);
  const opacity = useSharedValue(0);

  useEffect(() => {
    scale.value = withSpring(1, { damping: 14, stiffness: 140 });
    opacity.value = withTiming(1, { duration: 420 });
  }, [scale, opacity]);

  const animStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
    opacity: opacity.value,
  }));

  return (
    <View className="flex-1 bg-bgPrimary items-center justify-center px-6">
      <Animated.View style={animStyle} className="items-center">
        <ResQNowLogo size="lg" />
        <Text className="text-3xl font-extrabold tracking-tight text-slate-900 mt-4">
          ResQ<Text className="text-emergency">Now</Text>
        </Text>
        <Text className="text-sm font-medium text-slate-600 mt-1.5 text-center">
          One Tap. Smarter Emergency Response.
        </Text>
      </Animated.View>
    </View>
  );
}
