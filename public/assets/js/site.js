document.querySelectorAll('[data-ano]').forEach((el) => {
  el.textContent = String(new Date().getFullYear());
});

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

document.querySelectorAll('.navegacao__menu').forEach((menu) => {
  const fechar = () => { menu.open = false; };
  menu.querySelectorAll('a').forEach((link) => link.addEventListener('click', fechar));
  document.addEventListener('click', (evento) => {
    if (menu.open && !menu.contains(evento.target)) fechar();
  });
  document.addEventListener('keydown', (evento) => {
    if (evento.key !== 'Escape' || !menu.open) return;
    fechar();
    menu.querySelector('summary').focus();
  });
});
