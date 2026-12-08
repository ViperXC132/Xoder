export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        ink: '#0d0d14',
        panel: '#16161f',
        edge: '#2a2a3a',
        fog: '#eceaf4',
        dim: '#8b89a0',
        forge: '#ff9f43',
      },
      fontFamily: {
        sans: ['"Bricolage Grotesque"', 'system-ui', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'monospace'],
      },
      boxShadow: {
        'forge': '0 0 24px -4px rgba(255, 159, 67, 0.35)',
      },
    },
  },
};
