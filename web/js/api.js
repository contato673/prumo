async function check(r) {
  if (r.ok) return r.json();
  const e = await r.json().catch(() => ({}));
  throw new Error(e.error || `Falha interna (${r.status}).`);
}
export const api = (path, body = {}) =>
  fetch(`/api/${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then(check);
export const get = (path) => fetch(`/api/${path}`).then(check);
export const send = (path, bytes) => fetch(`/api/${path}`, { method: 'POST', body: bytes }).then(check);
