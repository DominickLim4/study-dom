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

## App para computador

O mesmo app, feito a partir do mesmo código da versão web, com os arquivos numa pasta comum do computador. Os instaladores ficam na [versão mais recente](https://github.com/DominickLim4/study-dom/releases/latest), em "Assets".

### Instalar no Windows

1. Baixe `study-dom_<versão>_x64-setup.exe` e abra. A instalação é só para o seu usuário.
2. O instalador não tem certificado de código, então o Windows pode avisar na primeira vez: em "Mais informações", escolha "Executar assim mesmo" (ou equivalente).

### Instalar no Mac

Um só arquivo serve para Macs com Apple Silicon e com Intel, com macOS 13 (Ventura) ou mais novo.

1. Baixe `study-dom_<versão>_universal.dmg`, abra e arraste o study-dom para a pasta Aplicativos. Deixe o app lá: fora de Aplicativos, a atualização automática não consegue trocar o app.
2. O app não é autenticado pela Apple, então o macOS bloqueia a primeira abertura. Tente abrir uma vez, feche o aviso e vá em Ajustes do Sistema › Privacidade e Segurança: perto do fim, em Segurança, clique em "Abrir Mesmo Assim" e confirme (os nomes podem variar com a versão do macOS; procure o equivalente).
   - Alternativa pelo Terminal: `xattr -dr com.apple.quarantine /Applications/study-dom.app` e abra o app normalmente.

No Mac, o Spotify toca dentro do app; os links do YouTube abrem no navegador, porque o YouTube não deixa tocar dentro do app.

### Onde ficam os dados e como atualiza

- Na primeira abertura, o app pede a pasta do cofre: os seus arquivos ficam nela, fora do app. Pode ser uma pasta do Google Drive.
- Reinstalar ou atualizar o app não mexe nessa pasta.
- Versões novas chegam pelo próprio app: ele avisa, salva o que está aberto e instala quando você aceita.

## Seus dados ficam com você

- No navegador, tudo é guardado no armazenamento do próprio navegador, com exportação e importação para cópia de segurança.
- No computador, os dados são arquivos comuns numa pasta que você escolhe, que pode estar no Google Drive.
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
