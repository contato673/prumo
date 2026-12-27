# Prumo (nome provisório): pesquisa e arquitetura

Consulta feita em 26/12/2026. A primeira versão para PC foi construída com estas escolhas.

## Resumo

- **Uma só base para PC e celular**: a tela, o 3D e a exportação usam tecnologia de navegador, que roda nos dois.
- **Só o PC faz o rastreamento pesado.** O celular abre, edita e exporta projetos mais leves.
- **Roda em notebook comum** (vídeo integrado, 8 GB de memória). Nada depende de placa NVIDIA.

## Peças escolhidas

| Parte | Escolha | Licença | Ativo? | Windows | Celular |
|---|---|---|---|---|---|
| Descobrir o movimento da câmera | COLMAP 4.2.1 (pycolmap) | BSD, mas veja o aviso abaixo | Sim | Sim, sem NVIDIA | Não consta como suportado |
| Seguir pontos e ler o vídeo | OpenCV 5.1 | Apache 2.0; traz FFmpeg LGPL | Sim | Sim | Sim |
| Modelos 3D e render | three.js | MIT | Sim | Sim | Sim, no navegador |
| Ler e gravar MP4 | Mediabunny + WebCodecs | MPL 2.0 | Sim | Sim | Sim; varia com a versão do sistema |
| Janela do programa no PC | pywebview + WebView2 (já instalado) | BSD | Sim | Sim | Não |
| App de celular (depois) | Capacitor | MIT | Sim | - | Android e iPhone |

## Avaliados e deixados de fora

| Projeto | Motivo |
|---|---|
| libmv original | Sem alterações desde 2014. A versão viva está dentro do Blender. |
| Blender | Excelente, mas é GPL e o módulo tem 340 MB. O app viraria uma casca do Blender. |
| GLOMAP | Arquivado: foi incorporado ao COLMAP. |
| Ceres | Bom e ativo. Já vem dentro do COLMAP, não precisa entrar separado. |
| FFmpeg separado | Não é preciso na primeira versão. Pode entrar depois para formatos raros. |
| MLT | Bom motor de edição (LGPL), mas o Android não tem suporte oficial e a imagem da prévia seria feita por outro motor. |
| OpenTimelineIO | Apache 2.0, ativo. Fica para depois, para trocar projetos com outros editores. |
| CoTracker | A licença proíbe uso comercial. |

## O que as licenças significam

- **MIT, BSD, Apache**: pode usar e até vender, mantendo os créditos.
- **MPL**: pode vender. Só mudanças feitas nos arquivos da própria biblioteca precisam ser publicadas.
- **LGPL**: pode vender, desde que a peça continue separada e substituível.
- **GPL**: pode vender, mas quem recebe o programa tem direito ao código-fonte.

**Aviso sobre o COLMAP.** O código dele é BSD. Porém a receita do pacote pronto para Windows inclui o SuiteSparse, que tem partes GPL (CHOLMOD MatrixOps e SPQR). Para usar no seu computador, isso não muda nada. Para distribuir um programa de código fechado, será preciso montar o COLMAP sem essas partes. Por isso o rastreador fica num processo separado, fácil de trocar. Isto é uma leitura técnica das licenças, não um parecer jurídico.

## Como as partes se encaixam

1. O vídeo entra no app.
2. O rastreador (Python + OpenCV + COLMAP) devolve a posição da câmera em cada quadro e os pontos da cena.
3. O three.js desenha o modelo com essa mesma câmera, por cima do vídeo.
4. A exportação usa **o mesmo desenho da prévia**, então o MP4 deve sair igual à tela.

## O que entra em cada etapa

**Primeira versão (PC)**
- Importar vídeo, rastrear a câmera, definir o chão.
- Colocar GLB, com sombra; mover, girar e mudar o tamanho.
- Keyframes, corte na timeline, desfazer, salvar projeto, exportar MP4 com o áudio original.

**Depois**
- Várias faixas, transições, textos, cor, efeitos e máscaras (objeto passando atrás de alguém).
- Correção fina do rastreamento, distorção de lente avançada, instalador.

**Celular (depois)**
- Cortar, colocar e animar modelos em projetos já rastreados, exportar em até 1080p.
- Sem rastreamento pesado, sem cenas 3D grandes, com menos faixas.

## Riscos conhecidos

- Câmera parada que só gira, vídeo muito tremido, paredes lisas ou muita gente andando podem impedir o rastreamento.
- Um vídeo sozinho não informa o tamanho real da cena; a escala é ajustada por você.
- Para instalar um app próprio no iPhone, costuma ser preciso um Mac e uma conta de desenvolvedor da Apple. No Android, não.

## Downloads (autorizados e feitos em 26/12/2026)

| Item | Origem | Tamanho |
|---|---|---|
| Python 3.12.10 | python.org, via winget | 25,7 MB |
| pycolmap 4.2.1 | pypi.org | 22,9 MB |
| opencv-python-headless 5.1.0.95 | pypi.org | 45,6 MB |
| numpy 2.5.5 | pypi.org | 12 MB |
| pywebview, pythonnet e auxiliares | pypi.org | cerca de 1,5 MB |
| three.js 0.188.0 e Mediabunny 1.66.8 | npmjs.org | até 30 MB depois de abertos |
| Vídeo de teste: igreja de Davos Frauenkirch, filmagem aérea (Capricorn4049, CC BY-SA 4.0) | Wikimedia Commons | 37,2 MB |

Total: cerca de 175 MB.

## Fontes

- [COLMAP](https://github.com/colmap/colmap), [receita do pacote Windows](https://github.com/colmap/colmap/blob/4.2.1/python/ci/install-colmap-windows.ps1), [dependências](https://github.com/colmap/colmap/blob/main/vcpkg.json)
- [SuiteSparse no vcpkg](https://github.com/microsoft/vcpkg/blob/master/ports/suitesparse-cholmod/vcpkg.json), [licenças do SuiteSparse](https://github.com/DrTimothyAldenDavis/SuiteSparse/blob/dev/LICENSE.txt)
- [GLOMAP](https://github.com/colmap/glomap), [libmv](https://github.com/libmv/libmv), [Ceres](https://github.com/ceres-solver/ceres-solver), [bpy](https://pypi.org/project/bpy/)
- [opencv-python](https://github.com/opencv/opencv-python), [CoTracker](https://github.com/facebookresearch/co-tracker)
- [three.js](https://github.com/mrdoob/three.js), [Mediabunny](https://github.com/Vanilagy/mediabunny), [WebCodecs: compatibilidade](https://caniuse.com/webcodecs)
- [FFmpeg: licença](https://www.ffmpeg.org/legal.html), [MLT](https://mltframework.org/), [notas do MLT](https://raw.githubusercontent.com/mltframework/mlt/master/NEWS)
- [OpenTimelineIO](https://github.com/AcademySoftwareFoundation/OpenTimelineIO), [pywebview](https://github.com/r0x0r/pywebview), [Capacitor](https://github.com/ionic-team/capacitor)
