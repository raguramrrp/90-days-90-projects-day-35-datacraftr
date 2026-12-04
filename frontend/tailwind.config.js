/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        void: '#070B18',
        navy: '#0B1225',
        panel: 'rgba(25, 34, 65, 0.65)',
        glassBorder: 'rgba(150, 170, 255, 0.22)',
        purple: {
          primary: '#7955F5',
          glow: '#6B4AF4',
        },
        accent: {
          blue: '#318BFF',
          cyan: '#28C7E8',
          teal: '#20D6B0',
          green: '#28D69A',
        },
        text: {
          main: '#F4F6FF',
          secondary: '#A6B0CA',
        },
      },
      fontFamily: {
        sans: ['"Plus Jakarta Sans"', '"Inter"', 'system-ui', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'monospace'],
      },
      boxShadow: {
        glass: '0 16px 40px -12px rgba(2, 6, 23, 0.72), inset 0 1px 0 0 rgba(255, 255, 255, 0.08)',
        'purple-pill': '0 8px 24px -4px rgba(121, 85, 245, 0.55)',
        'cyan-pill': '0 8px 24px -4px rgba(40, 199, 232, 0.45)',
      },
    },
  },
  plugins: [],
};
