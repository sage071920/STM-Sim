// Light/dark theme: follows the system until the user chooses one.

const STORAGE_KEY = 'stm-sim-theme';

export type ThemeName = 'light' | 'dark';

export interface Theme {
  current(): ThemeName;
  toggle(): ThemeName;
}

function stored(): ThemeName | null {
  try {
    const value = localStorage.getItem(STORAGE_KEY);
    return value === 'light' || value === 'dark' ? value : null;
  } catch {
    return null; // storage can be blocked, e.g. in an embedded browser
  }
}

function systemPreference(): ThemeName {
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export function initTheme(): Theme {
  let active = stored() ?? systemPreference();
  const apply = (): void => {
    document.documentElement.dataset.theme = active;
  };
  apply();
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
    if (!stored()) {
      active = systemPreference();
      apply();
    }
  });
  return {
    current: () => active,
    toggle(): ThemeName {
      active = active === 'dark' ? 'light' : 'dark';
      apply();
      try {
        localStorage.setItem(STORAGE_KEY, active);
      } catch {
        // the choice then only lasts for this page view
      }
      return active;
    },
  };
}
