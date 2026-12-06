// Detailansicht einer Übung (SPEC.md, Abschnitt 6.4): Körperkarte aus dem Spürgefühl,
// Liniendiagramm geschätztes 1RM, Balken Leistungsindex pro Einheit, Plateau-Status, Historie aller Sätze.
import { h, icon } from './dom.js';
import { icons } from './icons.js';
import { openView } from './view.js';
import { photoUrl } from './photo.js';
import { formatDate, formatNumber } from './format.js';
import { bodyMap } from './body-map.js';
import { lineChart, barChart } from './charts.js';
import { setSummary, typeBadge } from './set-row.js';
import { openExerciseEditor } from './exercise-editor.js';
import { groupLabel, MUSCLES } from '../models/muscles.js';
import { loadAnalytics, exerciseSeries } from '../models/analytics.js';
import { plateauAction, similarExercises } from '../algorithm/plateau.js';
import { muscleShares } from '../algorithm/volume.js';
import { isLevelBased } from '../algorithm/loads.js';

const shortDate = (iso) => {
  const [, month, day] = iso.split('-');
  return `${Number(day)}.${Number(month)}.`;
};

// Hinweis-Karte zum Plateau mit Maßnahme der Stufenleiter (SPEC 7.7)
export function plateauCard(plateau, exercise, exercises) {
  if (plateau.status === 'bodyweight') {
    return h('section', { class: 'card plateau-card is-info' },
      h('p', { class: 'eyebrow' }, 'Kein Plateau'),
      h('p', { class: 'card-text' }, `Körpergewicht +${formatNumber(plateau.bodyweightGain)} kg seit ${formatDate(plateau.since)}, effektive Leistung gestiegen.`));
  }
  if (plateau.status !== 'plateau') return null;
  const action = plateauAction(plateau.step);
  const variations = plateau.step === 2 ? similarExercises(exercise, exercises) : [];
  return h('section', { class: 'card plateau-card' },
    h('p', { class: 'eyebrow' }, `Plateau · Stufe ${plateau.step} von 3`),
    h('p', { class: 'card-title' }, action.label),
    h('p', { class: 'card-text' }, plateau.step === 2
      ? (variations.length ? `Zum Beispiel: ${variations.map((e) => e.name).join(' oder ')}.` : 'Lege eine ähnliche Übung derselben Muskelgruppe an.')
      : 'Wird beim nächsten Training automatisch im Vorschlag berücksichtigt.'),
    h('p', { class: 'hint' }, `Seit ${formatDate(plateau.since)} kein Fortschritt über ${plateau.step + 2} vergleichbare Einheiten. Nur ein Vorschlag.`));
}

export async function openExerciseDetail(exercise, { onChanged } = {}) {
  const analytics = await loadAnalytics();
  const series = exerciseSeries(analytics, exercise.id);
  const effective = series.exercise ?? exercise;
  const ordinal = effective.type === 'time' || isLevelBased(effective) || effective.type === 'band' || effective.type === 'level';
  const url = photoUrl(exercise.photo);

  const levels = new Map([...muscleShares(exercise, MUSCLES)].map(([id, share]) => {
    const rating = exercise.feel?.find((f) => f.muscleId === id)?.rating;
    return [id, rating ?? (share >= 1 ? 4 : 2)];
  }));

  const recent = series.points.slice(-10);
  const lineCard = !ordinal && h('section', { class: 'card' },
    h('div', { class: 'card-header' },
      h('h2', { class: 'card-title' }, 'Geschätztes 1RM'),
      h('span', { class: 'meta' }, 'kg, bester Satz je Einheit')),
    lineChart(recent.map((p) => ({ label: shortDate(p.date), value: p.value })), { format: (v) => `${formatNumber(Math.round(v * 2) / 2)} kg` }));

  const barCard = h('section', { class: 'card' },
    h('div', { class: 'card-header' },
      h('h2', { class: 'card-title' }, 'Leistungsindex'),
      h('span', { class: 'meta' }, '100 = erste Einheit')),
    barChart(recent.map((p) => ({ label: shortDate(p.date), value: p.index })), {
      format: (v) => `${Math.round(v)}`,
      baseline: Math.max(0, Math.min(...recent.map((p) => p.index ?? 100), 100) - 10),
    }));

  const history = [...series.all].reverse().slice(0, 30).map((execution) => h('div', { class: 'history-row' },
    h('div', { class: 'history-row-head' },
      h('span', { class: 'history-date' }, formatDate(execution.date)),
      h('span', { class: 'meta' }, [
        execution.entry.stationId ? analytics.stationById.get(execution.entry.stationId)?.name : null,
        execution.entry.groupType === 'superset' ? 'Superset' : execution.entry.groupType === 'complex' ? 'Komplex' : null,
      ].filter(Boolean).join(' · '))),
    h('div', { class: 'history-sets' }, execution.sets.map((set) => h('span', { class: `history-set${set.dropFrom ? ' is-drop' : ''}` },
      typeBadge(set), h('span', { class: 'num' }, setSummary(set, execution.exercise)), set.rir != null && h('small', {}, ` RIR ${set.rir}`)))),
    execution.entry.note && h('p', { class: 'hint' }, execution.entry.note)));

  let close;
  const edit = () => {
    close();
    openExerciseEditor(exercise, { onSaved: onChanged });
  };

  close = openView({
    title: exercise.name,
    content: h('div', { class: 'form exercise-detail' },
      h('header', { class: `tp-hero${url ? ' has-photo' : ''}`, style: url ? `background-image: url("${url}")` : null },
        h('div', { class: 'tp-hero-top' }, h('span', { class: 'chip tp-badge' }, `${series.all.length} ${series.all.length === 1 ? 'Einheit' : 'Einheiten'}`), h('span')),
        h('div', { class: 'tp-hero-text' },
          h('h2', { class: 'tp-name' }, exercise.name),
          h('p', { class: 'tp-meta' }, [exercise.useStations ? null : exercise.location, groupLabel(exercise.muscleGroup), exercise.backPlus ? 'Rücken-Plus' : null].filter(Boolean).join(' · ')))),
      plateauCard(series.plateau, effective, analytics.exercises),
      h('section', { class: 'card' },
        h('div', { class: 'card-header' }, h('h2', { class: 'card-title' }, 'Wo spürst du es?')),
        bodyMap({ levels }),
        !exercise.feel?.length && h('p', { class: 'hint' }, 'Noch nicht bewertet – angezeigt wird die ganze Muskelgruppe. Unter „Bearbeiten“ antippen.')),
      series.points.length ? lineCard : null,
      series.points.length ? barCard : h('section', { class: 'card placeholder' },
        h('div', { class: 'placeholder-icon' }, icon(icons.stats)),
        h('p', { class: 'card-title' }, 'Noch keine Verläufe'),
        h('p', { class: 'card-text' }, 'Nach dem ersten Training mit dieser Übung erscheinen hier die Diagramme.')),
      series.all.length > 0 && h('section', { class: 'card' },
        h('div', { class: 'card-header' }, h('h2', { class: 'card-title' }, 'Historie'), h('span', { class: 'meta' }, `${series.all.length} ${series.all.length === 1 ? 'Einheit' : 'Einheiten'}`)),
        h('div', { class: 'history-list' }, history))),
    footer: h('button', { type: 'button', class: 'btn btn-primary btn-block', onclick: edit }, 'Bearbeiten'),
  });
}
