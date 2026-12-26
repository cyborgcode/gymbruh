// The rest timer's face: the iPhone stopwatch's dial, running down. The long hand
// points at the seconds left and the short one, on the small dial, at the minutes,
// so both stand straight up when the rest is over.
//
// Drawn around its centre, 400 units across. The face never changes; the hands are
// their own layers, so turning them 60 times a second repaints nothing.
import { pad } from './util.js';

const SUB = -71.5; // the small dial's centre, above the middle

// Marks around a circle: n of them, those `keep` picks, from radius r inwards.
const marks = (n, keep, r, len, cy = 0) => {
  let d = '';
  for (let i = 0; i < n; i++) {
    if (!keep(i)) continue;
    const a = (i / n) * 2 * Math.PI, x = Math.sin(a), y = -Math.cos(a);
    d += `M${(x * r).toFixed(2)} ${(y * r + cy).toFixed(2)}L${(x * (r - len)).toFixed(2)} ${(y * (r - len) + cy).toFixed(2)}`;
  }
  return d;
};
const numbers = (max, r, cy = 0) => Array.from({ length: max / 5 }, (_, i) => {
  const a = (i * 5 * 2 * Math.PI) / max;
  return `<text x="${(Math.sin(a) * r).toFixed(1)}" y="${(cy - Math.cos(a) * r).toFixed(1)}" dy=".352em">${i * 5 || max}</text>`;
}).join('');

export const dialHTML = () => `
  <div class="t-dial">
    <svg class="d-face" viewBox="-200 -200 400 400" aria-hidden="true">
      <path class="d-mark" stroke-width="2.5" d="${marks(240, (i) => i % 4, 200, 9)}"/>
      <path class="d-mark" stroke-width="2.75" d="${marks(240, (i) => i % 4 === 0 && i % 20, 200, 16.5)}"/>
      <path class="d-mark five" stroke-width="3" d="${marks(12, () => true, 200, 16.5)}"/>
      <g class="d-num">${numbers(60, 155)}</g>
      <path class="d-mark" stroke-width="1.5" d="${marks(60, (i) => i % 2, 56, 6.5, SUB)}${marks(60, (i) => i % 2 === 0 && i % 10, 56, 10, SUB)}"/>
      <path class="d-mark five" stroke-width="1.75" d="${marks(6, () => true, 56, 10, SUB)}"/>
      <g class="d-num sub">${numbers(30, 30, SUB)}</g>
    </svg>
    <div class="t-time"> </div>
    <svg class="d-hand d-min" viewBox="-8 -58 16 66" aria-hidden="true"><path d="M0 0V-54" stroke-width="2"/><circle r="4"/></svg>
    <svg class="d-hand d-sec" viewBox="-8 -202 16 244" aria-hidden="true"><path d="M0 40V-200" stroke-width="2.5"/><circle r="3.75" class="d-pin" stroke-width="2.5"/></svg>
  </div>`;

const still = matchMedia('(prefers-reduced-motion: reduce)');

/** Points the hands at `left` seconds. */
export function setHands(el, left) {
  const s = still.matches ? Math.ceil(left) : left; // one step a second instead of a sweep
  el.querySelector('.d-sec').style.transform = `rotate(${((s % 60) * 6).toFixed(2)}deg)`;
  el.querySelector('.d-min').style.transform = `rotate(${((s / 60) * 12).toFixed(2)}deg)`;
}

/** The text on the dial. It changes the same text node each time: a new one per frame
    makes the browser check the whole page's styles again. */
export const setTime = (el, text) => { el.querySelector('.t-time').firstChild.data = text; };

/** 89.98 → "01:29,98" */
export const digits = (left) => {
  const cs = Math.max(0, Math.ceil(left * 100));
  return `${pad(Math.floor(cs / 6000))}:${pad(Math.floor(cs / 100) % 60)},${pad(cs % 100)}`;
};
