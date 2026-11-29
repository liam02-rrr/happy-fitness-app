// Eingabe der Gewichtsstufen einer Übung oder Variante: gleichmäßig (von/bis/Schritt) oder als
// Gewichtsliste für Geräte mit ungleichmäßigen Sprüngen (z. B. 5, 9, 14, 18, 23).
import { h } from './dom.js';
import { segmented, field } from './controls.js';
import { toast } from './toast.js';
import { formatNumber, parseDecimal } from './format.js';
import { parseWeightList, generateWeightList, smallestGap } from '../models/exercises.js';

export function kgStepsField(initial, defaults) {
  const state = {
    mode: Array.isArray(initial?.weights) && initial.weights.length ? 'list' : 'even',
    even: { ...defaults, ...(initial?.step != null && !initial?.weights ? initial : {}) },
    listText: (initial?.weights ?? []).map(formatNumber).join(', '),
    pattern: { start: initial?.weights?.[0] ?? defaults.min, jumps: '4, 5', max: initial?.weights?.at(-1) ?? defaults.max },
  };
  const el = h('div', { class: 'stack-sm' });

  const numberInput = (target, key) => h('input', {
    class: 'field field-num num', type: 'text', inputMode: 'decimal', value: target[key] != null ? formatNumber(target[key]) : '',
    oninput: (event) => { target[key] = parseDecimal(event.target.value); },
  });

  function render() {
    const parts = [segmented([{ id: 'even', label: 'Gleichmäßig' }, { id: 'list', label: 'Gewichtsliste' }], state.mode, (mode) => {
      state.mode = mode;
      render();
    })];
    if (state.mode === 'even') {
      parts.push(h('div', { class: 'triple' },
        field('Von', numberInput(state.even, 'min')),
        field('Bis', numberInput(state.even, 'max')),
        field('Schritt', numberInput(state.even, 'step'))));
    } else {
      const listInput = h('input', {
        class: 'field', type: 'text', inputMode: 'decimal', value: state.listText, placeholder: 'z. B. 5, 9, 14, 18, 23',
        oninput: (event) => { state.listText = event.target.value; },
      });
      const jumpsInput = h('input', {
        class: 'field field-num', type: 'text', value: state.pattern.jumps, placeholder: '4, 5',
        oninput: (event) => { state.pattern.jumps = event.target.value; },
      });
      parts.push(
        field('Verfügbare Gewichte (kg)', listInput, 'Für Geräte mit ungleichmäßigen Sprüngen. Mit Komma trennen.'),
        h('div', { class: 'pattern-box' },
          h('p', { class: 'form-label' }, 'Oder aus Muster erzeugen'),
          h('div', { class: 'triple' },
            field('Start', numberInput(state.pattern, 'start')),
            field('Sprünge', jumpsInput),
            field('Bis', numberInput(state.pattern, 'max'))),
          h('button', {
            type: 'button', class: 'btn btn-ghost btn-block',
            onclick: () => {
              const jumps = state.pattern.jumps.split(/[\s,;]+/).map(parseDecimal).filter((value) => value > 0);
              const list = generateWeightList(state.pattern.start, jumps, state.pattern.max);
              if (list.length < 2) {
                toast('Bitte Start, Sprünge (z. B. 4, 5) und Bis prüfen.', { variant: 'danger' });
                return;
              }
              state.listText = list.map(formatNumber).join(', ');
              listInput.value = state.listText;
            },
          }, 'Liste erzeugen'))
      );
    }
    el.replaceChildren(...parts);
  }
  render();

  // Gültige Stufen oder null (mit Meldung)
  function read() {
    if (state.mode === 'list') {
      const weights = parseWeightList(state.listText);
      if (weights.length < 2) {
        toast('Bitte mindestens zwei Gewichte in die Liste eintragen.', { variant: 'danger' });
        return null;
      }
      return { weights, min: weights[0], max: weights.at(-1), step: smallestGap(weights) };
    }
    const { min, max, step } = state.even;
    if ([min, max, step].some((value) => value == null) || min < 0 || max <= min || step <= 0) {
      toast('Bitte Gewichtsstufen prüfen: Von < Bis, Schritt > 0.', { variant: 'danger' });
      return null;
    }
    return { min, max, step };
  }

  return { el, read };
}
