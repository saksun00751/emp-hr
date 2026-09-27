export const SITE_THEME_PRESETS = [
  { id: "ocean", name: "Ocean", primary: "#2563eb", secondary: "#dbeafe" },
  { id: "violet", name: "Violet", primary: "#7c3aed", secondary: "#ede9fe" },
  { id: "emerald", name: "Emerald", primary: "#059669", secondary: "#d1fae5" },
  { id: "sunset", name: "Sunset", primary: "#ea580c", secondary: "#ffedd5" },
  { id: "rose", name: "Rose", primary: "#e11d48", secondary: "#ffe4e6" },
] as const;

export type SiteThemePreset = (typeof SITE_THEME_PRESETS)[number]["id"];

export function isSiteThemePreset(value: string): value is SiteThemePreset {
  return SITE_THEME_PRESETS.some((preset) => preset.id === value);
}

export function getSiteThemePreset(value: string) {
  return SITE_THEME_PRESETS.find((preset) => preset.id === value) ?? SITE_THEME_PRESETS[1];
}
