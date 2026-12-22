import { Image, Text, View } from 'react-native';

interface ResQNowLogoProps {
  size?: 'sm' | 'md' | 'lg';
  dark?: boolean;
  showWordmark?: boolean;
}

const SIZES = {
  sm: { box: 34, radius: 10, title: 'text-base' },
  md: { box: 46, radius: 14, title: 'text-xl' },
  lg: { box: 72, radius: 20, title: 'text-3xl' },
};

export function ResQNowLogo({
  size = 'md',
  dark = false,
  showWordmark = false,
}: ResQNowLogoProps) {
  const s = SIZES[size];

  return (
    <View className="flex-row items-center gap-2.5">
      <Image
        source={require('@/assets/images/resqnow-logo.jpg')}
        style={{
          width: s.box,
          height: s.box,
          borderRadius: s.radius,
        }}
        resizeMode="cover"
      />

      {showWordmark ? (
        <View>
          <Text
            className={`${s.title} font-extrabold tracking-tight ${
              dark ? 'text-white' : 'text-slate-900'
            }`}
          >
            ResQ<Text className="text-emergency">Now</Text>
          </Text>
        </View>
      ) : null}
    </View>
  );
}
