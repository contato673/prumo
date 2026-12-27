# Desenvolver o Prumo

Uso: [README.md](README.md). Escolhas e licenças: [docs/pesquisa-e-arquitetura.md](docs/pesquisa-e-arquitetura.md).

## Publicar uma versão

1. Mude o número em `VERSION` e o texto em `empacotar/notas.md`.
2. Envie para a `main`. O GitHub monta o instalador no Windows, instala, testa o programa instalado e publica. Se um teste falhar, nada é publicado.

O site fica em `site/` e é publicado quando essa pasta muda. Depois de mexer em `site/cena.js`, refaça o `cena.min.js` com o comando que está no começo do arquivo.

## O que foi testado

| Parte | Arquivos | Testado |
|---|---|---|
| Efeitos 2D (15) e "surgir/sumir no preto" | `fx.js`, `fx-list.js` | Todos adicionados pelo menu, keyframe, "Usar em todos os clipes" |
| Remaster | `fx.js` (`analyse`, `r_*`) | Visto lado a lado com o original |
| Efeitos 3D (8) | `particles.js` | Todos vistos. Fumaça refeita (mais densa); nuvens somem aos poucos ao tocar o chão |
| Objeto atrás da cena | `stage.js` (`liftOutline`, `grab`, `dragVertex`), `main.js` (`drawMask`) | Cubo atrás da igreja, um só contorno, 4 s: acompanha bem perto do momento marcado e desvia alguns pixels longe dele. Arrastar ponto, desfazer, refazer, "Ajustar o chão" e "Distância da câmera" certos. Distância muito errada faz o contorno escorregar fora do momento marcado (paralaxe, não é defeito) |
| Exportar com tudo junto | `exporter.js` | 100 de 100 quadros, nenhum fora de sincronia com a prévia |
| Programa instalado no Windows | `tests/exe_smoke.py` | No GitHub, Windows sem placa de vídeo: instalar, rastrear, efeitos, exportar com som, salvar e abrir |
| Ampliar 1,5× e 2× | `exporter.js`, `main.js` | 2880×1620 e 3840×2160, só 0,4 s de vídeo |

Também corrigido: abrir um projeto por cima de outro podia mostrar um erro de vídeo fechado.

O contorno é uma folha plana na distância da frente do objeto. Se a câmera der a volta em algo, corrija com keyframes. Projetos antigos precisam de "Rastrear de novo".

### O que falta

1. Medir a velocidade da reprodução num notebook comum e conferir `Instalar Prumo.cmd` no Windows.
2. Testar com vídeo de celular.
3. Em `app/main.py`, `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS` não tem efeito: o pywebview define os próprios argumentos. Conferir a exportação com a janela minimizada e desligar `ALLOW_FILE_URLS`, que o Prumo não usa.
4. Textos, transições, várias faixas e o app de Android (Redmi 14C primeiro).

## Mapa do código

- `app/main.py` abre a janela; `app/server.py` é o servidor local; `app/tracker.py` rastreia em processo separado.
- `web/js/`: `model.js` (projeto, keyframes, desfazer), `stage.js` (3D e composição), `player.js`, `timeline.js`, `exporter.js`, `media.js`, `main.js` (tela).
- `src` é o tempo da animação e `shot` é o tempo do quadro mostrado, que escolhe a câmera. Não misture.
- Efeitos 2D e remaster ficam no clipe (`clip.fx`, `clip.remaster`). Efeitos 3D (`efeito:...`) e contornos (`mascara`) são objetos do projeto. Todos usam `props`/`keys`.
- Efeitos dependem só do tempo do vídeo, sem sorteio nem memória entre quadros, para a prévia sair igual ao MP4.

## Testes

- `tests/app_smoke.py VIDEO PASTA`: abre a janela real e faz o caminho completo.
- `tests/check_export.py ORIGINAL PROJETO MP4 FOLHA.jpg`: mede sincronia e firmeza. Resultado de referência: erro mediano de 0,32 px. Precisa de um objeto parado chamado `pavilhao`.
- `tests/hard_cases.py VIDEO PASTA`: vídeos impossíveis de rastrear.
- Vídeo usado: "Reformed church of Davos Frauenkirch, aerial video.webm", do Wikimedia Commons (37,2 MB, CC BY-SA 4.0). Não está nesta pasta.
- `tests/exe_smoke.py PRUMO.EXE VIDEO PASTA`: testa o programa instalado, de ponta a ponta. Roda no GitHub a cada versão.
- Ao testar no navegador, troque `prumo.autosave` por uma função vazia para não gravar por cima do projeto aberto.

Não testado: vídeo gravado em celular, vídeo de origem em 4K, vídeos longos, GLB pesado.
