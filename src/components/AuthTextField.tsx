import { useState } from 'react';
import { Pressable, Text, TextInput, View, type TextInputProps } from 'react-native';

interface AuthTextFieldProps extends TextInputProps {
  label: string;
  error?: string | null;
  isPassword?: boolean;
}

export function AuthTextField({
  label,
  error,
  isPassword = false,
  ...inputProps
}: AuthTextFieldProps) {
  const [hidden, setHidden] = useState(isPassword);

  return (
    <View className="mb-4">
      <Text className="text-sm font-semibold text-slate-800 mb-1.5">{label}</Text>
      <View
        className={`flex-row items-center bg-bgSurface border rounded-2xl px-4 min-h-[52px] ${
          error ? 'border-emergency' : 'border-slate-300'
        }`}
      >
        <TextInput
          className="flex-1 text-base text-slate-900 py-3"
          placeholderTextColor="#94A3B8"
          secureTextEntry={isPassword ? hidden : false}
          {...inputProps}
        />
        {isPassword ? (
          <Pressable
            onPress={() => setHidden((prev) => !prev)}
            className="min-h-[48px] px-2 justify-center"
            accessibilityRole="button"
            accessibilityLabel={hidden ? 'Show password' : 'Hide password'}
          >
            <Text className="text-sm font-semibold text-info">
              {hidden ? 'Show' : 'Hide'}
            </Text>
          </Pressable>
        ) : null}
      </View>
      {error ? <Text className="text-xs text-emergency mt-1.5">{error}</Text> : null}
    </View>
  );
}
