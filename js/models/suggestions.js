// Vorschläge für eine Übung im Training: holt Historie, Körpergewicht und Tagesform aus der
// Datenbank und ruft den reinen Algorithmus auf (SPEC 7.1–7.6).
import { suggestExercise } from '../algorithm/progression.js';
import { executionHistory } from './sets.js';
import { withStation } from './equipment.js';
import { getAll } from '../db.js';
import { SETTINGS_SCHEMA, readSetting } from './settings.js';
import { loadAnalytics, exerciseSeries } from './analytics.js';
import { timeModeModifiers } from '../algorithm/selection.js';
import { plateauModifiers } from '../algorithm/plateau.js';
import { isHold, holdSuggestion, mergeHolds } from '../algorithm/holds.js';

const THRESHOLD_KEYS = SETTINGS_SCHEMA.flatMap((group) => group.items.map((item) => item.key));

// Letzter Körpergewicht-Eintrag bis zum Trainingsdatum (SPEC 4.5)
export async function bodyweightOn(date) {
  const entries = (await getAll('bodyweight')).filter((entry) => entry.date <= date);
  return entries.sort((a, b) => b.date.localeCompare(a.date))[0]?.kg ?? null;
}

// Ändert sich etwas davon, wird ein noch nicht begonnener Vorschlag neu berechnet
export function suggestionKey({ settings, exercise, entry, session, isFirstInGroup, station = null, isFirstOverall = false, plateauStep = 0 }) {
  const effective = withStation(exercise, station);
  return JSON.stringify({
    thresholds: THRESHOLD_KEYS.map((key) => readSetting(settings, key)),
    steps: effective.steps,
    repRanges: effective.repRanges ?? null,
    type: effective.type,
    station: entry.stationId ?? null,
    grip: entry.gripId ?? null,
    groupPosition: entry.groupPosition ?? 1,
    feeling: session.feeling,
    illness: session.illness,
    first: isFirstInGroup,
    timeMode: session.timeMode ?? 'normal',
    firstOverall: isFirstOverall,
    plateauStep,
  });
}

// Ist dies die erste Übung ihrer Muskelgruppe im Training? Dann gibt es einen Aufwärmsatz.
export function isFirstOfGroup(entry, entries, exerciseById) {
  const group = exerciseById.get(entry.exerciseId)?.muscleGroup;
  const first = [...entries].sort((a, b) => a.order - b.order).find((e) => exerciseById.get(e.exerciseId)?.muscleGroup === group);
  return first?.id === entry.id;
}

// Plateau-Stufe je Übung (SPEC 7.7) aus allen abgeschlossenen Trainings, einmal pro Training berechnet
export async function plateauSteps() {
  const analytics = await loadAnalytics();
  return new Map(analytics.exercises.map((exercise) => [exercise.id, exerciseSeries(analytics, exercise.id).plateau.step ?? 0]));
}

// Erste Übung des ganzen Trainings? (Zeitmodus „lang“: +1 Intensivsatz, SPEC 7.10)
export function isFirstOverall(entry, entries) {
  return Math.min(...entries.map((e) => e.order ?? 0)) === (entry.order ?? 0);
}

export async function suggestionFor({ exercise, entry, session, settings, isFirstInGroup, station = null, isFirstOverall: firstOverall = false, plateauStep = 0 }) {
  const executions = await executionHistory(exercise.id, entry.groupPosition, session, entry.stationId ?? null, 6, exercise.useGrips ? (entry.gripId ?? null) : undefined);
  if (!executions.length) return null;
  // Wiederholungs-Sätze laufen durch den Algorithmus, Halten-Sätze werden danach ergänzt
  const history = executions
    .map((execution) => ({ sets: execution.sets.filter((set) => !isHold(set)), suggestion: execution.entry.suggestion }))
    .filter((item) => item.sets.length);
  const holds = holdSuggestion(executions[0].sets, settings);
  let result = history.length ? suggestExercise({
    exercise: withStation(exercise, station),
    history,
    settings,
    sameContext: executions[0].sameContext,
    readiness: { feeling: session.feeling, illness: session.illness },
    isFirstInGroup,
    bodyweightKg: await bodyweightOn(session.date),
    modifiers: [timeModeModifiers(session.timeMode, { isFirstOverall: firstOverall }), plateauModifiers(plateauStep)],
  }) : null;
  if (holds) {
    result = result
      ? { ...result, sets: mergeHolds(result.sets, holds) }
      : { sets: holds.sets, reason: '', uncertain: !executions[0].sameContext };
    result.reason = [result.reason, `Halten ${holds.seconds} s${holds.raised ? ` (+${settings.timeStep} s)` : ''}`].filter(Boolean).join(' · ');
  }
  if (result && executions[0].otherGrip) result.reason = [result.reason, 'Werte von anderem Griff'].filter(Boolean).join(' · ');
  return result;
}
