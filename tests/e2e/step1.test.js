// Schritt 1 nach dem ersten echten Training: Reihenfolge im Training, Gewichtslisten, eigenständige Varianten
const path = require('path');
const { BASE, launch, ok, importNotes, startSession, exerciseId, openTraining, finish } = require('./helpers.js');

(async () => {
  const { browser, page, errors } = await launch();
  const shot = (name) => page.screenshot({ path: path.join(process.env.SHOTS || '/tmp', `${name}.png`) });
  await importNotes(page);

  // ---- Gewichtsliste im Editor (Muster 4/5) ----
  await page.goto(`${BASE}/#exercises`); await page.waitForSelector('.exercise-card');
  await page.click('.exercise-card:has(.exercise-card-name:text-is("Cable Crunch unten"))');
  await page.waitForSelector('.view .segment:has-text("Gewichtsliste")');
  await page.click('.view .segment:has-text("Gewichtsliste")');
  const pattern = '.view .pattern-box .triple input';
  await page.fill(`${pattern} >> nth=0`, '15');
  await page.fill(`${pattern} >> nth=1`, '4, 5');
  await page.fill(`${pattern} >> nth=2`, '42');
  await page.click('.view .pattern-box button:has-text("Liste erzeugen")');
  ok(await page.inputValue('.view input[placeholder="z. B. 5, 9, 14, 18, 23"]') === '15, 19, 24, 28, 33, 37, 42', 'Liste aus Muster erzeugt');
  await shot('s1-weights');
  await page.click('.view .view-footer .btn-primary'); await page.waitForTimeout(400);
  const steps = await page.evaluate(async () => (await (await import('/js/db.js')).getAll('exercises')).find((e) => e.name === 'Cable Crunch unten').steps);
  ok(JSON.stringify(steps.weights) === '[15,19,24,28,33,37,42]' && steps.min === 15 && steps.max === 42 && steps.step === 4, 'Gewichtsliste gespeichert ' + JSON.stringify(steps));

  // ---- Training: −/+ springt durch die Liste, Vorschlag auf echtes Gewicht ----
  const cc = await exerciseId(page, 'Cable Crunch unten');
  const lat = await exerciseId(page, 'Latziehen');
  const fly = await exerciseId(page, 'Butterfly');
  await startSession(page, [lat, fly, cc], { muscleGroups: ['back', 'chest', 'core'] });
  await openTraining(page);
  const ccCard = '.ex-card:has(.ex-name:text-is("Cable Crunch unten"))';
  const ccLoads = await page.evaluate(async (cc) => {
    const d = await import('/js/db.js');
    const s = (await d.getAll('sessions')).find((x) => x.status === 'active');
    const e = (await d.getAll('entries')).find((x) => x.sessionId === s.id && x.exerciseId === cc);
    return (await d.getAll('sets')).filter((x) => x.entryId === e.id).sort((a, b) => a.index - b.index).map((x) => x.weight);
  }, cc);
  ok(ccLoads.every((w) => [15, 19, 24, 28, 33, 37, 42].includes(w)), 'Vorschlag nutzt nur Gewichte aus der Liste: ' + ccLoads.join(','));
  await page.click(`${ccCard} .set-compact-text >> nth=2`);
  const row = `${ccCard} .set-row.is-open`;
  await page.fill(`${row} .set-input >> nth=0`, '24'); await page.press(`${row} .set-input >> nth=0`, 'Tab');
  await page.click(`${row} [aria-label="Gewicht mehr"]`);
  ok(await page.inputValue(`${row} .set-input >> nth=0`) === '28', '+ springt von 24 auf 28');
  await page.click(`${row} [aria-label="Gewicht mehr"]`);
  ok(await page.inputValue(`${row} .set-input >> nth=0`) === '33', '+ springt von 28 auf 33');
  await page.click(`${row} [aria-label="Gewicht weniger"]`); await page.click(`${row} [aria-label="Gewicht weniger"]`); await page.click(`${row} [aria-label="Gewicht weniger"]`);
  ok(await page.inputValue(`${row} .set-input >> nth=0`) === '19', '− springt zurück auf 19');

  // ---- Reihenfolge im Training ----
  const names = () => page.$$eval('.ex-card .ex-name', (els) => els.map((e) => e.textContent).join(','));
  ok(await names() === 'Latziehen,Butterfly,Cable Crunch unten', 'Ausgangsreihenfolge');
  await page.click(`${ccCard} .ex-menu`);
  ok(!(await page.$('.sheet button:has-text("Nach unten")')), 'Letzte Übung: kein „Nach unten“');
  await page.click('.sheet button:has-text("Nach oben")');
  await page.waitForFunction(() => [...document.querySelectorAll('.ex-card .ex-name')].map((e) => e.textContent).join(',') === 'Latziehen,Cable Crunch unten,Butterfly');
  ok(true, 'Cable Crunch nach oben verschoben');
  await page.click('.ex-card:has(.ex-name:text-is("Latziehen")) .ex-menu');
  await page.click('.sheet button:has-text("Nach unten")');
  await page.waitForFunction(() => [...document.querySelectorAll('.ex-card .ex-name')].map((e) => e.textContent).join(',') === 'Cable Crunch unten,Latziehen,Butterfly');
  const orders = await page.evaluate(async () => {
    const d = await import('/js/db.js');
    const s = (await d.getAll('sessions')).find((x) => x.status === 'active');
    const ex = new Map((await d.getAll('exercises')).map((e) => [e.id, e.name]));
    return (await d.getAll('entries')).filter((e) => e.sessionId === s.id).sort((a, b) => a.order - b.order).map((e) => `${e.order}:${ex.get(e.exerciseId)}`).join(',');
  });
  ok(orders === '1:Cable Crunch unten,2:Latziehen,3:Butterfly', 'Reihenfolge gespeichert: ' + orders);
  await page.reload(); await page.waitForSelector('.cta'); await page.click('.cta'); await page.waitForSelector('.ex-card');
  ok(await names() === 'Cable Crunch unten,Latziehen,Butterfly', 'Reihenfolge bleibt nach Neuladen');
  await page.click('.view-back'); await page.waitForTimeout(300);
  await page.evaluate(async () => {
    const d = await import('/js/db.js'); const m = await import('/js/models/sessions.js');
    await m.deleteSession((await d.getAll('sessions')).find((x) => x.status === 'active').id);
  });

  // ---- Varianten: eigenes Foto, eigene Einstellungen, eigene Erfassung, eigene Bereiche ----
  await page.goto(`${BASE}/#exercises`); await page.waitForSelector('.exercise-card');
  await page.click('.exercise-card:has(.exercise-card-name:text-is("Butterfly"))');
  await page.click('.view .toggle-row:has-text("Variante im Training wählen")');
  await page.click('.view button:has-text("Variante hinzufügen")');
  await page.waitForSelector('.view:last-of-type input[placeholder="z. B. Kabelturm hinten links"]');
  const v = '.view:last-of-type';
  await page.fill(`${v} input[placeholder="z. B. Kabelturm hinten links"]`, 'Gym 80');
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click(`${v} .photo-picker`)]);
  await chooser.setFiles(path.join(__dirname, 'photo.jpg'));
  await page.waitForSelector(`${v} .photo-picker-preview.has-photo`);
  await page.fill(`${v} textarea`, 'Sitz 3, Griffe innen');
  await page.click(`${v} .toggle-row:has-text("Eigene Erfassung")`);
  await page.click(`${v} .segment:has-text("Gewichtsliste")`);
  await page.fill(`${v} input[placeholder="z. B. 5, 9, 14, 18, 23"]`, '20, 27, 34, 41, 48');
  await page.click(`${v} .toggle-row:has-text("Eigene Wiederholungsbereiche")`);
  await shot('s1-variant');
  await page.click(`${v} .view-footer .btn-primary:has-text("Übernehmen")`);
  await page.waitForTimeout(400);
  ok((await page.textContent('.view .variant-card')).includes('Gym 80') && (await page.textContent('.view .variant-card')).includes('5 Gewichte 20–48 kg'), 'Variante in der Liste: ' + await page.textContent('.view .variant-card'));
  ok(await page.$('.view .variant-card .variant-thumb[style*="background-image"]') !== null, 'Varianten-Foto als Vorschau');
  await shot('s1-editor');
  await page.click('.view .view-footer .btn-primary'); await page.waitForTimeout(400);
  const variant = await page.evaluate(async () => {
    const e = (await (await import('/js/db.js')).getAll('exercises')).find((x) => x.name === 'Butterfly');
    const v = e.variants[0];
    return { name: v.name, photo: v.photo instanceof Blob, notes: v.setupNotes, type: v.type, weights: v.steps?.weights, ranges: Boolean(v.repRanges), exPhoto: Boolean(e.photo) };
  });
  ok(variant.photo && variant.notes === 'Sitz 3, Griffe innen' && variant.type === 'weight' && variant.weights.length === 5 && variant.ranges && !variant.exPhoto, 'Variante gespeichert ' + JSON.stringify(variant));

  // Training mit der Variante: Foto, Einstellungen, Gewichtsliste der Variante
  await startSession(page, [fly], { muscleGroups: ['chest'] });
  await openTraining(page);
  await page.click('.variant-picker .pill:has-text("Gym 80")');
  await page.waitForFunction(() => document.querySelector('.ex-setup')?.textContent.includes('Sitz 3'));
  ok(await page.$('.ex-card .ex-thumb[style*="background-image"]') !== null, 'Karte zeigt das Foto der Variante');
  ok((await page.textContent('.ex-setup')).includes('Sitz 3, Griffe innen'), 'Karte zeigt die Einstellungen der Variante');
  await page.fill('.set-row.is-focus .set-input >> nth=0', '27'); await page.press('.set-row.is-focus .set-input >> nth=0', 'Tab');
  await page.click('.set-row.is-focus [aria-label="Gewicht mehr"]');
  ok(await page.inputValue('.set-row.is-focus .set-input >> nth=0') === '34', 'Gewichtsliste der Variante: 27 → 34');
  await page.click('.variant-picker .pill:has-text("Phoenix")');
  await page.waitForFunction(() => !document.querySelector('.ex-setup')?.textContent.includes('Sitz 3'));
  ok(await page.$('.ex-card .ex-thumb[style*="background-image"]') === null, 'Standard-Variante ohne Foto');
  await shot('s1-training');
  ok(!(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)), 'Kein seitliches Scrollen');
  finish(errors);
  await browser.close();
})();
