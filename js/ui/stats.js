// Tab „Statistik“ (SPEC.md, Abschnitt 6.5): Heatmap der Sätze je Feinmuskel, Volumen je Muskelgruppe
// gegen den Zielbereich, Plateau-Liste, Körpergewicht-Verlauf und Trainingsfrequenz.
import { h, icon } from './dom.js';
import { icons } from './icons.js';
import { openSheet } from './sheet.js';
import { toast } from './toast.js';
import { formatDate, formatNumber, parseDecimal, todayISO } from './format.js';
import { bodyMap } from './body-map.js';
import { lineChart, barChart, rangeBars } from './charts.js';
import { openExerciseDetail } from './exercise-detail.js';
import { MUSCLE_GROUPS } from '../models/muscles.js';
import { addBodyweight } from '../models/bodyweight.js';
import { loadAnalytics, volumeNow, frequency, plateauList } from '../models/analytics.js';
import { heatLevel, volumeStatus } from '../algorithm/volume.js';
import { plateauAction } from '../algorithm/plateau.js';

const shortDate = (iso) => {
  const [, month, day] = iso.split('-');
  return `${Number(day)}.${Number(month)}.`;
};

const oneDecimal = (value) => formatNumber(Math.round(value * 10) / 10);

export function renderStats(section) {
  const content = h('div', { class: 'stack' });
  section.append(content);

  async function refresh() {
    const analytics = await loadAnalytics();
    content.replaceChildren(
      heatCard(analytics),
      volumeCard(analytics),
      plateauCard(analytics),
      bodyweightCard(analytics),
      frequencyCard(analytics),
    );
  }

  const header = (title, meta) => h('div', { class: 'card-header' },
    h('h2', { class: 'card-title' }, title),
    meta && h('span', { class: 'meta' }, meta));

  function heatCard(analytics) {
    const { settings } = analytics;
    const volume = volumeNow(analytics);
    const levels = new Map([...volume.muscles].map(([id, value]) => [id, heatLevel(value, settings.volumeTargetMax)]));
    return h('section', { class: 'card' },
      header('Trainiert', `letzte ${settings.volumeWindowDays} Tage`),
      bodyMap({ levels }),
      h('div', { class: 'bm-legend' }, 'wenig', h('span', { class: 'bm-scale', 'aria-hidden': 'true' }, Array.from({ length: 6 }, () => h('span'))), `${settings.volumeTargetMax}+ Sätze`),
      !volume.muscles.size && h('p', { class: 'hint' }, `In den letzten ${settings.volumeWindowDays} Tagen noch keine harten Sätze.`));
  }

  function volumeCard(analytics) {
    const { settings } = analytics;
    const volume = volumeNow(analytics);
    const rows = MUSCLE_GROUPS.map((group) => {
      const value = volume.groups.get(group.id) ?? 0;
      return { label: group.label, value, status: volumeStatus(value, settings) };
    });
    return h('section', { class: 'card' },
      header('Volumen je Muskelgruppe', 'harte Sätze'),
      rangeBars(rows, { min: settings.volumeTargetMin, max: settings.volumeTargetMax, format: oneDecimal }),
      h('p', { class: 'hint' }, `Helles Feld = Ziel ${settings.volumeTargetMin}–${settings.volumeTargetMax} Sätze in ${settings.volumeWindowDays} Tagen. Sätze, die mehrere Muskeln treffen, zählen anteilig.`));
  }

  function plateauCard(analytics) {
    const list = plateauList(analytics);
    return h('section', { class: 'card' },
      header('Plateaus', list.length ? `${list.length}` : null),
      list.length
        ? h('div', { class: 'plateau-list' }, list.map((item) => h('button', {
          type: 'button',
          class: 'plateau-row',
          onclick: () => openExerciseDetail(item.exercise, { onChanged: refresh }),
        },
        h('span', { class: `plateau-step${item.plateau.status === 'bodyweight' ? ' is-info' : ''} num` },
          item.plateau.status === 'bodyweight' ? 'KG' : String(item.plateau.step)),
        h('span', { class: 'plateau-text' },
          h('span', { class: 'plateau-name' }, item.exercise.name),
          h('span', { class: 'meta' }, item.plateau.status === 'bodyweight'
            ? `Körpergewicht +${oneDecimal(item.plateau.bodyweightGain)} kg, kein Plateau`
            : plateauAction(item.plateau.step).label)),
        h('span', { class: 'reminder-arrow', 'aria-hidden': 'true' }, '›'))))
        : h('p', { class: 'card-text' }, 'Kein Plateau – bei allen Übungen geht es voran oder es gibt noch zu wenige Einheiten.'));
  }

  function bodyweightCard(analytics) {
    const entries = analytics.bodyweights.slice(-12);
    const latest = entries.at(-1);
    return h('section', { class: 'card' },
      header('Körpergewicht', latest ? `zuletzt ${formatDate(latest.date)}` : null),
      entries.length
        ? lineChart(entries.map((e) => ({ label: shortDate(e.date), value: e.kg })), { format: (v) => `${oneDecimal(v)} kg` })
        : h('p', { class: 'card-text' }, 'Noch kein Eintrag.'),
      h('button', { type: 'button', class: 'btn btn-secondary btn-block', onclick: () => bodyweightSheet(latest) }, icon(icons.plus), 'Gewicht eintragen'));
  }

  function bodyweightSheet(latest) {
    const input = h('input', {
      class: 'stepper-input num', type: 'text', inputMode: 'decimal',
      value: latest ? formatNumber(latest.kg) : '', placeholder: '0,0', 'aria-label': 'Körpergewicht in kg',
    });
    const dateInput = h('input', { class: 'field', type: 'date', value: todayISO(), max: todayISO(), 'aria-label': 'Datum' });
    const step = (direction) => {
      const current = parseDecimal(input.value) ?? latest?.kg ?? 75;
      input.value = formatNumber(Math.max(0, Math.round((current + direction * 0.1) * 10) / 10));
    };
    openSheet({
      title: 'Gewicht eintragen',
      content: h('div', { class: 'form' },
        h('div', { class: 'stepper' },
          h('button', { type: 'button', class: 'stepper-btn', 'aria-label': 'Weniger', onclick: () => step(-1) }, icon(icons.minus)),
          h('label', { class: 'stepper-value' }, input, h('span', { class: 'stepper-unit' }, 'kg')),
          h('button', { type: 'button', class: 'stepper-btn', 'aria-label': 'Mehr', onclick: () => step(1) }, icon(icons.plus))),
        dateInput),
      actions: [{
        label: 'Speichern',
        variant: 'primary',
        onClick: async () => {
          const kg = parseDecimal(input.value);
          if (kg == null || kg < 20 || kg > 300) {
            toast('Bitte ein Gewicht zwischen 20 und 300 kg eingeben.', { variant: 'danger' });
            return false;
          }
          await addBodyweight({ date: dateInput.value || todayISO(), kg });
          toast(`${formatNumber(kg)} kg eingetragen`, { variant: 'success' });
          refresh();
          return true;
        },
      }],
    });
  }

  function frequencyCard(analytics) {
    const { settings, sessions } = analytics;
    const windows = frequency(sessions, settings.volumeWindowDays, 6);
    return h('section', { class: 'card' },
      header('Trainingsfrequenz', `je ${settings.volumeWindowDays} Tage`),
      barChart(windows.map((w) => ({ label: shortDate(w.end), value: w.value })), { format: (v) => `${v}×` }),
      h('p', { class: 'hint' }, 'Jeder Balken zeigt die Trainings in den Tagen bis zum genannten Datum.'));
  }

  refresh();
  window.addEventListener('hashchange', () => location.hash === '#stats' && refresh());
}
