import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { APP_MODULES, startModules } from '@/app/modules'
import { parseHash, type Route } from '@/app/router'
import { CORE_AREAS, navGroups } from '@/app/shell/nav-model'
import { probeModule } from '@/app/testing/probe-module'
import { guidesStrings } from './strings'
import { TOUR_IDS, isTourId, startingArea, tourIdFor, tourOf } from './tours'

describe('the guides of the areas', () => {
  // The app as it starts: its modules installed (Leituras is one).
  let stop: () => void = () => undefined
  beforeEach(() => {
    stop = startModules()
  })
  afterEach(() => {
    stop()
  })

  it('cover every area of the navigation, Configurações and Perfil', () => {
    // The app's own guides are its own areas' (and the course screen's); a module's is its own.
    expect([...TOUR_IDS].sort()).toEqual([...CORE_AREAS, 'course'].sort())
    expect(isTourId('courses')).toBe(true)
    expect(isTourId('readings')).toBe(false)
    expect(isTourId('tracks')).toBe(false)
    expect(isTourId('music')).toBe(false)
    for (const area of navGroups().flatMap((group) => group.items)) {
      expect(tourOf(area).steps.length).toBeGreaterThanOrEqual(3)
    }
  })

  it('have 3 to 6 steps, each with a title and a text, the first one pointing at something', () => {
    for (const id of TOUR_IDS) {
      const tour = tourOf(id)
      expect(tour.steps.length).toBeGreaterThanOrEqual(3)
      expect(tour.steps.length).toBeLessThanOrEqual(6)
      expect(tour.steps.length).toBe(guidesStrings.tours[id].length)
      expect(tour.steps[0]?.target).not.toBeNull()
      expect(tour.steps[0]?.optional).toBeUndefined()
      for (const step of tour.steps) {
        expect(step.title.trim()).not.toBe('')
        expect(step.text.length).toBeGreaterThan(20)
        expect(step.text.length).toBeLessThan(260)
      }
    }
  })

  it('give Leituras its guide as it has always been: same id, steps, texts and targets', () => {
    expect(tourOf('readings')).toEqual({
      id: 'readings',
      area: 'Leituras',
      steps: [
        {
          title: 'O que ler e assistir',
          text: 'Artigos, vídeos, livros e cursos que você quer ver, separados em Lendo, Quero ler e Lidos. O botão ao lado de cada um passa para o próximo estado.',
          target: 'readings-shelves',
        },
        {
          title: 'Nova leitura',
          text: 'Guarde um título e, se tiver, o link. O app não abre nem baixa nada do link: ele só aparece aqui para você abrir numa outra aba.',
          target: 'readings-new',
        },
        {
          title: 'Anotar',
          text: 'Cada leitura é uma nota. Clique no título para escrever o que achou; ela entra na busca e nos links como qualquer outra nota.',
          target: null,
        },
      ],
    })
  })

  it('give Questões its guide as it has always been: same id, steps, texts and targets', () => {
    expect(tourOf('questions')).toEqual({
      id: 'questions',
      area: 'Questões',
      steps: [
        {
          title: 'Temas de questões',
          text: 'Cada tema é um arquivo de questões, de múltipla escolha ou de certo ou errado. As questões das aulas aparecem sozinhas em Dos cursos. Ao lado de cada tema: quantas há, quantas você respondeu e o acerto.',
          target: 'questions-tree',
        },
        {
          title: 'Praticar',
          text: 'Marque um ou mais temas e monte a prática: quantas questões, quais delas e quando ver a correção.',
          target: 'questions-practice',
        },
        {
          title: 'Escrever e importar',
          text: 'No menu ⋯ ficam Novo tema, Importar questões e Gerar com IA, que prepara um pedido para você colar numa IA de sua escolha.',
          target: 'questions-more',
          optional: true,
        },
        {
          title: 'Responder',
          text: 'Na prática, o número ou a letra de uma alternativa a marca e Enter responde. Se sair no meio, a prática fica guardada neste aparelho para você continuar.',
          target: null,
        },
      ],
    })
    // It starts by itself on the bank, never on one topic's page.
    expect(startingArea(parseHash('#/questions'))).toBe('questions')
    expect(tourIdFor(parseHash('#/questions'))).toBe('questions')
    expect(startingArea(parseHash('#/questions/tema/questions/Redes.md'))).toBeNull()
  })

  it('give Blog its guide as it has always been: same id, steps, texts and targets', () => {
    expect(tourOf('blog')).toEqual({
      id: 'blog',
      area: 'Blog',
      steps: [
        {
          title: 'Escreva um post',
          text: 'Novo post abre um texto em branco. Ele começa como rascunho: só você vê.',
          target: 'blog-new',
        },
        {
          title: 'Seus posts',
          text: 'Os posts publicados aparecem aqui, por dia, como num blog. Para publicar, marque Publicado no blog na barra do post.',
          target: 'blog-posts',
        },
        {
          title: 'Rascunhos e arquivo',
          text: 'Ao lado ficam os rascunhos, o Sobre, o arquivo por mês e os marcadores, para achar posts antigos.',
          target: 'blog-sidebar',
        },
        {
          title: 'Configurar e exportar',
          text: 'No menu ⋯ você dá um nome ao blog, escreve o Sobre e exporta tudo como um site.',
          target: 'blog-more',
        },
      ],
    })
    // It starts by itself on the blog's home, filtered or not, never on a post.
    expect(startingArea(parseHash('#/blog'))).toBe('blog')
    expect(startingArea(parseHash('#/blog?marcador=estudo&pagina=2'))).toBe('blog')
    expect(startingArea(parseHash('#/blog/post/Rebase.md'))).toBeNull()
    expect(tourIdFor(parseHash('#/blog/post/Rebase.md'))).toBe('blog')
    // A post opened as a note is the blog's, and its guide does not start there.
    expect(tourIdFor(parseHash('#/notes/blog/Rebase.md'))).toBe('blog')
    expect(startingArea(parseHash('#/notes/blog/Rebase.md'))).toBeNull()
  })

  it('keep the guide of Problemas, its steps and where it starts by itself', () => {
    expect(tourOf('problems')).toEqual({
      id: 'problems',
      area: 'Problemas',
      steps: [
        {
          title: 'Treino de algoritmos',
          text: 'Cada problema tem um enunciado, uma função para você escrever e casos de teste que rodam aqui mesmo. A lista mostra a dificuldade e como foram suas tentativas.',
          target: 'problems-list',
        },
        {
          title: 'Novo problema',
          text: 'Guia você passo a passo pelo enunciado, pela função e pelos casos de teste.',
          target: 'problems-new',
        },
        {
          title: 'Achar o próximo',
          text: 'Filtre por tópico, padrão, dificuldade ou situação para escolher o que treinar agora.',
          target: 'problems-filters',
          optional: true,
        },
        {
          title: 'Importar',
          text: 'No menu ⋯, Importar problemas traz uma lista pronta.',
          target: 'problems-more',
          optional: true,
        },
        {
          title: 'Resolver',
          text: 'Abra um problema, escreva a solução e clique em Executar para rodar os testes. No fim, Concluir tentativa guarda como foi, e o problema volta na Revisão para você refazer.',
          target: null,
        },
      ],
    })
    // It starts by itself on the list, filtered or not, never in a workspace.
    expect(startingArea(parseHash('#/problems'))).toBe('problems')
    expect(startingArea(parseHash('#/problems?topico=grafos'))).toBe('problems')
    expect(startingArea(parseHash('#/problems/Two%20Sum'))).toBeNull()
    expect(tourIdFor(parseHash('#/problems/Two%20Sum'))).toBe('problems')
    // A statement opened as a note is the problem's, and its guide does not start there.
    expect(tourIdFor(parseHash('#/notes/problems/Two%20Sum/problem.md'))).toBe('problems')
    expect(startingArea(parseHash('#/notes/problems/Two%20Sum/problem.md'))).toBeNull()
  })

  it('keep the guide of Roadmaps, its steps and where it starts by itself', () => {
    expect(tourOf('tracks')).toEqual({
      id: 'tracks',
      area: 'Roadmaps',
      steps: [
        {
          title: 'Mapas do que estudar',
          text: 'Um roadmap mostra o caminho de um assunto: blocos principais em sequência, com tópicos ao lado. Cada cartão mostra quanto você já avançou e qual é o próximo bloco.',
          target: 'tracks-list',
        },
        {
          title: 'Novo roadmap',
          text: 'Comece em branco, a partir de um modelo pronto ou com a ajuda de uma IA. Antes de gravar, você vê como vai ficar.',
          target: 'tracks-new',
        },
        {
          title: 'Organizar',
          text: 'No menu ⋯ você cria categorias para agrupar seus roadmaps e importa um roadmap colando o texto dele.',
          target: 'tracks-more',
        },
        {
          title: 'Marcar o progresso',
          text: 'Dentro de um roadmap, clique num bloco para ver os detalhes e marque Feito, Estudando ou Pular. Arraste o fundo para andar pelo mapa; Ctrl e a roda do mouse aproximam.',
          target: null,
        },
      ],
    })
    // It starts by itself on the list, never on a roadmap's map.
    expect(startingArea(parseHash('#/tracks'))).toBe('tracks')
    expect(startingArea(parseHash('#/tracks/Caminhos.md'))).toBeNull()
    expect(tourIdFor(parseHash('#/tracks/Caminhos.md'))).toBe('tracks')
    // A roadmap's note is the area's, and its guide does not start there.
    expect(tourIdFor(parseHash('#/notes/tracks/Caminhos.md'))).toBe('tracks')
    expect(startingArea(parseHash('#/notes/tracks/Caminhos.md'))).toBeNull()
  })

  it('are named after their area', () => {
    expect(tourOf('tracks').area).toBe('Roadmaps')
    expect(tourOf('home').area).toBe('Início')
  })

  it('name in Início’s guide only the areas shown in the navigation', () => {
    const say = (hidden: ReadonlySet<string>, target: string) =>
      tourOf('home', hidden).steps.find((step) => step.target === target)?.text ?? ''
    expect(say(new Set(), 'nav')).toContain('Problemas, Questões e Blog')
    const fewer = say(new Set(['decks', 'blog']), 'nav')
    expect(fewer).toContain('Leituras, Problemas e Questões')
    expect(fewer).not.toContain('Flashcards')
    expect(fewer).not.toContain('Blog')
    expect(say(new Set(), 'new')).toContain('um pacote de flashcards')
    expect(say(new Set(['decks', 'courses']), 'new')).not.toMatch(/flashcards|curso/u)
  })

  it('start Tarefas’ guide on any of its views, and say in Início’s what "Novo" makes', () => {
    for (const hash of ['#/tasks', '#/tasks/hoje', '#/tasks/proximas', '#/tasks/por-nota']) {
      expect(startingArea(parseHash(hash)), hash).toBe('tasks')
      expect(tourIdFor(parseHash(hash)), hash).toBe('tasks')
    }
    expect(tourOf('tasks')).toEqual({
      id: 'tasks',
      area: 'Tarefas',
      steps: [
        {
          title: 'Tudo o que você tem para fazer',
          text: 'Aqui aparecem as tarefas de todas as suas notas, juntas. Clique no quadradinho para marcar como feita; o menu de cada tarefa muda a data e a prioridade.',
          target: 'tasks-list',
        },
        {
          title: 'Três jeitos de ver',
          text: 'Hoje mostra o que vence hoje e o que ficou atrasado. Próximas mostra o que vem depois. Por nota junta as tarefas pela nota onde foram escritas.',
          target: 'tasks-views',
        },
        {
          title: 'Anotar uma tarefa',
          text: 'Escreva a tarefa e ela vai para a nota do dia. Dica: dentro de qualquer nota, uma linha que começa com “[ ] ” também vira tarefa.',
          target: 'tasks-capture',
        },
        {
          title: 'Pelo teclado',
          text: 'Com uma tarefa escolhida, as setas andam pela lista, Espaço marca como feita e Enter abre a nota onde ela está.',
          target: null,
        },
      ],
    })
    const say = (hidden: ReadonlySet<string>) =>
      tourOf('home', hidden).steps.find((step) => step.target === 'new')?.text
    expect(say(new Set())).toBe(
      'O botão Novo cria uma nota, uma tarefa, um desenho, um curso, um pacote de flashcards e mais, de qualquer tela.',
    )
    expect(say(new Set(['tasks']))).toBe(
      'O botão Novo cria uma nota, um desenho, um curso, um pacote de flashcards e mais, de qualquer tela.',
    )
    expect(say(new Set(['notes', 'tasks', 'courses', 'decks']))).toBe(
      'O botão Novo cria o que você precisa, de qualquer tela.',
    )
  })

  it('name in Início’s step on "Novo" what a module’s item makes, in the order "Novo" lists it', () => {
    stop()
    stop = startModules([...APP_MODULES, probeModule])
    const say = (hidden: ReadonlySet<string>) =>
      tourOf('home', hidden).steps.find((step) => step.target === 'new')?.text
    expect(say(new Set())).toBe(
      'O botão Novo cria uma nota, uma tarefa, um desenho, um curso, um pacote de flashcards, uma sonda e mais, de qualquer tela.',
    )
    expect(say(new Set(['sonda']))).not.toContain('sonda')
  })

  it('mark the steps whose part may not be on screen', () => {
    const notes = tourOf('notes').steps
    expect(notes.map((step) => step.optional === true)).toEqual([false, true, true, false, true])
    expect(notes[3]?.target).toBeNull()
  })

  it('belong to the area of what is shown, and start only on the area’s own screen', () => {
    expect(tourIdFor({ name: 'course', dir: 'courses/python' })).toBe('course')
    expect(tourIdFor({ name: 'course', dir: 'courses/python', lesson: '01' })).toBe('course')
    expect(tourIdFor({ name: 'note', path: 'courses/python/01.md' })).toBe('courses')
    expect(tourIdFor({ name: 'note', path: 'notes/a.md' })).toBe('notes')
    expect(startingArea(parseHash('#/tracks'))).toBe('tracks')
    // Leituras, a module, keeps the app's guide (until it declares its own), also at a reading.
    const readings = (path: string[]): Route => ({
      name: 'module',
      module: 'readings',
      path,
      query: '',
    })
    expect(startingArea(readings([]))).toBe('readings')
    expect(startingArea(readings(['reading', 'Redes.md']))).toBe('readings')
    expect(tourIdFor(readings(['reading', 'Redes.md']))).toBe('readings')
    const questions = (path: string[]): Route => ({
      name: 'module',
      module: 'questions',
      path,
      query: '',
    })
    expect(startingArea(questions([]))).toBe('questions')
    expect(startingArea(questions(['tema', 'questions', 'Redes.md']))).toBeNull()
    expect(startingArea({ name: 'health' })).toBeNull()
    expect(startingArea({ name: 'home' })).toBe('home')
    expect(startingArea({ name: 'settings', section: 'dados' })).toBe('settings')
    expect(startingArea(parseHash('#/blog'))).toBe('blog')
    expect(startingArea({ name: 'notes', resume: true })).toBe('notes')
    expect(startingArea({ name: 'note', path: 'notes/a.md' })).toBe('notes')
    expect(startingArea({ name: 'note', path: 'courses/python/01.md' })).toBeNull()
    expect(startingArea({ name: 'review', start: false })).toBe('review')
    expect(startingArea({ name: 'review', start: true })).toBeNull()
    expect(startingArea({ name: 'course', dir: 'courses/python' })).toBe('course')
    expect(tourOf('course').area).toBe('Curso')
    expect(startingArea({ name: 'trash' })).toBeNull()
  })
})
