// Diagramme im Stil der Referenz als SVG: Linie mit Fläche und Punkten, Balken mit hervorgehobenem
// aktuellem Balken und Wert-Bubble. Farben nur über CSS-Klassen (Tokens in css/tokens.css).

const esc = (text) => String(text).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function niceRange(values, padRatio = 0.12) {
  const finite = values.filter((v) => v != null && Number.isFinite(v));
  if (!finite.length) return [0, 1];
  let min = Math.min(...finite);
  let max = Math.max(...finite);
  if (min === max) { min -= 1; max += 1; }
  const pad = (max - min) * padRatio;
  return [min - pad, max + pad];
}

function wrap(svg, className) {
  const el = document.createElement('div');
  el.className = `chart ${className}`;
  el.innerHTML = svg;
  return el;
}

/**
 * Liniendiagramm.
 * @param points [{ label, value, text? }] – zeitlich aufsteigend, value null = Lücke; text ersetzt die Bubble-Beschriftung
 * @param format (value) => Text für Achse und Bubble
 */
export function lineChart(points, { format = (v) => String(Math.round(v)), height = 170, highlightLast = true } = {}) {
  const width = 320;
  const top = 34; const bottom = 26; const left = 8; const right = 8;
  const data = points.filter((p) => p.value != null);
  if (data.length === 0) return emptyChart('Noch keine Daten');
  const [min, max] = niceRange(data.map((p) => p.value));
  const x = (i) => (points.length === 1 ? width / 2 : left + (i * (width - left - right)) / (points.length - 1));
  const y = (v) => top + (1 - (v - min) / (max - min)) * (height - top - bottom);

  const coords = points.map((p, i) => (p.value == null ? null : [x(i), y(p.value)])).filter(Boolean);
  const path = coords.map(([px, py], i) => `${i ? 'L' : 'M'}${px.toFixed(1)},${py.toFixed(1)}`).join(' ');
  const area = coords.length > 1
    ? `${path} L${coords.at(-1)[0].toFixed(1)},${height - bottom} L${coords[0][0].toFixed(1)},${height - bottom} Z`
    : '';
  const grid = [0.25, 0.5, 0.75].map((f) => {
    const gy = top + f * (height - top - bottom);
    return `<line class="chart-grid" x1="${left}" x2="${width - right}" y1="${gy}" y2="${gy}"/>`;
  }).join('');
  const dots = coords.map(([px, py], i) => `<circle class="chart-dot${highlightLast && i === coords.length - 1 ? ' is-active' : ''}" cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="${highlightLast && i === coords.length - 1 ? 5 : 3}"/>`).join('');
  const last = data.at(-1);
  const [lx, ly] = coords.at(-1);
  const bubble = highlightLast ? bubbleSvg(lx, ly - 12, last.text ?? format(last.value), width) : '';
  const labelIdx = labelIndexes(points.length);
  const labels = labelIdx.map((i) => `<text class="chart-label" x="${x(i).toFixed(1)}" y="${height - 6}" text-anchor="${points.length === 1 ? 'middle' : i === 0 ? 'start' : i === points.length - 1 ? 'end' : 'middle'}">${esc(points[i].label)}</text>`).join('');

  return wrap(`<svg viewBox="0 0 ${width} ${height}" role="img" aria-label="Verlauf">
    ${grid}<line class="chart-axis" x1="${left}" x2="${width - right}" y1="${height - bottom}" y2="${height - bottom}"/>${area ? `<path class="chart-area" d="${area}"/>` : ''}<path class="chart-line" d="${path}"/>${dots}${bubble}${labels}
  </svg>`, 'chart-line-wrap');
}

/**
 * Balkendiagramm (Referenz-Stil: abgerundete Balken, aktueller Balken hervorgehoben mit Bubble).
 * @param bars [{ label, value, target? }]
 * @param activeIndex hervorgehobener Balken (Standard: letzter)
 * @param band { min, max } – Zielbereich als Fläche
 */
export function barChart(bars, { format = (v) => String(Math.round(v)), height = 170, activeIndex = bars.length - 1, band = null, baseline = 0 } = {}) {
  const width = 320;
  const top = 34; const bottom = 26;
  if (!bars.length) return emptyChart('Noch keine Daten');
  const values = bars.map((b) => b.value ?? 0);
  const maxValue = Math.max(...values, band?.max ?? 0, baseline + 1);
  const minValue = baseline;
  const slot = width / bars.length;
  const barWidth = Math.min(34, slot * 0.62);
  const y = (v) => top + (1 - (v - minValue) / (maxValue - minValue)) * (height - top - bottom);
  const bandSvg = band
    ? `<rect class="chart-band" x="0" width="${width}" y="${y(band.max).toFixed(1)}" height="${(y(band.min) - y(band.max)).toFixed(1)}" rx="8"/>`
    : '';
  const rects = bars.map((bar, i) => {
    const value = Math.max(minValue, bar.value ?? minValue);
    const bx = i * slot + (slot - barWidth) / 2;
    const by = y(value);
    const h = Math.max(4, height - bottom - by);
    return `<rect class="chart-bar${i === activeIndex ? ' is-active' : ''}" x="${bx.toFixed(1)}" y="${(height - bottom - h).toFixed(1)}" width="${barWidth.toFixed(1)}" height="${h.toFixed(1)}" rx="${Math.min(3, barWidth / 2).toFixed(1)}"/>`;
  }).join('');
  const active = bars[activeIndex];
  const bubble = active && active.value != null
    ? bubbleSvg(activeIndex * slot + slot / 2, Math.min(y(Math.max(minValue, active.value)), height - bottom - 4) - 10, format(active.value), width)
    : '';
  const labelIdx = bars.length > 8 ? labelIndexes(bars.length) : bars.map((_, i) => i);
  const labels = labelIdx.map((i) => `<text class="chart-label${i === activeIndex ? ' is-active' : ''}" x="${(i * slot + slot / 2).toFixed(1)}" y="${height - 6}" text-anchor="middle">${esc(bars[i].label)}</text>`).join('');
  return wrap(`<svg viewBox="0 0 ${width} ${height}" role="img" aria-label="Balkendiagramm">${bandSvg}${rects}<line class="chart-axis" x1="0" x2="${width}" y1="${height - bottom}" y2="${height - bottom}"/>${bubble}${labels}</svg>`, 'chart-bar-wrap');
}

/**
 * Waagerechte Balken je Kategorie mit Zielbereich (Volumen je Muskelgruppe).
 * @param rows [{ label, value, status }]
 */
export function rangeBars(rows, { min, max, format = (v) => String(v) }) {
  const limit = Math.max(max * 1.25, ...rows.map((r) => r.value));
  const pct = (v) => `${Math.min(100, (v / limit) * 100).toFixed(1)}%`;
  const el = document.createElement('div');
  el.className = 'range-bars';
  el.innerHTML = rows.map((row) => `<div class="range-row">
      <span class="range-label">${esc(row.label)}</span>
      <span class="range-track">
        <span class="range-target" style="left:${pct(min)};width:calc(${pct(max)} - ${pct(min)})"></span>
        <span class="range-fill is-${row.status}" style="width:${pct(row.value)}"></span>
      </span>
      <span class="range-value num">${esc(format(row.value))}</span>
    </div>`).join('');
  return el;
}

function bubbleSvg(cx, cy, text, width) {
  const w = Math.max(34, text.length * 7.2 + 16);
  const bx = Math.min(width - w - 2, Math.max(2, cx - w / 2));
  const by = Math.max(2, cy - 24);
  return `<g class="chart-bubble-g"><rect class="chart-bubble" x="${bx.toFixed(1)}" y="${by.toFixed(1)}" width="${w.toFixed(1)}" height="22" rx="11"/>
    <text class="chart-bubble-text" x="${(bx + w / 2).toFixed(1)}" y="${(by + 15).toFixed(1)}" text-anchor="middle">${esc(text)}</text></g>`;
}

function labelIndexes(count) {
  if (count <= 1) return [0];
  if (count <= 4) return Array.from({ length: count }, (_, i) => i);
  return [0, Math.round((count - 1) / 2), count - 1];
}

function emptyChart(text) {
  const el = document.createElement('div');
  el.className = 'chart chart-empty';
  el.textContent = text;
  return el;
}
