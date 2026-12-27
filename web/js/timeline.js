// Timeline: régua, clipes com miniaturas, faixas de objetos e o fio de prumo (cursor).

const PAD = 14, CLIP_H = 58, ROW_H = 26;
const el = (cls, parent, text) => {
  const e = document.createElement('div');
  e.className = cls;
  if (text != null) e.textContent = text;
  parent?.append(e);
  return e;
};
export const clock = (t, fps) => {
  const f = Math.round(t * fps), s = Math.floor(f / fps + 1e-6), r = Math.round(f - s * fps);
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}.${String(Math.max(0, r)).padStart(2, '0')}`;
};

export class Timeline {
  constructor(root, names, app) {
    this.root = root;
    this.names = names;
    this.app = app;
    this.pps = 0;             // pixels por segundo; 0 = ajustar à janela
    root.addEventListener('wheel', (e) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      this.zoom(e.deltaY < 0 ? 1.2 : 1 / 1.2, e.clientX);
    }, { passive: false });
    root.addEventListener('scroll', () => { names.scrollTop = root.scrollTop; });
    new ResizeObserver(() => this.render()).observe(root);
  }

  get scale() {
    const d = this.app.model.duration || 10;
    this.fit = Math.max(2, (this.root.clientWidth - PAD * 2 - 24) / d);
    return Math.max(this.pps || this.fit, this.fit);
  }
  zoom(k, clientX) {
    const b = this.root.getBoundingClientRect(), x = clientX == null ? this.app.player.time * this.scale + PAD - this.root.scrollLeft : clientX - b.left;
    const t = (x + this.root.scrollLeft - PAD) / this.scale;
    this.pps = Math.min(400, this.scale * k);
    if (this.pps <= this.fit) this.pps = 0;
    this.render();
    this.root.scrollLeft = t * this.scale + PAD - x;
  }
  timeAt(clientX) {
    return Math.max(0, (clientX - this.root.getBoundingClientRect().left + this.root.scrollLeft - PAD) / this.scale);
  }

  cursor(T) {
    if (!this.line) return;
    const x = PAD + T * this.scale;
    this.line.style.transform = `translateX(${x}px)`;
    if (this.app.player.playing) {
      const v = x - this.root.scrollLeft;
      if (v > this.root.clientWidth - 40 || v < 0) this.root.scrollLeft = x - 60;
    }
  }

  render() {
    if (this.dragging) return;
    const { model, sel } = this.app, s = this.scale, layout = model.layout(), dur = model.duration;
    const keepX = this.root.scrollLeft, keepY = this.root.scrollTop;
    this.root.textContent = '';
    this.names.textContent = '';
    const body = el('tl-body', this.root);
    body.style.width = `${PAD * 2 + dur * s}px`;

    const ruler = el('tl-ruler', body);
    const step = [0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 30, 60, 120, 300, 600].find((x) => x * s > 62) || 1200;
    for (let t = 0; t <= dur + 1e-6 && dur; t += step) {
      const k = el('tl-tick', ruler, step < 1 ? `${t.toFixed(1).replace('.', ',')}s` : `${Math.floor(t / 60)}:${String(Math.round(t % 60)).padStart(2, '0')}`);
      k.style.left = `${PAD + t * s}px`;
    }
    this.#scrub(ruler);

    el('tl-name', this.names, '').style.height = '26px';
    const vn = el('tl-name', this.names, 'Vídeo');
    vn.style.height = `${CLIP_H}px`;
    const row = el('tl-clips', body);
    row.style.height = `${CLIP_H}px`;
    if (!layout.length) el('tl-empty', row, 'Importe um vídeo para começar.');
    layout.forEach((e, i) => this.#clip(row, e, i, s, sel));

    for (const o of model.project.objects) {
      const n = el(`tl-name obj${sel.object === o.id ? ' on' : ''}`, this.names, o.name);
      n.style.height = `${ROW_H}px`;
      n.title = o.name;
      n.onclick = () => this.app.select({ object: o.id });
      const r = el(`tl-row${sel.object === o.id ? ' on' : ''}`, body);
      r.style.height = `${ROW_H}px`;
      r.onpointerdown = (ev) => { if (ev.target === r) this.app.select({ object: o.id }); };
      for (const e of layout) {
        if (e.clip.media !== o.media) continue;
        const span = el('tl-span', r);
        span.style.left = `${PAD + e.start * s}px`;
        span.style.width = `${(e.end - e.start) * s}px`;
        for (const t of model.keyTimes(o)) {
          if (t < e.clip.in - 1e-4 || t > e.clip.out + 1e-4) continue;
          this.#key(r, o, t, e, s);
        }
      }
    }
    this.line = el('tl-plumb', body);
    el('tl-bob', this.line);
    this.#scrub(this.line.firstChild);
    this.cursor(this.app.player.time);
    this.root.scrollLeft = keepX;
    this.root.scrollTop = this.names.scrollTop = keepY;
  }

  #scrub(e) {
    e.addEventListener('pointerdown', (ev) => {
      if (ev.button) return;
      ev.preventDefault();
      const go = (x) => this.app.player.seek(this.app.model.snap(this.timeAt(x.clientX)));
      this.#drag(ev, go);
      go(ev);
    });
  }

  // Arrasta sem redesenhar a timeline no meio do gesto.
  #drag(ev, move, done) {
    const mv = (e) => move(e);
    const up = (e) => {
      removeEventListener('pointermove', mv);
      removeEventListener('pointerup', up);
      removeEventListener('pointercancel', up);
      this.dragging = false;
      done?.(e);
    };
    this.dragging = true;
    addEventListener('pointermove', mv);
    addEventListener('pointerup', up);
    addEventListener('pointercancel', up);
  }

  #clip(row, e, i, s, sel) {
    const { model, player } = this.app, { clip } = e, m = model.media(clip.media), f = this.app.files.get(clip.media);
    const c = el(`tl-clip${sel.clip === clip.id ? ' on' : ''}`, row);
    c.dataset.id = clip.id;
    const place = (left, w) => { c.style.left = `${PAD + left * s}px`; c.style.width = `${Math.max(3, w * s - 1)}px`; };
    place(e.start, e.end - e.start);
    if (f?.strip) {
      const w = Math.min(4000, Math.max(3, Math.round((e.end - e.start) * s))), cv = document.createElement('canvas');
      cv.width = w;
      cv.height = CLIP_H;
      const g = cv.getContext('2d'), tw = (CLIP_H * m.width) / m.height, per = (e.end - e.start) / w;
      for (let x = 0; x < w; x += tw) {
        const im = f.strip.images[Math.min(f.strip.images.length - 1, Math.floor((clip.in + (x + tw / 2) * per) / f.strip.step))];
        if (im) g.drawImage(im, x, 0, tw, CLIP_H);
      }
      c.append(cv);
    }
    const lab = el('tl-label', c, m.name);
    // Marcas dos keyframes de efeitos do clipe
    for (const t of new Set((clip.fx || []).flatMap((q) => model.keyTimes(q)))) {
      if (t < clip.in - 1e-4 || t > clip.out + 1e-4) continue;
      const k = el('tl-fxkey', c);
      k.style.left = `${(t - clip.in) * s}px`;
    }
    if (clip.fx?.length || clip.remaster) lab.textContent += '  ✦';
    if (model.trackOf(m.id)) { lab.classList.add('tracked'); lab.title = 'Câmera rastreada'; }

    c.addEventListener('pointerdown', (ev) => {
      if (ev.button || ev.target.classList.contains('tl-edge')) return;
      const x0 = ev.clientX;
      let moved = false, to = i;
      this.app.select({ clip: clip.id }, true);
      this.root.querySelectorAll('.tl-clip.on').forEach((k) => k.classList.remove('on'));
      c.classList.add('on');
      this.#drag(ev, (k) => {
        if (!moved && Math.abs(k.clientX - x0) < 5) return;
        moved = true;
        c.classList.add('drag');
        c.style.transform = `translateX(${k.clientX - x0}px)`;
        const T = this.timeAt(k.clientX), l = model.layout();
        to = l.filter((q) => (q.start + q.end) / 2 < T).length;
      }, (k) => {
        if (moved) { model.moveClip(clip.id, to); model.commit(); this.app.refresh(); } else player.seek(model.snap(this.timeAt(k.clientX)));
        this.app.select({ clip: clip.id });
      });
    });
    for (const side of ['in', 'out']) {
      const h = el(`tl-edge ${side}`, c);
      h.title = 'Arraste para encurtar ou alongar';
      h.addEventListener('pointerdown', (ev) => {
        if (ev.button) return;
        ev.stopPropagation();
        const x0 = ev.clientX, a = clip.in, b = clip.out;
        this.app.select({ clip: clip.id }, true);
        player.pause();
        this.#drag(ev, (k) => {
          const d = model.snap((k.clientX - x0) / s);
          model.trim(clip, side, side === 'in' ? a + d : b + d);
          place(e.start + (side === 'in' ? clip.in - a : 0), clip.out - clip.in);
          player.seek(side === 'in' ? e.start : e.start + clip.out - clip.in - model.frame());
        }, () => { model.commit(); this.app.refresh(); });
      });
    }
  }

  #key(row, o, t, e, s) {
    const { model, player } = this.app;
    const k = el('tl-key', row);
    k.title = 'Keyframe: clique para ir até ele, arraste para mudar o momento';
    const x = (src) => PAD + (e.start + src - e.clip.in) * s;
    k.style.left = `${x(t)}px`;
    k.addEventListener('pointerdown', (ev) => {
      if (ev.button) return;
      ev.stopPropagation();
      const x0 = ev.clientX, keys = [];
      for (const p in o.keys) for (const q of o.keys[p]) if (Math.abs(q.t - t) < 1e-4) keys.push([p, q]);
      let nt = t;
      this.app.select({ object: o.id }, true);
      this.#drag(ev, (m) => {
        if (Math.abs(m.clientX - x0) < 3 && nt === t) return;
        nt = Math.min(e.clip.out - model.frame(), Math.max(e.clip.in, t + model.snap((m.clientX - x0) / s)));
        k.style.left = `${x(nt)}px`;
      }, () => {
        if (nt !== t) {
          for (const [p, q] of keys) {
            o.keys[p] = o.keys[p].filter((z) => z === q || Math.abs(z.t - nt) > model.frame() * 0.5);
            q.t = nt;
            o.keys[p].sort((a, b) => a.t - b.t);
          }
          model.commit();
        }
        player.seek(e.start + nt - e.clip.in);
        this.app.select({ object: o.id });
      });
    });
  }
}
