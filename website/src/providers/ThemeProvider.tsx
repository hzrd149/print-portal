import { useEffect, useState, type ReactNode } from 'react';
import { applyTheme, readTheme, resolveTheme, watchSystemTheme, writeTheme, type Theme } from '@/lib/theme';
import { ThemeContext } from './theme-context';

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<Theme>(() => readTheme());
  const [resolvedTheme, setResolved] = useState(() => resolveTheme(theme));

  useEffect(() => {
    const update = () => {
      const next = resolveTheme(theme);
      setResolved(next);
      applyTheme(next);
    };
    update();
    return theme === 'system' ? watchSystemTheme(update) : undefined;
  }, [theme]);

  const setTheme = (next: Theme) => {
    writeTheme(next);
    setThemeState(next);
  };

  return <ThemeContext value={{ theme, resolvedTheme, setTheme }}>{children}</ThemeContext>;
}
