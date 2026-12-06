/**
 * Visual design tokens for the instrument's "noir console" look.
 *
 * Kept as plain constants (not a theme provider) because the surface is a single
 * screen and the palette is deliberately monochrome; it still gives one place to
 * change hues instead of scattering hex literals across components.
 */
export const palette = {
  canvas: "#08080a",
  surface: "#0d0d10",
  surfaceRaised: "#121216",
  line: "#24242b",
  lineSoft: "#2a2a31",
  grid: "#24242b",
  text: "#cfcfd6",
  textStrong: "#ffffff",
  textMuted: "#80808a",
  textDim: "#5d5d66",
  textFaint: "#44444c",
  edge: "#e0e0e6",
} as const;

export const layout = {
  headerHeight: 48,
  footerHeight: 28,
  sidebarWidth: 176,
  gridStep: 24,
} as const;

/** Dash pattern per port type, mirrored in the node renderer. */
export const portDash: Record<string, string | undefined> = {
  audio: undefined,
  note: "6 3",
  ctx: "2 3",
  clock: "1 4",
};
