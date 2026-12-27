// Efeitos na imagem (2D) e remaster. Cada efeito é uma lista de passos de shader.
// Tudo depende só do tempo do vídeo: a prévia e o MP4 saem iguais.
import * as THREE from 'three';

const HEAD = `
varying vec2 vUv;
uniform sampler2D tIn, tBase;      // passo anterior; entrada do efeito
uniform vec2 px, dir;
uniform vec4 p, q;
uniform vec3 wb;
uniform float time, aspect;
vec3 T(vec2 v){ return texture2D(tIn, clamp(v, 0., 1.)).rgb; }
vec3 B(vec2 v){ return texture2D(tBase, clamp(v, 0., 1.)).rgb; }
float lum(vec3 c){ return dot(c, vec3(.2126, .7152, .0722)); }
float rnd(vec2 v){ vec3 a = fract(vec3(v.xyx)*.1031); a += dot(a, a.yzx + 33.33); return fract((a.x + a.y)*a.z); }
float wave(float t, float s){ float i = floor(t), f = fract(t); f = f*f*(3. - 2.*f); return mix(rnd(vec2(i, s)), rnd(vec2(i + 1., s)), f)*2. - 1.; }
vec3 sat(vec3 c, float k){ return mix(vec3(lum(c)), c, k); }
vec3 curve(vec3 c, float k){ c = clamp(c, 0., 1.); vec3 s = c*c*(3. - 2.*c); return mix(c, k > 0. ? s : vec3(.5) + (c - .5)*.4, abs(k)); }
`;
// Desfoque gaussiano separável; p.x = raio em alturas da imagem.
const blur = (dir) => ({ dir, code: `vec3 fx(vec2 v){
  vec3 s = vec3(0.); float w = 0.; float r = max(R, px.y*.01);
  for (int i = -14; i <= 14; i++){ float x = float(i)/14., g = exp(-4.5*x*x); s += T(v + dir*vec2(aspect, 1.)*x*r)*g; w += g; }
  return s/w; }` });
const soft = (dir, R, half) => { const b = blur(dir); return { ...b, half, code: b.code.replace('R,', `${R},`) }; };

const CODE = {
  cor: [`vec3 fx(vec2 v){ vec3 c = T(v); c *= exp2(p.x*1.5); c *= vec3(1. + .22*p.w, 1. + .02*p.w, 1. - .22*p.w);
    return sat(curve(c, p.y), 1. + p.z*(p.z > 0. ? 1.2 : 1.)); }`],
  cinema: [`vec3 fx(vec2 v){ vec3 c = T(v), g = curve(c, .45); float l = lum(g);
    g += mix(vec3(-.045, .012, .06), vec3(.06, .012, -.05), smoothstep(.15, .75, l)); return mix(c, sat(g, .92), p.x); }`],
  pb: [`vec3 fx(vec2 v){ vec3 c = T(v); return mix(c, curve(vec3(dot(c, vec3(.35, .5, .15))), .3), p.x); }`],
  sepia: [`vec3 fx(vec2 v){ vec3 c = T(v); float l = lum(c); return mix(c, mix(vec3(.13, .08, .05), vec3(1., .92, .74), l), p.x); }`],
  brilho: [
    { half: true, code: `vec3 fx(vec2 v){ vec3 c = (T(v + px*vec2(.5)) + T(v - px*vec2(.5)) + T(v + px*vec2(.5, -.5)) + T(v - px*vec2(.5, -.5)))*.25; float l = max(c.r, max(c.g, c.b)); return c*smoothstep(p.y*.9, p.y*.9 + .25, l); }` },
    soft([1, 0], '.05', true), soft([0, 1], '.05', true),
    `vec3 fx(vec2 v){ vec3 c = B(v), g = clamp(T(v)*p.x*1.1, 0., 1.); return 1. - (1. - clamp(c, 0., 1.))*(1. - g); }`],
  desfoque: [soft([1, 0], 'p.x*p.x*.12'), soft([0, 1], 'p.x*p.x*.12')],
  vinheta: [`vec3 fx(vec2 v){ vec2 d = (v - .5)*vec2(1., mix(1., aspect, .4))*1.35; return T(v)*(1. - p.x*smoothstep(.15, 1., dot(d, d)*1.6)); }`],
  grao: [`vec3 fx(vec2 v){ vec3 c = T(v); vec2 g = floor(v/(px.y*max(1., 1./px.y/1080.)*vec2(aspect, 1.)));
    float n = rnd(g + floor(time*24.)*17.13) + rnd(g*1.7 + floor(time*24.)*5.7) - 1.; return c + n*p.x*.22*(1. - .6*lum(c)); }`],
  separa: [`vec3 fx(vec2 v){ vec2 d = (v - .5)*p.x*.05; return vec3(T(v + d).r, T(v).g, T(v - d).b); }`],
  glitch: [`vec3 fx(vec2 v){ float k = floor(time*12.), on = step(1. - p.x*.8, rnd(vec2(k, 3.)));
    float b = floor(v.y*(6. + 26.*rnd(vec2(k, 7.)))), s = (rnd(vec2(b, k)) - .5)*step(.62, rnd(vec2(b + 9., k)))*p.x*.28*on;
    vec2 u = vec2(fract(v.x + s), v.y); float e = p.x*.012*on + p.x*.002;
    vec3 c = vec3(T(u + vec2(e, 0.)).r, T(u).g, T(u - vec2(e, 0.)).b); return c*(1. - p.x*.16*step(.5, fract(v.y/px.y/max(4., 1./px.y/180.)))); }`],
  mosaico: [`vec3 fx(vec2 v){ if (p.x < .004) return T(v); vec2 n = vec2(1., aspect)*mix(240., 12., sqrt(p.x)), a = floor(v*n); vec3 s = vec3(0.);
    for (int i = 0; i < 4; i++) for (int j = 0; j < 4; j++) s += T((a + (vec2(float(i), float(j)) + .5)/4.)/n); return s/16.; }`],
  neon: [`vec3 fx(vec2 v){ vec2 e = px*max(1., 1./px.y/720.); vec3 c = T(v);
    vec3 gx = T(v + vec2(e.x, 0.)) - T(v - vec2(e.x, 0.)), gy = T(v + vec2(0., e.y)) - T(v - vec2(0., e.y));
    float g = smoothstep(.06, .5, sqrt(dot(gx, gx) + dot(gy, gy))); vec3 h = .5 + .5*cos(6.283*(v.x*.6 + v.y*.4 + time*.08 + vec3(0., .33, .67)));
    return mix(c, c*.12 + h*g*1.5, p.x); }`],
  quadro: [`vec3 fx(vec2 v){ vec2 s = vec2(1., aspect), d = (v - .5 - p.yz)*s; float a = p.w*.0174533, c = cos(a), k = sin(a);
    vec2 u = vec2(c*d.x + k*d.y, c*d.y - k*d.x)/p.x/s + .5; return u == clamp(u, 0., 1.) ? T(u) : vec3(0.); }`],
  tremor: [`vec3 fx(vec2 v){ float t = time*mix(1.5, 14., p.y), f = p.x*.05; vec2 s = vec2(1., aspect), d = (v - .5)*s;
    float a = wave(t*.8, 5.)*f*.6, c = cos(a), k = sin(a), z = 1. + f*4.2;
    return T(vec2(c*d.x + k*d.y, c*d.y - k*d.x)/z/s + .5 + vec2(wave(t, 1.), wave(t*1.13, 2.))*f*vec2(1., 1.)); }`],
  fade: [`vec3 fx(vec2 v){ return T(v)*(1. - p.x); }`],

  // ---- remaster
  // Filtro bilateral: alisa o ruído e respeita as bordas.
  r_limpar: [`vec3 fx(vec2 v){ vec3 c = T(v), s = vec3(0.); float w = 0., k = .5/pow(.012 + p.x*.075, 2.);
    for (int i = -3; i <= 3; i++) for (int j = -3; j <= 3; j++){ vec2 o = vec2(float(i), float(j)); vec3 n = T(v + o*px), d = n - c;
      float g = exp(-dot(o, o)*.11 - dot(d, d)*k); s += n*g; w += g; } return s/w; }`],
  // Níveis automáticos (iguais no clipe inteiro, para não piscar), contraste local e cores.
  r_tom: [soft([1, 0], '.045', true), soft([0, 1], '.045', true), `vec3 fx(vec2 v){ vec3 c = B(v);
    float d = lum(c) - lum(T(v)); c += clamp(d, -.16, .16)*p.x*.8;
    vec3 a = pow(clamp((c*wb - q.x)/(q.y - q.x), 0., 1.), vec3(q.z)); c = mix(c, a, p.y);
    float s = max(c.r, max(c.g, c.b)) - min(c.r, min(c.g, c.b)); return clamp(sat(c, 1. + p.z*.8*(1. - clamp(s*1.3, 0., 1.))), 0., 1.); }`],
  // Nitidez que se segura nas bordas fortes, para não criar halos.
  r_nitidez: [`vec3 fx(vec2 v){ vec3 c = T(v), n = T(v + vec2(0., px.y)), s = T(v - vec2(0., px.y)), e = T(v + vec2(px.x, 0.)), w = T(v - vec2(px.x, 0.));
    vec3 lo = min(c, min(min(n, s), min(e, w))), hi = max(c, max(max(n, s), max(e, w)));
    vec3 k = -sqrt(clamp(min(lo, 1. - hi)/max(hi, .001), 0., 1.))*mix(0., .2, p.x); return clamp((c + (n + s + e + w)*k)/(1. + 4.*k), 0., 1.); }`],
  copia: [`vec3 fx(vec2 v){ return T(v); }`],
};

export class FxChain {
  constructor() {
    this.pool = [];
    this.mats = new Map();
    this.scene = new THREE.Scene();
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
    this.mesh.frustumCulled = false;
    this.scene.add(this.mesh);
    this.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  }

  // Alvo livre do tamanho pedido. Os que sobraram de outro tamanho são descartados.
  target(w, h, avoid = []) {
    let t = this.pool.find((x) => x.width === w && x.height === h && !avoid.includes(x.texture));
    if (!t) {
      t = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, depthBuffer: false });
      this.pool.push(t);
    }
    return t;
  }
  trim(w, h) {
    const hw = Math.ceil(w / 2), hh = Math.ceil(h / 2);
    this.pool = this.pool.filter((t) => {
      const keep = (t.width === w && t.height === h) || (t.width === hw && t.height === hh);
      if (!keep) t.dispose();
      return keep;
    });
  }

  #mat(type, i) {
    const id = `${type}:${i}`;
    if (!this.mats.has(id)) {
      const s = CODE[type][i], code = s.code || s;
      const U = { tIn: null, tBase: null, px: new THREE.Vector2(), dir: new THREE.Vector2(...(s.dir || [0, 0])), p: new THREE.Vector4(), q: new THREE.Vector4(), wb: new THREE.Vector3(1, 1, 1), time: 0, aspect: 1, rect: new THREE.Vector4(0, 0, 1, 1) };
      this.mats.set(id, new THREE.ShaderMaterial({
        vertexShader: 'varying vec2 vUv; uniform vec4 rect; void main(){ vUv = uv; gl_Position = vec4((rect.xy + uv*rect.zw)*2. - 1., 0., 1.); }',
        fragmentShader: `${HEAD}${code}\nvoid main(){ gl_FragColor = vec4(fx(vUv), 1.); }`,
        uniforms: Object.fromEntries(Object.entries(U).map(([k, value]) => [k, { value }])),
        depthTest: false, depthWrite: false, toneMapped: false,
      }));
    }
    return this.mats.get(id);
  }

  // steps: [{ type, p: [4 números], q, wb }]. Devolve a textura final.
  run(r, input, w, h, steps, time) {
    let base = input;
    for (const s of steps) {
      let tex = base;
      CODE[s.type].forEach((c, i) => {
        const m = this.#mat(s.type, i), u = m.uniforms;
        const W = c.half ? Math.ceil(w / 2) : w, H = c.half ? Math.ceil(h / 2) : h, out = this.target(W, H, [base, tex]);
        u.tIn.value = tex;
        u.tBase.value = base;
        u.px.value.set(1 / w, 1 / h);
        u.p.value.fromArray([...s.p, 0, 0, 0, 0]);
        if (s.q) u.q.value.fromArray(s.q);
        if (s.wb) u.wb.value.fromArray(s.wb);
        u.time.value = time;
        u.aspect.value = h / w;
        this.mesh.material = m;
        r.setRenderTarget(out);
        r.render(this.scene, this.cam);
        tex = out.texture;
      });
      base = tex;
    }
    return base;
  }

  // Desenha na tela, dentro da área do vídeo.
  blit(r, tex, rect) {
    const m = this.#mat('copia', 0);
    m.uniforms.tIn.value = tex;
    m.uniforms.rect.value.copy(rect);
    this.mesh.material = m;
    r.setRenderTarget(null);
    r.render(this.scene, this.cam);
  }
}

export function remasterSteps(R) {
  const a = R.auto || { lo: 0, hi: 1, gamma: 1, wb: [1, 1, 1] }, out = [];
  if (R.limpar > 0) out.push({ type: 'r_limpar', p: [R.limpar] });
  if (R.detalhe > 0 || R.luz > 0 || R.cor > 0) out.push({ type: 'r_tom', p: [R.detalhe, R.luz, R.cor], q: [a.lo, a.hi, a.gamma, 0], wb: a.wb });
  if (R.nitidez > 0) out.push({ type: 'r_nitidez', p: [R.nitidez] });
  return out;
}

// Mede luz e cor em várias imagens do clipe e calcula uma correção só, moderada.
export function analyse(images) {
  const W = 64, H = 36, c = new OffscreenCanvas(W, H), g = c.getContext('2d', { willReadFrequently: true });
  const hist = new Float64Array(256), sum = [0, 0, 0];
  let n = 0, mid = 0;
  for (const im of images) {
    g.drawImage(im, 0, 0, W, H);
    const d = g.getImageData(0, 0, W, H).data;
    for (let i = 0; i < d.length; i += 4) {
      const l = 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
      hist[Math.min(255, Math.round(l))]++;
      n++;
      const s = Math.max(d[i], d[i + 1], d[i + 2]) - Math.min(d[i], d[i + 1], d[i + 2]);
      if (s < 24 && l > 50 && l < 235) { mid++; for (let k = 0; k < 3; k++) sum[k] += d[i + k]; }   // tons quase cinza
    }
  }
  if (!n) return { lo: 0, hi: 1, gamma: 1, wb: [1, 1, 1] };
  const at = (f) => { let a = 0; for (let i = 0; i < 256; i++) { a += hist[i]; if (a >= n * f) return i / 255; } return 1; };
  const lo = Math.min(0.06, at(0.003) * 0.7), hi = Math.max(0.72, at(0.996)), m = Math.min(0.9, Math.max(0.05, (at(0.5) - lo) / (hi - lo)));
  const gamma = Math.min(1.25, Math.max(0.62, Math.log(0.46) / Math.log(m)));
  let wb = [1, 1, 1];
  if (mid > n * 0.03) {
    const avg = (sum[0] + sum[1] + sum[2]) / 3;
    wb = sum.map((x) => 1 + Math.min(0.07, Math.max(-0.07, (avg / x - 1) * 0.5)));
  }
  return { lo, hi, gamma: 1 + (gamma - 1) * 0.7, wb };
}
