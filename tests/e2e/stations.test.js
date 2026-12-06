// Geräte-Sammlung: Umstellung einer alten Datenbank (Schema v1 mit Varianten) auf Stationen,
// Station und Griff im Training, Historie je Station, Zusammenführen, altes Backup einspielen.
const path = require('path');
const { chromium, devices } = require('playwright');
const { BASE, ok, finish } = require('./helpers.js');

(async () => {
  const browser = await chromium.launch();
  const context = await browser.newContext({ ...devices['iPhone 13'] });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => message.type() === 'error' && errors.push(message.text()));
  const shot = (name) => page.screenshot({ path: path.join(process.env.SHOTS || '/tmp', `${name}.png`) });
  const db = (fn, arg) => page.evaluate(fn, arg);

  // ---- 1) Alte Datenbank (v1) anlegen, wie sie auf dem iPhone liegt ----
  await page.goto(`${BASE}/import/notizen.txt`);
  await page.evaluate(async () => {
    const open = () => new Promise((resolve, reject) => {
      const request = indexedDB.open('overload', 1);
      request.onupgradeneeded = () => {
        const d = request.result;
        d.createObjectStore('exercises', { keyPath: 'id' });
        const s = d.createObjectStore('sessions', { keyPath: 'id' }); s.createIndex('date', 'date'); s.createIndex('status', 'status');
        const e = d.createObjectStore('entries', { keyPath: 'id' }); e.createIndex('sessionId', 'sessionId'); e.createIndex('exerciseId', 'exerciseId');
        d.createObjectStore('sets', { keyPath: 'id' }).createIndex('entryId', 'entryId');
        d.createObjectStore('bodyweight', { keyPath: 'id' }).createIndex('date', 'date');
        d.createObjectStore('settings', { keyPath: 'id' });
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const d = await open();
    const canvas = document.createElement('canvas'); canvas.width = 20; canvas.height = 20;
    canvas.getContext('2d').fillRect(0, 0, 20, 20);
    const photo = await new Promise((r) => canvas.toBlob(r, 'image/jpeg', 0.7));
    const tx = d.transaction(['exercises', 'sessions', 'entries', 'sets'], 'readwrite');
    const ex = (o) => tx.objectStore('exercises').put({ category: 'strength', feel: [], type: 'weight', setupTime: 'medium', archived: false, createdAt: '2026-10-01', ...o });
    ex({ id: 'cc', name: 'Cable Crunch', location: 'Life Fitness', muscleGroup: 'core', steps: { min: 0, max: 100, step: 5 }, useVariants: true,
      variants: [{ id: 'v1', name: 'Kabelturm hinten', type: 'weight', steps: { weights: [15, 19, 24, 28, 33], min: 15, max: 33, step: 4 }, photo, setupNotes: 'Rolle ganz unten' }] });
    ex({ id: 'old', name: 'Crunch Kabel alt', location: 'Gym 80', muscleGroup: 'core', steps: { min: 0, max: 80, step: 7 } });
    const day = (n) => { const t = new Date(); t.setDate(t.getDate() - n); return t.toISOString().slice(0, 10); };
    const session = (id, n) => tx.objectStore('sessions').put({ id, date: day(n), status: 'done', muscleGroups: ['core'], feeling: 'normal', illness: 'none' });
    session('s1', 10); session('s2', 5); session('s3', 3);
    tx.objectStore('entries').put({ id: 'e1', sessionId: 's1', exerciseId: 'cc', order: 1, groupPosition: 1 });
    tx.objectStore('entries').put({ id: 'e2', sessionId: 's2', exerciseId: 'cc', order: 1, groupPosition: 1, variantId: 'v1' });
    tx.objectStore('entries').put({ id: 'e3', sessionId: 's3', exerciseId: 'old', order: 1, groupPosition: 1 });
    const set = (id, entryId, weight, reps) => tx.objectStore('sets').put({ id, entryId, index: 1, setType: 'intense', weight, reps, rir: 1, done: true });
    set('a', 'e1', 40, 8); set('b', 'e2', 24, 10); set('c', 'e3', 35, 9);
    await new Promise((r) => { tx.oncomplete = r; });
    d.close();
  });

  // ---- 2) Neue App öffnen: Umstellung läuft ----
  await page.goto(`${BASE}/#exercises`);
  await page.waitForSelector('.exercise-card');
  const migrated = await db(async () => {
    const d = await import('/js/db.js');
    const [equipment, entries, exercises] = await Promise.all([d.getAll('equipment'), d.getAll('entries'), d.getAll('exercises')]);
    const name = (id) => equipment.find((e) => e.id === id)?.name ?? null;
    const cc = exercises.find((e) => e.id === 'cc');
    return {
      stations: equipment.map((e) => `${e.name}:${e.steps?.weights ? 'liste' : e.steps?.step}:${e.photo instanceof Blob ? 'foto' : '-'}`).sort().join(','),
      e1: name(entries.find((e) => e.id === 'e1').stationId), e2: name(entries.find((e) => e.id === 'e2').stationId),
      e3: entries.find((e) => e.id === 'e3').stationId ?? null,
      ccStations: cc.useStations && cc.stationIds.length, variantsKept: cc.variants.length,
      sets: (await d.getAll('sets')).length,
      backups: (await d.listInternalBackups()).map((b) => b.reason),
    };
  });
  ok(migrated.stations === 'Kabelturm hinten:liste:foto,Life Fitness:5:-', 'Varianten wurden Stationen: ' + migrated.stations);
  ok(migrated.e1 === 'Life Fitness' && migrated.e2 === 'Kabelturm hinten' && migrated.e3 === null, 'Historie hängt an der richtigen Station');
  ok(migrated.ccStations === 2 && migrated.variantsKept === 1 && migrated.sets === 3, 'Nichts verloren (Varianten-Daten und Sätze erhalten)');
  ok(migrated.backups.includes('Vor Migration v1 → v2'), 'Interne Sicherung vor der Umstellung');

  // ---- 3) Geräte im Übungen-Tab ----
  await page.click('.filters .segment:has-text("Geräte")');
  await page.waitForSelector('.variant-card');
  ok((await page.textContent('#screen-exercises .exercise-list')).includes('Gewicht · 5 Gewichte 15–33 kg'), 'Geräte-Sammlung zeigt Station mit Gewichtsliste');
  await shot('st-equipment');
  // Griff anlegen
  await page.click('#screen-exercises .fab');
  await page.click('.sheet button:has-text("Griff")');
  await page.waitForSelector('.view input[placeholder="z. B. Seil"]');
  await page.fill('.view input[placeholder="z. B. Seil"]', 'Seil');
  await page.click('.view .view-footer .btn-primary');
  await page.waitForSelector('.variant-card:has-text("Seil")');
  ok(true, 'Griff „Seil“ angelegt');

  // Übung: Griff wählbar machen
  await page.click('.filters .segment:has-text("Kraft")');
  await page.click('.exercise-card:has(.exercise-card-name:text-is("Cable Crunch"))');
  await page.click('.view .view-footer button:has-text("Bearbeiten")');
  await page.waitForSelector('.view .toggle-row:has-text("Griff im Training wählen")');
  await page.click('.view .toggle-row:has-text("Griff im Training wählen")');
  await shot('st-exercise');
  await page.click('.view .view-footer .btn-primary');
  await page.waitForTimeout(400);

  // ---- 4) Training: Station vorausgewählt, Letztes Mal je Station, Griff ----
  await db(async () => {
    const m = await import('/js/models/sessions.js');
    await m.startSession({ muscleGroups: ['core'], timeMode: 'normal', feeling: 'normal', illness: 'none' }, [{ type: 'single', exerciseIds: ['cc'] }]);
  });
  await page.goto(`${BASE}/#training`);
  await page.waitForSelector('.cta');
  await page.click('.cta');
  await page.waitForSelector('.tp-page');
  await page.waitForTimeout(300);
  const active = await page.$$eval('.equipment-pill.is-active', (els) => els.map((e) => e.textContent).join(','));
  ok(active === 'Kabelturm hinten', 'Zuletzt genutzte Station vorausgewählt: ' + active);
  ok((await page.textContent('.tp-last')).includes('24 kg × 10'), 'Letztes Mal von dieser Station');
  ok((await page.textContent('.ex-setup')).includes('Rolle ganz unten'), 'Hinweis der Station auf der Karte');
  const weights = await db(async () => {
    const d = await import('/js/db.js');
    const s = (await d.getAll('sessions')).find((x) => x.status === 'active');
    const e = (await d.getAll('entries')).find((x) => x.sessionId === s.id);
    return (await d.getAll('sets')).filter((x) => x.entryId === e.id).map((x) => x.weight);
  });
  ok(weights.every((w) => [15, 19, 24, 28, 33].includes(w)), 'Vorschlag mit Gewichten der Station: ' + weights.join(','));
  await page.click('.equipment-pill:has-text("Life Fitness")');
  await page.waitForFunction(() => document.querySelector('.tp-last')?.textContent.includes('40 kg × 8'));
  ok(true, 'Station gewechselt: Letztes Mal von Life Fitness');
  await page.click('.equipment-pill:has-text("Kabelturm hinten")');
  await page.waitForFunction(() => document.querySelector('.tp-last')?.textContent.includes('24 kg × 10'));
  await page.click('.equipment-picker:has-text("Griff") .equipment-pill:has-text("Seil")');
  await page.waitForSelector('.equipment-picker:has-text("Griff") .equipment-pill.is-active');
  ok((await page.textContent('.tp-last')).includes('ohne Griff'), 'Hinweis: letztes Mal ohne Griff');
  await shot('st-training');
  await page.click('.tp-check');
  await page.waitForTimeout(200);
  await page.click('.view-action');
  await page.waitForSelector('.finish-total');
  ok((await page.textContent('.view:last-of-type .list')).includes('Cable Crunch · Kabelturm hinten · Seil'), 'Zusammenfassung mit Station und Griff');
  await page.click('.view:last-of-type .view-footer .btn-primary');
  await page.waitForFunction(() => !document.querySelector('.view'));

  // Verlauf
  await page.goto(`${BASE}/#history`);
  await page.waitForSelector('.session-card');
  await page.click('.session-card >> nth=0');
  await page.waitForSelector('.detail-unit');
  ok((await page.textContent('.view .active')).includes('Kabelturm hinten · Seil'), 'Verlauf zeigt Station und Griff');
  await page.click('.view-back');
  await page.waitForTimeout(300);

  // ---- 5) Zusammenführen: alte Übung wird Station „Gym 80“ ----
  await page.goto(`${BASE}/#exercises`);
  await page.waitForSelector('.exercise-card');
  await page.click('.exercise-card:has(.exercise-card-name:text-is("Crunch Kabel alt"))');
  await page.click('.view .view-footer button:has-text("Bearbeiten")');
  await page.click('.view button:has-text("Mit anderer Übung zusammenführen")');
  await page.waitForSelector('.view:last-of-type .add-row');
  await page.click('.view:last-of-type .add-row:has-text("Cable Crunch")');
  ok((await page.textContent('.sheet-text')).includes('„Gym 80“ wird eine Station'), 'Rückfrage erklärt die neue Station');
  await page.click('.sheet .btn-primary:has-text("Zusammenführen")');
  await page.waitForTimeout(800);
  const merged = await db(async () => {
    const d = await import('/js/db.js');
    const equipment = await d.getAll('equipment');
    const gym = equipment.find((e) => e.name === 'Gym 80');
    const e3 = (await d.getAll('entries')).find((e) => e.id === 'e3');
    const exercises = await d.getAll('exercises');
    return { gymStep: gym?.steps?.step, e3: e3.exerciseId === 'cc' && e3.stationId === gym?.id, gone: !exercises.some((e) => e.id === 'old') };
  });
  ok(merged.gymStep === 7 && merged.e3 && merged.gone, 'Zusammengeführt: Historie an Station „Gym 80“ mit 7-kg-Schritten ' + JSON.stringify(merged));

  // ---- 6) Altes Backup (v1) einspielen ----
  await db(async () => {
    const { importBackup } = await import('/js/backup.js');
    await importBackup({
      app: 'overload', schemaVersion: 1, exportedAt: '2026-11-01T10:00:00.000Z',
      data: {
        exercises: [{ id: 'x', name: 'Rudern Kabel', location: 'Turm A', type: 'weight', steps: { min: 0, max: 50, step: 5 }, useVariants: true, variants: [{ id: 'xv', name: 'Turm B' }], category: 'strength', muscleGroup: 'back', feel: [], archived: false }],
        sessions: [{ id: 'xs', date: '2026-10-30', status: 'done', muscleGroups: ['back'] }],
        entries: [{ id: 'xe', sessionId: 'xs', exerciseId: 'x', order: 1, groupPosition: 1, variantId: 'xv' }],
        sets: [{ id: 'xset', entryId: 'xe', index: 1, setType: 'intense', weight: 30, reps: 8, done: true }],
        bodyweight: [], settings: [],
      },
    }, 'replace');
  });
  const restored = await db(async () => {
    const d = await import('/js/db.js');
    const equipment = await d.getAll('equipment');
    const entry = (await d.getAll('entries'))[0];
    return { stations: equipment.map((e) => e.name).sort().join(','), entry: equipment.find((e) => e.id === entry.stationId)?.name };
  });
  ok(restored.stations === 'Turm A,Turm B' && restored.entry === 'Turm B', 'Altes Backup wird beim Einspielen umgestellt: ' + JSON.stringify(restored));
  finish(errors);
  await browser.close();
})();
