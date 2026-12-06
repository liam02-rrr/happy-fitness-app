// Nach dem ersten echten Training: Reihenfolge im Training und Gewichtslisten (Stationen: stations.test.js)
const path = require('path');
const { BASE, launch, ok, importNotes, startSession, exerciseId, openTraining, goToExercise, finish } = require('./helpers.js');

(async () => {
  const { browser, page, errors } = await launch();
  const shot = (name) => page.screenshot({ path: path.join(process.env.SHOTS || '/tmp', `${name}.png`) });
  await importNotes(page);

  // ---- Gewichtsliste im Editor (Muster 4/5) ----
  await page.goto(`${BASE}/#exercises`); await page.waitForSelector('.exercise-card');
  await page.click('.exercise-card:has(.exercise-card-name:text-is("Cable Crunch unten"))');
  await page.click('.view .view-footer button:has-text("Bearbeiten")');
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
  const ccLoads = await page.evaluate(async (cc) => {
    const d = await import('/js/db.js');
    const s = (await d.getAll('sessions')).find((x) => x.status === 'active');
    const e = (await d.getAll('entries')).find((x) => x.sessionId === s.id && x.exerciseId === cc);
    return (await d.getAll('sets')).filter((x) => x.entryId === e.id).sort((a, b) => a.index - b.index).map((x) => x.weight);
  }, cc);
  ok(ccLoads.every((w) => [15, 19, 24, 28, 33, 37, 42].includes(w)), 'Vorschlag nutzt nur Gewichte aus der Liste: ' + ccLoads.join(','));
  const ccCard = await goToExercise(page, 'Cable Crunch unten');
  await page.click(`${ccCard} .tp-chip >> nth=2`);
  const row = `${ccCard} .tp-editor`;
  await page.fill(`${row} .set-input >> nth=0`, '24'); await page.press(`${row} .set-input >> nth=0`, 'Tab');
  await page.click(`${row} [aria-label="Gewicht mehr"]`);
  ok(await page.inputValue(`${row} .set-input >> nth=0`) === '28', '+ springt von 24 auf 28');
  await page.click(`${row} [aria-label="Gewicht mehr"]`);
  ok(await page.inputValue(`${row} .set-input >> nth=0`) === '33', '+ springt von 28 auf 33');
  await page.click(`${row} [aria-label="Gewicht weniger"]`); await page.click(`${row} [aria-label="Gewicht weniger"]`); await page.click(`${row} [aria-label="Gewicht weniger"]`);
  ok(await page.inputValue(`${row} .set-input >> nth=0`) === '19', '− springt zurück auf 19');

  // ---- Reihenfolge im Training ----
  const names = () => page.$$eval('.tp-page .tp-name', (els) => els.map((e) => e.textContent).join(','));
  ok(await names() === 'Latziehen,Butterfly,Cable Crunch unten', 'Ausgangsreihenfolge');
  await page.click(`${await goToExercise(page, 'Cable Crunch unten')} .ex-menu`);
  ok(!(await page.$('.sheet button:has-text("Nach unten")')), 'Letzte Übung: kein „Nach unten“');
  await page.click('.sheet button:has-text("Nach oben")');
  await page.waitForFunction(() => [...document.querySelectorAll('.tp-page .tp-name')].map((e) => e.textContent).join(',') === 'Latziehen,Cable Crunch unten,Butterfly');
  ok(true, 'Cable Crunch nach oben verschoben');
  await page.click(`${await goToExercise(page, 'Latziehen')} .ex-menu`);
  await page.click('.sheet button:has-text("Nach unten")');
  await page.waitForFunction(() => [...document.querySelectorAll('.tp-page .tp-name')].map((e) => e.textContent).join(',') === 'Cable Crunch unten,Latziehen,Butterfly');
  const orders = await page.evaluate(async () => {
    const d = await import('/js/db.js');
    const s = (await d.getAll('sessions')).find((x) => x.status === 'active');
    const ex = new Map((await d.getAll('exercises')).map((e) => [e.id, e.name]));
    return (await d.getAll('entries')).filter((e) => e.sessionId === s.id).sort((a, b) => a.order - b.order).map((e) => `${e.order}:${ex.get(e.exerciseId)}`).join(',');
  });
  ok(orders === '1:Cable Crunch unten,2:Latziehen,3:Butterfly', 'Reihenfolge gespeichert: ' + orders);
  await page.reload(); await page.waitForSelector('.cta'); await page.click('.cta'); await page.waitForSelector('.tp-page');
  ok(await names() === 'Cable Crunch unten,Latziehen,Butterfly', 'Reihenfolge bleibt nach Neuladen');
  await page.click('.view-back'); await page.waitForTimeout(300);
  await page.evaluate(async () => {
    const d = await import('/js/db.js'); const m = await import('/js/models/sessions.js');
    await m.deleteSession((await d.getAll('sessions')).find((x) => x.status === 'active').id);
  });

  ok(!(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)), 'Kein seitliches Scrollen');
  finish(errors);
  await browser.close();
})();
