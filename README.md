# Prumo

Coloca objetos 3D dentro de um vídeo, presos no lugar, e edita o resultado. Tudo roda no seu computador; nenhum vídeo é enviado para a internet.

![Tela do Prumo com fogo, neve e um pavilhão 3D presos na cena](site/img/tela.jpg)

## Baixar e instalar

Baixe o **[Prumo-Instalar.exe](../../releases/latest/download/Prumo-Instalar.exe)** e abra. Precisa de Windows 10 ou 11 de 64 bits.

O instalador ainda não tem assinatura digital paga. Se aparecer "O Windows protegeu o computador", clique em "Mais informações" e em "Executar assim mesmo".

## Usar

1. **Vídeo:** clique em "Escolher vídeo". Prefira gravações em que você anda com a câmera.
2. **Corte:** leve o cursor até o ponto e clique em "Cortar aqui". Selecione o que sobra e clique em "Remover". Você também pode puxar as pontas do clipe.
3. **Câmera:** clique em "Rastrear câmera" e espere. Dez segundos de vídeo levam cerca de meio minuto.
4. **Objeto:** clique em "Escolher modelo GLB" ou "Usar modelo de exemplo". Depois clique no lugar da cena onde ele deve ficar.
5. **Animação:** com o objeto selecionado, clique em "Animar" ao lado de Posição, Rotação, Tamanho ou Opacidade. Avance o vídeo e mude o valor.
6. **Efeitos:** no passo "Efeitos", escolha um efeito na imagem ou um efeito 3D na cena. Os ajustes aparecem na direita. O losango ao lado de cada ajuste grava um keyframe.
7. **Remaster:** clique em "Remasterizar vídeo" para limpar ruído e melhorar nitidez, luz e cor. "Segure para ver o original" compara.
8. **Exportar:** clique em "Exportar MP4". Em "Original" você também pode escolher um tamanho menor ou ampliar.

Para mudar o sol e as sombras, clique fora do objeto. Se o objeto parecer flutuar ou afundar, use "Ajustar o chão" e clique em três pontos azuis que estejam no chão.

### Fazer o objeto passar atrás de algo

1. Leve o vídeo até um momento em que a coisa da frente aparece inteira.
2. Clique em "Esconder atrás de algo" e marque pontos em volta dela. Clique em "Concluir".
3. Avance o vídeo. Se o contorno escapar, arraste os pontos brancos; com Shift, move tudo.
4. Se o objeto não some, diminua a "Distância da câmera" na direita. Se some demais, aumente. Mude pouco: longe do valor certo, o contorno escorrega quando a câmera anda.

Funciona com coisas paradas (casa, muro, árvore). Para pessoas e carros andando, é preciso corrigir o contorno ao longo do vídeo.

Projetos salvos antes desta versão precisam de "Rastrear de novo" para o contorno acertar a distância.

## Se o rastreamento falhar

- A câmera precisa se deslocar. Só girar no lugar ou dar zoom não funciona.
- Evite paredes lisas, imagem borrada e muita gente andando na frente.
- Rastreie um trecho mais curto.

## Ainda não faz

- Textos, transições e várias faixas de vídeo.
- Ampliar com inteligência artificial: a ampliação aumenta e dá nitidez, mas não inventa detalhes.
- Modelos comprimidos com Draco ou KTX2.
- Celular.

## Usar direto do código

Baixe este repositório, dê dois cliques em `Instalar Prumo.cmd` e depois em `Abrir Prumo.cmd`. O primeiro mostra o que vai baixar e pergunta antes. Para mexer no programa, leia [DESENVOLVER.md](DESENVOLVER.md).

## Licença

Programa livre, com licença [GPL 3 ou posterior](LICENSE). As licenças das peças usadas e do vídeo de demonstração estão em [LICENCAS.md](LICENCAS.md).
