// Ablauf „Training starten“ (SPEC.md, Abschnitt 6.2, Schritte 1–5) in einer Vollbild-Ansicht:
// 1. Muskelgruppen, Zeit, Tagesform · 2. Übungsauswahl · 3. Planung (Reihenfolge, Supersets, Komplexe)
// backfill: vergessenes Training nachtragen (SPEC 6.3) – mit Datum, ohne laufendes Training zu starten
import { h, icon } from './dom.js';
import { icons } from './icons.js';
import { openView } from './view.js';
import { toast } from './toast.js';
import { segmented, pills, formSection } from './controls.js';
import { photoUrl } from './photo.js';
import { daysAgoLabel, todayISO } from './format.js';
import { MUSCLE_GROUPS, MUSCLES, groupLabel } from '../models/muscles.js';
import { listExercises, displayName } from '../models/exercises.js';
import { TIME_MODES, FEELINGS, ILLNESS, GROUP_TYPES, startSession, lastDoneByExercise } from '../models/sessions.js';
import { getSettings } from '../models/settings.js';
import { suggestionFor, plateauSteps } from '../models/suggestions.js';
import { sortForSelection, backPlusSuggestion, mobilitySuggestions, sectionsByPattern, preselectIds, missingCorePatterns } from '../algorithm/selection.js';
import { allPatterns } from '../models/patterns.js';
import { efficiency, estimateMinutes, targetMinutes, defaultScheme, shortenOptions } from '../algorithm/duration.js';
import { plateauAction } from '../algorithm/plateau.js';
import { listEquipment, lastChoice, optionsFor } from '../models/equipment.js';

export async function openTrainingFlow({ onStarted, backfill = false }) {
  const [exercises, lastDone, settings, plateauByExercise] = await Promise.all([listExercises(), lastDoneByExercise(), getSettings(), plateauSteps()]);
  const byId = new Map(exercises.map((exercise) => [exercise.id, exercise]));

  const setup = { muscleGroups: [], timeMode: 'normal', feeling: 'normal', illness: 'none', date: todayISO() };
  // Plan als Blöcke: einzelne Übung oder Gruppe (Superset/Komplex)
  let blocks = [];
  let step = 1;
  // Vorauswahl je Bewegungsmuster: nur einmal je Gruppen-Kombination; angetippte Vorauswahl wird getauscht
  let preselectedFor = null;
  let autoPicked = new Set();

  const body = h('div', { class: 'form' });
  const footer = h('div', {});

  const selectedIds = () => blocks.flatMap((block) => block.exerciseIds);

  function render() {
    body.replaceChildren(stepIndicator(), ...(step === 1 ? renderSetup() : step === 2 ? renderSelect() : renderPlan()));
    body.closest('.view-body')?.scrollTo(0, 0);
  }

  function stepIndicator() {
    const titles = ['Tagesform', 'Übungen wählen', 'Planung'];
    return h('div', { class: 'steps' },
      titles.map((title, index) => h('span', { class: `steps-item${index + 1 === step ? ' is-active' : ''}${index + 1 < step ? ' is-done' : ''}` }, title))
    );
  }

  // Schritt 1: Muskelgruppen, Zeit, Tagesform
  function renderSetup() {
    const nextButton = h('button', { type: 'button', class: 'btn btn-primary btn-block', disabled: setup.muscleGroups.length === 0, onclick: () => go(2) }, 'Weiter zur Übungsauswahl');
    footer.replaceChildren(nextButton);
    const dateInput = backfill && h('input', {
      class: 'field', type: 'date', value: setup.date, max: todayISO(),
      onchange: () => { setup.date = dateInput.value || setup.date; },
    });
    return [
      backfill && formSection('Datum', dateInput),
      formSection('Muskelgruppen',
        pills(MUSCLE_GROUPS, setup.muscleGroups, (groups) => {
          setup.muscleGroups = groups;
          nextButton.disabled = groups.length === 0;
        }, { multi: true })
      ),
      formSection('Zeit', segmented(TIME_MODES, setup.timeMode, (value) => { setup.timeMode = value; })),
      formSection('Gefühl', segmented(FEELINGS, setup.feeling, (value) => { setup.feeling = value; })),
      formSection('Krankheit', pills(ILLNESS, setup.illness, (value) => { setup.illness = value; })),
    ];
  }

  // Schritt 2: Übungen der gewählten Gruppen, längste Pause zuerst, nie trainierte unter „Neu“
  function renderSelect() {
    const countButton = h('button', { type: 'button', class: 'btn btn-primary btn-block', onclick: () => go(3) });
    const updateFooter = () => {
      const count = selectedIds().length;
      countButton.disabled = count === 0;
      countButton.textContent = count ? `Weiter zur Planung (${count})` : 'Übungen antippen';
    };
    updateFooter();
    footer.replaceChildren(countButton);

    const active = exercises.filter((exercise) => !exercise.archived);
    const inGroups = active.filter((exercise) => exercise.category === 'strength' && setup.muscleGroups.includes(exercise.muscleGroup));
    const others = active.filter((exercise) => !inGroups.includes(exercise));

    // Kurz: effizienteste Übungen zuerst (harte Sätze × Muskelanteil pro Minute, SPEC 7.10)
    const { done, fresh } = sortForSelection(inGroups, lastDone, {
      timeMode: setup.timeMode,
      efficiencyOf: (exercise) => efficiency(exercise, MUSCLES, settings),
    });
    // Vorschläge: Rücken-Plus aus einer nicht gewählten Gruppe und passende Mobility (SPEC 7.9)
    const backPlus = backPlusSuggestion(active, setup.muscleGroups, lastDone);
    const mobility = mobilitySuggestions(active, setup.muscleGroups, setup.timeMode, lastDone, MUSCLES);
    const suggested = [backPlus, ...mobility].filter(Boolean);

    // Bewegungsmuster: sobald in den gewählten Gruppen eine Übung ein Muster hat
    const patterns = allPatterns(settings);
    const sortOptions = { timeMode: setup.timeMode, efficiencyOf: (exercise) => efficiency(exercise, MUSCLES, settings) };
    const usePatterns = inGroups.some((e) => patterns.some((p) => p.id === e.pattern && p.group === e.muscleGroup));
    const groupSections = usePatterns
      ? setup.muscleGroups.map((group) => ({ group, sections: sectionsByPattern(inGroups, group, patterns, lastDone, sortOptions) }))
      : [];
    const groupsKey = setup.muscleGroups.join(',');
    if (usePatterns && blocks.length === 0 && preselectedFor !== groupsKey) {
      const ids = groupSections.flatMap(({ sections }) => preselectIds(sections));
      blocks = ids.map((id) => ({ type: 'single', exerciseIds: [id] }));
      autoPicked = new Set(ids);
      preselectedFor = groupsKey;
    }
    const sectionOf = new Map(groupSections.flatMap(({ sections }) => sections.map((section) => section.items.map((e) => [e.id, section])).flat()));
    const statusEls = new Map();
    const missingHint = h('p', { class: 'pattern-missing-summary' });

    const refreshPatternStatus = () => {
      if (!usePatterns) return;
      const ids = selectedIds();
      const lines = [];
      for (const { group, sections } of groupSections) {
        const missing = missingCorePatterns(sections, ids);
        const el = statusEls.get(group);
        if (el) {
          const empty = sections.every((section) => !section.items.length);
          el.textContent = empty ? 'noch keine Übung' : missing.length ? `${missing.map((p) => p.label).join(', ')} fehlt noch` : 'Grundmuster komplett';
          el.classList.toggle('is-missing', missing.length > 0);
        }
        if (missing.length) lines.push(`${groupLabel(group)}: ${missing.map((p) => p.label).join(', ')} fehlt noch`);
      }
      missingHint.textContent = lines.join(' · ');
      missingHint.hidden = lines.length === 0;
    };

    const cards = new Map();
    const refreshBadges = () => {
      const ids = selectedIds();
      for (const [id, card] of cards) {
        const position = ids.indexOf(id);
        card.classList.toggle('is-selected', position >= 0);
        card.querySelector('.pick-badge').textContent = position >= 0 ? String(position + 1) : '';
        card.classList.toggle('is-auto', autoPicked.has(id) && position >= 0);
      }
      updateFooter();
      refreshPatternStatus();
    };

    const toggle = (id) => {
      const section = sectionOf.get(id);
      const swapFor = section?.items.find((e) => e.id !== id && autoPicked.has(e.id) && selectedIds().includes(e.id));
      if (selectedIds().includes(id)) {
        removeExercise(id);
      } else if (swapFor) {
        // Vorauswahl im selben Muster tauschen, Position im Plan bleibt
        blocks = blocks.map((block) => ({ ...block, exerciseIds: block.exerciseIds.map((other) => (other === swapFor.id ? id : other)) }));
        autoPicked.delete(swapFor.id);
      } else {
        blocks.push({ type: 'single', exerciseIds: [id] });
      }
      autoPicked.delete(id);
      refreshBadges();
    };

    const pickCard = (exercise) => {
      const url = photoUrl(exercise.photo);
      const last = lastDone.get(exercise.id);
      const card = h('button', {
        type: 'button',
        class: `pick-card${url ? ' has-photo' : ''}`,
        style: url ? `background-image: url("${url}")` : null,
        'aria-label': displayName(exercise),
        onclick: () => toggle(exercise.id),
      },
        h('span', { class: 'pick-badge', 'aria-hidden': 'true' }),
        plateauByExercise.get(exercise.id) >= 1 && h('span', { class: 'pick-flag' }, `Plateau ${plateauByExercise.get(exercise.id)}`),
        !url && h('span', { class: 'exercise-card-initial', 'aria-hidden': 'true' }, exercise.name.charAt(0).toUpperCase()),
        h('span', { class: 'exercise-card-text' },
          h('span', { class: 'pick-name' }, exercise.name),
          h('span', { class: 'exercise-card-meta' }, [exercise.location, last ? daysAgoLabel(last) : 'neu'].filter(Boolean).join(' · '))
        )
      );
      cards.set(exercise.id, card);
      return card;
    };

    const grid = (list) => h('div', { class: 'pick-grid' }, list.map(pickCard));
    const parts = [];
    if (inGroups.length === 0) {
      parts.push(h('div', { class: 'card placeholder' },
        h('p', { class: 'card-title' }, 'Keine Übungen in diesen Gruppen'),
        h('p', { class: 'card-text' }, 'Lege sie im Tab „Übungen“ an oder wähle unten aus weiteren Übungen.')));
    }
    if (usePatterns) {
      footer.replaceChildren(missingHint, countButton);
      parts.push(h('p', { class: 'hint' }, `Je Grundmuster ist die Übung mit ${setup.timeMode === 'short' ? 'der besten Effizienz' : 'der längsten Pause'} vorausgewählt. Antippen tauscht die Vorauswahl.`));
      for (const { group, sections } of groupSections) {
        const status = h('span', { class: 'pattern-status' });
        statusEls.set(group, status);
        parts.push(h('section', { class: 'pattern-group' },
          h('div', { class: 'group-label' }, h('h2', { class: 'group-title' }, groupLabel(group)), status),
          sections.map((section) => h('div', { class: 'pattern-pick' },
            h('p', { class: 'pattern-pick-title' }, section.pattern?.label ?? 'Ohne Muster'),
            section.items.length
              ? grid(section.items)
              : h('p', { class: 'pattern-empty' }, 'Noch keine Übung – im Tab „Übungen“ einem Muster zuordnen')))));
      }
    } else {
      if (done.length) parts.push(formSection(setup.timeMode === 'short' ? 'Effizienteste zuerst' : 'Längste Pause zuerst', grid(done)));
      if (fresh.length) parts.push(formSection('Neu', grid(fresh)));
    }
    if (suggested.length) {
      parts.push(formSection('Vorschläge', h('div', {},
        h('p', { class: 'hint' }, [backPlus && 'Rücken-Plus: der Rücken bekommt immer etwas ab', mobility.length && 'Mobility passend zu deinen Gruppen'].filter(Boolean).join(' · ')),
        grid(suggested))));
    }
    const rest = others.filter((exercise) => !suggested.includes(exercise));
    if (rest.length) {
      parts.push(h('details', { class: 'more-exercises' },
        h('summary', {}, `Weitere Übungen (${rest.length})`),
        h('p', { class: 'hint' }, 'Andere Muskelgruppen und Mobility'),
        grid(rest.sort((a, b) => a.name.localeCompare(b.name, 'de')))
      ));
    }
    queueMicrotask(refreshBadges);
    return parts;
  }

  function removeExercise(id) {
    blocks = blocks
      .map((block) => ({ ...block, exerciseIds: block.exerciseIds.filter((exerciseId) => exerciseId !== id) }))
      .filter((block) => block.exerciseIds.length > 0)
      .map((block) => (block.exerciseIds.length === 1 ? { ...block, type: 'single' } : block));
  }

  // Schritt 3: Reihenfolge per Ziehen, Übungen zu Superset oder Komplex verbinden
  function renderPlan() {
    const list = h('div', { class: 'plan-list' });
    const durationBox = h('section', { class: 'card duration-card' });

    const startButton = backfill
      ? h('button', { type: 'button', class: 'btn btn-primary btn-block', onclick: start }, 'Weiter zum Eintragen')
      : h('button', { type: 'button', class: 'btn btn-primary btn-block', onclick: start }, icon(icons.play), 'Training starten');
    footer.replaceChildren(startButton);

    const exerciseRow = (id, handle) => {
      const exercise = byId.get(id);
      const url = photoUrl(exercise.photo);
      return h('div', { class: 'plan-row' },
        handle ?? h('span', { class: 'plan-handle-space' }),
        h('span', { class: 'plan-thumb', style: url ? `background-image: url("${url}")` : null }, url ? null : exercise.name.charAt(0).toUpperCase()),
        h('span', { class: 'plan-text' },
          h('span', { class: 'plan-name' }, exercise.name),
          h('span', { class: 'plan-meta' }, [exercise.useStations ? null : exercise.location, groupLabel(exercise.muscleGroup)].filter(Boolean).join(' · ')),
          h('span', { class: 'plan-reason', dataset: { reasonFor: id } })
        ),
        h('button', {
          type: 'button',
          class: 'icon-btn',
          'aria-label': `${exercise.name} entfernen`,
          onclick: () => {
            removeExercise(id);
            if (blocks.length === 0) go(2);
            else draw();
          },
        }, icon(icons.close))
      );
    };

    const dragHandle = (index) => {
      const handle = h('span', { class: 'plan-handle', 'aria-label': 'Ziehen zum Sortieren', role: 'button' }, icon(icons.grip));
      handle.addEventListener('pointerdown', (event) => startDrag(event, index));
      return handle;
    };

    function draw() {
      const children = [];
      blocks.forEach((block, index) => {
        if (index > 0) {
          children.push(h('button', {
            type: 'button',
            class: 'plan-link',
            onclick: () => {
              const [above, below] = [blocks[index - 1], blocks[index]];
              const type = above.type !== 'single' ? above.type : below.type !== 'single' ? below.type : 'superset';
              blocks.splice(index - 1, 2, { type, exerciseIds: [...above.exerciseIds, ...below.exerciseIds] });
              draw();
            },
          }, icon(icons.link), 'Verbinden'));
        }

        if (block.type === 'single') {
          children.push(h('div', { class: 'plan-block', dataset: { index } }, exerciseRow(block.exerciseIds[0], dragHandle(index))));
        } else {
          children.push(h('div', { class: `plan-block plan-group plan-group-${block.type}`, dataset: { index } },
            h('div', { class: 'plan-group-header' },
              dragHandle(index),
              segmented(GROUP_TYPES, block.type, (type) => {
                block.type = type;
                draw();
              }),
              h('button', {
                type: 'button',
                class: 'icon-btn',
                'aria-label': 'Gruppe lösen',
                onclick: () => {
                  blocks.splice(index, 1, ...block.exerciseIds.map((id) => ({ type: 'single', exerciseIds: [id] })));
                  draw();
                },
              }, icon(icons.unlink))
            ),
            block.type === 'complex' && h('p', { class: 'plan-group-hint' }, 'Ein Gewicht für alle Bewegungen, ohne Pause'),
            block.exerciseIds.map((id) => exerciseRow(id))
          ));
        }
      });
      list.replaceChildren(...children);
      drawDuration();
      showReasons();
    }

    // Geschätzte Dauer gegen das Zeitziel (SPEC 7.10), mit Vorschlägen zum Kürzen
    function planUnits(plan = blocks) {
      const seen = new Set();
      return plan.map((block) => ({
        kind: block.exerciseIds.length > 1 ? block.type : 'single',
        members: block.exerciseIds.map((id) => {
          const exercise = byId.get(id);
          const warmup = exercise.category === 'strength' && !seen.has(exercise.muscleGroup);
          seen.add(exercise.muscleGroup);
          const timeDelta = setup.timeMode === 'short' ? -1 : 0;
          const plateau = plateauByExercise.get(id) ?? 0;
          const plateauDelta = plateau === 1 ? 1 : plateau >= 3 ? -1 : 0;
          const intenseSets = Math.max(1, settings.intenseSets + timeDelta + plateauDelta);
          const sets = exercise.category === 'mobility'
            ? [{ setType: 'volume' }, { setType: 'volume' }]
            : defaultScheme(settings, { warmup, intenseSets });
          return { exercise, sets: sets.map((set, index) => ({ ...set, id: `${id}-${index}` })) };
        }),
      }));
    }

    function drawDuration() {
      const units = planUnits();
      const minutes = estimateMinutes(units, settings);
      const target = targetMinutes(setup.timeMode, settings);
      const over = minutes > target;
      const options = over
        ? shortenOptions(units, settings, target).filter((option) => option.key !== 'fewerSets' || setup.timeMode !== 'short').slice(0, 3)
        : [];
      const pct = Math.min(100, (minutes / Math.max(target, minutes)) * 100);
      durationBox.classList.toggle('is-over', over);
      durationBox.replaceChildren(...[
        h('div', { class: 'duration-head' },
          h('span', { class: 'duration-value num' }, `≈ ${minutes}`, h('small', {}, ' min')),
          h('span', { class: 'meta' }, `Ziel ${target} min`)),
        h('div', { class: 'duration-track' }, h('span', { class: 'duration-fill', style: `width:${pct.toFixed(1)}%` })),
        over && h('p', { class: 'duration-warning' }, `Etwa ${minutes - target} min über deinem Zeitziel.`),
        options.length > 0 && h('div', { class: 'duration-options' }, options.map((option) => h('button', {
          type: 'button',
          class: 'duration-option',
          onclick: () => applyShortening(option.key),
        }, h('span', {}, option.label), h('span', { class: 'meta num' }, `≈ ${option.minutes} min`))))].filter(Boolean));
    }

    function applyShortening(key) {
      if (key === 'dropLast') {
        blocks.pop();
      } else if (key === 'superset') {
        const singles = blocks.filter((block) => block.exerciseIds.length === 1);
        const [a, b] = singles;
        const at = blocks.indexOf(a);
        blocks = blocks.filter((block) => block !== a && block !== b);
        blocks.splice(at, 0, { type: 'superset', exerciseIds: [...a.exerciseIds, ...b.exerciseIds] });
      } else if (key === 'fewerSets') {
        setup.timeMode = 'short';
        toast('Zeitmodus auf „Kurz“ gestellt: 1 Intensivsatz weniger je Übung', { variant: 'success' });
      }
      draw();
    }

    // Vorschlag je Übung mit Begründung in einem Satz (Algorithmus SPEC 7); gerechnet mit der
    // heutigen Tagesform und der Position im Plan (allein/erste vs. vorermüdet)
    let reasonRun = 0;
    async function showReasons() {
      const run = ++reasonRun;
      const equipment = await listEquipment();
      const sessionLike = { id: 'planung', date: setup.date ?? todayISO(), feeling: setup.feeling, illness: setup.illness, timeMode: setup.timeMode };
      let firstOverall = true;
      const seenGroups = new Set();
      for (const block of blocks) {
        for (const [position, id] of block.exerciseIds.entries()) {
          const exercise = byId.get(id);
          const isFirstInGroup = !seenGroups.has(exercise.muscleGroup);
          seenGroups.add(exercise.muscleGroup);
          const grouped = block.type !== 'single' && block.exerciseIds.length > 1;
          // Zuletzt genutzte Station (falls noch verfügbar) wie im Training
          const choice = exercise.useStations || exercise.useGrips ? await lastChoice(id) : { stationId: null, gripId: null };
          const options = optionsFor(exercise, equipment, 'station');
          const stationId = options.some((item) => item.id === choice.stationId) ? choice.stationId : options.length === 1 ? options[0].id : null;
          const station = equipment.find((item) => item.id === stationId) ?? null;
          const gripOptions = optionsFor(exercise, equipment, 'grip');
          const gripId = exercise.useGrips && gripOptions.some((item) => item.id === choice.gripId) ? choice.gripId : null;
          const entry = { exerciseId: id, groupPosition: grouped ? position + 1 : 1, stationId, gripId };
          const plateauStep = plateauByExercise.get(id) ?? 0;
          const suggestion = await suggestionFor({ exercise, entry, session: sessionLike, settings, isFirstInGroup, station, isFirstOverall: firstOverall, plateauStep });
          firstOverall = false;
          if (run !== reasonRun) return;
          const el = list.querySelector(`[data-reason-for="${id}"]`);
          if (!el) continue;
          const grip = equipment.find((item) => item.id === gripId);
          const variant = [station?.name ?? (exercise.useStations ? 'Station wählen' : ''), grip?.name].filter(Boolean).join(' · ');
          const plateauHint = plateauStep === 2 ? `Plateau: ${plateauAction(2).label}` : null;
          el.textContent = [variant, suggestion ? suggestion.reason : 'Noch keine Werte – erstes Mal', plateauHint].filter(Boolean).join(' · ');
          el.classList.toggle('is-uncertain', Boolean(suggestion?.uncertain));
        }
      }
    }

    // Ziehen zum Sortieren: der Block folgt dem Finger, beim Loslassen wird neu einsortiert
    function startDrag(event, index) {
      event.preventDefault();
      const blockEls = [...list.querySelectorAll('.plan-block')];
      const dragged = blockEls[index];
      const startY = event.clientY;
      const others = blockEls.filter((el) => el !== dragged).map((el) => {
        const rect = el.getBoundingClientRect();
        return rect.top + rect.height / 2;
      });
      dragged.classList.add('is-dragging');
      list.classList.add('is-sorting');
      event.target.setPointerCapture?.(event.pointerId);

      const move = (moveEvent) => {
        dragged.style.transform = `translateY(${moveEvent.clientY - startY}px)`;
      };
      const end = (endEvent) => {
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', end);
        window.removeEventListener('pointercancel', end);
        const rect = dragged.getBoundingClientRect();
        const center = rect.top + rect.height / 2;
        const target = others.filter((mid) => mid < center).length;
        const [moved] = blocks.splice(index, 1);
        blocks.splice(endEvent.type === 'pointercancel' ? index : target, 0, moved);
        list.classList.remove('is-sorting');
        draw();
      };
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', end);
      window.addEventListener('pointercancel', end);
    }

    draw();
    return [
      durationBox,
      h('p', { class: 'hint' }, 'Am Griff ziehen, um die Reihenfolge zu ändern. „Verbinden“ macht aus zwei Übungen ein Superset oder einen Komplex.'),
      list,
      h('button', { type: 'button', class: 'btn btn-ghost btn-block', onclick: () => go(2) }, icon(icons.plus), 'Übungen hinzufügen'),
    ];
  }

  async function start() {
    try {
      const session = await startSession(backfill ? { ...setup, status: 'planned' } : { ...setup, date: undefined }, blocks);
      close();
      if (!backfill) toast('Training gestartet', { variant: 'success' });
      onStarted?.(session);
    } catch (error) {
      console.error(error);
      toast('Training konnte nicht gestartet werden.', { variant: 'danger' });
    }
  }

  function go(next) {
    step = next;
    render();
  }

  const close = openView({
    title: backfill ? 'Training nachtragen' : 'Training starten',
    content: body,
    footer,
    onBack: () => (step > 1 ? go(step - 1) : close()),
  });
  render();
}
