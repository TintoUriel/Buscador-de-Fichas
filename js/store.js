// Guarda las fichas: copia local (IndexedDB, cifrada) + sincronización con la rama "datos" de GitHub.
//
// Archivos en la rama "datos":
//   config.json        contraseñas (envueltas) y token cifrado — ver auth.js
//   fichas-XX.json     fichas visibles, cifradas con la clave común (D)
//   ocultas-XX.json    fichas ocultas, cifradas con la clave de admin (A)
// En fichas-XX.json una ficha oculta queda solo como "marca" {id, mod, oculto, stub} sin contenido,
// así los usuarios normales saben que no tienen que mostrarla pero no pueden leerla.

import { encryptJSON, decryptJSON } from './crypto.js';

export const SHARDS = 32;
const FICHAS_RE = /^fichas-\d\d\.json$/;
const OCULTAS_RE = /^ocultas-\d\d\.json$/;

export function shardOf(id) {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) % SHARDS;
}

const pad = (i) => String(i).padStart(2, '0');
const fichasFile = (i) => `fichas-${pad(i)}.json`;
const ocultasFile = (i) => `ocultas-${pad(i)}.json`;

export function newId() {
  const rnd = crypto.getRandomValues(new Uint8Array(6));
  return Date.now().toString(36) + '-' + Array.from(rnd, (b) => b.toString(36).padStart(2, '0')).join('');
}

export class KeyMismatchError extends Error {}

// ---------- IndexedDB mínimo ----------
class KV {
  constructor(name) {
    this.name = name;
    this.dbp = null;
  }

  db() {
    if (!this.dbp) {
      this.dbp = new Promise((resolve) => {
        try {
          const r = indexedDB.open(this.name, 1);
          r.onupgradeneeded = () => r.result.createObjectStore('kv');
          r.onsuccess = () => resolve(r.result);
          r.onerror = () => resolve(null);
        } catch {
          resolve(null);
        }
      });
    }
    return this.dbp;
  }

  async getAll() {
    const db = await this.db();
    if (!db) return {};
    return new Promise((resolve) => {
      const out = {};
      const req = db.transaction('kv').objectStore('kv').openCursor();
      req.onsuccess = () => {
        const c = req.result;
        if (c) { out[c.key] = c.value; c.continue(); } else resolve(out);
      };
      req.onerror = () => resolve(out);
    });
  }

  async set(entries) {
    const db = await this.db();
    if (!db) return;
    await new Promise((resolve) => {
      const tx = db.transaction('kv', 'readwrite');
      const st = tx.objectStore('kv');
      for (const [k, v] of Object.entries(entries)) {
        if (v === undefined) st.delete(k); else st.put(v, k);
      }
      tx.oncomplete = resolve;
      tx.onerror = resolve;
      tx.onabort = resolve;
    });
  }

  async destroy() {
    const db = await this.db();
    if (db) db.close();
    this.dbp = null;
    await new Promise((resolve) => {
      try {
        const r = indexedDB.deleteDatabase(this.name);
        r.onsuccess = r.onerror = r.onblocked = () => resolve();
      } catch {
        resolve();
      }
    });
  }
}

async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]);
    }
  });
  await Promise.all(workers);
  return out;
}

function stubOf(r) {
  return { id: r.id, mod: r.mod, oculto: true, stub: true };
}

function newer(incoming, cur) {
  if (!cur) return true;
  const a = incoming.mod || 0;
  const b = cur.mod || 0;
  if (a !== b) return a > b;
  return !!cur.stub && !incoming.stub; // misma versión: mejor la completa que la marca
}

export function storageName(owner, repo) {
  return `buscador-fichas:${owner}/${repo}`.toLowerCase();
}

// ---------- Store ----------
export class Store extends EventTarget {
  // keys: { d: CryptoKey, a: CryptoKey | null }
  constructor(gh, keys) {
    super();
    this.gh = gh;
    this.d = keys.d;
    this.a = keys.a || null;
    this.kv = new KV(storageName(gh.owner, gh.repo));
    this.records = new Map();
    this.remote = { head: null, tree: null, files: {} };
    this.cache = {}; // nombre de archivo -> { sha, text } (copia cifrada de lo que hay en GitHub)
    this.pending = new Map(); // id -> ficha con cambios todavía no subidos
    this.status = 'ok';
    this.error = null;
    this.lock = Promise.resolve();
    this.retryTimer = null;
    this.pushPromise = null;
  }

  get isAdmin() {
    return !!this.a;
  }

  exclusive(fn) {
    const run = this.lock.then(fn, fn);
    this.lock = run.catch(() => {});
    return run;
  }

  emit(type, detail) {
    this.dispatchEvent(new CustomEvent(type, { detail }));
  }

  setStatus(status, error = null) {
    this.status = status;
    this.error = error;
    this.emit('status');
  }

  // ----- lectura -----
  all() {
    return [...this.records.values()];
  }

  visible() {
    return this.all().filter((r) => !r.oculto);
  }

  hidden() {
    return this.all().filter((r) => r.oculto && !r.stub);
  }

  versionsOf(id) {
    return this.hidden()
      .filter((r) => r.dupDe === id)
      .sort((a, b) => (b.editado || 0) - (a.editado || 0));
  }

  get(id) {
    return this.records.get(id);
  }

  mergeRecords(list) {
    let changed = false;
    for (const r of list) {
      if (newer(r, this.records.get(r.id))) {
        this.records.set(r.id, r);
        const p = this.pending.get(r.id);
        if (p && (r.mod || 0) > (p.mod || 0)) this.pending.delete(r.id);
        changed = true;
      }
    }
    return changed;
  }

  // Admin: ¿hay archivos de ocultas en GitHub que todavía no se bajaron?
  missingHidden() {
    if (!this.a) return false;
    return Object.keys(this.remote.files).some((p) => OCULTAS_RE.test(p) && !this.cache[p]);
  }

  keyFor(path) {
    if (FICHAS_RE.test(path)) return this.d;
    if (OCULTAS_RE.test(path)) return this.a;
    return null;
  }

  // ----- copia local -----
  async loadLocal() {
    const all = await this.kv.getAll();
    if (all.meta) this.remote = all.meta;
    for (const [k, v] of Object.entries(all)) {
      if (!k.startsWith('shard:')) continue;
      const path = k.slice(6);
      const key = this.keyFor(path);
      if (!key) continue;
      try {
        this.mergeRecords(await decryptJSON(key, v.text));
        this.cache[path] = v;
      } catch {
        this.remote = { head: null, tree: null, files: {} }; // se vuelve a bajar todo
      }
    }
    if (all.pending) {
      try {
        const list = await decryptJSON(this.a || this.d, all.pending);
        this.mergeRecords(list);
        for (const r of list) if (this.records.get(r.id) === r) this.pending.set(r.id, r);
      } catch { /* pendientes de otra sesión (admin): se ignoran */ }
    }
    this.emit('change');
  }

  async pendingBlob() {
    return encryptJSON(this.a || this.d, [...this.pending.values()]);
  }

  // ----- bajar cambios -----
  pull() {
    return this.exclusive(() => this._pull());
  }

  async _pull(force = false) {
    const head = await this.gh.head();
    if (!head) throw new Error('No se encontró la rama de datos en GitHub.');
    if (head === this.remote.head && !force && !this.missingHidden()) return false;
    const { tree } = await this.gh.commitInfo(head);
    const files = await this.gh.listTree(tree);
    const changed = Object.keys(files).filter(
      (p) => this.keyFor(p) && (!this.cache[p] || this.cache[p].sha !== files[p])
    );
    const blobs = await mapLimit(changed, 6, async (p) => ({ p, text: await this.gh.blobText(files[p]) }));
    const put = {};
    let anyChange = false;
    for (const { p, text } of blobs) {
      let list;
      try {
        list = await decryptJSON(this.keyFor(p), text);
      } catch {
        throw new KeyMismatchError('No se pudieron leer los datos con esta clave');
      }
      if (this.mergeRecords(list)) anyChange = true;
      this.cache[p] = { sha: files[p], text };
      put['shard:' + p] = this.cache[p];
    }
    const configChanged =
      !!this.remote.files['config.json'] && files['config.json'] !== this.remote.files['config.json'];
    this.remote = { head, tree, files };
    put.meta = this.remote;
    await this.kv.set(put);
    if (anyChange) this.emit('change');
    if (configChanged) this.emit('config');
    return true;
  }

  // ----- guardar -----
  save(rec) {
    return this.saveMany([rec]);
  }

  async saveMany(list) {
    const now = Date.now();
    for (const rec of list) {
      rec.mod = now;
      delete rec.stub;
      this.records.set(rec.id, rec);
      this.pending.set(rec.id, rec);
    }
    await this.kv.set({ pending: await this.pendingBlob() });
    this.emit('change');
    this.setStatus('saving');
    return this.push();
  }

  scheduleRetry() {
    clearTimeout(this.retryTimer);
    this.retryTimer = setTimeout(() => this.sync(), 20000);
  }

  handleError(e) {
    if (e instanceof KeyMismatchError) { this.emit('locked'); return; }
    if (e.status === 401) { this.setStatus('token', e); this.emit('token'); return; }
    this.setStatus(e.offline ? 'offline' : 'error', e);
    this.scheduleRetry();
  }

  // Sube lo pendiente. Nunca lanza error: devuelve true/false y deja el estado en this.status.
  push() {
    if (this.pushPromise) return this.pushPromise;
    if (!this.pending.size) return Promise.resolve(true);
    this.setStatus('saving');
    this.pushPromise = this.exclusive(() => this._pushAll())
      .then(() => { this.setStatus('ok'); return true; })
      .catch((e) => { this.handleError(e); return false; })
      .finally(() => { this.pushPromise = null; });
    return this.pushPromise;
  }

  async buildShardFiles(indexes) {
    const files = {};
    for (const i of indexes) {
      const inShard = this.all().filter((r) => shardOf(r.id) === i);
      files[fichasFile(i)] = JSON.stringify(
        await encryptJSON(this.d, inShard.map((r) => (r.oculto ? stubOf(r) : r)))
      );
      const oc = ocultasFile(i);
      // Solo se reescribe un archivo de ocultas si ya se bajó (si no, se perderían las que tiene).
      if (this.a && (this.cache[oc] || !this.remote.files[oc])) {
        const hid = inShard.filter((r) => r.oculto && !r.stub);
        if (hid.length || this.remote.files[oc]) {
          files[oc] = JSON.stringify(await encryptJSON(this.a, hid));
        }
      }
    }
    return files;
  }

  async _pushAll() {
    let conflicts = 0;
    while (this.pending.size) {
      if (!this.remote.head || this.missingHidden()) await this._pull();
      const snapshot = new Map(this.pending);
      const files = await this.buildShardFiles(new Set([...snapshot.keys()].map(shardOf)));
      const message = snapshot.size === 1 ? 'Guardar ficha' : `Guardar ${snapshot.size} fichas`;
      let res;
      try {
        res = await this.gh.commitFiles({
          parent: this.remote.head, baseTree: this.remote.tree, files, message,
        });
      } catch (e) {
        if ((e.status === 422 || e.status === 409) && conflicts++ < 6) {
          await this._pull();
          continue;
        }
        throw e;
      }
      this.applyCommit(res, files);
      for (const [id, r] of snapshot) if (this.pending.get(id) === r) this.pending.delete(id);
      const put = { meta: this.remote, pending: await this.pendingBlob() };
      for (const p of Object.keys(files)) put['shard:' + p] = this.cache[p];
      await this.kv.set(put);
    }
  }

  applyCommit(res, files) {
    for (const [p, text] of Object.entries(files)) {
      this.cache[p] = { sha: res.shas[p] || null, text };
    }
    this.remote = { head: res.head, tree: res.tree, files: { ...this.remote.files, ...res.shas } };
  }

  // Bajar y subir: al abrir la app, al volver a la pestaña y cada tanto.
  async sync() {
    clearTimeout(this.retryTimer);
    try {
      await this.pull();
      if (this.pending.size) return this.push();
      this.setStatus('ok');
      return true;
    } catch (e) {
      this.handleError(e);
      return false;
    }
  }

  // Pasar a modo admin sin recargar: baja las fichas ocultas.
  async enableAdmin(aKey) {
    this.a = aKey;
    await this.exclusive(() => this._pull(true));
    this.emit('change');
  }

  // Sube solo config.json (contraseñas o token nuevos).
  writeConfig(configText) {
    return this.exclusive(async () => {
      let conflicts = 0;
      for (;;) {
        if (!this.remote.head) await this._pull();
        try {
          const res = await this.gh.commitFiles({
            parent: this.remote.head, baseTree: this.remote.tree,
            files: { 'config.json': configText }, message: 'Actualizar configuración',
          });
          this.applyCommit(res, {});
          await this.kv.set({ meta: this.remote });
          return;
        } catch (e) {
          if ((e.status === 422 || e.status === 409) && conflicts++ < 6) { await this._pull(); continue; }
          throw e;
        }
      }
    });
  }

  // Al salir del modo admin: borra de este equipo la copia de las fichas ocultas.
  async forgetAdminData() {
    const put = { pending: undefined };
    for (const p of Object.keys(this.cache)) if (OCULTAS_RE.test(p)) put['shard:' + p] = undefined;
    await this.kv.set(put);
  }

  async destroyLocal() {
    clearTimeout(this.retryTimer);
    await this.kv.destroy();
  }
}
