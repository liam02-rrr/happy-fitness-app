// Tests für Volumen (7.8), Plateau (7.7), Zeit (7.10) und Übungsauswahl (7.9)
import { feelFactor, hardSetCount, muscleShares, groupShares, volumeInWindow, volumeStatus, heatLevel, inWindow } from '../js/algorithm/volume.js';
import { plateauStatus, plateauAction, plateauModifiers, similarExercises } from '../js/algorithm/plateau.js';
import { estimateMinutes, targetMinutes, efficiency, shortenOptions, defaultScheme } from '../js/algorithm/duration.js';
import { sortForSelection, backPlusSuggestion, mobilitySuggestions, timeModeModifiers, sectionsByPattern, preselectIds, missingCorePatterns } from '../js/algorithm/selection.js';
import { PATTERNS } from '../js/models/patterns.js';
import { byGrip } from '../js/models/sets.js';
import { holdSuggestion, mergeHolds } from '../js/algorithm/holds.js';
import { suggestExercise } from '../js/algorithm/progression.js';
import { MUSCLES } from '../js/models/muscles.js';
import { DEFAULT_SETTINGS as S } from '../js/models/settings.js';
import { buildCsv, CSV_COLUMNS } from '../js/csv.js';

let id = 0;
const set = (setType, weight, reps, extra = {}) => ({ id: `p${++id}`, setType, weight, reps, rir: 1, done: true, ...extra });
const lat = { id: 'lat', name: 'Latziehen', type: 'weight', category: 'strength', muscleGroup: 'back', steps: { min: 0, max: 200, step: 2.5 }, feel: [{ muscleId: 'lats', rating: 5 }, { muscleId: 'biceps', rating: 3 }, { muscleId: 'upper_back', rating: 1 }] };
const noFeel = { id: 'nf', name: 'Beinpresse', type: 'weight', category: 'strength', muscleGroup: 'legs', feel: [] };
const intenseSession = (weight, reps) => [set('warmup', weight / 2, 12), set('volume', weight * 0.7, 14), set('intense', weight, reps), set('intense', weight, reps), set('intense', weight, reps)];
const execution = (date, weight, reps, extra = {}) => ({ date, sets: intenseSession(weight, reps), feeling: 'normal', illness: 'none', ...extra });

export default {
  'Halten: gleiche Last, Ziel längste Zeit, + Zeitschritt wenn alle erreicht; ersetzt Intensivsätze'(assert) {
    const hold = (weight, seconds) => set('intense', weight, null, { hold: true, seconds });
    assert.equal(holdSuggestion([set('intense', 10, 12)], S), null);
    const up = holdSuggestion([set('volume', 10, 12), hold(12, 30)], S);
    assert.equal(up.seconds, 30 + S.timeStep);
    assert.equal(up.raised, true);
    assert.equal(up.sets[0].load.weight, 12);
    assert.equal(up.sets[0].hold, true);
    const same = holdSuggestion([hold(12, 30), hold(12, 25)], S);
    assert.equal(same.seconds, 30);
    assert.equal(same.raised, false);
    const planned = [{ setType: 'warmup' }, { setType: 'volume' }, { setType: 'intense' }, { setType: 'intense' }, { setType: 'intense' }];
    assert.deepEqual(mergeHolds(planned, up).map((s) => (s.hold ? 'H' : s.setType[0])), ['w', 'v', 'i', 'i', 'H']);
    assert.deepEqual(mergeHolds([{ setType: 'intense' }], same).map((s) => (s.hold ? 'H' : s.setType[0])), ['i', 'H', 'H']);
  },

  'Historie: Griff trennt, Rückfall auf anderen Griff markiert'(assert) {
    const entries = [{ id: 'a', gripId: 'eng' }, { id: 'b', gripId: 'breit' }, { id: 'c', gripId: null }];
    assert.deepEqual(byGrip(entries, 'breit'), { list: [entries[1]], otherGrip: false });
    assert.deepEqual(byGrip(entries, null), { list: [entries[2]], otherGrip: false });
    assert.deepEqual(byGrip(entries, 'seil'), { list: entries, otherGrip: true });
    assert.deepEqual(byGrip(entries, undefined), { list: entries, otherGrip: false });
    assert.deepEqual(byGrip([], 'seil'), { list: [], otherGrip: false });
  },

  // ---- Bewegungsmuster ----
  'Auswahl: Abschnitte je Muster, Vorauswahl längste Pause, fehlende Grundmuster'(assert) {
    const ex = (id, pattern, extra = {}) => ({ id, name: id, muscleGroup: 'back', category: 'strength', pattern, ...extra });
    const list = [ex('lat', 'back_vertical'), ex('klimmzug', 'back_vertical'), ex('rudern', 'back_horizontal'), ex('shrugs', 'back_traps'), ex('alt', null), ex('falsch', 'chest_dips'), ex('neu', 'back_horizontal')];
    const lastDone = new Map([['lat', '2026-12-01'], ['klimmzug', '2026-11-20'], ['rudern', '2026-11-28'], ['shrugs', '2026-11-01'], ['alt', '2026-10-01']]);
    const sections = sectionsByPattern(list, 'back', PATTERNS, lastDone);
    assert.deepEqual(sections.map((s) => s.pattern?.id ?? null), ['back_vertical', 'back_horizontal', 'back_traps', null]);
    assert.deepEqual(sections[0].items.map((e) => e.id), ['klimmzug', 'lat']);
    assert.deepEqual(sections[1].items.map((e) => e.id), ['rudern', 'neu']);
    assert.deepEqual(sections[3].items.map((e) => e.id), ['alt', 'falsch']);
    assert.deepEqual(preselectIds(sections), ['klimmzug', 'rudern']);
    assert.deepEqual(missingCorePatterns(sections, ['lat']).map((p) => p.id), ['back_horizontal']);
    assert.deepEqual(missingCorePatterns(sections, ['lat', 'neu']), []);
    // Grundmuster ohne Übungen erscheinen leer, werden aber nicht als „fehlt“ gezählt
    const calves = sectionsByPattern([], 'calves', PATTERNS, lastDone);
    assert.equal(calves.length, 1);
    assert.equal(calves[0].items.length, 0);
    assert.deepEqual(preselectIds(calves), []);
    assert.deepEqual(missingCorePatterns(calves, []), []);
  },

  // ---- Volumen ----
  'Volumen: Anteile aus Spürgefühl (≥4 → 1, 2–3 → 0,5, 1 → 0)'(assert) {
    assert.equal(feelFactor(5), 1);
    assert.equal(feelFactor(4), 1);
    assert.equal(feelFactor(3), 0.5);
    assert.equal(feelFactor(2), 0.5);
    assert.equal(feelFactor(1), 0);
    const shares = muscleShares(lat, MUSCLES);
    assert.equal(shares.get('lats'), 1);
    assert.equal(shares.get('biceps'), 0.5);
    assert.equal(shares.has('upper_back'), false);
  },
  'Volumen: ohne Spürgefühl zählt die Hauptgruppe voll'(assert) {
    const shares = muscleShares(noFeel, MUSCLES);
    assert.equal(shares.get('quads'), 1);
    assert.equal(shares.get('hamstrings'), 1);
    assert.equal(groupShares(noFeel, MUSCLES).get('legs'), 1);
  },
  'Volumen: Drop-Kette zählt als ein Satz, Aufwärmen nicht'(assert) {
    const head = set('intense', 40, 8);
    const sets = [set('warmup', 20, 12), set('volume', 30, 14), head, set('drop', 30, 6, { dropFrom: head.id }), set('intense', 40, 7, { done: false })];
    assert.equal(hardSetCount(sets), 2);
  },
  'Volumen: Fenster von 10 Tagen inklusive heute'(assert) {
    assert.ok(inWindow('2026-12-06', '2026-12-06', 10));
    assert.ok(inWindow('2026-11-27', '2026-12-06', 10));
    assert.ok(!inWindow('2026-11-26', '2026-12-06', 10));
    assert.ok(!inWindow('2026-12-07', '2026-12-06', 10));
  },
  'Volumen: Gruppen zählen eine Übung höchstens einmal'(assert) {
    const chestFly = { id: 'fly', category: 'strength', muscleGroup: 'chest', feel: [{ muscleId: 'chest_mid', rating: 5 }, { muscleId: 'chest_upper', rating: 4 }] };
    const result = volumeInWindow([{ date: '2026-12-05', exercise: chestFly, sets: intenseSession(40, 8) }], MUSCLES, { today: '2026-12-06', windowDays: 10 });
    assert.equal(result.groups.get('chest'), 4);
    assert.equal(result.muscles.get('chest_mid'), 4);
    assert.equal(result.muscles.get('chest_upper'), 4);
  },
  'Volumen: Einordnung und Heatmap-Stufe'(assert) {
    assert.equal(volumeStatus(10, S), 'low');
    assert.equal(volumeStatus(20, S), 'ok');
    assert.equal(volumeStatus(30, S), 'high');
    assert.equal(heatLevel(0, 28), 0);
    assert.equal(heatLevel(1, 28), 1);
    assert.equal(heatLevel(28, 28), 5);
    assert.equal(heatLevel(60, 28), 5);
  },

  // ---- Plateau ----
  'Plateau: zu wenige Einheiten'(assert) {
    assert.equal(plateauStatus([execution('2026-11-01', 40, 8)], lat, S).status, 'insufficient');
  },
  'Plateau: Fortschritt erkannt'(assert) {
    const list = [execution('2026-11-01', 40, 6), execution('2026-11-05', 40, 7), execution('2026-11-09', 40, 8), execution('2026-11-13', 42.5, 7)];
    assert.equal(plateauStatus(list, lat, S).status, 'progress');
  },
  'Plateau: 3 Einheiten ohne +1 % → Stufe 1'(assert) {
    const list = [execution('2026-11-01', 40, 8), execution('2026-11-05', 40, 8), execution('2026-11-09', 40, 8), execution('2026-11-13', 40, 8)];
    const result = plateauStatus(list, lat, S);
    assert.equal(result.status, 'plateau');
    assert.equal(result.step, 1);
    assert.equal(plateauAction(result.step).key, 'extraSet');
  },
  'Plateau: Stufenleiter steigt je weiterer Einheit bis 3'(assert) {
    const list = Array.from({ length: 7 }, (_, i) => execution(`2026-11-${String(i + 1).padStart(2, '0')}`, 40, 8));
    const result = plateauStatus(list, lat, S);
    assert.equal(result.step, 3);
    assert.equal(plateauAction(3).key, 'deload');
    assert.equal(plateauModifiers(3).rirBonus, 2);
  },
  'Plateau: müde Einheiten zählen nicht'(assert) {
    const list = [execution('2026-11-01', 40, 8), execution('2026-11-05', 40, 8, { feeling: 'tired' }), execution('2026-11-09', 40, 8), execution('2026-11-13', 40, 8)];
    assert.equal(plateauStatus(list, lat, S).status, 'insufficient');
  },
  'Plateau: Körpergewicht-Regel'(assert) {
    const dips = { id: 'dips', type: 'bodyweight', category: 'strength', muscleGroup: 'chest', feel: [] };
    const bw = (date, kg) => ({ date, sets: [set('intense', 0, 8), set('intense', 0, 8)], feeling: 'normal', illness: 'none', bodyweightKg: kg });
    const result = plateauStatus([bw('2026-11-01', 80), bw('2026-11-05', 81), bw('2026-11-09', 82), bw('2026-11-13', 83)], dips, S);
    assert.equal(result.status, 'bodyweight');
    assert.equal(result.bodyweightGain, 3);
  },
  'Plateau: Variation findet ähnliche Übung'(assert) {
    const row = { id: 'row', name: 'Rudern', category: 'strength', muscleGroup: 'back', feel: [{ muscleId: 'upper_back', rating: 5 }] };
    const pulldown = { id: 'pd', name: 'Klimmzug', category: 'strength', muscleGroup: 'back', feel: [{ muscleId: 'lats', rating: 5 }, { muscleId: 'biceps', rating: 3 }] };
    const result = similarExercises(lat, [row, pulldown, noFeel, lat]);
    assert.equal(result[0].id, 'pd');
    assert.equal(result.length, 2);
  },
  'Plateau: Stufe 1 gibt einen Intensivsatz mehr'(assert) {
    const history = [{ sets: intenseSession(40, 7) }];
    const plain = suggestExercise({ exercise: lat, history, settings: S });
    const more = suggestExercise({ exercise: lat, history, settings: S, modifiers: [plateauModifiers(1)] });
    const count = (r) => r.sets.filter((s) => s.setType === 'intense').length;
    assert.equal(count(more), count(plain) + 1);
    assert.ok(more.reason.includes('Plateau'));
  },

  // ---- Zeit ----
  'Zeit: Einzelübung = Aufbau + Satzdauern'(assert) {
    const units = [{ kind: 'single', members: [{ exercise: { setupTime: 'medium' }, sets: defaultScheme(S) }] }];
    // 3 + 1,5 + 2 + 3 × 3 = 15,5 → 16
    assert.equal(estimateMinutes(units, S), 16);
  },
  'Zeit: Superset hat nur eine Pause pro Runde'(assert) {
    const member = { exercise: { setupTime: 'short' }, sets: [{ setType: 'intense' }, { setType: 'intense' }] };
    const single = estimateMinutes([{ kind: 'single', members: [member] }, { kind: 'single', members: [member] }], S);
    const superset = estimateMinutes([{ kind: 'superset', members: [member, member] }], S);
    assert.ok(superset < single, `${superset} < ${single}`);
    // je Runde 0,5 + 0,5 Arbeit + 2,5 Pause = 3,5 → 2 Runden 7 + 2 Aufbau = 9
    assert.equal(superset, 9);
  },
  'Zeit: Drop kostet +0,5 Min.'(assert) {
    const head = { id: 'h', setType: 'intense' };
    const without = estimateMinutes([{ kind: 'single', members: [{ exercise: { setupTime: 'short' }, sets: [head, head] }] }], S);
    const withDrop = estimateMinutes([{ kind: 'single', members: [{ exercise: { setupTime: 'short' }, sets: [head, { setType: 'drop', dropFrom: 'h' }, head, { setType: 'drop', dropFrom: 'h' }] }] }], S);
    assert.equal(withDrop - without, 1);
  },
  'Zeit: Zielzeit und Kürzungsvorschläge'(assert) {
    assert.equal(targetMinutes('short', S), 45);
    const unit = (name) => ({ kind: 'single', members: [{ exercise: { name, setupTime: 'long' }, sets: defaultScheme(S) }] });
    const units = [unit('A'), unit('B'), unit('C'), unit('D')];
    const options = shortenOptions(units, S, 45);
    assert.ok(options.length >= 2);
    assert.ok(options.every((o) => o.minutes < estimateMinutes(units, S)));
    assert.equal(shortenOptions([unit('A')], S, 100).length, 0);
  },
  'Zeit: Effizienz steigt mit mehr Muskeln'(assert) {
    const narrow = { setupTime: 'short', muscleGroup: 'arms', feel: [{ muscleId: 'biceps', rating: 5 }] };
    const wide = { setupTime: 'short', muscleGroup: 'back', feel: [{ muscleId: 'lats', rating: 5 }, { muscleId: 'biceps', rating: 4 }] };
    assert.ok(efficiency(wide, MUSCLES, S) > efficiency(narrow, MUSCLES, S));
  },
  'Zeit: Modus kurz = 1 Intensivsatz weniger'(assert) {
    const history = [{ sets: intenseSession(40, 7) }];
    const short = suggestExercise({ exercise: lat, history, settings: S, modifiers: [timeModeModifiers('short')] });
    assert.equal(short.sets.filter((s) => s.setType === 'intense').length, 2);
    assert.equal(timeModeModifiers('long', { isFirstOverall: true }).intenseDelta, 1);
    assert.equal(timeModeModifiers('long', { isFirstOverall: false }), null);
  },

  // ---- Auswahl ----
  'Auswahl: längste Pause zuerst, nie gemacht unter „Neu“'(assert) {
    const a = { id: 'a', name: 'A' }; const b = { id: 'b', name: 'B' }; const c = { id: 'c', name: 'C' };
    const lastDone = new Map([['a', '2026-12-01'], ['b', '2026-11-20']]);
    const { done, fresh } = sortForSelection([a, b, c], lastDone);
    assert.equal(done.map((e) => e.id).join(), 'b,a');
    assert.equal(fresh.map((e) => e.id).join(), 'c');
  },
  'Auswahl: Modus kurz nach Effizienz'(assert) {
    const a = { id: 'a', name: 'A' }; const b = { id: 'b', name: 'B' };
    const lastDone = new Map([['a', '2026-12-01'], ['b', '2026-11-20']]);
    const { done } = sortForSelection([a, b], lastDone, { timeMode: 'short', efficiencyOf: (e) => (e.id === 'a' ? 2 : 1) });
    assert.equal(done[0].id, 'a');
  },
  'Auswahl: Rücken-Plus aus anderer Gruppe, am längsten her'(assert) {
    const list = [
      { id: 'r1', name: 'Hyperextension', backPlus: true, muscleGroup: 'back' },
      { id: 'r2', name: 'Bird Dog', backPlus: true, muscleGroup: 'core' },
      { id: 'r3', name: 'Dead Bug', backPlus: true, muscleGroup: 'core' },
    ];
    const lastDone = new Map([['r2', '2026-12-01'], ['r3', '2026-11-01']]);
    assert.equal(backPlusSuggestion(list, ['back'], lastDone).id, 'r3');
    assert.equal(backPlusSuggestion(list, ['back', 'core'], lastDone), null);
  },
  'Auswahl: Mobility je Zeitmodus, passend zu den Gruppen'(assert) {
    const mob = (id, group) => ({ id, name: id, category: 'mobility', muscleGroup: group, feel: [] });
    const list = [mob('hip', 'hips'), mob('shoulder', 'shoulders'), mob('calf', 'calves')];
    assert.equal(mobilitySuggestions(list, ['shoulders'], 'short', new Map(), MUSCLES).length, 0);
    assert.equal(mobilitySuggestions(list, ['shoulders'], 'normal', new Map(), MUSCLES)[0].id, 'shoulder');
    assert.equal(mobilitySuggestions(list, ['shoulders'], 'long', new Map(), MUSCLES).length, 2);
  },
  // ---- CSV-Export ----
  'CSV: Semikolon, Dezimalkomma, Drop markiert, Notiz mit Semikolon in Anführungszeichen'(assert) {
    const csv = buildCsv([{
      date: '2026-11-02',
      base: { name: 'Latziehen', muscleGroup: 'back' },
      entry: { stationId: 's1', gripId: 'g1', groupType: 'superset', note: 'eng; tief' },
      sets: [set('intense', 52.5, 8), { ...set('drop', 40, 6), dropFrom: 'x' }, set('intense', 50, null, { hold: true, seconds: 30 })],
    }], new Map([['s1', { name: 'Phoenix' }], ['g1', { name: 'Breit' }]]));
    const lines = csv.replace('\uFEFF', '').trim().split('\r\n');
    assert.equal(lines[0], CSV_COLUMNS.join(';'));
    assert.equal(lines[1], '2026-11-02;Latziehen;Phoenix;Breit;Rücken;Superset;1;Intensiv;52,5;;;8;1;;;"eng; tief"');
    assert.equal(lines[2], '2026-11-02;Latziehen;Phoenix;Breit;Rücken;Superset;1;Drop;40;;;6;1;ja;;');
    assert.equal(lines[3], '2026-11-02;Latziehen;Phoenix;Breit;Rücken;Superset;2;Intensiv;50;;30;;1;;ja;');
  },
};
