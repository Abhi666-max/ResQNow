import { create } from 'zustand';
import type { AppLanguage } from '@/i18n/driverStrings';

interface DriverPrefsState {
  language: AppLanguage;
  spokenLanguages: AppLanguage[];
  inAppAlertsEnabled: boolean;
  autoTranslateEnabled: boolean;
  setLanguage: (lang: AppLanguage) => void;
  toggleSpokenLanguage: (lang: AppLanguage) => void;
  setInAppAlertsEnabled: (enabled: boolean) => void;
  setAutoTranslateEnabled: (enabled: boolean) => void;
}

export const useDriverPrefsStore = create<DriverPrefsState>((set) => ({
  language: 'en',
  spokenLanguages: ['en'],
  inAppAlertsEnabled: true,
  autoTranslateEnabled: false,
  setLanguage: (language) => set({ language }),
  toggleSpokenLanguage: (lang) =>
    set((state) => {
      const exists = state.spokenLanguages.includes(lang);
      if (exists && state.spokenLanguages.length === 1) {
        return state;
      }
      const next = exists
        ? state.spokenLanguages.filter((l) => l !== lang)
        : [...state.spokenLanguages, lang];
      return { spokenLanguages: next };
    }),
  setInAppAlertsEnabled: (inAppAlertsEnabled) => set({ inAppAlertsEnabled }),
  setAutoTranslateEnabled: (autoTranslateEnabled) => set({ autoTranslateEnabled }),
}));
