// Geräte-Sammlung: Stationen (z. B. Kabeltürme mit ihrer Gewichtsliste) und Griffe/Aufsätze.
// Eine Übung kann eine Station und/oder einen Griff verlangen. Die Historie („Letztes Mal“,
// Vorschläge) gilt je Übung + Station; der Griff wird mitgespeichert und angezeigt.
import { getAll, getAllByIndex, put, remove, newId } from '../db.js';

export const EQUIPMENT_KINDS = [
  { id: 'station', label: 'Stationen', one: 'Station', hint: 'z. B. Kabeltürme, Maschinen' },
  { id: 'grip', label: 'Griffe', one: 'Griff', hint: 'z. B. Seil, V-Griff, Stange' },
];

export function listEquipment() {
  return getAll('equipment');
}

export function saveEquipment(item) {
  return put('equipment', item);
}

export function newEquipment(kind, overrides = {}) {
  return {
    id: newId(),
    kind,
    name: '',
    photo: null,
    type: null,
    steps: null,
    setupNotes: '',
    archived: false,
    createdAt: new Date().toISOString(),
    ...overrides,
  };
}

// Wird ein Gerät in irgendeinem Training verwendet?
export async function equipmentInUse(item) {
  const field = item.kind === 'station' ? 'stationId' : 'gripId';
  return (await getAll('entries')).some((entry) => entry[field] === item.id);
}

export async function deleteEquipment(item) {
  if (await equipmentInUse(item)) throw new Error('Gerät hat eine Historie und kann nur archiviert werden.');
  await remove('equipment', item.id);
}

// Stationen bzw. Griffe, die für eine Übung infrage kommen (leere Liste = alle)
export function optionsFor(exercise, equipment, kind) {
  const enabled = kind === 'station' ? exercise.useStations : exercise.useGrips;
  if (!enabled) return [];
  const allowed = (kind === 'station' ? exercise.stationIds : exercise.gripIds) ?? [];
  return equipment
    .filter((item) => item.kind === kind && !item.archived && (allowed.length === 0 || allowed.includes(item.id)))
    .sort((a, b) => a.name.localeCompare(b.name, 'de'));
}

// Übung mit den Werten der Station: eigene Erfassung (Typ + Gewichtsliste/Stufen) und Einstellungen
export function withStation(exercise, station) {
  if (!station) return exercise;
  const setupNotes = [exercise.setupNotes, station.setupNotes].filter(Boolean).join(' · ');
  const own = { location: station.name, setupNotes };
  if (station.type) return { ...exercise, ...own, type: station.type, steps: station.steps ?? null };
  return { ...exercise, ...own };
}

// „Cable Crunch · Kabelturm hinten · Seil“
export function displayNameWith(exercise, station, grip) {
  return [exercise.name, station?.name ?? (exercise.useStations ? null : exercise.location), grip?.name].filter(Boolean).join(' · ');
}

// Zuletzt genutzte Station und Griff einer Übung (aus abgeschlossenen Trainings)
export async function lastChoice(exerciseId) {
  const [sessions, entries] = await Promise.all([getAll('sessions'), getAllByIndex('entries', 'exerciseId', exerciseId)]);
  const dates = new Map(sessions.filter((s) => s.status === 'done').map((s) => [s.id, s.date]));
  const latest = entries
    .filter((entry) => dates.has(entry.sessionId))
    .sort((a, b) => dates.get(b.sessionId).localeCompare(dates.get(a.sessionId)));
  // Griff: der zuletzt an dieser Station genutzte (Griff und Station gehören zusammen)
  const stationId = latest.find((entry) => entry.stationId)?.stationId ?? null;
  const sameStation = latest.filter((entry) => (entry.stationId ?? null) === stationId);
  return {
    stationId,
    gripId: (sameStation.length ? sameStation : latest)[0]?.gripId ?? null,
  };
}

// Station aus einer Übung ohne Stationen ableiten (für das Zusammenführen): Ort + Gewichte der Übung
export async function stationFromExercise(exercise) {
  const name = (exercise.location || exercise.name).trim();
  const existing = (await listEquipment()).find((item) => item.kind === 'station' && item.name.trim().toLowerCase() === name.toLowerCase());
  if (existing) return existing.id;
  const station = newEquipment('station', { name, photo: exercise.photo ?? null, type: exercise.type, steps: exercise.steps ?? null, setupNotes: exercise.setupNotes ?? '' });
  await saveEquipment(station);
  return station.id;
}
