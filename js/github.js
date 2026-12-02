// Cliente mínimo de la API de GitHub. Los datos viven en la rama "datos" del mismo repo.

import { b64ToUtf8 } from './crypto.js';

const API = 'https://api.github.com';
export const DATA_BRANCH = 'datos';

// Repo por defecto si la app no se abre desde <usuario>.github.io/<repo>/
const DEFAULT_OWNER = 'TintoUriel';
const DEFAULT_REPO = 'Buscador-de-Fichas';

export function detectRepo() {
  const host = location.hostname.toLowerCase();
  if (host.endsWith('.github.io')) {
    const owner = host.slice(0, -'.github.io'.length);
    const first = location.pathname.split('/').filter(Boolean)[0];
    if (owner && first) return { owner, repo: first };
  }
  return { owner: DEFAULT_OWNER, repo: DEFAULT_REPO };
}

export class GitHubError extends Error {
  constructor(message, status, data) {
    super(message);
    this.status = status;
    this.data = data;
    this.offline = status === 0;
  }
}

async function call(url, { method = 'GET', token, body, accept } = {}) {
  const headers = { Accept: accept || 'application/vnd.github+json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  let res;
  try {
    res = await fetch(url, {
      method,
      headers,
      cache: 'no-store',
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch (e) {
    throw new GitHubError('Sin conexión', 0);
  }
  if (!res.ok) {
    let data = null;
    try { data = await res.json(); } catch { /* sin cuerpo */ }
    throw new GitHubError((data && data.message) || `Error ${res.status}`, res.status, data);
  }
  if (res.status === 204) return null;
  if (accept && accept.includes('raw')) return res.text();
  return res.json();
}

// Lee config.json sin token (funciona si el repo es público).
export async function fetchPublicConfig({ owner, repo }) {
  const url = `${API}/repos/${owner}/${repo}/contents/config.json?ref=${DATA_BRANCH}`;
  try {
    const text = await call(url, { accept: 'application/vnd.github.raw+json' });
    return JSON.parse(text);
  } catch (e) {
    if (e.status === 404) return null;
    throw e;
  }
}

export class GitHub {
  constructor({ owner, repo }, token) {
    this.owner = owner;
    this.repo = repo;
    this.token = token;
  }

  req(method, path, body) {
    return call(`${API}/repos/${this.owner}/${this.repo}${path}`, { method, token: this.token, body });
  }

  repoInfo() {
    return this.req('GET', '');
  }

  // Devuelve el sha del último commit de la rama de datos, o null si la rama no existe.
  async head() {
    try {
      const ref = await this.req('GET', `/git/ref/heads/${DATA_BRANCH}`);
      return ref.object.sha;
    } catch (e) {
      if (e.status === 404 || e.status === 409) return null;
      throw e;
    }
  }

  async commitInfo(sha) {
    const c = await this.req('GET', `/git/commits/${sha}`);
    return { tree: c.tree.sha };
  }

  async listTree(treeSha) {
    const t = await this.req('GET', `/git/trees/${treeSha}`);
    const files = {};
    for (const e of t.tree) if (e.type === 'blob') files[e.path] = e.sha;
    return files;
  }

  async blobText(sha) {
    const b = await this.req('GET', `/git/blobs/${sha}`);
    return b64ToUtf8(b.content);
  }

  async configWithToken() {
    try {
      const f = await this.req('GET', `/contents/config.json?ref=${DATA_BRANCH}`);
      return JSON.parse(b64ToUtf8(f.content));
    } catch (e) {
      if (e.status === 404) return null;
      throw e;
    }
  }

  // Crea un commit con los archivos dados sobre `parent` (o una rama nueva si parent es null).
  // Si alguien guardó algo en el medio, falla con status 422 y hay que reintentar.
  async commitFiles({ parent, baseTree, files, message }) {
    const tree = Object.entries(files).map(([path, content]) => ({
      path, mode: '100644', type: 'blob', content,
    }));
    const body = { tree };
    if (baseTree) body.base_tree = baseTree;
    const t = await this.req('POST', '/git/trees', body);
    const c = await this.req('POST', '/git/commits', {
      message, tree: t.sha, parents: parent ? [parent] : [],
    });
    if (parent) {
      await this.req('PATCH', `/git/refs/heads/${DATA_BRANCH}`, { sha: c.sha, force: false });
    } else {
      await this.req('POST', '/git/refs', { ref: `refs/heads/${DATA_BRANCH}`, sha: c.sha });
    }
    const shas = {};
    for (const e of t.tree || []) if (e.type === 'blob') shas[e.path] = e.sha;
    return { head: c.sha, tree: t.sha, shas };
  }
}
