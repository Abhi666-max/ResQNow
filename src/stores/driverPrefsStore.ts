import { create } from 'zustand';
import type { AppLanguage } from '@/i18n/driverStrings';

interface DriverPrefsState {
  language: AppLanguage;
  inAppAlertsEnabled: boolean;
  setLanguage: (lang: AppLanguage) => void;
  setInAppAlertsEnabled: (enabled: boolean) => void;
}

export const useDriverPrefsStore = create<DriverPrefsState>((set) => ({
  language: 'en',
  inAppAlertsEnabled: true,
  setLanguage: (language) => set({ language }),
  setInAppAlertsEnabled: (inAppAlertsEnabled) => set({ inAppAlertsEnabled }),
}));
