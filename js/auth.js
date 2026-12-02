// Contraseñas y sesión.
//
// config.json (público, pero todo cifrado):
//   user.wrap  = cifrado con la contraseña normal  -> { d }
//   admin.wrap = cifrado con la contraseña de admin -> { d, a }
//   token      = cifrado con la clave común D       -> { token }
// D cifra las fichas visibles; A cifra las ocultas (solo admin).

import {
  deriveKey, exportKey, importKey, encryptJSON, decryptJSON, randomB64, KDF_ITERATIONS,
} from './crypto.js';

export async function createConfig({ userPass, adminPass, token }) {
  const iter = KDF_ITERATIONS;
  const d = randomB64(32);
  const a = randomB64(32);
  const userSalt = randomB64(16);
  const adminSalt = randomB64(16);
  const [ku, ka, dKey] = await Promise.all([
    deriveKey(userPass, userSalt, iter),
    deriveKey(adminPass, adminSalt, iter),
    importKey(d),
  ]);
  const config = {
    v: 2,
    iter,
    user: { salt: userSalt, wrap: await encryptJSON(ku, { d }) },
    admin: { salt: adminSalt, wrap: await encryptJSON(ka, { d, a }) },
    token: await encryptJSON(dKey, { token }),
  };
  return { config, adminPk: await exportKey(ka) };
}

export async function checkRole(config, role, password) {
  const key = await deriveKey(password, config[role].salt, config.iter);
  try {
    await decryptJSON(key, config[role].wrap);
    return { role, pk: await exportKey(key) };
  } catch {
    return null;
  }
}

// Prueba la contraseña contra las dos (en paralelo). Devuelve {role, pk} o null.
export async function checkPassword(config, password) {
  const [admin, user] = await Promise.all([
    checkRole(config, 'admin', password),
    checkRole(config, 'user', password),
  ]);
  return admin || user;
}

// Con la clave guardada en el dispositivo abre las claves de datos y el token.
export async function unlock(config, role, pk) {
  const wrapKey = await importKey(pk);
  const s = await decryptJSON(wrapKey, config[role].wrap); // lanza si la contraseña cambió
  const d = await importKey(s.d);
  const a = s.a ? await importKey(s.a) : null;
  const { token } = await decryptJSON(d, config.token);
  return { role, d, a, dRaw: s.d, aRaw: s.a || null, token };
}

export async function withNewPassword(config, role, password, secrets) {
  const salt = randomB64(16);
  const key = await deriveKey(password, salt, config.iter);
  const payload = role === 'admin' ? { d: secrets.dRaw, a: secrets.aRaw } : { d: secrets.dRaw };
  return {
    config: { ...config, [role]: { salt, wrap: await encryptJSON(key, payload) } },
    pk: await exportKey(key),
  };
}

export async function withNewToken(config, dKey, token) {
  return { ...config, token: await encryptJSON(dKey, { token }) };
}

// ---------- sesión guardada en este dispositivo ----------
const SESSION = 'buscador-fichas.sesion';
const CONFIG = 'buscador-fichas.config';

function safeGet(k) {
  try { return localStorage.getItem(k); } catch { return null; }
}

function safeSet(k, v) {
  try {
    if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v);
  } catch { /* modo privado */ }
}

export function loadSession(repoId) {
  try {
    const s = JSON.parse(safeGet(SESSION));
    const c = JSON.parse(safeGet(CONFIG));
    if (s && c && s.repo === repoId) return { session: s, config: c };
  } catch { /* nada */ }
  return null;
}

export function saveSession(repoId, session, config) {
  safeSet(SESSION, JSON.stringify({ ...session, repo: repoId }));
  safeSet(CONFIG, JSON.stringify(config));
}

export function saveConfigLocal(config) {
  safeSet(CONFIG, JSON.stringify(config));
}

export function clearSession() {
  safeSet(SESSION, null);
  safeSet(CONFIG, null);
}
