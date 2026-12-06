// Tab „Training“ (SPEC.md, Abschnitt 6.2): Körperkarte „Erholung“, Tage seit je Muskelgruppe,
// Aktivität der letzten Tage, Backup-Erinnerung, Training starten oder fortsetzen.
import { h, icon } from './dom.js';
import { groupCard } from './controls.js';
import { icons } from './icons.js';
import { daysSince, formatDate, todayISO } from './format.js';
import { openTrainingFlow } from './training-flow.js';
import { openActiveTraining } from './active-training.js';
import { bodyMap } from './body-map.js';
import { MUSCLE_GROUPS, groupLabel } from '../models/muscles.js';
import { getActiveSession } from '../models/sessions.js';
import { loadAnalytics, lastTrained, volumeNow } from '../models/analytics.js';
import { hardSetCount, inWindow } from '../algorithm/volume.js';

// Nur für die Anzeige: ab wie vielen Tagen eine Stufe heller wird (frisch = gedimmt, lange her = kräftig)
const RECOVERY_DAYS = [2, 4, 6, 8];

export function greeting(now = new Date()) {
  const hour = now.getHours();
  if (hour < 11) return 'Guten Morgen';
  if (hour < 18) return 'Guten Tag';
  return 'Guten Abend';
}

export function recoveryLevel(days) {
  if (days == null) return 0;
  return 1 + RECOVERY_DAYS.filter((threshold) => days >= threshold).length;
}

export function renderTraining(section) {
  const content = h('div', { class: 'stack' });
  const cta = h('button', { type: 'button', class: 'cta' });
  section.append(content, cta);

  async function refresh() {
    section.querySelector('.screen-eyebrow').textContent = greeting();
    const [analytics, active] = await Promise.all([loadAnalytics(), getActiveSession()]);
    const { muscles, groups } = lastTrained(analytics.executions);

    content.replaceChildren(...[
      backupReminder(analytics),
      active && activeCard(active),
      recoveryCard(muscles, groups),
      activityCard(analytics),
    ].filter(Boolean));

    cta.replaceChildren(icon(icons.play), active ? 'Training fortsetzen' : 'Training starten');
    cta.onclick = () => (active
      ? openActiveTraining(active, { onChanged: refresh })
      : openTrainingFlow({ onStarted: (session) => openActiveTraining(session, { onChanged: refresh }) }));
  }

  function activeCard(session) {
    return h('section', { class: 'card card-accent' },
      h('p', { class: 'eyebrow' }, 'Training läuft'),
      h('p', { class: 'card-title' }, (session.muscleGroups ?? []).map(groupLabel).join(', ')),
      h('p', { class: 'card-text' }, `Gestartet am ${formatDate(session.date)}`)
    );
  }

  // Backup-Erinnerung (SPEC 6.6): letztes Backup älter als backupReminderDays (nur wenn es Trainings gibt)
  function backupReminder({ settings, sessions }) {
    if (!sessions.length) return null;
    const days = settings.lastBackupAt ? daysSince(settings.lastBackupAt) : null;
    if (days != null && days < settings.backupReminderDays) return null;
    return h('button', { type: 'button', class: 'card reminder-card', onclick: () => { location.hash = 'settings'; } },
      h('span', { class: 'icon-chip icon-chip-warning' }, icon(icons.shield)),
      h('span', { class: 'reminder-text' },
        h('span', { class: 'card-title' }, 'Zeit für ein Backup'),
        h('span', { class: 'card-text' }, days == null ? 'Du hast noch nie ein Backup gespeichert.' : `Letztes Backup vor ${days} Tagen.`)),
      h('span', { class: 'reminder-arrow', 'aria-hidden': 'true' }, '›'));
  }

  function recoveryCard(muscles, groups) {
    const levels = new Map([...muscles].map(([id, date]) => [id, recoveryLevel(daysSince(date))]));
    return groupCard({ title: 'Erholung', meta: 'nach Tagen seit Training', className: 'recovery-card' },
      bodyMap({ levels }),
      h('div', { class: 'bm-legend' }, 'frisch trainiert', h('span', { class: 'bm-scale', 'aria-hidden': 'true' }, Array.from({ length: 6 }, () => h('span'))), 'erholt'),
      h('div', { class: 'days-chips' }, MUSCLE_GROUPS.map((group) => {
        const date = groups.get(group.id);
        const days = date ? daysSince(date) : null;
        return h('span', { class: `days-chip recovery-${recoveryLevel(days)}` },
          h('span', { class: 'days-chip-value num' }, days == null ? '–' : String(days)),
          h('span', { class: 'days-chip-label' }, group.label));
      })));
  }

  // Aktivität im Volumen-Fenster (Referenz: „Weekly Activity“)
  function activityCard(analytics) {
    const { executions, sessions, settings } = analytics;
    const today = todayISO();
    const windowDays = settings.volumeWindowDays;
    const recent = executions.filter((e) => inWindow(e.date, today, windowDays));
    const trainings = sessions.filter((s) => inWindow(s.date, today, windowDays)).length;
    const hardSets = recent.reduce((sum, e) => sum + hardSetCount(e.sets), 0);
    const volume = volumeNow(analytics, today);
    const inTarget = MUSCLE_GROUPS.filter((g) => {
      const value = volume.groups.get(g.id) ?? 0;
      return value >= settings.volumeTargetMin && value <= settings.volumeTargetMax;
    }).length;
    const tile = (iconMarkup, value, label, suffix = null) => h('div', { class: 'stat-tile' },
      h('span', { class: 'stat-tile-icon' }, icon(iconMarkup)),
      h('span', { class: 'stat-value num' }, String(value), suffix && h('small', {}, suffix)),
      h('span', { class: 'stat-label' }, label));
    return groupCard({ title: 'Deine Aktivität', meta: `letzte ${windowDays} Tage` },
      h('div', { class: 'stat-tiles' },
        tile(icons.training, trainings, trainings === 1 ? 'Training' : 'Trainings'),
        tile(icons.stats, hardSets, 'harte Sätze'),
        tile(icons.check, inTarget, 'Gruppen im Ziel', ` von ${MUSCLE_GROUPS.length}`)),
      h('p', { class: 'hint' }, `Harte Sätze = Volumen- und Intensivsätze ohne Aufwärmen. Ziel je Muskelgruppe: ${settings.volumeTargetMin}–${settings.volumeTargetMax} in ${windowDays} Tagen, Details in der Statistik.`));
  }

  refresh();
  window.addEventListener('hashchange', () => location.hash === '#training' && refresh());
}
