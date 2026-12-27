/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./src/**/*.{js,jsx,ts,tsx}'],
  presets: [require('nativewind/preset')],
  theme: {
    extend: {
      fontFamily: {
        heading: ['Sora_700Bold', 'System'],
        sans: ['PlusJakartaSans_400Regular', 'System'],
      },
      colors: {
        bgPrimary: '#F1F5F9',
        bgSurface: '#FFFFFF',
        bgConsole: '#0B1120',
        emergency: '#E11D48',
        emergencyDark: '#BE123C',
        available: '#0D9488',
        enRoute: '#F59E0B',
        info: '#4F46E5',
        offline: '#64748B',
        simulated: '#7C3AED',
      },
    },
  },
  plugins: [],
};
