import type { ReactNode } from 'react';
import {
  ActivityIndicator,
  Pressable,
  type PressableProps,
  Text,
  View,
} from 'react-native';

export type AppButtonVariant =
  | 'primary'
  | 'secondary'
  | 'outline'
  | 'destructive'
  | 'success'
  | 'info';

export type AppButtonSize = 'sm' | 'md' | 'lg';

export interface AppButtonProps extends Omit<PressableProps, 'children'> {
  label: string;
  variant?: AppButtonVariant;
  size?: AppButtonSize;
  loading?: boolean;
  leftIcon?: ReactNode;
  fullWidth?: boolean;
  className?: string;
}

const VARIANT_CONTAINER: Record<AppButtonVariant, string> = {
  primary: 'bg-emergency active:bg-emergencyDark border border-transparent',
  secondary: 'bg-slate-200 active:bg-slate-300 border border-transparent',
  outline: 'bg-bgSurface active:bg-slate-100 border border-slate-300',
  destructive: 'bg-rose-50 active:bg-rose-100 border border-rose-200',
  success: 'bg-available active:opacity-90 border border-transparent',
  info: 'bg-info active:opacity-90 border border-transparent',
};

const VARIANT_TEXT: Record<AppButtonVariant, string> = {
  primary: 'text-white',
  secondary: 'text-slate-900',
  outline: 'text-slate-900',
  destructive: 'text-emergencyDark',
  success: 'text-white',
  info: 'text-white',
};

const VARIANT_SPINNER: Record<AppButtonVariant, string> = {
  primary: '#FFFFFF',
  secondary: '#0F172A',
  outline: '#0F172A',
  destructive: '#BE123C',
  success: '#FFFFFF',
  info: '#FFFFFF',
};

const SIZE_CONTAINER: Record<AppButtonSize, string> = {
  sm: 'min-h-[38px] px-3 rounded-xl',
  md: 'min-h-[48px] px-4 rounded-2xl',
  lg: 'min-h-[54px] px-5 rounded-2xl',
};

const SIZE_TEXT: Record<AppButtonSize, string> = {
  sm: 'text-xs font-semibold',
  md: 'text-sm font-semibold',
  lg: 'text-base font-bold',
};

export function AppButton({
  label,
  variant = 'primary',
  size = 'md',
  loading = false,
  disabled = false,
  leftIcon,
  fullWidth = true,
  className = '',
  ...rest
}: AppButtonProps) {
  const isDisabled = disabled || loading;

  return (
    <Pressable
      disabled={isDisabled}
      className={[
        'flex-row items-center justify-center',
        fullWidth ? 'w-full' : 'self-start',
        SIZE_CONTAINER[size],
        VARIANT_CONTAINER[variant],
        isDisabled ? 'opacity-50' : '',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
      {...rest}
    >
      {loading ? (
        <ActivityIndicator color={VARIANT_SPINNER[variant]} size="small" />
      ) : (
        <View className="flex-row items-center justify-center gap-2">
          {leftIcon}
          <Text
            numberOfLines={1}
            className={`${SIZE_TEXT[size]} ${VARIANT_TEXT[variant]}`}
          >
            {label}
          </Text>
        </View>
      )}
    </Pressable>
  );
}
