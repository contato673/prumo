// Palco: junta o vídeo com os modelos 3D vistos pela câmera rastreada.
// A prévia e o MP4 passam pelo mesmo caminho (compose), por isso saem iguais.
import * as THREE from 'three';
import { GLTFLoader } from '/vendor/GLTFLoader.js';
import { clone as cloneRig } from '/vendor/SkeletonUtils.js';
import { OrbitControls } from '/vendor/OrbitControls.js';
import { TransformControls } from '/vendor/TransformControls.js';
import { RoomEnvironment } from '/vendor/RoomEnvironment.js';
import { cameraAt, isFx3d, isMask } from './model.js';
import { FxChain, remasterSteps } from './fx.js';
import { FX } from './fx-list.js';
import { makeEffect } from './particles.js';

const RAD = Math.PI / 180;
const ACCENT = 0xff7a33, TRACK = 0x62d0c3;

const VERT = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }';
const FRAG = `
varying vec2 vUv;
uniform sampler2D tVideo, tCg;
uniform vec4 rect;            // área do vídeo dentro do quadro
uniform bool hasCg;
uniform float k1, focal, aspect, over;
vec3 neutral(vec3 c){          // Khronos PBR Neutral: segura brancos estourados sem mudar as cores
  float x = min(c.r, min(c.g, c.b));
  float o = x < .08 ? x - 6.25*x*x : .04;
  c -= o;
  float p = max(c.r, max(c.g, c.b));
  if (p < .76) return c;
  float n = 1. - .0576 / (p + .24 - .76);
  c *= n / p;
  return mix(c, vec3(n), 1. - 1./(.15*(p - n) + 1.));
}
vec3 srgb(vec3 c){ return mix(c*12.92, 1.055*pow(max(c, 0.), vec3(1./2.4)) - .055, step(.0031308, c)); }
void main(){
  vec2 v = (vUv - rect.xy) / rect.zw;
  if (v.x < 0. || v.y < 0. || v.x > 1. || v.y > 1.) { gl_FragColor = vec4(0.,0.,0.,1.); return; }
  vec3 base = texture2D(tVideo, v).rgb;
  if (hasCg) {
    vec2 s = vec2(1., aspect) / focal, d = (v - .5) * s, u = d;
    for (int i = 0; i < 6; i++) u = d / (1. + k1*dot(u, u));   // mesma distorção da lente
    vec4 c = texture2D(tCg, u / s / over + .5);
    if (c.a > .0005) base = srgb(neutral(c.rgb / c.a)) * c.a + base * (1. - c.a);
  }
  gl_FragColor = vec4(base, 1.);
}`;

export class Stage {
  constructor(canvas, model) {
    this.canvas = canvas;
    this.model = model;
    const r = this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFShadowMap;
    r.autoClear = false;
    r.debug.onShaderError = (gl, prog, vs, fs) => console.error('shader', gl.getShaderInfoLog(vs), gl.getShaderInfoLog(fs));

    // Cena final
    this.scene = new THREE.Scene();
    const pm = new THREE.PMREMGenerator(r);
    this.scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
    this.sun = new THREE.DirectionalLight(0xffffff, 2);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.radius = 3;
    this.floor = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), new THREE.ShadowMaterial({ opacity: 0.5 }));
    this.floor.rotation.x = -Math.PI / 2;
    this.floor.receiveShadow = true;
    this.group = new THREE.Group();
    this.scene.add(this.sun, this.sun.target, this.floor, this.group);
    this.cam = new THREE.PerspectiveCamera(50, 1, 0.02, 2000);
    this.rt = new THREE.WebGLRenderTarget(8, 8, { type: THREE.HalfFloatType, samples: 4 });

    // Composição
    this.frame = document.createElement('canvas');
    this.fctx = this.frame.getContext('2d', { alpha: false });
    this.ftex = new THREE.CanvasTexture(this.frame);
    this.ftex.generateMipmaps = false;
    this.ftex.minFilter = THREE.LinearFilter;
    this.mat = new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: FRAG, depthTest: false, depthWrite: false, toneMapped: false,
      uniforms: {
        tVideo: { value: this.ftex }, tCg: { value: this.rt.texture }, rect: { value: new THREE.Vector4(0, 0, 1, 1) },
        hasCg: { value: false }, k1: { value: 0 }, focal: { value: 1 }, aspect: { value: 1 }, over: { value: 1 },
      },
    });
    this.quad = new THREE.Scene();
    const q = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.mat);
    q.frustumCulled = false;
    this.quad.add(q);
    this.flat = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.chain = new FxChain();
    this.full = new THREE.Vector4(0, 0, 1, 1);
    this.rect = new THREE.Vector4(0, 0, 1, 1);
    this.clipId = null;
    this.bypass = false;       // "ver o original"

    // Ajudas de edição: nunca aparecem na exportação
    this.ui = new THREE.Scene();
    this.uiCam = new THREE.PerspectiveCamera(50, 1, 0.02, 2000);
    this.grid = new THREE.GridHelper(20, 20, 0xffffff, 0xffffff);
    this.grid.material.transparent = true;
    this.grid.material.opacity = 0.28;
    this.points = new THREE.Points(new THREE.BufferGeometry(),
      new THREE.PointsMaterial({ size: 4, sizeAttenuation: false, color: TRACK, transparent: true, opacity: 0.85 }));
    this.points.frustumCulled = false;
    this.path = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: ACCENT }));
    this.path.frustumCulled = false;
    this.camMark = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0xffffff }));
    this.camMark.frustumCulled = false;
    this.box = new THREE.BoxHelper(new THREE.Object3D(), ACCENT);
    this.marks = new THREE.Group();
    // Contorno da máscara: linha e pontos que se arrastam
    this.outline = new THREE.LineLoop(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: ACCENT }));
    this.dots = new THREE.Points(this.outline.geometry, new THREE.PointsMaterial({ size: 9, sizeAttenuation: false, color: 0xffffff }));
    this.outline.frustumCulled = this.dots.frustumCulled = false;
    this.outline.visible = this.dots.visible = false;
    this.ui.add(this.grid, this.points, this.path, this.camMark, this.box, this.marks, this.outline, this.dots);
    this.show = { grid: true, points: true };
    this.free = false;

    this.freeCam = new THREE.PerspectiveCamera(45, 1, 0.05, 3000);
    this.orbit = new OrbitControls(this.freeCam, canvas);
    this.orbit.enabled = false;
    this.orbit.addEventListener('change', () => this.free && this.request());

    this.proxy = new THREE.Object3D();
    this.proxy.rotation.order = 'YXZ';
    this.ui.add(this.proxy);
    this.gizmo = new TransformControls(this.uiCam, canvas);
    this.gizmo.setSize(0.85);
    this.ui.add(this.gizmo.getHelper());
    this.gizmo.addEventListener('dragging-changed', (e) => {
      this.orbit.enabled = this.free && !e.value;
      if (!e.value) this.model.commit();
    });
    this.gizmo.addEventListener('objectChange', () => this.#fromGizmo());
    this.gizmo.addEventListener('change', () => this.request());

    this.loader = new GLTFLoader();
    this.models = new Map();   // id do arquivo -> promessa do glTF
    this.live = new Map();     // id do objeto -> nó na cena
    this.selected = null;
    this.media = null;         // vídeo na tela
    this.src = this.shot = 0;  // instantes no vídeo de origem
    this.rectPx = [0, 0, 1, 1];
    this.onmissing = () => {};
    this.onedit = () => {};
    this.setSize(1280, 720);
  }

  setSize(w, h) {
    if (this.canvas.width === w && this.canvas.height === h) return;
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(w, h, false);
  }

  request() {
    if (this.pending || this.exporting) return;
    this.pending = requestAnimationFrame(() => { this.pending = 0; if (!this.exporting) this.draw(); });
  }

  // Guarda a imagem do vídeo que será o fundo. sample = VideoSample do Mediabunny.
  // src = instante da animação; shot = instante do quadro mostrado (escolhe a câmera).
  setFrame(sample, media, src, shot = src, clipId = null) {
    const W = this.canvas.width, H = this.canvas.height;
    const s = Math.min(W / media.width, H / media.height);
    const w = Math.max(2, Math.round(media.width * s)), h = Math.max(2, Math.round(media.height * s));
    if (this.frame.width !== w || this.frame.height !== h) {
      this.frame.width = w;
      this.frame.height = h;
      this.ftex.dispose();
      this.fctx.imageSmoothingQuality = w > media.width ? 'high' : 'low';   // ampliar pede mais cuidado
    }
    this.clipId = clipId;
    if (sample) sample.draw(this.fctx, 0, 0, w, h);
    this.ftex.needsUpdate = true;
    this.media = media;
    this.src = src;
    this.shot = shot;
    this.rectPx = [(W - w) / 2, (H - h) / 2, w, h];
    this.rect.set((W - w) / 2 / W, (H - h) / 2 / H, w / W, h / H);
  }
  clear() { this.media = null; this.request(); }

  // ---------------------------------------------------------------- objetos
  async prepare() {   // espera todos os modelos (a exportação não pode sair com objeto faltando)
    this.#sync(this.model.project.objects);
    await Promise.all([...this.live.values()].map((n) => n.ready));
  }

  #sync(objects) {
    const ids = new Set(objects.map((o) => o.id));
    for (const [id, n] of this.live) {
      const o = this.model.object(id);
      if (ids.has(id) && n.model === o.model) continue;
      this.group.remove(n.root);
      n.root.traverse((m) => {
        if (!m.isMesh) return;
        [].concat(m.material).forEach((x) => x.dispose());
        if (n.mask || n.effect) m.geometry.dispose();
      });
      this.live.delete(id);
    }
    for (const o of objects) if (!this.live.has(o.id)) this.#create(o);
  }

  #create(o) {
    const root = new THREE.Group();
    root.rotation.order = 'YXZ';
    root.userData.object = o.id;
    const n = { root, model: o.model, mats: [], mixer: null, opacity: 1 };
    this.live.set(o.id, n);
    this.group.add(root);
    if (isFx3d(o)) {
      const e = makeEffect(o.model.slice(7));
      n.effect = e;
      root.add(e.group);
      n.ready = Promise.resolve();
      return;
    }
    if (isMask(o)) {
      // Só escreve profundidade: o que fica atrás dela some e aparece o vídeo.
      n.mask = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.DoubleSide }));
      n.mask.renderOrder = -10;
      n.mask.frustumCulled = false;
      root.add(n.mask);
      n.ready = Promise.resolve();
      return;
    }
    n.ready = this.#load(o.model).then(({ scene, animations }) => {
      const inner = cloneRig(scene);
      inner.traverse((m) => {
        if (!m.isMesh) return;
        m.castShadow = m.receiveShadow = true;
        const one = (x) => { const c = x.clone(); n.mats.push({ m: c, t: x.transparent, o: x.opacity }); return c; };
        m.material = Array.isArray(m.material) ? m.material.map(one) : one(m.material);
      });
      // Tamanho inicial confortável e base apoiada no chão.
      inner.updateMatrixWorld(true);
      const b = new THREE.Box3().setFromObject(inner), size = b.getSize(new THREE.Vector3()), c = b.getCenter(new THREE.Vector3());
      const fit = 1.8 / Math.max(size.x, size.y, size.z, 1e-6);
      const wrap = new THREE.Group();
      wrap.scale.setScalar(fit);
      wrap.position.set(-c.x * fit, -b.min.y * fit, -c.z * fit);
      wrap.add(inner);
      root.add(wrap);
      if (animations.length) {
        n.mixer = new THREE.AnimationMixer(inner);
        animations.forEach((a) => n.mixer.clipAction(a).play());
      }
      this.request();
    }).catch((e) => { n.failed = true; this.onmissing(o, e); });
  }

  #load(model) {
    if (!this.models.has(model)) {
      let p;
      if (model.startsWith('forma:')) {
        const g = { cubo: () => new THREE.BoxGeometry(1, 1, 1), esfera: () => new THREE.SphereGeometry(0.5, 64, 32),
          cone: () => new THREE.ConeGeometry(0.5, 1.2, 64) }[model.slice(6)]();
        const s = new THREE.Group();
        s.add(new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: 0xff7a33, roughness: 0.45 })));
        p = Promise.resolve({ scene: s, animations: [] });
      } else {
        const m = this.model.media(model);
        p = this.loader.loadAsync(`/media/${model}/${encodeURIComponent(m.name)}`);
        p.catch(() => this.models.delete(model));
      }
      this.models.set(model, p);
    }
    return this.models.get(model);
  }

  // Pontos do contorno no mundo, já com o ajuste de distância.
  maskPoints(o, t = this.src) {
    const v = this.model.value(o, 'shape', t), c = v.slice(0, 3), k = o.push || 1, pts = [];
    for (let i = 3; i < v.length; i += 3) pts.push([0, 1, 2].map((j) => c[j] + (v[i + j] - c[j]) * k));
    return { c, pts };
  }
  #shape(o, n, t) {
    n.root.visible = o.on;
    const { c, pts } = this.maskPoints(o, t), P = pts.map((p) => new THREE.Vector3(...p)), C = new THREE.Vector3(...c);
    const f = P.reduce((a, p) => a.add(p), new THREE.Vector3()).divideScalar(P.length).sub(C).normalize();
    const x = new THREE.Vector3(0, 1, 0).cross(f).normalize(), y = f.clone().cross(x);
    const flat = P.map((p) => { const d = p.clone().sub(C), z = Math.max(1e-4, d.dot(f)); return new THREE.Vector2(d.dot(x) / z, d.dot(y) / z); });
    const g = n.mask.geometry;
    g.setAttribute('position', new THREE.Float32BufferAttribute(pts.flat(), 3));
    g.setIndex(THREE.ShapeUtils.triangulateShape(flat, []).flat());
    g.computeBoundingSphere();
    g.computeBoundingBox();
  }

  #pose(o, n, t) {
    if (n.mask) { this.#shape(o, n, t); return; }
    const v = (p) => this.model.value(o, p, t);
    n.root.position.fromArray(v('pos'));
    const r = v('rot');
    n.root.rotation.set(r[0] * RAD, r[1] * RAD, r[2] * RAD, 'YXZ');
    n.root.scale.setScalar(Math.max(1e-4, v('scale')[0]));
    const op = Math.min(1, Math.max(0, v('opacity')[0]));
    n.root.visible = o.on && op > 0.002;
    if (n.effect) {
      const u = n.effect.u, f = o.fx;
      u.time.value = (t - (n.effect.def.once ? f.t0 ?? 0 : 0)) * f.speed;
      u.amount.value = v('amount')[0];
      u.size.value = f.size;
      u.alpha.value = op;
      u.color.value.set(f.color || n.effect.def.color);
      return;
    }
    if (op !== n.opacity || n.mats.length !== n.nm) {
      n.opacity = op;
      n.nm = n.mats.length;
      for (const x of n.mats) {
        x.m.opacity = x.o * op;
        const tr = x.t || op < 1;
        if (x.m.transparent !== tr) { x.m.transparent = tr; x.m.needsUpdate = true; }
      }
    }
    if (n.mixer) n.mixer.setTime(t);
  }

  // ---------------------------------------------------------------- desenho
  get track() { return this.media && this.model.trackOf(this.media.id); }
  get pose() { return cameraAt(this.track, this.shot); }

  #setup() {
    const p = this.model.project, L = p.light;
    this.#sync(p.objects);
    const mine = p.objects.filter((o) => this.media && o.media === this.media.id);
    const box = new THREE.Box3();
    for (const o of p.objects) {
      const n = this.live.get(o.id);
      if (!mine.includes(o)) { n.root.visible = false; continue; }
      this.#pose(o, n, this.src);
      if (n.root.visible && !n.effect && !n.mask) box.expandByObject(n.root);
    }
    if (box.isEmpty()) box.set(new THREE.Vector3(-1, 0, -1), new THREE.Vector3(1, 1, 1));
    const s = box.getBoundingSphere(new THREE.Sphere()), R = Math.max(0.5, s.radius);
    const el = L.el * RAD, az = L.az * RAD;
    const dir = new THREE.Vector3(Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az));
    this.sun.intensity = L.power;
    this.sun.target.position.copy(s.center);
    this.sun.position.copy(s.center).addScaledVector(dir, R * 6);
    const c = this.sun.shadow.camera;
    c.left = c.bottom = -R * 1.05;
    c.right = c.top = R * 1.05;
    c.near = R * 0.5;
    c.far = R * 6 + R * 14;
    c.updateProjectionMatrix();
    this.sun.shadow.normalBias = R * 0.004;
    this.scene.environmentIntensity = L.ambient;
    this.floor.material.opacity = L.shadow;
    return mine;
  }

  #aim(cam, track, pose, W, H, over) {
    // focal vem em larguras de imagem; W e H são a área coberta, em unidades da largura do vídeo.
    cam.aspect = W / H;
    cam.fov = (2 * Math.atan((H * over) / 2 / track.focal)) / RAD;
    cam.position.fromArray(pose);
    cam.quaternion.fromArray(pose, 3);
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld(true);
  }

  // Largura de um pixel a um metro da câmera, para riscos finos não piscarem.
  #pixel(cam, h) {
    const x = (2 * Math.tan((cam.fov * RAD) / 2)) / h;
    for (const n of this.live.values()) if (n.effect) n.effect.u.pix.value = x;
  }

  // Imagem final, sem ajudas. É a única função usada pela exportação.
  // steady: mostra sem zoom nem tremor, para a pessoa posicionar coisas na cena.
  compose(steady = false) {
    const r = this.renderer, u = this.mat.uniforms;
    if (!this.media) { r.setRenderTarget(null); r.setClearColor(0x000000, 1); r.clear(); return null; }
    const mine = this.#setup(), tr = this.track, pose = this.pose;
    const cg = !!pose && mine.some((o) => !isMask(o) && this.live.get(o.id).root.visible);
    const clip = this.model.clip(this.clipId), [, , vw, vh] = this.rectPx;
    this.chain.trim(vw, vh);
    const fix = !this.bypass && clip?.remaster ? remasterSteps(clip.remaster) : [];
    const fx = this.bypass ? [] : (clip?.fx || []).filter((e) => e.on && !(steady && FX[e.type].geo));
    this.zoomed = fx.find((e) => e.type === 'quadro') || null;
    u.tVideo.value = fix.length ? this.chain.run(r, this.ftex, vw, vh, fix, this.src) : this.ftex;
    if (cg) {
      const a = this.media.height / this.media.width, over = Math.abs(tr.k1) > 1e-5 ? 1.12 : 1;
      const w = Math.round(this.rectPx[2] * over), h = Math.round(this.rectPx[3] * over);
      if (this.rt.width !== w || this.rt.height !== h) this.rt.setSize(w, h);
      this.#aim(this.cam, tr, pose, 1, a, over);
      this.#pixel(this.cam, h);
      r.setRenderTarget(this.rt);
      r.setClearColor(0x000000, 0);
      r.clear();
      r.render(this.scene, this.cam);
      u.k1.value = tr.k1;
      u.focal.value = tr.focal;
      u.aspect.value = a;
      u.over.value = over;
    }
    u.hasCg.value = cg;
    let out = null;
    if (fx.length) {
      const t = this.chain.target(vw, vh, [u.tVideo.value]);
      u.rect.value.copy(this.full);
      r.setRenderTarget(t);
      r.render(this.quad, this.flat);
      out = this.chain.run(r, t.texture, vw, vh, fx.map((e) => ({
        type: e.type, p: Object.keys(FX[e.type].params).map((k) => this.model.value(e, k, this.src)[0]),
      })), this.src);
    }
    r.setRenderTarget(null);
    r.setClearColor(0x000000, 1);
    r.clear();
    if (out) this.chain.blit(r, out, this.rect);
    else { u.rect.value.copy(this.rect); r.render(this.quad, this.flat); }
    return pose;
  }

  draw() {
    const tr = this.track, r = this.renderer, steady = !this.playing && !!(this.picking || this.selected);
    if (this.free && tr) this.#drawFree();
    else this.compose(steady);
    const pose = tr && this.pose;
    // Com zoom ou tremor na imagem, a grade e os pontos ficariam fora do lugar.
    const moved = !this.free && !steady && !this.bypass && (this.model.clip(this.clipId)?.fx || []).some((e) => e.on && FX[e.type].geo);
    if (!tr || (!pose && !this.free) || this.playing || moved) { this.gizmo.enabled = false; return; }

    const W = this.canvas.width, H = this.canvas.height, cam = this.free ? this.freeCam : this.uiCam;
    if (!this.free) this.#aim(cam, tr, pose, W / this.rectPx[2], H / this.rectPx[2], 1);
    this.#helpers(tr, pose);
    this.gizmo.camera = cam;
    const o = this.model.object(this.selected), n = o && this.live.get(o.id);
    const mine = !!n && n.root.visible && o.media === this.media.id, can = mine && !n.mask;
    const line = this.sketch || (mine && n.mask ? this.maskPoints(o).pts : null);
    this.outline.visible = this.dots.visible = !!line?.length;
    if (line?.length) this.outline.geometry.setAttribute('position', new THREE.Float32BufferAttribute(line.flat(), 3));
    this.gizmo.enabled = can && !this.picking;
    if (can && !this.picking) {
      if (!this.gizmo.dragging) {
        this.proxy.position.copy(n.root.position);
        this.proxy.rotation.copy(n.root.rotation);
        this.proxy.scale.copy(n.root.scale);
      }
      if (this.gizmo.object !== this.proxy) this.gizmo.attach(this.proxy);
      this.box.visible = true;
      this.box.setFromObject(n.root);
    } else { this.gizmo.detach(); this.box.visible = false; }
    r.clearDepth();
    r.render(this.ui, cam);
  }

  #drawFree() {
    const r = this.renderer;
    this.#setup();
    this.freeCam.aspect = this.canvas.width / this.canvas.height;
    this.freeCam.updateProjectionMatrix();
    this.#pixel(this.freeCam, this.canvas.height);
    r.setRenderTarget(null);
    r.setClearColor(0x20221f, 1);
    r.clear();
    for (const n of this.live.values()) if (n.mask) n.mask.visible = false;   // aqui só o contorno interessa
    r.render(this.scene, this.freeCam);
    for (const n of this.live.values()) if (n.mask) n.mask.visible = true;
  }

  #helpers(tr, pose) {
    if (this.shown !== tr) {
      this.shown = tr;
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(tr.points.flatMap((p) => p.slice(0, 3)), 3));
      this.points.geometry.dispose();
      this.points.geometry = g;
      this.shownAt = null;
      this.path.geometry.dispose();
      this.path.geometry = new THREE.BufferGeometry().setFromPoints(
        tr.cams.filter(Boolean).map((c) => new THREE.Vector3(c[0], c[1], c[2])));
    }
    this.grid.visible = this.show.grid;
    this.points.visible = !this.picking?.outline && (this.show.points || this.free || !!this.picking);
    // Na imagem, só os pontos vistos neste instante; na vista 3D, todos.
    const at = this.free ? 'all' : this.shot;
    if (at !== this.shownAt) {
      this.shownAt = at;
      const idx = [];
      tr.points.forEach((p, i) => { if (this.free || this.#seen(p)) idx.push(i); });
      this.points.geometry.setIndex(idx);
    }
    this.path.visible = this.free;
    this.camMark.visible = this.free && !!pose;
    if (this.camMark.visible) {
      const x = 0.4 / tr.focal, y = (x * tr.height) / tr.width, z = -0.8;
      const c = [[-x, -y, z], [x, -y, z], [x, y, z], [-x, y, z]], o = [0, 0, 0], v = [];
      for (let i = 0; i < 4; i++) v.push(...o, ...c[i], ...c[i], ...c[(i + 1) % 4]);
      this.camMark.geometry.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
      this.camMark.position.fromArray(pose);
      this.camMark.quaternion.fromArray(pose, 3);
    }
  }

  // Projetos antigos não têm esses instantes: nesse caso todo ponto vale.
  #seen(p) { return p.length < 8 || (this.shot >= p[6] - 0.25 && this.shot <= p[7] + 0.25); }

  setFree(on) {
    this.free = on && !!this.track;
    this.orbit.enabled = this.free;
    if (this.free && !this.freeReady) {
      this.freeCam.position.set(12, 11, 16);
      this.orbit.target.set(0, 0, 0);
      this.orbit.update();
      this.freeReady = true;
    }
    this.request();
  }

  #fromGizmo() {
    const o = this.model.object(this.selected);
    if (!o || !this.gizmo.dragging) return;
    const m = this.gizmo.mode, p = this.proxy;
    if (m === 'translate') this.model.set(o, 'pos', p.position.toArray(), this.src);
    else if (m === 'rotate') {
      // Mantém o número de voltas: 350° para 10° vira 370°.
      const old = this.model.value(o, 'rot', this.src);
      const now = [p.rotation.x, p.rotation.y, p.rotation.z].map((x, i) => {
        const d = x / RAD;
        return d + 360 * Math.round((old[i] - d) / 360);
      });
      this.model.set(o, 'rot', now, this.src);
    } else {
      const old = this.model.value(o, 'scale', this.src)[0];
      const s = p.scale.toArray().reduce((a, b) => (Math.abs(b - old) > Math.abs(a - old) ? b : a));
      p.scale.setScalar(Math.max(0.01, s));
      this.model.set(o, 'scale', [Math.max(0.01, s)], this.src);
    }
    this.onedit();
    this.request();
  }

  // ---------------------------------------------------------------- cliques
  #ray(ev) {
    const b = this.canvas.getBoundingClientRect(), tr = this.track;
    let x = ((ev.clientX - b.left) / b.width) * 2 - 1, y = 1 - ((ev.clientY - b.top) / b.height) * 2;
    if (this.zoomed && !this.free) [x, y] = this.#unzoom(x, y);
    const cam = this.free ? this.freeCam : this.uiCam;
    if (!this.free && tr) {   // desfaz a distorção da lente
      const s = this.canvas.width / this.rectPx[2] / 2 / tr.focal, a = this.canvas.height / this.canvas.width;
      const d = [x * s, y * s * a];
      let u = d;
      for (let i = 0; i < 6; i++) { const k = 1 + tr.k1 * (u[0] ** 2 + u[1] ** 2); u = [d[0] / k, d[1] / k]; }
      x = u[0] / s;
      y = u[1] / s / a;
    }
    const rc = new THREE.Raycaster();
    rc.setFromCamera(new THREE.Vector2(x, y), cam);
    return { rc, cam, ndc: [x, y], px: b.width };
  }

  // Desfaz o "Zoom e enquadramento" para o clique acertar o que se vê.
  #unzoom(x, y) {
    const R = this.rect, [z, px, py, g] = ['zoom', 'x', 'y', 'giro'].map((k) => this.model.value(this.zoomed, k, this.src)[0]);
    const a = this.rectPx[3] / this.rectPx[2], c = Math.cos(g * RAD), s = Math.sin(g * RAD);
    const dx = ((x + 1) / 2 - R.x) / R.z - 0.5 - px, dy = (((y + 1) / 2 - R.y) / R.w - 0.5 - py) * a;
    const u = (c * dx + s * dy) / z + 0.5, v = (c * dy - s * dx) / z / a + 0.5;
    return [(u * R.z + R.x) * 2 - 1, (v * R.w + R.y) * 2 - 1];
  }

  // Direção no mundo do ponto clicado, a uma distância provisória: serve para desenhar o contorno.
  direction(ev, dist = 10) {
    if (!this.track || !this.pose) return null;
    const { rc } = this.#ray(ev);
    return rc.ray.origin.clone().addScaledVector(rc.ray.direction, dist).toArray();
  }

  // Dá profundidade ao contorno com os pontos rastreados que estão dentro dele.
  liftOutline(pts) {
    const c = new THREE.Vector3().fromArray(this.pose), cam = this.uiCam, f = cam.getWorldDirection(new THREE.Vector3());
    const ndc = (p) => new THREE.Vector3(...p).project(cam), poly = pts.map(ndc), inside = [];
    for (const p of this.track.points) {
      if (!this.#seen(p)) continue;
      const q = ndc(p.slice(0, 3));
      if (q.z > 1 || q.z < -1) continue;
      let on = false;
      for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
        const a = poly[i], b = poly[j];
        if ((a.y > q.y) !== (b.y > q.y) && q.x < ((b.x - a.x) * (q.y - a.y)) / (b.y - a.y) + a.x) on = !on;
      }
      if (on) inside.push({ x: q.x, y: q.y, d: new THREE.Vector3(...p.slice(0, 3)).sub(c).dot(f) });
    }
    let depth;
    if (inside.length >= 4) {
      const s = inside.map((p) => p.d).sort((a, b) => a - b), lo = s[Math.floor(s.length * 0.15)], hi = s[Math.floor(s.length * 0.75)];
      depth = (q) => {
        let a = 0, w = 0;
        for (const p of inside) { const k = 1 / ((p.x - q.x) ** 2 + (p.y - q.y) ** 2 + 0.002); a += k * Math.min(hi, Math.max(lo, p.d)); w += k; }
        return a / w;
      };
    } else {
      // Sem pontos dentro: usa o lugar em que a base do contorno toca o chão.
      const low = pts[poly.reduce((m, q, i) => (q.y < poly[m].y ? i : m), 0)], d = new THREE.Vector3(...low).sub(c);
      const t = d.y < -1e-3 ? -c.y / d.y : 1, z = Math.min(200, t * d.dot(f));
      depth = () => z;
    }
    return { sure: inside.length >= 4, v: [...c.toArray(), ...pts.flatMap((p, i) => {
      const d = new THREE.Vector3(...p).sub(c);
      return c.clone().addScaledVector(d, depth(poly[i]) / d.dot(f)).toArray();
    })] };
  }

  // Vértice da máscara escolhida perto do mouse (ou -1).
  grab(ev) {
    const o = this.model.object(this.selected);
    if (!o || !isMask(o) || this.free || !this.pose || o.media !== this.media?.id) return -1;
    const { cam, ndc, px } = this.#ray(ev), a = this.canvas.height / this.canvas.width;
    let best = -1, bd = 12;
    this.maskPoints(o).pts.forEach((p, i) => {
      const q = new THREE.Vector3(...p).project(cam), d = Math.hypot(q.x - ndc[0], (q.y - ndc[1]) * a) * px * 0.5;
      if (d < bd) { bd = d; best = i; }
    });
    return best;
  }
  // Leva o vértice até o mouse, na mesma distância, e grava o contorno neste instante.
  dragVertex(i, ev, all) {
    const o = this.model.object(this.selected), { pts } = this.maskPoints(o), c = new THREE.Vector3().fromArray(this.pose);
    const { rc, cam } = this.#ray(ev), f = cam.getWorldDirection(new THREE.Vector3()), old = new THREE.Vector3(...pts[i]);
    const now = c.clone().addScaledVector(rc.ray.direction, old.clone().sub(c).dot(f) / rc.ray.direction.dot(f)), d = now.clone().sub(old);
    const k = o.push || 1, v = c.toArray();
    pts.forEach((p, j) => { const q = new THREE.Vector3(...p); if (all || j === i) q.add(d); v.push(...c.clone().addScaledVector(q.sub(c), 1 / k).toArray()); });
    this.model.set(o, 'shape', v, this.src);
    this.request();
  }

  // Objeto sob o mouse.
  hit(ev) {
    if (!this.track || (!this.pose && !this.free)) return null;
    const h = this.#ray(ev).rc.intersectObject(this.group, true).find((i) => {
      for (let o = i.object; o; o = o.parent) if (!o.visible) return false;
      return true;
    });
    let o = h && h.object;
    while (o && !o.userData.object) o = o.parent;
    return o ? o.userData.object : null;
  }

  // Ponto da cena sob o mouse: um ponto rastreado bem perto, senão o plano do chão.
  spot(ev, onlyPoints = false) {
    const tr = this.track;
    if (!tr || (!this.pose && !this.free)) return null;
    const { rc, cam, ndc, px } = this.#ray(ev), v = new THREE.Vector3();
    const aspect = this.canvas.height / this.canvas.width;
    let best = null, bd = onlyPoints ? 40 : 9;
    for (const p of tr.points) {
      if (!this.free && !this.#seen(p)) continue;
      v.set(p[0], p[1], p[2]).project(cam);
      if (v.z > 1 || v.z < -1) continue;
      const d = Math.hypot(v.x - ndc[0], (v.y - ndc[1]) * aspect) * px * 0.5;
      if (d < bd) { bd = d; best = p.slice(0, 3); }
    }
    if (best) return best;
    if (onlyPoints) return null;
    const g = rc.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), v);
    return g && g.distanceTo(cam.position) < 300 ? g.toArray() : null;
  }

  mark(points) {
    this.marks.clear();
    for (const p of points) {
      const m = new THREE.Points(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(...p)]),
        new THREE.PointsMaterial({ color: ACCENT, size: 12, sizeAttenuation: false }));
      m.frustumCulled = false;
      this.marks.add(m);
    }
    this.request();
  }
}
