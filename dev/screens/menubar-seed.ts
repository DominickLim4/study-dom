// Synthetic content for looking at the menu bar: courses filed in categories (enough of them that
// Cursos groups by category), a few blog posts with labels. Titles are made up for the screens.
import type { VaultFS } from '@/platform/types'

const COURSES: { folder: string; title: string; category?: string; lessons: string[] }[] = [
  {
    folder: 'python-web',
    title: 'Python para web',
    category: 'Backend/Python',
    lessons: ['Rotas', 'Modelos', 'Testes'],
  },
  {
    folder: 'fastapi',
    title: 'APIs com FastAPI',
    category: 'Backend/Python',
    lessons: ['Primeira rota', 'Validação'],
  },
  {
    folder: 'go-concorrencia',
    title: 'Concorrência em Go',
    category: 'Backend/Go',
    lessons: ['Goroutines', 'Canais'],
  },
  {
    folder: 'sql',
    title: 'SQL do zero',
    category: 'Backend',
    lessons: ['SELECT', 'JOIN', 'Índices'],
  },
  {
    folder: 'react',
    title: 'React na prática',
    category: 'Frontend',
    lessons: ['Componentes', 'Estado'],
  },
  {
    folder: 'css-layout',
    title: 'Layout com CSS',
    category: 'Frontend',
    lessons: ['Flexbox', 'Grid'],
  },
  { folder: 'algebra', title: 'Álgebra linear', lessons: ['Vetores', 'Matrizes'] },
]

const POSTS: { file: string; title: string; date: string; labels: string[] }[] = [
  {
    file: '2026-11-30-grafos.md',
    title: 'O que aprendi com grafos',
    date: '2026-11-30',
    labels: ['algoritmos', 'estudo'],
  },
  {
    file: '2026-12-01-revisao.md',
    title: 'Uma semana de revisão espaçada',
    date: '2026-12-01',
    labels: ['estudo'],
  },
  {
    file: '2026-12-02-python.md',
    title: 'Primeiros passos com FastAPI',
    date: '2026-12-02',
    labels: ['python'],
  },
]

export async function seedMenuBar(fs: VaultFS): Promise<void> {
  for (const [index, course] of COURSES.entries()) {
    const id = `curso-menu-${String(index)}`
    const outline = course.lessons
      .map((lesson, at) => `- [[${String(at + 1).padStart(2, '0')}-aula|${lesson}]]`)
      .join('\n')
    await fs.write(
      `courses/${course.folder}/course.md`,
      `---\ntype: course\nid: ${id}\ntitle: "${course.title}"\n${
        course.category === undefined ? '' : `category: ${course.category}\n`
      }---\nUm curso de exemplo.\n\n## Aulas\n\n${outline}\n`,
    )
    for (const [at, lesson] of course.lessons.entries()) {
      await fs.write(
        `courses/${course.folder}/${String(at + 1).padStart(2, '0')}-aula.md`,
        `---\ntype: lesson\nid: ${id}-${String(at)}\ncourse: ${id}\ntitle: "${lesson}"\n---\nTexto da aula.\n`,
      )
    }
  }
  for (const post of POSTS) {
    await fs.write(
      `blog/${post.file}`,
      `---\ntype: post\ntitle: "${post.title}"\ndate: ${post.date}\ndraft: false\nlabels: ${JSON.stringify(post.labels)}\n---\nTexto do post.\n`,
    )
  }
}
