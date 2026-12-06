// Plateau-Erkennung und Stufenleiter (SPEC.md, Abschnitt 7.7). Reine Funktionen.
// Das Ergebnis ist ein Vorschlag, keine Pflicht.
import { sessionBestE1rm, ordinalScore } from './e1rm.js';
import { feelFactor } from './volume.js';

const BODYWEIGHT_TYPES = ['bodyweight', 'assisted'];

// Bestwert einer Einheit: geschätztes 1RM, bei ordinalen Typen der Stufen-/Wdh.-Score
export function bestValue(sets, exercise, settings, bodyweightKg) {
  return sessionBestE1rm(sets, exercise, settings, bodyweightKg) ?? ordinalScore(sets, exercise);
}

// Vergleichbare Einheiten: Tagesform normal oder stark (müde/schwach/krank zählen nicht)
export function isComparable(execution) {
  const feeling = execution.feeling ?? 'normal';
  const illness = execution.illness ?? 'none';
  return (feeling === 'normal' || feeling === 'strong') && illness === 'none';
}

// Länge der Serie ohne Fortschritt am Ende (Einheiten seit dem letzten echten Bestwert)
function stagnantRun(values, minGainPct) {
  let best = null;
  let run = 0;
  for (const value of values) {
    if (value == null) continue;
    if (best == null || value > best * (1 + minGainPct / 100)) {
      best = Math.max(best ?? value, value);
      run = 0;
    } else {
      best = Math.max(best, value);
      run += 1;
    }
  }
  return run;
}

/**
 * Plateau-Status einer Übung.
 * @param executions zeitlich aufsteigend: [{ date, sets, feeling, illness, bodyweightKg }]
 * @returns { status: 'insufficient'|'progress'|'plateau'|'bodyweight', step 0–3, sessions, bodyweightGain, since }
 */
export function plateauStatus(executions, exercise, settings) {
  const comparable = executions.filter(isComparable);
  const needed = settings.plateauSessions + 1;
  if (comparable.length < needed) return { status: 'insufficient', step: 0, sessions: comparable.length };

  const isBodyweight = BODYWEIGHT_TYPES.includes(exercise.type);
  // Körpergewicht-Regel: zuerst mit festem Körpergewicht (Beginn des Zeitraums) rechnen
  const window = comparable.slice(-needed);
  const startBodyweight = window[0].bodyweightKg ?? window.find((e) => e.bodyweightKg != null)?.bodyweightKg ?? null;
  const fixed = comparable.map((e) => bestValue(e.sets, exercise, settings, isBodyweight ? startBodyweight : e.bodyweightKg));
  const run = stagnantRun(fixed, settings.plateauMinGain);
  if (run < settings.plateauSessions) return { status: 'progress', step: 0, sessions: comparable.length };

  if (isBodyweight && startBodyweight != null) {
    const endBodyweight = window.at(-1).bodyweightKg ?? startBodyweight;
    const gain = endBodyweight - startBodyweight;
    if (gain > 0) {
      const real = window.map((e) => bestValue(e.sets, exercise, settings, e.bodyweightKg ?? startBodyweight));
      const before = Math.max(...real.slice(0, 1));
      const after = Math.max(...real.slice(1));
      if (after > before * (1 + settings.plateauMinGain / 100)) {
        return { status: 'bodyweight', step: 0, sessions: comparable.length, bodyweightGain: gain, since: window[0].date };
      }
    }
  }

  const step = Math.min(3, run - settings.plateauSessions + 1);
  return { status: 'plateau', step, sessions: comparable.length, since: comparable.at(-run - 1)?.date ?? window[0].date };
}

// Maßnahme der Stufenleiter in Klartext
export function plateauAction(step) {
  if (step === 1) return { key: 'extraSet', label: 'Einen Intensivsatz mehr' };
  if (step === 2) return { key: 'variation', label: 'Variation: ähnliche Übung derselben Muskelgruppe' };
  if (step >= 3) return { key: 'deload', label: 'Deload für eine Einheit: 1 Satz weniger, Ziel-RIR +2' };
  return null;
}

// Wirkung der Stufe auf den Vorschlag (Stufe 2 ändert den Vorschlag nicht, nur die Übungsauswahl)
export function plateauModifiers(step) {
  if (step === 1) return { intenseDelta: 1, rirBonus: 0, label: 'Plateau: 1 Intensivsatz mehr' };
  if (step >= 3) return { intenseDelta: -1, rirBonus: 2, label: 'Plateau: Deload, Ziel-RIR +2' };
  return null;
}

// Ähnliche Übungen für die Variation: gleiche Muskelgruppe, ähnliches Spürgefühl (Kosinus-Ähnlichkeit)
export function similarExercises(exercise, candidates, limit = 2) {
  const vector = (ex) => new Map((ex.feel ?? []).map(({ muscleId, rating }) => [muscleId, feelFactor(rating)]));
  const base = vector(exercise);
  const norm = (v) => Math.sqrt([...v.values()].reduce((sum, x) => sum + x * x, 0));
  const score = (other) => {
    const v = vector(other);
    if (!base.size || !v.size) return 0;
    let dot = 0;
    for (const [id, x] of base) dot += x * (v.get(id) ?? 0);
    return dot / (norm(base) * norm(v));
  };
  return candidates
    .filter((c) => c.id !== exercise.id && !c.archived && c.category === exercise.category && c.muscleGroup === exercise.muscleGroup)
    .map((c) => ({ exercise: c, score: score(c) }))
    .sort((a, b) => b.score - a.score || a.exercise.name.localeCompare(b.exercise.name, 'de'))
    .slice(0, limit)
    .map((item) => item.exercise);
}
