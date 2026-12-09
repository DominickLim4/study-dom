# study-dom

Plataforma pessoal de estudos de tecnologia: notas, prática de problemas de algoritmos com execução de código, diagramas, tarefas, revisão espaçada e foco, num único aplicativo.

**Estado: em construção.** Versão web em https://dominicklim4.github.io/study-dom/app/ (o endereço https://dominicklim4.github.io/study-dom/ mostra o site do projeto; quem usava o app nele é levado ao endereço novo com os mesmos dados).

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

## Usar com o Claude

Um servidor MCP local deixa o Claude (o app de desktop ou o Claude Code) montar e editar roadmaps e cursos direto no seu cofre: "usando o study-dom, monte um roadmap destes tópicos: …", "reescreva a aula 3 com mais exemplos", "junte os módulos 2 e 3". O que ele cria ou muda aparece no app em seguida.

- Ele cria roadmaps, cursos e aulas, e edita os que já existem: o texto de uma aula, os dados e o sumário de um curso (renomear, reordenar, tirar aulas), os blocos de um roadmap. Título repetido na criação vira "Nome 2".
- Antes de editar, ele lê o que vai mudar; se você mexeu no app depois disso, a edição é recusada e nada muda. A versão anterior de cada arquivo editado vai para a Lixeira do cofre (Notas › Lixeira), de onde "Restaurar" a traz de volta ao lado da atual; aula tirada de um curso também vai para a Lixeira, como no app.
- Nunca apaga nada de vez, não renomeia pastas nem arquivos e não toca em notas fora de cursos e roadmaps.
- A aula e as atividades que ficam guardam os mesmos ids, então o progresso e a revisão espaçada continuam; uma marca de marca-texto cujo trecho sumiu do texto fica em "Sem lugar" na aula, sem se perder.
- Roda só no seu computador, sem rede. Usa a pasta escolhida no app de computador; para outra pasta, passe `--vault <pasta>` (ou a variável `STUDY_DOM_VAULT`).
- Cursos criados assim ficam marcados no app como conteúdo gerado.

Para montar, com o repositório clonado:

```
npm ci
npm run build:mcp   # gera dist-mcp/study-dom-mcp.js
```

Descubra o caminho completo do Node (`which node` no Mac, `where node` no Windows) e do arquivo gerado. No **Claude desktop**, abra Configurações › Desenvolvedor › Editar configuração e acrescente em `claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "study-dom": {
      "command": "/caminho/completo/do/node",
      "args": ["/caminho/completo/do/study-dom/dist-mcp/study-dom-mcp.js"]
    }
  }
}
```

No Windows os caminhos levam barras duplas (`"C:\\Program Files\\nodejs\\node.exe"`). Feche o Claude por completo e abra de novo. No **Claude Code**:

```
claude mcp add --scope user --transport stdio study-dom -- /caminho/completo/do/node /caminho/completo/do/study-dom/dist-mcp/study-dom-mcp.js
```

Depois de atualizar o repositório, rode `npm run build:mcp` de novo.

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

O GitHub Pages publica o site (pasta `site/`, projeto à parte) na raiz e o app em `app/`. Para montar a pasta publicada localmente: `npm run build`, depois `cd site && npm ci && npm run build`, e `npm run assemble:pages` (gera `pages-dist/`).

## Licença

Todos os direitos reservados. O código é público apenas para consulta; veja [LICENSE](LICENSE).
