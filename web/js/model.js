// Projeto, timeline, keyframes e desfazer. Sem tela e sem vídeo: dá para testar sozinho.

import { FX } from './fx-list.js';

export const uid = () => Math.random().toString(36).slice(2, 10);

export const PROPS = {
  pos: { label: 'Posição', def: [0, 0, 0] },
  rot: { label: 'Rotação', def: [0, 0, 0] },
  scale: { label: 'Tamanho', def: [1] },
  opacity: { label: 'Opacidade', def: [1] },
};
export const AMOUNT = { label: 'Quantidade', def: [1] };   // só nos efeitos 3D
export const isFx3d = (o) => o.model.startsWith('efeito:');
export const isMask = (o) => o.model === 'mascara';

export function newProject() {
  return {
    version: 1, name: 'Sem título', width: 0, height: 0, fps: 0,
    media: [], clips: [], objects: [],
    light: { az: 40, el: 50, power: 2.4, ambient: 0.7, shadow: 0.5 },
  };
}

export class Model {
  constructor() {
    this.project = newProject();
    this.tracks = new Map();   // rastreamentos ficam fora do histórico: são grandes
    this.undoStack = [];
    this.redoStack = [];
    this.saved = JSON.stringify(this.project);
    this.last = this.saved;
    this.onchange = () => {};
  }

  // Chame depois de cada alteração completa feita pela pessoa.
  commit() {
    const s = JSON.stringify(this.project);
    if (s === this.last) return;
    this.undoStack.push(this.last);
    if (this.undoStack.length > 200) this.undoStack.shift();
    this.redoStack.length = 0;
    this.last = s;
    this.onchange();
  }
  #restore(from, to) {
    if (!from.length) return false;
    to.push(this.last);
    this.last = from.pop();
    this.project = JSON.parse(this.last);
    this.onchange();
    return true;
  }
  undo() { return this.#restore(this.undoStack, this.redoStack); }
  redo() { return this.#restore(this.redoStack, this.undoStack); }

  serialize() {
    const used = {};
    for (const m of this.project.media) if (m.track && this.tracks.has(m.track)) used[m.track] = this.tracks.get(m.track);
    return JSON.stringify({ ...this.project, tracks: used });
  }
  load(data) {
    const { tracks, ...p } = data;
    this.project = { ...newProject(), ...p };
    this.tracks = new Map(Object.entries(tracks || {}));
    this.undoStack = [];
    this.redoStack = [];
    this.last = this.saved = JSON.stringify(this.project);
  }
  get dirty() { return this.last !== this.saved; }
  markSaved() { this.saved = this.last; }

  media(id) { return this.project.media.find((m) => m.id === id); }
  clip(id) { return this.project.clips.find((c) => c.id === id); }
  object(id) { return this.project.objects.find((o) => o.id === id); }
  trackOf(mediaId) { return this.tracks.get(this.media(mediaId)?.track) || null; }

  // ---------------------------------------------------------------- timeline
  get duration() { return this.project.clips.reduce((s, c) => s + c.out - c.in, 0); }

  layout() {
    let t = 0;
    return this.project.clips.map((clip) => {
      const e = { clip, start: t, end: t + clip.out - clip.in };
      t = e.end;
      return e;
    });
  }
  at(T) {
    const l = this.layout();
    if (!l.length) return null;
    const e = l.find((x) => T < x.end - 1e-6) || l[l.length - 1];
    return { ...e, src: Math.min(e.clip.out - 1e-4, Math.max(e.clip.in, e.clip.in + T - e.start)) };
  }
  frame() { return 1 / (this.project.fps || 30); }
  snap(T) { return Math.round(T / this.frame()) * this.frame(); }

  addClip(media) {
    const p = this.project;
    if (!p.width) {
      p.width = media.width - (media.width % 2);
      p.height = media.height - (media.height % 2);
      p.fps = media.fps;
    }
    const c = { id: uid(), media: media.id, in: 0, out: media.duration, vol: 1 };
    p.clips.push(c);
    return c;
  }
  split(T) {
    const e = this.at(T);
    if (!e) return null;
    const cut = e.clip.in + this.snap(T) - e.start;
    const min = this.frame() * 0.9;
    if (cut - e.clip.in < min || e.clip.out - cut < min) return null;
    const right = { ...JSON.parse(JSON.stringify(e.clip)), id: uid(), in: cut };
    e.clip.out = cut;
    this.project.clips.splice(this.project.clips.indexOf(e.clip) + 1, 0, right);
    return right;
  }
  trim(clip, edge, src) {
    const m = this.media(clip.media), f = this.frame();
    if (edge === 'in') clip.in = Math.max(0, Math.min(src, clip.out - f));
    else clip.out = Math.min(m.duration, Math.max(src, clip.in + f));
  }
  moveClip(id, index) {
    const c = this.project.clips, i = c.findIndex((x) => x.id === id);
    const [x] = c.splice(i, 1);
    c.splice(index > i ? index - 1 : index, 0, x);
  }
  removeClip(id) { this.project.clips = this.project.clips.filter((c) => c.id !== id); }

  // ---------------------------------------------------------------- objetos
  // O tempo dos keyframes é o do vídeo de origem: cortar ou mover clipes não desmancha a animação.
  addObject(name, model, media, pos = [0, 0, 0]) {
    const o = { id: uid(), name, model, media, on: true, props: {}, keys: {} };
    for (const k in PROPS) { o.props[k] = [...PROPS[k].def]; o.keys[k] = []; }
    o.props.pos = [...pos];
    this.project.objects.push(o);
    return o;
  }
  // Efeito 3D: objeto comum com "quantidade" e ajustes próprios.
  addEffect(name, type, media, pos, extra) {
    const o = this.addObject(name, `efeito:${type}`, media, pos);
    o.props.amount = [1];
    o.keys.amount = [];
    o.fx = { speed: 1, size: 1, ...extra };
    return o;
  }
  // Máscara: contorno preso na cena. Cada keyframe guarda [câmera xyz, ponto xyz, ponto xyz...] no mundo.
  addMask(name, media, t, v) {
    const o = { id: uid(), name, model: 'mascara', media, on: true, push: 1, props: { shape: [...v] }, keys: { shape: [{ t, v: [...v], e: 'linear' }] } };
    this.project.objects.push(o);
    return o;
  }
  // Efeito na imagem: vive dentro do clipe e usa os mesmos keyframes dos objetos.
  addFx(clip, type) {
    const e = { id: uid(), type, on: true, props: {}, keys: {} }, P = FX[type].params;
    for (const k in P) { e.props[k] = [P[k].def]; e.keys[k] = []; }
    (clip.fx ??= []).push(e);
    return e;
  }

  removeObject(id) { this.project.objects = this.project.objects.filter((o) => o.id !== id); }

  value(o, prop, t) {
    const k = o.keys[prop];
    if (!k.length) return o.props[prop];
    if (t <= k[0].t) return k[0].v;
    for (let i = 0; i < k.length - 1; i++) {
      const a = k[i], b = k[i + 1];
      if (t >= b.t) continue;
      let u = (t - a.t) / (b.t - a.t);
      if (a.e === 'hold') u = 0;
      else if (a.e !== 'linear') u = u * u * (3 - 2 * u);
      return a.v.map((x, n) => x + (b.v[n] - x) * u);
    }
    return k[k.length - 1].v;
  }
  keyAt(o, prop, t) { return o.keys[prop].find((k) => Math.abs(k.t - t) < this.frame() * 0.5); }

  // Com keyframes na propriedade, mexer nela grava um keyframe no instante atual.
  set(o, prop, v, t) {
    if (!o.keys[prop].length) { o.props[prop] = [...v]; return; }
    const k = this.keyAt(o, prop, t);
    if (k) k.v = [...v];
    else this.addKey(o, prop, t, v);
  }
  addKey(o, prop, t, v = this.value(o, prop, t)) {
    const old = this.keyAt(o, prop, t);
    if (old) { old.v = [...v]; return old; }
    const k = { t, v: [...v], e: 'smooth' };
    o.keys[prop].push(k);
    o.keys[prop].sort((a, b) => a.t - b.t);
    return k;
  }
  removeKey(o, prop, k) {
    o.keys[prop] = o.keys[prop].filter((x) => x !== k);
    if (!o.keys[prop].length) o.props[prop] = [...k.v];
  }
  keyTimes(o) {
    const s = [];
    for (const p in o.keys) for (const k of o.keys[p]) if (!s.some((x) => Math.abs(x - k.t) < 1e-4)) s.push(k.t);
    return s.sort((a, b) => a - b);
  }
}

// Câmera do quadro mais próximo do instante t (segundos no vídeo de origem).
export function cameraAt(track, t) {
  if (!track) return null;
  const T = track.times;
  let a = 0, b = T.length - 1;
  while (a < b) { const m = (a + b) >> 1; if (T[m] < t) a = m + 1; else b = m; }
  if (a > 0 && t - T[a - 1] < T[a] - t) a--;
  const step = T.length > 1 ? (T[T.length - 1] - T[0]) / (T.length - 1) : 0.04;
  return Math.abs(T[a] - t) <= step * 1.5 ? track.cams[a] : null;
}

// Refaz o chão por três pontos do mundo; devolve o rastreamento novo e a função de transformação.
export function reground(track, a, b, c) {
  const sub = (p, q) => p.map((x, i) => x - q[i]);
  const dot = (p, q) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2];
  const cross = (p, q) => [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]];
  let n = cross(sub(b, a), sub(c, a));
  const len = Math.hypot(...n);
  if (len < 1e-4) return null;
  n = n.map((x) => x / len);
  if (n[1] < 0) n = n.map((x) => -x);
  // Menor giro que leva a normal até o eixo Y.
  const q = [-n[2], 0, n[0], 1 + n[1]];
  const l = Math.hypot(...q);
  if (l < 1e-6) return null;
  const [x, y, z, w] = q.map((v) => v / l);
  const rot = (p) => {
    const u = [x, y, z], t = cross(u, p).map((v) => 2 * v), k = cross(u, t);
    return p.map((v, i) => v + w * t[i] + k[i]);
  };
  const origin = [0, a[1] - (n[0] * (0 - a[0]) + n[2] * (0 - a[2])) / n[1], 0];
  const move = (p) => rot(sub(p, origin));
  const mul = ([bx, by, bz, bw]) => [
    w * bx + x * bw + y * bz - z * by, w * by - x * bz + y * bw + z * bx,
    w * bz + x * by - y * bx + z * bw, w * bw - x * bx - y * by - z * bz];
  return {
    move,
    track: {
      ...track, ground: true,
      cams: track.cams.map((k) => k && [...move(k.slice(0, 3)), ...mul(k.slice(3))]),
      points: track.points.map((p) => [...move(p.slice(0, 3)), ...p.slice(3)]),
    },
  };
}
