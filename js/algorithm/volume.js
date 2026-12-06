// Volumen pro Muskel (SPEC.md, Abschnitt 7.8). Reine Funktionen, keine DOM- oder Datenbankzugriffe.
// Evidenz: Fraktionale Satzzählung nach Pelland et al. (direkt = 1, indirekt = 0,5).
// Drop-Ketten zählen als ein Satz (Sødal et al. 2023), Aufwärmsätze zählen nicht.

// Bewertung „Wo spüre ich es?“ → Anteil: ≥ 4 → 1,0 · 2–3 → 0,5 · 1 → 0
export function feelFactor(rating) {
  if (rating >= 4) return 1;
  if (rating >= 2) return 0.5;
  return 0;
}

// Harte Sätze einer Ausführung: abgehakte Volumen- und Intensivsätze, Drops hängen am Kopf der Kette
export function hardSetCount(sets) {
  return sets.filter((set) => set.done !== false && !set.dropFrom && (set.setType === 'volume' || set.setType === 'intense')).length;
}

/**
 * Anteile je Feinmuskel für eine Übung. Ohne Spürgefühl zählen alle Muskeln ihrer Hauptgruppe voll,
 * damit Übungen ohne Angabe nicht unsichtbar bleiben.
 * @param muscles  Liste { id, group } (models/muscles.js)
 * @returns Map muscleId → Anteil
 */
export function muscleShares(exercise, muscles) {
  const shares = new Map();
  for (const { muscleId, rating } of exercise.feel ?? []) {
    const factor = feelFactor(rating);
    if (factor > 0) shares.set(muscleId, factor);
  }
  if (shares.size === 0) {
    for (const muscle of muscles.filter((m) => m.group === exercise.muscleGroup)) shares.set(muscle.id, 1);
  }
  return shares;
}

// Anteil je Muskelgruppe: stärkster Feinmuskel der Gruppe (eine Übung zählt pro Gruppe höchstens einmal)
export function groupShares(exercise, muscles) {
  const groupOf = new Map(muscles.map((m) => [m.id, m.group]));
  const result = new Map();
  for (const [muscleId, share] of muscleShares(exercise, muscles)) {
    const group = groupOf.get(muscleId);
    if (group) result.set(group, Math.max(result.get(group) ?? 0, share));
  }
  return result;
}

// Liegt das Datum im rollierenden Fenster [heute − (Tage − 1), heute]?
export function inWindow(date, today, windowDays) {
  const diff = (Date.parse(today) - Date.parse(date)) / 86400000;
  return diff >= 0 && diff < windowDays;
}

/**
 * Fraktionale Sätze im Fenster.
 * @param executions [{ date, exercise, sets }]
 * @returns { muscles: Map muscleId → Sätze, groups: Map groupId → Sätze }
 */
export function volumeInWindow(executions, muscles, { today, windowDays }) {
  const byMuscle = new Map();
  const byGroup = new Map();
  for (const { date, exercise, sets } of executions) {
    if (!exercise || exercise.category === 'mobility' || !inWindow(date, today, windowDays)) continue;
    const hard = hardSetCount(sets);
    if (!hard) continue;
    for (const [id, share] of muscleShares(exercise, muscles)) byMuscle.set(id, (byMuscle.get(id) ?? 0) + hard * share);
    for (const [id, share] of groupShares(exercise, muscles)) byGroup.set(id, (byGroup.get(id) ?? 0) + hard * share);
  }
  return { muscles: byMuscle, groups: byGroup };
}

// Einordnung gegen den Zielbereich der Einstellungen
export function volumeStatus(value, settings) {
  if (value < settings.volumeTargetMin) return 'low';
  if (value > settings.volumeTargetMax) return 'high';
  return 'ok';
}

// Stufe 0–5 für die Heatmap: 0 = nichts, 5 = Zielmaximum je Gruppe erreicht (auf Feinmuskel umgelegt)
export function heatLevel(value, max) {
  if (!value || value <= 0) return 0;
  if (!max) return 1;
  return Math.max(1, Math.min(5, Math.ceil((value / max) * 5)));
}
