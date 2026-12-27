import { Model, PROPS, AMOUNT, uid, reground, isFx3d, isMask } from './model.js';
import { FX, REMASTER } from './fx-list.js';
import { analyse } from './fx.js';
import { FX3D } from './particles.js';
import { VideoFile } from './media.js';
import { Stage } from './stage.js';
import { Player } from './player.js';
import { Timeline, clock } from './timeline.js';
import { exportVideo, Cancelled } from './exporter.js';
import { api, get } from './api.js';

const $ = (id) => document.getElementById(id);
const h = (tag, attrs = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k.startsWith('on')) e[k] = v;
    else if (k === 'class') e.className = v;
    else if (k in e && k !== 'list') e[k] = v;
    else e.setAttribute(k, v);
  }
  e.append(...kids.filter((k) => k != null && k !== false));
  return e;
};

class App {
  constructor() {
    this.model = new Model();
    this.files = new Map();
    this.sel = {};
    this.path = null;
    this.stage = new Stage($('stage'), this.model);
    this.player = new Player(this.model, this.stage, this.files);
    this.timeline = new Timeline($('timeline'), $('names'), this);
    this.model.onchange = () => { this.autosave(); this.header(); };
    this.player.ontime = (t) => this.tick(t);
    this.player.onstate = () => this.playState();
    this.player.onerror = (e) => this.fail(e);
    this.stage.onedit = () => this.inspector();
    this.stage.onmissing = (o, e) => { console.error(e); this.toast(`O modelo "${o.name}" não abriu. Use um arquivo GLB comum, sem compressão Draco.`, true); };
    this.bind();
    this.refresh();
    get('autosave').then((r) => { if (r.data?.clips?.length) { this.resume = r; $('resume').hidden = false; } }).catch(() => {});
  }

  // ---------------------------------------------------------------- avisos
  toast(text, bad, action) {
    const t = h('div', { class: `toast${bad ? ' bad' : ''}` }, h('span', {}, text));
    if (action) t.append(h('button', { onclick: () => { action[1](); t.remove(); } }, action[0]));
    t.append(h('button', { class: 'quiet', onclick: () => t.remove() }, 'Fechar'));
    $('toasts').append(t);
    if (!bad && !action) setTimeout(() => t.remove(), 6000);
  }
  fail(e) {
    console.error(e);
    this.toast(e.message || String(e), true);
    api('log', { message: e.stack || String(e) }).catch(() => {});
  }
  async guard(fn) {
    if (this.working) return;
    this.working = true;
    try { return await fn(); } catch (e) { this.fail(e); } finally { this.working = false; }
  }
  busy(title, text, oncancel) {
    const d = $('busy'), [H, p, bar, row] = d.children;
    H.textContent = title;
    p.textContent = text;
    bar.removeAttribute('value');
    row.firstChild.textContent = '';
    row.lastChild.disabled = false;
    row.lastChild.onclick = () => { row.lastChild.disabled = true; oncancel(); };
    d.oncancel = (e) => { e.preventDefault(); row.lastChild.click(); };
    d.showModal();
    return { set: (v, note = '', t) => { bar.value = v; row.firstChild.textContent = note; if (t) p.textContent = t; }, close: () => d.close() };
  }

  // ---------------------------------------------------------------- arquivos
  importVideo() {
    return this.guard(async () => {
      const { items } = await api('pick', { kind: 'video' });
      for (const it of items) await this.addVideo(it);
    });
  }
  async addVideo(it) {
    let m = this.model.media(it.id);
    if (!m) {
      const f = await this.openFile(it.id);
      m = { id: it.id, type: 'video', name: it.name, path: it.path, duration: f.duration, width: f.width, height: f.height, fps: f.fps, track: null };
      this.model.project.media.push(m);
      if (f.audioProblem) this.toast('O som deste vídeo está num formato que o Windows não abre. Ele será usado sem som.', true);
    }
    const c = this.model.addClip(m);
    this.model.commit();
    this.resize();
    this.select({ clip: c.id });
    this.refresh();
    return m;
  }
  async openFile(id) {
    const f = await VideoFile.open(id);
    this.files.set(id, f);
    let last = 0;
    f.thumbs(58, () => { if (performance.now() - last > 400 || f.strip.images.length < 2) { last = performance.now(); this.timeline.render(); } })
      .then(() => this.timeline.render()).catch((e) => console.warn('miniaturas', e));
    return f;
  }

  importModel() {
    return this.guard(async () => {
      const { items } = await api('pick', { kind: 'model' });
      if (items[0]) this.addModel(items[0]);
    });
  }
  addModel(it, name = it.name.replace(/\.(glb|gltf)$/i, '')) {
    if (!this.model.media(it.id)) this.model.project.media.push({ id: it.id, type: 'model', name: it.name, path: it.path });
    return this.addObject(name, it.id);
  }
  addObject(name, model) {
    const media = this.current?.id;
    if (!media || !this.model.trackOf(media)) { this.toast('Rastreie a câmera antes de colocar objetos.', true); return null; }
    const same = this.model.project.objects.filter((o) => o.name.replace(/ \d+$/, '') === name).length;
    const o = this.model.addObject(same ? `${name} ${same + 1}` : name, model, media);
    this.model.commit();
    this.select({ object: o.id });
    this.refresh();
    this.placeObject(o.id);
    return o;
  }

  // ---------------------------------------------------------------- efeitos
  get clipHere() { return this.model.clip(this.sel.clip) || this.model.at(this.player.time)?.clip; }
  addFx(type) {
    const c = this.clipHere;
    if (!c) return;
    const f = this.model.frame(), len = Math.min(1, (c.out - c.in) / 2);
    if (type === 'surgir' || type === 'sumir') {      // atalhos do "Escurecer" já animados
      const e = this.model.addFx(c, 'fade'), [a, b] = type === 'surgir' ? [c.in, c.in + len] : [c.out - len, c.out - f];
      this.model.addKey(e, 'forca', a, [type === 'surgir' ? 1 : 0]);
      this.model.addKey(e, 'forca', b, [type === 'surgir' ? 0 : 1]);
    } else this.model.addFx(c, type);
    this.sel = { clip: c.id };
    this.changed();
  }
  addEffect(type) {
    const media = this.current?.id, d = FX3D[type];
    if (!media || !this.model.trackOf(media)) { this.toast('Rastreie a câmera antes de colocar efeitos 3D.', true); return null; }
    const same = this.model.project.objects.filter((o) => o.name.replace(/ \d+$/, '') === d.name).length;
    const o = this.model.addEffect(same ? `${d.name} ${same + 1}` : d.name, type, media, [0, 0, 0], d.once ? { t0: this.src } : {});
    this.model.commit();
    this.select({ object: o.id });
    this.refresh();
    if (!d.area) this.placeObject(o.id);
    return o;
  }
  remaster() {
    const c = this.clipHere;
    if (!c) return;
    if (!c.remaster) {
      const f = this.files.get(c.media), s = f?.strip, at = (i) => (i + 0.5) * s.step;
      let im = s ? s.images.filter((_, i) => at(i) >= c.in && at(i) <= c.out) : [];
      if (!im.length && s?.images.length) im = [s.images[Math.min(s.images.length - 1, Math.floor((c.in + c.out) / 2 / s.step))]];
      if (!im.length) { this.toast('Espere as miniaturas aparecerem na timeline e tente de novo.'); return; }
      c.remaster = { auto: analyse(im) };
      for (const k in REMASTER) c.remaster[k] = REMASTER[k].def;
    }
    this.sel = { clip: c.id };
    this.changed();
  }

  // Contorno do que deve ficar na frente dos objetos.
  drawMask() {
    const media = this.current?.id;
    if (this.stage.free) this.toggleFree(false);
    if (!this.model.trackOf(media) || !this.stage.pose) { this.toast('Leve o cursor até um trecho rastreado.', true); return; }
    if (this.player.playing) this.player.pause();
    this.cancelPick();
    const pts = [], end = () => {
      if (pts.length < 3) { this.toast('Marque pelo menos três pontos em volta do que fica na frente.'); return; }
      const { v, sure } = this.stage.liftOutline(pts), n = this.model.project.objects.filter(isMask).length;
      this.cancelPick();
      const o = this.model.addMask(`Na frente${n ? ` ${n + 1}` : ''}`, media, this.src, v);
      this.sel = { object: o.id };
      this.changed();
      this.toast(sure ? 'Pronto. Avance o vídeo: se o contorno escapar, arraste os pontos brancos.' : 'Pronto, mas há poucos pontos rastreados aí dentro. Confira a distância no painel da direita.');
    };
    this.stage.picking = { outline: true };
    this.stage.sketch = [];
    $('stage').classList.add('picking');
    const say = () => this.hint(pts.length < 3 ? 'Clique em volta do que deve ficar na frente' : 'Continue o contorno ou conclua', ...(pts.length < 3 ? [] : [['Concluir', end]]), ['Cancelar', () => this.cancelPick()]);
    this.finishPick = end;
    this.onpick = (ev) => {
      const p = this.stage.direction(ev);
      if (!p) return;
      pts.push(p);
      this.stage.sketch = pts;
      this.stage.request();
      say();
    };
    say();
    this.stage.request();
  }

  // ---------------------------------------------------------------- escolher pontos no vídeo
  pick(text, count, onlyPoints, done) {
    if (this.player.playing) this.player.pause();
    this.cancelPick();
    const pts = [];
    this.stage.picking = { onlyPoints };
    $('stage').classList.add('picking');
    const say = () => this.hint(count > 1 ? `${text} (${pts.length + 1} de ${count})` : text, ['Cancelar', () => this.cancelPick()]);
    this.onpick = (ev) => {
      const p = this.stage.spot(ev, onlyPoints);
      if (!p) { this.toast(onlyPoints ? 'Clique mais perto de um dos pontos azuis.' : 'Não há chão nesse lugar. Clique mais abaixo na imagem.'); return; }
      pts.push(p);
      this.stage.mark(pts);
      if (pts.length < count) return say();
      this.cancelPick();
      done(pts);
    };
    say();
    this.stage.request();
  }
  cancelPick() {
    if (!this.stage.picking) return;
    this.stage.picking = null;
    this.stage.sketch = null;
    this.onpick = this.finishPick = null;
    $('stage').classList.remove('picking');
    this.stage.mark([]);
    this.hint();
  }
  hint(text, ...actions) {
    const e = $('hint');
    e.hidden = !text;
    e.textContent = '';
    if (!text) return;
    e.append(text);
    for (const a of actions) e.append(h('button', { onclick: a[1] }, a[0]));
  }
  placeObject(id) {
    this.pick('Clique no lugar da cena onde o objeto deve ficar', 1, false, ([p]) => {
      const o = this.model.object(id);
      if (!o) return;
      this.model.set(o, 'pos', p, this.src);
      this.changed();
    });
  }
  fixGround() {
    const m = this.current;
    this.pick('Clique em três pontos azuis que estejam no chão, afastados entre si', 3, true, (p) => {
      const r = reground(this.model.trackOf(m.id), ...p);
      if (!r) { this.toast('Os três pontos estão em linha. Escolha pontos mais espalhados.', true); return; }
      const id = uid();
      this.model.tracks.set(id, r.track);
      m.track = id;
      for (const o of this.model.project.objects) {
        if (o.media !== m.id) continue;
        if (isMask(o)) {
          const all = (v) => { const n = []; for (let i = 0; i < v.length; i += 3) n.push(...r.move(v.slice(i, i + 3))); return n; };
          o.props.shape = all(o.props.shape);
          for (const k of o.keys.shape) k.v = all(k.v);
          continue;
        }
        o.props.pos = r.move(o.props.pos);
        for (const k of o.keys.pos) k.v = r.move(k.v);
      }
      this.changed();
      this.toast('Chão ajustado.');
    });
  }

  // ---------------------------------------------------------------- rastreamento
  get current() {     // vídeo sob o cursor
    const e = this.model.at(this.player.time);
    return e && this.model.media(e.clip.media);
  }
  get src() { return this.model.at(this.player.time)?.src ?? 0; }   // instante do cursor no vídeo de origem
  usedRange(id) {
    const c = this.model.project.clips.filter((x) => x.media === id);
    return [Math.min(...c.map((x) => x.in)), Math.max(...c.map((x) => x.out))];
  }
  trackCamera(quality) {
    const m = this.current;
    if (!m) return;
    return this.guard(async () => {
      this.player.pause();
      this.cancelPick();
      const [start, end] = this.usedRange(m.id);
      const { job } = await api('track', { media: m.id, start, end, quality });
      const ui = this.busy('Rastreando a câmera', 'Seguindo pontos da imagem…', () => api('track/cancel', { job }));
      const names = { points: ['Seguindo pontos da imagem…', 0, 0.35], solve: ['Descobrindo o caminho da câmera…', 0.35, 0.5], frames: ['Ajustando quadro por quadro…', 0.85, 0.15], done: ['Terminando…', 1, 0] };
      try {
        for (;;) {
          await new Promise((r) => setTimeout(r, 350));
          const s = await get(`track/${job}`);
          if (s.state === 'cancelled') return;
          if (s.state === 'error') throw new Error(s.message);
          if (s.state === 'done') { this.applyTrack(m.id, s.result); return; }
          const [text, a, w] = names[s.stage], v = a + w * s.progress;
          ui.set(v, `${Math.round(v * 100)}%`, text);
        }
      } finally { ui.close(); }
    });
  }
  applyTrack(mediaId, result) {
    const m = this.model.media(mediaId), id = uid();
    this.model.tracks.set(id, result);
    m.track = id;
    this.stage.freeReady = false;
    this.changed();
    if (result.cuts.length) this.toast(`Este vídeo tem mudança de cena em ${result.cuts.map((c) => clock(c, m.fps)).join(', ')}. Só o maior trecho foi rastreado.`, true);
    if (!result.ground) this.toast('Não achei o chão com certeza. Use "Ajustar o chão" antes de colocar objetos.', true);
  }

  // ---------------------------------------------------------------- projeto
  autosave() {
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => api('autosave', { data: this.model.serialize() }).catch((e) => console.warn(e)), 1200);
  }
  save() {
    return this.guard(async () => {
      const r = await api('project/save', { path: this.path, name: `${this.model.project.name}.prumo`, data: this.model.serialize() });
      if (r.cancelled) return;
      this.path = r.path;
      this.model.markSaved();
      this.header();
      this.toast('Projeto salvo.');
    });
  }
  openProject() {
    return this.guard(async () => {
      if (this.model.dirty && this.model.project.clips.length && !confirm('Abrir outro projeto? As mudanças não salvas deste serão perdidas.')) return;
      const r = await api('project/open');
      if (!r.cancelled) await this.loadProject(r, r.path);
    });
  }
  async loadProject(r, path) {
    if (r.missing.length) throw new Error(`Não encontrei: ${r.missing.join(', ')}. Coloque o arquivo na mesma pasta do projeto e abra de novo.`);
    let s = JSON.stringify(r.data);
    for (const [old, it] of Object.entries(r.ids)) s = s.replaceAll(`"${old}"`, `"${it.id}"`);
    const data = JSON.parse(s);
    this.player.pause();
    this.cancelPick();
    for (const f of this.files.values()) f.close();
    this.files.clear();
    this.stage.models.clear();
    for (const m of data.media) {
      m.path = Object.values(r.ids).find((x) => x.id === m.id).path;
      if (m.type === 'video') await this.openFile(m.id);
    }
    this.model.load(data);
    this.path = path;
    this.sel = {};
    this.player.time = 0;
    this.resize();
    this.refresh();
  }

  exportFile(opts = {}) {
    return this.guard(async () => {
      this.player.pause();
      await this.player.busy;
      this.cancelPick();
      const ac = new AbortController(), t0 = performance.now();
      let ui;
      try {
        const r = await exportVideo({
          model: this.model, stage: this.stage, files: this.files, name: `${this.model.project.name}.mp4`,
          height: this.outHeight, quality: this.outQuality || 'high', ...opts, signal: ac.signal,
          onprogress: (v, n, total) => {
            ui ??= this.busy('Exportando o vídeo', 'Pode deixar esta janela atrás de outras, mas não a feche.', () => ac.abort());
            const left = v > 0.02 ? ((performance.now() - t0) / 1000) * (1 / v - 1) : 0;
            ui.set(v, `${Math.round(v * 100)}%${left > 2 ? `, faltam uns ${left > 90 ? `${Math.round(left / 60)} min` : `${Math.round(left)} s`}` : ''}`);
          },
        });
        if (r) this.toast(`Vídeo exportado: ${r.path}`, false, ['Mostrar na pasta', () => api('reveal')]);
        return r;
      } catch (e) { if (!(e instanceof Cancelled)) throw e; } finally { ui?.close(); this.player.refresh(); }
    });
  }

  // ---------------------------------------------------------------- edição
  select(sel, quiet) {
    this.sel = sel;
    this.stage.selected = sel.object || null;
    if (!quiet) { this.timeline.render(); }
    this.panels();
    this.stage.request();
  }
  changed() { this.model.commit(); this.refresh(); }
  refresh() {
    for (const k of ['clip', 'object']) if (this.sel[k] && !this.model[k](this.sel[k])) this.sel = {};
    this.stage.selected = this.sel.object || null;
    if (this.stage.free && !(this.current && this.model.trackOf(this.current.id))) this.toggleFree(false);
    $('welcome').hidden = this.model.project.clips.length > 0;
    this.timeline.render();
    this.panels();
    this.header();
    this.player.refresh();
  }
  undo() { if (this.model.undo()) { this.resize(); this.refresh(); } }
  redo() { if (this.model.redo()) { this.resize(); this.refresh(); } }
  split() {
    const r = this.model.split(this.player.time);
    if (!r) { this.toast('Leve o cursor para o meio de um clipe para cortar.'); return; }
    this.sel = { clip: r.id };
    this.changed();
  }
  remove() {
    if (this.sel.clip) this.model.removeClip(this.sel.clip);
    else if (this.sel.object) this.model.removeObject(this.sel.object);
    else { this.toast('Selecione um clipe ou objeto para remover.'); return; }
    this.cancelPick();
    this.changed();
  }
  keyAll() {
    const o = this.model.object(this.sel.object);
    if (!o) { this.toast('Selecione um objeto para gravar um keyframe.'); return; }
    for (const p of isMask(o) ? ['shape'] : ['pos', 'rot', 'scale']) this.model.addKey(o, p, this.src);
    this.changed();
  }
  toggleFree(on = !this.stage.free) {
    if (on && !this.stage.track) { this.toast('A cena em 3D aparece depois do rastreamento.'); return; }
    this.stage.setFree(on);
    $('free').setAttribute('aria-pressed', this.stage.free);
    $('free').textContent = this.stage.free ? 'Voltar ao vídeo' : 'Ver cena em 3D';
  }

  // ---------------------------------------------------------------- telas
  resize() {
    const p = this.model.project, b = $('stagebox').getBoundingClientRect(), a = p.width ? p.width / p.height : 16 / 9;
    const w = Math.min(b.width, b.height * a);
    $('stage').style.width = `${w}px`;
    $('stage').style.height = `${w / a}px`;
    if (this.stage.exporting || !p.width) return;
    // Prévia mais leve que o vídeo final.
    const s = Math.min(1, 1280 / Math.max(p.width, p.height));
    const W = Math.round(p.width * s), H = Math.round(p.height * s);
    if (this.stage.canvas.width !== W || this.stage.canvas.height !== H) { this.stage.setSize(W, H); this.player.refresh(); } else this.stage.request();
  }
  tick(t) {
    $('time').textContent = clock(t, this.model.project.fps || 30);
    this.timeline.cursor(t);
    const id = this.current?.id;
    if (id !== this.lastMedia) { this.lastMedia = id; this.steps(); }
    if (!this.player.playing) { clearTimeout(this.tickTimer); this.tickTimer = setTimeout(() => this.inspector(), 0); }
  }
  playState() {
    const on = this.player.playing;
    $('play').innerHTML = on ? '<svg viewBox="0 0 16 16"><path d="M3.5 2.5h3.4v11H3.5zM9.1 2.5h3.4v11H9.1z"/></svg>' : '<svg viewBox="0 0 16 16"><path d="M4 2.5v11L13.5 8z"/></svg>';
    $('play').setAttribute('aria-label', on ? 'Pausar' : 'Reproduzir');
    if (on) this.cancelPick(); else this.inspector();
  }
  header() {
    const p = this.model.project, name = this.path ? this.path.split(/[\\/]/).pop().replace(/\.prumo$/i, '') : p.name;
    p.name = p.name || 'Sem título';
    $('title').textContent = p.clips.length ? `${name}${this.model.dirty ? ' (não salvo)' : ''}` : '';
    $('undo').disabled = !this.model.undoStack.length;
    $('redo').disabled = !this.model.redoStack.length;
    const has = p.clips.length > 0;
    for (const id of ['save', 'play', 'prev', 'next', 'toStart', 'split', 'remove', 'zoomIn', 'zoomOut']) $(id).disabled = !has;
    $('total').textContent = has ? `de ${clock(this.model.duration, p.fps)}` : '';
  }
  panels() { this.steps(); this.inspector(); }

  steps() {
    const p = this.model.project, m = this.current, tr = m && this.model.trackOf(m.id), objs = p.objects.filter((o) => o.media === m?.id);
    const animated = objs.some((o) => Object.values(o.keys).some((k) => k.length));
    const now = !m ? 0 : !tr ? 1 : !objs.length ? 2 : 3, clip = this.clipHere;
    const pickFrom = (label, off, list, fn) => h('select', { ariaLabel: label, disabled: off, onchange: (e) => { const v = e.target.value; e.target.value = ''; if (v) fn(v); } },
      h('option', { value: '' }, `${label}…`), ...list.map(([v, n]) => h('option', { value: v }, n)));
    const step = (i, name, done, off, ...body) => h('section', { class: `step${done ? ' done' : ''}${i === now ? ' now' : ''}${off ? ' off' : ''}` }, h('i'), h('h2', {}, name), h('div', { class: 'body' }, ...body));
    const out = [];
    out.push(step(0, 'Vídeo', !!m, false, h('button', { class: now === 0 ? 'primary' : '', onclick: () => this.importVideo() }, m ? 'Adicionar outro vídeo' : 'Escolher vídeo')));

    const q = h('select', { ariaLabel: 'Precisão do rastreamento', onchange: (e) => { this.quality = e.target.value; } },
      h('option', { value: 'normal' }, 'Mais preciso'), h('option', { value: 'fast' }, 'Mais rápido'));
    q.value = this.quality || 'normal';
    if (tr) {
      const s = tr.stats, e = (s.error_px / tr.width) * 1920, ok = s.solved / s.frames;
      const [c, w] = e < 1.5 && ok > 0.97 ? ['', 'Rastreamento firme'] : e < 2.6 && ok > 0.85 ? [' mid', 'Rastreamento razoável'] : [' bad', 'Rastreamento instável'];
      out.push(step(1, 'Câmera', true, false,
        h('span', { class: `quality${c}` }, w),
        h('span', { class: 'muted' }, `${s.solved} de ${s.frames} quadros, erro médio de ${s.error_px.toFixed(1).replace('.', ',')} pixel`),
        h('button', { onclick: () => this.fixGround() }, 'Ajustar o chão'), q,
        h('button', { onclick: () => this.trackCamera(q.value) }, 'Rastrear de novo')));
    } else {
      out.push(step(1, 'Câmera', false, !m,
        h('p', { class: 'muted' }, 'Descobre como a câmera andou. Corte antes o que não vai usar: fica mais rápido.'), q,
        h('button', { class: m ? 'primary' : '', disabled: !m, onclick: () => this.trackCamera(q.value) }, 'Rastrear câmera')));
    }

    const shape = h('select', { ariaLabel: 'Forma pronta', disabled: !tr, onchange: (e) => { const v = e.target.value; e.target.value = ''; if (v) this.addObject(v[0].toUpperCase() + v.slice(1), `forma:${v}`); } },
      h('option', { value: '' }, 'Colocar forma pronta…'), h('option', { value: 'cubo' }, 'Cubo'), h('option', { value: 'esfera' }, 'Esfera'), h('option', { value: 'cone' }, 'Cone'));
    out.push(step(2, 'Objetos 3D', objs.length > 0, !tr,
      h('button', { class: now === 2 ? 'primary' : '', disabled: !tr, onclick: () => this.importModel() }, 'Escolher modelo GLB'),
      h('button', { disabled: !tr, onclick: () => this.guard(async () => { this.addModel(await api('example'), 'Pavilhão'); }) }, 'Usar modelo de exemplo'), shape,
      h('button', { disabled: !tr, title: 'Desenhe em volta de algo do vídeo que deve cobrir o objeto', onclick: () => this.drawMask() }, 'Esconder atrás de algo'),
      objs.length ? h('div', { class: 'list' }, ...objs.map((o) => h('button', { class: this.sel.object === o.id ? 'on' : '', title: o.name, onclick: () => this.select({ object: o.id }) }, o.name))) : null));

    out.push(step(3, 'Animação', animated, !objs.length,
      h('p', { class: 'muted' }, 'Selecione um objeto e clique em "Animar" ao lado da posição, rotação ou tamanho. Depois avance o vídeo e mude o valor.')));

    out.push(step(4, 'Efeitos', !!clip?.fx?.length || !!clip?.remaster || objs.some(isFx3d), !m,
      h('button', { disabled: !m, onclick: () => this.remaster() }, clip?.remaster ? 'Ajustar remaster' : 'Remasterizar vídeo'),
      pickFrom('Efeito na imagem', !m, [...Object.entries(FX).map(([k, e]) => [k, e.name]), ['surgir', 'Surgir do preto (começo)'], ['sumir', 'Sumir no preto (fim)']], (v) => this.addFx(v)),
      pickFrom('Efeito 3D na cena', !tr, Object.entries(FX3D).map(([k, e]) => [k, e.name]), (v) => this.addEffect(v))));

    const big = [1.5, 2].map((k) => [k, Math.round((p.height * k) / 2) * 2, Math.round((p.width * k) / 2) * 2]).filter(([, a, b]) => p.width && Math.max(a, b) <= 3840);
    const size = h('select', { ariaLabel: 'Tamanho do vídeo', onchange: (e) => { this.outHeight = +e.target.value; } },
      h('option', { value: 0 }, p.width ? `Original (${p.width}×${p.height})` : 'Original'),
      ...[1080, 720, 480].filter((x) => x < p.height).map((x) => h('option', { value: x }, `${x}p`)),
      ...big.map(([k, a, b]) => h('option', { value: a }, `Ampliar ${String(k).replace('.', ',')}× (${b}×${a})`)));
    size.value = this.outHeight || 0;
    if (size.selectedIndex < 0) { size.value = 0; this.outHeight = 0; }
    const ql = h('select', { ariaLabel: 'Qualidade do vídeo', onchange: (e) => { this.outQuality = e.target.value; } }, h('option', { value: 'high' }, 'Qualidade alta'), h('option', { value: 'small' }, 'Arquivo menor'));
    ql.value = this.outQuality || 'high';
    out.push(step(5, 'Exportar', false, !m, size, ql, h('button', { class: now === 3 ? 'primary' : '', disabled: !m, onclick: () => this.exportFile() }, 'Exportar MP4')));
    $('steps').replaceChildren(...out);
  }

  slider(label, value, min, max, step, show, set) {
    const n = h('b', { class: 'num' }, show(value));
    return h('label', { class: 'field' }, h('span', {}, label, n), h('input', { type: 'range', min, max, step, value,
      oninput: (e) => { set(+e.target.value); n.textContent = show(+e.target.value); this.stage.request(); },
      onchange: () => this.model.commit() }));
  }

  inspector() {
    const box = $('inspector');
    if (box.contains(document.activeElement) && document.activeElement.matches('input') && this.editing) return;
    const o = this.model.object(this.sel.object), c = this.model.clip(this.sel.clip);
    if (o) box.replaceChildren(...this.objectPanel(o));
    else if (c) box.replaceChildren(...this.clipPanel(c));
    else box.replaceChildren(...this.lightPanel());
  }

  // Linha de um controle com keyframes: deslizante, valor e losango.
  fxRow(e, key, P, t) {
    const M = this.model, v = M.value(e, key, t)[0], keys = e.keys[key], k = M.keyAt(e, key, t);
    const show = (x) => (P.deg ? `${Math.round(x)}°` : `${Math.round(x * 100)}%`), n = h('b', { class: 'num' }, show(v));
    const go = (dir) => {
      const q = dir > 0 ? keys.find((x) => x.t > t + 1e-3) : [...keys].reverse().find((x) => x.t < t - 1e-3), at = M.at(this.player.time);
      if (q && at) this.player.seek(M.snap(at.start + Math.min(at.clip.out, Math.max(at.clip.in, q.t)) - at.clip.in));
    };
    const nav = keys.length ? [h('button', { class: 'quiet', ariaLabel: 'Keyframe anterior', onclick: () => go(-1) }, '‹')] : [];
    nav.push(h('button', { class: `quiet keybtn${k ? ' here' : ''}`, ariaLabel: k ? `Remover keyframe de ${P.label}` : `Gravar keyframe de ${P.label}`, title: k ? 'Remover este keyframe' : keys.length ? 'Gravar keyframe aqui' : 'Animar: grava o primeiro keyframe',
      onclick: () => { if (k) M.removeKey(e, key, k); else M.addKey(e, key, t); this.changed(); } }));
    if (keys.length) nav.push(h('button', { class: 'quiet', ariaLabel: 'Próximo keyframe', onclick: () => go(1) }, '›'));
    return h('div', { class: 'fxrow' }, h('span', { class: 'muted' }, P.label), n, h('span', { class: 'nav' }, ...nav),
      h('input', { type: 'range', ariaLabel: P.label, min: P.min, max: P.max, step: P.deg ? 0.5 : 0.01, value: v,
        oninput: (x) => { M.set(e, key, [+x.target.value], t); n.textContent = show(+x.target.value); this.stage.request(); },
        onchange: () => { M.commit(); this.timeline.render(); if (keys.length) this.inspector(); } }));
  }

  fxCard(c, e, i) {
    const d = FX[e.type], here = this.model.at(this.player.time)?.clip === c;
    const move = (to) => { c.fx.splice(i, 1); c.fx.splice(to, 0, e); this.changed(); };
    return h('div', { class: 'prop' },
      h('div', { class: 'head' }, h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: e.on, onchange: (x) => { e.on = x.target.checked; this.changed(); } }), h('b', {}, d.name)),
        h('span', { class: 'grow' }),
        c.fx.length > 1 && h('button', { class: 'quiet', disabled: !i, ariaLabel: 'Aplicar antes', title: 'Aplicar antes', onclick: () => move(i - 1) }, '↑'),
        h('button', { class: 'quiet danger', onclick: () => { c.fx.splice(i, 1); this.changed(); } }, 'Tirar')),
      ...(here ? Object.entries(d.params).map(([k, P]) => this.fxRow(e, k, P, this.src)) : [h('p', { class: 'muted' }, 'Leve o cursor para este clipe para ajustar.')]));
  }

  remasterCard(c) {
    const R = c.remaster;
    return h('div', { class: 'prop' },
      h('div', { class: 'head' }, h('b', {}, 'Remaster'), h('button', { class: 'quiet danger', onclick: () => { delete c.remaster; this.changed(); } }, 'Tirar')),
      ...Object.entries(REMASTER).map(([k, P]) => this.slider(P.label, R[k], P.min, P.max, 0.01, (v) => `${Math.round(v * 100)}%`, (v) => { R[k] = v; })));
  }

  clipPanel(c) {
    const m = this.model.media(c.media), f = this.files.get(c.media);
    return [h('h2', {}, m.name),
      h('p', { class: 'muted' }, `Usa de ${clock(c.in, m.fps)} até ${clock(c.out, m.fps)}. Puxe as pontas do clipe na timeline para encurtar.`),
      f?.audio ? this.slider('Volume', c.vol, 0, 2, 0.05, (v) => `${Math.round(v * 100)}%`, (v) => { c.vol = v; }) : h('p', { class: 'muted' }, 'Este vídeo não tem som.'),
      c.remaster && this.remasterCard(c),
      ...(c.fx || []).map((e, i) => this.fxCard(c, e, i)),
      ...(c.fx?.length || c.remaster ? this.compareRow(c) : []),
      h('div', { class: 'row' }, h('button', { onclick: () => this.split() }, 'Cortar aqui'), h('button', { class: 'danger', onclick: () => this.remove() }, 'Remover clipe'))].filter(Boolean);
  }
  compareRow(c) {
    const hold = (on) => { this.stage.bypass = on; this.stage.request(); };
    const many = this.model.project.clips.length > 1;
    return [h('div', { class: 'row prop' },
      h('button', { onpointerdown: (e) => { e.target.setPointerCapture(e.pointerId); hold(true); }, onpointerup: () => hold(false), onpointercancel: () => hold(false), title: 'Segure o botão do mouse' }, 'Segure para ver o original'),
      many && h('button', { onclick: () => this.copyLook(c) }, 'Usar em todos os clipes'))];
  }
  // Copia efeitos e remaster. A correção de luz é medida de novo em cada vídeo.
  copyLook(c) {
    const keep = this.sel;
    for (const x of this.model.project.clips) {
      if (x === c) continue;
      x.fx = JSON.parse(JSON.stringify(c.fx || []));
      for (const e of x.fx) {
        e.id = uid();
        if (x.media === c.media) continue;
        for (const k in e.keys) for (const q of e.keys[k]) q.t += x.in - c.in;     // mesma distância do começo do clipe
      }
      if (!c.remaster) { delete x.remaster; continue; }
      const own = x.media === c.media ? c.remaster.auto : analyse((this.files.get(x.media)?.strip?.images || []));
      x.remaster = { ...JSON.parse(JSON.stringify(c.remaster)), auto: own };
    }
    this.sel = keep;
    this.changed();
    this.toast('Efeitos copiados para todos os clipes.');
  }

  lightPanel() {
    const L = this.model.project.light, pct = (v) => `${Math.round(v * 100)}%`, deg = (v) => `${Math.round(v)}°`;
    return [h('h2', {}, 'Luz dos objetos'),
      h('p', { class: 'muted' }, 'Combine com a luz do vídeo: observe para onde vão as sombras reais.'),
      this.slider('Direção do sol', L.az, 0, 360, 1, deg, (v) => { L.az = v; }),
      this.slider('Altura do sol', L.el, 5, 90, 1, deg, (v) => { L.el = v; }),
      this.slider('Força do sol', L.power, 0, 6, 0.05, (v) => v.toFixed(1).replace('.', ','), (v) => { L.power = v; }),
      this.slider('Luz do ambiente', L.ambient, 0, 2, 0.02, pct, (v) => { L.ambient = v; }),
      this.slider('Sombra no chão', L.shadow, 0, 1, 0.02, pct, (v) => { L.shadow = v; })];
  }

  objectPanel(o) {
    const t = this.src, here = this.current?.id === o.media;
    const kids = [
      h('input', { type: 'text', value: o.name, ariaLabel: 'Nome do objeto', onchange: (e) => { o.name = e.target.value.trim() || o.name; this.changed(); } }),
      h('div', { class: 'row' },
        h('button', { disabled: !here, onclick: () => this.placeObject(o.id) }, 'Colocar em outro lugar'),
        h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: o.on, onchange: (e) => { o.on = e.target.checked; this.changed(); } }), 'Visível')),
    ];
    if (!here) kids.push(h('p', { class: 'muted' }, 'Este objeto está em outro vídeo da timeline.'));
    if (isMask(o)) return this.maskPanel(o, t, here, kids);
    if (isFx3d(o)) kids.push(...this.effectRows(o, t, here));
    for (const prop in PROPS) kids.push(this.propRow(o, prop, t, here));
    kids.push(h('div', { class: 'row prop' },
      h('button', { onclick: () => { const c = JSON.parse(JSON.stringify(o)); c.id = uid(); c.name = `${o.name} cópia`; for (const v of [c.props.pos, ...c.keys.pos.map((k) => k.v)]) v[0] += 1; this.model.project.objects.push(c); this.sel = { object: c.id }; this.changed(); } }, 'Duplicar'),
      h('button', { class: 'danger', onclick: () => this.remove() }, 'Remover')));
    return kids;
  }

  effectRows(o, t, here) {
    const d = FX3D[o.model.slice(7)], f = o.fx, pct = (v) => `${Math.round(v * 100)}%`, out = [];
    if (d.once) out.push(h('div', { class: 'row' }, h('span', { class: 'muted grow' }, `Começa em ${clock(f.t0 || 0, this.model.project.fps || 30)} do vídeo`),
      h('button', { disabled: !here, onclick: () => { f.t0 = t; this.changed(); } }, 'Começar aqui')));
    if (here) out.push(this.fxRow(o, 'amount', { ...AMOUNT, min: 0, max: 1 }, t));
    out.push(this.slider('Tamanho das partículas', f.size, 0.2, 3, 0.02, pct, (v) => { f.size = v; }),
      this.slider('Velocidade', f.speed, 0.1, 3, 0.02, pct, (v) => { f.speed = v; }),
      h('label', { class: 'row' }, h('span', { class: 'muted grow' }, 'Cor'), h('input', { type: 'color', value: f.color || d.color, oninput: (e) => { f.color = e.target.value; this.stage.request(); }, onchange: () => this.model.commit() })));
    return out;
  }

  maskPanel(o, t, here, kids) {
    const M = this.model, keys = o.keys.shape, k = M.keyAt(o, 'shape', t);
    kids[1] = h('div', { class: 'row' }, h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: o.on, onchange: (e) => { o.on = e.target.checked; this.changed(); } }), 'Ligado'));
    kids.push(h('p', { class: 'muted' }, 'O que estiver atrás deste contorno fica escondido. Arraste os pontos brancos para corrigir; com Shift, move tudo. Cada correção grava um keyframe.'),
      h('div', { class: 'row' }, h('span', { class: 'muted grow' }, `${keys.length} ${keys.length === 1 ? 'keyframe' : 'keyframes'}`),
        h('button', { class: `quiet keybtn${k ? ' here' : ''}`, disabled: !here || (k && keys.length < 2), onclick: () => { if (k) M.removeKey(o, 'shape', k); else M.addKey(o, 'shape', t); this.changed(); } }, k ? 'Remover este' : 'Gravar aqui')),
      this.slider('Distância da câmera', o.push || 1, 0.3, 2, 0.01, (v) => `${Math.round(v * 100)}%`, (v) => { o.push = v; }),
      h('p', { class: 'muted' }, 'Se o objeto some quando devia aparecer, aumente a distância. Se aparece quando devia sumir, diminua. Mude pouco: longe do valor certo, o contorno escorrega quando a câmera anda.'),
      h('div', { class: 'row prop' }, h('button', { class: 'danger', onclick: () => this.remove() }, 'Remover')));
    return kids;
  }

  propRow(o, prop, t, here) {
    const M = this.model, v = M.value(o, prop, t), keys = o.keys[prop], k = M.keyAt(o, prop, t);
    const pct = prop === 'scale' || prop === 'opacity', mul = pct ? 100 : 1, digits = pct || prop === 'rot' ? 1 : 2;
    const names = prop === 'pos' ? ['X', 'Alt.', 'Z'] : prop === 'rot' ? ['X', 'Y', 'Z'] : ['%'];
    const speed = pct ? 0.5 : prop === 'rot' ? 0.5 : 0.02;
    const lim = (x) => (prop === 'scale' ? Math.max(0.01, x) : prop === 'opacity' ? Math.min(1, Math.max(0, x)) : x);
    const fmt = (x) => String(+(x * mul).toFixed(digits));
    const put = (i, x) => { const n = [...M.value(o, prop, t)]; n[i] = lim(x / mul); M.set(o, prop, n, t); this.stage.request(); return n[i]; };
    const axes = v.map((x, i) => {
      const inp = h('input', { type: 'number', step: 'any', value: fmt(x), disabled: !here, ariaLabel: `${PROPS[prop].label} ${names[i]}`,
        onfocus: () => { this.editing = true; }, onblur: () => { this.editing = false; },
        onkeydown: (e) => { if (e.key === 'Enter') e.target.blur(); },
        onchange: (e) => { const n = parseFloat(e.target.value.replace(',', '.')); this.editing = false; if (Number.isFinite(n)) put(i, n); this.changed(); } });
      // Arrastar a letra muda o valor, como nos programas profissionais.
      const drag = h('span', { title: 'Arraste para mudar', onpointerdown: (e) => {
        if (!here) return;
        const s = e.target, x0 = e.clientX, a = M.value(o, prop, t)[i] * mul;
        s.setPointerCapture(e.pointerId);
        s.onpointermove = (m) => { inp.value = fmt(put(i, a + (m.clientX - x0) * speed)); };
        s.onpointerup = s.onpointercancel = () => { s.onpointermove = s.onpointerup = s.onpointercancel = null; this.changed(); };
      } }, names[i]);
      return h('div', { class: 'axis' }, drag, inp);
    });
    const e = M.at(this.player.time), go = (dir) => {
      const c = dir > 0 ? keys.find((q) => q.t > t + 1e-3) : [...keys].reverse().find((q) => q.t < t - 1e-3);
      if (c && e) this.player.seek(M.snap(e.start + Math.min(e.clip.out, Math.max(e.clip.in, c.t)) - e.clip.in));
    };
    const head = h('div', { class: 'head' }, h('b', {}, PROPS[prop].label));
    if (keys.length) {
      head.append(h('button', { class: 'quiet', ariaLabel: 'Keyframe anterior', title: 'Keyframe anterior', onclick: () => go(-1) }, '‹'),
        h('button', { class: `quiet keybtn${k ? ' here' : ''}`, disabled: !here, title: k ? 'Remover este keyframe' : 'Gravar keyframe aqui', onclick: () => { if (k) M.removeKey(o, prop, k); else M.addKey(o, prop, t); this.changed(); } }, k ? 'Remover' : 'Gravar'),
        h('button', { class: 'quiet', ariaLabel: 'Próximo keyframe', title: 'Próximo keyframe', onclick: () => go(1) }, '›'));
    } else head.append(h('button', { class: 'quiet keybtn', disabled: !here, onclick: () => { M.addKey(o, prop, t); this.changed(); this.toast('Primeiro keyframe gravado. Avance o vídeo e mude o valor para criar o movimento.'); } }, 'Animar'));
    const row = h('div', { class: 'prop' }, head, h('div', { class: `axes${v.length === 1 ? ' one' : ''}` }, ...axes));
    if (k && keys.length > 1 && k !== keys[keys.length - 1]) {
      const s = h('select', { ariaLabel: 'Movimento até o próximo keyframe', onchange: (ev) => { k.e = ev.target.value; this.changed(); } },
        h('option', { value: 'smooth' }, 'Daqui em diante: suave'), h('option', { value: 'linear' }, 'Daqui em diante: constante'), h('option', { value: 'hold' }, 'Daqui em diante: parado'));
      s.value = k.e;
      row.append(s);
    }
    return row;
  }

  // ---------------------------------------------------------------- botões e teclado
  bind() {
    const on = (id, fn) => { $(id).onclick = fn; };
    on('first', () => this.importVideo());
    on('resume', () => this.guard(() => this.loadProject(this.resume, null)));
    on('open', () => this.openProject());
    on('save', () => this.save());
    on('undo', () => this.undo());
    on('redo', () => this.redo());
    on('play', () => this.player.toggle());
    on('toStart', () => this.player.seek(0));
    on('prev', () => this.nudge(-1));
    on('next', () => this.nudge(1));
    on('split', () => this.split());
    on('remove', () => this.remove());
    on('zoomIn', () => this.timeline.zoom(1.4));
    on('zoomOut', () => this.timeline.zoom(1 / 1.4));
    on('free', () => this.toggleFree());
    on('keys', () => $('help').showModal());
    $('showGrid').onchange = (e) => { this.stage.show.grid = e.target.checked; this.stage.request(); };
    $('showPoints').onchange = (e) => { this.stage.show.points = e.target.checked; this.stage.request(); };
    const mode = (m) => {
      this.stage.gizmo.setMode(m);
      for (const b of $('tools').children) b.setAttribute('aria-pressed', b.dataset.mode === m);
      this.stage.request();
    };
    for (const b of $('tools').children) b.onclick = () => mode(b.dataset.mode);
    mode('translate');
    new ResizeObserver(() => this.resize()).observe($('stagebox'));

    let down = null;
    $('stage').addEventListener('pointerdown', (e) => {
      down = this.stage.gizmo.axis && !this.stage.picking ? null : [e.clientX, e.clientY];
      const i = e.button || this.stage.picking || this.player.playing ? -1 : this.stage.grab(e);
      if (i < 0) return;
      down = null;
      let moved = false;
      const st = $('stage');
      st.setPointerCapture(e.pointerId);
      st.onpointermove = (m) => { moved = true; this.stage.dragVertex(i, m, m.shiftKey); };
      st.onpointerup = st.onpointercancel = () => { st.onpointermove = st.onpointerup = st.onpointercancel = null; if (moved) this.changed(); };
    });
    $('stage').addEventListener('pointerup', (e) => {
      if (!down || e.button || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 4) return;
      if (this.onpick) this.onpick(e);
      else { const id = this.stage.hit(e); this.select(id ? { object: id } : {}); }
    });

    addEventListener('keydown', (e) => {
      if (document.querySelector('dialog[open]')) return;
      const k = e.key.toLowerCase(), typing = e.target.matches?.('input[type=text], input[type=number]');
      if (e.ctrlKey || e.metaKey) {
        const f = { z: () => (e.shiftKey ? this.redo() : this.undo()), y: () => this.redo(), s: () => this.save(), o: () => this.openProject() }[k];
        if (f && !(typing && (k === 'z' || k === 'y'))) { e.preventDefault(); if (this.model.project.clips.length || k === 'o') f(); }
        return;
      }
      if (typing || e.altKey) return;
      if (e.target.matches?.('select, input[type=range]') && k.startsWith('arrow')) return;
      if (k === 'escape') { this.cancelPick(); return; }
      if (k === 'enter' && this.finishPick) { e.preventDefault(); this.finishPick(); return; }
      if (!this.model.project.clips.length) return;
      const f = {
        ' ': () => this.player.toggle(), arrowleft: () => this.nudge(e.shiftKey ? -this.model.project.fps : -1), arrowright: () => this.nudge(e.shiftKey ? this.model.project.fps : 1),
        home: () => this.player.seek(0), end: () => this.player.seek(this.model.duration), s: () => this.split(), delete: () => this.remove(), backspace: () => this.remove(),
        w: () => mode('translate'), e: () => mode('rotate'), r: () => mode('scale'), k: () => this.keyAll(), f: () => this.toggleFree(),
      }[k];
      if (f && !(e.repeat && !k.startsWith('arrow'))) { e.preventDefault(); if (k === ' ') document.activeElement?.blur(); f(); }
    });
    addEventListener('contextmenu', (e) => { if (!e.target.matches('input')) e.preventDefault(); });
    addEventListener('unhandledrejection', (e) => { console.error(e.reason); api('log', { message: e.reason?.stack || String(e.reason) }).catch(() => {}); });
  }
  nudge(n) { return this.player.seek(this.model.snap(this.player.time + n * this.model.frame())); }
}

window.prumo = new App();
