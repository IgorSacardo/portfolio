# Igor Sacardo

Código do meu site pessoal. Sou dev em formação e procuro meu primeiro emprego em backend. O site é onde conto quem sou e o que já fiz.

**No ar:** [www.igorsacardo.com.br](https://www.igorsacardo.com.br)

## Sobre o projeto

Uma página só, em HTML, CSS e JavaScript puros: sem framework, sem biblioteca e sem etapa de build. Fontes e imagens ficam no próprio site, e nada é carregado de fora.

## Tecnologias

- HTML e CSS, com as fontes Plus Jakarta Sans e Geist Mono servidas pelo próprio site
- JavaScript sem biblioteca, só para o ano do rodapé e a inclinação da foto
- Node.js nas ferramentas, sem `package.json` e sem dependência
- Vercel, com deploy a cada push na `main`

## Como rodar localmente

```bash
git clone https://github.com/IgorSacardo/portfolio.git
cd portfolio
npx serve public
```

O `serve` mostra o visual, mas não aplica os headers do `vercel.json`. Para rodar a mesma checagem do deploy:

```bash
node ferramentas/verificar-publicacao.mjs public
```

## Créditos

As fontes são distribuídas sob a SIL Open Font License, com o texto de cada licença em `public/assets/fontes/`. O logo do LinkedIn é marca do respectivo dono.
