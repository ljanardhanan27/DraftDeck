/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        arena: {
          bg: '#0B1120',
          panel: '#131C31',
          border: '#23314F',
          blue: '#2563EB',
          red: '#DC2626',
          gold: '#FACC15',
        },
      },
    },
  },
  plugins: [],
};
