// Screenshots des Vollbild-Trainings und der Startseite in allen Farbschemata (für die Design-Abstimmung)
const path = require('path');
const { BASE, launch, importNotes, startSession, exerciseId, openTraining, finish } = require('./helpers.js');

(async () => {
  const { browser, page, errors } = await launch();
  const dir = process.env.SHOTS || '/tmp';
  await importNotes(page);
  const lat = await exerciseId(page, 'Latziehen');
  const fly = await exerciseId(page, 'Butterfly');
  await startSession(page, [lat, fly], { muscleGroups: ['back', 'chest'] });
  for (const theme of (process.env.THEMES || 'dark,sand,terra').split(',')) {
    await page.evaluate(async (theme) => {
      const { updateSettings } = await import('/js/models/settings.js');
      await updateSettings({ theme });
      localStorage.setItem('overload-theme', theme);
    }, theme);
    await openTraining(page);
    await page.screenshot({ path: path.join(dir, `${theme}-training.png`) });
    await page.evaluate(() => document.querySelector('.tp-page .tp-scroll').scrollTo(0, 9999));
    await page.waitForTimeout(150);
    await page.screenshot({ path: path.join(dir, `${theme}-training-unten.png`) });
    await page.goto(`${BASE}/#settings`); await page.reload(); await page.waitForSelector('.theme-option'); await page.waitForTimeout(900);
    await page.screenshot({ path: path.join(dir, `${theme}-einstellungen.png`) });
    await page.goto(`${BASE}/#exercises`); await page.waitForSelector('.exercise-card'); await page.waitForTimeout(900);
    await page.screenshot({ path: path.join(dir, `${theme}-uebungen.png`) });
  }
  finish(errors);
  await browser.close();
})();
