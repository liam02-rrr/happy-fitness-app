// Tab „Übungen“ (SPEC.md, Abschnitt 6.4): Kraft | Mobility | Geräte, Muskelgruppen-Filter, Suche, Foto-Karten
import { h, icon } from './dom.js';
import { icons } from './icons.js';
import { segmented, pills } from './controls.js';
import { photoUrl } from './photo.js';
import { daysAgoLabel } from './format.js';
import { openExerciseEditor } from './exercise-editor.js';
import { openExerciseDetail } from './exercise-detail.js';
import { bodyMap } from './body-map.js';
import { loadAnalytics, exerciseSeries } from '../models/analytics.js';
import { muscleShares } from '../algorithm/volume.js';
import { CATEGORIES, listExercises } from '../models/exercises.js';
import { MUSCLE_GROUPS, MUSCLES, groupLabel } from '../models/muscles.js';
import { lastDoneByExercise } from '../models/sessions.js';
import { EQUIPMENT_KINDS, listEquipment } from '../models/equipment.js';
import { openEquipmentEditor, recordingSummary } from './equipment-editor.js';
import { openSheet } from './sheet.js';
import { getSettings } from '../models/settings.js';
import { patternsForGroup, patternOf } from '../models/patterns.js';

const ALL = 'all';

export function renderExercises(section) {
  const state = { category: 'strength', group: ALL, query: '', showArchived: false };
  let exercises = [];
  let equipment = [];
  let lastDone = new Map();
  let trends = new Map();
  let settings = null;
  const EQUIPMENT = 'equipment';

  const list = h('div', { class: 'exercise-list' });
  const archivedToggle = h('button', { type: 'button', class: 'btn btn-ghost btn-block' });

  const searchInput = h('input', {
    class: 'search-input',
    type: 'search',
    placeholder: 'Übung suchen',
    'aria-label': 'Übung suchen',
    oninput: () => {
      state.query = searchInput.value.trim().toLowerCase();
      renderList();
    },
  });

  const groupPills = pills([{ id: ALL, label: 'Alle' }, ...MUSCLE_GROUPS], state.group, (group) => {
    state.group = group;
    renderList();
  }, { scroll: true });
  const filters = h('div', { class: 'stack-sm filters' },
    segmented([...CATEGORIES, { id: EQUIPMENT, label: 'Geräte' }], state.category, (category) => {
      state.category = category;
      renderList();
    }),
    groupPills,
    h('label', { class: 'search' }, icon(icons.search), searchInput)
  );

  const openEditor = (exercise) => openExerciseEditor(exercise, {
    defaults: { category: state.category, muscleGroup: state.group === ALL ? 'chest' : state.group },
    onSaved: refresh,
  });

  const addButton = h('button', {
    type: 'button',
    class: 'fab',
    onclick: () => {
      if (state.category !== EQUIPMENT) return openEditor(null);
      openSheet({
        title: 'Neues Gerät',
        actions: EQUIPMENT_KINDS.map((kind) => ({
          label: `${kind.one} (${kind.hint})`,
          onClick: () => { setTimeout(() => openEquipmentEditor(null, { kind: kind.id, onSaved: refresh }), 0); },
        })),
      });
    },
  }, icon(icons.plus), h('span', { class: 'fab-label' }, 'Neue Übung'));

  archivedToggle.addEventListener('click', () => {
    state.showArchived = !state.showArchived;
    renderList();
  });

  function card(exercise) {
    const url = photoUrl(exercise.photo);
    const last = lastDone.get(exercise.id);
    return h('button', {
      type: 'button',
      class: `exercise-card${url ? ' has-photo' : ''}${exercise.archived ? ' is-archived' : ''}`,
      style: url ? `background-image: url("${url}")` : null,
      onclick: () => openExerciseDetail(exercise, { onChanged: refresh }),
    },
      h('span', { class: `chip${last ? '' : ' chip-new'}` }, last ? daysAgoLabel(last) : 'Neu', trendMark(trends.get(exercise.id))),
      exercise.category === 'strength' && miniMap(exercise),
      exercise.archived && h('span', { class: 'chip chip-archived' }, 'Archiviert'),
      !url && exercise.category !== 'strength' && h('span', { class: 'exercise-card-initial', 'aria-hidden': 'true' }, exercise.name.charAt(0).toUpperCase()),
      h('span', { class: 'exercise-card-text' },
        h('span', { class: 'exercise-card-name' }, exercise.name),
        h('span', { class: 'exercise-card-meta' }, [exercise.useStations ? 'Station wählbar' : exercise.location, exercise.useGrips ? 'Griff wählbar' : null, groupLabel(exercise.muscleGroup)].filter(Boolean).join(' · '))
      )
    );
  }

  // Kleiner Trendpfeil: letzter Bestwert gegenüber dem davor
  function trendMark(trend) {
    if (trend == null) return null;
    const [symbol, name] = trend > 0 ? ['▲', 'up'] : trend < 0 ? ['▼', 'down'] : ['●', 'same'];
    return h('span', { class: `trend trend-${name}`, 'aria-label': { up: 'Trend steigend', down: 'Trend fallend', same: 'Trend gleich' }[name] }, ` ${symbol}`);
  }

  // Muskelanzeige: Mini-Körperkarte aus dem Spürgefühl
  function miniMap(exercise) {
    const levels = new Map([...muscleShares(exercise, MUSCLES)].map(([id, share]) => [id, share >= 1 ? 4 : 2]));
    const el = bodyMap({ levels, size: 'sm', captions: false });
    el.classList.add('exercise-card-map');
    return el;
  }

  // Für welche Übungen ein Gerät eingetragen ist (gleiche Namen wie „Phoenix“ unterscheiden)
  function usedBy(item) {
    const names = exercises
      .filter((exercise) => !exercise.archived && ((item.kind === 'grip' ? exercise.gripIds : exercise.stationIds) ?? []).includes(item.id))
      .map((exercise) => exercise.name)
      .sort((a, b) => a.localeCompare(b, 'de'));
    return names.length ? names.join(', ') : null;
  }

  // Geräte-Sammlung: Stationen und Griffe
  function renderEquipment() {
    const query = state.query;
    const visible = equipment
      .filter((item) => (state.showArchived || !item.archived) && (!query || item.name.toLowerCase().includes(query)))
      .sort((a, b) => a.name.localeCompare(b.name, 'de'));
    const sections = EQUIPMENT_KINDS.map((kind) => {
      const items = visible.filter((item) => item.kind === kind.id);
      return h('section', { class: 'stack-sm' },
        h('h2', { class: 'month-title' }, kind.label),
        items.length
          ? items.map((item) => {
            const url = photoUrl(item.photo);
            return h('button', { type: 'button', class: `variant-card${item.archived ? ' is-archived' : ''}`, onclick: () => openEquipmentEditor(item, { onSaved: refresh }) },
              h('span', { class: 'variant-thumb', style: url ? `background-image: url("${url}")` : null }, url ? null : item.name.charAt(0).toUpperCase()),
              h('span', { class: 'variant-text' },
                h('span', { class: 'variant-name' }, item.name),
                h('span', { class: 'variant-summary' }, [usedBy(item), kind.id === 'station' ? recordingSummary(item) : null, item.archived ? 'archiviert' : null, item.setupNotes].filter(Boolean).join(' · '))),
              h('span', { class: 'variant-recording-action' }, '›'));
          })
          : h('p', { class: 'hint' }, `Noch keine ${kind.label}. ${kind.hint}.`));
    });
    list.replaceChildren(...sections);
    const archivedCount = equipment.filter((item) => item.archived).length;
    archivedToggle.hidden = archivedCount === 0;
    archivedToggle.textContent = state.showArchived ? 'Archivierte ausblenden' : `Archivierte anzeigen (${archivedCount})`;
  }

  function renderList() {
    const isEquipment = state.category === EQUIPMENT;
    groupPills.hidden = isEquipment;
    searchInput.placeholder = isEquipment ? 'Gerät suchen' : 'Übung suchen';
    addButton.querySelector('.fab-label').textContent = isEquipment ? 'Neues Gerät' : 'Neue Übung';
    if (isEquipment) return renderEquipment();
    const matches = (exercise) =>
      exercise.category === state.category &&
      (state.group === ALL || exercise.muscleGroup === state.group) &&
      (!state.query || `${exercise.name} ${exercise.location ?? ''}`.toLowerCase().includes(state.query));

    const visible = exercises.filter((exercise) => matches(exercise) && (state.showArchived || !exercise.archived));
    const archivedCount = exercises.filter((exercise) => matches(exercise) && exercise.archived).length;

    // Zuletzt trainierte zuerst, nie trainierte alphabetisch dahinter
    visible.sort((a, b) => {
      const [la, lb] = [lastDone.get(a.id), lastDone.get(b.id)];
      if (la && lb) return lb.localeCompare(la);
      if (la || lb) return la ? -1 : 1;
      return a.name.localeCompare(b.name, 'de');
    });

    // Mit Gruppenfilter: nach Bewegungsmuster gegliedert
    if (visible.length && state.group !== ALL && state.category === 'strength' && settings) {
      const sections = [...patternsForGroup(state.group, settings), { id: null, label: 'Ohne Muster' }].map((pattern) => {
        const items = visible.filter((exercise) => (patternOf(exercise, settings)?.id ?? null) === pattern.id);
        return items.length ? h('section', { class: 'pattern-section' },
          h('div', { class: 'group-label' }, h('h2', { class: 'group-title' }, pattern.label), h('span', { class: 'group-meta' }, String(items.length))),
          h('div', { class: 'exercise-list' }, items.map(card))) : null;
      }).filter(Boolean);
      list.replaceChildren(...sections);
    } else {
      list.replaceChildren(...(visible.length ? visible.map(card) : [emptyState()]));
    }
    archivedToggle.hidden = archivedCount === 0;
    archivedToggle.textContent = state.showArchived ? 'Archivierte ausblenden' : `Archivierte anzeigen (${archivedCount})`;
  }

  function emptyState() {
    const filtered = state.query || state.group !== ALL;
    return h('div', { class: 'card placeholder' },
      h('div', { class: 'placeholder-icon' }, icon(icons.exercises)),
      h('p', { class: 'card-title' }, filtered ? 'Nichts gefunden' : 'Noch keine Übungen'),
      h('p', { class: 'card-text' }, filtered ? 'Ändere den Filter oder die Suche.' : 'Lege deine erste Übung über „Neue Übung“ an.')
    );
  }

  async function refresh() {
    [exercises, lastDone, equipment, settings] = await Promise.all([listExercises(), lastDoneByExercise(), listEquipment(), getSettings()]);
    renderList();
    // Trends danach nachladen, damit die Liste sofort da ist
    const analytics = await loadAnalytics();
    trends = new Map(exercises.map((exercise) => {
      const points = exerciseSeries(analytics, exercise.id).points.filter((p) => p.value != null);
      if (points.length < 2) return [exercise.id, null];
      const [before, last] = points.slice(-2).map((p) => p.value);
      return [exercise.id, Math.abs(last - before) < before * 0.005 ? 0 : Math.sign(last - before)];
    }));
    renderList();
  }

  section.append(filters, list, archivedToggle, addButton);
  refresh();
  // Beim Öffnen des Tabs neu laden, z. B. nach einem Import
  window.addEventListener('hashchange', () => location.hash === '#exercises' && refresh());
}
