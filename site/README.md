# Site do study-dom

O site público do study-dom: Início, Funcionalidades (uma página por área), Preços, Baixar e a
página 404. É um site estático feito com Astro, sem JavaScript de terceiros, sem fontes ou
arquivos de fora e sem rastreadores. Este pacote é independente do app: tem o próprio
`package.json` e roda tudo de dentro desta pasta.

## Comandos

```sh
npm ci                 # instala pelo lockfile
npm run dev            # servidor de desenvolvimento (http://localhost:4321/study-dom/)
npm run build          # build estático em dist/
npm run serve          # serve dist/ como o GitHub Pages (base, 404), porta 4321
npm run check:pending  # lista as páginas de funcionalidade que ainda não estão prontas
npm run check          # links, HTML, contraste e peso, sobre o dist/ já construído
npm run review         # capturas em 3 larguras, teclado, movimento reduzido, erros do console
```

Os checks e a revisão usam o Chrome instalado na máquina (por `playwright-core`; nada de
navegador é baixado).

- `check:links`: todo href, src e srcset interno aponta para um arquivo que existe sob a base, e
  toda âncora para um id que existe. Links externos são listados, não buscados.
- `check:html`: `html-validate` com o conjunto recomendado (`.htmlvalidate.json`). Duas regras
  ficam desligadas de propósito: `no-inline-style` (as fotos e o tema usam propriedades CSS
  no atributo style) e `no-redundant-role` (a tabela de Baixar repete os papéis porque no
  telefone ela vira blocos, e o Safari perde a semântica de tabela sem eles).
- `check:contrast`: cada par de texto e fundo realmente desenhado, em todas as páginas, nos
  esquemas claro e escuro e nos seis temas da seção de temas do Início. Exige AA.
- `check:weight`: o que o Início baixa antes de rolar, em 1440 px e em 390 px. Orçamento de
  900 KB; hoje fica perto de 315 KB em 1440 px e 220 KB em 390 px.
- `review`: grava capturas em `.review/` (fora do git) e falha se houver erro no console, foco
  sem indicador ou fora da tela, controle que não responde às setas ou algo escondido com
  movimento reduzido.

## Variáveis de ambiente

| Variável | Padrão | Para quê |
| --- | --- | --- |
| `SITE_BASE` | `/study-dom/` | Caminho onde o site é publicado. `SITE_BASE=/` para servir na raiz. |
| `PUBLIC_APP_URL` | `/study-dom/app/` | Para onde vai "Testar o app". Só para pré-visualizar o site apontando para outro endereço do app. |
| `ALLOW_PENDING` | (vazio) | `1` deixa o build passar com páginas de funcionalidade pendentes, para pré-visualizar. Sem ela, o build de produção falha enquanto houver página pendente. |
| `ALLOW_MISSING_SHOTS` | (vazio) | `1` troca uma captura que falta pelo ícone do app em vez de falhar o build. Só para pré-visualizar. |

## Onde estão as coisas

- `src/config.ts`: os fatos que mudam o site inteiro (`APP_URL`, endereço das versões,
  `MACOS_AVAILABLE`).
- `src/data/features.mjs`: as páginas de funcionalidade, na ordem, com o estado de cada uma
  (`complete` ou `pending`) e o roteiro das pendentes.
- `src/data/themes.ts`: os 14 temas do app, com os valores dos tokens dele.
- `src/data/shots.ts` e `src/assets/shots/`: as capturas reais do app e o `manifest.json` delas
  (feitas por `tools/shots/`, que pertence ao processo de captura).
- `src/components/feature/`: as peças das páginas de funcionalidade. `notas.astro` e
  `problemas.astro` são o modelo de uma página nova.

## Publicação

O site é estático: `npm ci && npm run build` gera `dist/`. O build falha se alguma página de
funcionalidade ainda estiver pendente. Na publicação, `npm run assemble:pages` (na raiz do
repositório, depois de `npm run build` lá) monta `pages-dist/`: este `dist/` na raiz
(`/study-dom/`), o app em `app/` (`/study-dom/app/`) e, na raiz, as peças que levam ao app quem
usava o endereço antigo (um script no `<head>` de `index.html` e `404.html`, o `sw.js` que aposenta
o worker antigo e o manifesto antigo). Não há service worker do site; o do app fica no app.

O lint da raiz não olha esta pasta (ela tem os próprios checks, acima).

`MACOS_AVAILABLE` em `src/config.ts` está ligado: o instalador de Mac está nas versões desde a
v0.26.0.
