// Datenumstellungen zwischen Schema-Versionen als reine Funktionen (testbar).
// Sie laufen beim Öffnen der Datenbank (db.js) und beim Einspielen älterer Backups (backup.js).
// Regel: nichts löschen, nur ergänzen und umhängen.

const key = (name) => name.trim().toLowerCase();

// Erfassung einer früheren Variante: eigene (Typ + Stufen), nur eigener Schritt, oder die der Übung
function recordingOf(exercise, variant) {
  if (variant?.type) return { type: variant.type, steps: variant.steps ?? null };
  if (variant?.step && exercise.steps?.step != null) return { type: exercise.type, steps: { ...exercise.steps, step: variant.step } };
  return { type: exercise.type, steps: exercise.steps ?? null };
}

/**
 * v1 → v2: Varianten werden Stationen der Geräte-Sammlung (z. B. Kabeltürme).
 * Jede Variante (auch die Standard-Variante = Ort der Übung, falls vorhanden) wird eine Station mit Foto, Einstellungen
 * und Erfassung. Gleichnamige Stationen verschiedener Übungen werden zusammengelegt (derselbe Turm).
 * Einträge bekommen die passende stationId; variantId und die alten Felder bleiben erhalten.
 */
export function migrateV1toV2({ exercises = [], entries = [], equipment = [] }, newId) {
  const stations = new Map(equipment.filter((item) => item.kind === 'station').map((item) => [key(item.name), item]));
  const addedEquipment = [];
  const changedExercises = [];
  const stationFor = new Map(); // `${exerciseId}|${variantId ?? ''}` → stationId

  const stationNamed = (name, exercise, variant) => {
    const existing = stations.get(key(name));
    if (existing) return existing.id;
    const recording = recordingOf(exercise, variant);
    const station = {
      id: newId(),
      kind: 'station',
      name: name.trim(),
      photo: variant?.photo ?? null,
      type: recording.type,
      steps: recording.steps,
      setupNotes: variant?.setupNotes ?? '',
      archived: false,
      createdAt: exercise.createdAt ?? new Date().toISOString(),
    };
    stations.set(key(name), station);
    addedEquipment.push(station);
    return station.id;
  };

  for (const exercise of exercises) {
    if (!exercise.useVariants || exercise.useStations) continue;
    const ids = [];
    // Standard-Variante (Ort der Übung) nur, wenn es einen Ort oder Historie ohne Variante gibt
    const hasDefaultHistory = entries.some((entry) => entry.exerciseId === exercise.id && !entry.variantId);
    if (exercise.location?.trim() || hasDefaultHistory) {
      const defaultId = stationNamed(exercise.location?.trim() || `${exercise.name} (Standard)`, exercise, null);
      stationFor.set(`${exercise.id}|`, defaultId);
      ids.push(defaultId);
    }
    for (const variant of exercise.variants ?? []) {
      if (!variant?.name?.trim()) continue;
      const id = stationNamed(variant.name, exercise, variant);
      stationFor.set(`${exercise.id}|${variant.id}`, id);
      if (!ids.includes(id)) ids.push(id);
    }
    changedExercises.push({ ...exercise, useStations: true, stationIds: ids, useVariants: false });
  }

  const changedEntries = entries
    .filter((entry) => entry.stationId == null && stationFor.has(`${entry.exerciseId}|${entry.variantId ?? ''}`))
    .map((entry) => ({ ...entry, stationId: stationFor.get(`${entry.exerciseId}|${entry.variantId ?? ''}`) }));

  return { equipment: addedEquipment, exercises: changedExercises, entries: changedEntries };
}

// Alle Umstellungen für Daten aus einem älteren Backup anwenden
export function migrateData(data, fromVersion, newId) {
  let result = { ...data };
  if (fromVersion < 2) {
    const changes = migrateV1toV2(result, newId);
    const replace = (list, updates) => {
      const byId = new Map(updates.map((item) => [item.id, item]));
      return (list ?? []).map((item) => byId.get(item.id) ?? item);
    };
    result = {
      ...result,
      exercises: replace(result.exercises, changes.exercises),
      entries: replace(result.entries, changes.entries),
      equipment: [...(result.equipment ?? []), ...changes.equipment],
    };
  }
  return result;
}
