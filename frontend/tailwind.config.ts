import type { Config } from 'tailwindcss';

const config: Config = {
  content: ['./app/**/*.{ts,tsx}', './components/**/*.{ts,tsx}', './lib/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        ink: { 950: '#030712', 900: '#060b16', 850: '#09111f', 800: '#0c1627', 700: '#132238', 600: '#1c314c' },
        signal: { DEFAULT: '#38bdf8', cyan: '#22d3ee', amber: '#f59e0b', danger: '#fb7185', ok: '#34d399' },
      },
      fontFamily: {
        sans: ['ui-sans-serif', 'system-ui', '"Segoe UI"', 'Roboto', 'Helvetica', 'Arial', 'sans-serif'],
        mono: ['ui-monospace', 'SFMono-Regular', 'Menlo', 'Consolas', 'monospace'],
      },
    },
  },
  plugins: [],
};
export default config;
