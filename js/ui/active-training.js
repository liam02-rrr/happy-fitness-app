// Aktives Training (SPEC.md, Abschnitt 6.2): Übungskarten, Sätze loggen, Drop-Ketten, RIR, Notizen,
// Supersets mit Runden, Komplexe, Pausentimer und Abschluss. Jede Änderung wird sofort gespeichert.
// mode 'edit': dieselbe Oberfläche zum nachträglichen Bearbeiten oder Nachtragen (SPEC 6.3), ohne Timer.
// Sätze werden mit dem Vorschlag des Algorithmus vorausgefüllt (SPEC 7); über jedem Satz steht der
// passende Satz vom letzten Mal. Übungen lassen sich im Training ersetzen, entfernen und bearbeiten.
import { h, icon } from './dom.js';
import { icons } from './icons.js';
import { openView } from './view.js';
import { openSheet, confirmSheet } from './sheet.js';
import { toast } from './toast.js';
import { segmented, pills } from './controls.js';
import { photoUrl } from './photo.js';
import { formatDate, todayISO, plural } from './format.js';
import { createRestTimer, unlockAudio } from './rest-timer.js';
import { loadStepper, repsStepper, setSummary, typeBadge, rirPicker, checkButton, usesLevelSteps } from './set-row.js';
import { MUSCLE_GROUPS, groupLabel } from '../models/muscles.js';
import { listExercises, displayName, saveExercise } from '../models/exercises.js';
import { listEquipment, optionsFor, withStation, displayNameWith, lastChoice, newEquipment, saveEquipment } from '../models/equipment.js';
import { openExerciseEditor } from './exercise-editor.js';
import { suggestionFor, suggestionKey, isFirstOfGroup } from '../models/suggestions.js';
import { getSettings } from '../models/settings.js';
import { getEntries, saveSession, deleteSession, addEntry, FEELINGS, ILLNESS } from '../models/sessions.js';
import { getSets, saveSet, deleteSet, lastExecution, initialSets, orderSets, dropDepth, matchingLastSet, setsFromSuggestion } from '../models/sets.js';
import { put, remove, newId } from '../db.js';
import { compareToLast } from '../algorithm/compare.js';
import { shiftLoad } from '../algorithm/loads.js';

const NOTE_SAVE_DELAY = 400;

export async function openActiveTraining(session, { onChanged, mode = 'live' } = {}) {
  const live = mode === 'live';
  const [loadedExercises, settings, loadedEntries] = await Promise.all([listExercises(), getSettings(), getEntries(session.id)]);
  let exercises = loadedExercises;
  let exerciseById = new Map(exercises.map((exercise) => [exercise.id, exercise]));
  let equipment = await listEquipment();
  let equipmentById = new Map(equipment.map((item) => [item.id, item]));
  const stationOf = (entry) => (entry.stationId ? equipmentById.get(entry.stationId) ?? null : null);
  const gripOf = (entry) => (entry.gripId ? equipmentById.get(entry.gripId) ?? null : null);
  const entryList = [...loadedEntries];
  const setsByEntry = new Map();
  const lastByEntry = new Map();
  let units = [];
  const setsOf = (entry) => setsByEntry.get(entry.id) ?? [];

  // Einheiten: einzelne Übung, Superset oder Komplex (aufeinanderfolgende Einträge mit gleicher groupId)
  function buildUnits() {
    entryList.sort((a, b) => a.order - b.order);
    units = [];
    for (const entry of entryList) {
      const previous = units.at(-1);
      if (entry.groupId && previous?.groupId === entry.groupId) previous.entries.push(entry);
      else units.push({ kind: entry.groupId ? entry.groupType : 'single', groupId: entry.groupId, entries: [entry] });
    }
    // Eine Gruppe mit nur noch einer Übung ist keine Gruppe mehr
    for (const unit of units) if (unit.entries.length === 1) unit.kind = 'single';
  }

  // Effektive Übung eines Eintrags (mit Gewichten und Einstellungen der gewählten Station)
  const exerciseOf = (entry) => {
    const exercise = exerciseById.get(entry.exerciseId);
    return exercise ? withStation(exercise, stationOf(entry)) : { name: 'Gelöschte Übung', type: 'weight', steps: null };
  };

  // Sätze laden; beim ersten Öffnen mit dem Vorschlag (oder den Werten vom letzten Mal) vorausfüllen.
  // Hat sich seitdem etwas geändert (Schwellenwerte, Station, Reihenfolge) und ist noch kein Satz
  // abgehakt, wird der Vorschlag neu berechnet.
  async function prepareUnit(unit) {
    for (const entry of unit.entries) {
      const exercise = exerciseById.get(entry.exerciseId);
      // Station und Griff: zuletzt genutzte vorauswählen
      if (exercise && (exercise.useStations || exercise.useGrips) && !entry.equipmentChosen) {
        const choice = await lastChoice(exercise.id);
        // Station: bei nur einer Möglichkeit diese. Griff: nur den zuletzt genutzten (ohne Griff ist auch möglich)
        const pick = (kind, lastId) => {
          const options = optionsFor(exercise, equipment, kind);
          if (options.some((item) => item.id === lastId)) return lastId;
          return kind === 'station' && options.length === 1 ? options[0].id : null;
        };
        entry.stationId = exercise.useStations ? pick('station', choice.stationId) : null;
        entry.gripId = exercise.useGrips ? pick('grip', choice.gripId) : null;
        entry.equipmentChosen = true;
        await put('entries', entry);
      }
      lastByEntry.set(entry.id, await lastExecution(entry.exerciseId, entry.groupPosition, session, entry.stationId ?? null, entry.gripId ?? null));
      setsByEntry.set(entry.id, await getSets(entry.id));
    }

    if (unit.kind !== 'complex') {
      for (const entry of unit.entries) await prepareEntry(entry);
      return;
    }
    // Komplex: Hauptbewegung bestimmt die Sätze, die anderen Bewegungen laufen parallel mit
    const [lead, ...members] = unit.entries;
    const regenerated = await prepareEntry(lead);
    for (const member of members) {
      const own = setsOf(member);
      if (own.length && !regenerated) continue;
      if (own.some((set) => set.done)) continue;
      for (const set of own) await deleteSet(set, []);
      const ownLast = lastByEntry.get(member.id)?.sets ?? [];
      const mirrored = mirrorSets(setsOf(lead), member, (set) => matchingLastSet(set, setsOf(lead), ownLast)?.reps ?? null);
      for (const set of mirrored) await saveSet(set);
      setsByEntry.set(member.id, orderSets(mirrored));
    }
  }

  async function prepareEntry(entry) {
    const exercise = exerciseById.get(entry.exerciseId);
    if (!exercise) return false;
    const isFirstInGroup = isFirstOfGroup(entry, entryList, exerciseById);
    const station = stationOf(entry);
    const key = suggestionKey({ settings, exercise, entry, session, isFirstInGroup, station });
    const sets = setsOf(entry);
    const regenerate = sets.length === 0 || (!sets.some((set) => set.done) && entry.planKey !== key);
    if (!regenerate) return false;

    for (const set of sets) await deleteSet(set, []);
    const suggestion = await suggestionFor({ exercise, entry, session, settings, isFirstInGroup, station });
    const created = suggestion
      ? setsFromSuggestion(entry, suggestion)
      : initialSets(entry, lastByEntry.get(entry.id), settings);
    entry.suggestion = suggestion
      ? { reason: suggestion.reason, uncertain: suggestion.uncertain, targetSeconds: suggestion.targetSeconds, createdAt: new Date().toISOString() }
      : undefined;
    entry.planKey = key;
    await put('entries', entry);
    for (const set of created) await saveSet(set);
    setsByEntry.set(entry.id, orderSets(created));
    return true;
  }

  async function prepareAll() {
    buildUnits();
    for (const unit of units) await prepareUnit(unit);
  }
  await prepareAll();

  // Kopie einer Satzstruktur für eine andere Bewegung im Komplex
  function mirrorSets(template, entry, repsFor) {
    const idMap = new Map(template.map((set) => [set.id, newId()]));
    return template.map((set) => ({
      ...set,
      id: idMap.get(set.id),
      entryId: entry.id,
      dropFrom: set.dropFrom ? idMap.get(set.dropFrom) : undefined,
      reps: repsFor(set, dropDepth(set, template)),
    }));
  }

  const timer = createRestTimer();
  const expanded = new Set();
  let focus = null;

  const list = h('div', { class: 'active-list' });
  const unitEls = new Map();

  // ---- Hilfsfunktionen ----

  const unitIndexOf = (entry) => units.findIndex((unit) => unit.entries.includes(entry));

  // Reihenfolge lückenlos 1..n und Gruppenpositionen neu nummerieren
  async function normalizeEntries() {
    entryList.sort((a, b) => a.order - b.order);
    const groups = new Map();
    for (const [i, entry] of entryList.entries()) {
      entry.order = i + 1;
      if (entry.groupId) groups.set(entry.groupId, [...(groups.get(entry.groupId) ?? []), entry]);
    }
    for (const members of groups.values()) {
      if (members.length === 1) {
        Object.assign(members[0], { groupId: undefined, groupType: undefined, groupPosition: 1 });
      } else {
        members.forEach((member, i) => { member.groupPosition = i + 1; });
      }
    }
    for (const entry of entryList) await put('entries', entry);
  }

  const mainIndexLabel = (set, sets) => sets.filter((s) => !s.dropFrom).indexOf(set) + 1;
  const lastSetFor = (entry, set) => matchingLastSet(set, setsOf(entry), lastByEntry.get(entry.id)?.sets);

  // Passender Satz einer anderen Bewegung im Komplex (gleiche Runde, gleiche Drop-Tiefe)
  function partnerSet(leadSet, leadSets, entry) {
    const depth = dropDepth(leadSet, leadSets);
    const sets = setsOf(entry);
    return sets.find((set) => set.index === leadSet.index && dropDepth(set, sets) === depth);
  }

  async function updateSet(entry, set, changes) {
    Object.assign(set, changes);
    await saveSet(set);
  }

  // Leere Werte eines offenen Satzes aus dem vorherigen Satz übernehmen
  function prefill(entry, set) {
    if (set.done) return;
    const sets = setsOf(entry);
    const before = sets.slice(0, sets.indexOf(set)).reverse();
    const source = before.find((s) => s.weight != null || s.level != null || s.seconds != null || s.reps != null);
    if (!source) return;
    const changes = {};
    for (const key of ['weight', 'level', 'seconds', 'reps']) {
      if (set[key] == null && source[key] != null) changes[key] = source[key];
    }
    if (Object.keys(changes).length) updateSet(entry, set, changes);
  }

  function nextOpenSet(fromUnitIndex) {
    for (let u = fromUnitIndex; u < units.length; u++) {
      for (const entry of units[u].entries.slice(0, units[u].kind === 'complex' ? 1 : undefined)) {
        const open = setsOf(entry).find((set) => !set.done);
        if (open) return { entryId: entry.id, setId: open.id, unitIndex: u };
      }
    }
    return null;
  }

  function restFor(set) {
    return { warmup: settings.restWarmup, volume: settings.restVolume, intense: settings.restIntense }[set.setType] ?? settings.restIntense;
  }

  // Nach dem Haken: Fokus weiter, Pausentimer starten (Superset: erst nach der letzten Übung der Runde)
  function advance(unitIndex, entry, set) {
    const unit = units[unitIndex];
    if (unit.kind === 'superset' && !set.dropFrom) {
      const position = unit.entries.indexOf(entry);
      for (const member of unit.entries.slice(position + 1)) {
        const open = setsOf(member).find((s) => s.index === set.index && !s.done && !s.dropFrom);
        if (open) {
          focus = { entryId: member.id, setId: open.id, unitIndex };
          return;
        }
      }
      // Runde komplett: Pause, dann erste Übung der nächsten Runde
      const nextRound = unit.entries.map((member) => setsOf(member).find((s) => !s.done && !s.dropFrom)).find(Boolean);
      if (nextRound) {
        focus = { entryId: nextRound.entryId, setId: nextRound.id, unitIndex };
        if (live) timer.start(restFor(set));
        return;
      }
    }
    focus = nextOpenSet(unitIndex);
    if (live && !set.dropFrom && focus) timer.start(restFor(set));
  }

  function rerender(unitIndex) {
    const old = unitEls.get(unitIndex);
    if (!old) return renderAll();
    const el = renderUnit(units[unitIndex], unitIndex);
    old.replaceWith(el);
    unitEls.set(unitIndex, el);
  }

  function scrollToFocus() {
    if (!focus) return;
    requestAnimationFrame(() => {
      list.querySelector(`[data-set-id="${focus.setId}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
  }

  // ---- Darstellung ----

  function lastLine(entry, exercise, last, complexMembers) {
    if (!last) return h('p', { class: 'last-line' }, 'Erstes Mal – noch keine Werte');
    const sets = last.sets;
    const groups = [];
    for (const set of sets) {
      let text;
      if (complexMembers) {
        const reps = complexMembers.map((member) => {
          const own = lastByEntry.get(member.id)?.sets ?? [];
          return own.find((o) => o.index === set.index && dropDepth(o, own) === dropDepth(set, sets))?.reps ?? '–';
        }).join('/');
        text = setSummary(set, exercise, reps);
      } else {
        text = setSummary(set, exercise);
      }
      if (set.dropFrom && groups.length) groups[groups.length - 1] += ` → ${text}`;
      else groups.push(text);
    }
    return h('p', { class: 'last-line' },
      h('strong', {}, `Letztes Mal · ${formatDate(last.session.date)}`),
      !last.sameContext && h('span', { class: 'last-context' }, ' · anderer Kontext'),
      last.otherGrip && h('span', { class: 'last-context' }, last.entry.gripId ? ` · mit ${equipmentById.get(last.entry.gripId)?.name ?? 'anderem Griff'}` : ' · ohne Griff'),
      h('br'),
      groups.join(' · ')
    );
  }

  function exerciseHeader(entry, exercise, extra, { showVariants = true } = {}) {
    const url = photoUrl(exercise.photo);
    const last = lastByEntry.get(entry.id);
    const base = exerciseById.get(entry.exerciseId);
    const suggestion = entry.suggestion;
    return h('div', { class: 'ex-header' },
      h('span', { class: 'ex-thumb', style: url ? `background-image: url("${url}")` : null }, url ? null : exercise.name.charAt(0).toUpperCase()),
      h('div', { class: 'ex-title' },
        h('div', { class: 'ex-name-row' },
          h('p', { class: 'ex-name' }, exercise.name),
          base && h('button', { type: 'button', class: 'ex-menu', 'aria-label': `Optionen für ${exercise.name}`, onclick: () => openEntryMenu(entry) }, icon(icons.more))
        ),
        h('p', { class: 'ex-meta' }, [base?.useStations ? null : exercise.location, groupLabel(exercise.muscleGroup), exercise.unilateral ? 'einseitig' : null].filter(Boolean).join(' · ')),
        showVariants && base?.useStations && equipmentPicker(entry, base, 'station'),
        showVariants && base?.useGrips && equipmentPicker(entry, base, 'grip'),
        exercise.setupNotes && h('p', { class: 'ex-setup' }, icon(icons.settings), exercise.setupNotes),
        suggestion && h('p', { class: 'ex-suggestion' },
          h('span', { class: 'ex-suggestion-label' }, 'Vorschlag'),
          suggestion.reason,
          suggestion.uncertain && h('span', { class: 'mini-chip mini-chip-warning' }, 'unsicher')),
        extra,
        last?.entry.note && h('p', { class: 'ex-last-note' }, `Notiz vom letzten Mal: ${last.entry.note}`)
      )
    );
  }

  // Station bzw. Griff als Foto-Pillen; die zuletzt genutzte ist vorausgewählt, „+ Neu“ legt direkt eine an
  function equipmentPicker(entry, exercise, kind) {
    const options = optionsFor(exercise, equipment, kind);
    const current = kind === 'station' ? entry.stationId : entry.gripId;
    return h('div', { class: 'equipment-picker' },
      h('span', { class: 'equipment-picker-label' }, kind === 'station' ? 'Station' : 'Griff'),
      h('div', { class: 'equipment-pills' },
        options.map((item) => {
          const url = photoUrl(item.photo);
          return h('button', {
            type: 'button',
            class: `equipment-pill${item.id === current ? ' is-active' : ''}`,
            'aria-pressed': String(item.id === current),
            onclick: () => (kind === 'station' ? chooseStation(entry, item.id) : chooseGrip(entry, item.id === current ? null : item.id)),
          },
            h('span', { class: 'equipment-pill-thumb', style: url ? `background-image: url("${url}")` : null }, url ? null : item.name.charAt(0).toUpperCase()),
            item.name);
        }),
        h('button', { type: 'button', class: 'equipment-pill equipment-pill-add', onclick: () => newEquipmentQuick(entry, exercise, kind) }, '+ Neu')
      )
    );
  }

  function noteField(entries) {
    const entry = entries[0];
    let timeout = null;
    const textarea = h('textarea', {
      class: 'field field-area',
      rows: 2,
      placeholder: 'Notiz zu dieser Übung',
      value: entry.note ?? '',
      oninput: () => {
        clearTimeout(timeout);
        timeout = setTimeout(() => {
          entry.note = textarea.value.trim();
          put('entries', entry);
        }, NOTE_SAVE_DELAY);
      },
    });
    const wrapper = h('div', { class: 'ex-note', hidden: !entry.note }, textarea);
    const toggle = h('button', {
      type: 'button',
      class: 'ex-action',
      onclick: () => {
        wrapper.hidden = !wrapper.hidden;
        if (!wrapper.hidden) textarea.focus();
      },
    }, 'Notiz');
    return { wrapper, toggle };
  }

  // Satz-Zeilen einer Übung (bei Komplex: Hauptbewegung, Partner werden mitgeführt)
  function setRows(unit, unitIndex) {
    const lead = unit.entries[0];
    const exercise = exerciseOf(lead);
    const sets = setsOf(lead);
    const isComplex = unit.kind === 'complex';
    const members = isComplex ? unit.entries : [lead];

    const applyAll = async (set, changes) => {
      for (const member of members) {
        const target = member === lead ? set : partnerSet(set, sets, member);
        if (target) await updateSet(member, target, changes);
      }
    };

    return sets.map((set) => {
      const depth = dropDepth(set, sets);
      const isFocus = focus?.setId === set.id;
      const isOpen = isFocus || expanded.has(set.id);
      const lastInChain = !sets.some((s) => s.dropFrom === set.id);

      const repsText = isComplex
        ? members.map((member) => (member === lead ? set : partnerSet(set, sets, member))?.reps ?? '–').join('/')
        : set.reps;

      if (!isOpen) {
        return h('div', {
          class: `set-row is-compact${set.done ? ' is-done' : ''}`,
          style: depth ? `--depth: ${depth}` : null,
          dataset: { setId: set.id },
        },
          typeBadge(set),
          h('button', {
            type: 'button',
            class: 'set-compact-text',
            onclick: () => {
              expanded.add(set.id);
              rerender(unitIndex);
            },
          },
            h('span', { class: 'num' }, setSummary(set, exercise, repsText)),
            set.rir != null && h('span', { class: 'set-rir num' }, ` · RIR ${set.rir}`)
          ),
          set.done && lastInChain && set.setType !== 'warmup' && h('button', { type: 'button', class: 'drop-btn', onclick: () => addDrop(unit, unitIndex, set) }, '+ Drop'),
          set.done ? h('span', { class: 'set-done-mark', 'aria-label': 'Erledigt' }, icon(icons.check)) : null
        );
      }

      if (!set.done) {
        for (const member of members) {
          const target = member === lead ? set : partnerSet(set, sets, member);
          if (target) prefill(member, target);
        }
      }

      const title = set.dropFrom ? 'Drop' : `Satz ${mainIndexLabel(set, sets)}`;
      const lastSet = lastSetFor(lead, set);
      const lastReps = isComplex && lastSet
        ? members.map((member) => matchingLastSet(member === lead ? set : partnerSet(set, sets, member) ?? set, setsOf(member), lastByEntry.get(member.id)?.sets)?.reps ?? '–').join('/')
        : lastSet?.reps;
      const loadInput = loadStepper(set, exercise, settings, (changes) => applyAll(set, changes));

      let repsInputs;
      if (exercise.type === 'time') {
        repsInputs = null;
      } else if (isComplex) {
        repsInputs = h('div', { class: 'complex-reps' }, members.map((member) => {
          const target = member === lead ? set : partnerSet(set, sets, member);
          const memberExercise = exerciseById.get(member.exerciseId);
          return h('div', { class: 'complex-rep-row' },
            h('span', { class: 'complex-rep-name' }, memberExercise?.name ?? 'Bewegung'),
            repsStepper(target?.reps, (reps) => target && updateSet(member, target, { reps }), `Wiederholungen ${memberExercise?.name ?? ''}`)
          );
        }));
      } else {
        repsInputs = repsStepper(set.reps, (reps) => updateSet(lead, set, { reps }), 'Wiederholungen', exercise.unilateral);
      }

      const toggleDone = async () => {
        unlockAudio();
        if (!set.done) {
          const missingLoad = exercise.type === 'time' ? set.seconds == null
            : usesLevelSteps(exercise) ? set.level == null
            : exercise.type === 'weight' || exercise.type === 'assisted' ? set.weight == null : false;
          if (missingLoad || (exercise.type !== 'time' && set.reps == null)) {
            toast(exercise.type === 'time' ? 'Bitte Sekunden eintragen.' : 'Bitte Gewicht/Stufe und Wiederholungen eintragen.', { variant: 'danger' });
            return;
          }
          await applyAll(set, { done: true });
          expanded.delete(set.id);
          advance(unitIndex, lead, set);
          renderAll();
          scrollToFocus();
        } else {
          await applyAll(set, { done: false });
          focus = { entryId: lead.id, setId: set.id, unitIndex };
          rerender(unitIndex);
        }
      };

      return h('div', {
        class: `set-row is-open${set.done ? ' is-done' : ''}${isFocus ? ' is-focus' : ''}`,
        style: depth ? `--depth: ${depth}` : null,
        dataset: { setId: set.id },
      },
        h('div', { class: 'set-head' },
          typeBadge(set, (setType) => applyAll(set, { setType }).then(() => rerender(unitIndex))),
          h('span', { class: 'set-title' }, title),
          set.targetRir != null && !set.done && h('span', { class: 'set-target' }, `Ziel RIR ${set.targetRir}`),
          !isFocus && h('button', {
            type: 'button',
            class: 'set-collapse',
            onclick: () => {
              expanded.delete(set.id);
              rerender(unitIndex);
            },
          }, 'Zuklappen'),
          h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Satz löschen', onclick: () => removeSet(unit, unitIndex, set) }, icon(icons.trash))
        ),
        h('p', { class: 'set-last' }, lastSet
          ? ['Letztes Mal: ', h('span', { class: 'num' }, setSummary(lastSet, exercise, lastReps)), lastSet.rir != null ? ` · RIR ${lastSet.rir}` : '']
          : 'Letztes Mal: –'),
        h('div', { class: `set-inputs${repsInputs && !isComplex ? ' is-pair' : ''}` }, loadInput, repsInputs),
        h('div', { class: 'set-foot' },
          rirPicker(set.rir, (rir) => applyAll(set, { rir })),
          checkButton(set.done, toggleDone)
        )
      );
    });
  }

  async function addSet(unit, unitIndex) {
    const lead = unit.entries[0];
    const sets = setsOf(lead);
    const mains = sets.filter((s) => !s.dropFrom);
    const lastMain = mains.at(-1);
    const index = (lastMain?.index ?? 0) + 1;
    const members = unit.kind === 'complex' ? unit.entries : [lead];
    let leadSet;
    for (const member of members) {
      const memberSets = setsOf(member);
      const source = memberSets.filter((s) => !s.dropFrom).at(-1);
      const set = {
        id: newId(), entryId: member.id, index,
        setType: source?.setType === 'warmup' ? 'volume' : source?.setType ?? 'intense',
        weight: source?.weight, level: source?.level, reps: source?.reps, seconds: source?.seconds,
        rir: null, done: false,
      };
      await saveSet(set);
      setsByEntry.set(member.id, orderSets([...memberSets, set]));
      leadSet ??= set;
    }
    focus = { entryId: lead.id, setId: leadSet.id, unitIndex };
    rerender(unitIndex);
    scrollToFocus();
  }

  // Drop anhängen: leichter (zwei Stufen), gleiche Wiederholungen als Startwert
  async function addDrop(unit, unitIndex, fromSet) {
    timer.stop();
    const lead = unit.entries[0];
    const exercise = exerciseOf(lead);
    const leadSets = setsOf(lead);
    const members = unit.kind === 'complex' ? unit.entries : [lead];
    let leadDrop;
    for (const member of members) {
      const parent = member === lead ? fromSet : partnerSet(fromSet, leadSets, member);
      if (!parent) continue;
      const drop = {
        id: newId(), entryId: member.id, index: parent.index, setType: 'drop', dropFrom: parent.id,
        weight: lighter(parent.weight, exercise), level: lighterLevel(parent.level, exercise),
        reps: parent.reps, seconds: parent.seconds, rir: null, done: false,
      };
      await saveSet(drop);
      setsByEntry.set(member.id, orderSets([...setsOf(member), drop]));
      leadDrop ??= drop;
    }
    focus = { entryId: lead.id, setId: leadDrop.id, unitIndex };
    rerender(unitIndex);
    scrollToFocus();
  }

  // Zwei echte Stufen leichter (Gewichtsliste, Assistenz = mehr Hilfe)
  function lighter(weight, exercise) {
    if (weight == null || usesLevelSteps(exercise)) return weight;
    return shiftLoad({ weight }, exercise, -2, settings)?.weight ?? weight;
  }

  function lighterLevel(level, exercise) {
    if (level == null || !usesLevelSteps(exercise)) return level;
    const { levels, harderDirection } = exercise.steps;
    const index = levels.findIndex((l) => String(l) === String(level));
    const next = harderDirection === 'down' ? index + 1 : index - 1;
    return levels[Math.min(levels.length - 1, Math.max(0, next))];
  }

  async function removeSet(unit, unitIndex, set) {
    if (set.done) {
      const ok = await confirmSheet({ title: 'Satz löschen?', text: 'Der abgehakte Satz und angehängte Drops werden gelöscht.', confirmLabel: 'Löschen' });
      if (!ok) return;
    }
    const lead = unit.entries[0];
    const leadSets = setsOf(lead);
    const members = unit.kind === 'complex' ? unit.entries : [lead];
    for (const member of members) {
      const target = member === lead ? set : partnerSet(set, leadSets, member);
      if (!target) continue;
      await deleteSet(target, setsOf(member));
      setsByEntry.set(member.id, await getSets(member.id));
    }
    if (focus?.setId === set.id) focus = nextOpenSet(unitIndex);
    rerender(unitIndex);
  }

  function exerciseCard(unit, unitIndex, entry) {
    const exercise = exerciseOf(entry);
    const note = noteField([entry]);
    const subUnit = { kind: 'single', entries: [entry] };
    return h('article', { class: 'ex-card', dataset: { entryId: entry.id } },
      exerciseHeader(entry, exercise, lastLine(entry, exercise, lastByEntry.get(entry.id))),
      h('div', { class: 'set-list' }, setRows(subUnit, unitIndex)),
      h('div', { class: 'ex-actions' },
        h('button', { type: 'button', class: 'ex-action', onclick: () => addSet(subUnit, unitIndex) }, icon(icons.plus), 'Satz'),
        note.toggle
      ),
      note.wrapper
    );
  }

  function renderUnit(unit, unitIndex) {
    if (unit.kind === 'single') return exerciseCard(unit, unitIndex, unit.entries[0]);

    if (unit.kind === 'complex') {
      const lead = unit.entries[0];
      const exercise = exerciseOf(lead);
      const note = noteField([lead]);
      const names = unit.entries.map((entry) => exerciseById.get(entry.exerciseId)?.name ?? '?');
      return h('article', { class: 'ex-card ex-complex', dataset: { entryId: lead.id } },
        h('p', { class: 'eyebrow eyebrow-complex' }, 'Komplex · ein Gewicht, ohne Pause'),
        exerciseHeader(lead, { ...exercise, name: names.join(' + ') }, lastLine(lead, exercise, lastByEntry.get(lead.id), unit.entries), { showVariants: false }),
        h('div', { class: 'set-list' }, setRows(unit, unitIndex)),
        h('div', { class: 'ex-actions' },
          h('button', { type: 'button', class: 'ex-action', onclick: () => addSet(unit, unitIndex) }, icon(icons.plus), 'Runde'),
          note.toggle
        ),
        note.wrapper
      );
    }

    // Superset: Klammer links, Runde x/y
    const rounds = Math.max(...unit.entries.map((entry) => setsOf(entry).filter((s) => !s.dropFrom).length));
    const doneRounds = Math.min(...unit.entries.map((entry) => setsOf(entry).filter((s) => !s.dropFrom && s.done).length));
    return h('section', { class: 'superset' },
      h('p', { class: 'eyebrow' }, `Superset · Runde ${Math.min(doneRounds + 1, rounds)}/${rounds}`),
      h('div', { class: 'superset-body' }, unit.entries.map((entry) => exerciseCard(unit, unitIndex, entry)))
    );
  }

  function renderAll() {
    unitEls.clear();
    list.replaceChildren(...units.map((unit, index) => {
      const el = renderUnit(unit, index);
      unitEls.set(index, el);
      return el;
    }));
  }

  // ---- Abschluss ----

  function openFinish() {
    const summary = units.map((unit) => {
      const lead = unit.entries[0];
      const exercise = { ...exerciseOf(lead), name: nameOf(lead) };
      const done = setsOf(lead).filter((set) => set.done);
      const trend = compareToLast(setsOf(lead), lastByEntry.get(lead.id)?.sets, exercise);
      const names = unit.kind === 'complex' ? unit.entries.map((e) => exerciseById.get(e.exerciseId)?.name).join(' + ') : null;
      return { unit, exercise, names, done, trend };
    });
    const rows = summary.flatMap(({ unit, exercise, names, done, trend }) => {
      if (unit.kind === 'superset') {
        return unit.entries.map((entry) => {
          const ex = exerciseOf(entry);
          const sets = setsOf(entry);
          return { name: nameOf(entry), count: sets.filter((s) => s.done).length, trend: compareToLast(sets, lastByEntry.get(entry.id)?.sets, ex) };
        });
      }
      return [{ name: names ?? exercise.name, count: done.length, trend }];
    });

    const totalDone = rows.reduce((sum, row) => sum + row.count, 0);
    const openSets = units.flatMap((unit) => unit.entries).reduce((sum, entry) => sum + setsOf(entry).filter((s) => !s.done).length, 0);
    const trendSymbol = { 1: '▲', 0: '●', '-1': '▼' };
    const trendClass = { 1: 'up', 0: 'same', '-1': 'down' };

    const noteInput = h('textarea', { class: 'field field-area', rows: 3, placeholder: 'Wie lief das Training?', value: session.note ?? '' });
    const meta = { date: session.date, muscleGroups: [...(session.muscleGroups ?? [])], feeling: session.feeling, illness: session.illness };
    const dateInput = h('input', { class: 'field', type: 'date', value: meta.date, max: todayISO(), onchange: () => { meta.date = dateInput.value || meta.date; } });
    const metaFields = !live && h('div', { class: 'form' },
      h('label', { class: 'form-field' }, h('span', { class: 'form-label' }, 'Datum'), dateInput),
      h('div', { class: 'form-field' }, h('span', { class: 'form-label' }, 'Muskelgruppen'),
        pills(MUSCLE_GROUPS, meta.muscleGroups, (groups) => { meta.muscleGroups = groups; }, { multi: true })),
      h('div', { class: 'form-field' }, h('span', { class: 'form-label' }, 'Gefühl'),
        segmented(FEELINGS, meta.feeling, (value) => { meta.feeling = value; })),
      h('div', { class: 'form-field' }, h('span', { class: 'form-label' }, 'Krankheit'),
        pills(ILLNESS, meta.illness, (value) => { meta.illness = value; }))
    );

    const save = async () => {
      for (const entry of units.flatMap((unit) => unit.entries)) {
        for (const set of setsOf(entry).filter((s) => !s.done)) await deleteSet(set, []);
      }
      await saveSession({ ...session, ...(live ? {} : meta), note: noteInput.value.trim(), status: 'done' });
      if (live) timer.stop();
      closeFinish();
      closeTraining();
      toast('Training gespeichert', { variant: 'success' });
      onChanged?.();
    };

    const discard = async () => {
      const ok = await confirmSheet({ title: 'Training löschen?', text: 'Das Training mit allen Sätzen wird gelöscht.', confirmLabel: 'Löschen' });
      if (!ok) return;
      await deleteSession(session.id);
      if (live) timer.stop();
      closeFinish();
      closeTraining();
      toast('Training gelöscht');
      onChanged?.();
    };

    const closeFinish = openView({
      title: live ? 'Training beenden' : 'Training speichern',
      content: h('div', { class: 'form' },
        metaFields,
        h('div', { class: 'card' },
          h('p', { class: 'eyebrow' }, 'Zusammenfassung'),
          h('p', { class: 'finish-total num' }, `${plural(rows.length, 'Übung', 'Übungen')} · ${plural(totalDone, 'Satz', 'Sätze')}`),
          h('ul', { class: 'list' }, rows.map((row) =>
            h('li', { class: 'list-row' },
              h('span', { class: 'list-label' }, row.name),
              h('span', { class: 'list-value meta num' }, plural(row.count, 'Satz', 'Sätze')),
              h('span', { class: `trend trend-${row.trend == null ? 'none' : trendClass[row.trend]}`, title: 'Im Vergleich zum letzten Mal' },
                row.trend == null ? 'neu' : trendSymbol[row.trend])
            )
          )),
          h('p', { class: 'hint' }, '▲ besser · ● gleich · ▼ schwächer als letztes Mal (bester Arbeitssatz)')
        ),
        openSets > 0 && h('p', { class: 'status status-warning' }, `${plural(openSets, 'nicht abgehakter Satz wird', 'nicht abgehakte Sätze werden')} beim Speichern verworfen.`),
        h('label', { class: 'form-field' }, h('span', { class: 'form-label' }, 'Notiz zum Training'), noteInput),
        h('button', { type: 'button', class: 'btn btn-danger btn-block', onclick: discard }, icon(icons.trash), 'Training löschen')
      ),
      footer: h('button', { type: 'button', class: 'btn btn-primary btn-block', disabled: totalDone === 0, onclick: save },
        totalDone === 0 ? 'Noch kein Satz abgehakt' : 'Training speichern'),
    });
  }

  // ---- Übungen im Training: hinzufügen, ersetzen, entfernen, bearbeiten ----

  const nameOf = (entry) => {
    const exercise = exerciseById.get(entry.exerciseId);
    return exercise ? displayNameWith(exercise, stationOf(entry), gripOf(entry)) : 'Gelöschte Übung';
  };

  // Liste aller Übungen mit Suche; wählt eine aus
  function openExercisePicker({ title, exclude = new Set(), onPick }) {
    const candidates = exercises
      .filter((exercise) => !exercise.archived && !exclude.has(exercise.id))
      .sort((a, b) => a.name.localeCompare(b.name, 'de'));
    const listEl = h('div', { class: 'add-list' });
    const renderList = (query) => {
      const matches = candidates.filter((exercise) => displayName(exercise).toLowerCase().includes(query));
      listEl.replaceChildren(...(matches.length ? matches.map((exercise) =>
        h('button', { type: 'button', class: 'add-row', onclick: async () => { await onPick(exercise); close(); } },
          h('span', { class: 'list-label' }, displayName(exercise)),
          h('span', { class: 'meta' }, groupLabel(exercise.muscleGroup)))
      ) : [h('p', { class: 'hint' }, 'Keine passende Übung.')]));
    };
    const search = h('input', { class: 'field', type: 'search', placeholder: 'Übung suchen', oninput: () => renderList(search.value.trim().toLowerCase()) });
    renderList('');
    const close = openView({ title, content: h('div', { class: 'form' }, search, listEl) });
  }

  function openAddExercise() {
    openExercisePicker({
      title: 'Übung hinzufügen',
      exclude: new Set(entryList.map((entry) => entry.exerciseId)),
      onPick: async (exercise) => {
        const order = Math.max(0, ...entryList.map((entry) => entry.order)) + 1;
        entryList.push(await addEntry(session.id, exercise.id, order));
        await prepareAll();
        focus = nextOpenSet(units.length - 1) ?? focus;
        renderAll();
        scrollToFocus();
      },
    });
  }

  function openEntryMenu(entry) {
    const index = unitIndexOf(entry);
    const unit = units[index];
    const label = unit.kind === 'single' ? '' : unit.kind === 'superset' ? ' (ganzes Superset)' : ' (ganzer Komplex)';
    openSheet({
      title: nameOf(entry),
      actions: [
        index > 0 && { label: `Nach oben${label}`, onClick: () => { setTimeout(() => moveUnit(index, -1), 0); } },
        index < units.length - 1 && { label: `Nach unten${label}`, onClick: () => { setTimeout(() => moveUnit(index, 1), 0); } },
        { label: 'Ersetzen', onClick: () => { setTimeout(() => startReplace(entry, unit), 0); } },
        { label: 'Übung bearbeiten', onClick: () => { setTimeout(() => editExercise(entry), 0); } },
        { label: 'Aus dem Training entfernen', variant: 'danger', onClick: () => { setTimeout(() => removeEntry(entry), 0); } },
      ].filter(Boolean),
    });
  }

  // Reihenfolge im Training ändern: die Einheit (Übung, Superset oder Komplex) wandert als Ganzes
  async function moveUnit(index, delta) {
    const target = index + delta;
    if (target < 0 || target >= units.length) return;
    const reordered = [...units];
    [reordered[index], reordered[target]] = [reordered[target], reordered[index]];
    let order = 0;
    for (const unit of reordered) for (const entry of unit.entries) entry.order = ++order;
    await normalizeEntries();
    // Aufwärmsatz hängt an der ersten Übung je Muskelgruppe → noch offene Vorschläge neu rechnen
    await prepareAll();
    renderAll();
    const moved = units[target];
    requestAnimationFrame(() => list.querySelector(`[data-entry-id="${moved.entries[0].id}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
    toast(delta < 0 ? 'Nach oben verschoben' : 'Nach unten verschoben');
  }

  // Ersetzen, z. B. wenn ein Gerät besetzt ist. Abgehakte Sätze bleiben bei der alten Übung.
  function startReplace(entry, unit) {
    const anyDone = setsOf(entry).some((set) => set.done);
    if (unit?.kind === 'complex' && unit.entries.some((member) => setsOf(member).some((set) => set.done))) {
      toast('Im Komplex sind schon Runden erledigt. Entferne die Bewegung stattdessen.', { variant: 'danger', duration: 3500 });
      return;
    }
    openExercisePicker({
      title: 'Übung ersetzen',
      exclude: new Set([entry.exerciseId]),
      onPick: async (exercise) => {
        const fresh = { stationId: null, gripId: null, equipmentChosen: false, suggestion: undefined, planKey: undefined };
        if (!anyDone) {
          for (const set of setsOf(entry)) await deleteSet(set, []);
          Object.assign(entry, { exerciseId: exercise.id, note: '', ...fresh });
          setsByEntry.set(entry.id, []);
          await put('entries', entry);
          // Im Komplex laufen die anderen Bewegungen parallel: alle neu aufbauen
          if (unit?.kind === 'complex') {
            for (const member of unit.entries) {
              for (const set of setsOf(member)) await deleteSet(set, []);
              setsByEntry.set(member.id, []);
            }
          }
        } else {
          for (const set of setsOf(entry).filter((s) => !s.done)) await deleteSet(set, []);
          const replacement = {
            id: newId(), sessionId: session.id, exerciseId: exercise.id, order: entry.order + 0.5,
            groupId: entry.groupId, groupType: entry.groupType, groupPosition: entry.groupPosition, note: '', ...fresh,
          };
          // Die alte Übung (mit ihren erledigten Sätzen) steht danach allein vor der Gruppe
          if (entry.groupId) {
            const firstOrder = Math.min(...entryList.filter((e) => e.groupId === entry.groupId).map((e) => e.order));
            Object.assign(entry, { order: firstOrder - 0.5, groupId: undefined, groupType: undefined, groupPosition: 1 });
          }
          entryList.push(replacement);
        }
        await normalizeEntries();
        await prepareAll();
        focus = nextOpenSet(0);
        renderAll();
        scrollToFocus();
        toast(`Ersetzt durch ${exercise.name}`, { variant: 'success' });
      },
    });
  }

  async function removeEntry(entry) {
    const done = setsOf(entry).filter((set) => set.done).length;
    if (done) {
      const ok = await confirmSheet({
        title: 'Übung entfernen?',
        text: `${nameOf(entry)} hat ${plural(done, 'abgehakten Satz', 'abgehakte Sätze')}. Sie werden gelöscht.`,
        confirmLabel: 'Entfernen',
      });
      if (!ok) return;
    }
    for (const set of setsOf(entry)) await deleteSet(set, []);
    await remove('entries', entry.id);
    entryList.splice(entryList.indexOf(entry), 1);
    setsByEntry.delete(entry.id);
    await normalizeEntries();
    await prepareAll();
    focus = nextOpenSet(0);
    renderAll();
    toast('Übung entfernt');
  }

  function editExercise(entry) {
    const exercise = exerciseById.get(entry.exerciseId);
    if (!exercise) return;
    openExerciseEditor(exercise, {
      onSaved: async () => {
        exercises = await listExercises();
        exerciseById = new Map(exercises.map((e) => [e.id, e]));
        equipment = await listEquipment();
        equipmentById = new Map(equipment.map((e) => [e.id, e]));
        await prepareAll();
        renderAll();
      },
    });
  }

  // Station wechseln: nur solange noch kein Satz abgehakt ist (eigene Historie je Station)
  async function chooseStation(entry, stationId) {
    if ((entry.stationId ?? null) === stationId) return;
    if (setsOf(entry).some((set) => set.done)) {
      toast('Die Station lässt sich nur vor dem ersten abgehakten Satz wechseln.', { variant: 'danger', duration: 3500 });
      rerender(unitIndexOf(entry));
      return;
    }
    for (const set of setsOf(entry)) await deleteSet(set, []);
    setsByEntry.set(entry.id, []);
    Object.assign(entry, { stationId, equipmentChosen: true, planKey: undefined });
    await put('entries', entry);
    const index = unitIndexOf(entry);
    await prepareUnit(units[index]);
    focus = nextOpenSet(index) ?? focus;
    rerender(index);
  }

  // Griff wechseln geht jederzeit; „Letztes Mal“ zeigt dann bevorzugt diesen Griff
  async function chooseGrip(entry, gripId) {
    Object.assign(entry, { gripId, equipmentChosen: true });
    await put('entries', entry);
    lastByEntry.set(entry.id, await lastExecution(entry.exerciseId, entry.groupPosition, session, entry.stationId ?? null, gripId));
    rerender(unitIndexOf(entry));
  }

  // Station oder Griff direkt im Training anlegen (Name genügt, Foto und Gewichte später in der Sammlung)
  function newEquipmentQuick(entry, exercise, kind) {
    const input = h('input', { class: 'field', type: 'text', placeholder: kind === 'station' ? 'z. B. Kabelturm hinten links' : 'z. B. Seil', autocapitalize: 'sentences' });
    openSheet({
      title: kind === 'station' ? 'Neue Station' : 'Neuer Griff',
      text: kind === 'station'
        ? 'Kommt in deine Geräte-Sammlung. Gewichtsliste und Foto ergänzt du dort.'
        : 'Kommt in deine Geräte-Sammlung.',
      content: input,
      actions: [{
        label: 'Anlegen',
        variant: 'primary',
        onClick: async () => {
          const name = input.value.trim();
          if (!name) {
            toast('Bitte einen Namen eingeben.', { variant: 'danger' });
            return false;
          }
          const base = exerciseById.get(exercise.id);
          const item = newEquipment(kind, kind === 'station' ? { name, type: base.type, steps: base.steps ?? null } : { name });
          await saveEquipment(item);
          equipment = await listEquipment();
          equipmentById = new Map(equipment.map((e) => [e.id, e]));
          // Eingeschränkte Auswahl der Übung um das neue Gerät erweitern
          const listKey = kind === 'station' ? 'stationIds' : 'gripIds';
          if (base[listKey]?.length) {
            const updated = { ...base, [listKey]: [...base[listKey], item.id] };
            await saveExercise(updated);
            exerciseById.set(updated.id, updated);
            exercises = exercises.map((e) => (e.id === updated.id ? updated : e));
          }
          if (kind === 'station') await chooseStation(entry, item.id);
          else await chooseGrip(entry, item.id);
          return true;
        },
      }],
    });
    setTimeout(() => input.focus(), 300);
  }

  // ---- Bildschirm an lassen, solange das Training offen ist ----

  let wakeLock = null;
  const requestWakeLock = async () => {
    try {
      wakeLock = await navigator.wakeLock?.request('screen');
    } catch {
      wakeLock = null;
    }
  };
  const onVisible = () => document.visibilityState === 'visible' && requestWakeLock();
  if (live) {
    requestWakeLock();
    document.addEventListener('visibilitychange', onVisible);
  }

  focus = nextOpenSet(0);
  renderAll();

  const header = h('div', { class: 'active-header' },
    h('p', { class: 'eyebrow' }, (session.muscleGroups ?? []).map(groupLabel).join(' · ')),
    h('p', { class: 'meta' }, `${live ? 'Gestartet am' : 'Training vom'} ${formatDate(session.date)} · wird automatisch gespeichert`)
  );
  const addButton = h('button', { type: 'button', class: 'btn btn-ghost btn-block', onclick: openAddExercise }, icon(icons.plus), 'Übung hinzufügen');

  const closeTraining = openView({
    title: live ? 'Training' : 'Training bearbeiten',
    content: h('div', { class: 'active' }, header, list, addButton),
    footer: h('div', { class: 'active-footer' },
      live && timer.el,
      h('button', { type: 'button', class: `btn ${live ? 'btn-secondary' : 'btn-primary'} btn-block`, onclick: openFinish }, live ? 'Training beenden' : 'Fertig')
    ),
    onClose: () => {
      document.removeEventListener('visibilitychange', onVisible);
      wakeLock?.release?.();
      timer.destroy();
      onChanged?.();
    },
  });
  scrollToFocus();
}
