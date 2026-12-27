// Reprodução e busca de quadros na timeline.

export class Player {
  constructor(model, stage, files) {
    this.model = model;
    this.stage = stage;
    this.files = files;      // id da mídia -> VideoFile
    this.time = 0;
    this.playing = false;
    this.run = 0;
    this.ontime = () => {};
    this.onstate = () => {};
    this.onerror = () => {};
  }

  // Vai para o instante T. Pedidos rápidos se juntam: só o último vale.
  seek(T) {
    const was = this.playing;
    if (was) this.pause();
    this.time = Math.max(0, Math.min(T, Math.max(0, this.model.duration - this.model.frame())));
    this.ontime(this.time);
    this.dirty = true;
    this.busy ??= this.#refresh().finally(() => { this.busy = null; });
    const p = this.busy;
    if (was) p.then(() => this.play());
    return p;
  }
  refresh() { return this.seek(this.time); }

  async #refresh() {
    while (this.dirty) {
      this.dirty = false;
      const e = this.model.at(this.time), f = e && this.files.get(e.clip.media);
      if (!f) { this.stage.clear(); continue; }
      try {
        const s = await f.sample(e.src);
        if (this.playing) { s?.close(); return; }
        this.show(s, e.clip, e.src);
      } catch (err) { if (this.files.get(e.clip.media) === f) this.onerror(err); }   // vídeo fechado ao trocar de projeto: normal
    }
  }

  show(sample, clip, src) {
    const mediaId = clip.media, m = this.model.media(mediaId), f = this.files.get(mediaId);
    if (!m || !f) { sample?.close(); return; }
    const shot = sample ? f.time(sample) : src;
    this.stage.setFrame(sample, m, this.playing ? shot : src, shot, clip.id);
    sample?.close();
    this.stage.request();
  }

  toggle() { return this.playing ? this.pause() : this.play(); }

  pause() {
    if (!this.playing) return;
    this.playing = this.stage.playing = false;
    this.run++;
    this.ctx?.close();
    this.ctx = null;
    this.onstate();
    this.refresh();
  }

  async play() {
    if (this.playing || !this.model.duration) return;
    if (this.time >= this.model.duration - this.model.frame() * 1.5) this.time = 0;
    this.playing = this.stage.playing = true;
    const run = ++this.run, from = this.time;
    this.onstate();
    const parts = this.model.layout().filter((e) => e.end > from + 1e-6)
      .map((e) => ({ clip: e.clip, start: Math.max(e.start, from), end: e.end, src: e.clip.in + Math.max(0, from - e.start) }));
    const open = (p) => {
      if (!p || p.it) return;
      p.it = this.files.get(p.clip.media).samples(p.src, p.clip.out);
      p.first = p.it.next();
      p.first.catch(() => {});
    };
    try {
      open(parts[0]);
      await parts[0].first;
      if (run !== this.run) { this.#drop(parts, 0); return; }
      const sound = parts.some((p) => this.files.get(p.clip.media).audio && p.clip.vol > 0);
      let now;
      if (sound) {
        const ctx = this.ctx = new AudioContext({ latencyHint: 'interactive' });
        await ctx.resume();
        const t0 = ctx.currentTime + 0.12;
        now = () => from + ctx.currentTime - t0 - (ctx.outputLatency || 0);
        this.#sound(parts, run, ctx, t0 - from).catch(this.onerror);
      } else {
        const t0 = performance.now();
        now = () => from + (performance.now() - t0) / 1000;
      }
      for (let i = 0; i < parts.length; i++) {
        const p = parts[i], off = p.start - p.src, file = this.files.get(p.clip.media);
        open(p);
        let next = await p.first, cur = null;
        while (run === this.run) {
          const T = now();
          if (T >= p.end) break;
          if (p.end - T < 1.2) open(parts[i + 1]);
          while (!next.done && file.time(next.value) + off <= T) {
            cur?.close();
            cur = next.value;
            next = await p.it.next();
          }
          if (run !== this.run) break;
          if (cur) { this.show(cur, p.clip, p.src); cur = null; }
          if (T > this.time) { this.time = T; this.ontime(T); }
          await new Promise(requestAnimationFrame);
        }
        cur?.close();
        if (!next.done) next.value?.close();
        await p.it.return();
        if (run !== this.run) { this.#drop(parts, i + 1); return; }
      }
      this.time = this.model.duration;
      this.pause();
    } catch (e) {
      if (run === this.run) { this.pause(); this.onerror(e); }
    }
  }

  // Fecha os clipes abertos com antecedência que não chegaram a tocar.
  async #drop(parts, i) {
    for (; i < parts.length; i++) {
      if (!parts[i].it) continue;
      const r = await parts[i].first.catch(() => null);
      r?.value?.close();
      await parts[i].it.return();
    }
  }

  async #sound(parts, run, ctx, shift) {
    for (const p of parts) {
      const f = this.files.get(p.clip.media);
      if (!f.audio || !p.clip.vol) continue;
      const g = ctx.createGain();
      g.gain.value = p.clip.vol;
      g.connect(ctx.destination);
      const off = p.start - p.src;
      for await (const b of f.buffers(p.src, p.clip.out)) {
        if (run !== this.run) return;
        const t = b.timestamp - f.t0, skip = Math.max(0, p.src - t), end = Math.min(b.duration, p.clip.out - t);
        if (end <= skip) continue;
        const n = ctx.createBufferSource();
        n.buffer = b.buffer;
        n.connect(g);
        const when = shift + t + skip + off, late = Math.max(0, ctx.currentTime - when);
        if (end - skip - late > 0) n.start(when + late, skip + late, end - skip - late);
        while (run === this.run && when - ctx.currentTime > 1.5) await new Promise((r) => setTimeout(r, 200));
      }
    }
  }
}
