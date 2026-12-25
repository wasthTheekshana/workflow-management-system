/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        ink: '#16223B',
        canvas: '#F4F6F8',
        surface: '#FFFFFF',
        rule: '#E1E6EC',
        body: '#3A4658',
        muted: '#5F6B7C',
        accent: { DEFAULT: '#2547D0', hover: '#1B38A8', soft: '#EAEFFD' },
        status: {
          overdue: { DEFAULT: '#B4281E', bg: '#FCEDEB' },
          due: { DEFAULT: '#9A6200', bg: '#FBF1DC' },
          approved: { DEFAULT: '#1F7A4D', bg: '#E4F4EB' },
          progress: { DEFAULT: '#4A5B73', bg: '#E9EDF3' },
          consensus: { DEFAULT: '#5B3FC0', bg: '#EFEAFB' },
        },
      },
      fontFamily: {
        sans: ['"Public Sans"', '"Noto Sans Sinhala"', '"Noto Sans Tamil"', 'system-ui', '-apple-system', 'Segoe UI', 'sans-serif'],
      },
      borderRadius: { control: '6px', panel: '10px' },
      spacing: { safe: 'env(safe-area-inset-bottom)', 62: '15.5rem' },
    },
  },
  plugins: [],
};
