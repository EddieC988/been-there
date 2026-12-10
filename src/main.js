import * as d3 from 'd3';
import * as topojson from 'topojson-client';
import '@fontsource/overpass/400.css';
import '@fontsource/overpass/600.css';
import '@fontsource/overpass/800.css';
import './style.css';
import * as store from './store.js';

const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)], root = document.documentElement;
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const pad = n => String(n).padStart(2, '0');
const today = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const fmtDate = s => { if (!/^\d{4}-\d\d-\d\d$/.test(s || '')) return ''; const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }); };
const conv = (d, f, t) => f === t ? d : t === 'km' ? d * 1.609344 : d / 1.609344;
const num = n => (n >= 100 ? Math.round(n) : Math.round(n * 10) / 10).toLocaleString();
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const ls = { get(k, f) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : f; } catch { return f; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* ignore */ } } };
const UI = 'beenthere.ui.v1', THEME = 'beenthere.theme', MAXPH = 20;
const DOT = 'M-7,0a7,7 0 1,0 14,0a7,7 0 1,0 -14,0Z', TRI = 'M0,-10L9.5,6.5H-9.5Z';
const X = '<svg class="i" viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>';
const CAM = '<svg class="i" viewBox="0 0 24 24"><path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/></svg>';
const word = r => r === 'us' ? 'state' : 'country';
const unitWord = (us, n) => us ? (n === 1 ? 'state' : 'states') : (n === 1 ? 'country' : 'countries');
const plural = (n, a, b) => `${n} ${n === 1 ? a : b}`;
const isTauri = '__TAURI_INTERNALS__' in window;

// Short map labels written out in full ("Dominican Rep." -> "Dominican Republic").
const REN = { 'Vatican': 'Vatican City', 'Marshall Is.': 'Marshall Islands', 'N. Mariana Is.': 'Northern Mariana Islands', 'U.S. Virgin Is.': 'U.S. Virgin Islands', 'S. Geo. and the Is.': 'South Georgia and the South Sandwich Islands', 'Br. Indian Ocean Ter.': 'British Indian Ocean Territory', 'Pitcairn Is.': 'Pitcairn Islands', 'Falkland Is.': 'Falkland Islands', 'Cayman Is.': 'Cayman Islands', 'British Virgin Is.': 'British Virgin Islands', 'Turks and Caicos Is.': 'Turks and Caicos Islands', 'eSwatini': 'Eswatini', 'S. Sudan': 'South Sudan', 'Solomon Is.': 'Solomon Islands', 'São Tomé and Principe': 'São Tomé and Príncipe', 'St. Vin. and Gren.': 'Saint Vincent and the Grenadines', 'St. Kitts and Nevis': 'Saint Kitts and Nevis', 'Cook Is.': 'Cook Islands', 'W. Sahara': 'Western Sahara', 'Macedonia': 'North Macedonia', 'St. Pierre and Miquelon': 'Saint Pierre and Miquelon', 'Wallis and Futuna Is.': 'Wallis and Futuna', 'Fr. Polynesia': 'French Polynesia', 'Fr. S. Antarctic Lands': 'French Southern and Antarctic Lands', 'Eq. Guinea': 'Equatorial Guinea', 'Dominican Rep.': 'Dominican Republic', 'Faeroe Is.': 'Faroe Islands', 'N. Cyprus': 'Northern Cyprus', 'Dem. Rep. Congo': 'DR Congo', 'Central African Rep.': 'Central African Republic', 'Bosnia and Herz.': 'Bosnia and Herzegovina', 'Indian Ocean Ter.': 'Australian Indian Ocean Territories', 'Heard I. and McDonald Is.': 'Heard Island and McDonald Islands', 'Ashmore and Cartier Is.': 'Ashmore and Cartier Islands', 'Antigua and Barb.': 'Antigua and Barbuda', 'St-Martin': 'Saint Martin', 'St-Barthélemy': 'Saint Barthélemy' };
const norm = x => { if (x && x.region === 'world' && REN[x.area]) { const o = x.area; x = { ...x, area: REN[o] }; if (x.whole && x.name === o) x.name = x.area; } return x; };

const ui = ls.get(UI, {}) || {};
const S = { tab: ui.tab === 'world' ? 'world' : 'us', kind: ui.kind === 'trail' ? 'trail' : 'place', items: [], adding: false, draft: null, sheet: null, view: null, areaF: null, pinArea: '' };
let geo = null, proj = null, gpath = null, T = d3.zoomIdentity, W = innerWidth, H = innerHeight, lastUser = null, installEvt = null;
const saveUi = () => ls.set(UI, { tab: S.tab, kind: S.kind });
const vis = () => S.items.filter(x => x.region === S.tab && x.kind === S.kind);

/* ---------- theme ---------- */
const sysDark = matchMedia('(prefers-color-scheme: dark)');
function applyTheme() {
  const t = ls.get(THEME, null);
  root.dataset.theme = t === 'dark' || t === 'light' ? t : (sysDark.matches ? 'dark' : 'light');
  $('#theme').classList.toggle('dk', root.dataset.theme === 'dark');
}
sysDark.addEventListener?.('change', applyTheme);
applyTheme();
$('#theme').onclick = () => { ls.set(THEME, root.dataset.theme === 'dark' ? 'light' : 'dark'); applyTheme(); };

/* ---------- photos in the page ---------- */
// Elements carry data-pid="<photo id>"; this fills in their src/href once the photo loads.
function hydrate(el) {
  for (const n of el.querySelectorAll('[data-pid]:not([data-ok])')) {
    n.dataset.ok = '1';
    n.addEventListener('error', () => { n.style.visibility = 'hidden'; }, { once: true });
    store.photoUrl(n.dataset.pid).then(u => { if (n.tagName.toLowerCase() === 'image') n.setAttribute('href', u); else n.src = u; }).catch(() => {});
  }
}

/* ---------- map ---------- */
const svg = d3.select('#map'), gMap = d3.select('#gMap'), gMicro = d3.select('#gMicro'), gPins = d3.select('#gPins');
const zoom = d3.zoom().scaleExtent([1, 60]).on('zoom', e => { T = e.transform; gMap.attr('transform', T); drawPins(); });
svg.call(zoom).on('dblclick.zoom', null);
const feat = (region, name) => geo && geo[region === 'us' ? 'us' : 'world'].find(f => f.properties.name === name);
function center(f) {
  const g = f.geometry;
  if (g.type !== 'MultiPolygon') return d3.geoCentroid(f);
  let best = null, ba = -1;
  for (const c of g.coordinates) { const p = { type: 'Polygon', coordinates: c }, a = d3.geoArea(p); if (a > ba) { ba = a; best = p; } }
  return d3.geoCentroid(best);
}

function drawMap() {
  if (!geo) return;
  W = innerWidth; H = innerHeight; svg.attr('width', W).attr('height', H);
  const feats = geo[S.tab], narrow = W < 600, top = narrow ? 124 : 100, bot = narrow ? 84 : 96;
  const shapes = feats.filter(f => f.geometry.type !== 'Point');
  proj = (S.tab === 'us' ? d3.geoAlbersUsa() : d3.geoNaturalEarth1()).fitExtent([[14, top], [W - (narrow ? 14 : 72), H - bot]], { type: 'FeatureCollection', features: shapes.filter(f => f.id !== '010') });
  gpath = d3.geoPath(proj);
  gMap.selectAll('*').remove();
  if (S.tab === 'world') gMap.append('path').attr('class', 'grat').attr('d', gpath(d3.geoGraticule10()));
  gMap.selectAll('path.f').data(shapes).join('path').attr('class', d => 'f' + (d === geo.usa ? ' usa' : '')).attr('d', gpath);
  zoom.scaleExtent([1, S.tab === 'us' ? 40 : 80]).translateExtent([[-W * .25, -H * .3], [W * 1.25, H * 1.6]]);
  gPins.selectAll('*').remove(); gMicro.selectAll('*').remove();
  svg.call(zoom.transform, d3.zoomIdentity);
}
function pick(f) { gMap.selectAll('path.f').classed('pick', d => d === f); if (f) gMap.selectAll('path.pick').raise(); }
function sheetTop() { return H - ($('#sheet').classList.contains('open') ? $('#sheet').offsetHeight : 110); }
function zoomTo(f) {
  const [[x0, y0], [x1, y1]] = gpath.bounds(f), top = 130, bottom = sheetTop();
  const k = Math.max(1, Math.min(f.tiny ? (S.tab === 'us' ? 12 : 30) : S.tab === 'us' ? 40 : 80, .62 / Math.max((x1 - x0) / W, (y1 - y0) / (bottom - top), 1e-9)));
  svg.transition().duration(650).call(zoom.transform, d3.zoomIdentity.translate(W / 2, (top + bottom) / 2).scale(k).translate(-(x0 + x1) / 2, -(y0 + y1) / 2));
}

// Tiny countries (and DC) are too small to tap, so they get a dot once you zoom in.
function drawMicro() {
  if (!proj || !geo) return;
  const sc = proj.scale() * T.k, us = S.tab === 'us', show = us || sc >= 260, lab = us ? T.k >= 2.5 : sc >= 500, seen = new Set(vis().map(x => x.area));
  gMicro.selectAll('g.mi').data(show ? geo.marks[S.tab] : [], d => d.properties.name).join(en => { const g = en.append('g').attr('class', 'mi').attr('role', 'button').attr('tabindex', 0); g.append('circle').attr('class', 'hit').attr('r', 14); g.append('circle').attr('class', 'mk').attr('r', 4.5); g.append('text').attr('x', 9).attr('dy', '.35em'); return g; })
    .attr('transform', d => { const p = proj(d.c); if (!p) return 'translate(-99,-99)'; const q = T.apply(p); return `translate(${q[0]},${q[1]})`; })
    .attr('aria-label', d => d.properties.name).classed('seen', d => seen.has(d.properties.name)).classed('pick', d => d === S.areaF)
    .select('text').text(d => lab ? d.properties.name : '');
}
function pinHTML(d) {
  const p = d.photos && d.photos[0];
  if (p) return `<circle class="hit" r="22"/><g class="in">${d.whole ? '<rect class="ring" x="-17" y="-17" width="34" height="34" rx="9"/>' : '<circle class="ring" r="17"/>'}<image data-pid="${esc(p.t)}" x="-14" y="-14" width="28" height="28" preserveAspectRatio="xMidYMid slice" clip-path="url(#${d.whole ? 'cpS' : 'cpC'})"/></g>`;
  return `<circle class="hit" r="20"/><g class="in"><path class="mk" d="${d.kind === 'trail' ? TRI : DOT}"/></g>`;
}
function drawPins() {
  if (!proj) return; drawMicro();
  const pos = d => { const p = proj([d.lng, d.lat]); return p ? T.apply(p) : null; };
  const hasP = x => x.photos && x.photos.length ? 1 : 0;
  const list = vis().filter(x => x.id !== S.draft?.id && (!x.whole || hasP(x))).sort((a, b) => hasP(a) - hasP(b));
  gPins.selectAll('g.pin').data(list, d => d.id).join(en => en.append('g').attr('class', 'pin').attr('tabindex', 0).attr('role', 'button'))
    .attr('transform', d => { const p = pos(d); return p ? `translate(${p[0]},${p[1]})` : 'translate(-99,-99)'; })
    .attr('aria-label', d => d.name).classed('trail', d => d.kind === 'trail').classed('sel', d => d.id === S.view)
    .each(function (d) { const k = (d.whole ? 'w' : '') + d.kind + (hasP(d) ? d.photos[0].t : ''); if (this.dataset.k !== k) { this.dataset.k = k; this.innerHTML = pinHTML(d); hydrate(this); } })
    .order();
  let g = gPins.select('#draft'); const p = S.draft && S.draft.lat != null && !S.draft.whole ? pos(S.draft) : null;
  if (!p) { g.remove(); return; }
  if (g.empty()) { g = gPins.append('g').attr('id', 'draft'); g.append('path').attr('class', 'mk'); }
  g.attr('transform', `translate(${p[0]},${p[1]})`).raise().select('.mk').attr('d', S.draft.kind === 'trail' ? TRI : DOT);
}

function render() {
  document.body.dataset.kind = S.kind;
  $$('[data-t]').forEach(b => b.setAttribute('aria-pressed', b.dataset.t === S.tab));
  $$('[data-k]').forEach(b => b.setAttribute('aria-pressed', b.dataset.k === S.kind));
  const v = vis(), seen = new Set(v.map(x => x.area).filter(Boolean)), us = S.tab === 'us', tr = S.kind === 'trail', n = v.filter(x => !x.whole).length;
  let h = `<span><b class="a">${n}</b>${tr ? (n === 1 ? 'trail' : 'trails') : (n === 1 ? 'place' : 'places')}</span><span><b>${seen.size}</b>${unitWord(us, seen.size)}</span>`;
  if (tr) { const u = us ? 'mi' : 'km'; h += `<span><b>${num(v.reduce((s, x) => s + conv(+x.dist || 0, x.unit || u, u), 0))}</b>${u}</span>`; }
  $('#stats').innerHTML = h;
  gMap.selectAll('path.f').classed('seen', d => seen.has(d.properties.name));
  const u = store.store.user, av = $('#av');
  av.hidden = !u; av.textContent = u ? (u.email || '?')[0] : '';
  $('#acct').setAttribute('aria-label', u ? `Signed in as ${u.email}` : 'Sign in to sync');
  drawPins(); hint();
  if (S.sheet === 'list') fillList();
  if (S.sheet === 'detail' && !S.items.some(x => x.id === S.view)) closeSheet();
}

function hint() {
  document.body.classList.toggle('adding', S.adding);
  const h = $('#hint'), tr = S.kind === 'trail', w = S.tab === 'us' ? 'state' : 'country';
  if (S.adding) { h.hidden = false; $('#hintTxt').textContent = S.pinArea ? `Tap the exact spot in ${S.pinArea}` : `Tap the map where ${tr ? 'the trail is' : 'you went'}`; $('#hintBtn').hidden = false; }
  else if (geo && !S.sheet && !S.draft && !vis().length) { h.hidden = false; $('#hintTxt').textContent = tr ? 'No trails here yet. Tap Add, then tap the map.' : `No places yet. Tap a ${w} to mark it visited, or Add to drop a pin.`; $('#hintBtn').hidden = true; }
  else h.hidden = true;
  $('#addLbl').textContent = S.adding || S.draft ? 'Cancel' : 'Add';
  $('#add').setAttribute('aria-label', S.adding || S.draft ? 'Cancel' : `Add ${tr ? 'trail' : 'place'}`);
}

/* ---------- where a tap landed ---------- */
function near(fs, ll, max = .4) {
  let f = fs.find(f => d3.geoContains(f, ll)); if (f) return f;
  for (let r = .1; r <= max; r += .15) for (let a = 0; a < 360; a += 45) { const p = [ll[0] + r * Math.cos(a * Math.PI / 180), ll[1] + r * Math.sin(a * Math.PI / 180)]; f = fs.find(f => d3.geoContains(f, p)); if (f) return f; }
  return null;
}
function locate(ll) {
  const st = geo.us.find(f => d3.geoContains(f, ll));
  if (st) return { region: 'us', area: st.properties.name };
  if (S.tab === 'world') { const c = geo.world.find(f => d3.geoContains(f, ll)); if (c) return c === geo.usa ? { region: 'us', area: near(geo.us, ll, 1.5)?.properties.name || '' } : { region: 'world', area: c.properties.name }; }
  const s = near(geo.us, ll); if (s) return { region: 'us', area: s.properties.name };
  if (S.tab === 'us') return null;
  const c = near(geo.world, ll); return { region: 'world', area: c && c !== geo.usa ? c.properties.name : '' };
}
const blank = (kind, o) => Object.assign({ kind, name: '', date: today(), notes: '', dist: '', unit: 'mi', diff: 'Moderate', whole: false, photos: [], fresh: [], removed: [], up: 0 }, o);
function place(ll, forced) {
  const loc = forced || locate(ll);
  if (!loc) { toast('That spot is outside the USA. Pin it on the World map.'); return; }
  const first = !S.draft;
  if (first) S.draft = blank(S.kind, { unit: loc.region === 'us' ? 'mi' : 'km' });
  Object.assign(S.draft, { lat: ll[1], lng: ll[0], region: loc.region, area: loc.area });
  S.adding = false; S.pinArea = ''; gPins.select('#draft').remove();
  if (loc.region !== S.tab) { S.tab = loc.region; saveUi(); drawMap(); render(); toast('That’s in the USA, so it goes on your USA map'); }
  if (first) openForm(); else { syncForm(); render(); }
}
svg.on('click', e => {
  if (!geo) return;
  const ll = proj.invert(T.invert(d3.pointer(e, svg.node())));
  const ok = ll && isFinite(ll[0]) && isFinite(ll[1]) && Math.abs(ll[1]) <= 90;
  if (S.adding || S.draft) { if (ok) place(ll); return; }
  if (S.sheet) { closeSheet(); return; }
  if (!ok) return;
  if (S.tab === 'world' && d3.geoContains(geo.usa, ll)) { switchTab('us'); toast('The USA has its own map'); return; }
  const f = geo[S.tab].find(f => d3.geoContains(f, ll)); if (f) showArea(f);
});
gPins.on('click', e => { const g = e.target.closest('g.pin'); if (!g || S.draft || S.adding) return; e.stopPropagation(); showDetail(d3.select(g).datum().id); })
  .on('keydown', e => { const g = e.target.closest('g.pin'); if (g && e.key === 'Enter') showDetail(d3.select(g).datum().id); });
const tapMicro = f => { if (S.adding || S.draft) place(f.c, { region: S.tab, area: f.properties.name }); else showArea(f); };
gMicro.on('click', e => { const g = e.target.closest('g.mi'); if (!g) return; e.stopPropagation(); tapMicro(d3.select(g).datum()); })
  .on('keydown', e => { const g = e.target.closest('g.mi'); if (g && e.key === 'Enter') tapMicro(d3.select(g).datum()); });

function fly(it, force) {
  const p = proj && proj([it.lng, it.lat]); if (!p) return;
  const [sx, sy] = T.apply(p), bottom = sheetTop(), topY = 130;
  if (!force && sy > topY && sy < bottom - 30 && sx > 24 && sx < W - 24) return;
  const k = force ? Math.max(T.k, S.tab === 'us' ? 3 : 5) : T.k, cy = Math.max(topY + 30, (topY + bottom) / 2);
  svg.transition().duration(600).call(zoom.transform, d3.zoomIdentity.translate(W / 2, cy).scale(k).translate(-p[0], -p[1]));
}

/* ---------- sheets ---------- */
function sheet(html, kind) { S.sheet = kind; const b = $('#sheetBody'); b.innerHTML = html; hydrate(b); const s = $('#sheet'); s.classList.add('open'); s.scrollTop = 0; hint(); }
function closeSheet() { S.sheet = null; S.view = null; S.areaF = null; pick(null); $('#sheet').classList.remove('open'); drawPins(); hint(); }
function cancelDraft() { if (S.draft) store.delPhotos(S.draft.fresh); S.draft = null; S.adding = false; S.pinArea = ''; closeSheet(); }
const closeBtn = `<button class="x" data-close aria-label="Close">${X}</button>`;
const strip = it => it.photos && it.photos.length ? `<div class="strip">${it.photos.map((p, i) => `<button data-ph="${i}" data-of="${esc(it.id)}" aria-label="Open photo ${i + 1}"><img data-pid="${esc(p.t)}" alt=""></button>`).join('')}</div>` : '';
const row = x => { const tr = x.kind === 'trail', n = x.photos?.length || 0; return `<li><button data-id="${esc(x.id)}"><i class="${x.whole ? 'sq' : tr ? 'tri' : 'dot'}"></i><span><span class="n">${esc(x.name)}</span><span class="s">${esc([x.whole ? 'Whole ' + word(x.region) : x.area, fmtDate(x.date), tr && x.dist ? num(+x.dist) + ' ' + x.unit : '', n ? plural(n, 'photo', 'photos') : ''].filter(Boolean).join(' · '))}</span></span></button></li>`; };
$('#sheet').addEventListener('click', e => {
  if (e.target.closest('[data-close]')) { closeSheet(); return; }
  const ph = e.target.closest('[data-ph]'); if (ph) { const it = S.items.find(x => x.id === ph.dataset.of); if (it) openLb(it, +ph.dataset.ph); return; }
  const b = e.target.closest('.list button[data-id]'); if (b) { const it = S.items.find(x => x.id === b.dataset.id); if (it) { showDetail(it.id); const f = it.whole && feat(it.region, it.area); if (f) zoomTo(f); else fly(it, true); } }
});

function showArea(f) {
  const name = f.properties.name, us = S.tab === 'us', tr = S.kind === 'trail', v = vis().filter(x => x.area === name), whole = v.find(x => x.whole), pins = v.filter(x => !x.whole);
  const sub = tr ? (pins.length ? plural(pins.length, 'trail', 'trails') : 'No trails here yet') : whole ? `Visited${pins.length ? ' · ' + plural(pins.length, 'place', 'places') + ' pinned' : ''}` : pins.length ? plural(pins.length, 'place', 'places') + ' pinned' : 'Not visited yet';
  S.adding = false; S.view = null;
  sheet(`<div class="sh-h"><span class="tag">${us ? 'State' : 'Country'}</span>${closeBtn}</div><h2>${esc(name)}</h2><p class="meta">${esc(sub)}</p>
    ${whole && (whole.date || whole.notes || whole.photos?.length) ? `<div class="wcard">${whole.date ? `<p class="meta">Visited ${esc(fmtDate(whole.date))}</p>` : ''}${whole.notes ? `<p class="notes">${esc(whole.notes)}</p>` : ''}${strip(whole)}</div>` : ''}
    ${pins.length ? `<ul class="list">${pins.map(row).join('')}</ul>` : ''}
    <div class="acts">${tr ? `<button class="primary" id="aPin">Add a trail here</button>` : `<button id="aPin">Pin a spot</button><button class="primary" id="aWhole">${whole ? 'Edit visit' : 'Mark visited'}</button>`}</div>`, 'area');
  S.areaF = f; pick(f); drawPins();
  $('#aPin').onclick = () => {
    if (f.tiny) { S.draft = blank(S.kind, { region: S.tab, area: name, lat: f.c[1], lng: f.c[0], unit: us ? 'mi' : 'km' }); openForm(); return; }
    closeSheet(); S.adding = true; S.pinArea = name; hint(); zoomTo(f);
  };
  const aw = $('#aWhole');
  if (aw) aw.onclick = () => { if (whole) { edit(whole); return; } const [lng, lat] = center(f); S.draft = blank('place', { whole: true, region: S.tab, area: name, lat, lng, date: '' }); openForm(); };
}

function openForm() {
  const d = S.draft, tr = d.kind === 'trail', opt = u => `<option${d.unit === u ? ' selected' : ''}>${u}</option>`;
  sheet(`<form id="f" autocomplete="off" novalidate>
    <div class="sh-h"><h2 id="fT"></h2><button type="button" class="x" id="fx" aria-label="Cancel">${X}</button></div>
    <p class="area" id="area"></p>
    ${tr ? '' : `<div class="seg card mode" id="fMode" role="group" aria-label="What to save"><button type="button" data-w="0">Exact spot</button><button type="button" data-w="1" id="fW1">Whole state</button></div>`}
    <label class="nm">Name<input id="fName" maxlength="80" placeholder="${tr ? 'e.g. Mist Trail' : 'e.g. Yosemite Valley'}" value="${esc(d.name)}"></label>
    <label>Date<input id="fDate" type="date" value="${esc(d.date)}"></label>
    ${tr ? `<div class="row"><label>Distance<input id="fDist" type="number" inputmode="decimal" min="0" step="0.1" placeholder="0" value="${esc(d.dist)}"></label><label>Unit<select id="fUnit">${opt('mi')}${opt('km')}</select></label></div>
    <fieldset class="diff"><legend>Difficulty</legend><div>${['Easy', 'Moderate', 'Hard'].map(x => `<label><input type="radio" name="diff" value="${x}"${d.diff === x ? ' checked' : ''}><span>${x}</span></label>`).join('')}</div></fieldset>` : ''}
    <label>Notes<textarea id="fNotes" rows="3" maxlength="1000" placeholder="${tr ? 'Views, weather, who you hiked with…' : 'Who you went with, what you loved…'}">${esc(d.notes)}</textarea></label>
    <div class="lbl">Photos</div><div class="ph" id="ph"></div>
    <p class="tip" id="fTip"></p>
    <div class="acts"><button type="button" id="fCancel">Cancel</button><button class="primary" id="fSave">Save</button></div>
  </form>`, 'form');
  pick(null); renderPh(); drawPins();
  $('#f').onsubmit = e => { e.preventDefault(); save(); };
  $('#fCancel').onclick = $('#fx').onclick = cancelDraft;
  $$('#fMode button').forEach(b => b.onclick = () => { S.draft.whole = b.dataset.w === '1'; syncForm(); drawPins(); });
  if (!d.whole) fly(d, false);
}
function syncForm() {
  const d = S.draft, f = $('#f'); if (!f || !d) return;
  if (!d.area) d.whole = false;
  const w = word(d.region); f.classList.toggle('whole', !!d.whole);
  $('#fT').textContent = `${d.id ? 'Edit' : 'New'} ${d.whole ? w + ' visit' : d.kind}`;
  $('#area').textContent = d.area ? (d.whole ? `All of ${d.area}` : `In ${d.area}`) : 'Unmapped spot';
  const m = $('#fMode'); if (m) { m.hidden = !d.area; $$('#fMode button').forEach(b => b.setAttribute('aria-pressed', (b.dataset.w === '1') === !!d.whole)); $('#fW1').textContent = `Whole ${w}`; }
  $('#fTip').textContent = d.whole ? `No pin needed. Tap another ${w} on the map to switch.` : 'Wrong spot? Tap the map to move the pin.';
  const s = $('#fSave'); s.disabled = d.up > 0; s.textContent = d.up > 0 ? 'Uploading…' : 'Save';
}
function renderPh() {
  const d = S.draft, el = $('#ph'); if (!el || !d) return;
  el.innerHTML = d.photos.map((p, i) => `<figure class="tile"><img data-pid="${esc(p.t)}" alt=""><button type="button" data-rm="${i}" aria-label="Remove photo">${X}</button></figure>`).join('')
    + Array.from({ length: d.up }, () => '<div class="tile up">Uploading</div>').join('')
    + (d.photos.length + d.up < MAXPH ? `<label class="tile addph">${CAM}Add photos<input type="file" accept="image/*" multiple id="phIn"></label>` : '');
  hydrate(el);
  const inp = $('#phIn'); if (inp) inp.onchange = () => { const fs = [...inp.files]; inp.value = ''; addPhotos(fs); };
  $$('#ph [data-rm]').forEach(b => b.onclick = () => { const p = d.photos.splice(+b.dataset.rm, 1)[0]; if (p) { if (d.fresh.includes(p.id)) store.delPhotos([p.id, p.t]); else d.removed.push(p.id, p.t); } renderPh(); });
  syncForm();
}
async function shrink(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image(); img.src = url; await img.decode();
    const w0 = img.naturalWidth, h0 = img.naturalHeight, m = Math.min(w0, h0), s = Math.min(1, 1600 / Math.max(w0, h0));
    const jpg = (w, h, sx, sy, sw, sh, q) => new Promise((res, rej) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, w, h); x.drawImage(img, sx, sy, sw, sh, 0, 0, w, h); c.toBlob(b => b ? res(b) : rej(new Error('encode')), 'image/jpeg', q); });
    return [await jpg(Math.round(w0 * s), Math.round(h0 * s), 0, 0, w0, h0, .82), await jpg(240, 240, (w0 - m) / 2, (h0 - m) / 2, m, m, .8)];
  } finally { URL.revokeObjectURL(url); }
}
async function addPhotos(files) {
  const d = S.draft; if (!d) return;
  files = files.filter(f => /^image\//.test(f.type) || /\.(jpe?g|png|webp|gif|heic|heif)$/i.test(f.name)).slice(0, Math.max(0, MAXPH - d.photos.length - d.up));
  if (!files.length) return;
  d.up += files.length; renderPh();
  for (const file of files) {
    try {
      const [full, th] = await shrink(file);
      const id = await store.putPhoto(full), t = await store.putPhoto(th);
      if (S.draft !== d) store.delPhotos([id, t]); else { d.photos.push({ id, t }); d.fresh.push(id, t); }
    } catch (e) { toast(e && e.message === 'encode' || e instanceof DOMException ? 'A photo couldn’t be read. Try a JPEG or PNG.' : 'A photo couldn’t be saved. Check your connection.'); }
    d.up--; if (S.draft === d) renderPh();
  }
}
function save() {
  const d = S.draft; if (!d || d.up > 0) return;
  const whole = !!(d.whole && d.area), name = whole ? d.area : $('#fName').value.trim();
  if (!name) { $('#fName').focus(); toast(`Give this ${d.kind} a name`); return; }
  let lat = +d.lat, lng = +d.lng; if (whole) { const f = feat(d.region, d.area); if (f) [lng, lat] = center(f); }
  const it = { id: d.id || newId(), kind: d.kind, region: d.region, lat: +lat.toFixed(5), lng: +lng.toFixed(5), area: d.area || '', name, date: $('#fDate').value || '', notes: $('#fNotes').value.trim(), photos: d.photos.slice(), created: d.created || Date.now() };
  if (whole) it.whole = true;
  if (d.kind === 'trail') { it.dist = Math.max(0, parseFloat($('#fDist').value) || 0); it.unit = $('#fUnit').value === 'km' ? 'km' : 'mi'; it.diff = $('input[name=diff]:checked')?.value || ''; }
  if (whole) {
    const ex = S.items.find(x => x.whole && x.id !== it.id && x.region === it.region && x.area === it.area && x.kind === it.kind);
    if (ex) { if (d.id) store.remove(d.id); Object.assign(it, { id: ex.id, created: ex.created, photos: [...(ex.photos || []), ...it.photos], notes: it.notes || ex.notes || '', date: it.date || ex.date || '' }); }
  }
  store.delPhotos(d.removed); S.draft = null; store.save(it); showDetail(it.id); toast('Saved');
}
function edit(it) { S.draft = Object.assign(blank(it.kind), it, { photos: [...(it.photos || [])], fresh: [], removed: [], up: 0, whole: !!it.whole }); S.view = null; openForm(); }

function showDetail(id) {
  const it = S.items.find(x => x.id === id); if (!it) return; S.view = id; S.adding = false;
  const tr = it.kind === 'trail';
  sheet(`<div class="sh-h"><span class="tag">${it.whole ? 'Whole ' + word(it.region) : tr ? 'Trail' : 'Place'}</span>${closeBtn}</div>
    <h2>${esc(it.name)}</h2><p class="meta">${esc([it.whole ? '' : it.area, fmtDate(it.date)].filter(Boolean).join(' · ') || (it.whole ? 'Visited' : ''))}</p>
    ${tr && (it.dist || it.diff) ? `<div class="facts">${it.dist ? `<span><b>${esc(num(+it.dist))}</b>${esc(it.unit)}</span>` : ''}${it.diff ? `<span><b>${esc(it.diff)}</b>difficulty</span>` : ''}</div>` : ''}
    ${it.notes ? `<p class="notes">${esc(it.notes)}</p>` : ''}${strip(it)}
    <div class="acts"><button class="del" id="dDel">Delete</button><button class="primary" id="dEdit">Edit</button></div>`, 'detail');
  pick(it.whole ? feat(it.region, it.area) : null); drawPins(); fly(it, false);
  let armed;
  $('#dDel').onclick = e => { const b = e.currentTarget; if (b.classList.contains('armed')) { clearTimeout(armed); remove(id); return; } b.classList.add('armed'); b.textContent = 'Tap again to delete'; armed = setTimeout(() => { b.classList.remove('armed'); b.textContent = 'Delete'; }, 3000); };
  $('#dEdit').onclick = () => edit(it);
}
function remove(id) {
  const it = S.items.find(x => x.id === id); if (!it) return;
  store.remove(id); closeSheet();
  toast(`Deleted “${it.name}”`, 'Undo', () => store.save(it));
  const ph = it.photos || [];
  if (ph.length) setTimeout(() => { if (!S.items.some(x => x.id === id)) store.delPhotos(ph.flatMap(p => [p.id, p.t])); }, 8000);
}

/* ---------- list, backup, install ---------- */
function showList() {
  S.adding = false; S.draft = null; S.view = null;
  sheet(`<div class="sh-h"><h2 id="lt"></h2>${closeBtn}</div><p class="areas" id="la"></p>
    <input id="lq" type="search" placeholder="Search names, places, notes" aria-label="Search"><ul class="list" id="ll"></ul>
    <div class="foot"><span id="sync"></span><span class="fl"><button class="link" id="inst" hidden>Install app</button><button class="link" id="imp">Import</button><button class="link" id="bk">Copy backup</button></span></div>`, 'list');
  $('#lq').oninput = fillList; $('#bk').onclick = backup; $('#imp').onclick = showImport;
  $('#inst').onclick = async () => { if (!installEvt) return; installEvt.prompt(); await installEvt.userChoice.catch(() => {}); installEvt = null; fillList(); };
  fillList(); pick(null); drawPins();
}
function syncText() {
  const s = store.store;
  if (!store.cloudReady) return 'Saved on this device';
  if (!s.user) return 'Saved on this device. Sign in to sync.';
  return s.status === 'offline' ? 'Offline. Changes will sync later.' : s.status === 'syncing' ? 'Syncing…' : 'Synced to your account';
}
function fillList() {
  const v = vis(), us = S.tab === 'us', tr = S.kind === 'trail', q = ($('#lq')?.value || '').trim().toLowerCase();
  $('#lt').textContent = `${us ? 'USA' : 'World'} ${tr ? 'trails' : 'places'}`;
  const areas = [...new Set(v.map(x => x.area).filter(Boolean))].sort();
  $('#la').innerHTML = areas.length ? `<b>${areas.length} ${unitWord(us, areas.length)}:</b> ${esc(areas.join(', '))}` : '';
  $('#lq').hidden = v.length < 6 && !q;
  const rows = v.filter(x => !q || [x.name, x.area, x.notes].join(' ').toLowerCase().includes(q)).sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.created || 0) - (a.created || 0));
  $('#ll').innerHTML = rows.length ? rows.map(row).join('') : `<li class="empty">${v.length ? 'No matches.' : tr ? 'Nothing here yet. Close this, tap Add, then tap the map.' : `Nothing here yet. Tap a ${us ? 'state' : 'country'} to mark it visited, or tap Add to drop a pin.`}</li>`;
  $('#sync').textContent = syncText();
  $('#inst').hidden = !installEvt;
}
function backup() {
  const txt = JSON.stringify(S.items);
  try { navigator.clipboard.writeText(txt).then(() => toast('Backup copied. Paste it somewhere safe.'), () => toast('Copying was blocked')); } catch { toast('Copying was blocked'); }
}
function clean(r) {
  if (!r || typeof r !== 'object' || !r.id) return null;
  const lat = +r.lat, lng = +r.lng; if (!isFinite(lat) || !isFinite(lng)) return null;
  const ok = p => p && typeof p.id === 'string' && typeof p.t === 'string' && /^(sb|idb):/.test(p.id) && /^(sb|idb):/.test(p.t);
  const it = norm({ id: String(r.id).slice(0, 40), kind: r.kind === 'trail' ? 'trail' : 'place', region: r.region === 'world' ? 'world' : 'us', lat, lng, area: String(r.area || '').slice(0, 120), name: String(r.name || r.area || 'Untitled').slice(0, 80), date: /^\d{4}-\d\d-\d\d$/.test(r.date) ? r.date : '', notes: String(r.notes || '').slice(0, 1000), photos: Array.isArray(r.photos) ? r.photos.filter(ok).slice(0, MAXPH) : [], created: +r.created || Date.now() });
  if (r.whole) it.whole = true;
  if (it.kind === 'trail') { it.dist = Math.max(0, +r.dist || 0); it.unit = r.unit === 'km' ? 'km' : 'mi'; it.diff = ['Easy', 'Moderate', 'Hard'].includes(r.diff) ? r.diff : ''; }
  return it;
}
function showImport() {
  sheet(`<div class="sh-h"><h2>Import a backup</h2>${closeBtn}</div>
    <p class="meta">Paste a backup copied with “Copy backup”, including one from the Been There page inside Claude. Photos from the Claude version don’t come across, so add those again.</p>
    <textarea id="imT" rows="6" placeholder="Paste your backup here" aria-label="Backup"></textarea>
    <div class="acts"><button class="primary" id="imGo">Import</button></div>`, 'import');
  $('#imGo').onclick = () => {
    let arr; try { arr = JSON.parse($('#imT').value); } catch { toast('That doesn’t look like a backup'); return; }
    if (!Array.isArray(arr)) { toast('That doesn’t look like a backup'); return; }
    const have = new Set(S.items.map(x => x.id)); let n = 0;
    for (const r of arr) { const it = clean(r); if (it && !have.has(it.id)) { store.save(it); have.add(it.id); n++; } }
    closeSheet(); toast(n ? `Imported ${plural(n, 'entry', 'entries')}` : 'Nothing new to import');
  };
}
addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvt = e; if (S.sheet === 'list') fillList(); });

/* ---------- account ---------- */
function showAccount() {
  const s = store.store, closeH = t => `<div class="sh-h"><h2>${t}</h2>${closeBtn}</div>`;
  if (!store.cloudReady) {
    sheet(`${closeH('Your account')}<p class="meta">Syncing isn’t set up in this copy of the app, so your map is saved on this device only.</p><p class="fine">To use one account on your phone and computer, follow “Set up accounts” in the project’s README.</p>`, 'account');
    return;
  }
  if (s.user) {
    const n = store.localCount();
    sheet(`${closeH('Your account')}<p class="meta">Signed in as <b>${esc(s.user.email)}</b></p><p class="fine" id="accSt">${esc(syncText())}</p>
      ${n ? `<div class="wcard"><p class="meta">${plural(n, 'entry', 'entries')} saved on this device before you signed in.</p><div class="acts"><button class="primary" id="mv">Move to my account</button></div></div>` : ''}
      <div class="acts"><button id="so">Sign out</button></div>`, 'account');
    $('#so').onclick = async () => { await store.signOut().catch(() => {}); closeSheet(); toast('Signed out'); };
    const mv = $('#mv');
    if (mv) mv.onclick = async () => { mv.disabled = true; mv.textContent = 'Moving…'; const r = await store.moveLocal(); toast(r.left ? `Moved ${r.moved}. ${r.left} couldn’t move; try again when online.` : `Moved ${plural(r.moved, 'entry', 'entries')} to your account`); showAccount(); };
    return;
  }
  sheet(`<form id="af" novalidate>${closeH('Sign in to sync')}
    <p class="meta">Use the same account in the desktop app and on your phone, and your map stays in sync.</p>
    <label>Email<input id="aE" type="email" autocomplete="email" inputmode="email" required></label>
    <label>Password<input id="aP" type="password" autocomplete="current-password" minlength="6" required></label>
    <p class="err" id="aErr" role="alert"></p>
    <div class="acts"><button type="button" id="aUp">Create account</button><button class="primary" id="aIn">Sign in</button></div>
    <p class="fine">Not signed in? Your map is still saved on this device.</p></form>`, 'account');
  const go = async up => {
    const email = $('#aE').value.trim(), pw = $('#aP').value, err = $('#aErr');
    if (!/^\S+@\S+\.\S+$/.test(email)) { err.textContent = 'Enter your email address.'; return; }
    if (pw.length < 6) { err.textContent = 'Passwords need at least 6 characters.'; return; }
    err.textContent = ''; $('#aIn').disabled = $('#aUp').disabled = true;
    try {
      if (up) { const now = await store.signUp(email, pw); if (!now) { err.className = 'ok'; err.textContent = 'Check your email for a confirmation link, then come back and sign in.'; } }
      else await store.signIn(email, pw);
    } catch (e) { err.className = 'err'; err.textContent = e && e.message ? e.message : 'That didn’t work. Try again.'; }
    if ($('#aIn')) $('#aIn').disabled = $('#aUp').disabled = false;
  };
  $('#af').onsubmit = e => { e.preventDefault(); go(false); };
  $('#aUp').onclick = () => go(true);
}
$('#acct').onclick = () => S.sheet === 'account' ? closeSheet() : (S.draft && store.delPhotos(S.draft.fresh), S.draft = null, S.adding = false, showAccount());

/* ---------- photo viewer ---------- */
let lbN = 0;
const lbCount = () => { const sc = $('#lbSc'); $('#lbN').textContent = lbN > 1 ? `${Math.round(sc.scrollLeft / Math.max(1, sc.clientWidth)) + 1} of ${lbN}` : ''; };
function openLb(it, i) {
  const ph = it.photos || []; if (!ph.length) return; lbN = ph.length;
  const sc = $('#lbSc'); sc.innerHTML = ph.map((p, j) => `<div><img data-pid="${esc(p.id)}" alt="Photo ${j + 1} from ${esc(it.name)}"></div>`).join(''); hydrate(sc);
  $('#lbT').textContent = it.name; $('#lb').hidden = false; $('#lbP').hidden = $('#lbNx').hidden = lbN < 2;
  requestAnimationFrame(() => { sc.scrollLeft = i * sc.clientWidth; lbCount(); }); $('#lbX').focus();
}
const closeLb = () => { $('#lb').hidden = true; $('#lbSc').innerHTML = ''; };
const lbGo = dir => { const sc = $('#lbSc'); sc.scrollBy({ left: dir * sc.clientWidth, behavior: 'smooth' }); };
$('#lbSc').addEventListener('scroll', lbCount, { passive: true });
$('#lbP').onclick = () => lbGo(-1); $('#lbNx').onclick = () => lbGo(1); $('#lbX').onclick = closeLb;

/* ---------- toast ---------- */
let tt;
function toast(msg, act, fn) {
  const t = $('#toast'), b = $('#toastBtn'); $('#toastTxt').textContent = msg; b.hidden = !act;
  if (act) { b.textContent = act; b.onclick = () => { fn(); t.classList.remove('on'); }; }
  t.classList.add('on'); clearTimeout(tt); tt = setTimeout(() => t.classList.remove('on'), act ? 5500 : 2800);
}

/* ---------- controls ---------- */
function switchTab(t) { if (t === S.tab) return; if (S.draft) store.delPhotos(S.draft.fresh); S.tab = t; S.draft = null; S.adding = false; S.pinArea = ''; saveUi(); closeSheet(); drawMap(); render(); }
$$('[data-t]').forEach(b => b.onclick = () => switchTab(b.dataset.t));
$$('[data-k]').forEach(b => b.onclick = () => { if (S.kind === b.dataset.k) return; if (S.draft) store.delPhotos(S.draft.fresh); S.kind = b.dataset.k; S.draft = null; S.adding = false; S.pinArea = ''; saveUi(); closeSheet(); render(); });
$('#add').onclick = () => { if (S.draft || S.adding) { cancelDraft(); return; } closeSheet(); S.adding = true; S.pinArea = ''; hint(); };
$('#hintBtn').onclick = cancelDraft;
$('#listBtn').onclick = () => S.sheet === 'list' ? closeSheet() : showList();
$('#zin').onclick = () => svg.transition().duration(300).call(zoom.scaleBy, 1.8);
$('#zout').onclick = () => svg.transition().duration(300).call(zoom.scaleBy, 1 / 1.8);
$('#zfit').onclick = () => svg.transition().duration(500).call(zoom.transform, d3.zoomIdentity);
addEventListener('keydown', e => {
  if (!$('#lb').hidden) { if (e.key === 'Escape') closeLb(); else if (e.key === 'ArrowLeft') lbGo(-1); else if (e.key === 'ArrowRight') lbGo(1); return; }
  if (e.key !== 'Escape') return; if (S.adding || S.draft) cancelDraft(); else if (S.sheet) closeSheet();
});
let rt; addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(() => { if (innerWidth !== W) { drawMap(); render(); } else { H = innerHeight; svg.attr('height', H); } }, 150); });

/* ---------- data ---------- */
store.init(s => {
  S.items = s.items.map(norm);
  const uid = s.user ? s.user.id : null;
  if (uid !== lastUser) {
    lastUser = uid;
    if (S.draft) { store.delPhotos(S.draft.fresh); S.draft = null; }
    if (S.sheet === 'account') showAccount(); else if (S.sheet && S.sheet !== 'list') closeSheet();
  } else if (S.sheet === 'account' && $('#accSt')) $('#accSt').textContent = syncText();
  render();
});

/* ---------- map shapes ---------- */
const got = { a: 0, b: 0 }, prog = () => { const el = $('#load'); if (el) el.textContent = `Loading maps… ${Math.round((got.a + got.b) / 1024)} KB`; };
async function getJSON(url, k) {
  const r = await fetch(import.meta.env.BASE_URL + url); if (!r.ok) throw new Error(r.status); if (!r.body) return r.json();
  const rd = r.body.getReader(), parts = []; let n = 0;
  for (;;) { const { done, value } = await rd.read(); if (done) break; parts.push(value); n += value.length; got[k] = n; prog(); }
  const b = new Uint8Array(n); let o = 0; for (const p of parts) { b.set(p, o); o += p.length; }
  return JSON.parse(new TextDecoder().decode(b));
}
render();
Promise.all([getJSON('states.json', 'a'), getJSON('countries.json', 'b')]).then(([us, w]) => {
  const terr = new Set(['60', '66', '69', '72', '78']);
  const states = topojson.feature(us, us.objects.states).features.filter(f => !terr.has(String(f.id)));
  const countries = topojson.feature(w, w.objects.countries).features;
  countries.forEach(f => { const n = REN[f.properties.name]; if (n) f.properties.name = n; });
  const pt = (id, name, c) => ({ type: 'Feature', id, properties: { name }, geometry: { type: 'Point', coordinates: c } });
  countries.push(pt('798', 'Tuvalu', [179.19, -8.52]), pt('292', 'Gibraltar', [-5.347, 36.13]));
  const small = 2200 * 4 * Math.PI / 510e6, skip = new Set(['Siachen Glacier', 'Ashmore and Cartier Islands']);
  for (const f of [...states, ...countries]) { f.tiny = f.geometry.type === 'Point' || (d3.geoArea(f) < small && !skip.has(f.properties.name)); if (f.tiny) f.c = center(f); }
  geo = { us: states, world: countries, usa: countries.find(f => f.id === '840'), marks: { us: states.filter(f => f.tiny), world: countries.filter(f => f.tiny) } };
  $('#load').remove(); drawMap(); render();
}).catch(() => { $('#load').textContent = 'The map couldn’t load. Close the app and open it again.'; });

/* ---------- offline support for the web version ---------- */
if (import.meta.env.PROD && !isTauri && 'serviceWorker' in navigator) navigator.serviceWorker.register(import.meta.env.BASE_URL + 'sw.js').catch(() => {});
