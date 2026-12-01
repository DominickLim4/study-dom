# study-dom

Plataforma pessoal de estudos de tecnologia: notas, prática de problemas de algoritmos com execução de código, diagramas, tarefas, revisão espaçada e foco, num único aplicativo.

**Estado: em construção.** Versão web em https://dominicklim4.github.io/study-dom/

## O que já funciona

- O aplicativo abre no navegador, cria um vault (a pasta dos seus arquivos) e o mantém entre visitas.
- Exportar o vault como `.zip` e importar de volta.
- Tema claro e escuro, paleta de comandos (`Ctrl/⌘ K`) e atalhos de teclado.

## O que está previsto

- **Notas** em blocos, gravadas como Markdown, com links entre notas.
- **Problemas** de algoritmos com editor, casos de teste e execução de JavaScript, TypeScript e Python no próprio app.
- **Diagramas** com Excalidraw, embutidos nas notas.
- **Tarefas** escritas dentro das notas e reunidas numa visão do dia.
- **Revisão espaçada** de cartões e de problemas já resolvidos.
- **Foco**: timer e acompanhamento do que foi estudado.

O app é construído primeiro para o navegador e depois portado para desktop (macOS e Windows) a partir do mesmo código.

## Seus dados ficam com você

- No navegador, tudo é guardado no armazenamento do próprio navegador, com exportação e importação para cópia de segurança.
- No desktop, os dados serão arquivos comuns numa pasta que você escolhe, que pode estar no Google Drive.
- O app não tem servidor, não tem conta e não envia nenhuma informação de uso.
- Este repositório contém apenas o código. Dados de estudo nunca fazem parte dele, então atualizar o app não altera o que você guardou.

## Desenvolvimento

Requer Node 26.

```
npm ci
npm run dev        # servidor de desenvolvimento
npm run build      # build estático em dist/
npm test           # testes de unidade
npm run lint && npm run typecheck
```

## Licença

Todos os direitos reservados. O código é público apenas para consulta; veja [LICENSE](LICENSE).
