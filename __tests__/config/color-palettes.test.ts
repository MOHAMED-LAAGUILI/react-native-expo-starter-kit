/**
 * Accent palettes are injected at runtime (ThemeProvider →
 * Uniwind.updateCSSVariables), so they skip Uniwind's build-time colour
 * conversion. React Native only reads hex / rgb() / hsl() / named colours —
 * an `oklch(…)` value rendered as no colour on real Android devices.
 */
import { COLOR_PALETTES } from '../../src/config/color-palettes';

const HEX = /^#(?:[0-9a-f]{6}|[0-9a-f]{8})$/i;

describe('color palettes', () => {
  it.each(COLOR_PALETTES.map(p => [p.key, p] as const))('%s uses only hex colours', (_key, palette) => {
    expect(palette.color).toMatch(HEX);
    for (const theme of [palette.light, palette.dark]) {
      for (const [name, value] of Object.entries(theme)) {
        expect(name).toMatch(/^--color-/);
        expect(value).toMatch(HEX);
      }
    }
  });
});
