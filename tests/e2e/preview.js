// Screenshots aller Haupt-Bildschirme in den Farbschemata (für die Design-Abstimmung)
// Aufruf: SHOTS=<Ordner> THEMES=sage,dark node tests/e2e/preview.js
const path = require('path');
const { BASE, launch, importNotes, startSession, exerciseId, openTraining, finish } = require('./helpers.js');

(async () => {
  const { browser, page, errors } = await launch();
  const dir = process.env.SHOTS || '/tmp';
  await importNotes(page);
  const lat = await exerciseId(page, 'Latziehen');
  const fly = await exerciseId(page, 'Butterfly');

  const tab = async (id, selector) => {
    await page.goto(`${BASE}/#${id}`); await page.reload();
    await page.waitForSelector(selector); await page.waitForTimeout(900);
  };

  for (const theme of (process.env.THEMES || 'sage,dark').split(',')) {
    await page.evaluate(async (theme) => {
      const { updateSettings } = await import('/js/models/settings.js');
      await updateSettings({ colorTheme: theme });
      localStorage.setItem('overload-color-theme', theme);
    }, theme);
    const shot = (name) => page.screenshot({ path: path.join(dir, `${theme}-${name}.png`) });

    await tab('training', '.cta'); await shot('start');
    await tab('history', '.session-card'); await shot('verlauf');
    await tab('exercises', '.exercise-card'); await shot('uebungen');
    await page.locator('.exercise-card', { hasText: 'Latziehen' }).first().click();
    await page.waitForSelector('.exercise-detail'); await page.waitForTimeout(500); await shot('detail');
    await page.evaluate(() => { const el = document.querySelector('.exercise-detail'); const s = el.closest('.view-body') || el.parentElement; s.scrollTo(0, 700); });
    await page.waitForTimeout(200); await shot('detail-unten');
    await tab('stats', '.screen.is-active'); await shot('statistik');
    await page.evaluate(() => window.scrollTo(0, 9999)); await page.waitForTimeout(200); await shot('statistik-unten');
    await tab('settings', '.theme-option'); await shot('einstellungen');

    await startSession(page, [lat, fly], { muscleGroups: ['back', 'chest'] });
    await openTraining(page);
    await shot('training');
    await page.evaluate(() => document.querySelector('.tp-page .tp-scroll').scrollTo(0, 9999));
    await page.waitForTimeout(150);
    await shot('training-unten');
    await page.evaluate(async () => {
      const d = await import('/js/db.js'); const m = await import('/js/models/sessions.js');
      await m.deleteSession((await d.getAll('sessions')).find((x) => x.status === 'active').id);
    });
  }
  finish(errors);
  await browser.close();
})();
