// Auswertungen für Start, Statistik und Übungsdetails. Lädt die Rohdaten aus der Datenbank und
// rechnet alles mit den reinen Funktionen aus js/algorithm/ (SPEC 4.8: nichts davon wird gespeichert).
import { getAll } from '../db.js';
import { MUSCLES, MUSCLE_GROUPS } from './muscles.js';
import { withStation } from './equipment.js';
import { getSettings } from './settings.js';
import { muscleShares, hardSetCount, volumeInWindow } from '../algorithm/volume.js';
import { plateauStatus, bestValue } from '../algorithm/plateau.js';
import { performanceIndex } from '../algorithm/e1rm.js';
import { todayISO } from '../ui/format.js';

// Letzter Körpergewicht-Eintrag bis zu einem Datum (Liste aufsteigend sortiert)
export function bodyweightAt(entries, date) {
  let value = null;
  for (const entry of entries) {
    if (entry.date <= date) value = entry.kg;
    else break;
  }
  return value;
}

/**
 * Alle abgeschlossenen Ausführungen, zeitlich aufsteigend.
 * @returns { executions: [{ date, session, entry, exercise, base, sets, bodyweightKg }], exercises, sessions, bodyweights, settings }
 */
export async function loadAnalytics() {
  const [sessions, entries, sets, exercises, equipment, bodyweightsRaw, settings] = await Promise.all([
    getAll('sessions'), getAll('entries'), getAll('sets'), getAll('exercises'), getAll('equipment'), getAll('bodyweight'), getSettings(),
  ]);
  const bodyweights = bodyweightsRaw.sort((a, b) => a.date.localeCompare(b.date));
  const doneSessions = new Map(sessions.filter((s) => s.status === 'done').map((s) => [s.id, s]));
  const exerciseById = new Map(exercises.map((e) => [e.id, e]));
  const stationById = new Map(equipment.map((e) => [e.id, e]));
  const setsByEntry = new Map();
  for (const set of sets) {
    if (set.done === false) continue;
    if (!setsByEntry.has(set.entryId)) setsByEntry.set(set.entryId, []);
    setsByEntry.get(set.entryId).push(set);
  }

  const executions = [];
  for (const entry of entries) {
    const session = doneSessions.get(entry.sessionId);
    const base = exerciseById.get(entry.exerciseId);
    const entrySets = (setsByEntry.get(entry.id) ?? []).sort((a, b) => a.index - b.index);
    if (!session || !base || !entrySets.length) continue;
    executions.push({
      date: session.date,
      session,
      entry,
      base,
      exercise: withStation(base, entry.stationId ? stationById.get(entry.stationId) ?? null : null),
      sets: entrySets,
      bodyweightKg: bodyweightAt(bodyweights, session.date),
    });
  }
  executions.sort((a, b) => a.date.localeCompare(b.date) || (a.entry.order ?? 0) - (b.entry.order ?? 0));
  return { executions, exercises, sessions: [...doneSessions.values()].sort((a, b) => a.date.localeCompare(b.date)), bodyweights, settings, stationById };
}

// Letztes Trainingsdatum je Feinmuskel und je Muskelgruppe (nur harte Sätze zählen)
export function lastTrained(executions) {
  const muscles = new Map();
  const groups = new Map();
  for (const execution of executions) {
    if (execution.base.category === 'mobility' || !hardSetCount(execution.sets)) continue;
    for (const [id] of muscleShares(execution.base, MUSCLES)) {
      if (!muscles.has(id) || execution.date > muscles.get(id)) muscles.set(id, execution.date);
    }
    const group = execution.base.muscleGroup;
    if (!groups.has(group) || execution.date > groups.get(group)) groups.set(group, execution.date);
  }
  return { muscles, groups };
}

export function volumeNow({ executions, settings }, today = todayISO()) {
  return volumeInWindow(executions.map((e) => ({ ...e, exercise: e.base })), MUSCLES, { today, windowDays: settings.volumeWindowDays });
}

// Trainings je rollierendem Fenster (ältestes zuerst), für das Frequenz-Diagramm
export function frequency(sessions, windowDays, count = 6, today = todayISO()) {
  const end = Date.parse(today);
  return Array.from({ length: count }, (_, i) => {
    const windowEnd = end - (count - 1 - i) * windowDays * 86400000;
    const windowStart = windowEnd - (windowDays - 1) * 86400000;
    const value = sessions.filter((s) => {
      const t = Date.parse(s.date);
      return t >= windowStart && t <= windowEnd;
    }).length;
    return { value, start: new Date(windowStart).toISOString().slice(0, 10), end: new Date(windowEnd).toISOString().slice(0, 10) };
  });
}

// Vergleichbare Ausführungen einer Übung: gleiche Station und gleicher Griff wie zuletzt,
// nicht vorermüdet (Superset ab Position 2)
function comparableExecutions(executions, exerciseId) {
  const own = executions.filter((e) => e.entry.exerciseId === exerciseId);
  const last = own.at(-1)?.entry;
  const lastStation = last?.stationId ?? null;
  const lastGrip = last?.gripId ?? null;
  return own.filter((e) => (e.entry.stationId ?? null) === lastStation && (e.entry.gripId ?? null) === lastGrip && (e.entry.groupPosition ?? 1) < 2);
}

// Verlauf einer Übung: Bestwert (1RM bzw. Stufen-Score), Leistungsindex, Plateau-Status
export function exerciseSeries(analytics, exerciseId) {
  const { executions, settings } = analytics;
  const comparable = comparableExecutions(executions, exerciseId);
  const points = comparable.map((e) => ({
    date: e.date,
    value: bestValue(e.sets, e.exercise, settings, e.bodyweightKg),
    execution: e,
  }));
  const index = performanceIndex(points.map((p) => p.value));
  const exercise = comparable.at(-1)?.exercise ?? analytics.exercises.find((e) => e.id === exerciseId);
  const plateau = exercise
    ? plateauStatus(comparable.map((e) => ({ date: e.date, sets: e.sets, feeling: e.session.feeling, illness: e.session.illness, bodyweightKg: e.bodyweightKg })), exercise, settings)
    : { status: 'insufficient', step: 0 };
  const all = executions.filter((e) => e.entry.exerciseId === exerciseId);
  return { points: points.map((p, i) => ({ ...p, index: index[i] })), plateau, all, exercise };
}

// Plateau-Liste für die Statistik: alle aktiven Kraftübungen mit Plateau oder Körpergewicht-Hinweis
export function plateauList(analytics) {
  return analytics.exercises
    .filter((e) => !e.archived && e.category === 'strength')
    .map((exercise) => ({ exercise, ...exerciseSeries(analytics, exercise.id) }))
    .filter((item) => item.plateau.status === 'plateau' || item.plateau.status === 'bodyweight')
    .sort((a, b) => b.plateau.step - a.plateau.step);
}

export { MUSCLE_GROUPS };
