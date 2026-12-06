// Übungsauswahl nach Bewegungsmuster: Vorauswahl, Tauschen, Hinweis „fehlt noch“, Übungsliste nach Muster
// Aufruf: node tests/e2e/pattern.test.js (Screenshots mit SHOTS=<Ordner>)
const path = require('path');
const { BASE, launch, ok, importNotes, finish } = require('./helpers.js');

const PATTERN_BY_NAME = {
  'Hammer Curls sitzend': 'arms_biceps',
  'Hang in Klimmzugschlaufen': 'back_hang',
  Klimmzugmaschine: 'back_vertical',
  Latziehen: 'back_vertical',
  Butterfly: 'chest_fly',
  'Dips mit Band': 'chest_dips',
  Liegestütz: 'chest_press_flat',
  'Liegestütz an Ringen': 'chest_press_flat',
  'Back Extension (Fokus Beinbeuger)': 'legs_hinge',
  'Bulgarian Split Squat mit Hüftrotation': 'legs_single',
  'Leg Extension': 'legs_quad_iso',
  'Sissy Squat': 'legs_quad_iso',
  'Walking Squat': 'legs_squat',
  'Face Pulls': 'shoulder_rear',
  'Front Raise Kabel': 'shoulder_front',
  'KB Halo': 'shoulder_special',
  'KB Schulterdrücken': 'shoulder_press',
};

(async () => {
  const { browser, page, errors } = await launch();
  const shot = (name) => process.env.SHOTS && page.screenshot({ path: path.join(process.env.SHOTS, `${name}.png`) });
  await importNotes(page);
  await page.evaluate(async (map) => {
    const { listExercises, saveExercise } = await import('/js/models/exercises.js');
    for (const exercise of await listExercises()) {
      if (map[exercise.name]) await saveExercise({ ...exercise, pattern: map[exercise.name] });
    }
  }, PATTERN_BY_NAME);

  await page.goto(`${BASE}/#training`); await page.reload(); await page.waitForSelector('.cta');
  await page.click('.cta');
  for (const group of ['Rücken', 'Beine', 'Waden']) await page.click(`.view .pill:has-text("${group}")`);
  await page.click('.view-footer .btn-primary');
  await page.waitForSelector('.pattern-group');
  await page.waitForTimeout(300);
  await shot('muster-auswahl');

  const selected = await page.$$eval('.pick-card.is-selected', (els) => els.map((e) => e.getAttribute('aria-label')));
  ok(selected.length >= 4, `Vorauswahl je Grundmuster (${selected.join(', ')})`);
  ok(await page.isVisible('.pattern-empty'), 'Waden: noch keine Übung');

  // Vorauswahl tauschen: andere Übung im Muster „Ziehen von oben“ antippen
  const vertical = page.locator('.pattern-pick:has(.pattern-pick-title:text-is("Ziehen von oben")) .pick-card');
  const before = await vertical.evaluateAll((els) => els.map((e) => e.classList.contains('is-selected')));
  await vertical.nth(before.indexOf(false)).click();
  const after = await vertical.evaluateAll((els) => els.filter((e) => e.classList.contains('is-selected')).length);
  ok(after === 1, 'Tippen tauscht die Vorauswahl im selben Muster');

  // Grundmuster abwählen → Hinweis „fehlt noch“
  await page.locator('.pattern-pick:has(.pattern-pick-title:text-is("Hüftbeuge")) .pick-card.is-selected').click();
  const hint = await page.textContent('.pattern-missing-summary');
  ok(hint.includes('Beine: Hüftbeuge fehlt noch'), `Hinweis: ${hint}`);
  await page.waitForTimeout(200);
  await shot('muster-auswahl-fehlt');

  await page.goto(`${BASE}/#exercises`); await page.reload(); await page.waitForSelector('.exercise-card');
  await page.click('#screen-exercises .pill:has-text("Rücken")');
  await page.waitForSelector('.pattern-section');
  await page.waitForTimeout(300);
  await shot('muster-uebungen');
  finish(errors);
  await browser.close();
})();
