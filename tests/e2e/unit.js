// Führt tests/tests.html im Browser aus und gibt das Ergebnis aus
const { chromium } = require('playwright');
const { BASE } = require('./helpers.js');

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  await page.goto(`${BASE}/tests/tests.html`);
  await page.waitForFunction(() => !document.getElementById('summary').textContent.includes('Läuft'));
  console.log(await page.textContent('#summary'));
  const failed = await page.$$eval('li.fail', (items) => items.map((item) => item.textContent));
  failed.forEach((text) => console.log('FAIL', text));
  process.exitCode = failed.length ? 1 : 0;
  await browser.close();
})();
