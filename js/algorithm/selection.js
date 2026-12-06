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

/**
 * Übungen einer Muskelgruppe nach Bewegungsmuster gliedern (Reihenfolge wie in patterns).
 * Grundmuster (core) erscheinen auch ohne Übungen (dann items leer); andere nur mit Übungen.
 * Übungen ohne (passendes) Muster landen im letzten Abschnitt mit pattern = null.
 * Innerhalb eines Musters: sortForSelection (längste Pause bzw. effizienteste zuerst, nie gemachte danach).
 */
export function sectionsByPattern(exercises, group, patterns, lastDone, options = {}) {
  const own = patterns.filter((pattern) => pattern.group === group);
  const known = new Set(own.map((pattern) => pattern.id));
  const inGroup = exercises.filter((e) => e.muscleGroup === group);
  const sorted = (list) => {
    const { done, fresh } = sortForSelection(list, lastDone, options);
    return [...done, ...fresh];
  };
  const sections = own
    .map((pattern) => ({ pattern, items: sorted(inGroup.filter((e) => e.pattern === pattern.id)) }))
    .filter((section) => section.pattern.core || section.items.length);
  const loose = inGroup.filter((e) => !known.has(e.pattern));
  if (loose.length) sections.push({ pattern: null, items: sorted(loose) });
  return sections;
}

// Vorauswahl: je Grundmuster mit Übungen die erste (längste Pause bzw. effizienteste)
export function preselectIds(sections) {
  return sections.filter((section) => section.pattern?.core && section.items.length).map((section) => section.items[0].id);
}

// Grundmuster, aus denen noch nichts gewählt ist (nur solche mit Übungen)
export function missingCorePatterns(sections, selectedIds) {
  const selected = new Set(selectedIds);
  return sections
    .filter((section) => section.pattern?.core && section.items.length && !section.items.some((e) => selected.has(e.id)))
    .map((section) => section.pattern);
}
