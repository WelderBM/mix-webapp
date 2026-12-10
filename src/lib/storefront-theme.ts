export const STOREFRONT_COLORS = {
  primary: "#e3141e",
  secondary: "#b30f1f",
} as const;

const LEGACY_PRIMARY = "#7c3aed";
const LEGACY_SECONDARY = "#16a34a";

interface ThemeInput {
  primaryColor?: string | null;
  secondaryColor?: string | null;
  activeTheme?: string;
}

function normalizeHexColor(value: string | null | undefined): string | null {
  if (typeof value !== "string") return null;
  const color = value.trim().toLowerCase();
  if (/^#[\da-f]{6}$/.test(color)) return color;
  if (!/^#[\da-f]{3}$/.test(color)) return null;
  return `#${Array.from(color.slice(1), (digit) => digit.repeat(2)).join("")}`;
}

export function resolveStorefrontColors(theme?: ThemeInput | null) {
  const primary = normalizeHexColor(theme?.primaryColor);
  const secondary = normalizeHexColor(theme?.secondaryColor);
  const isDefault = theme?.activeTheme == null || theme.activeTheme === "default";

  if (isDefault && primary === LEGACY_PRIMARY && secondary === LEGACY_SECONDARY) {
    return STOREFRONT_COLORS;
  }

  return {
    primary: primary ?? STOREFRONT_COLORS.primary,
    secondary: secondary ?? STOREFRONT_COLORS.secondary,
  };
}
