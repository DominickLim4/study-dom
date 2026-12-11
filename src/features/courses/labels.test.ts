import { describe, expect, it } from 'vitest'
import { coursesLabels as text, coursesTours } from './labels'

// What the app says of Cursos before its screens are loaded, word for word as it says it today: a
// person who knows the palette, "Novo", the guides or Configurações finds the same words. The
// values are written out here because a feature's test may not read the app's own texts (lint:
// features import neither @/app nor another feature); each says where today's text lives.

describe('the words of Cursos before its screens load', () => {
  it('name the area, its pane while it loads and its balloon in the opening', () => {
    // src/app/strings.ts: nav.courses, courses.loading, courses.loadFailed, opening.areas.courses.
    expect(text.name).toBe('Cursos')
    expect(text.loading).toBe('Carregando os cursos…')
    expect(text.loadFailed).toBe('Não foi possível carregar os cursos.')
    expect(text.opening).toBe('Siga aulas no seu ritmo, uma de cada vez.')
  })

  it('give "Novo" its two items and what the first makes', () => {
    // src/app/strings.ts: newMenu.course, newMenu.things.course, newMenu.importPackage.
    expect(text.newItem).toBe('Curso')
    expect(text.thing).toBe('um curso')
    expect(text.importItem).toBe('Importar curso ou problema…')
  })

  it('title and find the three commands the area declares', () => {
    // src/app/strings.ts: commands.goCourses, newCourse, importPackage; the keywords, from
    // src/app/courses-host.tsx (useCoursesCommands).
    expect(text.goCourses).toBe('Ir para Cursos')
    expect(text.newCourse).toBe('Novo curso')
    expect(text.importPackage).toBe('Importar curso ou problema')
    expect(text.keywords['nav.courses']).toEqual(['cursos', 'aulas', 'courses', 'estudar'])
    expect(text.keywords['courses.new']).toEqual([
      'curso',
      'novo',
      'gerar',
      'ia',
      'assistente',
      'course',
    ])
    expect(text.keywords['courses.import']).toEqual([
      'importar',
      'pacote',
      'zip',
      'curso',
      'problema',
      'import',
    ])
  })

  it('title and find the ten commands that follow the course on screen', () => {
    // src/app/strings.ts: commands.* and commands.panes.*; keywords from courses-host.tsx.
    expect({
      conclude: text.concludeLesson,
      write: text.writeCourse,
      read: text.readCourse,
      mark: text.markSelection,
      comment: text.commentSelection,
      marks: text.showMarks,
      notesBeside: text.notesBeside,
      closeNotesBeside: text.closeNotesBeside,
      swapBeside: text.swapNotesBeside,
      trash: text.trashCourse,
      showTopics: text.showTopics,
      hideTopics: text.hideTopics,
    }).toEqual({
      conclude: 'Concluir aula',
      write: 'Escrever no curso',
      read: 'Ler o curso',
      mark: 'Marcar trecho selecionado',
      comment: 'Comentar trecho selecionado',
      marks: 'Ver marcas da aula',
      notesBeside: 'Abrir notas ao lado do curso',
      closeNotesBeside: 'Fechar notas ao lado do curso',
      swapBeside: 'Trocar curso e notas de lado',
      trash: 'Mover curso para a lixeira…',
      showTopics: 'Mostrar tópicos do curso',
      hideTopics: 'Recolher tópicos do curso',
    })
    expect(text.keywords).toEqual({
      'nav.courses': ['cursos', 'aulas', 'courses', 'estudar'],
      'courses.new': ['curso', 'novo', 'gerar', 'ia', 'assistente', 'course'],
      'courses.import': ['importar', 'pacote', 'zip', 'curso', 'problema', 'import'],
      'courses.conclude': ['concluir', 'aula', 'terminar', 'lesson'],
      'courses.write': ['escrever', 'editar', 'curso', 'aula', 'modo', 'write'],
      'courses.read': ['ler', 'leitura', 'visualizar', 'curso', 'aula', 'modo', 'read'],
      'courses.mark': ['marca-texto', 'marcar', 'destacar', 'grifar', 'trecho', 'highlight'],
      'courses.comment': ['comentar', 'comentário', 'nota', 'trecho', 'marca-texto', 'comment'],
      'courses.marks': ['marcas', 'marca-texto', 'comentários', 'destaques', 'lista'],
      'courses.notesBeside': [
        'notas ao lado',
        'bloco de notas',
        'dividir',
        'tela dividida',
        'anotar',
        'curso',
      ],
      'courses.swapBeside': ['trocar', 'lado', 'notas ao lado', 'inverter', 'curso'],
      'courses.trash': ['apagar', 'excluir', 'deletar', 'remover', 'lixeira', 'curso', 'delete'],
      'courses.topics': ['tópicos', 'topicos', 'sumário', 'barra', 'curso', 'aulas'],
    })
  })

  it('say what a command did, as the course screen says it', () => {
    // src/app/strings.ts: courses.lessonDone, lessonDoneQueued, recordFailed, linkMissing.
    expect(text.lessonDone('Variáveis')).toBe('Aula “Variáveis” concluída.')
    expect(text.lessonDoneQueued).toBe(
      'Aula concluída. O registro ficou neste aparelho e vai para seus dados em seguida.',
    )
    expect(text.recordFailed).toBe('Não foi possível registrar. Tente de novo.')
    expect(text.linkMissing('Grafos')).toBe('Nenhuma nota chamada “Grafos”.')
  })

  it('give Configurações › Revisão its row on the step before a lesson', () => {
    // src/features/settings/strings.ts: lessons.title, text, pretest, pretestText.
    expect(text.settings).toEqual({
      title: 'Aulas',
      text: 'Vale neste dispositivo.',
      pretest: 'Perguntar antes da aula',
      pretestText:
        'Ao abrir uma aula ainda não concluída, até três perguntas dela aparecem antes do texto.',
    })
  })
})

describe('the two guides of Cursos', () => {
  it('point the list’s at the list, "Novo curso" and the menu, then say how to study', () => {
    // src/app/guides/strings.ts (tours.courses) and src/app/guides/tours.ts (TARGETS.courses).
    expect(coursesTours.list).toEqual([
      {
        title: 'Seus cursos',
        text: 'Um curso junta aulas em ordem, com exemplos e exercícios. Cada curso mostra quantas aulas você já fez e qual é a próxima; Continuar leva direto a ela.',
        target: 'courses-list',
      },
      {
        title: 'Montar um curso',
        text: 'Novo curso monta um curso passo a passo: diga o assunto e o nível, e o app prepara um pedido para você colar numa IA. Cole a resposta de volta e o curso fica pronto.',
        target: 'courses-new',
      },
      {
        title: 'Já tem um curso pronto?',
        text: 'No menu ⋯, Importar curso traz um curso que alguém preparou.',
        target: 'courses-more',
      },
      {
        title: 'Estudar um curso',
        text: 'Ao abrir um curso, as aulas ficam à esquerda e o texto no centro. Leia, faça os exercícios e clique em Concluir aula no fim: o avanço sobe sozinho.',
        target: null,
      },
    ])
  })

  it('point the course screen’s at the topics, their toggle, the mode and the steps', () => {
    // src/app/guides/strings.ts (courseArea, tours.course) and tours.ts (TARGETS.course).
    expect(text.courseArea).toBe('Curso')
    expect(coursesTours.course).toEqual([
      {
        title: 'As aulas do curso',
        text: 'À esquerda ficam as aulas, em módulos que abrem e fecham. A aula aberta tem uma barra ao lado; as concluídas, um visto. O filtro acha uma aula pelo nome.',
        target: 'course-topics',
      },
      {
        title: 'Mais espaço para ler',
        text: 'Este botão recolhe as aulas para o texto ocupar a tela, e as traz de volta. Numa tela estreita, elas abrem por cima do texto.',
        target: 'course-topics-toggle',
      },
      {
        title: 'Ler, escrever e a largura',
        text: 'No menu ⋯, Escrever abre a aula no editor, como um post de blog, e Voltar a ler mostra como fica. Ali também fica a largura: Confortável mantém as linhas curtas; Ampla abre espaço para código, tabelas e imagens.',
        target: 'course-mode',
        optional: true,
      },
      {
        title: 'De uma aula para a outra',
        text: 'No fim de cada aula, Concluir aula marca o avanço; Anterior e Próxima levam às aulas vizinhas.',
        target: 'course-steps',
        optional: true,
      },
    ])
  })
})
