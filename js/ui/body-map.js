// Körperkarte vorne/hinten als SVG mit den Muskel-IDs aus SPEC.md, Abschnitt 5.2.
// Jede Form ist für die linke Körperhälfte gezeichnet und wird gespiegelt. Färbung über data-level (0–5),
// Farben nur über CSS-Variablen (--body-base, --heat-1 … --heat-5).
import { muscleLabel } from '../models/muscles.js';

const W = 200;

// Umriss der linken Hälfte (Kopf separat), gilt für vorne und hinten
const SILHOUETTE = 'M100,44 L93,44 L93,56 C88,63 80,66 72,67 C58,68 50,78 50,100 C48,120 47,135 49,145 '
  + 'C42,165 36,188 34,212 L29,232 C29,239 37,240 40,234 L46,214 C52,194 60,168 62,150 C64,140 66,128 67,118 '
  + 'C69,150 70,180 71,198 C67,210 66,222 68,234 C66,262 70,292 76,316 C72,340 72,364 77,390 L74,404 '
  + 'C77,411 91,411 92,404 L91,390 C93,364 95,340 94,320 C98,296 100,268 100,246 Z';

const FRONT = {
  traps: 'M93,57 C88,63 81,66 74,68 L86,70 L94,64 Z',
  delt_side: 'M72,68 C58,68 50,80 51,100 L56,101 C57,86 62,77 71,72 Z',
  delt_front: 'M71,72 C62,77 57,86 56,101 L63,104 C65,92 70,84 78,78 L80,72 Z',
  chest_upper: 'M81,72 L98,72 L98,87 C90,85 82,85 73,89 C71,83 75,76 81,72 Z',
  chest_mid: 'M73,90 C82,86 90,86 98,88 L98,103 C88,103 78,103 69,101 C69,96 70,93 73,90 Z',
  chest_lower: 'M69,102 C78,104 88,104 98,104 L98,113 C88,119 77,119 71,114 C69,110 68,106 69,102 Z',
  biceps: 'M57,103 L64,106 C66,119 64,132 60,144 L50,142 C48,128 51,114 57,103 Z',
  forearms: 'M50,146 L60,148 C58,168 52,192 46,212 L37,210 C38,188 43,164 50,146 Z',
  abs: 'M89,122 L98,122 L98,194 L90,194 C88,170 88,146 89,122 Z',
  obliques: 'M72,118 C78,121 83,122 87,123 C86,148 86,172 88,194 L80,197 C76,178 73,150 72,118 Z',
  deep_core: 'M81,199 L89,196 L98,196 L98,212 C92,213 87,211 84,207 Z',
  hip_flexors: 'M73,205 L81,201 C85,212 91,219 97,224 L91,233 C84,226 78,216 73,205 Z',
  quads: 'M70,222 C72,214 75,211 79,216 C84,228 89,234 93,238 C95,262 94,290 91,312 L78,314 C72,292 68,258 70,222 Z',
  adductors: 'M95,236 L99,240 C99,258 97,272 94,288 C94,270 94,252 95,236 Z',
  calves: 'M78,326 C74,342 74,362 79,384 L84,384 C82,364 82,344 85,328 Z',
};

const BACK = {
  traps: 'M100,50 L93,56 C86,63 78,66 72,69 L84,76 L100,100 Z',
  delt_side: 'M72,69 C58,69 50,80 51,100 L56,101 C57,86 62,77 71,73 Z',
  delt_rear: 'M71,73 C62,78 57,87 56,101 L63,103 C65,91 70,83 81,77 Z',
  upper_back: 'M84,77 C89,85 95,93 100,101 L100,128 C92,124 84,120 77,117 C75,104 77,90 84,77 Z',
  lats: 'M66,104 C70,110 73,115 76,118 C86,122 94,127 98,138 C92,156 84,172 76,186 C72,160 68,130 66,104 Z',
  lower_back: 'M100,134 L100,198 C94,198 88,196 83,192 C87,176 93,158 99,140 Z',
  triceps: 'M56,102 L63,104 C66,118 63,132 60,144 L50,142 C48,128 50,114 56,102 Z',
  forearms: 'M50,146 L60,148 C58,168 52,192 46,212 L37,210 C38,188 43,164 50,146 Z',
  glute_med: 'M71,198 C76,194 81,195 85,199 C81,207 76,213 70,215 C68,209 68,203 71,198 Z',
  glutes: 'M70,217 C76,214 82,208 86,201 C92,202 97,205 100,207 L100,245 C92,249 80,249 72,243 C68,235 68,226 70,217 Z',
  hamstrings: 'M72,248 C80,252 88,252 94,250 C96,272 95,296 91,312 L78,314 C72,294 70,270 72,248 Z',
  adductors: 'M95,250 L99,250 C99,266 97,280 94,292 C95,278 95,262 95,250 Z',
  calves: 'M77,322 C72,336 72,352 76,366 C80,371 86,371 90,364 C94,350 94,334 91,322 C86,318 81,318 77,322 Z',
};

const MIRROR = `translate(${W},0) scale(-1,1)`;

function shapes(map, levels) {
  return Object.entries(map).map(([id, d]) => {
    const level = levels.get(id) ?? 0;
    const label = muscleLabel(id);
    return `<path class="bm-muscle" data-muscle="${id}" data-level="${level}" d="${d}"><title>${label}</title></path>`;
  }).join('');
}

function figure(map, levels, title) {
  const half = shapes(map, levels);
  return `<svg class="bm-figure" viewBox="0 0 ${W} 416" role="img" aria-label="${title}">
    <ellipse class="bm-body" cx="100" cy="26" rx="15" ry="19"/>
    <path class="bm-body" d="${SILHOUETTE}"/><path class="bm-body" d="${SILHOUETTE}" transform="${MIRROR}"/>
    <g>${half}</g><g transform="${MIRROR}">${half}</g>
  </svg>`;
}

/**
 * Körperkarte als DOM-Element.
 * @param levels   Map muscleId → Stufe 0–5
 * @param views    ['front', 'back']
 * @param onTap    (muscleId) => void – macht die Muskeln antippbar
 * @param selected muscleId mit Rahmen
 * @param size     'md' | 'sm' (Mini-Anzeige auf Karten)
 */
export function bodyMap({ levels = new Map(), views = ['front', 'back'], onTap = null, selected = null, size = 'md', captions = true } = {}) {
  const el = document.createElement('div');
  el.className = `body-map body-map-${size}${onTap ? ' is-interactive' : ''}`;
  el.innerHTML = views.map((view) => `<figure class="bm-view">
      ${figure(view === 'front' ? FRONT : BACK, levels, view === 'front' ? 'Körper vorne' : 'Körper hinten')}
      ${captions ? `<figcaption>${view === 'front' ? 'Vorne' : 'Hinten'}</figcaption>` : ''}
    </figure>`).join('');
  if (selected) el.querySelectorAll(`[data-muscle="${selected}"]`).forEach((path) => path.classList.add('is-selected'));
  if (onTap) {
    el.addEventListener('click', (event) => {
      const path = event.target.closest('[data-muscle]');
      if (path) onTap(path.dataset.muscle);
    });
  }
  return el;
}

// Alle Muskel-IDs, die auf der Karte vorkommen (für Tests)
export const MAPPED_MUSCLES = [...new Set([...Object.keys(FRONT), ...Object.keys(BACK)])];
