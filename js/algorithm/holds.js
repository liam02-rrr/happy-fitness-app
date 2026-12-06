// Isometrische Halten-Sätze (Gewicht + Sekunden statt Wiederholungen). Reine Funktionen.
// Die Progression der Wiederholungs-Sätze läuft ohne Halten-Sätze; diese werden danach ergänzt.

export const isHold = (set) => Boolean(set?.hold);

/**
 * Halten-Sätze fürs nächste Mal aus der letzten Ausführung: gleiche Last, Ziel = längste
 * Haltezeit vom letzten Mal; haben alle Halten-Sätze diese Zeit erreicht, + settings.timeStep.
 * @returns { sets: [{ setType, load, seconds, hold, rir }], seconds } oder null ohne Halten-Sätze
 */
export function holdSuggestion(lastSets, settings) {
  const holds = (lastSets ?? []).filter((set) => isHold(set) && !set.dropFrom && set.seconds != null);
  if (!holds.length) return null;
  const best = Math.max(...holds.map((set) => set.seconds));
  const reached = holds.every((set) => set.seconds >= best);
  const seconds = reached ? best + settings.timeStep : best;
  return {
    seconds,
    raised: reached,
    sets: holds.map((set) => ({
      setType: set.setType,
      load: { weight: set.weight ?? undefined, level: set.level ?? undefined },
      seconds,
      hold: true,
      rir: null,
    })),
  };
}

/**
 * Vorgeschlagene Wiederholungs-Sätze und Halten-Sätze zusammenführen: Halten-Sätze ersetzen
 * gleich viele Intensivsätze vom Ende (mindestens ein Intensivsatz bleibt), damit die Gesamtzahl gleich bleibt.
 */
export function mergeHolds(sets, holds) {
  if (!holds?.sets.length) return sets;
  const result = [...sets];
  for (const hold of holds.sets) {
    if (hold.setType !== 'intense') continue;
    const intense = result.filter((set) => set.setType === 'intense');
    if (intense.length <= 1) break;
    result.splice(result.lastIndexOf(intense.at(-1)), 1);
  }
  return [...result, ...holds.sets];
}
