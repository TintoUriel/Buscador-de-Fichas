// Buscador de Fichas — interfaz.

import { detectRepo, fetchPublicConfig, GitHub } from './github.js';
import {
  createConfig, checkPassword, checkRole, unlock, withNewPassword, withNewToken,
  loadSession, saveSession, clearSession,
} from './auth.js';
import { Store, newId } from './store.js';
import { norm } from './names.js';
import { analyze, buildRecords } from './importer.js';
import { readFiles, exportZip } from './word.js';
import { DemoStore, demoRecords } from './demo.js';

const REPO = detectRepo();
const REPO_ID = `${REPO.owner}/${REPO.repo}`.toLowerCase();
const $ = (sel, el = document) => el.querySelector(sel);
const $$ = (sel, el = document) => Array.from(el.querySelectorAll(sel));

const S = {
  session: null, config: null, secrets: null, gh: null, store: null,
  view: 'loading', ficha: null, draft: null, analysis: null,
  listScroll: 0, results: [], loaded: false, loadFailed: false,
  loginConfig: null, tokenPrompted: false, started: false,
  demo: false, realStore: null, realLoaded: false,
};

const isAdmin = () => !!(S.session && S.session.role === 'admin' && S.secrets && S.secrets.a);

// ---------- íconos ----------
const ICONS = {
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  back: '<path d="M15 18l-6-6 6-6"/>',
  more: '<circle cx="5" cy="12" r="1.7" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.7" fill="currentColor" stroke="none"/><circle cx="19" cy="12" r="1.7" fill="currentColor" stroke="none"/>',
  chev: '<path d="m9 18 6-6-6-6"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
  upload: '<path d="M12 15V4m0 0-4 4m4-4 4 4"/><path d="M4 15v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3"/>',
  download: '<path d="M12 4v11m0 0-4-4m4 4 4-4"/><path d="M4 15v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3"/>',
  eyeOff: '<path d="M3 3l18 18"/><path d="M10.6 5.1A9.6 9.6 0 0 1 12 5c5.5 0 9 5.2 10 7-.5.9-1.5 2.4-3 3.8M6.5 6.6C4.3 8 2.8 10.4 2 12c1 1.8 4.5 7 10 7 1.7 0 3.2-.5 4.5-1.2"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/>',
  eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  key: '<circle cx="8" cy="15" r="4"/><path d="m10.8 12.2 8.2-8.2M16 7l3 3M14 9l2 2"/>',
  plug: '<path d="M9 7V3M15 7V3M7 7h10v4a5 5 0 0 1-10 0V7zM12 16v5"/>',
  shield: '<path d="M12 3 5 6v5c0 4.5 3 8 7 10 4-2 7-5.5 7-10V6l-7-3z"/>',
  logout: '<path d="M9 20H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h3"/><path d="m16 16 4-4-4-4M20 12H10"/>',
  files: '<rect x="4" y="7" width="12" height="14" rx="2"/><path d="M8 7V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-2"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  sparkle: '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z"/>',
};

const LOGO = '<svg viewBox="0 0 64 64" aria-hidden="true">' +
  '<rect width="64" height="64" rx="16" fill="#0e7c66"/>' +
  '<rect x="14" y="11" width="28" height="36" rx="5" fill="#fff"/>' +
  '<path d="M20.5 21h15M20.5 28h15M20.5 35h8" stroke="#8fcbb9" stroke-width="3.2" stroke-linecap="round"/>' +
  '<circle cx="40.5" cy="40.5" r="8.5" fill="#0e7c66" stroke="#fff" stroke-width="3.6"/>' +
  '<path d="m47 47 6 6" stroke="#fff" stroke-width="4.4" stroke-linecap="round"/></svg>';

function icon(name, cls = 'i') {
  return `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name]}</svg>`;
}

function fillIcons(root = document) {
  for (const el of $$('[data-icon]', root)) {
    el.innerHTML = el.dataset.icon === 'logo' ? LOGO : icon(el.dataset.icon);
  }
}

// ---------- utilidades ----------
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtDate = new Intl.DateTimeFormat('es-AR', { day: 'numeric', month: 'short', year: 'numeric' });
const dateStr = (t) => (t ? fmtDate.format(new Date(t)) : '');
const baseName = (p) => String(p || '').split('/').pop();
const plural = (n, one, many) => `${n.toLocaleString('es-AR')} ${n === 1 ? one : many}`;
const tick = () => new Promise((r) => setTimeout(r, 0));
const finePointer = () => window.matchMedia('(pointer: fine)').matches;
const byName = (a, b) => (a.nombre || '').localeCompare(b.nombre || '', 'es', { sensitivity: 'base' });

function today() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function initials(name) {
  const w = String(name || '').trim().split(/\s+/).filter((x) => /\p{L}|\d/u.test(x));
  if (!w.length) return '?';
  return ((w[0][0] || '') + (w.length > 1 ? w[w.length > 2 && w[1].length <= 3 ? 2 : 1][0] : '')).toUpperCase();
}

const HUES = [160, 200, 28, 265, 340, 95, 225, 10, 185, 300];
function hue(name) {
  let h = 0;
  for (const ch of norm(name)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return HUES[h % HUES.length];
}

function tokenUrl() {
  const p = new URLSearchParams({
    name: `Buscador de Fichas ${today()}`,
    description: 'Permiso para que la app Buscador de Fichas guarde las fichas',
    target_name: REPO.owner,
    contents: 'write',
  });
  return `https://github.com/settings/personal-access-tokens/new?${p}`;
}

function tokenStepsHtml() {
  return '<ol class="token-steps">' +
    `<li>Abrí <a href="${esc(tokenUrl())}" target="_blank" rel="noopener">crear token en GitHub</a>.</li>` +
    `<li><b>Repository access:</b> “Only select repositories” y elegí <b>${esc(REPO.repo)}</b>.</li>` +
    '<li><b>Permissions → Contents:</b> “Read and write”.</li>' +
    '<li><b>Expiration:</b> la más larga posible.</li>' +
    '<li>Tocá “Generate token”, copialo y pegalo acá.</li></ol>';
}

function errorText(e, writing = false) {
  if (!e) return 'Algo salió mal.';
  if (e.offline) return 'Sin conexión a internet. Probá de nuevo.';
  if (e.status === 401) return 'El token de GitHub no es válido o venció.';
  if (e.status === 403 || (writing && e.status === 404)) {
    return `El token no tiene permiso para guardar. Revisá que tenga acceso a “${REPO.repo}” y Contents en “Read and write”.`;
  }
  if (e.status === 404) return 'No se encontró el repositorio en GitHub.';
  return e.message || 'Algo salió mal.';
}

// ---------- búsqueda ----------
const ix = new WeakMap();
function indexOf(r) {
  let x = ix.get(r);
  if (!x) {
    x = { n: norm(r.nombre), t: norm(r.texto) };
    ix.set(r, x);
  }
  return x;
}

function queryTokens(q) {
  return norm(q).split(/[\s,]+/).filter(Boolean);
}

function search(list, toks) {
  if (!toks.length) return list.slice().sort(byName).map((r) => ({ r, inName: true }));
  const out = [];
  for (const r of list) {
    const { n, t } = indexOf(r);
    if (toks.every((k) => n.includes(k))) {
      const words = n.split(/\s+/);
      let score = 10;
      if (n.startsWith(toks[0])) score += 3;
      score += toks.filter((k) => words.some((w) => w.startsWith(k))).length;
      out.push({ r, inName: true, score });
    } else if (toks.every((k) => n.includes(k) || t.includes(k))) {
      out.push({ r, inName: false, score: 1 });
    }
  }
  out.sort((a, b) => b.score - a.score || byName(a.r, b.r));
  return out;
}

function highlight(text, toks) {
  text = String(text || '');
  if (!toks.length) return esc(text);
  const n = norm(text);
  if (n.length !== text.length) return esc(text);
  const ranges = [];
  for (const k of toks) {
    let i = 0;
    while ((i = n.indexOf(k, i)) !== -1) { ranges.push([i, i + k.length]); i += k.length; }
  }
  if (!ranges.length) return esc(text);
  ranges.sort((a, b) => a[0] - b[0]);
  let out = '';
  let pos = 0;
  let cur = null;
  const flush = () => {
    out += esc(text.slice(pos, cur[0])) + '<mark>' + esc(text.slice(cur[0], cur[1])) + '</mark>';
    pos = cur[1];
  };
  for (const r of ranges) {
    if (cur && r[0] <= cur[1]) cur[1] = Math.max(cur[1], r[1]);
    else { if (cur) flush(); cur = [...r]; }
  }
  flush();
  return out + esc(text.slice(pos));
}

// ---------- vistas ----------
const VIEWS = ['loading', 'error', 'login', 'setup', 'list', 'ficha', 'ocultas', 'import'];

function showView(name) {
  for (const v of VIEWS) $(`#v-${v}`).hidden = v !== name;
  S.view = name;
}

function go(state) {
  history.pushState(state, '');
  route(state);
}

function goBack() {
  if (history.state && history.state.v && history.state.v !== 'list') history.back();
  else route({ v: 'list' });
}

function route(state) {
  state = state || { v: 'list' };
  if (!S.store) return;
  if (S.view === 'ficha') leaveFicha();
  if (S.view === 'import' && state.v !== 'import') S.analysis = null;
  if (state.v === 'ficha') openFicha(state.id);
  else if (state.v === 'ocultas' && isAdmin()) showOcultas();
  else if (state.v === 'import' && S.analysis && isAdmin()) renderImport();
  else {
    if (state.v === 'import') S.analysis = null;
    showList();
  }
}

// ---------- avisos ----------
let toastTimer = null;
function toast(msg, ms = 2800) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), ms);
}

function modal({ title, body = '', ok = 'Aceptar', cancel = 'Cancelar', danger = false, onOk = null }) {
  return new Promise((resolve) => {
    const dlg = $('#dlg');
    dlg.innerHTML = `<form novalidate><h2>${esc(title)}</h2><div class="body">${body}</div>` +
      '<p class="form-error" role="alert" hidden></p><div class="actions">' +
      (cancel ? `<button class="btn" type="button" data-cancel>${esc(cancel)}</button>` : '') +
      `<button class="btn ${danger ? 'danger' : 'primary'}" type="submit" data-ok>${esc(ok)}</button></div></form>`;
    const form = $('form', dlg);
    const err = $('.form-error', form);
    const okBtn = $('[data-ok]', form);
    let done = false;
    const finish = (v) => {
      if (done) return;
      done = true;
      dlg.close();
      resolve(v);
    };
    const cancelBtn = $('[data-cancel]', form);
    if (cancelBtn) cancelBtn.addEventListener('click', () => finish(null));
    dlg.oncancel = (e) => {
      e.preventDefault();
      if (!okBtn.disabled && cancel) finish(null);
    };
    form.onsubmit = async (e) => {
      e.preventDefault();
      if (!onOk) { finish(true); return; }
      err.hidden = true;
      okBtn.disabled = true;
      if (cancelBtn) cancelBtn.disabled = true;
      const label = okBtn.innerHTML;
      okBtn.innerHTML = '<span class="spinner"></span>';
      try {
        const r = await onOk(form);
        if (typeof r === 'string') { err.textContent = r; err.hidden = false; }
        else finish(r === undefined ? true : r);
      } catch (ex) {
        err.textContent = errorText(ex);
        err.hidden = false;
      } finally {
        okBtn.disabled = false;
        if (cancelBtn) cancelBtn.disabled = false;
        okBtn.innerHTML = label;
      }
    };
    dlg.showModal();
    const first = $('input', form);
    if (first) first.focus();
  });
}

const alertBox = (title, html) => modal({ title, body: html, ok: 'Entendido', cancel: null });

const progress = {
  open(title, text = '') {
    $('#progress-title').textContent = title;
    $('#progress-text').textContent = text;
    $('.progress-bar').classList.add('indeterminate');
    $('#progress-fill').style.width = '';
    const d = $('#progress');
    d.oncancel = (e) => e.preventDefault();
    if (!d.open) d.showModal();
  },
  set(done, total, text) {
    $('.progress-bar').classList.remove('indeterminate');
    $('#progress-fill').style.width = `${total ? Math.round((100 * done) / total) : 100}%`;
    if (text !== undefined) $('#progress-text').textContent = text;
  },
  close() {
    const d = $('#progress');
    if (d.open) d.close();
  },
};

// ---------- estado de guardado ----------
function renderSync() {
  const st = S.store ? S.store.status : 'ok';
  const labels = {
    ok: 'Guardado', saving: 'Guardando…', offline: 'Sin conexión', error: 'Error al guardar', token: 'Sin acceso',
    demo: 'Ejemplo', loading: 'Cargando…',
  };
  const titles = {
    ok: 'Todo está guardado en GitHub',
    saving: 'Subiendo cambios a GitHub',
    offline: 'Sin conexión: los cambios quedan en este equipo y se suben solos cuando vuelva internet',
    error: 'No se pudo guardar en GitHub. Tocá para reintentar.',
    token: 'El permiso de GitHub venció',
    demo: 'Modo ejemplo: clientes inventados, no se guarda nada',
    loading: 'Bajando las fichas de GitHub',
  };
  for (const el of $$('[data-sync]')) {
    el.dataset.state = st;
    el.innerHTML = `<span class="txt">${labels[st] || ''}</span>`;
    el.title = titles[st] || '';
    el.setAttribute('aria-label', titles[st] || '');
  }
}

function onSyncClick() {
  const st = S.store.status;
  if (st === 'demo') { toast('Modo ejemplo: no se guarda nada'); return; }
  if (st === 'token') { S.tokenPrompted = false; handleToken(); return; }
  if (st === 'ok') { toast('Todo está guardado en GitHub'); S.store.sync(); return; }
  if (st === 'offline') toast('Sin conexión. Los cambios quedan en este equipo.');
  else if (st === 'error') toast(errorText(S.store.error));
  S.store.sync();
}

// ---------- lista ----------
const LIMIT = 150;
let listRaf = 0;
function scheduleList() {
  cancelAnimationFrame(listRaf);
  listRaf = requestAnimationFrame(renderList);
}

// En la lista solo va el nombre y apellido.
function rowHtml({ r }, toks, active) {
  return `<button class="row name-only${active ? ' active' : ''}" type="button" data-id="${esc(r.id)}">` +
    `<span class="row-title">${highlight(r.nombre || 'Sin nombre', toks)}</span></button>`;
}

function renderList() {
  if (S.view !== 'list' || !S.store) return;
  const q = $('#q').value.trim();
  $('#q-clear').hidden = !q;
  const all = S.store.visible();
  const meta = $('#list-meta');
  const box = $('#results');

  if (!all.length) {
    S.results = [];
    if (!S.loaded) {
      if (S.loadFailed) {
        meta.textContent = 'No se pudieron cargar las fichas. Revisá la conexión.';
        box.innerHTML = '';
      } else {
        meta.textContent = 'Cargando fichas…';
        box.innerHTML = '<div class="skeleton-row"></div>'.repeat(5);
        box.className = 'results';
      }
      return;
    }
    meta.textContent = '';
    box.className = '';
    box.innerHTML = '<div class="empty"><h2>Todavía no hay fichas</h2>' +
      (isAdmin()
        ? '<p>Importá el zip con los Word de tus clientes o creá una ficha nueva.</p><div class="actions">' +
          `<button class="btn primary" type="button" data-act="import">${icon('upload')}Importar Word (.zip)</button>` +
          `<button class="btn" type="button" data-act="new">${icon('plus')}Nueva ficha</button></div>`
        : '<p>Tocá “Nueva ficha” para crear la primera.</p>') +
      '</div>';
    return;
  }

  const toks = queryTokens(q);
  const res = search(all, toks);
  S.results = res;
  box.className = 'results';

  if (!res.length) {
    meta.textContent = '';
    box.className = '';
    box.innerHTML = `<div class="empty"><h2>No encontré “${esc(q)}”</h2>` +
      '<p>Probá con otra parte del nombre, o buscá por teléfono, DNI o cualquier dato de la ficha.</p>' +
      `<div class="actions"><button class="btn primary" type="button" data-act="new-q">${icon('plus')}Crear ficha “${esc(q)}”</button></div></div>`;
    return;
  }

  meta.textContent = q ? plural(res.length, 'resultado', 'resultados') : plural(all.length, 'ficha', 'fichas');
  const showActive = !!q && finePointer();
  let html = res.slice(0, LIMIT).map((x, i) => rowHtml(x, toks, showActive && i === 0)).join('');
  if (res.length > LIMIT) {
    html += `<div class="more-note">Mostrando ${LIMIT} de ${res.length.toLocaleString('es-AR')}. Escribí un nombre para encontrarlo más rápido.</div>`;
  }
  box.innerHTML = html;
}

function showList() {
  showView('list');
  renderList();
  requestAnimationFrame(() => window.scrollTo(0, S.listScroll || 0));
}

function openFromList(id) {
  S.listScroll = window.scrollY;
  go({ v: 'ficha', id });
}

function newFicha(nombre = '') {
  S.draft = { id: newId(), nombre, texto: '', editado: null, oculto: false, dupDe: null, archivo: '' };
  S.listScroll = window.scrollY;
  go({ v: 'ficha', id: S.draft.id });
}

// ---------- ficha ----------
function openFicha(id) {
  let rec = S.store.get(id);
  let isNew = false;
  if (!rec && S.draft && S.draft.id === id) { rec = S.draft; isNew = true; }
  if (!rec || rec.stub || (rec.oculto && !isAdmin())) {
    history.replaceState({ v: 'list' }, '');
    showList();
    return;
  }
  S.ficha = { id, rec, isNew, saved: false, orig: { nombre: rec.nombre || '', texto: rec.texto || '' } };
  showView('ficha');
  const ro = !!rec.oculto;
  const nombre = $('#f-nombre');
  const texto = $('#f-texto');
  nombre.value = rec.nombre || '';
  texto.value = rec.texto || '';
  nombre.readOnly = ro;
  texto.readOnly = ro;
  $('#save-btn').hidden = ro;
  renderFichaExtras();
  window.scrollTo(0, 0);
  autosize();
  updateSaveBtn();
  if (isNew) (nombre.value ? texto : nombre).focus();
}

function renderFichaExtras() {
  if (!S.ficha) return;
  const rec = S.ficha.rec;
  const admin = isAdmin();

  const banner = $('#f-banner');
  if (rec.oculto) {
    const main = rec.dupDe ? S.store.get(rec.dupDe) : null;
    banner.hidden = false;
    banner.innerHTML = main && !main.oculto
      ? `<div>Esta es una <b>versión repetida</b> y está oculta: no aparece en el buscador ni se exporta. La ficha que se muestra es <b>${esc(main.nombre)}</b>.</div>` +
        '<div class="actions">' +
        `<button class="btn" type="button" data-act="ver-principal">${icon('eye')}Ver la que se muestra</button>` +
        `<button class="btn primary" type="button" data-act="usar-version">${icon('check')}Usar esta versión</button>` +
        '<button class="btn" type="button" data-act="mostrar">Mostrar como ficha aparte</button></div>'
      : '<div>Esta ficha está <b>oculta</b>: no aparece en el buscador ni se exporta.</div>' +
        `<div class="actions"><button class="btn primary" type="button" data-act="mostrar">${icon('eye')}Volver a mostrar</button></div>`;
  } else {
    banner.hidden = true;
    banner.innerHTML = '';
  }

  const extra = $('#f-extra');
  if (!admin || rec.oculto || S.ficha.isNew) { extra.innerHTML = ''; return; }
  const versions = S.store.versionsOf(rec.id);
  let html = '';
  if (versions.length) {
    html += `<div><h2 class="section-title">Versiones repetidas ocultas (${versions.length})</h2><div class="results">` +
      versions.map((v) => `<button class="row" type="button" data-id="${esc(v.id)}">` +
        `<span class="avatar muted-av">${icon('files')}</span><span class="row-body">` +
        `<span class="row-title">${esc(baseName(v.archivo) || v.nombre)}</span>` +
        `<span class="row-sub">${esc(dateStr(v.editado))}</span></span>${icon('chev', 'i chev')}</button>`).join('') +
      '</div></div>';
  }
  html += `<div><button class="link-btn danger" type="button" data-act="ocultar">${icon('eyeOff')}Ocultar esta ficha</button></div>`;
  extra.innerHTML = html;
}

function isDirty() {
  if (!S.ficha || S.ficha.rec.oculto) return false;
  const n = $('#f-nombre').value.trim();
  const t = $('#f-texto').value;
  if (S.ficha.isNew) return !!(n || t.trim());
  return n !== (S.ficha.orig.nombre || '').trim() || t !== S.ficha.orig.texto;
}

function updateSaveBtn() {
  const btn = $('#save-btn');
  if (!S.ficha) return;
  if (isDirty()) {
    btn.disabled = false;
    btn.classList.remove('done');
    btn.innerHTML = 'Guardar';
  } else if (S.ficha.saved) {
    btn.disabled = true;
    btn.classList.add('done');
    btn.innerHTML = `${icon('check')}Guardado`;
  } else {
    btn.disabled = true;
    btn.classList.remove('done');
    btn.innerHTML = 'Guardar';
  }
}

function saveFicha() {
  if (!S.ficha || !isDirty()) return false;
  const nombreEl = $('#f-nombre');
  const nombre = (nombreEl.value.trim() || 'Sin nombre').normalize('NFC');
  const texto = $('#f-texto').value.normalize('NFC');
  const rec = { ...S.ficha.rec, nombre, texto, editado: Date.now() };
  delete rec.stub;
  S.ficha.rec = rec;
  S.ficha.isNew = false;
  S.ficha.saved = true;
  S.ficha.orig = { nombre, texto };
  S.draft = null;
  if (S.view === 'ficha') {
    if (nombreEl.value.trim() !== nombre) nombreEl.value = nombre;
    if ($('#f-texto').value !== texto) $('#f-texto').value = texto;
  }
  S.store.save(rec);
  updateSaveBtn();
  renderFichaExtras();
  return true;
}

function leaveFicha() {
  if (S.view === 'ficha' && S.ficha && isDirty()) {
    saveFicha();
    toast('Cambios guardados');
  }
  S.ficha = null;
  S.draft = null;
}

function autosize() {
  const ta = $('#f-texto');
  const y = window.scrollY;
  ta.style.height = 'auto';
  ta.style.height = `${ta.scrollHeight + 2}px`;
  window.scrollTo(0, y);
}

async function fichaAction(act) {
  const rec = S.ficha && S.ficha.rec;
  if (!rec) return;
  if (act === 'ver-principal') {
    go({ v: 'ficha', id: rec.dupDe });
  } else if (act === 'mostrar') {
    const r = { ...rec, oculto: false, dupDe: null };
    S.store.save(r);
    toast('La ficha vuelve a aparecer en el buscador');
    history.replaceState({ v: 'ficha', id: r.id }, '');
    S.ficha = null;
    openFicha(r.id);
  } else if (act === 'usar-version') {
    const main = S.store.get(rec.dupDe);
    const ok = await modal({
      title: 'Usar esta versión',
      body: `<p>Esta versión pasa a ser la que se muestra. La actual de <b>${esc(main.nombre)}</b> queda oculta (no se borra).</p>`,
      ok: 'Usar esta versión',
    });
    if (!ok) return;
    const others = S.store.versionsOf(main.id).filter((v) => v.id !== rec.id);
    S.store.saveMany([
      { ...rec, oculto: false, dupDe: null },
      { ...main, oculto: true, dupDe: rec.id },
      ...others.map((v) => ({ ...v, dupDe: rec.id })),
    ]);
    toast('Listo, ahora se muestra esta versión');
    history.replaceState({ v: 'ficha', id: rec.id }, '');
    S.ficha = null;
    openFicha(rec.id);
  } else if (act === 'ocultar') {
    if (isDirty()) saveFicha();
    const ok = await modal({
      title: 'Ocultar ficha',
      body: `<p><b>${esc(S.ficha.rec.nombre)}</b> deja de aparecer en el buscador y no se exporta.</p><p class="muted">No se borra: la podés ver y recuperar en “Fichas ocultas”.</p>`,
      ok: 'Ocultar',
      danger: true,
    });
    if (!ok) return;
    S.store.save({ ...S.ficha.rec, oculto: true, dupDe: null });
    S.ficha = null;
    toast('Ficha ocultada');
    goBack();
  }
}

// ---------- ocultas (admin) ----------
function showOcultas() {
  showView('ocultas');
  renderOcultas();
  window.scrollTo(0, 0);
}

function renderOcultas() {
  if (S.view !== 'ocultas') return;
  const list = S.store.hidden();
  const toks = queryTokens($('#q-ocultas').value);
  const res = search(list, toks);
  $('#ocultas-meta').textContent = list.length
    ? `${plural(list.length, 'ficha oculta', 'fichas ocultas')}. No aparecen en el buscador ni se exportan.`
    : 'No hay fichas ocultas.';
  const box = $('#ocultas-results');
  box.innerHTML = res.slice(0, 300).map(({ r }) => {
    const main = r.dupDe ? S.store.get(r.dupDe) : null;
    const sub = main ? `Repetida de ${main.nombre} · ${dateStr(r.editado)}` : `Ocultada · ${dateStr(r.editado)}`;
    return `<button class="row" type="button" data-id="${esc(r.id)}">` +
      `<span class="avatar muted-av">${esc(initials(r.nombre))}</span><span class="row-body">` +
      `<span class="row-title">${highlight(r.nombre, toks)}</span>` +
      `<span class="row-sub">${esc(baseName(r.archivo) ? `${baseName(r.archivo)} · ` : '')}${esc(sub)}</span></span>` +
      `${icon('chev', 'i chev')}</button>`;
  }).join('');
}

// ---------- importar (admin) ----------
function startImport() {
  if (!S.loaded) { toast('Esperá a que terminen de cargar las fichas'); return; }
  const inp = $('#file-input');
  inp.value = '';
  inp.click();
}

async function handleFiles(files) {
  if (!files.length) return;
  progress.open('Leyendo archivos…');
  try {
    const { fichas, problemas } = await readFiles(files, (d, t) => progress.set(d, t, `${d.toLocaleString('es-AR')} de ${t.toLocaleString('es-AR')} archivos`));
    progress.open('Buscando repetidos…');
    await tick();
    S.analysis = analyze(fichas, S.store.all().filter((r) => !r.stub), problemas);
    progress.close();
    go({ v: 'import' });
  } catch (e) {
    progress.close();
    alertBox('No se pudo importar', `<p>${esc(e.message || 'Error leyendo los archivos.')}</p>`);
  }
}

function groupHtml(g, i) {
  const miembros = g.miembros.slice().sort((a, b) => b.fecha - a.fecha);
  const unidos = g.unir !== false;
  return `<div class="group" data-gi="${i}"><div class="group-head">` +
    `<span class="avatar" style="--h:${hue(g.nombre)}">${esc(initials(g.nombre))}</span>` +
    `<span class="g-body"><span class="g-name">${esc(g.nombre)}</span>` +
    `<span class="g-sub">${unidos ? `${g.miembros.length} archivos · se muestra el más reciente` : `No se unen: quedan ${g.miembros.length} fichas separadas`}</span></span>` +
    `<label class="switch" title="Unir"><input type="checkbox" data-group="${i}" ${unidos ? 'checked' : ''} aria-label="Unir los archivos de ${esc(g.nombre)}"><span></span></label></div>` +
    '<details><summary>Ver archivos</summary><ul class="files">' +
    miembros.map((m) => {
      const show = !unidos || m === g.ganador;
      const name = m.item ? baseName(m.item.archivo) : `${m.rec.nombre} (ya estaba en la app)`;
      return `<li><span class="fname">${esc(name)}</span><span class="fdate">${esc(dateStr(m.fecha))}</span>` +
        `<span class="tag ${show ? 'show' : 'hide'}">${show ? 'Se muestra' : 'Se oculta'}</span></li>`;
    }).join('') +
    '</ul></details></div>';
}

function pairHtml(s, i) {
  const label = (g) => esc(g.nombre) + (g.nuevos.length ? '' : ' <span class="muted">(ya en la app)</span>');
  return '<div class="group"><div class="pair">' +
    `<span class="avatar" style="--h:${hue(s.a.nombre)}">${esc(initials(s.a.nombre))}</span>` +
    `<span class="names"><span>${label(s.a)}</span><span class="muted">y ${label(s.b)}</span></span>` +
    `<label class="switch" title="Son el mismo cliente"><input type="checkbox" data-pair="${i}" ${s.unir ? 'checked' : ''} aria-label="${esc(s.a.nombre)} y ${esc(s.b.nombre)} son el mismo cliente"><span></span></label>` +
    '</div></div>';
}

function renderImport() {
  const A = S.analysis;
  showView('import');
  let html = '<div class="summary">' +
    `<div class="stat"><b>${A.totalArchivos.toLocaleString('es-AR')}</b><span>Archivos leídos</span></div>` +
    '<div class="stat accent"><b id="st-vis">0</b><span>Fichas nuevas</span></div>' +
    '<div class="stat"><b id="st-hid">0</b><span>Repetidas (se ocultan)</span></div>' +
    `<div class="stat"><b>${A.yaEstaban.toLocaleString('es-AR')}</b><span>Ya estaban iguales</span></div></div>`;

  if (A.repetidos.length) {
    html += `<section class="imp-section"><h2 class="section-title">Repetidos (${A.repetidos.length})</h2>` +
      '<p>Se muestra el archivo más reciente. Los demás <b>no se borran</b>: quedan en “Fichas ocultas”.</p>' +
      `<div class="groups">${A.repetidos.map((g, i) => groupHtml(g, i)).join('')}</div></section>`;
  }
  if (A.sugerencias.length) {
    html += `<section class="imp-section"><h2 class="section-title">¿Son el mismo cliente? (${A.sugerencias.length})</h2>` +
      '<p>Nombres parecidos. Activá solo los que sean la misma persona.</p>' +
      `<div class="groups">${A.sugerencias.map((s, i) => pairHtml(s, i)).join('')}</div></section>`;
  }
  if (A.problemas.length) {
    html += `<section class="imp-section"><h2 class="section-title">No se pudieron leer (${A.problemas.length})</h2>` +
      `<div class="group"><ul class="problems">${A.problemas.map((p) => `<li>${esc(baseName(p.archivo))} — <span>${esc(p.motivo)}</span></li>`).join('')}</ul></div></section>`;
  }
  if (!A.totalArchivos) {
    html += '<div class="empty"><h2>No encontré archivos Word</h2><p>Elegí un .zip con archivos .docx adentro.</p></div>';
  }
  $('#import-body').innerHTML = html;
  updateImportCounts();
  window.scrollTo(0, 0);
}

function updateImportCounts() {
  const A = S.analysis;
  if (!A) return;
  const r = buildRecords(A, (id) => S.store.versionsOf(id));
  $('#st-vis').textContent = r.visibles.toLocaleString('es-AR');
  $('#st-hid').textContent = r.ocultas.toLocaleString('es-AR');
  $('#import-count').textContent = r.records.length
    ? `${plural(r.visibles, 'ficha nueva', 'fichas nuevas')} · ${plural(r.ocultas, 'repetida oculta', 'repetidas ocultas')}`
    : 'No hay nada nuevo para importar';
  $('#import-ok').disabled = !r.records.length;
}

function onImportToggle(e) {
  const A = S.analysis;
  const el = e.target;
  if (!A || el.type !== 'checkbox') return;
  if (el.dataset.group !== undefined) {
    const i = Number(el.dataset.group);
    const g = A.repetidos[i];
    g.unir = el.checked;
    const card = el.closest('.group');
    const open = $('details', card).open;
    card.outerHTML = groupHtml(g, i);
    const fresh = $(`.group[data-gi="${i}"]`, $('#import-body'));
    $('details', fresh).open = open;
    $('input', fresh).focus();
  } else if (el.dataset.pair !== undefined) {
    A.sugerencias[Number(el.dataset.pair)].unir = el.checked;
  }
  updateImportCounts();
}

async function confirmImport() {
  const A = S.analysis;
  if (!A) return;
  const { records, visibles, ocultas } = buildRecords(A, (id) => S.store.versionsOf(id));
  if (!records.length) { toast('No hay nada nuevo para importar'); return; }
  progress.open('Guardando fichas…', 'Subiendo a GitHub, no cierres esta pestaña');
  const ok = await S.store.saveMany(records);
  progress.close();
  S.analysis = null;
  $('#q').value = '';
  S.listScroll = 0;
  goBack();
  const msg = `Listo: ${plural(visibles, 'ficha nueva', 'fichas nuevas')}` + (ocultas ? ` y ${plural(ocultas, 'repetida oculta', 'repetidas ocultas')}` : '');
  toast(ok ? msg : 'Quedó guardado en este equipo. Se sube a GitHub cuando haya conexión.', 4200);
}

// ---------- exportar (admin) ----------
async function doExport() {
  const list = S.store.visible().sort(byName);
  if (!list.length) { toast('No hay fichas para exportar'); return; }
  progress.open('Armando el zip…', `0 de ${list.length} fichas`);
  try {
    const blob = await exportZip(list, (d, t) => progress.set(d, t, `${d.toLocaleString('es-AR')} de ${t.toLocaleString('es-AR')} fichas`));
    progress.close();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Fichas de clientes ${today()}.zip`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    toast(`Listo: ${plural(list.length, 'ficha exportada', 'fichas exportadas')}`);
  } catch (e) {
    progress.close();
    alertBox('No se pudo exportar', `<p>${esc(e.message || 'Error armando el zip.')}</p>`);
  }
}

// ---------- menú ----------
function openMenu() {
  const items = [];
  if (S.demo) {
    items.push('<div class="menu-title">Modo ejemplo</div>');
    items.push(menuItem('export', 'download', 'Exportar todo (.zip)'));
    items.push('<hr>');
    items.push(menuItem('exit-demo', 'logout', 'Salir del ejemplo'));
    const menu = $('#menu');
    menu.innerHTML = items.join('');
    menu.showModal();
    return;
  }
  if (isAdmin()) {
    items.push('<div class="menu-title">Administrador</div>');
    items.push(menuItem('import', 'upload', 'Importar Word (.zip)'));
    items.push(menuItem('export', 'download', 'Exportar todo (.zip)'));
    items.push(menuItem('ocultas', 'eyeOff', 'Fichas ocultas', S.store.hidden().length));
    items.push(menuItem('demo', 'sparkle', 'Ver ejemplos'));
    items.push('<hr>');
    items.push(menuItem('passwords', 'key', 'Cambiar contraseñas'));
    items.push(menuItem('token', 'plug', 'Permiso de GitHub'));
    if (S.session.pkUser) items.push(menuItem('exit-admin', 'shield', 'Salir del modo admin'));
  } else {
    items.push(menuItem('admin', 'shield', 'Modo administrador'));
  }
  items.push('<hr>');
  items.push(menuItem('logout', 'logout', 'Cerrar sesión', null, 'danger'));
  const menu = $('#menu');
  menu.innerHTML = items.join('');
  menu.showModal();
}

function menuItem(act, ic, label, count = null, cls = '') {
  return `<button class="menu-item ${cls}" type="button" data-act="${act}">${icon(ic)}<span>${esc(label)}</span>` +
    (count !== null ? `<span class="count">${count.toLocaleString('es-AR')}</span>` : '') + '</button>';
}

const ACTIONS = {
  import: startImport,
  export: doExport,
  ocultas: () => go({ v: 'ocultas' }),
  passwords: openPasswords,
  token: () => openTokenDialog(false),
  admin: openAdminMode,
  'exit-admin': exitAdmin,
  logout,
  new: () => newFicha(),
  'new-q': () => newFicha($('#q').value.trim()),
  demo: enterDemo,
  'exit-demo': exitDemo,
};

// ---------- modo ejemplo (admin) ----------
function enterDemo() {
  if (S.demo || !isAdmin()) return;
  if (S.view === 'ficha') leaveFicha();
  S.realStore = S.store;
  S.realLoaded = S.loaded;
  const demo = new DemoStore(demoRecords());
  demo.addEventListener('change', onStoreChange);
  demo.addEventListener('status', renderSync);
  S.store = demo;
  S.demo = true;
  S.loaded = true;
  $('#q').value = '';
  S.listScroll = 0;
  $('#demo-bar').hidden = false;
  history.replaceState({ v: 'list' }, '');
  showList();
  renderSync();
  toast('Modo ejemplo: podés tocar todo, no se guarda nada', 3600);
}

function exitDemo() {
  if (!S.demo) return;
  if (S.view === 'ficha') leaveFicha();
  S.analysis = null;
  S.store = S.realStore;
  S.loaded = S.realLoaded;
  S.realStore = null;
  S.demo = false;
  $('#q').value = '';
  S.listScroll = 0;
  $('#demo-bar').hidden = true;
  history.replaceState({ v: 'list' }, '');
  showList();
  renderSync();
  S.store.sync();
  toast('Volviste a tus fichas');
}

// ---------- contraseñas / token / sesión ----------
function applySecrets(config, secrets) {
  S.config = config;
  S.secrets = secrets;
  S.gh.token = secrets.token;
  saveSession(REPO_ID, S.session, config);
}

function applyRole() {
  $('#admin-badge').hidden = !isAdmin();
  if (S.view === 'ficha') renderFichaExtras();
  if (S.view === 'list') renderList();
}

function openPasswords() {
  modal({
    title: 'Cambiar contraseñas',
    body: '<p class="muted">Dejá en blanco la que no quieras cambiar.</p>' +
      '<label>Nueva contraseña para todos<input type="password" name="u1" autocomplete="new-password"></label>' +
      '<label>Repetir contraseña para todos<input type="password" name="u2" autocomplete="new-password"></label>' +
      '<label>Nueva contraseña de admin<input type="password" name="a1" autocomplete="new-password"></label>' +
      '<label>Repetir contraseña de admin<input type="password" name="a2" autocomplete="new-password"></label>' +
      '<p class="hint">Si cambiás la contraseña para todos, cada persona va a tener que volver a entrar con la nueva.</p>',
    ok: 'Guardar',
    onOk: async (f) => {
      const u1 = f.u1.value;
      const a1 = f.a1.value;
      if (!u1 && !a1) return 'Escribí al menos una contraseña nueva.';
      if (u1 && u1.length < 6) return 'La contraseña para todos tiene que tener al menos 6 caracteres.';
      if (u1 !== f.u2.value) return 'Las contraseñas para todos no coinciden.';
      if (a1 && a1.length < 6) return 'La contraseña de admin tiene que tener al menos 6 caracteres.';
      if (a1 !== f.a2.value) return 'Las contraseñas de admin no coinciden.';
      if (u1 && a1 && u1 === a1) return 'Las dos contraseñas tienen que ser distintas.';
      if (u1 && !a1 && (await checkRole(S.config, 'admin', u1))) return 'La contraseña para todos tiene que ser distinta de la de admin.';
      if (a1 && !u1 && (await checkRole(S.config, 'user', a1))) return 'La contraseña de admin tiene que ser distinta de la de todos.';
      let config = S.config;
      const session = { ...S.session };
      if (u1) {
        const r = await withNewPassword(config, 'user', u1, S.secrets);
        config = r.config;
        if (session.pkUser) session.pkUser = r.pk;
      }
      if (a1) {
        const r = await withNewPassword(config, 'admin', a1, S.secrets);
        config = r.config;
        session.pk = r.pk;
      }
      try {
        await S.store.writeConfig(JSON.stringify(config, null, 2));
      } catch (e) {
        return errorText(e, true);
      }
      S.session = session;
      S.config = config;
      saveSession(REPO_ID, session, config);
      toast('Contraseñas actualizadas');
    },
  });
}

function openTokenDialog(expired) {
  return modal({
    title: expired ? 'Renovar permiso de GitHub' : 'Permiso de GitHub',
    body: (expired
      ? '<p>El permiso (token) de GitHub venció o no funciona. Creá uno nuevo:</p>'
      : '<p>Si el token venció o lo querés cambiar, creá uno nuevo:</p>') +
      tokenStepsHtml() +
      '<label>Token<input type="password" name="token" placeholder="github_pat_…" autocomplete="off" spellcheck="false"></label>',
    ok: 'Guardar',
    onOk: async (f) => {
      const token = f.token.value.trim();
      if (!token) return 'Pegá el token.';
      try {
        await new GitHub(REPO, token).repoInfo();
      } catch (e) {
        return errorText(e);
      }
      const config = await withNewToken(S.config, S.secrets.d, token);
      const old = S.gh.token;
      S.gh.token = token;
      try {
        await S.store.writeConfig(JSON.stringify(config, null, 2));
      } catch (e) {
        S.gh.token = old;
        return errorText(e, true);
      }
      applySecrets(config, { ...S.secrets, token });
      S.tokenPrompted = false;
      S.store.sync();
      toast('Permiso de GitHub actualizado');
    },
  });
}

async function handleToken() {
  if (S.tokenBusy) return;
  S.tokenBusy = true;
  try {
    // Quizás el admin ya lo renovó desde otro equipo.
    const cfg = await fetchPublicConfig(REPO).catch(() => null);
    if (cfg) {
      try {
        const sec = await unlock(cfg, S.session.role, S.session.pk);
        if (sec.token !== S.gh.token) {
          applySecrets(cfg, sec);
          S.store.sync();
          return;
        }
      } catch { /* contraseña cambiada: lo resuelve handleConfigChange */ }
    }
    if (S.tokenPrompted) return;
    S.tokenPrompted = true;
    if (isAdmin()) await openTokenDialog(true);
    else {
      await alertBox('Sin acceso a GitHub',
        '<p>El permiso para guardar en GitHub venció. Avisale al administrador para que lo renueve.</p>' +
        '<p class="muted">Lo que guardes queda en este equipo y se sube solo cuando se arregle.</p>');
    }
  } finally {
    S.tokenBusy = false;
  }
}

async function handleConfigChange() {
  let config;
  try { config = await S.gh.configWithToken(); } catch { return; }
  if (!config) return;
  try {
    const sec = await unlock(config, S.session.role, S.session.pk);
    applySecrets(config, sec);
  } catch {
    if (S.session.role === 'admin' && S.session.pkUser) {
      try {
        await unlock(config, 'user', S.session.pkUser);
        await S.store.push();
        await S.store.forgetAdminData();
        S.session = { role: 'user', pk: S.session.pkUser };
        saveSession(REPO_ID, S.session, config);
        location.reload();
        return;
      } catch { /* también cambió */ }
    }
    forcedLogout('La contraseña cambió. Entrá con la nueva.');
  }
}

async function forcedLogout(msg) {
  if (S.forcing) return;
  S.forcing = true;
  try { if (S.store) await S.store.push(); } catch { /* nada */ }
  try { sessionStorage.setItem('buscador-fichas.msg', msg); } catch { /* nada */ }
  await logoutNow();
}

function openAdminMode() {
  modal({
    title: 'Modo administrador',
    body: '<label>Contraseña de admin<input type="password" name="p" autocomplete="current-password"></label>',
    ok: 'Entrar',
    onOk: async (f) => {
      if (!f.p.value) return 'Escribí la contraseña de admin.';
      const r = await checkRole(S.config, 'admin', f.p.value);
      if (!r) return 'Contraseña incorrecta.';
      const sec = await unlock(S.config, 'admin', r.pk);
      S.session = { role: 'admin', pk: r.pk, pkUser: S.session.pk };
      applySecrets(S.config, sec);
      applyRole();
      S.store.enableAdmin(sec.a).catch(() => S.store.sync());
      toast('Modo administrador activado');
    },
  });
}

async function exitAdmin() {
  if (S.store.pending.size) await S.store.push();
  if (S.store.pending.size) {
    alertBox('Hay cambios sin subir', '<p>Esperá a tener conexión para que se suban y probá de nuevo.</p>');
    return;
  }
  await S.store.forgetAdminData();
  S.session = { role: 'user', pk: S.session.pkUser };
  saveSession(REPO_ID, S.session, S.config);
  location.replace(location.pathname);
}

async function logout() {
  const pend = S.store && S.store.pending.size;
  const ok = await modal({
    title: 'Cerrar sesión',
    body: pend
      ? '<p><b>Hay cambios que todavía no se subieron a GitHub.</b> Si cerrás sesión ahora, se pierden.</p>'
      : '<p>Para volver a entrar en este dispositivo vas a necesitar la contraseña.</p>',
    ok: 'Cerrar sesión',
    danger: true,
  });
  if (ok) await logoutNow();
}

async function logoutNow() {
  if (S.store) await S.store.destroyLocal();
  clearSession();
  location.replace(location.pathname);
}

// ---------- entrar / configurar ----------
function showLogin(config, info = '') {
  S.loginConfig = config;
  showView('login');
  const err = $('#login-error');
  let msg = info;
  try {
    msg = msg || sessionStorage.getItem('buscador-fichas.msg') || '';
    sessionStorage.removeItem('buscador-fichas.msg');
  } catch { /* nada */ }
  err.textContent = msg;
  err.hidden = !msg;
  $('#login-pass').focus();
}

function setBusy(btn, busy, label) {
  btn.disabled = busy;
  btn.innerHTML = busy ? '<span class="spinner"></span>' : label;
}

async function onLogin(e) {
  e.preventDefault();
  const pass = $('#login-pass').value;
  const err = $('#login-error');
  const btn = $('#login-btn');
  if (!pass) return;
  err.hidden = true;
  setBusy(btn, true);
  try {
    const r = await checkPassword(S.loginConfig, pass);
    if (!r) {
      err.textContent = 'Contraseña incorrecta.';
      err.hidden = false;
      setBusy(btn, false, 'Entrar');
      $('#login-pass').select();
      return;
    }
    const session = { role: r.role, pk: r.pk };
    const sec = await unlock(S.loginConfig, r.role, r.pk);
    saveSession(REPO_ID, session, S.loginConfig);
    await startApp(session, S.loginConfig, sec);
  } catch (ex) {
    err.textContent = errorText(ex);
    err.hidden = false;
    setBusy(btn, false, 'Entrar');
  }
}

function showSetup() {
  showView('setup');
  $('#s-user').focus();
}

async function onSetup(e) {
  e.preventDefault();
  const err = $('#setup-error');
  const btn = $('#setup-btn');
  const fail = (m) => { err.textContent = m; err.hidden = false; setBusy(btn, false, 'Crear y entrar'); };
  err.hidden = true;
  const u1 = $('#s-user').value;
  const a1 = $('#s-admin').value;
  const token = $('#s-token').value.trim();
  if (u1.length < 6) return fail('La contraseña para todos tiene que tener al menos 6 caracteres.');
  if (u1 !== $('#s-user2').value) return fail('Las contraseñas para todos no coinciden.');
  if (a1.length < 6) return fail('La contraseña de admin tiene que tener al menos 6 caracteres.');
  if (a1 !== $('#s-admin2').value) return fail('Las contraseñas de admin no coinciden.');
  if (u1 === a1) return fail('La contraseña de admin tiene que ser distinta de la de todos.');
  if (!token) return fail('Pegá el token de GitHub.');
  setBusy(btn, true);
  try {
    const gh = new GitHub(REPO, token);
    try {
      await gh.repoInfo();
    } catch (ex) {
      return fail(ex.status === 401 ? 'El token no es válido. Revisá que lo hayas copiado completo.' : errorText(ex));
    }
    const existing = await gh.configWithToken();
    if (existing) {
      showLogin(existing, 'La app ya estaba configurada. Entrá con tu contraseña.');
      setBusy(btn, false, 'Crear y entrar');
      return;
    }
    const { config, adminPk } = await createConfig({ userPass: u1, adminPass: a1, token });
    const head = await gh.head();
    const baseTree = head ? (await gh.commitInfo(head)).tree : null;
    try {
      await gh.commitFiles({
        parent: head, baseTree, files: { 'config.json': JSON.stringify(config, null, 2) }, message: 'Configuración inicial',
      });
    } catch (ex) {
      return fail(errorText(ex, true));
    }
    const session = { role: 'admin', pk: adminPk };
    const sec = await unlock(config, 'admin', adminPk);
    saveSession(REPO_ID, session, config);
    await startApp(session, config, sec);
  } catch (ex) {
    fail(errorText(ex));
  }
}

function showError(e) {
  showView('error');
  $('#error-text').textContent = e && e.status === 403
    ? 'GitHub limitó las consultas por un rato. Probá de nuevo en unos minutos.'
    : 'Revisá la conexión a internet y probá de nuevo.';
}

// ---------- arranque ----------
async function startApp(session, config, secrets) {
  S.session = session;
  S.config = config;
  S.secrets = secrets;
  S.gh = new GitHub(REPO, secrets.token);
  S.store = new Store(S.gh, { d: secrets.d, a: secrets.a });
  const st = S.store;
  st.addEventListener('change', onStoreChange);
  st.addEventListener('status', renderSync);
  st.addEventListener('token', handleToken);
  st.addEventListener('config', handleConfigChange);
  st.addEventListener('locked', () => forcedLogout('Tenés que volver a entrar.'));
  await st.loadLocal();
  S.loaded = st.records.size > 0 || !!st.remote.head;
  history.replaceState({ v: 'list' }, '');
  applyRole();
  showList();
  renderSync();
  if (finePointer()) $('#q').focus({ preventScroll: true });
  st.setStatus('loading');
  renderSync();
  st.sync().then((ok) => {
    if (ok) S.loaded = true;
    else if (!S.loaded) S.loadFailed = true;
    scheduleList();
  });
  if (!S.started) {
    S.started = true;
    setInterval(() => {
      if (document.visibilityState === 'visible' && S.store) S.store.sync();
    }, 60000);
  }
}

function onStoreChange() {
  if (S.view === 'list') scheduleList();
  else if (S.view === 'ocultas') renderOcultas();
  else if (S.view === 'ficha' && S.ficha && !S.ficha.isNew) {
    const cur = S.store.get(S.ficha.id);
    if (cur && cur !== S.ficha.rec && (cur.mod || 0) > (S.ficha.rec.mod || 0) && !isDirty()) {
      if (cur.oculto && !isAdmin()) {
        S.ficha = null;
        toast('Esta ficha fue ocultada por el administrador');
        goBack();
        return;
      }
      S.ficha.rec = cur;
      S.ficha.orig = { nombre: cur.nombre || '', texto: cur.texto || '' };
      $('#f-nombre').value = cur.nombre || '';
      $('#f-texto').value = cur.texto || '';
      autosize();
      updateSaveBtn();
    }
    renderFichaExtras();
  }
}

function bind() {
  $('#login-form').addEventListener('submit', onLogin);
  $('#setup-form').addEventListener('submit', onSetup);
  $('#error-retry').addEventListener('click', () => location.reload());

  const q = $('#q');
  q.addEventListener('input', () => { window.scrollTo(0, 0); scheduleList(); });
  q.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && S.results.length && q.value.trim()) {
      e.preventDefault();
      q.blur();
      openFromList(S.results[0].r.id);
    } else if (e.key === 'Escape') {
      q.value = '';
      scheduleList();
    }
  });
  $('#q-clear').addEventListener('click', () => { q.value = ''; scheduleList(); q.focus(); });

  $('#results').addEventListener('click', (e) => {
    const act = e.target.closest('[data-act]');
    if (act) { ACTIONS[act.dataset.act](); return; }
    const row = e.target.closest('.row');
    if (row) openFromList(row.dataset.id);
  });
  $('#ocultas-results').addEventListener('click', (e) => {
    const row = e.target.closest('.row');
    if (row) go({ v: 'ficha', id: row.dataset.id });
  });
  $('#q-ocultas').addEventListener('input', renderOcultas);

  $('#new-btn').addEventListener('click', () => newFicha());
  $('#menu-btn').addEventListener('click', openMenu);
  const menu = $('#menu');
  menu.addEventListener('click', (e) => {
    const b = e.target.closest('[data-act]');
    if (b) { menu.close(); ACTIONS[b.dataset.act](); return; }
    const r = menu.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) menu.close();
  });

  $('#back-btn').addEventListener('click', goBack);
  for (const b of $$('[data-back]')) b.addEventListener('click', goBack);
  $('#save-btn').addEventListener('click', () => saveFicha());
  const nombre = $('#f-nombre');
  const texto = $('#f-texto');
  nombre.addEventListener('input', () => { if (S.ficha) S.ficha.saved = false; updateSaveBtn(); });
  nombre.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); texto.focus(); }
  });
  texto.addEventListener('input', () => { if (S.ficha) S.ficha.saved = false; autosize(); updateSaveBtn(); });
  $('#f-banner').addEventListener('click', (e) => {
    const b = e.target.closest('[data-act]');
    if (b) fichaAction(b.dataset.act);
  });
  $('#f-extra').addEventListener('click', (e) => {
    const b = e.target.closest('[data-act]');
    if (b) { fichaAction(b.dataset.act); return; }
    const row = e.target.closest('.row');
    if (row) go({ v: 'ficha', id: row.dataset.id });
  });

  $('#file-input').addEventListener('change', (e) => handleFiles(Array.from(e.target.files || [])));
  $('#import-body').addEventListener('change', onImportToggle);
  $('#import-ok').addEventListener('click', confirmImport);

  for (const el of $$('[data-sync]')) el.addEventListener('click', onSyncClick);
  $('#demo-bar').addEventListener('click', (e) => {
    const b = e.target.closest('[data-act]');
    if (b) ACTIONS[b.dataset.act]();
  });

  window.addEventListener('popstate', (e) => route(e.state));
  window.addEventListener('resize', () => { if (S.view === 'ficha') autosize(); });
  window.addEventListener('online', () => S.store && S.store.sync());
  document.addEventListener('visibilitychange', () => {
    if (!S.store) return;
    if (document.visibilityState === 'hidden') {
      if (S.view === 'ficha' && isDirty()) saveFicha();
    } else {
      S.store.sync();
    }
  });
  window.addEventListener('beforeunload', (e) => {
    if (S.view === 'ficha' && isDirty()) saveFicha();
    if (S.store && S.store.pending.size) {
      e.preventDefault();
      e.returnValue = '';
    }
  });
  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's' && S.view === 'ficha') {
      e.preventDefault();
      if (saveFicha()) toast('Guardado');
    } else if (e.key === '/' && S.view === 'list' && !/INPUT|TEXTAREA/.test(document.activeElement.tagName)) {
      e.preventDefault();
      $('#q').focus();
    }
  });
}

async function boot() {
  fillIcons();
  for (const el of $$('.repo-name')) el.textContent = REPO.repo;
  $('#token-link').href = tokenUrl();
  bind();

  if (!window.crypto || !crypto.subtle) {
    showView('error');
    $('#error-text').textContent = 'Este navegador es muy viejo. Abrí la app con Chrome, Safari o Edge actualizados.';
    return;
  }

  const saved = loadSession(REPO_ID);
  if (saved) {
    try {
      const sec = await unlock(saved.config, saved.session.role, saved.session.pk);
      await startApp(saved.session, saved.config, sec);
      return;
    } catch { /* la configuración cambió: se vuelve a leer */ }
  }

  let config;
  try {
    config = await fetchPublicConfig(REPO);
  } catch (e) {
    showError(e);
    return;
  }
  if (saved && config) {
    try {
      const sec = await unlock(config, saved.session.role, saved.session.pk);
      saveSession(REPO_ID, saved.session, config);
      await startApp(saved.session, config, sec);
      return;
    } catch {
      clearSession();
    }
  }
  if (config) showLogin(config);
  else showSetup();
}

boot();
