import { Modal, Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

export interface AdminNavItem<T extends string> {
  key: T;
  label: string;
  icon?: string;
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
      <View className="flex-1 flex-row bg-slate-950/60">
        <SafeAreaView className="w-[280px] max-w-[82%] h-full bg-slate-900 border-r border-slate-800">
          <View className="flex-row items-center justify-between px-5 py-4 border-b border-slate-800">
            <View>
              <Text className="text-[10px] font-bold uppercase tracking-widest text-blue-300">
                ResQNow
              </Text>
              <Text className="text-base font-extrabold text-white">
                Admin Console
              </Text>
            </View>
            <Pressable
              accessibilityLabel="Close Admin Menu"
              onPress={onClose}
              className="w-9 h-9 rounded-xl bg-slate-800 items-center justify-center"
            >
              <Text className="text-xs font-bold text-slate-200">✕</Text>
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
                  className={`min-h-[46px] px-4 rounded-2xl flex-row items-center gap-3 ${
                    active ? 'bg-blue-600' : 'bg-transparent active:bg-slate-800'
                  }`}
                >
                  <Text className="text-sm text-slate-200">
                    {item.icon ?? '•'}
                  </Text>
                  <Text
                    className={`text-sm font-bold flex-1 ${
                      active ? 'text-white' : 'text-slate-300'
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
