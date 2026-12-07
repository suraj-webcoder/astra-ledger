"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";

export type Theme = "light" | "dark";

type ThemeContextValue = {
  theme: Theme;
  setTheme: (t: Theme) => void;
  toggleTheme: () => void;
};

const ThemeContext = createContext<ThemeContextValue | null>(null);

function applyClass(theme: Theme) {
  const root = document.documentElement;
  root.classList.remove("light", "dark");
  root.classList.add(theme);
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [theme, setThemeState] = useState<Theme>("dark");

  useEffect(() => {
    let targetTheme: Theme;
    try {
      const p = new URLSearchParams(window.location.search);
      const urlTheme = p.get("theme") as Theme | null;
      const stored = localStorage.getItem("astra-theme") as Theme | null;
      if (urlTheme === "light" || urlTheme === "dark") {
        targetTheme = urlTheme;
      } else if (stored === "light" || stored === "dark") {
        targetTheme = stored;
      } else {
        targetTheme = window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
      }
    } catch {
      targetTheme = "dark";
    }
    applyClass(targetTheme);
    queueMicrotask(() => setThemeState(targetTheme));
  }, []);

  const setTheme = useCallback((t: Theme) => {
    setThemeState(t);
    try {
      localStorage.setItem("astra-theme", t);
    } catch {
      /* ignore */
    }
    applyClass(t);
  }, []);

  const toggleTheme = useCallback(() => {
    setThemeState((prev) => {
      const next: Theme = prev === "dark" ? "light" : "dark";
      try {
        localStorage.setItem("astra-theme", next);
      } catch {
        /* ignore */
      }
      applyClass(next);
      return next;
    });
  }, []);

  const value = useMemo(
    () => ({ theme, setTheme, toggleTheme }),
    [theme, setTheme, toggleTheme],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme() {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    throw new Error("useTheme must be used within ThemeProvider");
  }
  return ctx;
}
