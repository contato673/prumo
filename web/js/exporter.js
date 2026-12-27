// Exportação: cada quadro passa pelo mesmo compose() da prévia e vai para um MP4.
import { Output, Mp4OutputFormat, StreamTarget, CanvasSource, AudioBufferSource, canEncodeVideo, canEncodeAudio } from '/vendor/mediabunny.min.mjs';
import { api, send } from './api.js';

export class Cancelled extends Error {}

export async function exportVideo({ model, stage, files, height, quality, path, name, onprogress, signal }) {
  const p = model.project, fps = p.fps;
  const even = (x) => Math.max(2, Math.round(x / 2) * 2);
  const H = even(Math.min(height || p.height, p.height * 2)), W = even((p.width * H) / p.height);
  const bitrate = Math.round(W * H * fps * (quality === 'high' ? 0.22 : 0.12));
  if (!(await canEncodeVideo('avc', { width: W, height: H, bitrate, frameRate: fps }))) {
    throw new Error(`O Windows não consegue gravar MP4 (H.264) em ${W}×${H}. Tente um tamanho menor.`);
  }
  const layout = model.layout();
  const sources = layout.map((e) => files.get(e.clip.media));
  const withSound = layout.some((e, i) => sources[i].audio && e.clip.vol > 0);
  const rate = withSound ? Math.min(48000, Math.max(44100, sources.find((s) => s.audio).rate)) : 0;
  if (withSound && !(await canEncodeAudio('aac', { numberOfChannels: 2, sampleRate: rate, bitrate: 192000 }))) {
    throw new Error('O Windows não consegue gravar o áudio (AAC). Zere o volume dos clipes para exportar sem som.');
  }

  await stage.prepare();
  const broken = p.objects.find((o) => o.on && stage.live.get(o.id)?.failed);
  if (broken) throw new Error(`O modelo "${broken.name}" não carregou. Remova-o ou importe de novo antes de exportar.`);

  const job = await api('export/begin', { path, name });
  if (job.cancelled) return null;
  const check = () => { if (signal.aborted) throw new Cancelled(); };
  const old = [stage.canvas.width, stage.canvas.height];
  let output, ok = false;
  try {
    stage.exporting = true;
    stage.setSize(W, H);
    output = new Output({
      format: new Mp4OutputFormat(),
      target: new StreamTarget(new WritableStream({
        write: (c) => send(`export/write?id=${job.id}&pos=${c.position}`, c.data),
      }), { chunked: true, chunkSize: 4 << 20 }),
    });
    const video = new CanvasSource(stage.canvas, { codec: 'avc', bitrate, keyFrameInterval: 2 });
    output.addVideoTrack(video, { frameRate: fps });
    let audio;
    if (withSound) output.addAudioTrack(audio = new AudioBufferSource({ codec: 'aac', bitrate: 192000 }));
    await output.start();

    // Som e imagem andam juntos para o arquivo não precisar segurar um deles na memória.
    const total = Math.max(1, Math.round(model.duration * fps));
    let sound = audio ? soundChunks(layout, sources, rate, model.duration) : null, soundUntil = 0;
    let n = 0;
    for (let i = 0; i < layout.length; i++) {
      const e = layout[i], times = [], n0 = n;
      const end = i === layout.length - 1 ? total : Math.round(e.end * fps);
      for (let k = n; k < end; k++) times.push(Math.min(e.clip.out - 1e-4, Math.max(e.clip.in, e.clip.in + k / fps - e.start)));
      const media = model.media(e.clip.media);
      for await (const s of sources[i].at(times)) {
        if (signal.aborted) { s?.close(); check(); }
        const t = n / fps, src = times[n - n0];
        while (sound && soundUntil < t + 1) {
          const c = await sound.next();
          if (c.done) { sound = null; break; }
          await audio.add(c.value);
          soundUntil += c.value.duration;
        }
        stage.setFrame(s, media, src, s ? sources[i].time(s) : src, e.clip.id);
        s?.close();
        stage.compose();
        await video.add(t, 1 / fps);
        n++;
        if (n % 5 === 0) onprogress(n / total, n, total);
      }
    }
    while (sound) {
      const c = await sound.next();
      if (c.done) break;
      await audio.add(c.value);
    }
    check();
    await output.finalize();
    ok = true;
  } finally {
    stage.exporting = false;
    stage.setSize(...old);
    if (!ok) await output?.cancel().catch(() => {});
    await api('export/end', { id: job.id, ok });
  }
  onprogress(1, 1, 1);
  return { path: job.path, width: W, height: H, fps, seconds: model.duration };
}

// Mistura o som em blocos de 5 s, com silêncio onde não há áudio.
async function* soundChunks(layout, sources, rate, duration) {
  const STEP = 5, total = Math.round(duration * rate);
  for (let a = 0; a < total; a += STEP * rate) {
    const len = Math.min(STEP * rate, total - a), t = a / rate, end = t + len / rate;
    const ctx = new OfflineAudioContext(2, len, rate);
    for (let i = 0; i < layout.length; i++) {
      const { clip, start, end: stop } = layout[i], f = sources[i];
      if (!f.audio || !clip.vol || stop <= t || start >= end) continue;
      const g = ctx.createGain();
      g.gain.value = clip.vol;
      g.connect(ctx.destination);
      const from = clip.in + Math.max(t, start) - start, to = clip.in + Math.min(end, stop) - start;
      for await (const b of f.buffers(from, to)) {
        const bt = b.timestamp - f.t0, x = Math.max(from, bt), y = Math.min(to, bt + b.duration);
        if (y <= x) continue;
        const s = ctx.createBufferSource();
        s.buffer = b.buffer;
        s.connect(g);
        s.start(x - clip.in + start - t, x - bt, y - x);
      }
    }
    yield await ctx.startRendering();
  }
}
