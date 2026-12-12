/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  darkMode: 'class',
  theme: {
    extend: {
      fontFamily: {
        display: ['Plus Jakarta Sans', 'Inter', '-apple-system', 'BlinkMacSystemFont', 'Segoe UI', 'Roboto', 'sans-serif'],
        sans: ['Inter', '-apple-system', 'BlinkMacSystemFont', 'Segoe UI', 'Roboto', 'sans-serif'],
        mono: ['Consolas', 'ui-monospace', 'SFMono-Regular', 'Menlo', 'Monaco', 'Liberation Mono', 'monospace']
      },
      colors: {
        forest: {
          DEFAULT: '#033E32',
          50: '#EDF7F4',
          100: '#D5EFE7',
          200: '#ACDDD0',
          300: '#7DC7B4',
          400: '#4AA793',
          500: '#1A826F',
          600: '#0F6B5A',
          700: '#085446',
          800: '#033E32',
          900: '#022B23',
          950: '#011B16'
        },
        ecru: {
          DEFAULT: '#F8F9EC',
          50: '#FDFFF5',
          100: '#F8F9EC',
          200: '#EFF1D8',
          300: '#E3E6C0',
          400: '#D2D6A1',
          500: '#B9BE7E'
        },
        charcoal: {
          DEFAULT: '#1B2421',
          50: '#F4F6F5',
          100: '#E4E7E6',
          200: '#C7CCCB',
          300: '#A6AEAC',
          400: '#798380',
          500: '#555E5C',
          600: '#3D4543',
          700: '#2B3230',
          800: '#1B2421',
          900: '#121816',
          950: '#0A0F0D'
        }
      },
      boxShadow: {
        'xs': '0 1px 2px 0 rgba(0, 0, 0, 0.04)',
        '2xs': '0 1px 1px 0 rgba(0, 0, 0, 0.02)',
        'card': '0 1px 3px 0 rgba(3, 62, 50, 0.05), 0 1px 2px -1px rgba(3, 62, 50, 0.05)',
        'card-hover': '0 6px 16px -2px rgba(3, 62, 50, 0.08), 0 2px 6px -2px rgba(3, 62, 50, 0.04)'
      }
    },
  },
  plugins: [],
}
