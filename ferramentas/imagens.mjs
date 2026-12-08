const ascii = (b, ini, n) => b.toString('latin1', ini, ini + n);

// JPEG

export function analisarJpeg(b) {
  if (b.length < 4 || b[0] !== 0xff || b[1] !== 0xd8) throw new Error('não é um JPEG válido (sem SOI)');
  const segmentos = [];
  let p = 2;
  for (;;) {
    if (p >= b.length) throw new Error('JPEG truncado (sem EOI)');
    if (b[p] !== 0xff) throw new Error(`JPEG malformado na posição ${p}`);
    while (b[p] === 0xff) p++; // bytes de preenchimento
    const m = b[p];
    const ini = p - 1;
    p++;
    if (m === 0xd9) return { segmentos, fim: p };
    if ((m >= 0xd0 && m <= 0xd7) || m === 0x01) {
      segmentos.push({ m, ini, fim: p, dados: null });
      continue;
    }
    if (p + 2 > b.length) throw new Error('JPEG truncado');
    const tam = b.readUInt16BE(p);
    let fim = p + tam;
    if (fim > b.length) throw new Error('JPEG truncado');
    const dados = b.subarray(p + 2, fim);
    if (m === 0xda) {
      // dados comprimidos até o próximo marcador de verdade (FF00 e RSTn não contam)
      while (fim < b.length) {
        if (b[fim] === 0xff) {
          const n = b[fim + 1];
          if (n === 0x00 || (n >= 0xd0 && n <= 0xd7)) { fim += 2; continue; }
          if (n === 0xff) { fim++; continue; }
          break;
        }
        fim++;
      }
    }
    segmentos.push({ m, ini, fim, dados });
    p = fim;
  }
}

/** Lê orientação e presença de GPS do bloco EXIF (APP1). Nunca lança erro. */
export function lerExif(dados) {
  try {
    if (!dados || ascii(dados, 0, 6) !== 'Exif\0\0') return null;
    const t = dados.subarray(6);
    const le = t[0] === 0x49; // "II" = little-endian
    const u16 = (o) => (le ? t.readUInt16LE(o) : t.readUInt16BE(o));
    const u32 = (o) => (le ? t.readUInt32LE(o) : t.readUInt32BE(o));
    const ifd0 = u32(4);
    const n = u16(ifd0);
    const r = { orientacao: 1, gps: false };
    for (let i = 0; i < n; i++) {
      const e = ifd0 + 2 + i * 12;
      const tag = u16(e);
      if (tag === 0x0112) r.orientacao = u16(e + 8);
      if (tag === 0x8825) r.gps = true;
    }
    return r;
  } catch {
    return null;
  }
}

/** O que pode ficar num JPEG publicado. Tudo o mais é metadado. */
export function segmentoJpegPermitido({ m, dados }) {
  if (m === 0xfe) return false; // COM: comentário
  if (m >= 0xe0 && m <= 0xef) {
    if (m === 0xe0) return ascii(dados, 0, 5) === 'JFIF\0';
    if (m === 0xe2) return ascii(dados, 0, 12) === 'ICC_PROFILE\0'; // perfil de cor: tirar desbota foto do iPhone (Display P3)
    if (m === 0xee) return ascii(dados, 0, 5) === 'Adobe'; // necessário para decodificar certos JPEG
    return false;
  }
  return true;
}

export function descreverSegmentoJpeg({ m, dados }) {
  if (m === 0xfe) return 'comentário (COM)';
  if (m === 0xe1) {
    if (dados && ascii(dados, 0, 6) === 'Exif\0\0') {
      const exif = lerExif(dados);
      return exif?.gps ? 'EXIF COM LOCALIZAÇÃO GPS' : 'EXIF (câmera, data, software)';
    }
    if (dados && ascii(dados, 0, 4) === 'http') return 'XMP (histórico de edição, autor, software)';
    return 'APP1';
  }
  if (m === 0xed) return 'IPTC/Photoshop (autor, legenda, palavras-chave)';
  if (m === 0xe2 && dados && ascii(dados, 0, 3) === 'MPF') return 'MPF (índice de imagens anexadas)';
  return `APP${m - 0xe0}`;
}

/** Remove metadados de um JPEG. Devolve { buffer, removidos }. */
export function limparJpeg(b) {
  const { segmentos, fim } = analisarJpeg(b);
  for (const s of segmentos) {
    if (s.m !== 0xe1) continue;
    const exif = lerExif(s.dados);
    if (exif && exif.orientacao !== 1) {
      throw new Error(
        `a foto depende do EXIF para aparecer em pé (orientação ${exif.orientacao}). ` +
          'Sem ele ela fica deitada. Passe pelo squoosh.app ou exporte de novo já girada, e rode de novo.'
      );
    }
  }
  const partes = [b.subarray(0, 2)];
  const removidos = [];
  for (const s of segmentos) {
    if (segmentoJpegPermitido(s)) partes.push(b.subarray(s.ini, s.fim));
    else removidos.push(descreverSegmentoJpeg(s));
  }
  partes.push(Buffer.from([0xff, 0xd9]));
  if (fim < b.length) removidos.push(`${b.length - fim} bytes anexados depois do fim da imagem`);
  return { buffer: Buffer.concat(partes), removidos };
}

// PNG

const ASSINATURA_PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
export const CHUNKS_PNG_METADADO = new Set(['tEXt', 'iTXt', 'zTXt', 'eXIf', 'tIME']);

export function analisarPng(b) {
  if (!b.subarray(0, 8).equals(ASSINATURA_PNG)) throw new Error('não é um PNG válido');
  const chunks = [];
  let p = 8;
  for (;;) {
    if (p + 12 > b.length) throw new Error('PNG truncado (sem IEND)');
    const tam = b.readUInt32BE(p);
    const tipo = ascii(b, p + 4, 4);
    const fim = p + 12 + tam;
    if (fim > b.length) throw new Error('PNG truncado');
    chunks.push({ tipo, ini: p, fim });
    p = fim;
    if (tipo === 'IEND') return { chunks, fim };
  }
}

export function limparPng(b) {
  const { chunks, fim } = analisarPng(b);
  const partes = [ASSINATURA_PNG];
  const removidos = [];
  for (const c of chunks) {
    if (CHUNKS_PNG_METADADO.has(c.tipo)) removidos.push(c.tipo);
    else partes.push(b.subarray(c.ini, c.fim));
  }
  if (fim < b.length) removidos.push(`${b.length - fim} bytes depois do IEND`);
  return { buffer: Buffer.concat(partes), removidos };
}

// WebP

export const CHUNKS_WEBP_METADADO = new Set(['EXIF', 'XMP ']);

export function analisarWebp(b) {
  if (ascii(b, 0, 4) !== 'RIFF' || ascii(b, 8, 4) !== 'WEBP') throw new Error('não é um WebP válido');
  const chunks = [];
  let p = 12;
  while (p + 8 <= b.length) {
    const tipo = ascii(b, p, 4);
    const tam = b.readUInt32LE(p + 4);
    const fim = p + 8 + tam + (tam & 1);
    if (fim > b.length) throw new Error('WebP truncado');
    chunks.push({ tipo, ini: p, fim });
    p = fim;
  }
  return { chunks };
}

export function limparWebp(b) {
  const { chunks } = analisarWebp(b);
  const partes = [];
  const removidos = [];
  for (const c of chunks) {
    if (CHUNKS_WEBP_METADADO.has(c.tipo)) { removidos.push(c.tipo.trim()); continue; }
    let parte = b.subarray(c.ini, c.fim);
    if (c.tipo === 'VP8X') {
      parte = Buffer.from(parte);
      parte[8] &= ~(0x08 | 0x04); // desliga as flags de EXIF e XMP
    }
    partes.push(parte);
  }
  const corpo = Buffer.concat(partes);
  const cab = Buffer.alloc(12);
  cab.write('RIFF', 0, 'latin1');
  cab.writeUInt32LE(corpo.length + 4, 4);
  cab.write('WEBP', 8, 'latin1');
  return { buffer: Buffer.concat([cab, corpo]), removidos };
}

// Vídeo mov
export function videoTemLocalizacao(b) {
  return b.includes(Buffer.from([0xa9, 0x78, 0x79, 0x7a])) || b.includes('com.apple.quicktime.location');
}
