// Übungen (SPEC.md, Abschnitt 4.1 und 4.7)
import { getAll, get, put, remove, getAllByIndex, newId } from '../db.js';

export const CATEGORIES = [
  { id: 'strength', label: 'Kraft' },
  { id: 'mobility', label: 'Mobility' },
];

export const EXERCISE_TYPES = [
  { id: 'weight', label: 'Gewicht' },
  { id: 'bodyweight', label: 'Körpergewicht' },
  { id: 'assisted', label: 'Assistiert' },
  { id: 'band', label: 'Band' },
  { id: 'level', label: 'Stufe' },
  { id: 'time', label: 'Zeit' },
];

export const SETUP_TIMES = [
  { id: 'short', label: 'Kurz' },
  { id: 'medium', label: 'Mittel' },
  { id: 'long', label: 'Lang' },
];

// Vorschläge für die Gewichtsstufen beim Anlegen (in kg)
export const DEFAULT_KG_STEPS = {
  weight: { min: 0, max: 200, step: 2.5 },
  bodyweight: { min: 0, max: 60, step: 2.5 },
  assisted: { min: 0, max: 80, step: 5 },
};

// Gewichtsliste aus Text: „5, 9, 14; 18 23“ → [5, 9, 14, 18, 23] (sortiert, ohne Doppelte)
export function parseWeightList(text) {
  const values = String(text).split(/[\s,;]+/).map((part) => Number(part.replace(',', '.'))).filter((value) => Number.isFinite(value) && value >= 0);
  return [...new Set(values)].sort((a, b) => a - b);
}

// Gewichtsliste aus Muster: Start 5, Sprünge [4, 5] abwechselnd, bis 50 → 5, 9, 14, 18, 23, …
export function generateWeightList(start, increments, max) {
  const steps = increments.filter((value) => value > 0);
  if (start == null || max == null || !steps.length || max < start) return [];
  const list = [start];
  for (let i = 0; list.length < 200; i++) {
    const next = Math.round((list.at(-1) + steps[i % steps.length]) * 100) / 100;
    if (next > max + 1e-9) break;
    list.push(next);
  }
  return list;
}

// Kleinster Abstand einer Gewichtsliste (als Schritt für ältere Stellen, die einen Schritt erwarten)
export function smallestGap(list) {
  const gaps = list.slice(1).map((value, i) => Math.round((value - list[i]) * 100) / 100);
  return gaps.length ? Math.min(...gaps) : null;
}

// Werden Stufen statt kg erfasst?
export function usesLevels(exercise) {
  return exercise.type === 'band' || exercise.type === 'level' || (exercise.type === 'assisted' && Array.isArray(exercise.steps?.levels));
}

export function newExercise(overrides = {}) {
  return {
    id: newId(),
    name: '',
    location: '',
    photo: null,
    category: 'strength',
    muscleGroup: 'chest',
    pattern: null,
    feel: [],
    type: 'weight',
    unilateral: false,
    steps: { ...DEFAULT_KG_STEPS.weight },
    setupTime: 'medium',
    setupNotes: '',
    backPlus: false,
    archived: false,
    createdAt: new Date().toISOString(),
    ...overrides,
  };
}

export function listExercises() {
  return getAll('exercises');
}

export function getExercise(id) {
  return get('exercises', id);
}

export function saveExercise(exercise) {
  return put('exercises', exercise);
}

export function setArchived(exercise, archived) {
  return put('exercises', { ...exercise, archived });
}

// Löschen nur, wenn die Übung noch nie trainiert wurde (sonst archivieren)
export async function hasHistory(id) {
  return (await getAllByIndex('entries', 'exerciseId', id)).length > 0;
}

export async function deleteExercise(id) {
  if (await hasHistory(id)) throw new Error('Übung hat eine Historie und kann nur archiviert werden.');
  await remove('exercises', id);
}

// Anzeige „Latziehen · Phoenix“
export function displayName(exercise) {
  return exercise.location ? `${exercise.name} · ${exercise.location}` : exercise.name;
}

// Zwei Übungen zusammenführen: die Historie von source wandert zu target. Hatte source eigene
// Gewichte oder einen Ort, wird daraus eine Station der Geräte-Sammlung, damit „Letztes Mal“ und
// Vorschläge weiterhin zu den alten Gewichten passen (SPEC 1: Gewichte nie zwischen Geräten übertragen).
export async function mergeExercises(source, target, { stationFor }) {
  const entries = await getAllByIndex('entries', 'exerciseId', source.id);
  const fallbackStationId = source.useStations ? null : await stationFor(source);
  const stationIds = new Set(target.stationIds ?? []);
  for (const entry of entries) {
    const stationId = entry.stationId ?? fallbackStationId;
    if (stationId) stationIds.add(stationId);
    await put('entries', { ...entry, exerciseId: target.id, stationId });
  }
  for (const id of source.stationIds ?? []) stationIds.add(id);
  const useStations = target.useStations || stationIds.size > 0;
  // Leere Liste heißt „alle Stationen“; nur füllen, wenn die Ziel-Übung schon eingeschränkt war
  const keepAll = target.useStations && !(target.stationIds?.length);
  const updated = { ...target, useStations, stationIds: keepAll ? [] : [...stationIds] };
  await saveExercise(updated);
  await remove('exercises', source.id);
  return updated;
}
