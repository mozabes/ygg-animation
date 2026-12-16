import { useState } from 'react';
import { Button, MoonIcon, SunIcon } from '@mozabes/ygg-ui';

// Every mozabes.github.io site shares one localStorage, so the key is this site's own.
// index.html reads it before the first paint.
const KEY = 'ygg-animation-theme';

/** Light or dark. The system decides until it is pressed. */
export function ThemeButton() {
  const [dark, setDark] = useState(() => {
    const { classList } = document.documentElement;
    if (classList.contains('ygg-theme-dark')) return true;
    return !classList.contains('ygg-theme-light') && matchMedia('(prefers-color-scheme: dark)').matches;
  });
  const toggle = () => {
    const theme = dark ? 'light' : 'dark';
    document.documentElement.classList.remove('ygg-theme-light', 'ygg-theme-dark');
    document.documentElement.classList.add(`ygg-theme-${theme}`);
    try {
      localStorage.setItem(KEY, theme);
    } catch {
      /* storage unavailable */
    }
    setDark(!dark);
  };
  return (
    <Button variant="text" circle aria-label={`Switch to the ${dark ? 'light' : 'dark'} theme`} onClick={toggle}>
      {dark ? <MoonIcon /> : <SunIcon />}
    </Button>
  );
}
