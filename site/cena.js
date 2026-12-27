// Cena da abertura: usa o rastreamento feito pelo próprio Prumo e os mesmos efeitos do programa.
// Depois de mudar este arquivo, refaça o cena.min.js:  npx esbuild site/cena.js --bundle --minify --format=esm --alias:three=./web/vendor/three.module.js --outfile=site/cena.min.js
import * as THREE from 'three';
import { makeEffect } from '../web/js/particles.js';

const palco = document.getElementById('palco'), video = palco.querySelector('video'), tela = palco.querySelector('canvas');
const calmo = matchMedia('(prefers-reduced-motion:reduce)').matches;
const EFEITOS = [['fogo', 'Fogo'], ['explosao', 'Explosão'], ['fumaca', 'Fumaça'], ['magia', 'Luzes mágicas'], ['neve', 'Neve'], ['chuva', 'Chuva']];

async function comeca() {
  const dados = await (await fetch('img/cena.json')).json(), N = dados.cams.length;
  const r = new THREE.WebGLRenderer({ canvas: tela, alpha: true, antialias: false });
  r.shadowMap.enabled = true; r.autoClear = false; r.setClearColor(0, 0);
  const cena = new THREE.Scene(), cam = new THREE.PerspectiveCamera(2 * Math.atan(9 / 32 / dados.focal) * 180 / Math.PI, 16 / 9, 0.05, 500);
  const sol = new THREE.DirectionalLight(0xffffff, 2.6); sol.position.set(-1, 8, 5); sol.target.position.set(-2, 0, 0); sol.castShadow = true; sol.shadow.mapSize.set(1024, 1024);
  Object.assign(sol.shadow.camera, { left: -6, right: 6, top: 6, bottom: -6, near: 1, far: 20 }); sol.shadow.radius = 4;
  cena.add(sol, sol.target, new THREE.HemisphereLight(0xe8f2ff, 0x4f6b3a, 2.2));
  const chao = new THREE.Mesh(new THREE.PlaneGeometry(80, 80), new THREE.ShadowMaterial({ opacity: 0.42 })); chao.rotation.x = -Math.PI / 2; chao.receiveShadow = true; cena.add(chao);

  // Contorno da igreja: só escreve profundidade, então esconde o que estiver atrás.
  const v = dados.igreja, P = []; for (let i = 0; i < v.length; i += 3) P.push(new THREE.Vector3(v[i], v[i + 1], v[i + 2]));
  const g = new THREE.BufferGeometry().setFromPoints(P); g.setIndex(THREE.ShapeUtils.triangulateShape(P.map((p) => new THREE.Vector2(p.x, p.y)), []).flat());
  const mascara = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.DoubleSide })); mascara.renderOrder = -10; cena.add(mascara);

  // Prumo gigante
  const peso = new THREE.Group(), perfil = [[0, -0.95], [0.05, -0.86], [0.36, 0.02], [0.4, 0.06], [0.4, 0.24], [0.36, 0.28], [0.12, 0.32], [0.1, 0.44], [0, 0.44]].map((p) => new THREE.Vector2(...p));
  const corpo = new THREE.Mesh(new THREE.LatheGeometry(perfil, 40), new THREE.MeshStandardMaterial({ color: 0xff6a1f, roughness: 0.42, metalness: 0.1 }));
  const anel = new THREE.Mesh(new THREE.CylinderGeometry(0.415, 0.415, 0.07, 40), new THREE.MeshStandardMaterial({ color: 0xf4efe2, roughness: 0.5 })); anel.position.y = 0.15;
  peso.add(corpo, anel); peso.traverse((m) => { m.castShadow = true; }); peso.scale.setScalar(1.05); cena.add(peso);

  const pontos = new THREE.Points(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(dados.pontos.flat(), 3)),
    new THREE.PointsMaterial({ color: 0x62d0c3, size: 4, sizeAttenuation: false, transparent: true, opacity: 0.8, depthWrite: false })); pontos.frustumCulled = false; cena.add(pontos);

  // Mesma composição do programa: junta em luz linear e só no fim converte para a tela.
  const rt = new THREE.WebGLRenderTarget(8, 8, { type: THREE.HalfFloatType, samples: 4 });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, blending: THREE.NoBlending, toneMapped: false, uniforms: { t: { value: rt.texture } },
    vertexShader: 'varying vec2 u; void main(){ u = uv; gl_Position = vec4(position.xy, 0., 1.); }',
    fragmentShader: `varying vec2 u; uniform sampler2D t; void main(){ vec4 c = texture2D(t, u); float a = clamp(c.a, 0., 1.); vec3 l = clamp(c.rgb/max(a, .0005), 0., 1.);
      gl_FragColor = vec4(mix(l*12.92, 1.055*pow(l, vec3(1./2.4)) - .055, step(.0031308, l))*a, a); }` })); quad.frustumCulled = false;
  const fim = new THREE.Scene().add(quad), plana = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  let efeito = null, tipo = null, nasce = 0, lugar = new THREE.Vector3(-0.3, 0, 4.2); const inicio = performance.now();
  const troca = (k) => { if (efeito) { cena.remove(efeito.group); efeito.group.traverse((m) => { m.geometry?.dispose(); m.material?.dispose(); }); } tipo = k; efeito = k ? makeEffect(k) : null;
    if (efeito) { cena.add(efeito.group); nasce = performance.now(); } for (const b of grupo.children) b.setAttribute('aria-pressed', b.dataset.k === k); if (video.paused) desenha(video.currentTime); };

  const mede = () => { const w = palco.clientWidth, d = Math.min(devicePixelRatio, 1.5), W = Math.min(1920, Math.round(w * d)); r.setSize(W, Math.round(W * 9 / 16), false); rt.setSize(W, Math.round(W * 9 / 16)); };
  function desenha(tempo) {
    const n = Math.round(tempo * 25 - 0.01) % (2 * N - 2), c = dados.cams[n < N ? n : 2 * N - 2 - n]; if (!c) return;
    cam.position.fromArray(c); cam.quaternion.fromArray(c, 3); cam.updateMatrixWorld();
    const s = calmo ? 3.2 : (performance.now() - inicio) / 1000, a = s * 0.85 + 0.6;
    peso.position.set(-1.75 + Math.cos(a) * 2.5, 1.95 + Math.sin(s * 1.3) * 0.12, 0.1 + Math.sin(a) * 2.3); peso.rotation.set(Math.sin(a) * 0.1, a * 1.4, -Math.cos(a) * 0.1);
    pontos.material.opacity = calmo ? 0.6 : 0.62 + 0.25 * Math.sin(s * 2.2); pontos.geometry.setDrawRange(0, calmo ? 1e4 : s * 260);
    if (efeito) { const u = efeito.u, q = (performance.now() - nasce) / 1000; efeito.group.position.copy(efeito.def.area ? new THREE.Vector3(-1, 0, 0) : lugar); efeito.group.scale.setScalar(efeito.def.area ? 1 : 0.95);
      u.time.value = efeito.def.once ? (calmo ? 0.5 : q % 3.2) : q + 3; u.pix.value = 2 * Math.tan(cam.fov * Math.PI / 360) / r.domElement.height; }
    r.setRenderTarget(rt); r.clear(); r.render(cena, cam); r.setRenderTarget(null); r.clear(); r.render(fim, plana);
  }

  const caixa = document.getElementById('escolha'), grupo = caixa.querySelector('div');
  for (const [k, nome] of EFEITOS) { const b = document.createElement('button'); b.type = 'button'; b.textContent = nome; b.dataset.k = k; b.setAttribute('aria-pressed', false); b.onclick = () => troca(tipo === k ? null : k); grupo.append(b); }
  caixa.hidden = false;
  const raio = new THREE.Raycaster(), plano = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  palco.onclick = (e) => { const b = palco.getBoundingClientRect(), p = new THREE.Vector3(); raio.setFromCamera(new THREE.Vector2((e.clientX - b.left) / b.width * 2 - 1, 1 - (e.clientY - b.top) / b.height * 2), cam);
    if (!raio.ray.intersectPlane(plano, p) || p.distanceTo(cam.position) > 22) return; lugar = p; troca(tipo && !efeito.def.area ? tipo : 'fogo'); };

  new ResizeObserver(() => { mede(); desenha(video.currentTime); }).observe(palco);
  let naTela = true; const anda = () => { if (naTela && !calmo && !document.hidden) video.play().catch(() => {}); else video.pause(); };
  new IntersectionObserver((e) => { naTela = e[0].isIntersecting; anda(); }).observe(palco); document.addEventListener('visibilitychange', anda);
  // Desenha junto com cada quadro do vídeo, para nada escorregar.
  if (video.requestVideoFrameCallback) { const f = (_, m) => { desenha(m.mediaTime); video.requestVideoFrameCallback(f); }; video.requestVideoFrameCallback(f); }
  else { let ant = -1; const f = () => { if (video.currentTime !== ant) desenha(ant = video.currentTime); requestAnimationFrame(f); }; f(); }
  mede(); desenha(0); anda();
  if (!calmo) setTimeout(() => { if (!tipo) troca('fogo'); }, 3500);
}
comeca().catch((e) => { console.warn('Cena 3D indisponível:', e); if (!calmo) video.play().catch(() => {}); });
