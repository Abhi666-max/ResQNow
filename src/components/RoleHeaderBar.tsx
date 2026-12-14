import { Pressable, Text, View } from 'react-native';
import type { UserRole } from '@/types/domain';

interface RoleHeaderBarProps {
  role: UserRole;
  dark?: boolean;
  onSignOut: () => void;
  isSigningOut?: boolean;
}

const ROLE_LABELS: Record<UserRole, string> = {
  patient: 'PATIENT',
  driver: 'DRIVER',
  admin: 'ADMIN',
};

const ROLE_BADGE_CLASSES: Record<UserRole, string> = {
  patient: 'bg-rose-100 text-emergencyDark',
  driver: 'bg-emerald-500/20 text-emerald-300',
  admin: 'bg-blue-100 text-blue-800',
};

export function RoleHeaderBar({
  role,
  dark = false,
  onSignOut,
  isSigningOut = false,
}: RoleHeaderBarProps) {
  return (
    <View
      className={`px-4 py-3.5 flex-row items-center justify-between border-b ${
        dark ? 'bg-bgConsole border-slate-800' : 'bg-bgSurface border-slate-200'
      }`}
    >
      <View className="flex-row items-center gap-2.5">
        <View className="w-9 h-9 rounded-xl bg-emergency items-center justify-center">
          <Text className="text-sm font-bold text-white">RQ</Text>
        </View>
        <View>
          <Text className={`text-base font-bold ${dark ? 'text-white' : 'text-slate-900'}`}>
            ResQNow
          </Text>
          <View className={`self-start px-2 py-0.5 rounded-full mt-0.5 ${ROLE_BADGE_CLASSES[role]}`}>
            <Text className="text-[11px] font-semibold tracking-wider">
              {ROLE_LABELS[role]}
            </Text>
          </View>
        </View>
      </View>

      <Pressable
        onPress={onSignOut}
        disabled={isSigningOut}
        className={`min-h-[48px] px-4 rounded-xl items-center justify-center ${
          dark ? 'bg-slate-800 active:bg-slate-700' : 'bg-slate-100 active:bg-slate-200'
        }`}
      >
        <Text className={`text-sm font-semibold ${dark ? 'text-slate-100' : 'text-slate-800'}`}>
          {isSigningOut ? 'Signing out...' : 'Sign Out'}
        </Text>
      </Pressable>
    </View>
  );
}
