/* Shared UI behaviour for the ice-blue experiment shell.
 * The visual language lives in theme.css; this file only supplies the
 * proportional fill colour for native range inputs, including legacy pages
 * whose inline scripts do not compute --fill themselves.
 */
(() => {
  'use strict';

  function paintRange(el) {
    const min = Number.isFinite(el.minAsNumber) ? el.minAsNumber : Number(el.min || 0);
    const max = Number.isFinite(el.maxAsNumber) ? el.maxAsNumber : Number(el.max || 100);
    const value = Number.isFinite(el.valueAsNumber) ? el.valueAsNumber : Number(el.value || 0);
    const span = max - min;
    const ratio = span > 0 ? Math.max(0, Math.min(1, (value - min) / span)) : 0;
    el.style.setProperty('--fill', (ratio * 100).toFixed(2) + '%');
  }

  function paintAllRanges(root = document) {
    for (const el of root.querySelectorAll('input[type="range"]')) paintRange(el);
  }

  function onRangeEvent(event) {
    const target = event.target;
    if (target instanceof HTMLInputElement && target.type === 'range') paintRange(target);
  }

  function init() {
    paintAllRanges();
    document.addEventListener('input', onRangeEvent, true);
    document.addEventListener('change', onRangeEvent, true);
    // Presets and mode switches often update .value programmatically without
    // dispatching an input event. Refresh after those interactions settle.
    document.addEventListener('click', () => requestAnimationFrame(() => paintAllRanges()), true);
    document.addEventListener('keyup', () => requestAnimationFrame(() => paintAllRanges()), true);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init, { once: true });
  } else {
    init();
  }
})();
