// Gemeinsame Helfer für die Browser-Tests (Playwright ist in der Arbeitsumgebung vorinstalliert)
const { chromium, devices } = require('playwright');

const BASE = process.env.BASE_URL || 'http://localhost:8124';
let failures = 0;

async function launch() {
  const browser = await chromium.launch();
  const context = await browser.newContext({ ...devices['iPhone 13'] });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => message.type() === 'error' && errors.push(message.text()));
  await page.goto(`${BASE}/#training`);
  await page.evaluate(() => navigator.serviceWorker.ready);
  return { browser, context, page, errors };
}

function ok(condition, message) {
  if (!condition) failures++;
  console.log(`${condition ? 'OK  ' : 'FAIL'} ${message}`);
}

// Echte Startdaten aus import/notizen.txt einspielen
async function importNotes(page) {
  await page.evaluate(async () => {
    const { buildImport, commitImport } = await import('/js/import/notes-import.js');
    const { DEFAULT_SETTINGS } = await import('/js/models/settings.js');
    const text = await (await fetch('/import/notizen.txt')).text();
    await commitImport(buildImport(text, { exercises: [], sessions: [], settings: DEFAULT_SETTINGS }));
  });
}

async function startSession(page, exerciseIds, extra = {}) {
  await page.evaluate(async ({ exerciseIds, extra }) => {
    const m = await import('/js/models/sessions.js');
    await m.startSession({ muscleGroups: ['back'], timeMode: 'normal', feeling: 'normal', illness: 'none', ...extra },
      exerciseIds.map((id) => (Array.isArray(id) ? { type: 'superset', exerciseIds: id } : { type: 'single', exerciseIds: [id] })));
  }, { exerciseIds, extra });
}

async function exerciseId(page, name) {
  return page.evaluate(async (name) => (await (await import('/js/db.js')).getAll('exercises')).find((e) => e.name === name)?.id, name);
}

async function openTraining(page) {
  await page.goto(`${BASE}/#training`);
  await page.reload();
  await page.waitForSelector('.cta');
  await page.click('.cta');
  await page.waitForSelector('.tp-page');
  await page.waitForTimeout(400);
}

// Zur Seite einer Übung wischen (Vollbild-Training), liefert den Seiten-Selektor
async function goToExercise(page, name) {
  const index = await page.$$eval('.tp-page', (pages, name) => pages.findIndex((p) => p.querySelector('.tp-name')?.textContent.split(' + ').includes(name)), name);
  if (index < 0) throw new Error(`Seite für ${name} fehlt`);
  await page.evaluate((index) => { const pager = document.querySelector('.tp-pager'); pager.scrollTo({ left: index * pager.clientWidth }); }, index);
  await page.waitForTimeout(250);
  return `.tp-page:nth-child(${index + 1})`;
}

function finish(errors) {
  ok(errors.length === 0, `Keine Fehler ${errors.length ? JSON.stringify(errors) : ''}`);
  process.exitCode = failures ? 1 : 0;
}

module.exports = { BASE, launch, ok, importNotes, startSession, exerciseId, openTraining, goToExercise, finish };
