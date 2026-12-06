// Zeit: geschätzte Trainingsdauer, Effizienzwert, Kürzungsvorschläge (SPEC.md, Abschnitt 7.10). Reine Funktionen.
// Satzdauer laut Einstellungen inklusive Pause. Die reine Arbeitszeit ist Satzdauer − Pausentimer,
// damit Supersets und Komplexe nur eine Pause pro Runde bekommen.
import { muscleShares } from './volume.js';

const SETUP_KEY = { short: 'setupShort', medium: 'setupMedium', long: 'setupLong' };
const DROP_MINUTES = 0.5;

export function setupMinutes(exercise, settings) {
  return settings[SETUP_KEY[exercise?.setupTime ?? 'medium']] ?? settings.setupMedium;
}

// Satzdauer inkl. Pause in Minuten
export function setMinutes(setType, settings) {
  if (setType === 'warmup') return settings.durWarmup;
  if (setType === 'volume') return settings.durVolume;
  return settings.durIntense;
}

function restMinutes(setType, settings) {
  const seconds = setType === 'warmup' ? settings.restWarmup : setType === 'volume' ? settings.restVolume : settings.restIntense;
  return seconds / 60;
}

function workMinutes(setType, settings) {
  return Math.max(0.25, setMinutes(setType, settings) - restMinutes(setType, settings));
}

/**
 * Geschätzte Dauer in Minuten.
 * @param units [{ kind: 'single'|'superset'|'complex', members: [{ exercise, sets: [{ setType, dropFrom? }] }] }]
 */
export function estimateMinutes(units, settings) {
  let total = 0;
  for (const unit of units) {
    for (const member of unit.members) total += setupMinutes(member.exercise, settings);
    const drops = unit.members.reduce((sum, m) => sum + m.sets.filter((s) => s.dropFrom || s.setType === 'drop').length, 0);
    total += drops * DROP_MINUTES;

    if (unit.kind === 'single' || unit.members.length === 1) {
      for (const set of unit.members[0].sets.filter((s) => !s.dropFrom && s.setType !== 'drop')) total += setMinutes(set.setType, settings);
      continue;
    }
    // Runden: Arbeitszeit aller Übungen der Runde + eine Pause (die längste der Runde)
    const mains = unit.members.map((m) => m.sets.filter((s) => !s.dropFrom && s.setType !== 'drop'));
    const rounds = Math.max(...mains.map((list) => list.length));
    for (let round = 0; round < rounds; round++) {
      const roundSets = mains.map((list) => list[round]).filter(Boolean);
      total += roundSets.reduce((sum, set) => sum + workMinutes(set.setType, settings), 0);
      total += Math.max(...roundSets.map((set) => restMinutes(set.setType, settings)));
    }
  }
  return Math.round(total);
}

export function targetMinutes(timeMode, settings) {
  return { short: settings.timeShort, normal: settings.timeNormal, long: settings.timeLong }[timeMode] ?? settings.timeNormal;
}

// Standard-Satzschema einer Übung für die Schätzung, wenn es noch keinen Vorschlag gibt (SPEC 7.2)
export function defaultScheme(settings, { warmup = true, intenseSets = settings.intenseSets } = {}) {
  return [
    ...(warmup ? [{ setType: 'warmup' }] : []),
    { setType: 'volume' },
    ...Array.from({ length: intenseSets }, () => ({ setType: 'intense' })),
  ];
}

// Effizienzwert = fraktionale Sätze der Übung (Summe über die Muskeln) / geschätzte Minuten
export function efficiency(exercise, muscles, settings) {
  const sets = defaultScheme(settings, { warmup: false });
  const hard = sets.length;
  const shares = [...muscleShares(exercise, muscles).values()].reduce((sum, share) => sum + share, 0);
  const minutes = setupMinutes(exercise, settings) + sets.reduce((sum, set) => sum + setMinutes(set.setType, settings), 0);
  return minutes > 0 ? (hard * shares) / minutes : 0;
}

/**
 * Kürzungsvorschläge, wenn die Schätzung über der Zielzeit liegt.
 * @returns [{ key, label, minutes }]
 */
export function shortenOptions(units, settings, target) {
  const current = estimateMinutes(units, settings);
  if (current <= target) return [];
  const options = [];

  // Je Übung einen Intensivsatz weniger (mindestens einer bleibt)
  const fewer = units.map((unit) => ({
    ...unit,
    members: unit.members.map((m) => {
      const intense = m.sets.filter((s) => s.setType === 'intense' && !s.dropFrom);
      if (intense.length < 2) return m;
      const drop = intense.at(-1);
      return { ...m, sets: m.sets.filter((s) => s !== drop && s.dropFrom !== drop.id) };
    }),
  }));
  options.push({ key: 'fewerSets', label: 'Je Übung 1 Intensivsatz weniger', minutes: estimateMinutes(fewer, settings) });

  // Letzte Übung weglassen
  if (units.length > 1) {
    const last = units.at(-1);
    options.push({ key: 'dropLast', label: `Ohne ${last.members.map((m) => m.exercise.name).join(' + ')}`, minutes: estimateMinutes(units.slice(0, -1), settings) });
  }

  // Zwei Einzelübungen zum Superset verbinden spart eine Pause pro Runde
  const singles = units.filter((u) => u.kind === 'single');
  if (singles.length >= 2) {
    const [a, b] = singles;
    const merged = [{ kind: 'superset', members: [...a.members, ...b.members] }, ...units.filter((u) => u !== a && u !== b)];
    options.push({ key: 'superset', label: `${a.members[0].exercise.name} + ${b.members[0].exercise.name} als Superset`, minutes: estimateMinutes(merged, settings) });
  }
  return options.filter((o) => o.minutes < current).sort((x, y) => x.minutes - y.minutes);
}
