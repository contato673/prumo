// Partes simples da página: fio de prumo, vitrine de efeitos, comparação e versão publicada.
{
const REPO = 'DONO/REPO', $ = (s) => document.querySelector(s), calmo = matchMedia('(prefers-reduced-motion:reduce)').matches;

// Fio: desce com a leitura e balança como um pêndulo quando a página anda.
const fio = $('#fio'), linha = $('#fio i'), peso = $('#fio svg'), passos = [...document.querySelectorAll('.como li')];
let ang = calmo ? 0 : 0.05, vel = 0, alvo = 0.2, y = 0.2, antes = scrollY, ultimo = 0, vivo = false;
const mede = () => { alvo = 0.2 + 0.58 * Math.min(1, scrollY / Math.max(1, document.documentElement.scrollHeight - innerHeight));
  for (const p of passos) p.classList.toggle('feito', p.getBoundingClientRect().top < innerHeight * 0.62); };
const pinta = () => { linha.style.transform = `scaleY(${y})`; peso.style.transform = `translateY(calc(${y * 100}vh - 2px))`; fio.style.transform = `rotate(${ang}rad)`; };
const quadro = (t) => { const dt = Math.min(0.033, (t - ultimo) / 1000 || 0.016); ultimo = t;
  y += (alvo - y) * Math.min(1, dt * 7); vel += (-ang * 9 - vel * 0.7) * dt; ang = Math.max(-0.07, Math.min(0.07, ang + vel * dt)); pinta();
  vivo = Math.abs(ang) > 0.0004 || Math.abs(vel) > 0.0008 || Math.abs(alvo - y) > 0.0005; if (vivo) requestAnimationFrame(quadro); };
const acorda = () => { if (!vivo && !calmo) { vivo = true; ultimo = performance.now(); requestAnimationFrame(quadro); } };
addEventListener('scroll', () => { mede(); vel += Math.max(-0.05, Math.min(0.05, (scrollY - antes) * 0.0006)); antes = scrollY; if (calmo) { y = alvo; pinta(); } else acorda(); }, { passive: true });
addEventListener('resize', mede); mede(); pinta(); acorda();

// Vitrine: troca sozinha até a pessoa escolher.
const G3 = [['fogo', 'Fogo'], ['fumaca', 'Fumaça'], ['explosao', 'Explosão'], ['faiscas', 'Faíscas'], ['chuva', 'Chuva'], ['neve', 'Neve'], ['neblina', 'Neblina'], ['magia', 'Luzes mágicas']].map((e) => ['3d-' + e[0], e[1]]);
const G2 = [['cor', 'Cor e luz'], ['cinema', 'Cinema'], ['pb', 'Preto e branco'], ['sepia', 'Foto antiga'], ['brilho', 'Brilho suave'], ['desfoque', 'Desfoque'], ['vinheta', 'Bordas escuras'], ['grao', 'Granulado de filme'], ['separa', 'Cores separadas'], ['glitch', 'Interferência'], ['mosaico', 'Mosaico'], ['neon', 'Contorno neon'], ['quadro', 'Zoom e enquadramento'], ['tremor', 'Câmera tremida'], ['fade', 'Escurecer']].map((e) => ['fx-' + e[0], e[1]]);
const a = $('#ef-a'), b = $('#ef-b'), nome = $('#ef-nome'), botoes = new Map();
let atual = '3d-fogo', solto = true, visivel = false;
const mostra = async (id, txt) => { atual = id; for (const [k, x] of botoes) x.setAttribute('aria-pressed', k === id); nome.textContent = txt;
  const im = new Image(); im.src = `img/${id}.jpg`; try { await im.decode(); } catch { return; } if (atual !== id) return;
  a.src = b.src; b.src = im.src; b.alt = `A cena da igreja com o efeito ${txt}`; b.classList.remove('entra'); void b.offsetWidth; b.classList.add('entra'); };
for (const [g, L] of [['#g3', G3], ['#g2', G2]]) for (const [id, txt] of L) { const x = document.createElement('button'); x.type = 'button'; x.textContent = txt; x.setAttribute('aria-pressed', id === atual); x.onclick = () => { solto = false; mostra(id, txt); }; botoes.set(id, x); $(g).append(x); }
const roda = [G3[0], G2[11], G3[2], G2[10], G3[5], G2[3], G3[1], G2[1], G3[7], G2[9]]; let n = 0;
new IntersectionObserver((e) => { visivel = e[0].isIntersecting; nome.setAttribute('aria-live', 'off'); }, { threshold: 0.4 }).observe($('.vitrine'));
if (!calmo) setInterval(() => { if (solto && visivel && !document.hidden) mostra(...roda[++n % roda.length]); }, 2600);
$('.lista').addEventListener('click', () => nome.setAttribute('aria-live', 'polite'));

// Comparação
const corte = $('#corte'), comp = $('#compara'), poe = (v) => comp.style.setProperty('--x', v + '%');
let mexeu = false; corte.oninput = () => { mexeu = true; poe(corte.value); };
if (!calmo) { const ob = new IntersectionObserver((e) => { if (!e[0].isIntersecting) return; ob.disconnect(); const t0 = performance.now();
  const f = (t) => { if (mexeu) return; const k = Math.min(1, (t - t0) / 1800); corte.value = 50 + 34 * Math.sin(k * Math.PI * 2) * (1 - k * 0.3); poe(corte.value); if (k < 1) requestAnimationFrame(f); }; requestAnimationFrame(f); }, { threshold: 0.6 }); ob.observe(comp); }

// Versão e tamanho vêm da página de versões do GitHub.
if (!REPO.startsWith('DONO')) fetch(`https://api.github.com/repos/${REPO}/releases/latest`).then(async (r) => {
  let txt; if (r.status === 404) txt = 'A primeira versão está sendo preparada. Volte daqui a pouco.';
  else if (r.ok) { const d = await r.json(), f = d.assets.find((x) => x.name === 'Prumo-Instalar.exe'); if (f) txt = `Grátis. Versão ${d.tag_name.replace(/^v/, '')}, ${Math.round(f.size / 1e6)} MB. Windows 10 ou 11, 64 bits.`; }
  if (txt) for (const e of document.querySelectorAll('[data-versao]')) e.textContent = txt; }).catch(() => {});
}
