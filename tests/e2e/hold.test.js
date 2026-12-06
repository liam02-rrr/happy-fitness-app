// Halten-Sätze: im Training auf „Halten“ umschalten, Sekunden erfassen, abhaken; nächstes Mal Vorschlag mit Halten
const path = require('path');
const { launch, ok, importNotes, startSession, exerciseId, openTraining, goToExercise, finish } = require('./helpers.js');

(async () => {
  const { browser, page, errors } = await launch();
  const shots = process.env.SHOTS;
  await importNotes(page);
  const id = await exerciseId(page, 'Walking Squat');
  await startSession(page, [id], { muscleGroups: ['legs'] });
  await openTraining(page);
  const pageSel = await goToExercise(page, 'Walking Squat');

  // Letzten Satz öffnen und auf Halten stellen
  const chips = page.locator(`${pageSel} .tp-chip`);
  await chips.nth((await chips.count()) - 1).click();
  await page.click(`${pageSel} .set-mode .segment:text-is("Halten")`);
  await page.waitForSelector(`${pageSel} [aria-label="Sekunden halten"]`);
  ok(true, 'Umschalter Wdh. | Halten zeigt Sekunden');
  await page.fill(`${pageSel} [aria-label="Sekunden halten"]`, '30');
  await page.dispatchEvent(`${pageSel} [aria-label="Sekunden halten"]`, 'change');
  if (shots) await page.screenshot({ path: path.join(shots, 'halten-editor.png') });

  // Alle Sätze abhaken und Training beenden über die Datenbank
  await page.evaluate(async () => {
    const db = await import('/js/db.js');
    const sets = await db.getAll('sets');
    for (const set of sets.filter((s) => !s.done)) await db.put('sets', { ...set, done: true, rir: set.rir ?? 1, reps: set.hold ? null : set.reps ?? 10, weight: set.weight ?? 10 });
    const session = (await db.getAll('sessions')).find((s) => s.status !== 'done');
    await db.put('sessions', { ...session, status: 'done' });
  });
  const hold = await page.evaluate(async () => (await (await import('/js/db.js')).getAll('sets')).find((s) => s.hold));
  ok(hold && hold.seconds === 30 && hold.reps == null, `Halten-Satz gespeichert (${JSON.stringify(hold && { seconds: hold.seconds, reps: hold.reps })})`);

  // Neues Training: Vorschlag enthält einen Halten-Satz mit 35 s
  await startSession(page, [id], { muscleGroups: ['legs'] });
  await openTraining(page);
  const next = await goToExercise(page, 'Walking Squat');
  const texts = await page.$$eval(`${next} .tp-chip-text`, (els) => els.map((e) => e.textContent));
  ok(texts.some((t) => t.endsWith('· 35 s')), `Vorschlag mit Halten 35 s (${texts.join(' | ')})`);
  if (shots) await page.screenshot({ path: path.join(shots, 'halten-vorschlag.png') });
  finish(errors);
  await browser.close();
})();
