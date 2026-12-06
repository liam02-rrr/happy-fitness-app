// Übungsauswahl und Sortierung (SPEC.md, Abschnitt 7.9). Reine Funktionen.
import { muscleShares } from './volume.js';

export function daysBetween(fromDate, toDate) {
  return Math.round((Date.parse(toDate) - Date.parse(fromDate)) / 86400000);
}

/**
 * Übungen der gewählten Gruppen sortieren.
 * Standard: längste Pause zuerst. Zeitmodus kurz: höchster Effizienzwert zuerst.
 * Nie ausgeführte Übungen kommen in den eigenen Abschnitt „Neu“.
 * @param lastDone Map exerciseId → Datum
 * @param efficiencyOf (exercise) => Zahl, nur für Modus kurz
 */
export function sortForSelection(exercises, lastDone, { timeMode = 'normal', efficiencyOf = null } = {}) {
  const done = exercises.filter((e) => lastDone.has(e.id));
  const fresh = exercises.filter((e) => !lastDone.has(e.id)).sort((a, b) => a.name.localeCompare(b.name, 'de'));
  if (timeMode === 'short' && efficiencyOf) {
    done.sort((a, b) => efficiencyOf(b) - efficiencyOf(a) || lastDone.get(a.id).localeCompare(lastDone.get(b.id)));
  } else {
    done.sort((a, b) => lastDone.get(a.id).localeCompare(lastDone.get(b.id)));
  }
  return { done, fresh };
}

// Am längsten nicht gemacht zuerst; nie gemacht gilt als am längsten
const oldestFirst = (lastDone) => (a, b) => (lastDone.get(a.id) ?? '').localeCompare(lastDone.get(b.id) ?? '')
  || a.name.localeCompare(b.name, 'de');

// Rücken-Plus: 1 Übung mit backPlus, nicht aus den gewählten Gruppen, am längsten nicht ausgeführt
export function backPlusSuggestion(exercises, groups, lastDone) {
  return exercises
    .filter((e) => e.backPlus && !e.archived && !groups.includes(e.muscleGroup))
    .sort(oldestFirst(lastDone))[0] ?? null;
}

// Mobility: lang → 2, normal → 1, kurz → 0; bevorzugt Spürgefühl in den gewählten Gruppen
export function mobilitySuggestions(exercises, groups, timeMode, lastDone, muscles) {
  const count = { long: 2, normal: 1, short: 0 }[timeMode] ?? 1;
  if (!count) return [];
  const groupOf = new Map(muscles.map((m) => [m.id, m.group]));
  const hits = (e) => [...muscleShares(e, muscles).entries()]
    .filter(([id]) => groups.includes(groupOf.get(id)))
    .reduce((sum, [, share]) => sum + share, 0);
  return exercises
    .filter((e) => e.category === 'mobility' && !e.archived)
    .sort((a, b) => hits(b) - hits(a) || oldestFirst(lastDone)(a, b))
    .slice(0, count);
}

// Einstellungen für den Vorschlag je nach Zeitmodus (SPEC 7.10)
export function timeModeModifiers(timeMode, { isFirstOverall = false } = {}) {
  // Aufwärmsatz gibt es ohnehin nur bei der ersten Übung je Muskelgruppe
  if (timeMode === 'short') return { intenseDelta: -1, label: 'kurz: 1 Intensivsatz weniger' };
  if (timeMode === 'long' && isFirstOverall) return { intenseDelta: 1, label: 'lang: +1 Intensivsatz' };
  return null;
}
