import { useContext } from 'react';
import { ThemeContext, type ThemeState } from '@/providers/theme-context';

export function useTheme(): ThemeState {
  const value = useContext(ThemeContext);
  if (!value) throw Error('useTheme must be used inside <ThemeProvider>');
  return value;
}
