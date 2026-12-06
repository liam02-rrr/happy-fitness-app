// CSV-Export aller Sätze (SPEC 6.6, Phase 4) für Excel/Numbers:
// Semikolon als Trenner und Komma als Dezimalzeichen (deutsche Excel-Einstellung), UTF-8 mit BOM für Umlaute.
import { SET_TYPES } from './models/sets.js';
import { groupLabel } from './models/muscles.js';

export const CSV_COLUMNS = ['Datum', 'Übung', 'Station', 'Griff', 'Muskelgruppe', 'Gruppe', 'Satz', 'Satztyp', 'Gewicht (kg)', 'Stufe', 'Sekunden', 'Wdh.', 'RIR', 'Drop', 'Halten', 'Notiz'];

const GROUP_LABELS = { superset: 'Superset', complex: 'Komplex' };

const decimal = (value) => (value == null ? '' : String(value).replace('.', ','));

function cell(value) {
  const text = value == null ? '' : String(value);
  return /[;"\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/**
 * Reine Funktion: Zeilen aus den Ausführungen (wie loadAnalytics().executions, zeitlich aufsteigend).
 * @param stationById Map id → Station bzw. Griff (für den Namen)
 */
export function buildCsv(executions, stationById = new Map()) {
  const rows = [CSV_COLUMNS];
  for (const { date, base, entry, sets } of executions) {
    let mainNumber = 0;
    for (const set of sets) {
      if (!set.dropFrom) mainNumber += 1;
      rows.push([
        date,
        base.name,
        entry.stationId ? stationById.get(entry.stationId)?.name ?? '' : '',
        entry.gripId ? stationById.get(entry.gripId)?.name ?? '' : '',
        groupLabel(base.muscleGroup),
        GROUP_LABELS[entry.groupType] ?? '',
        mainNumber,
        SET_TYPES.find((type) => type.id === set.setType)?.label ?? set.setType,
        decimal(set.weight),
        set.level ?? '',
        set.seconds ?? '',
        set.reps ?? '',
        set.rir ?? '',
        set.dropFrom ? 'ja' : '',
        set.hold ? 'ja' : '',
        mainNumber === 1 && !set.dropFrom ? entry.note ?? '' : '',
      ]);
    }
  }
  return `﻿${rows.map((row) => row.map(cell).join(';')).join('\r\n')}\r\n`;
}
