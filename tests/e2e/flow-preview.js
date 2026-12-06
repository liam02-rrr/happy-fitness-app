// Screenshots vom Ablauf „Training starten“: Auswahl mit Vorschlägen und Planung mit Dauer
// Aufruf: SHOTS=<Ordner> node tests/e2e/flow-preview.js
const path = require('path');
const { BASE, launch, importNotes, finish } = require('./helpers.js');

(async () => {
  const { browser, page, errors } = await launch();
  const shot = (name) => page.screenshot({ path: path.join(process.env.SHOTS || '/tmp', `${name}.png`) });
  await importNotes(page);
  await page.goto(`${BASE}/#training`); await page.reload(); await page.waitForSelector('.cta');
  await page.click('.cta');
  await page.click('.view .segment:has-text("Lang")');
  for (const group of ['Brust', 'Schultern', 'Arme']) await page.click(`.view .pill:has-text("${group}")`);
  await page.click('.view-footer .btn-primary');
  await page.waitForSelector('.pick-card');
  await page.waitForTimeout(300);
  await shot('flow-auswahl');
  const cards = await page.$$('.pick-grid >> nth=0 >> .pick-card');
  for (const card of cards.slice(0, 7)) await card.click();
  await page.evaluate(() => document.querySelector('.view-body').scrollTo(0, 99999));
  await page.waitForTimeout(200);
  await shot('flow-auswahl-unten');
  await page.click('.view-footer .btn-primary');
  await page.waitForSelector('.duration-card');
  await page.waitForTimeout(800);
  await shot('flow-planung');
  finish(errors);
  await browser.close();
})();
