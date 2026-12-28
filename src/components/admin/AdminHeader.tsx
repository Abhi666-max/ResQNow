import { Image, Pressable, Text, View } from 'react-native';

interface AdminHeaderProps {
  adminName?: string | null;
  activeSectionLabel?: string;
  onOpenMenu: () => void;
  onOpenProfile: () => void;
}

export function AdminHeader({
  adminName,
  activeSectionLabel,
  onOpenMenu,
  onOpenProfile,
}: AdminHeaderProps) {
  const initial = (adminName?.trim()?.[0] ?? 'A').toUpperCase();
  const title =
    !activeSectionLabel || activeSectionLabel === 'Overview'
      ? 'Admin Dashboard'
      : activeSectionLabel;

  return (
    <View className="flex-row items-center justify-between px-4 py-3 bg-white border-b border-slate-200 gap-3">
      <Pressable
        accessibilityLabel="Open Admin Menu"
        onPress={onOpenMenu}
        className="w-10 h-10 rounded-xl bg-slate-100 border border-slate-200 items-center justify-center active:bg-slate-200"
      >
        <View className="gap-1">
          <View className="w-4 h-0.5 bg-[#172033] rounded-full" />
          <View className="w-4 h-0.5 bg-[#172033] rounded-full" />
          <View className="w-4 h-0.5 bg-[#172033] rounded-full" />
        </View>
      </Pressable>

      <View className="flex-1">
        <Text
          className="text-lg font-heading font-extrabold text-[#172033] tracking-tight"
          numberOfLines={1}
        >
          {title}
        </Text>
      </View>

      <Pressable
        accessibilityLabel="Admin Profile"
        onPress={onOpenProfile}
        className="w-10 h-10 rounded-full overflow-hidden border border-emerald-200 items-center justify-center"
      >
        <Image
          source={require('../../../assets/images/admin-avatar.jpg')}
          style={{ width: 40, height: 40, borderRadius: 20 }}
          className="w-10 h-10"
          resizeMode="cover"
        />
      </Pressable>
    </View>
  );
}
