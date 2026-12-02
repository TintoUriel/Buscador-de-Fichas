// Importación: agrupa los archivos por cliente, elige el más reciente y deja los demás ocultos.

import { cleanName, nameKey, similarPairs, norm } from './names.js';
import { newId } from './store.js';

const baseName = (path) => path.split('/').pop().replace(/\.(docx|txt)$/i, '');
const sameText = (a, b) => (a || '').trim() === (b || '').trim();

// archivos: [{archivo, texto, fecha}] leídos del zip
// existentes: fichas que ya están en la app (visibles y ocultas)
export function analyze(archivos, existentes, problemas = []) {
  const grupos = new Map();
  const grupo = (key) => {
    if (!grupos.has(key)) grupos.set(key, { key, nuevos: [], existentes: [], unir: true });
    return grupos.get(key);
  };
  const keyOfRec = (r) => nameKey(r.nombre) || `#${r.id}`;

  const porClave = new Map();
  for (const r of existentes) {
    const k = keyOfRec(r);
    if (!porClave.has(k)) porClave.set(k, []);
    porClave.get(k).push(r);
    if (!r.oculto) grupo(k).existentes.push(r);
  }

  let yaEstaban = 0;
  for (const a of archivos) {
    const nombre = cleanName(a.archivo);
    const key = nameKey(nombre) || nameKey(baseName(a.archivo)) || `#${a.archivo.toLowerCase()}`;
    const texto = (a.texto || '').normalize('NFC');
    if ((porClave.get(key) || []).some((r) => sameText(r.texto, texto))) {
      yaEstaban++;
      continue;
    }
    grupo(key).nuevos.push({ archivo: a.archivo, nombre: nombre.normalize('NFC'), texto, fecha: a.fecha });
  }

  for (const g of grupos.values()) {
    const miembros = [
      ...g.existentes.map((r) => ({ nombre: r.nombre, fecha: r.editado || r.mod || 0, rec: r })),
      ...g.nuevos.map((n) => ({ nombre: n.nombre, fecha: n.fecha, item: n })),
    ];
    g.miembros = miembros;
    g.ganador = pickWinner(miembros);
    g.nombre = g.ganador ? bestName(miembros, g.ganador) : g.key;
  }

  const repetidos = [...grupos.values()]
    .filter((g) => g.nuevos.length && g.miembros.length > 1)
    .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));

  const claves = [...grupos.keys()].filter((k) => !k.startsWith('#'));
  const sugerencias = similarPairs(claves)
    .map(([i, j]) => ({ a: grupos.get(claves[i]), b: grupos.get(claves[j]), unir: false }))
    .filter((s) => s.a.nuevos.length || s.b.nuevos.length)
    .sort((x, y) => x.a.nombre.localeCompare(y.a.nombre, 'es'));

  return { grupos, repetidos, sugerencias, yaEstaban, problemas, totalArchivos: archivos.length };
}

const accents = (s) => (String(s).match(/[áéíóúüñÁÉÍÓÚÜÑ]/g) || []).length;

// Nombre para la ficha unida: si ya estaba en la app se respeta; si no, el que más se repite
// (sin importar mayúsculas ni acentos) y, entre esos, el que tiene acentos.
function bestName(miembros, winner) {
  const existing = miembros.filter((m) => m.rec && !m.rec.oculto).sort((a, b) => b.fecha - a.fecha)[0];
  if (existing) return existing.nombre;
  const counts = new Map();
  for (const m of miembros) counts.set(norm(m.nombre), (counts.get(norm(m.nombre)) || 0) + 1);
  let bestKey = norm(winner.nombre);
  let best = counts.get(bestKey) || 0;
  for (const [k, c] of counts) if (c > best) { bestKey = k; best = c; }
  const cands = miembros.filter((m) => norm(m.nombre) === bestKey).map((m) => m.nombre);
  return cands.sort((a, b) => accents(b) - accents(a))[0] || winner.nombre;
}

function pickWinner(miembros) {
  let best = null;
  for (const m of miembros) {
    if (!best) { best = m; continue; }
    if (m.fecha > best.fecha) best = m;
    else if (m.fecha === best.fecha) {
      if (best.item && m.rec) best = m; // a igual fecha, se queda la que ya estaba
      else if ((m.item?.texto || m.rec?.texto || '').length > (best.item?.texto || best.rec?.texto || '').length) best = m;
    }
  }
  return best;
}

// Arma las fichas a guardar según lo que se marcó en la revisión.
// versionsOf(id): ocultas que apuntan a una ficha existente (para re-apuntarlas si deja de ser la principal).
export function buildRecords(analysis, versionsOf = () => []) {
  const units = [];
  const unitOfKey = new Map();
  for (const g of analysis.grupos.values()) {
    if (!g.nuevos.length && !analysis.sugerencias.some((s) => s.unir && (s.a === g || s.b === g))) continue;
    if (g.unir === false) {
      for (const m of g.miembros) units.push([m]);
    } else {
      unitOfKey.set(g.key, units.length);
      units.push(g.miembros);
    }
  }

  const parent = units.map((_, i) => i);
  const find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  for (const s of analysis.sugerencias) {
    if (!s.unir) continue;
    const ua = unitOfKey.get(s.a.key);
    const ub = unitOfKey.get(s.b.key);
    if (ua !== undefined && ub !== undefined) parent[find(ua)] = find(ub);
  }
  const clusters = new Map();
  units.forEach((u, i) => {
    const r = find(i);
    if (!clusters.has(r)) clusters.set(r, []);
    clusters.get(r).push(...u);
  });

  const records = [];
  let visibles = 0;
  let ocultas = 0;
  for (const miembros of clusters.values()) {
    if (!miembros.some((m) => m.item)) continue;
    const win = pickWinner(miembros);
    const winId = win.rec ? win.rec.id : newId();
    if (win.item) {
      records.push({
        id: winId, nombre: bestName(miembros, win), texto: win.item.texto, editado: win.item.fecha,
        archivo: win.item.archivo, oculto: false, dupDe: null,
      });
      visibles++;
    }
    for (const m of miembros) {
      if (m === win) continue;
      if (m.item) {
        records.push({
          id: newId(), nombre: m.item.nombre, texto: m.item.texto, editado: m.item.fecha,
          archivo: m.item.archivo, oculto: true, dupDe: winId,
        });
        ocultas++;
      } else if (m.rec) {
        records.push({ ...m.rec, oculto: true, dupDe: winId });
        ocultas++;
        for (const v of versionsOf(m.rec.id)) records.push({ ...v, dupDe: winId });
      }
    }
  }
  return { records, visibles, ocultas };
}
