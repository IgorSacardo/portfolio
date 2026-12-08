import fs from 'node:fs';
import path from 'node:path';
import { limparJpeg, limparPng, limparWebp } from './imagens.mjs';

const LIMPADORES = { '.jpg': limparJpeg, '.jpeg': limparJpeg, '.png': limparPng, '.webp': limparWebp };

const alvos = process.argv.slice(2);
if (!alvos.length) {
  console.error('uso: node ferramentas/limpar-metadados.mjs <pasta-ou-arquivo> [...]');
  process.exit(2);
}

function coletar(p, saida = []) {
  const st = fs.statSync(p);
  if (st.isDirectory()) {
    for (const n of fs.readdirSync(p)) if (!n.startsWith('.')) coletar(path.join(p, n), saida);
  } else if (LIMPADORES[path.extname(p).toLowerCase()]) {
    saida.push(p);
  }
  return saida;
}

const caminhoAbs = (p) => path.resolve(p);
const pastaOriginais = caminhoAbs('originais') + path.sep;
let limpos = 0, intactos = 0, falhas = 0;

for (const alvo of alvos) {
  if (caminhoAbs(alvo).startsWith(pastaOriginais) || caminhoAbs(alvo) + path.sep === pastaOriginais) {
    console.error(`✗ ${alvo}: isto é a pasta de originais. Copie para public/ e limpe a cópia.`);
    falhas++;
    continue;
  }
  for (const arq of coletar(alvo)) {
    const ext = path.extname(arq).toLowerCase();
    try {
      const antes = fs.readFileSync(arq);
      const { buffer, removidos } = LIMPADORES[ext](antes);
      if (!removidos.length) { intactos++; continue; }
      const tmp = arq + '.tmp-limpeza';
      fs.writeFileSync(tmp, buffer);
      fs.renameSync(tmp, arq);
      limpos++;
      console.log(`✓ ${arq}: removido ${removidos.join(', ')} (${antes.length} → ${buffer.length} bytes)`);
    } catch (e) {
      falhas++;
      console.error(`✗ ${arq}: ${e.message}`);
    }
  }
}

console.log(`\n${limpos} limpo(s), ${intactos} já estavam limpos, ${falhas} com problema.`);
process.exit(falhas ? 1 : 0);
