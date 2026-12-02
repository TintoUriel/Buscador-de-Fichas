// Leer Word (.docx) a texto y armar Word desde texto. Usa JSZip (vendor/jszip.min.js).

let jszipPromise = null;

export function loadJSZip() {
  if (window.JSZip) return Promise.resolve(window.JSZip);
  if (!jszipPromise) {
    jszipPromise = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = new URL('../vendor/jszip.min.js', import.meta.url).href;
      s.onload = () => resolve(window.JSZip);
      s.onerror = () => { jszipPromise = null; reject(new Error('No se pudo cargar el lector de zip')); };
      document.head.appendChild(s);
    });
  }
  return jszipPromise;
}

// ---------- nombres de archivo dentro del zip ----------
// Windows guarda los nombres con acentos en CP850 (sin marcarlos como UTF-8).
const CP850 =
  'ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜø£Ø×ƒáíóúñÑªº¿®¬½¼¡«»░▒▓│┤ÁÂÀ©╣║╗╝¢¥┐└┴┬├─┼ãÃ╚╔╩╦╠═╬¤ðÐÊËÈıÍÎÏ┘┌█▄¦Ì▀ÓßÔÒõÕµþÞÚÛÙýÝ¯´­±‗¾¶§÷¸°¨·¹³²■ ';

function decodeFileName(bytes) {
  const arr = bytes instanceof Uint8Array ? bytes : Uint8Array.from(bytes);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(arr);
  } catch {
    let s = '';
    for (const b of arr) s += b < 128 ? String.fromCharCode(b) : CP850[b - 128];
    return s;
  }
}

// ---------- .docx -> texto ----------
const W_NS = new Set([
  'http://schemas.openxmlformats.org/wordprocessingml/2006/main',
  'http://purl.oclc.org/ooxml/wordprocessingml/main',
]);
const MC_NS = 'http://schemas.openxmlformats.org/markup-compatibility/2006';

const isW = (el) => W_NS.has(el.namespaceURI);
const kids = (el) => Array.from(el.children || []);
const kid = (el, name) => kids(el).find((c) => isW(c) && c.localName === name);

function blocks(node, out) {
  for (const el of kids(node)) {
    if (el.namespaceURI === MC_NS) {
      if (el.localName === 'AlternateContent') {
        const choice = kids(el).find((c) => c.localName === 'Choice') || kids(el).find((c) => c.localName === 'Fallback');
        if (choice) blocks(choice, out);
      }
      continue;
    }
    if (!isW(el)) continue;
    switch (el.localName) {
      case 'p': paragraph(el, out); break;
      case 'tbl': table(el, out); break;
      case 'sdt': { const c = kid(el, 'sdtContent'); if (c) blocks(c, out); break; }
      case 'customXml': case 'ins': case 'smartTag': blocks(el, out); break;
      default: break;
    }
  }
}

function paragraph(p, out) {
  let text = '';
  const extra = [];
  const walk = (node) => {
    for (const el of kids(node)) {
      if (el.namespaceURI === MC_NS) {
        if (el.localName === 'AlternateContent') {
          const choice = kids(el).find((c) => c.localName === 'Choice');
          if (choice) walk(choice);
        }
        continue;
      }
      if (!isW(el)) { walk(el); continue; }
      switch (el.localName) {
        case 't': text += el.textContent; break;
        case 'tab': text += '\t'; break;
        case 'br': case 'cr': text += '\n'; break;
        case 'noBreakHyphen': text += '-'; break;
        case 'txbxContent': blocks(el, extra); break;
        case 'pPr': case 'rPr': case 'del': case 'delText': case 'instrText':
        case 'fldData': case 'moveFrom': break;
        default: walk(el);
      }
    }
  };
  walk(p);
  const pPr = kid(p, 'pPr');
  if (pPr && text.trim()) {
    const style = kid(pPr, 'pStyle');
    const styleName = style ? style.getAttributeNS(style.namespaceURI, 'val') || style.getAttribute('w:val') || '' : '';
    if (kid(pPr, 'numPr') || /list|lista|vi[ñn]eta|bullet/i.test(styleName)) text = '• ' + text;
  }
  out.push(text);
  out.push(...extra);
}

function table(tbl, out) {
  for (const tr of kids(tbl).filter((c) => isW(c) && c.localName === 'tr')) {
    const cells = [];
    for (const tc of kids(tr).filter((c) => isW(c) && (c.localName === 'tc' || c.localName === 'sdt'))) {
      const inner = tc.localName === 'sdt' ? (kid(tc, 'sdtContent') && kid(kid(tc, 'sdtContent'), 'tc')) : tc;
      if (!inner) continue;
      const sub = [];
      blocks(inner, sub);
      const t = sub.map((s) => s.trim()).filter(Boolean).join(' / ');
      if (t) cells.push(t);
    }
    if (!cells.length) continue;
    let line = cells[0];
    for (const c of cells.slice(1)) line += (/[:：]$/.test(line) ? ' ' : ' | ') + c;
    out.push(line);
  }
  out.push('');
}

export function cleanText(s) {
  return String(s)
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((l) => l.replace(/[  ]+$/g, ''))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function docxXmlToText(xml) {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length) throw new Error('XML inválido');
  const body = Array.from(doc.getElementsByTagName('*')).find((e) => isW(e) && e.localName === 'body');
  if (!body) return '';
  const out = [];
  blocks(body, out);
  return cleanText(out.join('\n'));
}

async function readDocx(JSZip, bytes) {
  const z = await JSZip.loadAsync(bytes);
  const docFile = z.file('word/document.xml');
  if (!docFile) throw new Error('No parece un Word válido');
  const texto = docxXmlToText(await docFile.async('string'));
  let modificado = null;
  const core = z.file('docProps/core.xml');
  if (core) {
    const m = /<dcterms:modified[^>]*>([^<]+)</.exec(await core.async('string'));
    if (m) {
      const t = Date.parse(m[1].trim());
      // Word a veces pone fechas basura (1601, 1980...): se ignoran.
      if (!Number.isNaN(t) && t > Date.UTC(1990, 0, 1)) modificado = t;
    }
  }
  return { texto, modificado };
}

// Lee los archivos elegidos (zip o docx sueltos) y devuelve las fichas encontradas.
// onProgress(hechos, total)
export async function readFiles(fileList, onProgress = () => {}) {
  const JSZip = await loadJSZip();
  const entries = []; // { nombreArchivo, fechaArchivo, getBytes, ext }
  const problemas = [];

  for (const file of fileList) {
    const lower = file.name.toLowerCase();
    if (lower.endsWith('.zip')) {
      let zip;
      try {
        zip = await JSZip.loadAsync(file, { decodeFileName });
      } catch {
        problemas.push({ archivo: file.name, motivo: 'No se pudo abrir el zip' });
        continue;
      }
      zip.forEach((path, entry) => {
        if (entry.dir) return;
        entries.push({
          nombreArchivo: path,
          fechaArchivo: entry.date ? entry.date.getTime() : null,
          getBytes: () => entry.async('uint8array'),
          getText: () => entry.async('string'),
        });
      });
    } else {
      entries.push({
        nombreArchivo: file.name,
        fechaArchivo: file.lastModified || null,
        getBytes: async () => new Uint8Array(await file.arrayBuffer()),
        getText: () => file.text(),
      });
    }
  }

  const fichas = [];
  let done = 0;
  const total = entries.length;
  for (const e of entries) {
    const base = e.nombreArchivo.split('/').pop();
    const lower = base.toLowerCase();
    const skip = e.nombreArchivo.startsWith('__MACOSX/') || base.startsWith('~$') || base.startsWith('._') ||
      base.startsWith('.') || lower === 'thumbs.db' || lower === 'desktop.ini';
    if (!skip) {
      try {
        if (lower.endsWith('.docx')) {
          const { texto, modificado } = await readDocx(JSZip, await e.getBytes());
          fichas.push({ archivo: e.nombreArchivo, texto, fecha: modificado || e.fechaArchivo || Date.now() });
        } else if (lower.endsWith('.txt')) {
          fichas.push({ archivo: e.nombreArchivo, texto: cleanText(await e.getText()), fecha: e.fechaArchivo || Date.now() });
        } else if (lower.endsWith('.doc')) {
          problemas.push({ archivo: e.nombreArchivo, motivo: 'Word viejo (.doc): abrilo y guardalo como .docx' });
        } else {
          problemas.push({ archivo: e.nombreArchivo, motivo: 'No es un Word' });
        }
      } catch (err) {
        problemas.push({ archivo: e.nombreArchivo, motivo: 'No se pudo leer' });
      }
    }
    done++;
    if (done % 5 === 0 || done === total) {
      onProgress(done, total);
      await new Promise((r) => setTimeout(r, 0));
    }
  }
  return { fichas, problemas };
}

// ---------- texto -> .docx ----------
const xmlEsc = (s) => s
  .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const CONTENT_TYPES = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
  '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
  '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
  '<Default Extension="xml" ContentType="application/xml"/>' +
  '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
  '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>' +
  '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>' +
  '</Types>';

const ROOT_RELS = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
  '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
  '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>' +
  '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>' +
  '</Relationships>';

const DOC_RELS = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
  '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
  '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' +
  '</Relationships>';

const STYLES = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
  '<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
  '<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:eastAsia="Calibri" w:cs="Calibri"/>' +
  '<w:sz w:val="22"/><w:szCs w:val="22"/><w:lang w:val="es-AR"/></w:rPr></w:rPrDefault>' +
  '<w:pPrDefault><w:pPr><w:spacing w:after="60" w:line="264" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>' +
  '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>' +
  '</w:styles>';

function documentXml(texto) {
  const paras = String(texto || '').replace(/\r\n?/g, '\n').split('\n').map((line) => {
    if (!line) return '<w:p/>';
    const runs = line.split('\t').map((seg) => seg ? `<w:r><w:t xml:space="preserve">${xmlEsc(seg)}</w:t></w:r>` : '');
    return `<w:p>${runs.join('<w:r><w:tab/></w:r>')}</w:p>`;
  }).join('');
  return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
    '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' +
    paras +
    '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1417" w:right="1417" w:bottom="1417" w:left="1417" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr>' +
    '</w:body></w:document>';
}

function coreXml(nombre, fecha) {
  const iso = new Date(fecha).toISOString().replace(/\.\d{3}Z$/, 'Z');
  return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
    '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" ' +
    'xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" ' +
    'xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">' +
    `<dc:title>${xmlEsc(nombre)}</dc:title>` +
    `<dcterms:created xsi:type="dcterms:W3CDTF">${iso}</dcterms:created>` +
    `<dcterms:modified xsi:type="dcterms:W3CDTF">${iso}</dcterms:modified>` +
    '</cp:coreProperties>';
}

export async function buildDocx(JSZip, { nombre, texto, editado }) {
  const fecha = editado || Date.now();
  const date = new Date(fecha);
  const z = new JSZip();
  z.file('[Content_Types].xml', CONTENT_TYPES, { date });
  z.file('_rels/.rels', ROOT_RELS, { date });
  z.file('word/_rels/document.xml.rels', DOC_RELS, { date });
  z.file('word/styles.xml', STYLES, { date });
  z.file('word/document.xml', documentXml(texto), { date });
  z.file('docProps/core.xml', coreXml(nombre, fecha), { date });
  return z.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}

export function safeFileName(name) {
  const s = String(name || 'Sin nombre')
    .replace(/[\\/:*?"<>|\u0000-\u001F]/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim()
    .replace(/[. ]+$/, '');
  return (s || 'Sin nombre').slice(0, 120);
}

// Un solo .zip con un Word por cliente.
export async function exportZip(fichas, onProgress = () => {}) {
  const JSZip = await loadJSZip();
  const out = new JSZip();
  const used = new Map();
  let done = 0;
  for (const f of fichas) {
    const base = safeFileName(f.nombre);
    const key = base.toLowerCase();
    const n = (used.get(key) || 0) + 1;
    used.set(key, n);
    const name = n === 1 ? `${base}.docx` : `${base} (${n}).docx`;
    const bytes = await buildDocx(JSZip, f);
    out.file(name, bytes, { date: new Date(f.editado || Date.now()) });
    done++;
    if (done % 10 === 0 || done === fichas.length) {
      onProgress(done, fichas.length);
      await new Promise((r) => setTimeout(r, 0));
    }
  }
  return out.generateAsync({ type: 'blob', compression: 'STORE', mimeType: 'application/zip' });
}
