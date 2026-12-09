export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        ink: '#111318',
        panel: '#1a1d24',
        edge: '#343943',
        fog: '#e6e8ed',
        dim: '#969da8',
        forge: '#b8bec8',
      },
      fontFamily: {
        sans: ['"Bricolage Grotesque"', 'system-ui', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'monospace'],
      },
      boxShadow: {
        'forge': '0 0 24px -4px rgba(184, 190, 200, 0.28)',
      },
    },
  },
};
