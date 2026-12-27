// Leitura de vídeo e áudio (Mediabunny + decodificador do próprio sistema).
import { Input, UrlSource, ALL_FORMATS, VideoSampleSink, AudioBufferSink } from '/vendor/mediabunny.min.mjs';

const EPS = 5e-4;

export class VideoFile {
  static async open(id) {
    const v = new VideoFile();
    v.id = id;
    v.input = new Input({ source: new UrlSource(`/media/${id}`, { maxCacheSize: 48 << 20 }), formats: ALL_FORMATS });
    if (!(await v.input.canRead())) throw new Error('Não reconheço o formato deste vídeo.');
    v.vt = await v.input.getPrimaryVideoTrack();
    if (!v.vt) throw new Error('Este arquivo não tem imagem de vídeo.');
    if (!(await v.vt.canDecode())) {
      const c = await v.vt.getCodec();
      throw new Error(c === 'hevc'
        ? 'Este vídeo usa HEVC (H.265) e o Windows está sem o decodificador. No celular, grave no modo "Mais compatível" (H.264).'
        : `O Windows não consegue abrir a imagem deste vídeo (${c || 'formato desconhecido'}).`);
    }
    v.width = await v.vt.getDisplayWidth();
    v.height = await v.vt.getDisplayHeight();
    v.t0 = await v.vt.getFirstTimestamp();        // todo tempo do Prumo conta a partir do primeiro quadro
    v.duration = (await v.vt.computeDuration()) - v.t0;
    const st = await v.vt.computePacketStats(200);
    v.fps = roundFps(st.averagePacketRate);
    v.video = new VideoSampleSink(v.vt);
    const at = await v.input.getPrimaryAudioTrack();
    if (at && (await at.canDecode())) {
      v.audio = new AudioBufferSink(at);
      v.rate = await at.getSampleRate();
      v.channels = await at.getNumberOfChannels();
    } else v.audio = null;
    v.audioProblem = !!at && !v.audio;
    return v;
  }
  sample(t) { return this.video.getSample(Math.max(0, t) + this.t0 + EPS); }
  samples(a, b) { return this.video.samples(a + this.t0 + EPS, b + this.t0 - EPS); }
  at(times) {
    const t0 = this.t0;
    return this.video.samplesAtTimestamps((function* () { for (const t of times) yield t + t0 + EPS; })());
  }
  time(sample) { return sample.timestamp - this.t0; }
  buffers(a, b) { return this.audio.buffers(Math.max(0, a + this.t0), b + this.t0); }

  // Miniaturas para a timeline.
  async thumbs(height, onthumb) {
    const n = Math.max(2, Math.min(48, Math.ceil(this.duration / 1.5)));
    const sink = new VideoSampleSink(this.vt);
    this.strip = { step: this.duration / n, images: [] };
    const times = Array.from({ length: n }, (_, i) => this.t0 + (i + 0.5) * this.strip.step);
    for await (const s of sink.samplesAtTimestamps(times)) {
      const c = document.createElement('canvas');
      c.height = height;
      c.width = Math.round((height * this.width) / this.height);
      if (s) { s.draw(c.getContext('2d'), 0, 0, c.width, c.height); s.close(); }
      this.strip.images.push(c);
      onthumb();
    }
  }
  close() { this.input.dispose(); }
}

function roundFps(f) {
  const std = [24000 / 1001, 24, 25, 30000 / 1001, 30, 48, 50, 60000 / 1001, 60];
  const s = std.reduce((a, b) => (Math.abs(b - f) < Math.abs(a - f) ? b : a));
  if (Math.abs(f - s) < 0.012 * s) return s;
  return Math.min(60, Math.max(10, Math.round(f)));
}
