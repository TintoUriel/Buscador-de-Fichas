// Cifrado de todo lo que se guarda: AES-GCM 256 con una clave derivada de la contraseña (PBKDF2).

const enc = new TextEncoder();
const dec = new TextDecoder();

export function toB64(bytes) {
  let s = '';
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    s += String.fromCharCode.apply(null, bytes.subarray(i, i + CHUNK));
  }
  return btoa(s);
}

export function fromB64(str) {
  const s = atob(String(str).replace(/\s+/g, ''));
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

export function utf8ToB64(text) {
  return toB64(enc.encode(text));
}

export function b64ToUtf8(b64) {
  return dec.decode(fromB64(b64));
}

export function randomB64(n) {
  return toB64(crypto.getRandomValues(new Uint8Array(n)));
}

export const KDF_ITERATIONS = 600000;

export async function deriveKey(password, saltB64, iterations = KDF_ITERATIONS) {
  const base = await crypto.subtle.importKey(
    'raw', enc.encode(String(password).normalize('NFC')), 'PBKDF2', false, ['deriveKey']
  );
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt: fromB64(saltB64), iterations },
    base,
    { name: 'AES-GCM', length: 256 },
    true,
    ['encrypt', 'decrypt']
  );
}

export async function exportKey(key) {
  return toB64(new Uint8Array(await crypto.subtle.exportKey('raw', key)));
}

export async function importKey(b64) {
  return crypto.subtle.importKey('raw', fromB64(b64), { name: 'AES-GCM' }, true, ['encrypt', 'decrypt']);
}

async function pipe(bytes, transform) {
  const stream = new Blob([bytes]).stream().pipeThrough(transform);
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

const canZip = typeof CompressionStream !== 'undefined' && typeof DecompressionStream !== 'undefined';

// Devuelve un sobre {v, z, iv, ct} listo para guardar como JSON.
export async function encryptJSON(key, value) {
  let data = enc.encode(JSON.stringify(value));
  let z = 0;
  if (canZip) {
    data = await pipe(data, new CompressionStream('gzip'));
    z = 1;
  }
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, data));
  return { v: 1, z, iv: toB64(iv), ct: toB64(ct) };
}

// Lanza un error si la clave no es la correcta.
export async function decryptJSON(key, envelope) {
  const o = typeof envelope === 'string' ? JSON.parse(envelope) : envelope;
  let data = new Uint8Array(
    await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64(o.iv) }, key, fromB64(o.ct))
  );
  if (o.z) data = await pipe(data, new DecompressionStream('gzip'));
  return JSON.parse(dec.decode(data));
}
