import { themePresets, type ThemePreset } from "@kritix/shared";
import { builtInThemes } from "./themes.js";
import { useTheme } from "./ThemeProvider.js";

const swatches: Record<ThemePreset, string[]> = {
  "obsidian-cyber": ["#060913", "#6366F1", "#06B6D4"],
  "frosted-glass": ["#EAF0FA", "#425FE3", "#18A6C8"],
  "neo-brutalist": ["#FFF1C9", "#F04464", "#10AFA2"],
  "minimalist-saas": ["#F7F8FB", "#5B5BD6", "#218C91"],
  "aurora-vibrant": ["#110D27", "#9B78FF", "#FF7A91"],
  "midnight-amethyst": ["#0D0A1A", "#AE91FF", "#F17CB5"],
  "forest-canopy": ["#071510", "#46D49A", "#75D9EA"],
  "electric-noir": ["#0C1118", "#FF9A48", "#36CDE0"],
  "lavender-bloom": ["#F6F1FF", "#805AD5", "#DB6FA8"],
  "peach-paper": ["#FFF4EB", "#E66F50", "#D6A03E"],
  "arctic-lagoon": ["#EFFAFF", "#167DAB", "#39BFAE"],
  "crimson-eclipse": ["#10090D", "#F04462", "#FF8A9B"],
};

export function ThemePicker({ compact = false, selectedTheme, onSelect }: {
  compact?: boolean;
  selectedTheme?: ThemePreset;
  onSelect?: (preset: ThemePreset) => void;
}) {
  const { configuration, setPreset } = useTheme();
  const currentTheme = selectedTheme ?? configuration.preset;

  return (
    <div className={`theme-picker${compact ? " is-compact" : ""}`} role="group" aria-label="Choose an app theme">
      {(["light", "dark"] as const).map((scheme) => {
        const themes = themePresets.filter((preset) => builtInThemes[preset].colorScheme === scheme);
        return <section className={`theme-picker-group is-${scheme}`} key={scheme} aria-label={`${scheme} themes`}>
          <h3><span>{scheme === "light" ? "☼" : "☾"}</span>{scheme === "light" ? "Light themes" : "Dark themes"}<small>{themes.length}</small></h3>
          <div className="theme-group-choices">
            {themes.map((preset) => {
              const theme = builtInThemes[preset];
              const active = currentTheme === preset;
              return (
                <button
                  key={preset}
                  className={`theme-choice${active ? " is-active" : ""}`}
                  type="button"
                  aria-pressed={active}
                  aria-label={`${theme.label}: ${theme.description}`}
                  title={theme.description}
                  onClick={() => {
                    if (selectedTheme === undefined) setPreset(preset);
                    onSelect?.(preset);
                  }}
                >
                  <span className="theme-swatches" aria-hidden="true">
                    {swatches[preset].map((color, index) => (
                      <span key={`${color}-${index}`} style={{ backgroundColor: color }} />
                    ))}
                  </span>
                  <span className="theme-choice-label">{theme.label}</span>
                  <span className="theme-choice-check" aria-hidden="true">{active ? "✓" : ""}</span>
                </button>
              );
            })}
          </div>
        </section>;
      })}
    </div>
  );
}
