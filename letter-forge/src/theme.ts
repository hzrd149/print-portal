import { themeGet, themeOnChanged, type Theme } from '@napplet/sdk';

/*
 * The napplet wears the web app's palette (website/src/theme.css and
 * theme-dark.css). NAP-THEME only picks which of the two sets applies: a shell
 * theme whose background is darker than its text turns on `.dark`, exactly the
 * class the website toggles. Without a usable shell theme the system
 * preference decides.
 */

const HEX = /^#([0-9a-f]{6})$/i;

/** WCAG relative luminance of a `#rrggbb` color. */
function luminance(hex: string): number {
  const n = Number.parseInt(hex.slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => {
    const v = c / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Whether a NAP-THEME payload is a dark theme, or undefined when its colors are unusable. */
export function isDarkTheme(theme: Theme | undefined): boolean | undefined {
  const { background, text } = theme?.colors ?? {};
  if (typeof background !== 'string' || !HEX.test(background)) return undefined;
  if (typeof text === 'string' && HEX.test(text)) return luminance(background) < luminance(text);
  return luminance(background) < 0.18;
}

function paint(dark: boolean) {
  document.documentElement.classList.toggle('dark', dark);
}

/** Follow the shell theme when `useShell` is set, else (and until it answers) the system preference. */
export function installTheme(useShell: boolean): () => void {
  const system = window.matchMedia('(prefers-color-scheme: dark)');
  let shell: boolean | undefined;
  const update = () => paint(shell ?? system.matches);
  const onSystem = () => update();
  system.addEventListener('change', onSystem);
  update();
  let close = () => {};
  if (useShell) {
    const apply = (theme: Theme) => {
      shell = isDarkTheme(theme);
      update();
    };
    themeGet()
      .then(apply)
      .catch(() => {});
    try {
      const sub = themeOnChanged(apply);
      close = () => sub.close();
    } catch {
      // The domain vanished between the check and the subscription; keep the system preference.
    }
  }
  return () => {
    system.removeEventListener('change', onSystem);
    close();
  };
}
