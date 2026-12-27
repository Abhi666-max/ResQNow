import { Modal, Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

export interface AdminNavItem<T extends string> {
  key: T;
  label: string;
}

interface AdminNavigationProps<T extends string> {
  items: ReadonlyArray<AdminNavItem<T>>;
  activeKey: T;
  visible: boolean;
  onClose: () => void;
  onSelect: (key: T) => void;
}

export function AdminNavigation<T extends string>({
  items,
  activeKey,
  visible,
  onClose,
  onSelect,
}: AdminNavigationProps<T>) {
  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      <View className="flex-1 flex-row bg-black/40">
        <SafeAreaView className="w-[280px] max-w-[82%] h-full bg-white border-r border-slate-200">
          <View className="flex-row items-center justify-between px-5 py-4 border-b border-slate-200">
            <Text className="text-base font-heading font-extrabold text-[#172033]">
              Navigation
            </Text>
            <Pressable
              accessibilityLabel="Close Admin Menu"
              onPress={onClose}
              className="px-3 h-9 rounded-xl bg-slate-100 border border-slate-200 items-center justify-center"
            >
              <Text className="text-xs font-bold text-[#475569]">Close</Text>
            </Pressable>
          </View>

          <ScrollView contentContainerStyle={{ padding: 14, gap: 6 }}>
            {items.map((item) => {
              const active = item.key === activeKey;
              return (
                <Pressable
                  key={item.key}
                  onPress={() => {
                    onSelect(item.key);
                    onClose();
                  }}
                  className={`min-h-[44px] px-4 rounded-xl flex-row items-center ${
                    active
                      ? 'bg-emerald-50 border border-emerald-200'
                      : 'bg-transparent active:bg-slate-100'
                  }`}
                >
                  <Text
                    className={`text-sm font-bold flex-1 ${
                      active ? 'text-emerald-800' : 'text-[#475569]'
                    }`}
                  >
                    {item.label}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
        </SafeAreaView>

        <Pressable className="flex-1" onPress={onClose} />
      </View>
    </Modal>
  );
}
