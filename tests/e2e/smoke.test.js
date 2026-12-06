// Rundum-Test der wichtigsten Abläufe: Körpergewicht, Backup, Übung anlegen, Training planen und
// erfassen (Superset, Drop, Timer), Abschluss, Verlauf, Schwellenwerte, Offline-Start
const path = require('path');
const os = require('os');
const { BASE, launch, ok, importNotes, goToExercise, finish } = require('./helpers.js');

(async () => {
  const { browser, context, page, errors } = await launch();
  const dump = () => page.evaluate(async () => {
    const d = await import('/js/db.js');
    const [ex, se, en, st, bw] = await Promise.all(['exercises', 'sessions', 'entries', 'sets', 'bodyweight'].map((s) => d.getAll(s)));
    return { ex: ex.length, se: se.length, en: en.length, st: st.length, bw: bw.length, photos: ex.filter((e) => e.photo instanceof Blob).length };
  });

  // Körpergewicht
  await page.goto(`${BASE}/#settings`);
  await page.waitForSelector('.stepper-input');
  await page.fill('.stepper-input', '82,5');
  await page.click('#screen-settings button.btn-primary:text-is("Eintragen")');
  await page.waitForSelector('.card .list-row');
  ok((await page.textContent('.value-lg')).includes('82,5'), 'Körpergewicht eingetragen');

  // Übung anlegen mit Foto
  await page.goto(`${BASE}/#exercises`);
  await page.waitForSelector('#screen-exercises .fab');
  await page.click('#screen-exercises .fab');
  await page.waitForSelector('.view.is-open');
  await page.fill('.view input[placeholder="z. B. Latziehen"]', 'Rudern frei');
  await page.click('.view .pill:has-text("Rücken")');
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('.photo-picker')]);
  await chooser.setFiles(path.join(__dirname, 'photo.jpg'));
  await page.waitForSelector('.photo-picker-preview.has-photo');
  await page.click('.view .view-footer .btn-primary');
  await page.waitForSelector('.exercise-card:has-text("Rudern frei")');
  ok(true, 'Übung mit Foto angelegt');

  // Echte Startdaten, dann Training über den Ablauf planen
  await importNotes(page);
  await page.goto(`${BASE}/#training`);
  await page.reload();
  await page.waitForSelector('.cta');
  await page.click('.cta');
  await page.click('.view .pill:has-text("Rücken")');
  await page.click('.view .pill:has-text("Hüfte")');
  await page.click('.view .pill:has-text("Beine")');
  await page.click('.view-footer .btn-primary');
  await page.click('.pick-card[aria-label="Latziehen · Phoenix"]');
  await page.click('.pick-card[aria-label="Side Squat"]');
  await page.click('.pick-card[aria-label="Sissy Squat"]');
  await page.click('.view-footer .btn-primary');
  await page.waitForSelector('.plan-link');
  await page.click('.plan-link >> nth=1');
  ok((await page.$$('.plan-group')).length === 1, 'Superset in der Planung');
  await page.waitForFunction(() => [...document.querySelectorAll('.plan-reason')].every((e) => e.textContent));
  await page.click('.view-footer .btn-primary');
  await page.waitForSelector('.tp-page');
  await page.waitForTimeout(400);
  ok((await page.$$eval('.tp-badge', (els) => els.filter((e) => e.textContent.startsWith('Superset')).length)) === 2, 'Training mit Superset gestartet (eine Seite je Übung)');

  // Latziehen: Satz mit 2 Taps, Drop, Timer
  const lat = await goToExercise(page, 'Latziehen');
  await page.click(`${lat} .tp-editor .rir-chip:has-text("2")`);
  await page.click(`${lat} .tp-check`);
  await page.waitForTimeout(200);
  ok(await page.isVisible('.rest-timer'), 'Pausentimer läuft');
  await page.click('.rest-skip');
  await page.click(`${lat} .tp-check`);
  await page.waitForTimeout(200);
  await page.click('.rest-skip');
  await page.click(`${lat} .tp-chip >> nth=1`);
  await page.click(`${lat} .drop-btn`);
  const dropTitle = await page.waitForSelector(`${lat} .tp-editor .set-title:text-is("Drop")`, { timeout: 3000 }).then(() => 'Drop').catch(() => 'fehlt');
  ok(dropTitle === 'Drop', 'Drop angelegt und ausgewählt ' + dropTitle);
  await page.click(`${lat} .tp-check`);
  await page.waitForTimeout(200);
  ok(await page.isHidden('.rest-timer'), 'Drop ohne Pause');

  // Superset: Fokus springt, Pause nach der Runde
  const side = await goToExercise(page, 'Side Squat');
  await page.click(`${side} .tp-chip >> nth=0`);
  await page.click(`${side} .tp-check`);
  await page.waitForTimeout(700);
  const shown = await page.evaluate(() => {
    const pager = document.querySelector('.tp-pager');
    return document.querySelectorAll('.tp-page')[Math.round(pager.scrollLeft / pager.clientWidth)].querySelector('.tp-name').textContent;
  });
  ok(shown === 'Sissy Squat', 'Superset: wischt automatisch zur zweiten Übung');
  const sissy = await goToExercise(page, 'Sissy Squat');
  await page.click(`${sissy} .tp-check`);
  await page.waitForTimeout(200);
  ok(await page.isVisible('.rest-timer'), 'Superset: Pause nach der Runde');

  // Abschluss und Verlauf
  await page.click('.view-action');
  await page.waitForSelector('.finish-total');
  await page.fill('.view:last-of-type textarea', 'Rundum-Test');
  await page.click('.view:last-of-type .view-footer .btn-primary');
  await page.waitForFunction(() => document.querySelector('.cta')?.textContent.includes('starten'));
  await page.waitForFunction(() => !document.querySelector('.view'));
  await page.goto(`${BASE}/#history`);
  await page.waitForSelector('.session-card');
  ok((await page.$$('.session-card')).length === 5, 'Verlauf: 4 importierte + 1 neues Training');
  await page.click('.session-card >> nth=0');
  await page.waitForSelector('.detail-unit');
  const detail = await page.textContent('.view .active');
  ok(detail.includes('Rundum-Test') && detail.includes('Superset'), 'Detailansicht mit Notiz und Superset');
  await page.click('.view-back');
  await page.waitForTimeout(300);

  // Backup: exportieren, Datenbank leeren, importieren
  const before = await dump();
  await page.goto(`${BASE}/#settings`);
  await page.waitForSelector('text=Backup erstellen');
  await page.click('text=Backup erstellen');
  await page.waitForSelector('text=/Datei sichern/');
  const [download] = await Promise.all([page.waitForEvent('download'), page.click('text=/Datei sichern/')]);
  const file = path.join(os.tmpdir(), `overload-smoke-${Date.now()}.json`);
  await download.saveAs(file);
  await page.evaluate(async () => {
    const d = await import('/js/db.js');
    await d.writeAll({}, { replace: true });
  });
  await page.reload();
  await page.waitForSelector('text=Backup importieren');
  ok((await dump()).ex === 0, 'Datenbank geleert');
  const [chooser2] = await Promise.all([page.waitForEvent('filechooser'), page.click('text=Backup importieren')]);
  await chooser2.setFiles(file);
  await page.waitForSelector('.sheet-overlay.is-open');
  await page.click('.sheet .btn-danger:has-text("Ersetzen")');
  await page.waitForTimeout(800);
  const after = await dump();
  ok(JSON.stringify(before) === JSON.stringify(after) && after.photos >= 1, `Backup stellt alles inkl. Fotos wieder her ${JSON.stringify(after)}`);

  // CSV-Export aller Sätze
  await page.click('.csv-export');
  await page.waitForSelector('.csv-export:has-text("CSV sichern")');
  const [csvDownload] = await Promise.all([page.waitForEvent("download"), page.click(".csv-export")]);
  const csvText = require('fs').readFileSync(await csvDownload.path(), "utf8");
  ok(csvDownload.suggestedFilename().endsWith(".csv") && csvText.startsWith('\uFEFFDatum;Übung;') && csvText.split('\r\n').length > 10, 'CSV-Export mit allen Sätzen');

  // Schwellenwert ändern
  await page.click('.threshold-open');
  await page.waitForSelector('.threshold-row');
  await page.click('.threshold-row:has(.threshold-label:text-is("Anzahl Intensivsätze")) [aria-label="Anzahl Intensivsätze mehr"]');
  await page.waitForTimeout(200);
  ok((await page.evaluate(async () => (await import('/js/models/settings.js')).getSettings())).intenseSets === 4, 'Schwellenwert gespeichert');
  await page.click('.view-back');
  await page.waitForTimeout(300);

  // Offline
  await context.setOffline(true);
  await page.reload();
  await page.waitForSelector('.threshold-open');
  ok(true, 'Offline-Start');
  ok(!(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)), 'Kein seitliches Scrollen');
  finish(errors);
  await browser.close();
})();
