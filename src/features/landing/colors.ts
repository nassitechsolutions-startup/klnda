// Per-category / per-step accent colors, computed as oklch() strings exactly like the mockup's
// renderVals() does — one hue drives an icon accent, a soft tile background, a corner wash
// gradient and a hover glow shadow, each shifted lighter/less saturated in dark mode.

export function categoryColors(hue: number, dark: boolean) {
  const accentL = dark ? 0.74 : 0.58
  const tileL = dark ? 0.3 : 0.95
  const tileC = dark ? 0.07 : 0.045
  const washL = dark ? 0.42 : 0.93
  const washA = dark ? 0.5 : 0.62
  const glowL = dark ? 0.42 : 0.62
  const glowA = dark ? 0.34 : 0.24

  return {
    accent: `oklch(${accentL} .19 ${hue})`,
    tile: `oklch(${tileL} ${tileC} ${hue})`,
    wash: `radial-gradient(120% 90% at 100% 0%, oklch(${washL} .09 ${hue} / ${washA}), transparent 62%)`,
    glow: `0 14px 30px oklch(${glowL} .18 ${hue} / ${glowA})`,
  }
}

export function stepColors(hue: number, dark: boolean) {
  const tileL1 = dark ? 0.7 : 0.62
  const tileL2 = dark ? 0.6 : 0.54
  const washL = dark ? 0.48 : 0.68
  const washA = dark ? 0.36 : 0.22
  const glowL = dark ? 0.4 : 0.6
  const glowA = dark ? 0.36 : 0.22
  const ruleL = dark ? 0.7 : 0.62

  return {
    tile: `linear-gradient(135deg, oklch(${tileL1} .21 ${hue}), oklch(${tileL2} .19 ${(hue + 18) % 360}))`,
    wash: `radial-gradient(closest-side, oklch(${washL} .19 ${hue} / ${washA}), transparent)`,
    glow: `0 18px 40px oklch(${glowL} .18 ${hue} / ${glowA})`,
    rule: `oklch(${ruleL} .21 ${hue})`,
  }
}
