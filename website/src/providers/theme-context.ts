import { createContext } from 'react';
import type { ResolvedTheme, Theme } from '@/lib/theme';

export interface ThemeState {
  /** The user's choice. */
  theme: Theme;
  /** What is showing now. */
  resolvedTheme: ResolvedTheme;
  setTheme(theme: Theme): void;
}

export const ThemeContext = createContext<ThemeState | null>(null);
