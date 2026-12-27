// Nomes e controles dos efeitos na imagem e do remaster.
const pct = (label, def, min = 0, max = 1) => ({ label, def, min, max });

// geo: muda o enquadramento, então fica desligado enquanto a pessoa mexe num objeto.
export const FX = {
  cor: { name: 'Cor e luz', params: { luz: pct('Luz', 0, -1), contraste: pct('Contraste', 0.1, -1), cor: pct('Intensidade das cores', 0.15, -1), temp: pct('Frio ou quente', 0, -1) } },
  cinema: { name: 'Cinema', params: { forca: pct('Força', 0.7) } },
  pb: { name: 'Preto e branco', params: { forca: pct('Força', 1) } },
  sepia: { name: 'Foto antiga', params: { forca: pct('Força', 0.8) } },
  brilho: { name: 'Brilho suave', params: { forca: pct('Força', 0.5), limite: pct('Só nas partes claras', 0.6) } },
  desfoque: { name: 'Desfoque', params: { forca: pct('Força', 0.3) } },
  vinheta: { name: 'Bordas escuras', params: { forca: pct('Força', 0.5) } },
  grao: { name: 'Granulado de filme', params: { forca: pct('Força', 0.35) } },
  separa: { name: 'Cores separadas', params: { forca: pct('Força', 0.3) } },
  glitch: { name: 'Interferência', params: { forca: pct('Força', 0.5) } },
  mosaico: { name: 'Mosaico', params: { forca: pct('Força', 0.3) } },
  neon: { name: 'Contorno neon', params: { forca: pct('Força', 0.8) } },
  quadro: { name: 'Zoom e enquadramento', geo: true, params: { zoom: pct('Zoom', 1.2, 1, 4), x: pct('Para o lado', 0, -0.5, 0.5), y: pct('Para cima', 0, -0.5, 0.5), giro: { label: 'Giro', def: 0, min: -45, max: 45, deg: true } } },
  tremor: { name: 'Câmera tremida', geo: true, params: { forca: pct('Força', 0.3), rapidez: pct('Rapidez', 0.5) } },
  fade: { name: 'Escurecer', params: { forca: pct('Força', 0) } },
};
export const REMASTER = {
  limpar: pct('Limpar ruído', 0.35), nitidez: pct('Nitidez', 0.45), detalhe: pct('Detalhe', 0.35),
  luz: pct('Corrigir luz', 0.6), cor: pct('Cores vivas', 0.2),
};
