// Nombres de clientes: limpiar el nombre del archivo, armar una clave para detectar repetidos
// y buscar nombres parecidos.

export function stripAccents(s) {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '');
}

export function norm(s) {
  return stripAccents(String(s || '').toLowerCase());
}

// Palabras que no cuentan para decidir si dos archivos son del mismo cliente.
const IGNORE = new Set([
  'copia', 'copy', 'of', 'final', 'nuevo', 'nueva', 'actualizado', 'actualizada', 'act',
  'ficha', 'cliente', 'clienta', 'sr', 'sra', 'srta', 'dr', 'dra', 'doc', 'docx', 'word',
  'version', 'ver', 'modificado', 'modificada', 'ultimo', 'ultima',
]);

export function tokens(name) {
  return norm(name)
    .replace(/[^a-z0-9]+/g, ' ')
    .split(' ')
    .filter((t) => t && !IGNORE.has(t) && !/^\d+$/.test(t) && !/^v\d+$/.test(t));
}

// "Uriel Tinto (1)", "TINTO URIEL - copia" y "Uriel Tinto 2023" dan la misma clave.
export function nameKey(name) {
  return [...new Set(tokens(name))].sort().join(' ');
}

const LOWER_WORDS = new Set(['de', 'del', 'la', 'las', 'los', 'y', 'e', 'da', 'di', 'van', 'von']);

function titleCase(s) {
  return s
    .toLowerCase()
    .split(' ')
    .map((w, i) => (i > 0 && LOWER_WORDS.has(w) ? w : w.charAt(0).toUpperCase() + w.slice(1)))
    .join(' ');
}

// Nombre lindo a partir del nombre del archivo.
export function cleanName(fileName) {
  const base = String(fileName).replace(/^.*[\\/]/, '').replace(/\.(docx|txt)$/i, '').trim();
  let s = base
    .replace(/_/g, ' ')
    .replace(/\(\s*\d+\s*\)/g, ' ')
    .replace(/\b(copia|copy)\s+(de|of)\b/gi, ' ')
    .replace(/(^|[\s\-–—])(copia|copy)(?=$|[\s\-–—(])/gi, ' ')
    .replace(/^\s*ficha\s+(del?\s+)?(cliente\s+)?/i, ' ')
    .replace(/(^|\s)(final|nuevo|nueva|actualizad[oa])(?=$|\s)/gi, ' ')
    .replace(/\b\d{1,4}[-./]\d{1,2}([-./]\d{1,4})?\b/g, ' ')
    .replace(/\b(19|20)\d{2}\b/g, ' ')
    .replace(/(^|\s)v\d+(?=$|\s)/gi, ' ')
    .replace(/\s\d+\s*$/, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim()
    .replace(/^[\s\-–—,.;:]+|[\s\-–—,.;:]+$/g, '')
    .trim();
  if (!s) s = base;
  if (/[a-záéíóúñ]/i.test(s) && (s === s.toUpperCase() || s === s.toLowerCase())) s = titleCase(s);
  return s;
}

function levenshtein1(a, b) {
  // true si a y b difieren en como mucho una letra (cambio, agregado o borrado).
  if (a === b) return true;
  const la = a.length;
  const lb = b.length;
  if (Math.abs(la - lb) > 1) return false;
  let i = 0;
  let j = 0;
  let edits = 0;
  while (i < la && j < lb) {
    if (a[i] === b[j]) { i++; j++; continue; }
    if (++edits > 1) return false;
    if (la > lb) i++;
    else if (lb > la) j++;
    else { i++; j++; }
  }
  return edits + (la - i) + (lb - j) <= 1;
}

// ¿Dos claves distintas podrían ser el mismo cliente?
// - Una contiene a la otra ("uriel tinto" / "alejandro uriel tinto")
// - O difieren en una sola letra ("carlos fernandez" / "carlos fernandes")
export function similarKeys(a, b) {
  const ta = a.split(' ');
  const tb = b.split(' ');
  const [small, big] = ta.length <= tb.length ? [ta, tb] : [tb, ta];
  if (small.length >= 2 && big.length - small.length <= 2 && small.every((t) => big.includes(t))) {
    return true;
  }
  if (ta.length === tb.length && a.length >= 8 && levenshtein1(a, b)) return true;
  return false;
}

// Pares de claves parecidas, comparando solo las que comparten alguna palabra.
export function similarPairs(keys) {
  const byToken = new Map();
  keys.forEach((k, i) => {
    for (const t of new Set(k.split(' '))) {
      if (!byToken.has(t)) byToken.set(t, []);
      byToken.get(t).push(i);
    }
  });
  const seen = new Set();
  const pairs = [];
  for (const list of byToken.values()) {
    if (list.length > 400) continue; // palabra demasiado común, no ayuda
    for (let x = 0; x < list.length; x++) {
      for (let y = x + 1; y < list.length; y++) {
        const i = list[x];
        const j = list[y];
        const id = i < j ? `${i}|${j}` : `${j}|${i}`;
        if (seen.has(id)) continue;
        seen.add(id);
        if (similarKeys(keys[i], keys[j])) pairs.push([Math.min(i, j), Math.max(i, j)]);
      }
    }
  }
  return pairs;
}
