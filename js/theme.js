// Farbschema der App (Einstellungen → Darstellung). Die Farben selbst stehen in css/tokens.css,
// bar = Farbe der Browser-/Statusleiste (meta theme-color, muss ein fester Wert sein).
// Zusätzlich im localStorage gemerkt, damit index.html das Schema schon vor dem ersten Bild setzen kann.

export const THEMES = [
  { id: 'dark', label: 'Dunkel', hint: 'Dunkelblau', bar: '#0A0F1C' },
  { id: 'sand', label: 'Sand', hint: 'Hell mit Braun', bar: '#F3EDE3' },
  { id: 'terra', label: 'Terra', hint: 'Hell mit Rot', bar: '#F3EDE3' },
];

const STORAGE_KEY = 'overload-theme';

export function applyTheme(id) {
  const theme = THEMES.find((t) => t.id === id) ?? THEMES[0];
  const root = document.documentElement;
  if (theme.id === 'dark') delete root.dataset.theme;
  else root.dataset.theme = theme.id;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme.bar);
  document.querySelector('meta[name="color-scheme"]')?.setAttribute('content', theme.id === 'dark' ? 'dark' : 'light');
  try {
    localStorage.setItem(STORAGE_KEY, theme.id);
  } catch {
    // privater Modus: Schema gilt trotzdem, nur der Start blitzt kurz dunkel auf
  }
}
