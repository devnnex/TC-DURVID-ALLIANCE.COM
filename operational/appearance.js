/* Device-local appearance, shared by this business's admin and waiter views. Runs before paint. */
(() => {
  'use strict';
  const root = document.documentElement;
  const branch = window.BRANCH_CONFIG?.slug;
  if (!branch) return;
  const key = 'alliance-appearance-v1:' + branch;
  const system = matchMedia('(prefers-color-scheme: dark)');
  let preference, palette = '', ready = false;
  try { const saved = localStorage.getItem(key); if (saved === 'light' || saved === 'dark') preference = saved; } catch {}
  const luminance = rgb => rgb.map(v => v / 255).map(v => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4).reduce((n, v, i) => n + v * [.2126, .7152, .0722][i], 0);
  function colors() {
    const raw = root.style.getPropertyValue('--accent').trim() || window.BRANCH_CONFIG.color || '#a47a47';
    if (palette === raw) return;
    const match = /^#([\da-f]{3}|[\da-f]{6})$/i.exec(raw);
    if (!match) return;
    palette = raw;
    const hex = match[1].length === 3 ? [...match[1]].map(c => c + c).join('') : match[1];
    const rgb = hex.match(/../g).map(v => parseInt(v, 16));
    const values = rgb.map(v => v / 255), high = Math.max(...values), low = Math.min(...values), delta = high - low;
    let hue = !delta ? .6 : high === values[0] ? ((values[1] - values[2]) / delta) % 6 : high === values[1] ? (values[2] - values[0]) / delta + 2 : (values[0] - values[1]) / delta + 4;
    hue = (hue * 60 + 360) % 360;
    let mix = .22, bright;
    do { bright = rgb.map(v => Math.round(v + (255 - v) * mix)); mix += .03; } while (luminance(bright) < .47 && mix < 1);
    root.style.setProperty('--appearance-hue', hue.toFixed(1));
    root.style.setProperty('--appearance-raw-accent', raw);
    root.style.setProperty('--night-accent', 'rgb(' + bright.join(' ') + ')');
    // The assistant is always a dark glass surface, with the same business accent in either page mode.
    root.style.setProperty('--olivia-accent', 'rgb(' + bright.join(' ') + ')');
  }
  function update() {
    colors();
    const mode = preference || (system.matches ? 'dark' : 'light');
    root.dataset.appearance = mode;
    root.style.colorScheme = mode;
    if (!ready) return;
    document.querySelectorAll('[data-appearance-toggle]').forEach(button => {
      button.setAttribute('aria-pressed', String(mode === 'dark'));
      button.title = mode === 'dark' ? 'Cambiar a modo día' : 'Cambiar a modo noche';
    });
    document.querySelectorAll('[data-alliance-team-host]').forEach(host => { host.dataset.appearance = mode; });
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.content = mode === 'dark' ? getComputedStyle(root).getPropertyValue('--night-bg').trim() || '#111417' : palette;
    window.dispatchEvent(new CustomEvent('alliance-appearance-change', {detail: {mode, branch}}));
  }
  function choose(mode) {
    preference = mode;
    try { localStorage.setItem(key, mode); } catch {}
    update();
  }
  update();
  new MutationObserver(() => { const previous = palette; colors(); if (palette !== previous) update(); }).observe(root, {attributes: true, attributeFilter: ['style']});
  const systemChanged = () => { if (!preference) update(); };
  if (system.addEventListener) system.addEventListener('change', systemChanged); else system.addListener(systemChanged);
  window.addEventListener('storage', event => {
    if (event.key !== key && event.key !== null) return;
    preference = event.newValue === 'dark' || event.newValue === 'light' ? event.newValue : undefined;
    update();
  });
  function mountControl() {
    const target = document.querySelector('.waiter-top-actions') || document.querySelector('.operator-box');
    if (target && !target.querySelector('[data-appearance-toggle]')) {
      const button = document.createElement('button');
      button.type = 'button'; button.className = 'appearance-toggle'; button.dataset.appearanceToggle = '';
      button.setAttribute('aria-label', 'Modo noche');
      button.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M20.4 13.3A8.5 8.5 0 0 1 10.7 3.6a8.5 8.5 0 1 0 9.7 9.7Z"/></svg><span>Modo noche</span><i class="appearance-switch" aria-hidden="true"></i>';
      button.onclick = () => choose(root.dataset.appearance === 'dark' ? 'light' : 'dark');
      if (target.matches('.operator-box')) target.prepend(button); else target.append(button);
    }
    return target;
  }
  function mount() {
    if (ready) return;
    ready = true;
    const target = mountControl();
    // The waiter builds its toolbar after sign-in; retain the control when those actions refresh.
    if (target) new MutationObserver(() => { mountControl(); document.querySelectorAll('[data-appearance-toggle]').forEach(button => button.setAttribute('aria-pressed', String(root.dataset.appearance === 'dark'))); }).observe(target, {childList: true});
    update();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount, {once: true}); else mount();
  document.addEventListener('alliance-brand-updated', update);
})();
