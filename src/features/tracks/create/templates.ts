import { parseRoadmapOutline, type Roadmap } from '@/vault'

// The ready-made roadmaps of "A partir de um modelo": static text shipped with the guide (and
// loaded with it, never in the first load). Each is written in the same indented outline a chat's
// reply uses, so one reader (parseRoadmapOutline) turns both into a roadmap; the tests check every
// one reads without a problem and can be written.

export interface RoadmapTemplate {
  id: string
  /** The outline: `# título`, `> descrição`, `- bloco`, `  - tópico`, `  - [recurso](https://…)`. */
  outline: string
}

export interface ReadTemplate {
  id: string
  title: string
  roadmap: Roadmap
}

const python = `# Python do zero
> Da primeira linha de código a programas organizados e testados.

- Primeiros passos
  > Instalar o Python, usar o terminal e rodar o primeiro programa.
  - Instalação e terminal
  - O interpretador interativo
  - Editor de código
  - [Tutorial oficial](https://docs.python.org/pt-br/3/tutorial/)
- Fundamentos da linguagem
  - Variáveis e tipos
    - Números
    - Textos
    - Verdadeiro e falso
  - Operadores
  - Entrada e saída
- Controle de fluxo
  - Condições com if
  - Repetição com for e while
  - Erros e exceções
- Coleções
  - Listas
  - Tuplas
  - Dicionários
  - Conjuntos
  - Compreensões de lista
- Funções e módulos
  - Definir funções
    - Parâmetros e retorno
    - Funções lambda
  - Módulos e pacotes
  - A biblioteca padrão
  - [Biblioteca padrão](https://docs.python.org/pt-br/3/library/index.html)
- Arquivos e dados
  - Ler e gravar arquivos
  - CSV e JSON
  - Ambientes virtuais e pip
- Orientação a objetos
  - Classes e objetos
  - Herança
  - Métodos especiais
- Boas práticas
  - Estilo de código
  - Testes automatizados
  - Depuração
  - [Guia de estilo PEP 8](https://peps.python.org/pep-0008/)
  - [Documentação do pytest](https://docs.pytest.org/)
`

const frontend = `# Frontend (HTML, CSS, JavaScript e React)
> Páginas bem estruturadas, bonitas e interativas, até aplicações com React.

- Como a web funciona
  > O que acontece entre digitar um endereço e ver a página.
  - Navegador e servidor
  - HTTP e endereços
  - Ferramentas do navegador
  - [Aprenda desenvolvimento web (MDN)](https://developer.mozilla.org/pt-BR/docs/Learn)
- HTML
  - Estrutura de uma página
  - Textos, links e imagens
  - Formulários
  - HTML semântico
  - [Referência de HTML (MDN)](https://developer.mozilla.org/pt-BR/docs/Web/HTML)
- CSS
  - Seletores e cascata
  - Modelo de caixa
  - Layout
    - Flexbox
    - Grid
  - Design responsivo
  - [Referência de CSS (MDN)](https://developer.mozilla.org/pt-BR/docs/Web/CSS)
- JavaScript
  - Variáveis, tipos e funções
  - Arrays e objetos
  - DOM e eventos
  - Código assíncrono
    - Promises
    - async e await
    - fetch
  - [Guia de JavaScript (MDN)](https://developer.mozilla.org/pt-BR/docs/Web/JavaScript/Guide)
- Ferramentas
  - Terminal e npm
  - Git básico
  - Empacotadores como o Vite
- React
  - Componentes e JSX
  - Props e estado
  - Efeitos
  - Listas e formulários
  - [Aprenda React](https://react.dev/learn)
- Acessibilidade e qualidade
  - Teclado e leitores de tela
  - Contraste e textos alternativos
  - Testes de componentes
  - [Aprenda acessibilidade (web.dev)](https://web.dev/learn/accessibility)
`

const git = `# Git e GitHub
> Do primeiro commit ao trabalho em equipe com pull requests.

- Fundamentos
  > O que é controle de versão e como o Git guarda o histórico.
  - Instalação e configuração
  - Repositório, commit e histórico
    - Mensagens de commit
    - Ver o histórico
  - Desfazer mudanças
  - [Livro Pro Git](https://git-scm.com/book/pt-br/v2)
- Branches
  - Criar e trocar de branch
  - Merge
  - Conflitos
  - Rebase
  - [Aprenda branches jogando](https://learngitbranching.js.org/?locale=pt_BR)
- Repositórios remotos
  - Clone, push e pull
  - Fetch e origin
  - Chaves SSH
- GitHub
  - Criar um repositório
  - Issues
  - README e documentação
  - [Primeiros passos no GitHub](https://docs.github.com/pt/get-started)
- Trabalho em equipe
  - Pull requests
  - Revisão de código
  - Fork e contribuição em projetos abertos
- Automação
  - GitHub Actions
  - Releases e tags
  - [Documentação do GitHub Actions](https://docs.github.com/pt/actions)
`

const algorithms = `# Estruturas de dados e algoritmos
> A base para resolver problemas com eficiência e ir bem em entrevistas.

- Complexidade
  > Como medir o custo de um algoritmo em tempo e memória.
  - Notação O grande
  - Melhor, pior e caso médio
  - [Tabela de complexidades](https://www.bigocheatsheet.com/)
- Estruturas lineares
  - Arrays
  - Listas ligadas
  - Pilhas
  - Filas
- Busca e ordenação
  - Busca binária
  - Ordenação
    - Merge sort
    - Quick sort
    - Counting sort
  - Dois ponteiros e janela deslizante
- Tabelas hash
  - Funções de hash
  - Colisões
  - Contagem e agrupamento
- Recursão
  - Casos base
  - Backtracking
  - Dividir e conquistar
- Árvores
  - Árvores binárias
  - Árvores de busca
  - Heaps
  - Tries
- Grafos
  - Representações
  - Busca em largura e em profundidade
  - Caminhos mínimos
    - Dijkstra
    - Bellman-Ford
  - Ordenação topológica
  - [Algoritmos explicados (cp-algorithms)](https://cp-algorithms.com/)
- Programação dinâmica
  - Memorização
  - Tabelas
  - Problemas clássicos
  - [Visualizações de algoritmos](https://visualgo.net/pt)
`

const english = `# Inglês para programadores
> Ler documentação, escrever mensagens e conversar em reuniões com segurança.

- Leitura técnica
  > Entender documentação, erros e respostas de fóruns.
  - Vocabulário de programação
  - Ler mensagens de erro
  - Ler documentação
  - [Dicionário Cambridge](https://dictionary.cambridge.org/pt/)
- Gramática essencial
  - Presente e passado
    - Simple present
    - Simple past
    - Present perfect
  - Verbos modais
  - Voz passiva
  - Phrasal verbs comuns
- Escrita
  - Mensagens de commit
  - Issues e pull requests
  - E-mails e mensagens de chat
  - [Guia de estilo de documentação do Google](https://developers.google.com/style)
- Escuta
  - Vídeos e palestras técnicas
  - Podcasts
  - [Pronúncia em vídeos reais (YouGlish)](https://youglish.com/)
- Conversação
  - Apresentar-se e falar do seu trabalho
  - Reuniões diárias
  - Explicar uma solução
- Entrevistas
  - Perguntas comportamentais
  - Entrevista técnica em inglês
  - [Aulas gratuitas do British Council](https://learnenglish.britishcouncil.org/)
`

const sql = `# Banco de dados SQL
> Guardar, consultar e organizar dados com SQL.

- Fundamentos
  > O que é um banco de dados relacional.
  - Tabelas, linhas e colunas
  - Chaves primárias e estrangeiras
  - Instalar um banco para praticar
  - [Exercícios interativos (SQLBolt)](https://sqlbolt.com/)
- Consultas
  - SELECT e WHERE
  - Ordenar e limitar
  - Funções de texto e data
- Juntando tabelas
  - INNER JOIN
  - LEFT JOIN
  - Subconsultas
- Agregação
  - GROUP BY
  - HAVING
  - Funções de janela
- Alterando dados
  - INSERT, UPDATE e DELETE
  - Transações
- Modelagem
  - Normalização
  - Relacionamentos
    - Um para muitos
    - Muitos para muitos
  - Restrições
- Desempenho
  - Índices
  - Planos de execução
  - [Use The Index, Luke](https://use-the-index-luke.com/pt)
- Na prática
  - SQL no código da aplicação
  - Migrações
  - Cópias de segurança
  - [Tutorial do PostgreSQL](https://www.postgresql.org/docs/current/tutorial.html)
`

export const ROADMAP_TEMPLATES: readonly RoadmapTemplate[] = [
  { id: 'python', outline: python },
  { id: 'frontend', outline: frontend },
  { id: 'git', outline: git },
  { id: 'algoritmos', outline: algorithms },
  { id: 'ingles', outline: english },
  { id: 'sql', outline: sql },
]

const read = new Map<string, ReadTemplate>()

/** The template `id` read as a roadmap (once; later calls get the same object), or null. */
export function readTemplate(id: string): ReadTemplate | null {
  const known = read.get(id)
  if (known !== undefined) return known
  const template = ROADMAP_TEMPLATES.find((item) => item.id === id)
  if (template === undefined) return null
  const outline = parseRoadmapOutline(template.outline)
  const value = { id, title: outline.title, roadmap: outline.roadmap }
  read.set(id, value)
  return value
}
