// Lasten auf der Stufenleiter einer Übung: schwerer/leichter, runden (SPEC 4.7 und 7.4).
// Reine Funktionen. Eine Last ist { weight } (kg), { level } (Stufe/Band) oder { seconds } (Zeit).

export const isLevelBased = (exercise) => Array.isArray(exercise.steps?.levels);

const round2 = (value) => Math.round(value * 100) / 100;

// Gerät mit ungleichmäßigen Sprüngen: Liste der verfügbaren Gewichte (z. B. 5, 9, 14, 18, 23)
export const weightList = (steps) => (Array.isArray(steps?.weights) && steps.weights.length ? steps.weights : null);

function nearestIndex(list, weight) {
  let best = 0;
  list.forEach((value, i) => {
    if (Math.abs(value - weight) < Math.abs(list[best] - weight)) best = i;
  });
  return best;
}

function clampKg(weight, steps) {
  const min = steps?.min ?? 0;
  const max = steps?.max ?? Infinity;
  return round2(Math.min(max, Math.max(min, weight)));
}

// Gewicht auf die nächste verfügbare Stufe runden. direction: 'down' | 'up' | 'nearest'
export function roundToStep(weight, steps, direction = 'nearest') {
  const list = weightList(steps);
  if (list && weight != null) {
    if (direction === 'down') return [...list].reverse().find((value) => value <= weight + 1e-9) ?? list[0];
    if (direction === 'up') return list.find((value) => value >= weight - 1e-9) ?? list.at(-1);
    return list[nearestIndex(list, weight)];
  }
  const step = steps?.step;
  if (weight == null || !step) return weight;
  const min = steps.min ?? 0;
  const units = (weight - min) / step;
  const rounded = direction === 'down' ? Math.floor(units + 1e-9)
    : direction === 'up' ? Math.ceil(units - 1e-9)
    : Math.round(units);
  return clampKg(min + rounded * step, steps);
}

// n Stufen schwerer (n < 0 = leichter). null = nicht möglich (z. B. Band ohne Stufenliste)
export function shiftLoad(load, exercise, n, settings) {
  if (n === 0) return { ...load };
  const { type, steps } = exercise;

  if (type === 'time') {
    if (load.seconds == null) return null;
    return { seconds: Math.max(settings.timeStep, load.seconds + n * settings.timeStep) };
  }

  if (isLevelBased(exercise)) {
    const levels = steps.levels;
    const index = levels.findIndex((level) => String(level) === String(load.level));
    if (index < 0 || levels.length === 0) return null;
    // „schwerer“ zeigt je nach Richtung zum Anfang oder Ende der Liste
    const delta = steps.harderDirection === 'down' ? -n : n;
    const next = Math.min(levels.length - 1, Math.max(0, index + delta));
    return { level: levels[next] };
  }

  if (load.weight == null) return null;
  const list = weightList(steps);
  if (list) {
    // Assistenz: schwerer = weniger Hilfe = weiter vorn in der Liste
    const index = nearestIndex(list, load.weight);
    const next = Math.min(list.length - 1, Math.max(0, index + (type === 'assisted' ? -n : n)));
    return { weight: list[next] };
  }
  if (!steps?.step) return null;
  // Assistenz: schwerer = weniger Hilfe
  const delta = (type === 'assisted' ? -n : n) * steps.step;
  return { weight: clampKg(load.weight + delta, steps) };
}

// Gleiche Last? (für Teilsprünge und Vergleiche)
export function sameLoad(a, b) {
  return a?.weight === b?.weight && String(a?.level) === String(b?.level) && a?.seconds === b?.seconds;
}

// Rang einer Last, höher = schwerer. Zum Vergleich zweier Lasten derselben Übung.
export function loadRank(load, exercise) {
  if (exercise.type === 'time') return load.seconds ?? null;
  if (isLevelBased(exercise)) {
    const index = exercise.steps.levels.findIndex((level) => String(level) === String(load.level));
    if (index < 0) return null;
    return exercise.steps.harderDirection === 'down' ? -index : index;
  }
  if (load.weight == null) return null;
  return exercise.type === 'assisted' ? -load.weight : load.weight;
}

export const loadOf = (set) => {
  if (set.seconds != null) return { seconds: set.seconds };
  if (set.level != null) return { level: set.level };
  return { weight: set.weight ?? null };
};
