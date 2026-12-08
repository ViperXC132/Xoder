export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: { extend: {
    colors: { ink: '#14141C', panel: '#1D1D29', edge: '#2E2E3F', fog: '#ECEAF4', dim: '#9391A8', forge: '#FFA64D' },
    fontFamily: { sans: ['"Bricolage Grotesque"', 'system-ui', 'sans-serif'], mono: ['"JetBrains Mono"', 'ui-monospace', 'monospace'] },
  } },
};
