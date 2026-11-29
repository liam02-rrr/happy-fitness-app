import { migrateV1toV2, migrateData } from '../js/models/migrations.js';

let counter = 0;
const newId = () => `new-${++counter}`;

const cable = {
  id: 'cc', name: 'Cable Crunch', location: 'Life Fitness', type: 'weight', steps: { min: 0, max: 100, step: 5 },
  useVariants: true,
  variants: [
    { id: 'v1', name: 'Kabelturm hinten', type: 'weight', steps: { weights: [15, 19, 24], min: 15, max: 24, step: 4 }, setupNotes: 'Rolle unten', photo: 'FOTO' },
    { id: 'v2', name: 'Kabelturm vorne', step: 2.5 },
  ],
};
const face = { id: 'fp', name: 'Face Pulls', location: '', type: 'weight', steps: { min: 0, max: 100, step: 5 }, useVariants: true, variants: [{ id: 'f1', name: 'kabelturm HINTEN' }] };
const plain = { id: 'lat', name: 'Latziehen', location: 'Phoenix', type: 'weight', steps: { min: 0, max: 100, step: 5 } };
const entries = [
  { id: 'e1', exerciseId: 'cc', variantId: 'v1' },
  { id: 'e2', exerciseId: 'cc' },
  { id: 'e3', exerciseId: 'cc', variantId: 'v2' },
  { id: 'e4', exerciseId: 'fp', variantId: 'f1' },
  { id: 'e5', exerciseId: 'lat' },
];

export default {
  'Varianten werden Stationen mit Foto, Einstellungen und Gewichten'(assert) {
    const r = migrateV1toV2({ exercises: [cable, face, plain], entries }, newId);
    const names = r.equipment.map((e) => e.name).sort().join(',');
    assert.equal(names, 'Kabelturm hinten,Kabelturm vorne,Life Fitness');
    const back = r.equipment.find((e) => e.name === 'Kabelturm hinten');
    assert.equal(back.kind, 'station');
    assert.equal(back.photo, 'FOTO');
    assert.equal(back.setupNotes, 'Rolle unten');
    assert.equal(back.steps.weights.join(','), '15,19,24');
    const front = r.equipment.find((e) => e.name === 'Kabelturm vorne');
    assert.equal(front.steps.step, 2.5);
    const std = r.equipment.find((e) => e.name === 'Life Fitness');
    assert.equal(std.steps.step, 5);
  },
  'Gleichnamige Stationen verschiedener Übungen werden zusammengelegt'(assert) {
    const r = migrateV1toV2({ exercises: [cable, face], entries }, newId);
    const back = r.equipment.find((e) => e.name === 'Kabelturm hinten');
    const faceUpdated = r.exercises.find((e) => e.id === 'fp');
    assert.ok(faceUpdated.stationIds.includes(back.id));
    assert.equal(r.entries.find((e) => e.id === 'e4').stationId, back.id);
  },
  'Einträge bekommen die passende Station, variantId bleibt erhalten'(assert) {
    const r = migrateV1toV2({ exercises: [cable, face, plain], entries }, newId);
    const byId = new Map(r.entries.map((e) => [e.id, e]));
    const station = (name) => r.equipment.find((e) => e.name === name).id;
    assert.equal(byId.get('e1').stationId, station('Kabelturm hinten'));
    assert.equal(byId.get('e1').variantId, 'v1');
    assert.equal(byId.get('e2').stationId, station('Life Fitness'));
    assert.equal(byId.get('e3').stationId, station('Kabelturm vorne'));
    assert.ok(!byId.has('e5'));
  },
  'Übungen mit Varianten wählen danach Stationen, die Varianten-Daten bleiben'(assert) {
    const r = migrateV1toV2({ exercises: [cable, plain], entries }, newId);
    const updated = r.exercises.find((e) => e.id === 'cc');
    assert.equal(updated.useStations, true);
    assert.equal(updated.stationIds.length, 3);
    assert.equal(updated.variants.length, 2);
    assert.ok(!r.exercises.some((e) => e.id === 'lat'));
  },
  'Zweiter Lauf ändert nichts mehr'(assert) {
    const first = migrateData({ exercises: [cable], entries, equipment: [] }, 1, newId);
    const second = migrateV1toV2(first, newId);
    assert.equal(second.equipment.length, 0);
    assert.equal(second.entries.length, 0);
  },
  'Altes Backup: alle Datensätze bleiben, Stationen kommen dazu'(assert) {
    const result = migrateData({ exercises: [cable, plain], entries, sets: [{ id: 's1' }] }, 1, newId);
    assert.equal(result.exercises.length, 2);
    assert.equal(result.entries.length, entries.length);
    assert.equal(result.sets.length, 1);
    assert.equal(result.equipment.length, 3);
  },
};
