// Vollbild-Training (eine Übung pro Seite, wischen, Übersicht) und Farbschemata
const { BASE, launch, ok, importNotes, startSession, exerciseId, openTraining, goToExercise, finish } = require('./helpers.js');

(async () => {
  const { browser, page, errors } = await launch();
  await importNotes(page);
  const lat = await exerciseId(page, 'Latziehen');
  const fly = await exerciseId(page, 'Butterfly');
  const cc = await exerciseId(page, 'Cable Crunch unten');
  await startSession(page, [lat, fly, cc], { muscleGroups: ['back', 'chest', 'core'] });
  await openTraining(page);

  const visibleIndex = () => page.evaluate(() => {
    const pager = document.querySelector('.tp-pager');
    return Math.round(pager.scrollLeft / pager.clientWidth);
  });

  ok((await page.$$('.tp-page')).length === 3, 'Eine Seite pro Übung');
  ok((await page.textContent('.tp-title-main')) === 'Übung 1 von 3', 'Kopfzeile „Übung 1 von 3“');
  ok((await page.$$('.tp-dot')).length === 3, 'Punkte für jede Übung');
  ok(await page.isVisible('.tp-page:nth-child(1) .tp-tactic'), 'Taktik-Karte sichtbar');

  // Wischen per Scroll (wie mit dem Finger)
  await page.evaluate(() => { const p = document.querySelector('.tp-pager'); p.scrollTo({ left: p.clientWidth }); });
  await page.waitForTimeout(300);
  ok((await page.textContent('.tp-title-main')) === 'Übung 2 von 3', 'Nach dem Wischen: Übung 2 von 3');

  // Übersicht: springen
  await page.click('.tp-title');
  await page.waitForSelector('.tp-overview-row');
  ok((await page.$$('.tp-overview-row')).length === 3, 'Übersicht listet alle Übungen');
  await page.click('.tp-overview-row >> nth=2');
  await page.waitForTimeout(500);
  ok(await visibleIndex() === 2, 'Übersicht springt zur gewählten Übung');

  // Alle Sätze einer Übung abhaken → Knopf „Weiter zur nächsten Übung“
  const page1 = await goToExercise(page, 'Latziehen');
  const count = (await page.$$(`${page1} .tp-chip`)).length;
  for (let i = 0; i < count; i++) {
    await page.click(`${page1} .tp-check`);
    await page.waitForTimeout(150);
    if (await page.isVisible('.rest-skip')) await page.click('.rest-skip');
    await page.evaluate(() => { const p = document.querySelector('.tp-pager'); p.scrollTo({ left: 0 }); });
    await page.waitForTimeout(200);
  }
  ok((await page.$$(`${page1} .tp-chip.is-done`)).length === count, `Alle ${count} Sätze abgehakt`);
  ok(await page.isVisible(`${page1} .tp-next`), 'Knopf „Weiter zur nächsten Übung“');
  await page.click(`${page1} .tp-next`);
  await page.waitForTimeout(600);
  ok(await visibleIndex() === 1, 'Weiter wischt zur nächsten offenen Übung');

  // Abgehakten Satz wieder öffnen
  await page.click(`${page1} .tp-chip >> nth=0`);
  await page.click(`${page1} .tp-check`);
  await page.waitForTimeout(200);
  ok((await page.$$(`${page1} .tp-chip.is-done`)).length === count - 1, 'Satz wieder geöffnet');

  // Farbschema umschalten: sofort aktiv und nach Neuladen erhalten
  await page.click('.view-back'); await page.waitForTimeout(300);
  await page.goto(`${BASE}/#settings`); await page.reload();
  await page.waitForSelector('.theme-option');
  await page.click('.theme-option[data-theme="terra"]');
  await page.waitForTimeout(200);
  ok(await page.evaluate(() => document.documentElement.dataset.theme) === 'terra', 'Terra sofort aktiv');
  const bg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  ok(bg === 'rgb(243, 237, 227)', 'Heller Hintergrund ' + bg);
  await page.reload(); await page.waitForSelector('.theme-option');
  ok(await page.evaluate(() => document.documentElement.dataset.theme) === 'terra', 'Schema bleibt nach Neuladen');
  ok(await page.evaluate(async () => (await (await import('/js/models/settings.js')).getSettings()).colorTheme) === 'terra', 'Schema in den Einstellungen gespeichert');
  await page.click('.theme-option[data-theme="dark"]');
  await page.waitForTimeout(200);
  ok(await page.evaluate(() => document.documentElement.dataset.theme) === 'dark', 'Zurück auf Dunkel');
  await page.click('.theme-option[data-theme="sage"]');
  await page.waitForTimeout(300);
  ok(await page.evaluate(() => !document.documentElement.dataset.theme), 'Zurück auf Salbei (Standard)');

  ok(!(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)), 'Kein seitliches Scrollen');
  finish(errors);
  await browser.close();
})();
