import { Pressable, ScrollView, Text } from 'react-native';
import type { EmergencyType } from '@/types/domain';

interface EmergencyTypeChipsProps {
  selected: EmergencyType;
  onSelect: (type: EmergencyType) => void;
}

const EMERGENCY_OPTIONS: Array<{ type: EmergencyType; label: string }> = [
  { type: 'general', label: 'General Medical Emergency' },
  { type: 'cardiac', label: 'Cardiac Emergency' },
  { type: 'trauma', label: 'Accident / Trauma' },
  { type: 'stroke', label: 'Stroke' },
  { type: 'breathing', label: 'Breathing Difficulty' },
  { type: 'maternity', label: 'Maternity Emergency' },
];

export function EmergencyTypeChips({ selected, onSelect }: EmergencyTypeChipsProps) {
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={{ gap: 8, paddingVertical: 4 }}
    >
      {EMERGENCY_OPTIONS.map((item) => {
        const isSelected = selected === item.type;
        return (
          <Pressable
            key={item.type}
            onPress={() => onSelect(item.type)}
            className={`min-h-[48px] px-4 rounded-full items-center justify-center border ${
              isSelected
                ? 'bg-emergency border-emergency'
                : 'bg-bgSurface border-slate-300'
            }`}
          >
            <Text
              className={`text-sm font-semibold ${
                isSelected ? 'text-white' : 'text-slate-700'
              }`}
            >
              {item.label}
            </Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}
