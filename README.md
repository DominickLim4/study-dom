# study-dom

Plataforma pessoal de estudos de tecnologia: notas, prática de problemas de algoritmos com execução de código, diagramas, tarefas, revisão espaçada e foco, num único aplicativo.

**Estado: em construção.** Versão web em https://dominicklim4.github.io/study-dom/

## O que já funciona

- **Vault no navegador:** o aplicativo cria um vault (a pasta dos seus arquivos) e o mantém entre visitas; exporta como `.zip` e importa de volta.
- **Notas:** editor de blocos que grava Markdown, com tabelas, blocos de código com realce, listas de tarefas e imagens coladas; links entre notas (`[[nota]]`) com autocompletar e painel de backlinks; abas; salvamento automático que nunca sobrescreve uma mudança feita em outra aba.
- **Organização:** árvore de arquivos com renomear (atualizando os links), mover, excluir para a lixeira e desfazer; busca por título e por texto na paleta de comandos (`Ctrl/⌘ K`); nota diária.
- **Tarefas:** qualquer linha `- [ ]` de qualquer nota, com `@due(2026-12-05)` e `@priority(high)`; visões Hoje, Próximas e Por nota; marcar na lista reescreve só aquela linha; captura rápida para a nota diária.
- **Início:** o que há para hoje, as tarefas do dia e as notas recentes.
- **Painéis lado a lado:** até quatro telas ao mesmo tempo, com arranjo automático, redimensionar e maximizar.
- **Diagramas:** desenhos com Excalidraw guardados como arquivos do vault, com pré-visualização dentro das notas.
- **Problemas:** enunciado próprio, editor de código, casos de teste e execução de JavaScript, TypeScript e Python no próprio navegador, isolada do resto do app; cada tentativa fica registrada.
- **Cursos:** aulas curtas com perguntas, exercícios de código e cartões interativos; o conteúdo é gerado fora do app (você copia um pedido, cola a resposta) e importado sem nunca sobrescrever o que já existe.
- **Revisão espaçada:** cartões de pergunta e resposta escritos nas notas e problemas já resolvidos voltam na hora certa, numa sessão só com o teclado.
- **Foco e progresso:** timer de foco que sobrevive a recarregar, a linha de retenção na tela inicial (dias estudados para trás, revisões previstas para a frente), totais da semana e trilhas de estudo com avanço.
- **Código que roda nas notas:** blocos de JavaScript, TypeScript e Python têm "Executar".
- **Instalável e offline:** depois da primeira visita o app abre sem rede; uma versão nova só entra quando você aceita, depois de salvar o que está aberto.
- Tema claro e escuro; tudo operável pelo teclado.

## O que está previsto

- App de desktop para macOS e Windows, com os arquivos numa pasta sincronizada.

O app é construído primeiro para o navegador e depois portado para desktop a partir do mesmo código.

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
