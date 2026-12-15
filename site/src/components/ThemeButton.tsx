import { useState } from 'react';

// Every mozabes.github.io site shares one localStorage, so the key is this site's own.
// index.html reads it before the first paint.
const KEY = 'ygg-animation-theme';

/** Light or dark. The system decides until it is pressed. */
export function ThemeButton() {
  const [dark, setDark] = useState(() => {
    const chosen = document.documentElement.dataset.theme;
    return chosen ? chosen === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
  });
  const toggle = () => {
    const theme = dark ? 'light' : 'dark';
    document.documentElement.dataset.theme = theme;
    try {
      localStorage.setItem(KEY, theme);
    } catch {
      /* storage unavailable */
    }
    setDark(!dark);
  };
  return (
    <button type="button" className="theme-button" aria-label={`Switch to the ${dark ? 'light' : 'dark'} theme`} onClick={toggle}>
      <svg viewBox="0 0 24 24" aria-hidden="true">
        {dark ? (
          <path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5Z" strokeLinejoin="round" />
        ) : (
          <path d="M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4" />
        )}
      </svg>
    </button>
  );
}
