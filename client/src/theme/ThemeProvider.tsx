import { createContext, useCallback, useContext, useMemo, useState, type CSSProperties, type ReactNode } from "react";
import { themeConfigurationSchema, themeTokensSchema, type ThemeConfiguration, type ThemePreset, type ThemeTokens } from "@kritix/shared";
import { builtInThemes, type BuiltInTheme } from "./themes.js";

interface ThemeContextValue {
  configuration: ThemeConfiguration;
  definition: BuiltInTheme;
  tokens: ThemeTokens;
  setPreset: (preset: ThemePreset) => void;
  setConfiguration: (configuration: ThemeConfiguration) => void;
}

const ThemeContext = createContext<ThemeContextValue | undefined>(undefined);

interface ThemeProviderProps {
  children: ReactNode;
  initialTheme?: ThemePreset | ThemeConfiguration;
}

function asConfiguration(theme: ThemePreset | ThemeConfiguration): ThemeConfiguration {
  const configuration = typeof theme === "string" ? { preset: theme } : theme;
  return themeConfigurationSchema.parse(configuration);
}

export function ThemeProvider({ children, initialTheme = "obsidian-cyber" }: ThemeProviderProps) {
  const [configuration, setConfigurationState] = useState<ThemeConfiguration>(() => asConfiguration(initialTheme));
  const definition = builtInThemes[configuration.preset];
  const tokens = useMemo(
    () => themeTokensSchema.parse({ ...definition.tokens, ...configuration.overrides }),
    [configuration.overrides, definition.tokens],
  );

  const setPreset = useCallback((preset: ThemePreset): void => {
    setConfigurationState((current) => current.preset === preset ? current : { ...current, preset });
  }, []);
  const setConfiguration = useCallback((next: ThemeConfiguration): void => {
    setConfigurationState(asConfiguration(next));
  }, []);

  const variables = {
    "--theme-background": tokens.background,
    "--theme-surface": tokens.surface,
    "--theme-surface-raised": tokens.surfaceRaised,
    "--theme-foreground": tokens.foreground,
    "--theme-muted": tokens.muted,
    "--theme-primary": tokens.primary,
    "--theme-secondary": tokens.secondary,
    "--theme-border": tokens.border,
    "--theme-success": tokens.success,
    "--theme-danger": tokens.danger,
    "--theme-radius": definition.radius,
    "--theme-control-radius": definition.controlRadius,
    "--theme-border-width": definition.borderWidth,
    "--theme-shadow": definition.shadow,
    "--theme-blur": definition.blur,
    "--theme-accent-gradient": definition.accentGradient,
  } as CSSProperties;

  const value = useMemo<ThemeContextValue>(
    () => ({ configuration, definition, tokens, setPreset, setConfiguration }),
    [configuration, definition, tokens, setConfiguration, setPreset],
  );

  return (
    <ThemeContext.Provider value={value}>
      <div className="theme-root" data-theme={configuration.preset} data-color-scheme={definition.colorScheme} style={variables}>
        {children}
      </div>
    </ThemeContext.Provider>
  );
}

export function useTheme(): ThemeContextValue {
  const value = useContext(ThemeContext);
  if (!value) throw new Error("useTheme must be used inside a ThemeProvider.");
  return value;
}
