/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./src/**/*.{js,jsx,ts,tsx}'],
  presets: [require('nativewind/preset')],
  theme: {
    extend: {
      colors: {
        bgPrimary: '#F8FAFC',
        bgSurface: '#FFFFFF',
        bgConsole: '#0F172A',
        emergency: '#E11D48',
        emergencyDark: '#BE123C',
        available: '#10B981',
        enRoute: '#F59E0B',
        info: '#2563EB',
        offline: '#64748B',
        simulated: '#7C3AED',
      },
    },
  },
  plugins: [],
};
