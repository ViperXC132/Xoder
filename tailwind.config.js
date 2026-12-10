export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        ink: '#0a0a0a',
        panel: '#111111',
        edge: '#2a2a2a',
        fog: '#f5f5f5',
        dim: '#8a8a8a',
        // forge kept as alias → neutral accent (no orange)
        forge: '#e8e8e8',
      },
      fontFamily: {
        sans: ['"Bricolage Grotesque"', 'system-ui', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'monospace'],
      },
    },
  },
};
