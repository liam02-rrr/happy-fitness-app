// Farbschema der App (Einstellungen → Darstellung). Die Farben selbst stehen in css/tokens.css,
// bar = Farbe der Browser-/Statusleiste (meta theme-color, muss ein fester Wert sein).
// Zusätzlich im localStorage gemerkt, damit index.html das Schema schon vor dem ersten Bild setzen kann.
// Gespeichert in den Einstellungen unter colorTheme (der alte Schlüssel theme stammt aus dem dunklen Design).

export const DEFAULT_THEME = 'sage';

export const THEMES = [
  { id: 'sage', label: 'Salbei', hint: 'Hell mit Grün', bar: '#F7F8F6', light: true },
  { id: 'dark', label: 'Dunkel', hint: 'Dunkelblau', bar: '#0A0F1C', light: false },
  { id: 'sand', label: 'Sand', hint: 'Hell mit Braun', bar: '#F6F1E9', light: true },
  { id: 'terra', label: 'Terra', hint: 'Hell mit Rot', bar: '#F6F1E9', light: true },
];

const STORAGE_KEY = 'overload-color-theme';

export function applyTheme(id) {
  const theme = THEMES.find((t) => t.id === id) ?? THEMES[0];
  const root = document.documentElement;
  if (theme.id === DEFAULT_THEME) delete root.dataset.theme;
  else root.dataset.theme = theme.id;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme.bar);
  document.querySelector('meta[name="color-scheme"]')?.setAttribute('content', theme.light ? 'light' : 'dark');
  try {
    localStorage.setItem(STORAGE_KEY, theme.id);
  } catch {
    // privater Modus: Schema gilt trotzdem, nur der Start blitzt kurz im Standard auf
  }
}
