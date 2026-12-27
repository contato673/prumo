// Efeitos 3D: partículas calculadas na placa de vídeo só a partir do tempo.
// Sem memória entre quadros: pular, voltar ou exportar mostra sempre a mesma coisa.
import * as THREE from 'three';

// n: quantidade máxima; life: segundos; box: [largura, altura]; area: cobre a cena toda (não se escolhe com clique)
export const FX3D = {
  fogo: { name: 'Fogo', mode: 0, n: 46, life: 1.15, box: [1.3, 2], color: '#ff7a1f' },
  fumaca: { name: 'Fumaça', mode: 1, n: 150, life: 5, box: [2.4, 4.4], color: '#a3a29e' },
  explosao: { name: 'Explosão', mode: 2, n: 420, life: 1.9, box: [4, 3.4], color: '#ff7a1f', once: true },
  faiscas: { name: 'Faíscas', mode: 3, n: 220, life: 1.1, box: [2.6, 1.8], color: '#ffb14a' },
  chuva: { name: 'Chuva', mode: 4, n: 5000, life: 0.75, box: [26, 11], color: '#c9d6e2', area: true },
  neve: { name: 'Neve', mode: 5, n: 4200, life: 7, box: [26, 11], color: '#ffffff', area: true },
  neblina: { name: 'Neblina', mode: 6, n: 70, life: 14, box: [20, 2.4], color: '#d5dadd', area: true },
  magia: { name: 'Luzes mágicas', mode: 7, n: 170, life: 4, box: [3, 2.6], color: '#7fe0ff' },
};

const VERT = `
attribute vec4 seed;
uniform float time, amount, size, pix;
varying vec2 vP; varying float vAge, vA, vKind, vH; varying vec4 vR;
vec4 hash(vec4 s){ s = fract(s*vec4(.1031, .1030, .0973, .1099)*97.); s += dot(s, s.wzxy + 33.33); return fract((s.xxyz + s.yzzw)*s.zywx); }
const float PI2 = 6.2831853;
void main(){
  float q = time/LIFE + seed.x, cyc = floor(q), age = q - cyc;
#if MODE == 2
  age = time/LIFE/(.45 + .55*seed.x); cyc = 0.;
#endif
  vec4 r = hash(seed + cyc*vec4(.171, .313, .237, .419) + .01), r2 = hash(r.wzyx + .37);
  float tall = 1., a = r.x*PI2, rad = sqrt(r.y), s = 1., al = 1., spin = r.w*PI2, kind = 0.;
  vec3 p = vec3(0.), v = vec3(0.);      // v diferente de zero: risco na direção do movimento
#if MODE == 0
  float id = float(gl_InstanceID);
  if (id < 6.) {                         // línguas de fogo: poucas folhas com o desenho feito no fragmento
    float g = id*1.0472; p = vec3(cos(g)*.2, 0., sin(g)*.2)*step(.5, id); s = 1.; al = 1.; kind = 6.; age = 0.; r2 = fract(vec4(id*.37, id*.61, id*.83, id*.29) + .13);
  } else {                               // brasas que sobem
    p = vec3(cos(a)*rad*.32, .3 + age*(1.7 + r.z*1.2), sin(a)*rad*.32); p.xz += vec2(sin(time*4. + r.z*9.), cos(time*3.4 + r.w*9.))*.16*age;
    v = vec3(sin(time*4. + r.z*9.)*.02, .035, 0.); s = .016; al = 1. - age*age; kind = 2.;
  }
#elif MODE == 1
  p = vec3(cos(a)*rad*.18, .1 + age*3.6, sin(a)*rad*.18);
  p.xz += (r2.xy - .5)*age*1.5 + vec2(sin(age*4. + time*.35), cos(age*3.4 + time*.3))*.18*age;
  s = mix(.38, 1.3, sqrt(age))*(.75 + .5*r2.z); al = smoothstep(0., .06, age)*pow(1. - age, 1.2)*.62; spin += age*(r2.y - .5)*2.; kind = 1.;
#elif MODE == 2
  vec3 d = normalize(vec3(cos(a)*sqrt(1. - r.z*r.z), r.z*.95 + .05, sin(a)*sqrt(1. - r.z*r.z)));
  kind = seed.y < .38 ? 2. : (seed.y < .7 ? 0. : 1.);
  float e = 1. - pow(1. - clamp(age, 0., 1.), 3.);
  if (kind == 2.) { float T = age*1.2; vec3 u = d*(2.6 + 3.4*r2.x); p = u*T - vec3(0., 3.4*T*T, 0.); v = (u - vec3(0., 6.8*T, 0.))*.035; p.y = max(p.y, .02); s = .035; al = 1. - age; }
  else { p = d*e*(kind == 0. ? 1.15 : 1.5)*(.35 + .65*r2.x) + vec3(0., kind*age*1.1, 0.); s = mix(.3, kind == 0. ? .85 : 1.35, e)*(.6 + .8*r2.y);
    al = kind == 0. ? 1. - smoothstep(.12, .55, age) : smoothstep(.03, .2, age)*(1. - age)*.8; spin += age; }
  if (time < 0. || age > 1. || age < 0.) al = 0.;
#elif MODE == 3
  float T = age*LIFE; vec3 u = vec3(cos(a)*rad*1.1, 2.1 + r.z*1.6, sin(a)*rad*1.1);
  p = u*T - vec3(0., 3.6*T*T, 0.); p.y = max(p.y, .015); v = (u - vec3(0., 7.2*T, 0.))*.03; s = .022; al = 1. - age*age; kind = 2.;
#elif MODE == 4
  p = vec3((r.x - .5)*26., 11.*(1. - age), (r.y - .5)*26.); v = vec3(.05, -.62, .02)*(.7 + .6*r.z); p.x += .9*age; s = .012; al = .55; kind = 3.;
#elif MODE == 5
  p = vec3((r.x - .5)*26., 11.*(1. - age), (r.y - .5)*26.); p.x += sin(time*.9 + r.z*PI2)*.35; p.z += cos(time*.7 + r.w*PI2)*.35;
  s = .055*(.6 + .8*r2.x); al = smoothstep(0., .05, age)*(1. - smoothstep(.97, 1., age)); kind = 4.;
#elif MODE == 6
  p = vec3((r.x - .5)*18. + (age - .5)*3., .35 + r.z*1.1, (r.y - .5)*18.); s = 4.6*(.7 + .6*r2.x); al = sin(age*3.14159)*.2; spin = (r.w - .5)*.6; kind = 1.;
#else
  p = vec3(cos(a + time*.35*(r.w - .3))*(.3 + rad*1.1), .15 + r.z*1.7 + age*.6, sin(a + time*.35*(r.w - .3))*(.3 + rad*1.1));
  s = .2*(.5 + r2.x); al = sin(age*3.14159)*(.55 + .45*sin(time*(4. + 5.*r2.y) + r2.z*PI2)); kind = 5.;
#endif
  if (kind == 6.) al = min(1., amount*3.); else if (seed.w > amount) al = 0.;
  vec4 mv = modelViewMatrix*vec4(p, 1.);
  float k = length(modelMatrix[0].xyz), w0 = s*size*k, minw = pix*-mv.z*1.3, w1 = max(w0, minw);
  al *= min(1., w0/w1*(w0 < minw ? 1.6 : 1.));       // muito fino: some aos poucos em vez de piscar
  if (length(v) > 0.) {
    vec3 u = (modelViewMatrix*vec4(v, 0.)).xyz; vec2 n = normalize(u.xy + 1e-5);
    mv.xyz += u*position.y; mv.xy += vec2(-n.y, n.x)*position.x*w1;
  } else if (kind == 6.) {               // folha em pé, virada para a câmera, com a base no chão
    float hgt = 2.1*size*k*mix(.45, 1., amount)*(.8 + .35*r2.x); vec3 up = normalize((modelViewMatrix*vec4(0., 1., 0., 0.)).xyz + vec3(0., .35, 0.));
    mv.xyz += up*(position.y + .44)*hgt; mv.x += position.x*1.25*size*k;
  } else { float c = cos(spin), z = sin(spin); mv.xy += mat2(c, z, -z, c)*(position.xy*vec2(1., tall))*w1; }
  al *= smoothstep(.15, 1.2, -mv.z);
  vH = (inverse(viewMatrix)*mv).y/max(1e-4, size*k);     // altura acima do chão, no tamanho do efeito
  vP = position.xy*2.; vAge = clamp(age, 0., 1.); vA = al; vR = r2; vKind = kind;
  gl_Position = al > .001 ? projectionMatrix*mv : vec4(2., 2., 2., 1.);
}`;

// Saída com alfa já multiplicado: cor soma luz, alfa cobre o fundo.
const FRAG = `
uniform vec3 color; uniform float alpha, time;
varying vec2 vP; varying float vAge, vA, vKind, vH; varying vec4 vR;
float h(vec2 v){ vec3 a = fract(vec3(v.xyx)*.1031); a += dot(a, a.yzx + 33.33); return fract((a.x + a.y)*a.z); }
float ns(vec2 v){ vec2 i = floor(v), f = fract(v); f = f*f*(3. - 2.*f); return mix(mix(h(i), h(i + vec2(1., 0.)), f.x), mix(h(i + vec2(0., 1.)), h(i + 1.), f.x), f.y); }
float fbm(vec2 v){ return ns(v)*.55 + ns(v*2.1 + 7.)*.3 + ns(v*4.3 + 3.)*.15; }
void main(){
  float r = length(vP), m = max(0., 1. - r*r), a; vec3 c;
  float soft = smoothstep(0., .45, vH);   // nuvens somem aos poucos ao tocar o chão, sem corte reto
  if (vKind < .5) {                      // bola de fogo
    float n = fbm(vP*1.7 + vR.xy*40.), heat = n*1.1 + m*.35 + vR.x*.35 - vAge*2.1; a = m*smoothstep(.22 + vAge*.5, .5 + vAge*.5, n*.8 + m*.4)*soft;
    vec3 hot = pow(color, vec3(.3))*1.6;
    c = mix(color*vec3(.12, .1, .1), color*1.25, smoothstep(.0, .4, heat)); c = mix(c, hot, smoothstep(.45, .95, heat));
    a *= vA*alpha; gl_FragColor = vec4(c*a, a*.95);
  } else if (vKind < 1.5) {              // fumaça, clara em cima e escura embaixo
    float n = fbm(vP*1.4 + vR.xy*40.); a = m*smoothstep(.25, .75, n*.85 + m*.35)*vA*alpha*soft;
#if MODE == 2
    c = vec3(.045, .04, .036)*(.6 + .9*vR.z);
#else
    c = color*(.5 + .55*vR.z + .9*(n - .5));
#endif
#if MODE == 1
    a = m*smoothstep(.36, .7, n*.9 + m*.22)*vA*alpha*soft; c *= mix(.62, 1.15, smoothstep(.0, .55, vAge));   // escura e densa embaixo, clara em cima
#endif
    c *= .85 + .4*vP.y; gl_FragColor = vec4(c*a, a);
  } else if (vKind < 2.5) {              // risco brilhante
    a = (1. - vP.x*vP.x)*(1. - vP.y*vP.y)*vA*alpha; c = mix(vec3(1.), color, .3 + .7*vAge)*3.; gl_FragColor = vec4(c*a, a*.85);
  } else if (vKind < 3.5) {              // gota
    a = (1. - vP.x*vP.x)*(1. - vP.y*vP.y)*vA*alpha; gl_FragColor = vec4(color*a, a*.8);
  } else if (vKind < 4.5) {              // floco
    a = smoothstep(1., .3, r)*vA*alpha*.92; gl_FragColor = vec4(color*a, a);
  } else if (vKind > 5.5) {              // língua de fogo
    float y = vP.y*.5 + .5, t = time*1.5 + vR.x*50.; float n1 = fbm(vec2(vP.x*1.7 + vR.y*30., y*2. - t)), n2 = fbm(vec2(vP.x*4.2 - vR.z*20., y*3.6 - t*1.7));
    float x = vP.x + (n1 - .5)*1.5*y, w = .62*pow(max(0., 1. - y), .55)*smoothstep(-.02, .16, y) + .001;
    float f = 1. - abs(x)/w; f = clamp(f*.9 + (n2 - .5)*1.3*(.35 + y) - y*.25, 0., 1.);
    vec3 hot = color + vec3(.12, .52, .07); c = mix(color*vec3(.7, .4, .4), color*.95, smoothstep(.05, .32, f)); c = mix(c, hot, smoothstep(.3, .85, f));
    a = smoothstep(.02, .3, f)*vA*alpha*.62; gl_FragColor = vec4(c*a, a*.96);
  } else {                               // luz
    a = (exp(-r*r*18.) + m*m*.28)*vA*alpha; c = mix(color, vec3(1.), exp(-r*r*30.))*2.2; gl_FragColor = vec4(c*a, a*.75);
  }
  #include <colorspace_fragment>
}`;

export function makeEffect(type) {
  const d = FX3D[type], g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  // Sorteio fixo: a mesma semente em qualquer computador.
  let s = 1234567 + d.mode * 7919;
  const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
  const a = new Float32Array(d.n * 4);
  for (let i = 0; i < a.length; i++) a[i] = rnd();
  g.setAttribute('seed', new THREE.InstancedBufferAttribute(a, 4));
  g.instanceCount = d.n;
  const [w, h] = d.box;
  g.boundingBox = new THREE.Box3(new THREE.Vector3(-w / 2, 0, -w / 2), new THREE.Vector3(w / 2, h, w / 2));
  g.boundingSphere = g.boundingBox.getBoundingSphere(new THREE.Sphere());
  const m = new THREE.ShaderMaterial({
    defines: { MODE: d.mode, LIFE: d.life.toFixed(3) }, vertexShader: VERT, fragmentShader: FRAG,
    uniforms: { time: { value: 0 }, amount: { value: 1 }, size: { value: 1 }, pix: { value: 0.001 }, alpha: { value: 1 }, color: { value: new THREE.Color(d.color) } },
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
  });
  const mesh = new THREE.Mesh(g, m);
  mesh.frustumCulled = false;
  mesh.renderOrder = d.area ? 5 : 4;
  mesh.raycast = () => {};
  const group = new THREE.Group();
  group.add(mesh);
  if (!d.area) {     // caixa invisível para escolher com o mouse
    const box = new THREE.Mesh(new THREE.BoxGeometry(w * 0.6, h * 0.8, w * 0.6), new THREE.MeshBasicMaterial({ visible: false }));
    box.position.y = h * 0.4;
    group.add(box);
  }
  return { group, u: m.uniforms, def: d };
}
