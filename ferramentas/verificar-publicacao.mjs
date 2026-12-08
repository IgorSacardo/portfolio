import fs from 'node:fs';
import path from 'node:path';
import {
  analisarJpeg, segmentoJpegPermitido, descreverSegmentoJpeg,
  analisarPng, CHUNKS_PNG_METADADO,
  analisarWebp, CHUNKS_WEBP_METADADO,
  videoTemLocalizacao,
} from './imagens.mjs';

// Configuração
const DOMINIO_PADRAO = 'https://www.igorsacardo.com.br';

const DOMINIO = (process.env.SITE_DOMINIO || DOMINIO_PADRAO).replace(/\/+$/, '');
const RAIZ = path.resolve(process.argv[2] || 'public');

const erros = [];
const avisos = [];
const erro = (onde, msg) => erros.push(`${onde}: ${msg}`);
const aviso = (onde, msg) => avisos.push(`${onde}: ${msg}`);
const linhaDe = (texto, i) => texto.slice(0, i).split('\n').length;

const PERMITIDAS = new Set([
  '.html', '.css', '.js', '.json', '.webmanifest', '.txt', '.xml',
  '.svg', '.jpg', '.jpeg', '.png', '.webp', '.avif', '.gif', '.ico',
  '.woff2', '.woff', '.pdf', '.mp4', '.webm',
]);
const MOTIVO_PROIBIDA = {
  '.map': 'source map publica o código-fonte original',
  '.php': 'PHP não roda na Vercel: o arquivo seria entregue como texto, com o código à mostra',
  '.md': 'anotação interna não vai para o ar',
  '.zip': 'cópia de projeto não vai para o ar',
  '.env': 'arquivo de credenciais',
  '.heic': 'formato que o navegador não mostra e que carrega EXIF completo. Converta para JPEG/WebP',
  '.psd': 'arquivo de trabalho', '.fig': 'arquivo de trabalho', '.sketch': 'arquivo de trabalho',
  '.xlsx': 'planilha', '.csv': 'dados', '.sql': 'banco de dados', '.log': 'log',
};
const TEXTO = new Set(['.html', '.css', '.js', '.json', '.webmanifest', '.txt', '.xml', '.svg']);

const SEGREDOS = [
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, 'chave privada'],
  [/\bAKIA[0-9A-Z]{16}\b/, 'chave da AWS'],
  [/\bAIza[0-9A-Za-z_-]{35}\b/, 'chave do Google'],
  [/\bghp_[0-9A-Za-z]{36}\b|\bgithub_pat_[0-9A-Za-z_]{20,}/, 'token do GitHub'],
  [/\bxox[abprs]-[0-9A-Za-z-]{10,}/, 'token do Slack'],
  [/\bsk-[A-Za-z0-9_-]{20,}/, 'chave de API (sk-)'],
  [/\b[sr]k_live_[0-9A-Za-z]{10,}/, 'chave do Stripe'],
  [/\bxkeysib-[0-9a-f]{20,}/, 'chave do Brevo'],
  [/\bSG\.[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16,}/, 'chave do SendGrid'],
];
const VAZAMENTOS_LOCAIS = [
  [/\blocalhost\b|127\.0\.0\.1|0\.0\.0\.0|192\.168\.\d{1,3}\.\d{1,3}/, 'endereço local (localhost/IP interno)'],
  [/\/Users\/[^/\s"'<>]+/, 'caminho do seu Mac (revela seu usuário)'],
  [/[A-Za-z]:\\Users\\/, 'caminho do Windows (revela o usuário)'],
  [/file:\/\//, 'link file:// para o seu disco'],
];
const PLACEHOLDERS = [
  [/SEU-DOMINIO/i, 'domínio de exemplo SEU-DOMINIO'],
  [/\{\{[^{}\n]{1,60}\}\}/, 'placeholder {{...}} não preenchido'],
  [/\[PREENCHER\]/i, '[PREENCHER] não preenchido'],
  [/\b(?:www\.)?example\.(?:com|org|net)\b|\bexemplo\.com(?:\.br)?\b/i, 'domínio de exemplo'],
  [/lorem ipsum/i, 'texto lorem ipsum'],
  [/\b9{4,5}-?9{4}\b/, 'telefone de exemplo 99999-9999'],
  [/00\.000\.000\/0001-00/, 'CNPJ de exemplo'],
];

// Utilidades

function listar(dir, base = dir, saida = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const abs = path.join(dir, e.name);
    const rel = path.relative(base, abs).split(path.sep).join('/');
    if (e.isDirectory()) {
      if (e.name.startsWith('.')) erro(rel + '/', 'pasta oculta dentro da pasta publicada');
      else listar(abs, base, saida);
    } else {
      saida.push(rel);
    }
  }
  return saida;
}

const externo = (u) => /^\s*(https?:)?\/\//i.test(u || '');

function tags(html) {
  const re = /<([a-zA-Z][a-zA-Z0-9:-]*)(\s[^>]*)?>/g;
  const lista = [];
  let m;
  while ((m = re.exec(html))) {
    const attrs = {};
    const reA = /([^\s=/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;
    let a;
    while ((a = reA.exec(m[2] || ''))) attrs[a[1].toLowerCase()] = a[2] ?? a[3] ?? a[4] ?? '';
    lista.push({ nome: m[1].toLowerCase(), attrs, linha: linhaDe(html, m.index) });
  }
  return lista;
}

function rotaDe(rel) {
  if (rel === 'index.html') return '/';
  if (rel.endsWith('/index.html')) return '/' + rel.slice(0, -'/index.html'.length);
  return '/' + rel.slice(0, -'.html'.length);
}

// Checagens

function checarTexto(rel, texto, ext) {
  for (const [re, nome] of SEGREDOS) if (re.test(texto)) erro(rel, `possível SEGREDO publicado: ${nome}. Revogue a credencial ANTES de apagar daqui`);
  for (const [re, nome] of VAZAMENTOS_LOCAIS) {
    const m = texto.match(re);
    if (m) erro(`${rel}:${linhaDe(texto, m.index)}`, `${nome}: "${m[0]}"`);
  }
  for (const [re, nome] of PLACEHOLDERS) {
    const achados = [...texto.matchAll(new RegExp(re.source, re.flags + 'g'))];
    if (!achados.length) continue;
    const distintos = [...new Set(achados.map((m) => m[0]))];
    erro(`${rel}:${linhaDe(texto, achados[0].index)}`, `${nome}: ${distintos.slice(0, 8).map((s) => `"${s}"`).join(', ')}${distintos.length > 8 ? ` e mais ${distintos.length - 8}` : ''}`);
  }
  if (ext === '.css' || ext === '.js') {
    const m = texto.match(/\b(TODO|FIXME|XXX|HACK)\b/);
    if (m) aviso(`${rel}:${linhaDe(texto, m.index)}`, `anotação "${m[1]}" vai junto para o ar`);
  }
  if (ext === '.css') {
    const m = texto.match(/@import\s+(?:url\()?\s*['"]?(?:https?:)?\/\/|url\(\s*['"]?(?:https?:)?\/\//i);
    if (m) erro(`${rel}:${linhaDe(texto, m.index)}`, 'CSS carrega recurso de fora (CDN/Google Fonts). A CSP bloqueia. Baixe o arquivo para /assets');
  }
  if (ext === '.svg') {
    if (/<script\b/i.test(texto) || /\son[a-z]+\s*=/i.test(texto)) erro(rel, 'SVG com script ou evento: SVG aberto direto no navegador executa código');
    if (/<foreignObject\b/i.test(texto)) aviso(rel, 'SVG com <foreignObject> (HTML embutido)');
    if (/sodipodi:docname|inkscape:export-filename|<metadata\b|data-name=/i.test(texto)) aviso(rel, 'SVG com metadado do editor (nome de arquivo, camadas). Exporte otimizado (SVGO/SVGOMG)');
  }
}

function checarHtml(rel, html, paginas) {
  const ehErro = rel === '404.html';
  const rota = ehErro ? null : rotaDe(rel);

  const c = html.indexOf('<!--');
  if (c !== -1) erro(`${rel}:${linhaDe(html, c)}`, 'comentário HTML. Qualquer visitante lê no "Inspecionar"');

  const canonicals = [];
  const metas = {};
  for (const { nome, attrs: a, linha } of tags(html)) {
    const onde = `${rel}:${linha}`;
    for (const at of Object.keys(a)) {
      if (/^on[a-z]+$/.test(at)) erro(onde, `evento inline ${at}="…" em <${nome}>. A CSP bloqueia: use addEventListener no .js`);
      if (at === 'style') erro(onde, `atributo style em <${nome}>. A CSP bloqueia: use uma classe no .css`);
    }
    if (nome === 'style') erro(onde, '<style> inline. A CSP bloqueia: mova para o .css');
    if (nome === 'script') {
      if ('src' in a) {
        if (externo(a.src)) erro(onde, `script de fora (${a.src}). A CSP bloqueia e é risco de cadeia de suprimentos: hospede o arquivo`);
      } else if ((a.type || '').toLowerCase() !== 'application/ld+json') {
        erro(onde, '<script> inline. A CSP bloqueia: mova para o .js');
      }
    }
    if (nome === 'link') {
      const rel_ = (a.rel || '').toLowerCase();
      if (rel_ === 'canonical') canonicals.push(a.href);
      if (externo(a.href) && /stylesheet|preload|modulepreload|icon|manifest|prefetch|preconnect|dns-prefetch/.test(rel_)) {
        const google = /fonts\.(googleapis|gstatic)\.com/.test(a.href);
        erro(onde, google
          ? 'Google Fonts: envia o IP do visitante ao Google e a CSP bloqueia. Baixe o .woff2 para /assets/fontes'
          : `recurso de fora (${a.href}). A CSP bloqueia: hospede o arquivo`);
      }
    }
    if (['img', 'source', 'video', 'audio', 'track', 'input'].includes(nome)) {
      for (const at of ['src', 'srcset', 'poster']) {
        if (a[at] && a[at].split(',').some((s) => externo(s.trim()))) erro(onde, `<${nome} ${at}> de fora. A CSP bloqueia e quem hospeda vê cada visita: hospede a mídia`);
      }
    }
    if (['iframe', 'frame', 'object', 'embed'].includes(nome)) erro(onde, `<${nome}>: a CSP bloqueia. Se for vídeo do YouTube, troque por imagem com link`);
    if (nome === 'form') erro(onde, '<form>: a CSP tem form-action \'none\'. Formulário é decisão de projeto (terceiro, dado pessoal, LGPD)');
    if (nome === 'base') erro(onde, '<base>: a CSP tem base-uri \'none\'');
    if (nome === 'meta') {
      const chave = (a.property || a.name || '').toLowerCase();
      if (chave) metas[chave] = a.content ?? '';
      if ((a['http-equiv'] || '').toLowerCase() === 'content-security-policy') aviso(onde, 'CSP em <meta> soma com a do vercel.json e confunde. Mantenha só a do vercel.json');
    }
    if (nome === 'a' && 'href' in a) {
      const h = a.href.trim();
      if (/^javascript:/i.test(h)) erro(onde, 'link javascript:');
      if (h === '#' || h === '') erro(onde, 'link vazio (href="#"): placeholder ou rede social sem endereço');
      if (/^http:\/\//i.test(h)) aviso(onde, `link sem HTTPS: ${h}`);
      if ((a.target || '').toLowerCase() === '_blank' && !/noopener|noreferrer/.test(a.rel || '')) aviso(onde, 'target="_blank" sem rel="noopener"');
    }
  }

  for (const m of html.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try { JSON.parse(m[1]); } catch (e) { erro(`${rel}:${linhaDe(html, m.index)}`, `JSON-LD inválido (${e.message})`); }
  }

  const robots = `${metas.robots || ''} ${metas.googlebot || ''}`.toLowerCase();
  if (ehErro) {
    if (!robots.includes('noindex')) erro(rel, 'página de erro sem <meta name="robots" content="noindex">');
    if (canonicals.length) erro(rel, 'página de erro não deve ter canonical');
    return;
  }

  paginas.add(rota);
  const esperado = DOMINIO + rota;
  if (robots.includes('noindex')) erro(rel, 'noindex: a página some do Google. Só a 404 pode ter');
  if (canonicals.length !== 1) erro(rel, `precisa de exatamente 1 canonical (tem ${canonicals.length}). Esperado: ${esperado}`);
  else if (canonicals[0] !== esperado) erro(rel, `canonical "${canonicals[0]}" ≠ "${esperado}"`);
  if (!metas['og:url']) aviso(rel, 'sem og:url (o preview no LinkedIn/WhatsApp fica pior)');
  else if (metas['og:url'] !== esperado) erro(rel, `og:url "${metas['og:url']}" ≠ "${esperado}"`);
  if (!metas['og:title']) aviso(rel, 'sem og:title');
  for (const chave of ['og:image', 'twitter:image']) {
    const img = metas[chave];
    if (!img) continue;
    if (!img.startsWith(DOMINIO + '/')) { erro(rel, `${chave} precisa ser absoluta e do seu domínio: ${img}`); continue; }
    const arq = path.join(RAIZ, decodeURIComponent(img.slice(DOMINIO.length + 1)));
    if (!fs.existsSync(arq)) erro(rel, `${chave} aponta para arquivo que não existe: ${img}`);
    else if (fs.statSync(arq).size > 300 * 1024) aviso(rel, `${chave} acima de 300 KB: o WhatsApp não mostra o preview`);
  }
}

function checarBinario(rel, ext, b) {
  try {
    if (ext === '.jpg' || ext === '.jpeg') {
      const { segmentos, fim } = analisarJpeg(b);
      for (const s of segmentos) if (!segmentoJpegPermitido(s)) erro(rel, `metadado na imagem: ${descreverSegmentoJpeg(s)}`);
      if (fim < b.length) {
        const resto = b.subarray(fim);
        if (resto.includes(Buffer.from([0xff, 0xd8, 0xff]))) erro(rel, 'imagem anexada depois do fim do JPEG (mapa HDR/profundidade do iPhone), com metadado próprio');
        else if (resto.some((x) => x !== 0)) aviso(rel, `${resto.length} bytes depois do fim do JPEG`);
      }
    } else if (ext === '.png') {
      const { chunks, fim } = analisarPng(b);
      const meta = chunks.filter((c) => CHUNKS_PNG_METADADO.has(c.tipo)).map((c) => c.tipo);
      if (meta.length) erro(rel, `metadado no PNG: ${[...new Set(meta)].join(', ')}`);
      if (fim < b.length) erro(rel, `${b.length - fim} bytes escondidos depois do fim do PNG`);
    } else if (ext === '.webp') {
      const meta = analisarWebp(b).chunks.filter((c) => CHUNKS_WEBP_METADADO.has(c.tipo)).map((c) => c.tipo.trim());
      if (meta.length) erro(rel, `metadado no WebP: ${meta.join(', ')}`);
    } else if (ext === '.mp4') {
      if (videoTemLocalizacao(b)) erro(rel, 'vídeo com LOCALIZAÇÃO GPS de onde foi gravado. Exporte de novo sem localização');
    } else if (ext === '.avif' || ext === '.webm') {
      aviso(rel, 'metadados deste formato não são verificados. Exporte por uma ferramenta que remova metadados');
    } else if (ext === '.pdf') {
      const t = b.toString('latin1');
      const campos = ['Author', 'Creator', 'Producer']
        .map((k) => { const m = t.match(new RegExp(`/${k}\\s*\\(([^)]{1,80})\\)`)); return m ? `${k}=${m[1]}` : null; })
        .filter(Boolean);
      aviso(rel, `PDF publicado e indexável${campos.length ? ` (${campos.join('; ')})` : ''}. Confira se não tem telefone, endereço residencial ou CPF`);
    }
  } catch (e) {
    erro(rel, `arquivo corrompido ou com extensão errada (${e.message})`);
  }
}

// Execução

if (!fs.existsSync(RAIZ) || !fs.statSync(RAIZ).isDirectory()) {
  console.error(`Pasta não encontrada: ${RAIZ}`);
  process.exit(2);
}
if (!/^https:\/\/[a-z0-9.-]+\.[a-z]{2,}$/i.test(DOMINIO) || /SEU-DOMINIO/i.test(DOMINIO)) {
  erro('configuração', `domínio inválido ou ainda de exemplo: "${DOMINIO}". Edite DOMINIO_PADRAO no topo deste arquivo`);
}

const arquivos = listar(RAIZ);
const paginas = new Set();
let tamanhoTotal = 0;

for (const rel of arquivos) {
  const nome = path.posix.basename(rel);
  const ext = path.posix.extname(nome).toLowerCase();
  if (nome.startsWith('.')) {
    if (nome === '.DS_Store') aviso(rel, '.DS_Store do Finder (fica fora do deploy pelo .gitignore, mas apague)');
    else erro(rel, 'arquivo oculto na pasta publicada');
    continue;
  }
  if (!PERMITIDAS.has(ext)) {
    erro(rel, `tipo de arquivo não permitido no ar${MOTIVO_PROIBIDA[ext] ? `: ${MOTIVO_PROIBIDA[ext]}` : ''}`);
    continue;
  }
  const abs = path.join(RAIZ, rel);
  const b = fs.readFileSync(abs);
  tamanhoTotal += b.length;
  if (b.length > 5 * 1024 * 1024) aviso(rel, `${(b.length / 1048576).toFixed(1)} MB: pesado para um portfólio`);
  if (TEXTO.has(ext)) {
    const texto = b.toString('utf8');
    checarTexto(rel, texto, ext);
    if (ext === '.html') checarHtml(rel, texto, paginas);
  } else {
    checarBinario(rel, ext, b);
  }
}

// Sitemap e robots
const caminhoSitemap = path.join(RAIZ, 'sitemap.xml');
if (!fs.existsSync(caminhoSitemap)) {
  erro('sitemap.xml', 'não existe');
} else {
  const locs = [...fs.readFileSync(caminhoSitemap, 'utf8').matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/g)].map((m) => m[1]);
  const noSitemap = new Set();
  for (const loc of locs) {
    if (!loc.startsWith(DOMINIO + '/')) { erro('sitemap.xml', `URL fora do domínio: ${loc}`); continue; }
    const rota = loc.slice(DOMINIO.length) === '/' ? '/' : loc.slice(DOMINIO.length).replace(/\/$/, '');
    noSitemap.add(rota);
    if (!paginas.has(rota)) erro('sitemap.xml', `aponta para página que não existe: ${loc}`);
  }
  for (const rota of paginas) if (!noSitemap.has(rota)) erro('sitemap.xml', `página fora do sitemap: ${DOMINIO}${rota}`);
}
const caminhoRobots = path.join(RAIZ, 'robots.txt');
if (!fs.existsSync(caminhoRobots)) {
  erro('robots.txt', 'não existe');
} else {
  const robots = fs.readFileSync(caminhoRobots, 'utf8');
  if (!robots.toLowerCase().includes(`sitemap: ${DOMINIO}/sitemap.xml`.toLowerCase())) erro('robots.txt', `falta a linha "Sitemap: ${DOMINIO}/sitemap.xml"`);
  if (/^\s*disallow:\s*\/\s*$/im.test(robots)) erro('robots.txt', '"Disallow: /" bloqueia o site inteiro nos buscadores');
}
if (!fs.existsSync(path.join(RAIZ, '404.html'))) aviso('404.html', 'não existe (a Vercel mostra a página de erro dela)');

// Relatório

console.log(`Verificando ${path.relative(process.cwd(), RAIZ) || '.'}/ para ${DOMINIO}`);
console.log(`${arquivos.length} arquivos, ${paginas.size} páginas, ${(tamanhoTotal / 1024).toFixed(0)} KB\n`);
if (avisos.length) {
  console.log(`! ${avisos.length} aviso(s) — não bloqueiam, mas leia:`);
  for (const a of avisos) console.log(`  - ${a}`);
  console.log('');
}
if (erros.length) {
  console.log(`✗ ${erros.length} erro(s) — PUBLICAÇÃO BLOQUEADA:`);
  for (const e of erros) console.log(`  - ${e}`);
  process.exit(1);
}
console.log('✓ Nada bloqueante. Pode publicar.');
