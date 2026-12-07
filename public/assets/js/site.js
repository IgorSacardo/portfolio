// Todo comportamento fica aqui, em arquivo .js: a CSP (script-src 'self') bloqueia
// <script> inline e atributos onclick="...". Para reagir a clique, use addEventListener.

document.querySelectorAll('[data-ano]').forEach((el) => {
  el.textContent = String(new Date().getFullYear());
});

// Foto com [data-inclinar] (a do topo): enquanto o mouse está sobre a foto, o
// quadro inclina em perspectiva na direção dele e a imagem desliza um pouco por dentro.
// Fora da foto, nada se mexe. Só com mouse de verdade (no toque não existe "passar por
// cima") e nunca com "reduzir movimento" ligado no sistema.
//
// O JS só calcula quatro variáveis; quem desenha é o site.css. Mudar estilo pelo CSSOM
// (style.setProperty) é permitido pela CSP; style="..." escrito no HTML não seria.
const temMouse = window.matchMedia('(hover: hover) and (pointer: fine)');
const reduzirMovimento = window.matchMedia('(prefers-reduced-motion: reduce)');
const INCLINACAO_MAX = 8; // graus, com o mouse na borda
const DESLIZE_MAX = 12; // px, de uma borda à outra
const VARIAVEIS = ['--incl-x', '--incl-y', '--desl-x', '--desl-y'];
const limitar = (v) => Math.min(0.5, Math.max(-0.5, v));

document.querySelectorAll('[data-inclinar]').forEach((foto) => {
  let pedido = 0;

  foto.addEventListener('pointermove', (evento) => {
    if (evento.pointerType !== 'mouse' || !temMouse.matches || reduzirMovimento.matches) return;
    // A moldura (.foto) não se mexe, então a medida dela é estável: só o quadro de dentro inclina.
    const caixa = foto.getBoundingClientRect();
    const x = limitar((evento.clientX - caixa.left) / caixa.width - 0.5);
    const y = limitar((evento.clientY - caixa.top) / caixa.height - 0.5);
    cancelAnimationFrame(pedido);
    pedido = requestAnimationFrame(() => {
      foto.classList.add('inclinando');
      foto.style.setProperty('--incl-x', `${(-y * 2 * INCLINACAO_MAX).toFixed(2)}deg`);
      foto.style.setProperty('--incl-y', `${(x * 2 * INCLINACAO_MAX).toFixed(2)}deg`);
      foto.style.setProperty('--desl-x', `${(-x * DESLIZE_MAX).toFixed(1)}px`);
      foto.style.setProperty('--desl-y', `${(-y * DESLIZE_MAX).toFixed(1)}px`);
    });
  });

  foto.addEventListener('pointerleave', () => {
    cancelAnimationFrame(pedido);
    foto.classList.remove('inclinando');
    VARIAVEIS.forEach((nome) => foto.style.removeProperty(nome));
  });
});
