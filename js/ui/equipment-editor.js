// Station oder Griff der Geräte-Sammlung anlegen und bearbeiten.
// Stationen (z. B. Kabeltürme) haben ihre eigene Erfassung: Gewichtsliste, gleichmäßige Schritte oder Stufen.
import { h, icon } from './dom.js';
import { icons } from './icons.js';
import { openView } from './view.js';
import { confirmSheet } from './sheet.js';
import { toast } from './toast.js';
import { segmented, pills, toggleRow, field, formSection } from './controls.js';
import { resizePhoto, photoUrl } from './photo.js';
import { formatNumber } from './format.js';
import { kgStepsField } from './steps-field.js';
import { parseLevels } from './exercise-editor.js';
import { EXERCISE_TYPES, DEFAULT_KG_STEPS } from '../models/exercises.js';
import { EQUIPMENT_KINDS, newEquipment, saveEquipment, equipmentInUse, deleteEquipment } from '../models/equipment.js';

const DEFAULT_DIRECTION = { assisted: 'down', band: 'down', level: 'up' };

// Kurzbeschreibung der Erfassung, z. B. „Gewicht · 7 Gewichte 15–42 kg“
export function recordingSummary(item) {
  if (!item.type) return 'Gewichte wie die Übung';
  const typeLabel = EXERCISE_TYPES.find((t) => t.id === item.type)?.label ?? item.type;
  const steps = item.steps;
  if (!steps) return typeLabel;
  if (Array.isArray(steps.levels)) return steps.levels.length ? `${typeLabel} · Stufen ${steps.levels[0]}–${steps.levels.at(-1)}` : `${typeLabel} · Stufen fehlen`;
  if (Array.isArray(steps.weights)) return `${typeLabel} · ${steps.weights.length} Gewichte ${formatNumber(steps.weights[0])}–${formatNumber(steps.weights.at(-1))} kg`;
  return `${typeLabel} · ${formatNumber(steps.min)}–${formatNumber(steps.max)} kg, Schritt ${formatNumber(steps.step)}`;
}

export function openEquipmentEditor(existing, { kind = existing?.kind ?? 'station', onSaved } = {}) {
  const isNew = !existing;
  const item = structuredClone(existing ?? newEquipment(kind));
  const kindInfo = EQUIPMENT_KINDS.find((k) => k.id === item.kind);
  const isStation = item.kind === 'station';

  const state = {
    name: item.name,
    photo: item.photo,
    setupNotes: item.setupNotes ?? '',
    ownRecording: Boolean(item.type),
    type: item.type ?? 'weight',
    mode: Array.isArray(item.steps?.levels) ? 'levels' : 'kg',
    levelText: (item.steps?.levels ?? []).join(', '),
    direction: item.steps?.harderDirection ?? DEFAULT_DIRECTION[item.type] ?? 'up',
  };
  let kgField = kgStepsField(item.steps?.step != null || item.steps?.weights ? item.steps : null, DEFAULT_KG_STEPS[state.type] ?? DEFAULT_KG_STEPS.weight);

  // Foto
  const preview = h('div', { class: 'photo-picker-preview' });
  const input = h('input', { type: 'file', accept: 'image/*', hidden: true });
  const removeBtn = h('button', { type: 'button', class: 'photo-remove', 'aria-label': 'Foto entfernen' }, icon(icons.close));
  const renderPhoto = () => {
    preview.style.backgroundImage = state.photo ? `url("${photoUrl(state.photo)}")` : '';
    preview.classList.toggle('has-photo', Boolean(state.photo));
    removeBtn.hidden = !state.photo;
  };
  input.addEventListener('change', async () => {
    const file = input.files[0];
    input.value = '';
    if (!file) return;
    try {
      state.photo = await resizePhoto(file);
      renderPhoto();
    } catch (error) {
      toast(error.message, { variant: 'danger' });
    }
  });
  removeBtn.addEventListener('click', (event) => {
    event.stopPropagation();
    state.photo = null;
    renderPhoto();
  });
  renderPhoto();

  // Erfassung der Station
  const recordingBox = h('div', { class: 'stack-sm' });
  const levelMode = () => state.type === 'band' || state.type === 'level' || (state.type === 'assisted' && state.mode === 'levels');
  const renderRecording = () => {
    if (!state.ownRecording) {
      recordingBox.replaceChildren(h('p', { class: 'hint' }, 'Ohne eigene Gewichte gelten die Gewichtsstufen der jeweiligen Übung.'));
      return;
    }
    const parts = [pills(EXERCISE_TYPES, state.type, (type) => {
      state.type = type;
      if (DEFAULT_DIRECTION[type]) state.direction = DEFAULT_DIRECTION[type];
      kgField = kgStepsField(null, DEFAULT_KG_STEPS[type] ?? DEFAULT_KG_STEPS.weight);
      renderRecording();
    })];
    if (state.type === 'assisted') {
      parts.push(segmented([{ id: 'kg', label: 'In kg' }, { id: 'levels', label: 'In Stufen' }], state.mode, (mode) => { state.mode = mode; renderRecording(); }));
    }
    if (state.type === 'time') {
      parts.push(h('p', { class: 'hint' }, 'Erfasst werden Sekunden.'));
    } else if (levelMode()) {
      parts.push(
        field(state.type === 'band' ? 'Bänder' : 'Stufen', h('input', {
          class: 'field', type: 'text', value: state.levelText, placeholder: 'z. B. 1-12',
          oninput: (event) => { state.levelText = event.target.value; },
        })),
        field('Schwerer ist', segmented([{ id: 'up', label: 'Höhere Stufe' }, { id: 'down', label: 'Niedrigere Stufe' }], state.direction, (value) => { state.direction = value; }))
      );
    } else {
      parts.push(kgField.el);
    }
    recordingBox.replaceChildren(...parts);
  };
  renderRecording();

  const nameField = h('input', {
    class: 'field', type: 'text', value: state.name, autocapitalize: 'sentences',
    placeholder: isStation ? 'z. B. Kabelturm hinten links' : 'z. B. Seil',
    oninput: (event) => { state.name = event.target.value; },
  });

  const save = async () => {
    const name = state.name.trim();
    if (!name) {
      toast('Bitte einen Namen eingeben.', { variant: 'danger' });
      return;
    }
    let type = null;
    let steps = null;
    if (isStation && state.ownRecording) {
      type = state.type;
      if (levelMode()) {
        const levels = parseLevels(state.levelText);
        if (levels.length < 2) {
          toast('Bitte mindestens zwei Stufen eingeben.', { variant: 'danger' });
          return;
        }
        steps = { levels, harderDirection: state.direction };
      } else if (state.type !== 'time') {
        steps = kgField.read();
        if (!steps) return;
      }
    }
    const saved = { ...item, name, photo: state.photo ?? null, setupNotes: state.setupNotes.trim(), type, steps };
    await saveEquipment(saved);
    toast(isNew ? `${kindInfo.one} angelegt` : `${kindInfo.one} gespeichert`, { variant: 'success' });
    close();
    onSaved?.(saved);
  };

  const manageBox = h('div', { class: 'stack-sm' });
  if (!isNew) {
    manageBox.append(h('button', {
      type: 'button', class: 'btn btn-secondary btn-block',
      onclick: async () => {
        await saveEquipment({ ...existing, archived: !existing.archived });
        toast(existing.archived ? 'Wiederhergestellt' : 'Archiviert', { variant: 'success' });
        close();
        onSaved?.();
      },
    }, icon(icons.archive), existing.archived ? 'Wiederherstellen' : 'Archivieren'));
    equipmentInUse(existing).then((used) => {
      if (used) {
        manageBox.append(h('p', { class: 'hint' }, 'Wird in Trainings verwendet. Kann archiviert, aber nicht gelöscht werden.'));
        return;
      }
      manageBox.append(h('button', {
        type: 'button', class: 'btn btn-danger btn-block',
        onclick: async () => {
          const ok = await confirmSheet({ title: `${kindInfo.one} löschen?`, text: `„${existing.name}“ wird endgültig gelöscht.`, confirmLabel: 'Löschen' });
          if (!ok) return;
          await deleteEquipment(existing);
          toast('Gelöscht', { variant: 'success' });
          close();
          onSaved?.();
        },
      }, icon(icons.trash), 'Löschen'));
    });
  }

  const close = openView({
    title: isNew ? `Neue ${kindInfo.one === 'Griff' ? 'Griff' : 'Station'}`.replace('Neue Griff', 'Neuer Griff') : `${kindInfo.one} bearbeiten`,
    content: h('div', { class: 'form' },
      h('div', { class: 'photo-picker', role: 'button', tabindex: '0', onclick: () => input.click() },
        preview, h('span', { class: 'photo-picker-label' }, icon(icons.camera), 'Foto aufnehmen oder wählen'), removeBtn, input),
      formSection(null,
        field('Name', nameField),
        field('Einstellungen / Hinweise', h('textarea', {
          class: 'field field-area', rows: 2, value: state.setupNotes,
          placeholder: isStation ? 'z. B. Rolle ganz unten' : 'z. B. nur am Turm vorne',
          oninput: (event) => { state.setupNotes = event.target.value; },
        }))
      ),
      isStation && formSection('Gewichte dieser Station',
        toggleRow('Eigene Gewichte', state.ownRecording, (value) => { state.ownRecording = value; renderRecording(); }, 'Z. B. Gewichtsliste des Kabelturms mit seinen echten Sprüngen'),
        recordingBox
      ),
      !isNew && formSection('Verwalten', manageBox)
    ),
    footer: h('button', { type: 'button', class: 'btn btn-primary btn-block', onclick: save }, isNew ? 'Anlegen' : 'Speichern'),
  });
  if (isNew) setTimeout(() => nameField.focus(), 300);
}
