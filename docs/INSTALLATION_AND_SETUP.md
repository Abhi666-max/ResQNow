# Installation & Setup

## Prerequisites
- Node.js 20+, npm
- Android Studio / Android SDK + USB debugging (or Android emulator)
- Supabase project with migrations `0001`–`0012` deployed

## Steps
```powershell
cd "D:\Personal Projects\ResQNow"
npm install
# Configure .env with EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_ANON_KEY
npx expo start --dev-client
```

For USB-connected Android device:
```powershell
adb reverse tcp:8081 tcp:8081
```
