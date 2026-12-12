import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";

export type StudioAppearance = "dark" | "light";

interface StudioAppearanceContextValue {
  appearance: StudioAppearance;
  toggleAppearance: () => void;
}

const StudioAppearanceContext = createContext<StudioAppearanceContextValue | undefined>(undefined);
const storageKey = "kritix.studioAppearance";

function getInitialAppearance(): StudioAppearance {
  try {
    return window.localStorage.getItem(storageKey) === "light" ? "light" : "dark";
  } catch {
    return "dark";
  }
}

export function StudioAppearanceProvider({ children }: { children: ReactNode }) {
  const [appearance, setAppearance] = useState<StudioAppearance>(getInitialAppearance);
  const toggleAppearance = useCallback((): void => {
    setAppearance((current) => current === "dark" ? "light" : "dark");
  }, []);

  useEffect(() => {
    try { window.localStorage.setItem(storageKey, appearance); } catch { /* Keep the preference for this session when storage is unavailable. */ }
  }, [appearance]);

  const value = useMemo(() => ({ appearance, toggleAppearance }), [appearance, toggleAppearance]);
  return <StudioAppearanceContext.Provider value={value}>{children}</StudioAppearanceContext.Provider>;
}

export function useStudioAppearance(): StudioAppearanceContextValue {
  const value = useContext(StudioAppearanceContext);
  if (!value) throw new Error("useStudioAppearance must be used inside StudioAppearanceProvider.");
  return value;
}

export function AppearanceToggle({ className = "" }: { className?: string }) {
  const { appearance, toggleAppearance } = useStudioAppearance();
  const target = appearance === "dark" ? "light" : "dark";
  return (
    <button className={`appearance-toggle${className ? ` ${className}` : ""}`} type="button" onClick={toggleAppearance} aria-label={`Switch to ${target} Kritix appearance`} title={`Switch to ${target} appearance`} aria-pressed={appearance === "light"}>
      {target === "light"
        ? <svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="12" cy="12" r="4" /><path d="M12 2v2m0 16v2M4.93 4.93l1.42 1.42m11.3 11.3 1.42 1.42M2 12h2m16 0h2M4.93 19.07l1.42-1.42m11.3-11.3 1.42-1.42" /></svg>
        : <svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M20.5 15.4A8.5 8.5 0 0 1 8.6 3.5 8.6 8.6 0 1 0 20.5 15.4Z" /><path d="m16.5 4 .5 1.5 1.5.5-1.5.5-.5 1.5L16 6.5 14.5 6 16 5.5 16.5 4Z" /></svg>}
      <span>{target === "light" ? "Light" : "Dark"}</span>
    </button>
  );
}
