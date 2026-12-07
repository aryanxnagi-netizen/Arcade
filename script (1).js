/* ARCADE launcher — script.js
   Vanilla JS, no dependencies. Everything is stored locally (localStorage).
   Games open on their original website; nothing is downloaded or embedded. */
(() => {
'use strict';

/* =====================================================================
   Constants & small helpers
   ===================================================================== */
const LS_GAMES = 'arcade.v1.games';
const LS_SETTINGS = 'arcade.v1.settings';
const LS_UI = 'arcade.v1.ui';
const VERSION = '1.0.0';
const VIEWS = ['home', 'library', 'favorites', 'controller', 'settings'];
const PLATFORMS = { mobile: 'Mobile', pc: 'PC', both: 'Both', unknown: 'Not set' };

/* Standard Gamepad API layout: 0=A 1=B 2=X 3=Y 4=LB 5=RB 6=LT 7=RT 8=Back 9=Start 10=L3 11=R3 12-15=D-pad */
const DEFAULT_MAP = { up: 12, down: 13, left: 14, right: 15, select: 0, back: 1, favorite: 3, options: 2, prev: 4, next: 5, settings: 9 };
const ACTIONS = [
  ['up', 'Move up'], ['down', 'Move down'], ['left', 'Move left'], ['right', 'Move right'],
  ['select', 'Select / launch'], ['back', 'Back'], ['favorite', 'Toggle favorite'], ['options', 'Game options'],
  ['prev', 'Previous section'], ['next', 'Next section'], ['settings', 'Control centre']
];
const NAMES_STD = ['A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', 'Back', 'Start', 'L3', 'R3', '↑', '↓', '←', '→', 'Home'];
const NAMES_PS = ['✕', '○', '□', '△', 'L1', 'R1', 'L2', 'R2', 'Select', 'Options', 'L3', 'R3', '↑', '↓', '←', '→', 'Home'];

const DEFAULT_GAMES = () => [
  { id: 'vice-city', title: 'GTA Vice City', url: 'https://wasmarcade.com/vice-city', image: '',
    desc: 'Opens the Vice City page on WASM Arcade in your browser.', platform: 'unknown', hue: 335, fav: false, lastPlayed: 0, added: 1 },
  { id: 'wasm-arcade', title: 'WASM Arcade', url: 'https://wasmarcade.com/', image: '',
    desc: 'Browse the full WASM Arcade catalogue on the original website.', platform: 'unknown', hue: 212, fav: false, lastPlayed: 0, added: 2 }
];
const DEFAULT_SETTINGS = () => ({ startup: true, sound: true, motion: 'auto', scale: 'm', hints: 'auto', launch: 'same', ambient: true, fx: 'rich', featuredId: '', map: Object.assign({}, DEFAULT_MAP) });

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
const cssEsc = (s) => (window.CSS && CSS.escape) ? CSS.escape(s) : String(s).replace(/["\\]/g, '\\$&');

function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  if (props) for (const k in props) {
    const v = props[k];
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'html') el.innerHTML = v;            // trusted static strings only
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  append(el, kids);
  return el;
}
function append(el, kids) {
  for (const k of kids) {
    if (k == null || k === false) continue;
    if (Array.isArray(k)) append(el, k);
    else el.append(k.nodeType ? k : document.createTextNode(String(k)));
  }
}

const store = {
  warned: false,
  get(key, fallback) {
    try { const v = localStorage.getItem(key); return v == null ? fallback : JSON.parse(v); } catch (_) { return fallback; }
  },
  set(key, val) {
    try { localStorage.setItem(key, JSON.stringify(val)); return true; }
    catch (_) { if (!this.warned) { this.warned = true; toast('Storage unavailable — changes will not be saved'); } return false; }
  }
};

/* =====================================================================
   State
   ===================================================================== */
const S = {
  games: [], settings: DEFAULT_SETTINGS(), view: 'home', lastFocus: {}, modals: [],
  testMode: false, remap: null, installEvt: null, launching: false,
  booting: false, skipping: false, endBoot: null,
  padOn: false, padStd: true, padPS: false, padName: '',
  game: null, gameFrom: null, ignorePop: false, battery: null
};

function loadSettings() {
  const raw = store.get(LS_SETTINGS, {});
  const s = Object.assign(DEFAULT_SETTINGS(), raw && typeof raw === 'object' ? raw : {});
  s.map = Object.assign({}, DEFAULT_MAP, raw && raw.map && typeof raw.map === 'object' ? raw.map : {});
  for (const a in DEFAULT_MAP) if (!Number.isInteger(s.map[a]) || s.map[a] < 0 || s.map[a] > 63) s.map[a] = DEFAULT_MAP[a];
  if (!['auto', 'on', 'off'].includes(s.motion)) s.motion = 'auto';
  if (!['s', 'm', 'l'].includes(s.scale)) s.scale = 'm';
  if (!['auto', 'always', 'off'].includes(s.hints)) s.hints = 'auto';
  if (!['same', 'tab', 'frame'].includes(s.launch)) s.launch = 'same';
  s.ambient = s.ambient !== false;
  if (!['rich', 'lite'].includes(s.fx)) s.fx = 'rich';
  s.startup = s.startup !== false; s.sound = s.sound !== false;
  s.featuredId = typeof s.featuredId === 'string' ? s.featuredId : '';
  return s;
}
const saveSettings = () => store.set(LS_SETTINGS, S.settings);

function sanitizeGame(g) {
  if (!g || typeof g !== 'object') return null;
  const u = parseUrl(String(g.url || ''), true);
  if (u.error) return null;
  const img = parseUrl(String(g.image || ''), false);
  return {
    id: String(g.id || uid()), title: String(g.title || 'Untitled').slice(0, 60), url: u.url, image: img.error ? '' : img.url,
    desc: String(g.desc || '').slice(0, 160), platform: PLATFORMS[g.platform] ? g.platform : 'unknown',
    hue: Number.isFinite(g.hue) ? ((g.hue % 360) + 360) % 360 : hashHue(String(g.title || '')),
    fav: !!g.fav, lastPlayed: Number(g.lastPlayed) > 0 ? Number(g.lastPlayed) : 0, added: Number(g.added) || Date.now()
  };
}
function loadGames() {
  const raw = store.get(LS_GAMES, null);
  if (!Array.isArray(raw)) { const d = DEFAULT_GAMES(); store.set(LS_GAMES, d); return d; }
  const seen = new Set();
  return raw.map(sanitizeGame).filter((g) => g && !seen.has(g.id) && seen.add(g.id));
}
const saveGames = () => store.set(LS_GAMES, S.games);

/* =====================================================================
   Game helpers
   ===================================================================== */
const uid = () => 'g' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const byId = (id) => S.games.find((g) => g.id === id);
function hashHue(str) { let x = 0; for (let i = 0; i < str.length; i++) x = (x * 31 + str.charCodeAt(i)) % 360; return x; }
const hueOf = (g) => (typeof g.hue === 'number' ? g.hue : hashHue(g.title));
function initials(title) {
  const w = title.trim().split(/\s+/).filter(Boolean);
  return ((w[0] ? w[0][0] : '') + (w[1] ? w[1][0] : (w[0] ? w[0][1] || '' : ''))).toUpperCase();
}
function hostOf(url) { try { return new URL(url).hostname.replace(/^www\./, ''); } catch (_) { return url; } }
function sameUrl(a, b) {
  try {
    const x = new URL(a), y = new URL(b);
    return x.origin === y.origin && x.pathname.replace(/\/+$/, '') === y.pathname.replace(/\/+$/, '') && x.search === y.search;
  } catch (_) { return a === b; }
}
function ago(ts) {
  const s = (Date.now() - ts) / 1000;
  if (s < 60) return 'Just now';
  if (s < 3600) return Math.floor(s / 60) + ' min ago';
  if (s < 86400) return Math.floor(s / 3600) + ' h ago';
  if (s < 604800) return Math.floor(s / 86400) + ' d ago';
  return new Date(ts).toLocaleDateString();
}
const recents = (n) => S.games.filter((g) => g.lastPlayed > 0).sort((a, b) => b.lastPlayed - a.lastPlayed).slice(0, n);
const favorites = () => S.games.filter((g) => g.fav);
const featured = () => byId(S.settings.featuredId) || S.games[0] || null;

/* Validate & normalise a URL. Only http(s) is accepted. */
function parseUrl(raw, required) {
  let s = String(raw || '').trim();
  if (!s) return required ? { error: 'Required' } : { url: '' };
  if (/\s/.test(s)) return { error: 'No spaces allowed' };
  if (s.length > 2000) return { error: 'Link is too long' };
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) {
    const m = s.match(/^([a-z][a-z0-9+.-]*):(.*)$/i);          // "javascript:…", "mailto:…" (but allow host:port)
    if (m && !/^\d+(\/|$)/.test(m[2])) return { error: 'Only http(s) links are allowed' };
    s = 'https://' + s;
  }
  let u;
  try { u = new URL(s); } catch (_) { return { error: 'Not a valid web address' }; }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return { error: 'Only http(s) links are allowed' };
  if (u.username || u.password) return { error: 'Links with a username or password are not allowed' };
  if (!u.hostname || (!u.hostname.includes('.') && u.hostname !== 'localhost')) return { error: 'Not a valid web address' };
  return { url: u.href };
}

/* =====================================================================
   Sound (tiny WebAudio blips; created lazily after a user gesture)
   ===================================================================== */
let actx = null;
const TONES = {
  move: [620, .035, .022], select: [880, .07, .035], back: [420, .06, .03], tab: [740, .05, .03],
  toggle: [760, .06, .03], launch: [988, .16, .04], error: [200, .12, .04]
};
function beep(kind) {
  if (!S.settings.sound || document.hidden) return;
  try {
    if (!actx) {
      if (!(navigator.userActivation && navigator.userActivation.hasBeenActive)) return;
      const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
      actx = new AC();
    }
    if (actx.state === 'suspended') actx.resume();
    const t = TONES[kind]; if (!t) return;
    const o = actx.createOscillator(), g = actx.createGain(), now = actx.currentTime;
    o.type = 'sine'; o.frequency.value = t[0];
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(t[2], now + .008);
    g.gain.exponentialRampToValueAtTime(0.0001, now + t[1]);
    o.connect(g); g.connect(actx.destination);
    o.start(now); o.stop(now + t[1] + .02);
  } catch (_) { /* audio is optional */ }
}

/* =====================================================================
   Toast
   ===================================================================== */
let toastTimer = 0;
function toast(msg) {
  const t = $('#toast'); if (!t) return;
  t.textContent = msg; t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2300);
}

/* =====================================================================
   Settings application
   ===================================================================== */
const mqReduce = window.matchMedia ? matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };
const reducedMotion = () => S.settings.motion === 'on' || (S.settings.motion === 'auto' && mqReduce.matches);
function applySettings() {
  const r = document.documentElement;
  r.dataset.motion = reducedMotion() ? 'reduce' : 'full';
  r.dataset.scale = S.settings.scale;
  r.dataset.hints = S.settings.hints;
  r.dataset.ambient = S.settings.ambient ? 'on' : 'off';
  r.dataset.fx = S.settings.fx;
}
if (mqReduce.addEventListener) mqReduce.addEventListener('change', applySettings);

/* =====================================================================
   Focus management & spatial navigation
   ===================================================================== */
const visible = (el) => !el.disabled && el.getClientRects().length > 0;
const scopeEl = () => (S.modals.length ? S.modals[S.modals.length - 1].el : (S.game ? $('#gameview') : null));
const syncInert = () => { $('#app').inert = S.modals.length > 0 || !!S.game; };
function focusables(scope) {
  const list = scope ? $$('[data-f]', scope) : $$('#tabs [data-f], .view:not([hidden]) [data-f]');
  return list.filter(visible);
}
const smooth = () => (reducedMotion() ? 'auto' : 'smooth');

/* Keep the focused element on screen inside every scrollable ancestor. */
function ensureVisible(el, instant) {
  const behavior = instant ? 'auto' : smooth();
  for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
    const cs = getComputedStyle(p);
    const sx = /(auto|scroll)/.test(cs.overflowX) && p.scrollWidth > p.clientWidth + 1;
    const sy = /(auto|scroll)/.test(cs.overflowY) && p.scrollHeight > p.clientHeight + 1;
    if (!sx && !sy) continue;
    const r = el.getBoundingClientRect(), pr = p.getBoundingClientRect();
    if (sx) {
      const dx = (r.left + r.width / 2) - (pr.left + pr.width / 2);
      if (Math.abs(dx) > 2) p.scrollBy({ left: dx, behavior });
    }
    if (sy) {
      const pad = 14;
      if (r.top < pr.top + pad) p.scrollBy({ top: r.top - pr.top - pad, behavior });
      else if (r.bottom > pr.bottom - pad) p.scrollBy({ top: r.bottom - pr.bottom + pad, behavior });
    }
  }
}
function focusEl(el, opts) {
  if (!el) return;
  el.focus({ preventScroll: true });
  ensureVisible(el, opts && opts.instant);
}
function ensureFocus() {
  const a = document.activeElement, scope = scopeEl();
  if (a && a.matches && a.matches('[data-f]') && visible(a) && (!scope || scope.contains(a))) return a;
  const list = focusables(scope);
  if (!list.length) return null;
  const pref = scope ? list[0] : (contentFirst() || list[0]);
  focusEl(pref, { instant: true });
  return pref;
}
function contentFirst() {
  const v = $('#view-' + S.view);
  const key = S.lastFocus[S.view];
  return (key && v.querySelector(`[data-key="${cssEsc(key)}"]`)) || v.querySelector('[data-f]');
}

function move(dir) {
  const scope = scopeEl();
  const list = focusables(scope);
  if (!list.length) return;
  const cur = document.activeElement;
  if (!cur || !list.includes(cur)) { ensureFocus(); return; }
  const r = cur.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
  let best = null, bestScore = Infinity;
  for (const el of list) {
    if (el === cur) continue;
    const b = el.getBoundingClientRect();
    const dx = (b.left + b.width / 2) - cx, dy = (b.top + b.height / 2) - cy;
    let main, cross;
    if (dir === 'right') { main = dx; cross = Math.abs(dy); }
    else if (dir === 'left') { main = -dx; cross = Math.abs(dy); }
    else if (dir === 'down') { main = dy; cross = Math.abs(dx); }
    else { main = -dy; cross = Math.abs(dx); }
    if (main <= 4) continue;
    const score = main + cross * 2.5;
    if (score < bestScore) { bestScore = score; best = el; }
  }
  if (best) { focusEl(best); beep('move'); }
}

/* Remember focus per view and tint the ambient light to the focused game. */
let ambFlip = false, ambHue = -1;
function setAmbient(hue) {
  if (hue === ambHue) return;
  ambHue = hue;
  const a = $('#bg .bg-a'), b = $('#bg .bg-b');
  const on = ambFlip ? a : b, off = ambFlip ? b : a;
  on.style.setProperty('--h', hue); on.classList.add('on'); off.classList.remove('on');
  ambFlip = !ambFlip;
}
document.addEventListener('focusin', (e) => {
  const t = e.target;
  if (!t || !t.closest) return;
  const hueEl = t.closest('[data-hue]');
  if (hueEl) setAmbient(Number(hueEl.dataset.hue));
  const mini = t.closest('.mini[data-id]');
  if (mini && S.view === 'home' && !t.closest('.scrim')) previewHero(mini.dataset.id);
  const v = t.closest('.view'), owner = t.closest('[data-key]');
  if (v && owner) S.lastFocus[v.dataset.view] = owner.dataset.key;
});

/* =====================================================================
   Rendering — views
   ===================================================================== */
const HEART = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20.5s-7.5-4.6-9.5-9.3C1 7.7 3.2 4.5 6.6 4.5c2 0 3.6 1 4.6 2.6h1.6c1-1.6 2.6-2.6 4.6-2.6 3.4 0 5.6 3.2 4.1 6.7-2 4.7-9.5 9.3-9.5 9.3z" stroke-linejoin="round"/></svg>';

function art(g) {
  const d = h('div', { class: 'art', style: `--h:${hueOf(g)}`, 'data-ini': initials(g.title) });
  if (g.image) {
    const img = h('img', { src: g.image, alt: '', loading: 'lazy', decoding: 'async', referrerpolicy: 'no-referrer', draggable: 'false' });
    img.addEventListener('error', () => img.remove(), { once: true });
    d.append(img);
  }
  return d;
}

function cardEl(g) {
  return h('article', { class: 'card', 'data-f': '', tabindex: '0', role: 'button', 'data-act': 'launch', 'data-id': g.id,
      'data-key': 'g:' + g.id, 'data-hue': hueOf(g), 'aria-label': `${g.title}. ${PLATFORMS[g.platform]}. ${g.fav ? 'Favorite.' : ''}` },
    h('div', { class: 'cover' }, art(g),
      g.lastPlayed ? h('span', { class: 'ribbon' }, 'Played · ' + ago(g.lastPlayed)) : null,
      h('button', { class: 'icon' + (g.fav ? ' on' : ''), 'data-act': 'fav', 'data-id': g.id, tabindex: '-1', 'aria-pressed': String(g.fav),
        'aria-label': g.fav ? 'Remove from favorites' : 'Add to favorites', html: HEART })),
    h('div', { class: 'info' },
      h('h3', null, g.title),
      h('p', null, g.desc || hostOf(g.url)),
      h('div', { class: 'row2' },
        h('span', { class: 'badge', 'data-p': g.platform }, PLATFORMS[g.platform]),
        h('span', { class: 'spacer' }),
        h('button', { class: 'icon', 'data-act': 'more', 'data-id': g.id, tabindex: '-1', 'aria-label': 'Game options' }, '⋯'),
        h('span', { class: 'btn primary' }, '▶ Play'))));
}

function miniEl(g, sub, key, extra) {
  return h('button', { class: 'mini' + (extra ? ' extra' : ''), 'data-f': '', 'data-act': 'launch', 'data-id': g.id, 'data-key': key, 'data-hue': hueOf(g) },
    h('span', { class: 'thumb' }, art(g)),
    h('span', { class: 'meta' }, h('b', null, g.title), h('small', null, sub)));
}

function renderHome() {
  const root = $('#view-home');
  const f = featured(), rec = recents(3), favs = favorites();
  const hero = f
    ? h('div', { class: 'hero', id: 'hero', 'data-id': f.id }, art(f),
        h('div', { class: 'hero-body' },
          h('div', { class: 'eyebrow' }, 'Featured'),
          h('h1', null, f.title),
          h('p', null, f.desc || hostOf(f.url)),
          h('div', { class: 'hero-actions' },
            h('button', { class: 'btn primary', 'data-f': '', 'data-key': 'hero-play', 'data-act': 'launch', 'data-id': f.id, 'data-hue': hueOf(f) }, '▶  Play'),
            h('button', { class: 'btn', 'data-f': '', 'data-key': 'hero-lib', 'data-act': 'goto', 'data-view': 'library' }, 'Library'))))
    : h('div', { class: 'hero' }, h('div', { class: 'art', style: '--h:215' }),
        h('div', { class: 'hero-body' },
          h('div', { class: 'eyebrow' }, 'Welcome'),
          h('h1', null, 'Your library is empty'),
          h('p', null, 'Add a game link to get started.'),
          h('div', { class: 'hero-actions' }, h('button', { class: 'btn primary', 'data-f': '', 'data-key': 'hero-add', 'data-act': 'add' }, '+  Add game'))));

  const recShelf = h('div', { class: 'shelf' }, h('h2', null, 'Recently played'),
    rec.length ? [rec.map((g, i) => miniEl(g, ago(g.lastPlayed), 'r:' + g.id, i > 1)),
      S.games.filter((g) => g.lastPlayed > 0).length > 1 ? h('button', { class: 'mini link', 'data-f': '', 'data-key': 'hist', 'data-act': 'history' }, 'Full history') : null]
      : h('p', { class: 'empty' }, 'Nothing played yet. Launch a game and it will show up here.'));
  const favShelf = h('div', { class: 'shelf' }, h('h2', null, 'Favorites'),
    favs.length ? [favs.slice(0, 3).map((g, i) => miniEl(g, PLATFORMS[g.platform], 'f:' + g.id, i > 1)),
      favs.length > 3 ? h('button', { class: 'mini link', 'data-f': '', 'data-key': 'fav-all', 'data-act': 'goto', 'data-view': 'favorites' }, `All favorites (${favs.length})`) : null]
      : h('p', { class: 'empty' }, 'Press Y on a game — or tap the heart — to add favorites.'));
  root.replaceChildren(h('div', { class: 'home' }, hero, h('div', { class: 'side' }, recShelf, favShelf)));
}

function renderRail(rootId, list, withAdd) {
  const root = $('#' + rootId);
  const rail = h('div', { class: 'rail' }, list.map(cardEl));
  if (withAdd) rail.append(h('button', { class: 'card add', 'data-f': '', 'data-key': 'add', 'data-act': 'add' },
    h('span', { class: 'plus' }, '+'), h('b', null, 'Add game'), h('small', null, 'Paste a link')));
  root.replaceChildren(rail);
}
function renderLibrary() { renderRail('view-library', S.games, true); }
function renderFavorites() {
  const favs = favorites();
  if (favs.length) return renderRail('view-favorites', favs, false);
  $('#view-favorites').replaceChildren(h('div', { class: 'rail-empty' }, h('div', null,
    h('h2', null, 'No favorites yet'),
    h('p', null, 'Press Y on a controller, tap the heart on a game, or press F on a keyboard to mark favorites.'),
    h('button', { class: 'btn primary', 'data-f': '', 'data-key': 'fav-browse', 'data-act': 'goto', 'data-view': 'library' }, 'Browse library'))));
}

/* ---------- Controller view ---------- */
const T = { n: -1, idx: -1, keys: [], on: [], bars: [], vals: [], dots: [], axes: null, lastAxes: '', sx: [] };

function cleanName(id) {
  const s = String(id || '').replace(/\s*\(.*\)\s*$/, '').trim();
  return (s || String(id || 'Controller')).slice(0, 48);
}
function btnName(i) {
  if (!S.padOn) return NAMES_STD[i] || 'B' + i;
  if (!S.padStd) return 'B' + i;
  return (S.padPS ? NAMES_PS : NAMES_STD)[i] || 'B' + i;
}
function padDetail(pad) {
  return `${pad.mapping === 'standard' ? 'Standard mapping' : 'Non-standard mapping — use Remap below'} · ${pad.buttons.length} buttons · ${pad.axes.length} axes`;
}

function renderController() {
  const root = $('#view-controller');
  const pad = getPad(), m = S.settings.map;
  const labelFor = (a) => (S.remap && S.remap.action === a) ? 'Press a button…' : btnName(m[a]);

  /* tester */
  T.n = -1; T.keys = []; T.on = []; T.bars = []; T.vals = []; T.dots = []; T.sx = []; T.axes = null; T.lastAxes = '';
  const tester = h('div', { id: 'tester' });
  if (pad) {
    const keys = h('div', { class: 'tester' });
    for (let i = 0; i < pad.buttons.length; i++) {
      const bar = (pad.mapping === 'standard' && (i === 6 || i === 7)) ? h('i') : null;
      const k = h('div', { class: 'key' }, btnName(i), bar);
      T.keys[i] = k; T.on[i] = false; T.bars[i] = bar; T.vals[i] = 0;
      keys.append(k);
    }
    const sticks = h('div', { class: 'sticks' });
    const pairs = Math.min(2, Math.floor(pad.axes.length / 2));
    for (let s = 0; s < pairs; s++) {
      const dot = h('i', { class: 'sdot' });
      T.dots[s] = dot; T.sx[s] = [0, 0];
      sticks.append(h('div', { class: 'stick', 'aria-label': s ? 'Right stick' : 'Left stick' }, dot));
    }
    T.axes = h('div', { class: 'axes' });
    sticks.append(T.axes);
    tester.append(keys, sticks);
    T.n = pad.buttons.length; T.idx = pad.index;
  } else {
    tester.append(h('p', { class: 'empty' }, 'Connect a controller and press any button to test it here.'));
  }

  const status = h('div', { class: 'panel' }, h('h2', null, 'Controller'),
    h('div', { class: 'pad-state' },
      h('i', { id: 'cs-dot', class: 'dot' + (pad ? ' on' : '') }),
      h('div', null,
        h('b', { id: 'cs-name' }, pad ? cleanName(pad.id) : 'No controller detected'),
        h('small', { id: 'cs-detail' }, pad ? padDetail(pad) : 'Pair it in Android Bluetooth settings, open ARCADE, then press any button.'))));

  const testPanel = h('div', { class: 'panel' }, h('h2', null, 'Button test'),
    S.testMode ? h('div', { class: 'banner' }, 'Test mode is on: controller navigation is paused. Hold the Back button for 1 second to exit.') : null,
    tester,
    h('button', { class: 'row', 'data-f': '', 'data-key': 'testmode', 'data-act': 'testmode' },
      h('span', null, 'Test mode', h('small', null, 'Pause menu navigation so every button can be tested')),
      h('span', { class: 'sw', 'data-on': S.testMode ? '1' : '0' })));

  const nav = [
    ['D-pad / left stick', 'Move'], [btnName(m.select), 'Select or launch'], [btnName(m.back), 'Back'],
    [btnName(m.favorite), 'Toggle favorite'], [btnName(m.options), 'Game options'],
    [btnName(m.prev) + ' / ' + btnName(m.next), 'Switch section'], [btnName(m.settings), 'Control centre']
  ];
  const navPanel = h('div', { class: 'panel' }, h('h2', null, 'Navigation'),
    h('div', { class: 'keys' }, nav.map(([k, t]) => [h('kbd', null, k), h('span', null, t)])),
    h('p', { class: 'note' }, 'Keyboard / TV remote: arrow keys, Enter, Esc or Back, F favorite, E options, C control centre, S settings, [ and ] sections. These controls work in the launcher only — whether a game itself accepts a controller has to be tested in that game.'));

  const remapPanel = h('div', { class: 'panel' }, h('h2', null, 'Button mapping'),
    h('div', { class: 'list' },
      ACTIONS.map(([a, label]) => h('button', { class: 'row', 'data-f': '', 'data-key': 'remap:' + a, 'data-act': 'remap', 'data-action': a },
        h('span', null, label), h('span', { class: 'val' }, labelFor(a)))),
      h('button', { class: 'row', 'data-f': '', 'data-key': 'remap-reset', 'data-act': 'remapReset' }, h('span', null, 'Reset to standard mapping'), h('span', { class: 'val' }, '↺'))),
    h('p', { class: 'note' }, 'Select a row, then press the controller button you want to use. Waits 6 seconds.'));

  root.replaceChildren(h('div', { class: 'cols' }, h('div', { class: 'col' }, status, testPanel), h('div', { class: 'col' }, navPanel, remapPanel)));
}

function updateTester(pad) {
  if (T.n !== pad.buttons.length || T.idx !== pad.index) { rerender(); return; }
  for (let i = 0; i < T.n; i++) {
    const bt = pad.buttons[i], on = bt.pressed || bt.value > 0.6;
    if (T.on[i] !== on) { T.on[i] = on; T.keys[i].classList.toggle('on', on); }
    if (T.bars[i]) {
      const v = Math.round(bt.value * 20) / 20;
      if (T.vals[i] !== v) { T.vals[i] = v; T.bars[i].style.setProperty('--v', v); }
    }
  }
  for (let s = 0; s < T.dots.length; s++) {
    const x = Math.round((pad.axes[s * 2] || 0) * 50) / 50, y = Math.round((pad.axes[s * 2 + 1] || 0) * 50) / 50;
    if (T.sx[s][0] !== x || T.sx[s][1] !== y) {
      T.sx[s][0] = x; T.sx[s][1] = y;
      T.dots[s].style.transform = `translate(${x * 150}%, ${y * 150}%)`;
    }
  }
  if (T.axes) {
    const txt = Array.from(pad.axes, (a) => (Math.round(a * 10) / 10).toFixed(1)).join('  ');
    if (txt !== T.lastAxes) { T.lastAxes = txt; T.axes.textContent = 'Axes ' + txt; }
  }
}

/* ---------- Settings view ---------- */
const SETTING_ROWS = [
  { key: 'startup', label: 'Startup animation', hint: 'Play the ARCADE intro each time the app opens', type: 'toggle' },
  { key: 'sound', label: 'Sound', hint: 'Soft interface sounds', type: 'toggle' },
  { key: 'motion', label: 'Reduce motion', hint: 'Auto follows your Android setting', type: 'choice',
    options: [['auto', 'Auto'], ['on', 'On'], ['off', 'Off']] },
  { key: 'scale', label: 'Interface size', type: 'choice', options: [['s', 'Small'], ['m', 'Medium'], ['l', 'Large']] },
  { key: 'hints', label: 'Button hints', hint: 'Controller prompts along the bottom', type: 'choice',
    options: [['auto', 'With controller'], ['always', 'Always'], ['off', 'Hidden']] },
  { key: 'launch', label: 'Launch mode', hint: 'This tab: most reliable. New tab: ARCADE stays open. In-app frame: only works if the game site allows embedding', type: 'choice',
    options: [['same', 'This tab'], ['tab', 'New tab'], ['frame', 'In-app frame']] },
  { key: 'ambient', label: 'Ambient background motion', hint: 'A very slow light drift behind the interface', type: 'toggle' },
  { key: 'fx', label: 'Visual effects', hint: 'Lite removes blur effects — better for older TVs', type: 'choice', options: [['rich', 'Rich'], ['lite', 'Lite']] }
];
const isStandalone = () => (window.matchMedia && matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true;

function renderSettings() {
  const root = $('#view-settings');
  const rows = SETTING_ROWS.map((r) => {
    const v = S.settings[r.key];
    const right = r.type === 'toggle' ? h('span', { class: 'sw', 'data-on': v ? '1' : '0' })
      : h('span', { class: 'val' }, r.options.find((o) => o[0] === v)[1]);
    return h('button', { class: 'row', 'data-f': '', 'data-key': 's:' + r.key, 'data-act': 'setting', 'data-setting': r.key, role: r.type === 'toggle' ? 'switch' : null,
      'aria-checked': r.type === 'toggle' ? String(!!v) : null }, h('span', null, r.label, r.hint ? h('small', null, r.hint) : null), right);
  });
  const hasRecent = S.games.some((g) => g.lastPlayed > 0);
  const actions = [
    h('button', { class: 'row', 'data-f': '', 'data-key': 's:fs', 'data-act': 'fullscreen' },
      h('span', null, 'Fullscreen', h('small', null, 'Hide the browser bars (needs a tap or key press)')), h('span', { class: 'val' }, '⛶')),
    h('button', { class: 'row', 'data-f': '', 'data-key': 's:clear', 'data-act': 'clearRecent' },
      h('span', null, 'Clear recently played', h('small', null, hasRecent ? 'Removes the list shown on Home' : 'The list is already empty')), h('span', { class: 'val' }, '✕')),
    h('button', { class: 'row', 'data-f': '', 'data-key': 's:restore', 'data-act': 'restoreDefaults' },
      h('span', null, 'Restore default games', h('small', null, 'Re-adds GTA Vice City and WASM Arcade if you removed them')), h('span', { class: 'val' }, '↺')),
    S.installEvt && !isStandalone() ? h('button', { class: 'row', 'data-f': '', 'data-key': 's:install', 'data-act': 'install' },
      h('span', null, 'Install ARCADE', h('small', null, 'Add to your home screen')), h('span', { class: 'val' }, '＋')) : null,
    h('button', { class: 'row danger', 'data-f': '', 'data-key': 's:reset', 'data-act': 'resetAll' },
      h('span', null, 'Reset launcher data', h('small', null, 'Deletes your library, favorites and settings on this device')), h('span', { class: 'val' }, '!'))
  ];
  const sw = h('span', { id: 'sw-state' }, 'checking…');
  root.replaceChildren(h('div', { class: 'view-settings-wrap' },
    h('div', { class: 'group-title' }, 'Preferences'), h('div', { class: 'list' }, rows),
    h('div', { class: 'group-title' }, 'Data'), h('div', { class: 'list' }, actions),
    h('p', { class: 'about' }, h('b', null, 'ARCADE ' + VERSION), ' — an independent launcher. Games open on their original websites and belong to their respective owners. ',
      'ARCADE is not affiliated with Sony or with wasmarcade.com. Offline: the launcher itself works offline, games need internet. Offline cache: ', sw, '.')));
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.getRegistration().then((r) => { const e = $('#sw-state'); if (e) e.textContent = r && r.active ? 'ready' : 'not active yet'; }).catch(() => {});
  } else { sw.textContent = 'not supported'; }
}

const RENDER = { home: renderHome, library: renderLibrary, favorites: renderFavorites, controller: renderController, settings: renderSettings };
const render = (v) => RENDER[v]();

/* Re-render current view and put focus back where it was. */
function rerender() {
  const a = document.activeElement;
  const inView = a && a.closest && a.closest('.view');
  let key = null, idx = -1;
  if (inView) {
    const owner = a.closest('[data-key]') || a;      // a tapped inner icon belongs to its card
    key = owner.dataset.key || null;
    idx = focusables(null).filter((x) => x.closest('.view')).indexOf(owner);
  }
  render(S.view);
  if (!inView || S.modals.length) return;
  let el = key && $(`#view-${S.view} [data-key="${cssEsc(key)}"]`);
  if (!el && idx >= 0) {
    const list = focusables(null).filter((x) => x.closest('.view'));
    el = list[Math.min(idx, list.length - 1)];
  }
  if (el) focusEl(el, { instant: true });
}

/* =====================================================================
   Views / navigation
   ===================================================================== */
function showView(v, opts) {
  opts = opts || {};
  if (!VIEWS.includes(v)) v = 'home';
  const prev = S.view;
  S.view = v;
  if (prev === 'controller' && v !== 'controller') { S.testMode = false; S.remap = null; }
  $$('.view').forEach((el) => { el.hidden = el.dataset.view !== v; });
  $$('#tabs .tab').forEach((t) => {
    const on = t.dataset.view === v;
    t.setAttribute('aria-selected', String(on)); t.tabIndex = on ? 0 : -1;
  });
  render(v);
  const el = $('#view-' + v);
  if (!opts.noAnim && !reducedMotion()) { el.classList.remove('enter'); void el.offsetWidth; el.classList.add('enter'); }
  if (opts.focus === 'tab') focusEl($(`#tabs [data-view="${v}"]`), { instant: true });
  else if (opts.focus !== 'none') {
    const target = contentFirst();
    if (target) focusEl(target, { instant: true });
  }
}
function cycleView(step) {
  const i = VIEWS.indexOf(S.view);
  const onTabs = !!(document.activeElement && document.activeElement.closest && document.activeElement.closest('#tabs'));
  showView(VIEWS[(i + step + VIEWS.length) % VIEWS.length], { focus: onTabs ? 'tab' : 'content' });
  beep('tab');
}
function goBack() {
  if (S.modals.length) { closeModal(); beep('back'); return; }
  if (S.game) { openGameMenu(); return; }
  if (S.view !== 'home') { showView('home', { focus: 'content' }); beep('back'); }
}
function toggleSettingsView() {
  if (S.view === 'settings') showView(S.prevView && S.prevView !== 'settings' ? S.prevView : 'home', { focus: 'content' });
  else { S.prevView = S.view; showView('settings', { focus: 'content' }); }
  beep('tab');
}

/* =====================================================================
   Modals
   ===================================================================== */
function openModal(content, onClose) {
  const scrim = h('div', { class: 'scrim', role: 'dialog', 'aria-modal': 'true' }, content);
  scrim.addEventListener('click', (e) => { if (e.target === scrim) closeModal(); });
  S.modals.push({ el: scrim, onClose, returnTo: document.activeElement });
  $('#modal-root').append(scrim);
  syncInert();
  const first = $('[data-f]', scrim);
  if (first) focusEl(first, { instant: true });
  return scrim;
}
function closeModal() {
  const m = S.modals.pop();
  if (!m) return;
  m.el.remove();
  syncInert();
  if (document.activeElement && document.activeElement.blur && !S.modals.length) document.activeElement.blur();
  const back = S.modals.length ? null : m.returnTo;
  if (back && document.contains(back) && visible(back)) focusEl(back, { instant: true });
  else if (!S.modals.length) ensureFocus();
  if (m.onClose) m.onClose();
}

function confirmModal(title, text, okLabel, onOk, danger) {
  const sheet = h('div', { class: 'sheet narrow' },
    h('h2', null, title), h('p', { class: 'sub' }, text),
    h('div', { class: 'sheet-actions' },
      h('button', { class: 'btn', 'data-f': '', 'data-act': 'close' }, 'Cancel'),
      h('button', { class: 'btn ' + (danger ? 'danger' : 'primary'), 'data-f': '', 'data-act': 'confirm' }, okLabel)));
  openModal(sheet);
  S.modals[S.modals.length - 1].onOk = onOk;
}

function openOptions(id) {
  const g = byId(id); if (!g) return;
  const opt = (icon, label, act, cls) => h('button', { class: 'row' + (cls ? ' ' + cls : ''), 'data-f': '', 'data-act': act, 'data-id': id, 'data-modal': '1' },
    h('span', null, label), h('span', { class: 'val' }, icon));
  const sheet = h('div', { class: 'sheet narrow' },
    h('h2', null, g.title), h('p', { class: 'sub' }, hostOf(g.url)),
    h('dl', { class: 'kv' },
      h('dt', null, 'Platform'), h('dd', null, PLATFORMS[g.platform]),
      h('dt', null, 'Last played'), h('dd', null, g.lastPlayed ? ago(g.lastPlayed) : 'Never'),
      g.added > 1e12 ? [h('dt', null, 'Added'), h('dd', null, new Date(g.added).toLocaleDateString())] : null,
      h('dt', null, 'About'), h('dd', null, g.desc || '—')),
    h('div', { class: 'list' },
      opt('▶', 'Play', 'launch'),
      opt(g.fav ? '♥' : '♡', g.fav ? 'Remove from favorites' : 'Add to favorites', 'fav'),
      opt('✎', 'Edit details', 'edit'),
      S.settings.featuredId === g.id || (!S.settings.featuredId && S.games[0] === g) ? null : opt('★', 'Set as featured', 'feature'),
      opt('✕', 'Remove from library', 'remove', 'danger')),
    h('div', { class: 'sheet-actions' }, h('button', { class: 'btn', 'data-f': '', 'data-act': 'close' }, 'Close')));
  openModal(sheet);
}

/* ---------- Add / edit game ---------- */
function fieldEl(name, label, attrs, value) {
  return h('label', { class: 'field' + (attrs.wide ? ' wide' : '') }, h('span', null, label),
    h('input', Object.assign({ name, type: 'text', 'data-f': '', value: value || '', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false' }, attrs.input)),
    h('em', { class: 'err', 'data-err': name }));
}
function openGameForm(game) {
  const editing = game || null;
  const plat = editing ? editing.platform : 'unknown';
  const form = h('form', { class: 'form', novalidate: '' },
    fieldEl('title', 'Game name', { input: { maxlength: '60', autocapitalize: 'words', enterkeyhint: 'next' } }, editing && editing.title),
    fieldEl('url', 'Game URL', { input: { inputmode: 'url', placeholder: 'https://…', enterkeyhint: 'next' } }, editing && editing.url),
    fieldEl('image', 'Image URL (optional)', { input: { inputmode: 'url', placeholder: 'https://…/cover.jpg', enterkeyhint: 'next' } }, editing && editing.image),
    fieldEl('desc', 'Description (optional)', { input: { maxlength: '160', enterkeyhint: 'done' } }, editing && editing.desc),
    h('div', { class: 'field wide' }, h('span', null, 'Platform'),
      h('div', { class: 'seg', role: 'radiogroup', 'aria-label': 'Platform' },
        [['mobile', 'Mobile'], ['pc', 'PC'], ['both', 'Both'], ['unknown', 'Not set']].map(([v, t]) =>
          h('button', { type: 'button', role: 'radio', 'aria-checked': String(v === plat), 'data-f': '', 'data-act': 'plat', 'data-v': v }, t)))),
    h('div', { class: 'sheet-actions wide' },
      h('button', { type: 'button', class: 'btn', 'data-f': '', 'data-act': 'close' }, 'Cancel'),
      h('button', { type: 'submit', class: 'btn primary', 'data-f': '' }, editing ? 'Save changes' : 'Add game')));
  form.addEventListener('submit', (e) => { e.preventDefault(); submitGame(form, editing); });
  openModal(h('div', { class: 'sheet' }, h('h2', null, editing ? 'Edit game' : 'Add game'),
    h('p', { class: 'sub' }, 'Games open on their original website. Only http(s) links are accepted.'), form));
}

function submitGame(form, editing) {
  const val = (n) => form.elements[n].value.trim();
  const errs = {};
  const title = val('title');
  if (!title) errs.title = 'Enter a name'; else if (title.length > 60) errs.title = '60 characters max';
  const u = parseUrl(val('url'), true);
  if (u.error) errs.url = u.error;
  else {
    const dup = S.games.find((g) => (!editing || g.id !== editing.id) && sameUrl(g.url, u.url));
    if (dup) errs.url = `Already in your library as “${dup.title}”`;
  }
  const im = parseUrl(val('image'), false);
  if (im.error) errs.image = im.error;
  const desc = val('desc');
  if (desc.length > 160) errs.desc = '160 characters max';

  let firstBad = null;
  for (const n of ['title', 'url', 'image', 'desc']) {
    const input = form.elements[n], bad = !!errs[n];
    input.setAttribute('aria-invalid', String(bad));
    $(`[data-err="${n}"]`, form).textContent = errs[n] || '';
    if (bad && !firstBad) firstBad = input;
  }
  if (firstBad) { focusEl(firstBad, { instant: true }); beep('error'); return; }

  const sel = $('[role="radio"][aria-checked="true"]', form);
  const platform = sel ? sel.dataset.v : 'unknown';
  let id;
  if (editing) {
    Object.assign(editing, { title, url: u.url, image: im.url, desc, platform });
    id = editing.id;
  } else {
    id = uid();
    S.games.push({ id, title, url: u.url, image: im.url, desc, platform, hue: hashHue(title + u.url), fav: false, lastPlayed: 0, added: Date.now() });
  }
  saveGames();
  closeModal();
  toast(editing ? 'Saved' : `Added “${title}”`);
  beep('select');
  if (editing) rerender();
  else {
    showView('library', { focus: 'none' });
    const el = $(`#view-library [data-key="g:${cssEsc(id)}"]`);
    if (el) focusEl(el, { instant: true });
  }
}

/* =====================================================================
   Actions
   ===================================================================== */
function toggleFav(id) {
  const g = byId(id); if (!g) return;
  g.fav = !g.fav; saveGames();
  toast(g.fav ? 'Added to favorites' : 'Removed from favorites');
  beep('toggle');
  rerender();
}

let launchTimer = 0;
function launch(id) {
  const g = byId(id);
  if (!g || S.launching || S.game) return;
  const u = parseUrl(g.url, true);
  if (u.error) { toast('This game has an invalid link — edit it first'); beep('error'); return; }
  g.lastPlayed = Date.now();
  saveGames();                       // saved synchronously, before anything opens
  const mode = S.settings.launch;
  if (mode === 'frame') openGame(g, u.url);
  else if (mode === 'tab') openTab(g, u.url);
  else launchSame(g, u.url);
}

/* This tab: direct navigation to the original page — no iframe, no intermediate page. */
function launchSame(g, url) {
  S.launching = true;
  saveUi(true);                      // so ARCADE can restore the selected game & section on return
  stopPolling(); stopClock();
  toast('Opening ' + g.title + '…');
  beep('launch');
  location.assign(url);
  clearTimeout(launchTimer);
  launchTimer = setTimeout(() => { S.launching = false; startClock(); resumePolling(); }, 5000);   // only matters if navigation was blocked
}

/* New tab: ARCADE stays open in its own tab. Browsers only allow this from a real tap/click. */
function openTab(g, url) {
  let w = null;
  try { w = window.open(url, '_blank'); } catch (_) { w = null; }
  if (w) {
    try { w.opener = null; } catch (_) {}
    toast(g.title + ' opened in a new tab — switch back to return to ARCADE');
    beep('launch'); rerender();
  } else openBlocked(g, url);
}
function openBlocked(g, url) {
  openModal(h('div', { class: 'sheet narrow' },
    h('h2', null, 'New tab was blocked'),
    h('p', { class: 'sub' }, 'Browsers only allow new tabs from a tap or click (a controller button does not always count).'),
    h('div', { class: 'list' },
      h('a', { class: 'row', href: url, target: '_blank', rel: 'noopener', 'data-f': '', 'data-key': 'blk:open' }, h('span', null, 'Open game in a new tab'), h('span', { class: 'val' }, '↗')),
      h('button', { class: 'row', 'data-f': '', 'data-act': 'sameTab', 'data-id': g.id, 'data-modal': '1' }, h('span', null, 'Open in this tab instead'), h('span', { class: 'val' }, '▶'))),
    h('div', { class: 'sheet-actions' }, h('button', { class: 'btn', 'data-f': '', 'data-act': 'close' }, 'Cancel'))));
}

/* In-app frame: dedicated game view with an Exit bar. Many sites forbid embedding;
   the browser cannot tell us when that happens, so "New tab" is always one tap away. */
function openGame(g, url) {
  const owner = document.activeElement && document.activeElement.closest ? document.activeElement.closest('[data-key]') : null;
  S.gameFrom = { key: owner ? owner.dataset.key : '' };
  S.game = { id: g.id, url };
  $('#gv-title').textContent = g.title;
  $('#gv-frame').src = url;
  $('#gameview').hidden = false;
  document.documentElement.classList.add('in-game');
  syncInert();
  try { history.pushState({ arcadeGame: 1 }, ''); } catch (_) {}   // Android Back / TV Back leaves the game
  P.holdAt = 0;
  beep('launch');
  setTimeout(() => { if (S.game) $('#gv-frame').focus(); }, 60);
}
function closeGame(fromPop) {
  if (!S.game) return;
  const from = S.gameFrom;
  S.game = null;
  $('#gv-frame').src = 'about:blank';
  $('#gameview').hidden = true;
  document.documentElement.classList.remove('in-game');
  syncInert();
  if (!fromPop && history.state && history.state.arcadeGame) { S.ignorePop = true; history.back(); }
  rerender();                                          // refresh Recently Played
  const el = from && from.key ? $(`#view-${S.view} [data-key="${cssEsc(from.key)}"]`) : null;
  if (el) focusEl(el, { instant: true }); else ensureFocus();
  toast('Back in ARCADE');
}
function openGameMenu() {
  if (!S.game || S.modals.length) return;
  const g = byId(S.game.id);
  const opt = (icon, label, a, cls) => h('button', { class: 'row' + (cls ? ' ' + cls : ''), 'data-f': '', 'data-act': a, 'data-modal': '1' },
    h('span', null, label), h('span', { class: 'val' }, icon));
  openModal(h('div', { class: 'sheet narrow' },
    h('h2', null, g ? g.title : 'Game'), h('p', { class: 'sub' }, 'The game stays loaded while this menu is open. Exit returns to ARCADE.'),
    h('div', { class: 'list' },
      opt('▶', 'Resume', 'gvResume'), opt('↗', 'Open in a new tab instead', 'gvTab'),
      opt('⛶', document.fullscreenElement ? 'Leave fullscreen' : 'Fullscreen', 'fullscreen'), opt('✕', 'Exit game', 'gvExit', 'danger'))));
}
window.addEventListener('popstate', () => {
  if (S.ignorePop) { S.ignorePop = false; return; }
  if (S.game) closeGame(true);
});

function toggleFullscreen() {
  const d = document;
  if (d.fullscreenElement) { d.exitFullscreen().catch(() => {}); return; }
  const el = d.documentElement;
  if (!el.requestFullscreen) { toast('Fullscreen is not supported in this browser'); return; }
  el.requestFullscreen().catch(() => toast('Fullscreen needs a tap or key press first'));
}
document.addEventListener('fullscreenchange', () => { refreshCC(); if (S.view === 'settings') rerender(); });

/* ---------- Control centre, history ---------- */
function openHistory() {
  const list = recents(12);
  openModal(h('div', { class: 'sheet narrow' },
    h('h2', null, 'Recently played'), h('p', { class: 'sub' }, list.length ? 'Newest first' : 'Nothing played yet.'),
    h('div', { class: 'list' }, list.map((g) => h('button', { class: 'row', 'data-f': '', 'data-act': 'launch', 'data-id': g.id, 'data-modal': '1', 'data-hue': hueOf(g) },
      h('span', null, g.title, h('small', null, ago(g.lastPlayed))), h('span', { class: 'val' }, '▶')))),
    h('div', { class: 'sheet-actions' }, h('button', { class: 'btn', 'data-f': '', 'data-act': 'close' }, 'Close'))));
}
function ccSheet() {
  const d = new Date(), st = S.settings;
  const tile = (icon, label, sub, attrs, on) => h('button', Object.assign({ class: 'tile', 'data-f': '', 'data-on': on ? '1' : '0' }, attrs),
    h('span', { class: 'ti' }, icon), label, h('small', null, sub));
  const nav = (view, key) => ({ 'data-act': 'goto', 'data-view': view, 'data-modal': '1', 'data-key': 'cc:' + key });
  return h('div', { class: 'sheet wide' },
    h('div', { class: 'cc-head' },
      h('div', null, h('div', { class: 'cc-time' }, d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })),
        h('div', { class: 'cc-date' }, d.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' }))),
      h('div', { class: 'cc-pad' }, S.padOn ? 'Controller: ' + S.padName : 'No controller', h('br'), navigator.onLine ? 'Online' : 'Offline — games need internet')),
    h('div', { class: 'tiles' },
      tile('⌂', 'Home', 'Featured & recent', nav('home', 'home')),
      tile('▤', 'Library', S.games.length + ' game' + (S.games.length === 1 ? '' : 's'), nav('library', 'lib')),
      tile('↺', 'History', S.games.filter((g) => g.lastPlayed > 0).length + ' played', { 'data-act': 'history', 'data-modal': '1', 'data-key': 'cc:hist' }),
      tile('◎', 'Controller', S.padOn ? 'Connected' : 'Not connected', nav('controller', 'pad')),
      tile('♪', 'Sound', st.sound ? 'On' : 'Muted', { 'data-act': 'setting', 'data-setting': 'sound', 'data-key': 'cc:sound' }, st.sound),
      tile('⛶', 'Fullscreen', document.fullscreenElement ? 'On' : 'Off', { 'data-act': 'fullscreen', 'data-key': 'cc:fs' }, !!document.fullscreenElement),
      tile('↗', 'Launch mode', LAUNCH_LABELS[st.launch], { 'data-act': 'setting', 'data-setting': 'launch', 'data-key': 'cc:launch' }),
      tile('⚙', 'Settings', 'Visual & controller', nav('settings', 'set'))),
    h('div', { class: 'sheet-actions' }, h('button', { class: 'btn', 'data-f': '', 'data-act': 'close', 'data-key': 'cc:close' }, 'Close')));
}
const LAUNCH_LABELS = { same: 'This tab', tab: 'New tab', frame: 'In-app frame' };
const ccOpen = () => S.modals.some((m) => m.cc);
function openControlCentre() {
  if (ccOpen()) { closeModal(); beep('back'); return; }
  if (S.modals.length || S.game) return;
  openModal(ccSheet());
  S.modals[S.modals.length - 1].cc = true;
  beep('tab');
}
function refreshCC() {
  const m = S.modals.find((x) => x.cc);
  if (!m) return;
  const a = document.activeElement, key = a && a.dataset ? a.dataset.key : null;
  m.el.replaceChildren(ccSheet());
  const el = key && m.el.querySelector(`[data-key="${cssEsc(key)}"]`);
  if (el) focusEl(el, { instant: true });
}

/* ---------- Hero preview, UI state, system status ---------- */
function previewHero(id) {
  const g = byId(id), hero = $('#hero');
  if (!g || !hero || hero.dataset.id === id) return;
  hero.dataset.id = id;
  hero.firstElementChild.replaceWith(art(g));
  const f = featured();
  $('.eyebrow', hero).textContent = f && f.id === id ? 'Featured' : 'Selected';
  $('h1', hero).textContent = g.title;
  $('p', hero).textContent = g.desc || hostOf(g.url);
  const b = $('[data-key="hero-play"]', hero);
  if (b) { b.dataset.id = id; b.dataset.hue = hueOf(g); }
}
function saveUi(fromGame) {
  store.set(LS_UI, { view: S.view, key: S.lastFocus[S.view] || '', ts: Date.now(), fromGame: !!fromGame });
}
function restoreUi() {
  const u = store.get(LS_UI, null);
  if (!u || !u.fromGame || Date.now() - (u.ts || 0) > 6 * 3600 * 1000) return null;
  store.set(LS_UI, Object.assign({}, u, { fromGame: false }));
  return u;
}
function updateSys() {
  const el = $('#sys'); if (!el) return;
  const items = [h('span', { class: navigator.onLine ? '' : 'off' }, navigator.onLine ? 'Online' : 'Offline')];
  if (S.battery) items.push(h('span', null, Math.round(S.battery.level * 100) + '%' + (S.battery.charging ? ' ⚡' : '')));
  el.replaceChildren(...items);
}
function initSys() {
  window.addEventListener('online', updateSys);
  window.addEventListener('offline', updateSys);
  if (navigator.getBattery) {
    navigator.getBattery().then((b) => { S.battery = b; b.addEventListener('levelchange', updateSys); b.addEventListener('chargingchange', updateSys); updateSys(); }).catch(() => {});
  }
  updateSys();
}

function cycleSetting(key) {
  const row = SETTING_ROWS.find((r) => r.key === key); if (!row) return;
  if (row.type === 'toggle') S.settings[key] = !S.settings[key];
  else {
    const vals = row.options.map((o) => o[0]);
    S.settings[key] = vals[(vals.indexOf(S.settings[key]) + 1) % vals.length];
  }
  saveSettings(); applySettings(); beep('toggle');
  rerender(); refreshCC();
}

function act(name, el) {
  const id = el.dataset.id;
  const modal = el.dataset.modal === '1';
  switch (name) {
    case 'launch': if (modal) closeModal(); launch(id); break;
    case 'fav': if (modal) closeModal(); toggleFav(id); break;
    case 'more': openOptions(id); beep('select'); break;
    case 'edit': closeModal(); openGameForm(byId(id)); break;
    case 'feature': closeModal(); S.settings.featuredId = id; saveSettings(); toast('Featured game updated'); rerender(); break;
    case 'remove': {
      const g = byId(id); closeModal(); if (!g) break;
      confirmModal('Remove game?', `“${g.title}” will be removed from your library on this device. The game itself is not affected.`, 'Remove', () => {
        S.games = S.games.filter((x) => x.id !== id);
        if (S.settings.featuredId === id) { S.settings.featuredId = ''; saveSettings(); }
        saveGames(); toast('Removed'); rerender();
      }, true);
      break;
    }
    case 'goto': if (modal) closeModal(); showView(el.dataset.view, { focus: 'content' }); beep('tab'); break;
    case 'tab': showView(el.dataset.view, { focus: 'tab' }); beep('tab'); break;
    case 'add': openGameForm(); beep('select'); break;
    case 'close': closeModal(); beep('back'); break;
    case 'history': if (modal) closeModal(); openHistory(); beep('select'); break;
    case 'sameTab': { const g = byId(id); if (modal) closeModal(); if (g) launchSame(g, g.url); break; }
    case 'fullscreen': if (modal) closeModal(); toggleFullscreen(); break;
    case 'gvExit': if (modal) closeModal(); closeGame(false); break;
    case 'gvResume': closeModal(); $('#gv-frame').focus(); break;
    case 'gvMenu': openGameMenu(); break;
    case 'gvTab': {
      const gm = S.game; if (!gm) break;
      const g2 = byId(gm.id); if (modal) closeModal(); closeGame(false); if (g2) openTab(g2, gm.url); break;
    }
    case 'confirm': { const m = S.modals[S.modals.length - 1]; const cb = m && m.onOk; closeModal(); beep('select'); if (cb) cb(); break; }
    case 'plat': {
      $$('[role="radio"]', el.parentElement).forEach((b) => b.setAttribute('aria-checked', String(b === el)));
      beep('toggle'); break;
    }
    case 'setting': cycleSetting(el.dataset.setting); break;
    case 'clearRecent':
      S.games.forEach((g) => { g.lastPlayed = 0; }); saveGames(); toast('Recently played cleared'); beep('select'); rerender(); break;
    case 'restoreDefaults': {
      let added = 0;
      for (const d of DEFAULT_GAMES()) if (!S.games.some((g) => g.id === d.id || sameUrl(g.url, d.url))) { S.games.push(d); added++; }
      saveGames(); toast(added ? `Restored ${added} game${added > 1 ? 's' : ''}` : 'Defaults are already in your library'); beep('select'); break;
    }
    case 'resetAll':
      confirmModal('Reset launcher data?', 'This deletes your game library, favorites, recently played list and settings on this device.', 'Reset', () => {
        try { localStorage.removeItem(LS_GAMES); localStorage.removeItem(LS_SETTINGS); } catch (_) {}
        S.games = DEFAULT_GAMES(); store.set(LS_GAMES, S.games);
        S.settings = DEFAULT_SETTINGS(); applySettings(); renderHints();
        toast('Launcher reset'); rerender();
      }, true);
      break;
    case 'install':
      if (S.installEvt) { const ev = S.installEvt; S.installEvt = null; ev.prompt(); ev.userChoice.finally(() => { if (S.view === 'settings') rerender(); }); }
      break;
    case 'testmode':
      S.testMode = !S.testMode; toast(S.testMode ? 'Test mode on' : 'Test mode off'); rerender(); break;
    case 'remap':
      if (!S.padOn) { toast('Connect a controller first'); beep('error'); break; }
      S.remap = { action: el.dataset.action, t0: performance.now() }; rerender(); break;
    case 'remapReset':
      S.settings.map = Object.assign({}, DEFAULT_MAP); saveSettings(); renderHints(); toast('Mapping reset'); beep('select'); rerender(); break;
    default: break;
  }
}

function activate(el) {
  if (!el) return;
  if (el.dataset && el.dataset.act) { if (el.dataset.act !== 'launch' && el.dataset.act !== 'tab') beep('select'); act(el.dataset.act, el); }
  else if (el.tagName === 'BUTTON' || el.tagName === 'A') el.click();
}
function favFocused() {
  const el = document.activeElement;
  if (!S.modals.length && el && el.dataset && el.dataset.id) toggleFav(el.dataset.id);
}
function optionsFocused() {
  const el = document.activeElement;
  if (!S.modals.length && el && el.dataset && el.dataset.id && !el.dataset.modal) { openOptions(el.dataset.id); beep('select'); }
}

/* Delegated pointer activation (touch / mouse) */
document.addEventListener('click', (e) => {
  const el = e.target.closest && e.target.closest('[data-act]');
  if (!el) return;
  e.preventDefault();
  activate(el);
});
/* Long-press on a card opens its options */
document.addEventListener('contextmenu', (e) => {
  if (e.target.closest && e.target.closest('input')) return;
  e.preventDefault();
  const c = e.target.closest && e.target.closest('[data-id]');
  if (c && !S.modals.length && c.dataset.id) openOptions(c.dataset.id);
});

/* =====================================================================
   Keyboard (fallback)
   ===================================================================== */
const setTouch = (on) => document.body.classList.toggle('touch', on);
document.addEventListener('pointerdown', (e) => { setTouch(true); skipBoot(); actxWake(); }, { passive: true });
function actxWake() { if (actx && actx.state === 'suspended') actx.resume(); }

document.addEventListener('keydown', (e) => {
  if (e.altKey || e.ctrlKey || e.metaKey) return;
  if (S.booting) { skipBoot(); return; }
  setTouch(false);
  const t = e.target, typing = t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA');
  const k = e.key;
  if (k === 'GoBack' || k === 'BrowserBack' || e.keyCode === 4) { e.preventDefault(); goBack(); return; }   // Android TV remote Back
  if (S.game && !S.modals.length) {                       // in-app game view: only Esc/Back (menu) and arrows for the bar
    if (k === 'Escape' || k === 'Backspace') { e.preventDefault(); openGameMenu(); }
    else if (k.startsWith('Arrow')) { e.preventDefault(); move(k.slice(5).toLowerCase()); }
    return;
  }
  if (k === 'ArrowUp' || k === 'ArrowDown') { e.preventDefault(); move(k === 'ArrowUp' ? 'up' : 'down'); return; }
  if (typing) { if (k === 'Escape') { e.preventDefault(); goBack(); } return; }
  switch (k) {
    case 'ArrowLeft': e.preventDefault(); move('left'); break;
    case 'ArrowRight': e.preventDefault(); move('right'); break;
    case 'Enter': case ' ':
      if (t && t.tagName === 'ARTICLE') { e.preventDefault(); activate(t); }   // buttons activate natively
      else if (!t || t === document.body) { e.preventDefault(); ensureFocus(); }
      break;
    case 'Escape': case 'Backspace': e.preventDefault(); goBack(); break;
    case 'f': case 'F': favFocused(); break;
    case 'e': case 'E': optionsFocused(); break;
    case 's': case 'S': if (!S.modals.length) toggleSettingsView(); break;
    case 'c': case 'C': openControlCentre(); break;
    case '[': case 'PageUp': if (!S.modals.length) { e.preventDefault(); cycleView(-1); } break;
    case ']': case 'PageDown': if (!S.modals.length) { e.preventDefault(); cycleView(1); } break;
    default: break;
  }
});

/* =====================================================================
   Gamepad
   ===================================================================== */
const P = { raf: 0, idx: null, prev: [], primed: false, dir: null, nextAt: 0, lock: 0, holdAt: 0 };
const DIRS = ['up', 'down', 'left', 'right'];
const ACTION_BTNS = ['select', 'back', 'favorite', 'options', 'prev', 'next', 'settings'];
const REPEAT_DELAY = 380, REPEAT_RATE = 130, LOCK_MS = 90, STICK = 0.6;

function getPad() {
  if (!navigator.getGamepads) return null;
  const pads = navigator.getGamepads();
  const cur = P.idx != null ? pads[P.idx] : null;
  if (cur && cur.connected) return cur;
  for (const p of pads) if (p && p.connected) { P.idx = p.index; return p; }
  return null;
}

function setPadStatus(pad) {
  const on = !!pad;
  S.padOn = on;
  document.body.classList.toggle('has-pad', on);
  if (pad) {
    S.padStd = pad.mapping === 'standard';
    S.padPS = /054c|dualsense|dualshock|playstation|wireless controller/i.test(pad.id) && !/xbox/i.test(pad.id);
    S.padName = cleanName(pad.id);
  } else { S.padStd = true; S.padPS = false; S.padName = ''; }
  const lab = $('#pad-label'); lab.textContent = on ? 'Controller' : 'No controller'; lab.title = on ? S.padName : '';
  renderHints();
  if (S.view === 'controller' && !S.modals.length) rerender();
}

function startPolling() {
  if (P.raf || document.hidden || S.launching) return;
  P.primed = false; P.dir = null; P.holdAt = 0;
  P.raf = requestAnimationFrame(poll);
}
function stopPolling() {
  if (P.raf) cancelAnimationFrame(P.raf);
  P.raf = 0; P.dir = null;
}
function resumePolling() {
  if (document.hidden || S.launching) return;
  const pad = getPad();
  if (pad) { if (!S.padOn) setPadStatus(pad); startPolling(); }
  else if (S.padOn) onPadLost();
}
function onPadLost() {
  stopPolling();
  if (!S.padOn) return;
  S.remap = null; S.testMode = false;
  setPadStatus(null);
  toast('Controller disconnected');
}

window.addEventListener('gamepadconnected', (e) => {
  P.idx = e.gamepad.index;
  const pad = getPad() || e.gamepad;
  setPadStatus(pad);
  toast('Controller connected: ' + cleanName(pad.id));
  beep('tab');
  if (S.booting) skipBoot();
  else if (!S.modals.length) ensureFocus();
  setTouch(false);
  startPolling();
});
window.addEventListener('gamepaddisconnected', (e) => {
  if (P.idx === e.gamepad.index) P.idx = null;
  const pad = getPad();
  if (pad) { setPadStatus(pad); startPolling(); } else onPadLost();
});

function poll(now) {
  P.raf = 0;
  const pad = getPad();
  if (!pad) { onPadLost(); return; }
  handlePad(pad, now);
  if (S.padOn && !document.hidden && !S.launching) P.raf = requestAnimationFrame(poll);
}

function handlePad(pad, now) {
  const b = pad.buttons, n = b.length, map = S.settings.map;
  const down = (i) => { const x = b[i]; return !!x && (x.pressed || x.value > 0.6); };
  const savePrev = () => { for (let i = 0; i < n; i++) P.prev[i] = down(i); P.prev.length = n; };

  /* First frame after (re)connect: record held buttons, act on nothing. */
  if (!P.primed) { P.primed = true; savePrev(); return; }

  if (S.view === 'controller' && !S.modals.length && !S.game) updateTester(pad);

  /* Any press skips the startup animation. */
  if (S.booting) { for (let i = 0; i < n; i++) if (down(i) && !P.prev[i]) { skipBoot(); break; } savePrev(); return; }

  /* In-app game view: the game owns the controller. Hold Select + Start for ~1 s to open the pause menu. */
  if (S.game && !S.modals.length) {
    if (down(8) && down(9)) { if (!P.holdAt) P.holdAt = now; else if (now - P.holdAt > 900) { P.holdAt = 0; openGameMenu(); } } else P.holdAt = 0;
    savePrev(); return;
  }

  /* Remap: next newly pressed button becomes the binding. */
  if (S.remap) {
    if (now - S.remap.t0 > 6000) { S.remap = null; toast('Remap cancelled'); rerender(); }
    else {
      for (let i = 0; i < n; i++) {
        if (down(i) && !P.prev[i]) { assignMap(S.remap.action, i); break; }
      }
    }
    savePrev(); return;
  }

  /* Test mode: navigation paused; hold Back for 1 s to leave. */
  if (S.testMode) {
    if (down(map.back)) {
      if (!P.holdAt) P.holdAt = now;
      else if (now - P.holdAt > 1000) { S.testMode = false; P.holdAt = 0; toast('Test mode off'); rerender(); }
    } else P.holdAt = 0;
    savePrev(); return;
  }

  /* Direction: D-pad buttons first, then the left stick (with dead-zone). */
  let dir = null;
  for (const d of DIRS) if (down(map[d])) { dir = d; break; }
  if (!dir) {
    const ax = pad.axes[0] || 0, ay = pad.axes[1] || 0;
    if (Math.hypot(ax, ay) > STICK) dir = Math.abs(ax) > Math.abs(ay) ? (ax > 0 ? 'right' : 'left') : (ay > 0 ? 'down' : 'up');
  }
  if (dir !== P.dir) {
    P.dir = dir;
    if (dir && now >= P.lock) { P.lock = now + LOCK_MS; P.nextAt = now + REPEAT_DELAY; padMove(dir); }
  } else if (dir && now >= P.nextAt) {
    P.nextAt = now + REPEAT_RATE; padMove(dir);
  }

  /* Buttons act once per press (edge-triggered) with a short global lock. */
  for (const a of ACTION_BTNS) {
    const i = map[a];
    if (down(i) && !P.prev[i] && now >= P.lock) { P.lock = now + LOCK_MS; padAction(a); }
  }
  savePrev();
}

function padMove(dir) { setTouch(false); if (!ensureFocusOnly()) move(dir); }
function ensureFocusOnly() {   // if nothing is focused yet, the first press just focuses something
  const a = document.activeElement;
  const scope = scopeEl();
  if (a && a.matches && a.matches('[data-f]') && visible(a) && (!scope || scope.contains(a))) return false;
  ensureFocus(); return true;
}
function padAction(a) {
  setTouch(false);
  const modal = S.modals.length > 0;
  switch (a) {
    case 'select': { if (ensureFocusOnly()) break; const el = document.activeElement; if (el.tagName !== 'INPUT') activate(el); break; }
    case 'back': goBack(); break;
    case 'favorite': favFocused(); break;
    case 'options': optionsFocused(); break;
    case 'prev': if (!modal) cycleView(-1); break;
    case 'next': if (!modal) cycleView(1); break;
    case 'settings': if (!modal || ccOpen()) openControlCentre(); break;
    default: break;
  }
}
function assignMap(action, index) {
  const m = S.settings.map, old = m[action];
  for (const a in m) if (a !== action && m[a] === index) m[a] = old;   // swap so no two actions share a button
  m[action] = index;
  S.remap = null;
  saveSettings(); renderHints();
  toast(`${ACTIONS.find((x) => x[0] === action)[1]} → ${btnName(index)}`);
  rerender();
}

function renderHints() {
  const m = S.settings.map, el = $('#hints');
  const item = (k, t) => h('span', null, h('kbd', null, k), t);
  el.replaceChildren(item(btnName(m.select), 'Select'), item(btnName(m.back), 'Back'), item(btnName(m.favorite), 'Favorite'),
    item(btnName(m.options), 'Options'), item(btnName(m.prev) + ' ' + btnName(m.next), 'Sections'), item(btnName(m.settings), 'Menu'));
}

/* =====================================================================
   Clock (minute resolution, paused while hidden)
   ===================================================================== */
let clockTimer = 0;
function tickClock() {
  const d = new Date();
  $('#clock').textContent = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  $('#date').textContent = d.toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' });
  clockTimer = setTimeout(tickClock, 60000 - (Date.now() % 60000) + 50);
}
function stopClock() { clearTimeout(clockTimer); clockTimer = 0; }
function startClock() { stopClock(); tickClock(); }

/* =====================================================================
   Startup animation control
   ===================================================================== */
function initBoot() {
  const root = document.documentElement;
  if (!root.classList.contains('booting')) return;
  S.booting = true;
  const stage = $('#stage');
  const end = () => {
    if (!S.booting) return;
    S.booting = false; S.skipping = false;
    root.classList.remove('booting', 'boot-skip');
    if (!S.modals.length) ensureFocus();
  };
  S.endBoot = end;
  stage.addEventListener('animationend', (e) => { if (e.target === stage && (e.animationName === 'appIn' || e.animationName === 'appSkip')) end(); });
  setTimeout(end, 4800);                       // safety net
}
function skipBoot() {
  if (!S.booting || S.skipping) return;
  S.skipping = true;
  document.documentElement.classList.add('boot-skip');
  setTimeout(() => { if (S.endBoot) S.endBoot(); }, 340);
}

/* =====================================================================
   Lifecycle: visibility, bfcache, PWA
   ===================================================================== */
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { stopPolling(); stopClock(); }
  else { startClock(); resumePolling(); if (S.view === 'home') rerender(); }
});
window.addEventListener('pagehide', () => { clearTimeout(launchTimer); stopPolling(); stopClock(); });
window.addEventListener('pageshow', (e) => {
  if (!e.persisted) return;                    // restored from the back/forward cache after a game
  S.launching = false;
  startClock(); resumePolling();
  const t = $('#toast'); if (t) t.classList.remove('show');
  rerender();
});

window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); S.installEvt = e; if (S.view === 'settings' && !S.modals.length) rerender(); });
window.addEventListener('appinstalled', () => { S.installEvt = null; toast('ARCADE installed'); });

if ('serviceWorker' in navigator) {
  const hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (hadController) toast('ARCADE updated — close and reopen it to use the new version'); });
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js', { scope: './' }).catch(() => { /* offline support is optional */ });
  });
}

/* =====================================================================
   Init
   ===================================================================== */
function init() {
  S.settings = loadSettings();
  S.games = loadGames();
  applySettings();
  renderHints();
  initBoot();
  startClock();
  initSys();
  const ui = restoreUi();                      // set when a game was opened in this tab
  if (ui && VIEWS.includes(ui.view)) {
    if (ui.key) S.lastFocus[ui.view] = ui.key;
    showView(ui.view, { focus: 'content', noAnim: true });
  } else {
    showView('home', { focus: 'none', noAnim: true });
    const hero = $('#view-home [data-key="hero-play"]') || $('#view-home [data-f]');
    if (hero) focusEl(hero, { instant: true });
  }
  const pad = getPad();
  if (pad) { setPadStatus(pad); startPolling(); }
}
init();

})();
