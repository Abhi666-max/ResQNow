import { Pressable, Text, View } from 'react-native';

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

  return (
    <View className="flex-row items-center justify-between px-4 py-3.5 bg-slate-900 border-b border-slate-800 gap-3">
      <Pressable
        accessibilityLabel="Open Admin Menu"
        onPress={onOpenMenu}
        className="w-10 h-10 rounded-xl bg-slate-800 border border-slate-700 items-center justify-center active:bg-slate-700"
      >
        <Text className="text-base font-bold text-white">☰</Text>
      </Pressable>

      <View className="flex-1">
        <Text className="text-[10px] font-bold uppercase tracking-widest text-blue-300">
          ResQNow Operations
        </Text>
        <Text className="text-lg font-extrabold text-white tracking-tight" numberOfLines={1}>
          {activeSectionLabel ? `Admin • ${activeSectionLabel}` : 'Admin Console'}
        </Text>
        {adminName?.trim() ? (
          <Text className="text-xs text-slate-300 mt-0.5" numberOfLines={1}>
            {adminName.trim()}
          </Text>
        ) : null}
      </View>

      <Pressable
        accessibilityLabel="Admin Profile"
        onPress={onOpenProfile}
        className="w-10 h-10 rounded-full bg-blue-600 border border-blue-400 items-center justify-center active:bg-blue-700"
      >
        <Text className="text-sm font-extrabold text-white">{initial}</Text>
      </Pressable>
    </View>
  );
}
