/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Inter', 'system-ui', 'Segoe UI', 'Roboto', 'sans-serif'],
      },
      colors: {
        brand: {
          50:  '#eef2ff',
          100: '#e0e7ff',
          200: '#c7d2fe',
          400: '#818cf8',
          500: '#6366f1',
          600: '#4f46e5',
          700: '#4338ca',
          800: '#3730a3',
        },
      },
      boxShadow: {
        card:      '0 1px 3px rgba(0,0,0,.05), 0 1px 2px rgba(0,0,0,.03)',
        'card-md': '0 4px 12px rgba(0,0,0,.08), 0 2px 4px rgba(0,0,0,.04)',
        modal:     '0 24px 64px rgba(0,0,0,.18)',
      },
      keyframes: {
        'modal-in': {
          from: { opacity: '0', transform: 'scale(.96) translateY(8px)' },
          to:   { opacity: '1', transform: 'scale(1) translateY(0)' },
        },
      },
      animation: {
        'modal-in': 'modal-in .15s ease-out',
      },
    },
  },
  plugins: [],
}
