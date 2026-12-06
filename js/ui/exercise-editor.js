// Übung anlegen und bearbeiten (SPEC.md, Abschnitt 6.4). Ziel: in ca. 30 Sekunden angelegt.
import { h, icon } from './dom.js';
import { icons } from './icons.js';
import { openView } from './view.js';
import { confirmSheet, openSheet } from './sheet.js';
import { toast } from './toast.js';
import { segmented, pills, toggleRow, ratingDots, field, formSection } from './controls.js';
import { resizePhoto, photoUrl } from './photo.js';
import { formatNumber, parseDecimal } from './format.js';
import { MUSCLE_GROUPS, MUSCLES } from '../models/muscles.js';
import {
  CATEGORIES, EXERCISE_TYPES, SETUP_TIMES, DEFAULT_KG_STEPS,
  newExercise, saveExercise, setArchived, deleteExercise, hasHistory, listExercises, displayName, mergeExercises,
} from '../models/exercises.js';
import { DEFAULT_SETTINGS, getSettings, updateSettings } from '../models/settings.js';
import { patternsForGroup, newCustomPattern } from '../models/patterns.js';
import { numberStepper } from './set-row.js';
import { kgStepsField } from './steps-field.js';
import { bodyMap } from './body-map.js';
import { saveInternalBackup } from '../db.js';
import { listEquipment, stationFromExercise } from '../models/equipment.js';

// Standard-Richtung je Typ: Band = schwächeres Band ist schwerer, Assistenz = weniger ist schwerer
const DEFAULT_DIRECTION = { assisted: 'down', band: 'down', level: 'up' };

// "1-5, 7" → [1, 2, 3, 4, 5, 7]; Text bleibt Text ("leicht, mittel")
export function parseLevels(text) {
  return text.split(',').map((part) => part.trim()).filter(Boolean).flatMap((part) => {
    const range = part.match(/^(\d+)\s*-\s*(\d+)$/);
    if (range) {
      const [from, to] = [Number(range[1]), Number(range[2])];
      const step = from <= to ? 1 : -1;
      return Array.from({ length: Math.abs(to - from) + 1 }, (_, i) => from + i * step);
    }
    const number = parseDecimal(part);
    return number ?? part;
  });
}

export function openExerciseEditor(existing, { defaults = {}, onSaved } = {}) {
  const isNew = !existing;
  const draft = structuredClone(existing ?? newExercise(defaults));
  // Eingaben für beide Erfassungsarten merken, damit ein Typwechsel nichts verliert
  const kgBasedSteps = draft.steps?.step != null || Array.isArray(draft.steps?.weights);
  let kgField = kgStepsField(kgBasedSteps ? draft.steps : null, DEFAULT_KG_STEPS[draft.type] ?? DEFAULT_KG_STEPS.weight);
  let levelText = draft.steps?.levels?.map((level) => (typeof level === 'number' ? formatNumber(level) : level)).join(', ') ?? '';
  let direction = draft.steps?.harderDirection ?? DEFAULT_DIRECTION[draft.type] ?? 'up';
  let assistedMode = draft.type === 'assisted' && draft.steps?.levels ? 'levels' : 'kg';
  let photo = draft.photo;
  let photoChanged = false;

  // Foto
  const photoPreview = h('div', { class: 'photo-picker-preview' });
  const photoInput = h('input', { type: 'file', accept: 'image/*', hidden: true });
  const removePhotoBtn = h('button', { type: 'button', class: 'photo-remove', 'aria-label': 'Foto entfernen' }, icon(icons.close));
  const renderPhoto = () => {
    photoPreview.style.backgroundImage = photo ? `url("${photoUrl(photo)}")` : '';
    photoPreview.classList.toggle('has-photo', Boolean(photo));
    removePhotoBtn.hidden = !photo;
  };
  photoInput.addEventListener('change', async () => {
    const file = photoInput.files[0];
    photoInput.value = '';
    if (!file) return;
    try {
      photo = await resizePhoto(file);
      photoChanged = true;
      renderPhoto();
    } catch (error) {
      toast(error.message, { variant: 'danger' });
    }
  });
  removePhotoBtn.addEventListener('click', (event) => {
    event.stopPropagation();
    photo = null;
    photoChanged = true;
    renderPhoto();
  });
  const photoPicker = h('div', { class: 'photo-picker', role: 'button', tabindex: '0', onclick: () => photoInput.click() },
    photoPreview,
    h('span', { class: 'photo-picker-label' }, icon(icons.camera), 'Foto aufnehmen oder wählen'),
    removePhotoBtn,
    photoInput
  );
  renderPhoto();

  // Name und Ort
  const nameInput = h('input', { class: 'field', type: 'text', value: draft.name, placeholder: 'z. B. Latziehen', autocapitalize: 'sentences', enterKeyHint: 'next' });
  const locationInput = h('input', { class: 'field', type: 'text', value: draft.location ?? '', placeholder: 'z. B. Phoenix oder oben', enterKeyHint: 'done' });

  // Gewichtsstufen bzw. Stufenliste, abhängig vom Typ
  const stepsBox = h('div', { class: 'stack-sm' });
  const renderSteps = () => {
    const type = draft.type;
    const parts = [];
    if (type === 'assisted') {
      parts.push(segmented([{ id: 'kg', label: 'In kg' }, { id: 'levels', label: 'In Stufen' }], assistedMode, (mode) => {
        assistedMode = mode;
        renderSteps();
      }));
    }
    const levelMode = type === 'band' || type === 'level' || (type === 'assisted' && assistedMode === 'levels');
    if (type === 'time') {
      parts.push(h('p', { class: 'hint' }, 'Erfasst werden Sekunden. Fortschritt = länger halten.'));
    } else if (levelMode) {
      const placeholder = type === 'band' ? 'z. B. 4, 8, 12 oder leicht, mittel, schwer' : 'z. B. 1-12';
      parts.push(
        field(type === 'band' ? 'Bänder' : 'Stufen',
          h('input', { class: 'field', type: 'text', value: levelText, placeholder, oninput: (event) => { levelText = event.target.value; } }),
          'Mit Komma trennen. Bereiche wie 1-12 gehen auch.'),
        field('Schwerer ist', segmented([
          { id: 'up', label: 'Höhere Stufe' },
          { id: 'down', label: 'Niedrigere Stufe' },
        ], direction, (value) => { direction = value; }))
      );
    } else {
      const unit = type === 'assisted' ? 'Assistenz in kg' : type === 'bodyweight' ? 'Zusatzgewicht in kg' : 'Gewicht in kg';
      parts.push(h('p', { class: 'form-label' }, unit), kgField.el);
    }
    stepsBox.replaceChildren(...parts);
  };

  const typePills = pills(EXERCISE_TYPES, draft.type, (type) => {
    draft.type = type;
    if (DEFAULT_KG_STEPS[type] && !existing) kgField = kgStepsField(null, DEFAULT_KG_STEPS[type]);
    if (!draft.steps?.harderDirection) direction = DEFAULT_DIRECTION[type] ?? 'up';
    renderSteps();
  });
  renderSteps();

  // Bewegungsmuster passend zur Muskelgruppe (z. B. Rücken: Ziehen von oben / von vorne)
  const patternBox = h('div', { class: 'stack-sm' });
  let settingsCache = null;
  const renderPatterns = async () => {
    settingsCache ??= await getSettings();
    const options = patternsForGroup(draft.muscleGroup, settingsCache);
    if (draft.pattern && !options.some((pattern) => pattern.id === draft.pattern)) draft.pattern = null;
    patternBox.replaceChildren(
      h('div', { class: 'pills' },
        options.map((pattern) => h('button', {
          type: 'button',
          class: `pill${pattern.id === draft.pattern ? ' is-active' : ''}`,
          'aria-pressed': String(pattern.id === draft.pattern),
          onclick: () => {
            draft.pattern = draft.pattern === pattern.id ? null : pattern.id;
            renderPatterns();
          },
        }, pattern.label)),
        h('button', { type: 'button', class: 'pill pill-add', onclick: addCustomPattern }, icon(icons.plus), 'Eigenes')),
      h('p', { class: 'hint' }, draft.pattern
        ? 'Im Training wählst du je Muster eine Übung. Nochmal tippen hebt die Zuordnung auf.'
        : 'Ohne Muster steht die Übung im Training unter „Ohne Muster“.'));
  };
  const addCustomPattern = () => {
    const input = h('input', { class: 'field', type: 'text', placeholder: 'z. B. Pullover', autocapitalize: 'sentences' });
    openSheet({
      title: 'Eigenes Bewegungsmuster',
      content: h('div', { class: 'form' }, input, h('p', { class: 'hint' }, 'Gilt für die Muskelgruppe, die oben gewählt ist.')),
      actions: [{
        label: 'Anlegen',
        variant: 'primary',
        onClick: async () => {
          if (!input.value.trim()) {
            toast('Bitte einen Namen eingeben.', { variant: 'danger' });
            return false;
          }
          const pattern = newCustomPattern(draft.muscleGroup, input.value);
          settingsCache = await updateSettings({ customPatterns: [...(settingsCache.customPatterns ?? []), pattern] });
          draft.pattern = pattern.id;
          renderPatterns();
          return true;
        },
      }],
    });
    setTimeout(() => input.focus(), 300);
  };
  renderPatterns();

  // Spürgefühl (SPEC 6.4): Muskel auf der Körperkarte antippen, darunter Bewertung 1–5.
  // Die Liste aller Muskeln bleibt aufklappbar als Alternative.
  const feel = new Map(draft.feel.map(({ muscleId, rating }) => [muscleId, rating]));
  const feelBox = h('div', { class: 'feel-box' });
  let selectedMuscle = null;
  const muscleRow = (muscle) => h('div', { class: 'feel-row' },
    h('span', { class: 'feel-label' }, muscle.label),
    ratingDots(feel.get(muscle.id) ?? 0, (rating) => {
      rating ? feel.set(muscle.id, rating) : feel.delete(muscle.id);
      renderFeel();
    }, muscle.label)
  );
  const renderFeel = () => {
    const own = MUSCLES.filter((muscle) => muscle.group === draft.muscleGroup);
    selectedMuscle ??= own[0]?.id ?? null;
    const selected = MUSCLES.find((muscle) => muscle.id === selectedMuscle);
    const rated = MUSCLES.filter((muscle) => feel.has(muscle.id));
    const list = h('details', { class: 'feel-more' },
      h('summary', {}, 'Alle Muskeln als Liste'),
      MUSCLE_GROUPS.map((group) => h('div', { class: 'feel-group' },
        h('p', { class: 'feel-group-title' }, group.label),
        h('div', { class: 'feel-list' }, MUSCLES.filter((muscle) => muscle.group === group.id).map(muscleRow))
      )));
    feelBox.replaceChildren(
      bodyMap({
        levels: feel,
        selected: selectedMuscle,
        onTap: (id) => {
          selectedMuscle = id;
          renderFeel();
        },
      }),
      selected && h('div', { class: 'feel-selected' }, muscleRow(selected)),
      rated.length
        ? h('div', { class: 'feel-chips' }, rated.map((muscle) => h('button', {
          type: 'button',
          class: `feel-chip${muscle.id === selectedMuscle ? ' is-active' : ''}`,
          onclick: () => { selectedMuscle = muscle.id; renderFeel(); },
        }, muscle.label, h('span', { class: 'feel-chip-rating num' }, String(feel.get(muscle.id))))))
        : h('p', { class: 'hint' }, 'Noch nichts markiert. Ohne Angabe zählt die ganze Muskelgruppe.'),
      list
    );
  };
  renderFeel();

  const setupNotesInput = h('textarea', { class: 'field field-area', rows: 2, placeholder: 'z. B. Sitz 4, Griff weit', value: draft.setupNotes ?? '' });

  // Eigene Wiederholungsbereiche (SPEC 4.1 repRanges), z. B. 15–20 für Liegestütz
  let customRanges = Boolean(draft.repRanges);
  const ranges = structuredClone(draft.repRanges ?? { volume: DEFAULT_SETTINGS.volumeRange, intense: DEFAULT_SETTINGS.intenseRange });
  const rangesBox = h('div', { class: 'stack-sm' });
  const rangeRow = (label, part, key) => h('div', { class: 'threshold-row' },
    h('span', { class: 'threshold-label' }, label),
    numberStepper({ value: ranges[part][key], step: 1, min: 1, max: 60, unit: 'Wdh.', label, decimals: false, onChange: (value) => { ranges[part][key] = value; } })
  );
  const renderRanges = () => {
    rangesBox.replaceChildren(...(customRanges ? [
      rangeRow('Volumensatz von', 'volume', 'min'),
      rangeRow('Volumensatz bis', 'volume', 'max'),
      rangeRow('Intensivsätze von', 'intense', 'min'),
      rangeRow('Intensivsätze bis', 'intense', 'max'),
    ] : []));
  };
  renderRanges();

  // Station und Griff aus der Geräte-Sammlung (z. B. Kabeltürme, Seil). Leere Auswahl = alle.
  const equip = {
    useStations: Boolean(draft.useStations),
    useGrips: Boolean(draft.useGrips),
    stationIds: new Set(draft.stationIds ?? []),
    gripIds: new Set(draft.gripIds ?? []),
  };
  const equipmentBox = h('div', { class: 'stack-sm' });
  let equipmentList = [];
  const renderEquipment = () => {
    const part = (kind, enabledKey, idsKey, label, hint) => {
      const items = equipmentList.filter((item) => item.kind === kind && !item.archived).sort((a, b) => a.name.localeCompare(b.name, 'de'));
      const ids = equip[idsKey];
      return [
        toggleRow(label, equip[enabledKey], (value) => { equip[enabledKey] = value; renderEquipment(); }, hint),
        equip[enabledKey] && (items.length
          ? h('div', { class: 'stack-sm equipment-choice' },
            h('p', { class: 'hint' }, ids.size ? 'Nur die markierten kommen infrage.' : 'Alle kommen infrage. Tippe an, um einzuschränken.'),
            h('div', { class: 'pills' }, items.map((item) => h('button', {
              type: 'button',
              class: `pill${ids.has(item.id) ? ' is-active' : ''}`,
              onclick: () => {
                ids.has(item.id) ? ids.delete(item.id) : ids.add(item.id);
                renderEquipment();
              },
            }, item.name))))
          : h('p', { class: 'hint' }, `Noch keine ${kind === 'station' ? 'Stationen' : 'Griffe'} in der Sammlung. Lege sie unter Übungen → Geräte an oder direkt im Training mit „+ Neu“.`)),
      ];
    };
    equipmentBox.replaceChildren(...[
      ...part('station', 'useStations', 'stationIds', 'Station im Training wählen', 'Z. B. welcher Kabelturm. Gewichte und Historie gelten je Station.'),
      ...part('grip', 'useGrips', 'gripIds', 'Griff im Training wählen', 'Wird mitgespeichert und bei „Letztes Mal“ angezeigt.'),
    ].filter(Boolean));
  };
  listEquipment().then((list) => {
    equipmentList = list;
    renderEquipment();
  });
  renderEquipment();

  // Speichern mit Prüfung
  const save = async () => {
    const name = nameInput.value.trim();
    if (!name) {
      toast('Bitte einen Namen eingeben.', { variant: 'danger' });
      nameInput.focus();
      return;
    }

    const type = draft.type;
    const levelMode = type === 'band' || type === 'level' || (type === 'assisted' && assistedMode === 'levels');
    let steps = null;
    if (levelMode) {
      const levels = parseLevels(levelText);
      if (levels.length < 2) {
        toast('Bitte mindestens zwei Stufen eingeben.', { variant: 'danger' });
        return;
      }
      steps = { levels, harderDirection: direction };
    } else if (type !== 'time') {
      steps = kgField.read();
      if (!steps) return;
    }

    if (customRanges) {
      const broken = ['volume', 'intense'].some((part) => ranges[part].min == null || ranges[part].max == null || ranges[part].min > ranges[part].max);
      if (broken) {
        toast('Wiederholungsbereiche prüfen: „von“ darf nicht größer als „bis“ sein.', { variant: 'danger' });
        return;
      }
    }

    const exercise = {
      ...draft,
      repRanges: customRanges ? ranges : undefined,
      useStations: equip.useStations,
      stationIds: [...equip.stationIds],
      useGrips: equip.useGrips,
      gripIds: [...equip.gripIds],
      name,
      location: locationInput.value.trim(),
      photo: photoChanged ? photo : draft.photo,
      steps,
      setupNotes: setupNotesInput.value.trim(),
      feel: [...feel].map(([muscleId, rating]) => ({ muscleId, rating })),
    };
    await saveExercise(exercise);
    toast(isNew ? 'Übung angelegt' : 'Übung gespeichert', { variant: 'success' });
    close();
    onSaved?.(exercise);
  };

  // Archivieren oder löschen (nur bestehende Übungen)
  const manageBox = h('div', { class: 'stack-sm' });
  if (!isNew) {
    manageBox.append(h('button', {
      type: 'button',
      class: 'btn btn-secondary btn-block',
      onclick: async () => {
        await setArchived(existing, !existing.archived);
        toast(existing.archived ? 'Übung wiederhergestellt' : 'Übung archiviert', { variant: 'success' });
        close();
        onSaved?.();
      },
    }, icon(icons.archive), existing.archived ? 'Wiederherstellen' : 'Archivieren'));

    manageBox.append(h('button', {
      type: 'button',
      class: 'btn btn-secondary btn-block',
      onclick: () => openMergePicker(),
    }, icon(icons.link), 'Mit anderer Übung zusammenführen'));

    hasHistory(existing.id).then((history) => {
      if (history) {
        manageBox.append(h('p', { class: 'hint' }, 'Diese Übung hat eine Historie. Sie kann archiviert, aber nicht gelöscht werden.'));
        return;
      }
      manageBox.append(h('button', {
        type: 'button',
        class: 'btn btn-danger btn-block',
        onclick: async () => {
          const ok = await confirmSheet({ title: 'Übung löschen?', text: `„${existing.name}“ wird endgültig gelöscht.`, confirmLabel: 'Löschen' });
          if (!ok) return;
          await deleteExercise(existing.id);
          toast('Übung gelöscht', { variant: 'success' });
          close();
          onSaved?.();
        },
      }, icon(icons.trash), 'Löschen'));
    });
  }

  // Diese Übung (mit ihrer Historie) als Variante an eine andere Übung hängen
  async function openMergePicker() {
    const candidates = (await listExercises())
      .filter((exercise) => exercise.id !== existing.id && !exercise.archived)
      .sort((a, b) => a.name.localeCompare(b.name, 'de'));
    const listEl = h('div', { class: 'add-list' }, candidates.length
      ? candidates.map((target) => h('button', {
        type: 'button', class: 'add-row',
        onclick: async () => {
          const ok = await confirmSheet({
            title: 'Übungen zusammenführen?',
            text: `Die ganze Historie von „${displayName(existing)}“ wandert zu „${target.name}“. ${existing.useStations ? 'Die Stationen bleiben erhalten.' : `„${existing.location || existing.name}“ wird eine Station mit den bisherigen Gewichten.`} „${existing.name}“ verschwindet aus der Übungsliste.`,
            confirmLabel: 'Zusammenführen',
            variant: 'primary',
          });
          if (!ok) return;
          await saveInternalBackup('Vor Zusammenführen von Übungen');
          await mergeExercises(existing, target, { stationFor: stationFromExercise });
          toast(`Zusammengeführt mit ${target.name}`, { variant: 'success' });
          closePicker();
          close();
          onSaved?.();
        },
      }, h('span', { class: 'list-label' }, displayName(target)), h('span', { class: 'meta' }, 'wählen ›')))
      : [h('p', { class: 'hint' }, 'Keine andere Übung vorhanden.')]);
    const closePicker = openView({
      title: 'Zusammenführen mit …',
      content: h('div', { class: 'form' }, h('p', { class: 'hint' }, `Wähle die Übung, in die „${existing.name}“ mit ihrer Historie übergehen soll.`), listEl),
    });
  }

  const content = h('div', { class: 'form' },
    photoPicker,
    formSection(null,
      field('Name', nameInput),
      field('Ort oder Hersteller', locationInput, 'Optional. Anzeige: „Latziehen · Phoenix“')
    ),
    formSection('Einordnung',
      segmented(CATEGORIES, draft.category, (category) => { draft.category = category; }),
      h('p', { class: 'form-label' }, 'Muskelgruppe'),
      pills(MUSCLE_GROUPS, draft.muscleGroup, (group) => {
        draft.muscleGroup = group;
        selectedMuscle = null;
        renderFeel();
        renderPatterns();
      }),
      h('p', { class: 'form-label' }, 'Bewegungsmuster'),
      patternBox
    ),
    formSection('Erfassung',
      typePills,
      stepsBox,
      toggleRow('Einseitig', draft.unilateral, (value) => { draft.unilateral = value; }, 'Wiederholungen pro Seite')
    ),
    formSection('Wo spüre ich es?',
      h('p', { class: 'hint' }, 'Muskel antippen, dann bewerten: 1 = kaum, 5 = sehr stark. Nochmal tippen setzt zurück.'),
      feelBox
    ),
    formSection('Aufbau',
      h('p', { class: 'form-label' }, 'Aufbauzeit'),
      segmented(SETUP_TIMES, draft.setupTime, (value) => { draft.setupTime = value; }),
      field('Einstellungen am Gerät', setupNotesInput),
      toggleRow('Rücken-Plus', draft.backPlus, (value) => { draft.backPlus = value; }, 'Als Zusatzübung für den Rücken vorschlagen')
    ),
    formSection('Station & Griff',
      equipmentBox
    ),
    formSection('Wiederholungen',
      toggleRow('Eigene Wiederholungsbereiche', customRanges, (value) => { customRanges = value; renderRanges(); }, `Statt Standard ${DEFAULT_SETTINGS.volumeRange.min}–${DEFAULT_SETTINGS.volumeRange.max} / ${DEFAULT_SETTINGS.intenseRange.min}–${DEFAULT_SETTINGS.intenseRange.max}, z. B. für Liegestütz`),
      rangesBox
    ),
    !isNew && formSection('Verwalten', manageBox)
  );

  const close = openView({
    title: isNew ? 'Neue Übung' : 'Übung bearbeiten',
    content,
    footer: h('button', { type: 'button', class: 'btn btn-primary btn-block', onclick: save }, isNew ? 'Übung anlegen' : 'Speichern'),
  });

  if (isNew) setTimeout(() => nameInput.focus(), 300);
}
