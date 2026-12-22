export type AppLanguage = 'en' | 'hi' | 'mr';

export const DRIVER_STRINGS: Record<
  AppLanguage,
  {
    driverConsole: string;
    online: string;
    offline: string;
    goOnline: string;
    goOffline: string;
    incomingOffer: string;
    accept: string;
    decline: string;
    activeTrip: string;
    recentTrips: string;
    completedToday: string;
    settings: string;
    profile: string;
    updateLocation: string;
    signOut: string;
  }
> = {
  en: {
    driverConsole: 'Driver Console',
    online: 'Online',
    offline: 'Offline',
    goOnline: 'Go Online',
    goOffline: 'Go Offline',
    incomingOffer: 'Incoming Dispatch Offer',
    accept: 'Accept',
    decline: 'Decline',
    activeTrip: 'Active Assignment',
    recentTrips: 'Recent Trips',
    completedToday: 'Completed Today',
    settings: 'Settings',
    profile: 'Profile',
    updateLocation: 'Update Location',
    signOut: 'Sign Out',
  },
  hi: {
    driverConsole: 'ड्राइवर कंसोल',
    online: 'ऑनलाइन',
    offline: 'ऑफ़लाइन',
    goOnline: 'ऑनलाइन जाएं',
    goOffline: 'ऑफ़लाइन जाएं',
    incomingOffer: 'नया डिस्पैच अनुरोध',
    accept: 'स्वीकार करें',
    decline: 'अस्वीकार करें',
    activeTrip: 'सक्रिय ट्रिप',
    recentTrips: 'हाल की ट्रिप्स',
    completedToday: 'आज पूर्ण',
    settings: 'सेटिंग्स',
    profile: 'प्रोफ़ाइल',
    updateLocation: 'लोकेशन अपडेट करें',
    signOut: 'साइन आउट',
  },
  mr: {
    driverConsole: 'ड्रायव्हर कन्सोल',
    online: 'ऑनलाइन',
    offline: 'ऑफलाइन',
    goOnline: 'ऑनलाइन व्हा',
    goOffline: 'ऑफलाइन व्हा',
    incomingOffer: 'नवीन डिस्पॅच विनंती',
    accept: 'स्वीकारा',
    decline: 'नाकारा',
    activeTrip: 'सक्रिय ट्रिप',
    recentTrips: 'मागील ट्रिप्स',
    completedToday: 'आज पूर्ण',
    settings: 'सेटिंग्ज',
    profile: 'प्रोफाइल',
    updateLocation: 'लोकेशन अपडेट करा',
    signOut: 'साइन आउट',
  },
};
