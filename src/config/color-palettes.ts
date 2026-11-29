// Accent palettes, injected at runtime by ThemeProvider through
// `Uniwind.updateCSSVariables`. Values MUST be hex: unlike global.css (which
// Uniwind converts to hex at build time), these reach the device as-is, and
// React Native cannot read `oklch(…)` — on some Android devices the runtime
// conversion failed and every `bg-primary` / `text-primary` / `bg-primary/20`
// rendered as no colour at all. Guarded by __tests__/config/color-palettes.test.ts.
export const COLOR_PALETTES = [
  {
    color: '#0958e9',
    dark: {
      '--color-chart-1': '#1447e6',
      '--color-primary': '#56a2ff',
      '--color-primary-foreground': '#171717',
      '--color-ring': '#56a2ff',
      '--color-sidebar-primary': '#1447e6',
      '--color-sidebar-primary-foreground': '#fafafa',
    },
    key: 'blue',
    label: 'Blue',
    light: {
      '--color-chart-1': '#155dfc',
      '--color-primary': '#155dfc',
      '--color-primary-foreground': '#fafafa',
      '--color-ring': '#155dfc',
      '--color-sidebar-primary': '#155dfc',
      '--color-sidebar-primary-foreground': '#fafafa',
    },
  },
  {
    color: '#a855f7',
    dark: {
      '--color-chart-1': '#8200d9',
      '--color-primary': '#bf7eff',
      '--color-primary-foreground': '#171717',
      '--color-ring': '#bf7eff',
      '--color-sidebar-primary': '#8200d9',
      '--color-sidebar-primary-foreground': '#fafafa',
    },
    key: 'purple',
    label: 'Purple',
    light: {
      '--color-chart-1': '#9810fa',
      '--color-primary': '#9810fa',
      '--color-primary-foreground': '#fafafa',
      '--color-ring': '#9810fa',
      '--color-sidebar-primary': '#9810fa',
      '--color-sidebar-primary-foreground': '#fafafa',
    },
  },
  {
    color: '#22c55e',
    dark: {
      '--color-chart-1': '#00b981',
      '--color-primary': '#00b981',
      '--color-primary-foreground': '#171717',
      '--color-ring': '#00b981',
      '--color-sidebar-primary': '#00b981',
      '--color-sidebar-primary-foreground': '#fafafa',
    },
    key: 'green',
    label: 'Green',
    light: {
      '--color-chart-1': '#00813a',
      '--color-primary': '#00813a',
      '--color-primary-foreground': '#fafafa',
      '--color-ring': '#00813a',
      '--color-sidebar-primary': '#00813a',
      '--color-sidebar-primary-foreground': '#fafafa',
    },
  },
  {
    color: '#f97316',
    dark: {
      '--color-chart-1': '#fabc00',
      '--color-primary': '#f69e00',
      '--color-primary-foreground': '#171717',
      '--color-ring': '#f69e00',
      '--color-sidebar-primary': '#fabc00',
      '--color-sidebar-primary-foreground': '#fafafa',
    },
    key: 'orange',
    label: 'Orange',
    light: {
      '--color-chart-1': '#ec5600',
      '--color-primary': '#ec5600',
      '--color-primary-foreground': '#fafafa',
      '--color-ring': '#ec5600',
      '--color-sidebar-primary': '#ec5600',
      '--color-sidebar-primary-foreground': '#fafafa',
    },
  },
  {
    color: '#ef4444',
    dark: {
      '--color-chart-1': '#ff6568',
      '--color-primary': '#ff6568',
      '--color-primary-foreground': '#171717',
      '--color-ring': '#ff6568',
      '--color-sidebar-primary': '#ff6568',
      '--color-sidebar-primary-foreground': '#fafafa',
    },
    key: 'red',
    label: 'Red',
    light: {
      '--color-chart-1': '#e40016',
      '--color-primary': '#e40016',
      '--color-primary-foreground': '#fafafa',
      '--color-ring': '#e40016',
      '--color-sidebar-primary': '#e40016',
      '--color-sidebar-primary-foreground': '#fafafa',
    },
  },
  {
    color: '#14b8a6',
    dark: {
      '--color-chart-1': '#00b981',
      '--color-primary': '#00b981',
      '--color-primary-foreground': '#171717',
      '--color-ring': '#00b981',
      '--color-sidebar-primary': '#00b981',
      '--color-sidebar-primary-foreground': '#fafafa',
    },
    key: 'teal',
    label: 'Teal',
    light: {
      '--color-chart-1': '#009488',
      '--color-primary': '#009488',
      '--color-primary-foreground': '#fafafa',
      '--color-ring': '#009488',
      '--color-sidebar-primary': '#009488',
      '--color-sidebar-primary-foreground': '#fafafa',
    },
  },
  {
    color: '#ec4899',
    dark: {
      '--color-chart-1': '#fe6fb7',
      '--color-primary': '#fe6fb7',
      '--color-primary-foreground': '#171717',
      '--color-ring': '#fe6fb7',
      '--color-sidebar-primary': '#fe6fb7',
      '--color-sidebar-primary-foreground': '#fafafa',
    },
    key: 'pink',
    label: 'Pink',
    light: {
      '--color-chart-1': '#e30076',
      '--color-primary': '#e30076',
      '--color-primary-foreground': '#fafafa',
      '--color-ring': '#e30076',
      '--color-sidebar-primary': '#e30076',
      '--color-sidebar-primary-foreground': '#fafafa',
    },

  },
  {
    color: '#76b911',
    key: 'dark-lime',
    label: 'Lime',
    light: {
      '--color-chart-1': '#83cc00',
      '--color-primary': '#83cc00',
      '--color-primary-foreground': '#171717',
      '--color-ring': '#83cc00',
      '--color-sidebar-primary': '#83cc00',
      '--color-sidebar-primary-foreground': '#171717',
    },
    dark: {
      '--color-chart-1': '#619900',
      '--color-primary': '#619900',
      '--color-primary-foreground': '#fafafa',
      '--color-ring': '#619900',
      '--color-sidebar-primary': '#619900',
      '--color-sidebar-primary-foreground': '#fafafa',
    },
  },
] as const;

export type ColorPaletteKey = (typeof COLOR_PALETTES)[number]['key'];
