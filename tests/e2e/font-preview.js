// Screenshots je Schrift (Start, Übungsdetail-Ersatz: Statistik, Einstellungen) für die Schriftwahl
// Aufruf: SHOTS=<Ordner> node tests/e2e/font-preview.js
const path = require('path');
const { BASE, launch, ok, importNotes, finish } = require('./helpers.js');

(async () => {
  const { browser, page, errors } = await launch();
  const dir = process.env.SHOTS || '/tmp';
  await importNotes(page);

  for (const font of ['inter', 'manrope', 'geist', 'system']) {
    await page.evaluate(async (font) => {
      const { updateSettings } = await import('/js/models/settings.js');
      await updateSettings({ fontFamily: font });
      localStorage.setItem('overload-font', font);
    }, font);
    for (const tab of ['training', 'exercises', 'settings']) {
      await page.goto(`${BASE}/#${tab}`); await page.reload();
      await page.waitForSelector(`#screen-${tab} .card, #screen-${tab} .exercise-card`);
      await page.evaluate(() => document.fonts.ready);
      await page.waitForTimeout(400);
      await page.screenshot({ path: path.join(dir, `font-${font}-${tab}.png`) });
    }
    const loaded = await page.evaluate((font) => font === 'system'
      || [...document.fonts].some((f) => f.family.replace(/"/g, '').toLowerCase() === font && f.status === 'loaded'), font);
    ok(loaded, `Schrift ${font} geladen`);
  }
  finish(errors);
  await browser.close();
})();
