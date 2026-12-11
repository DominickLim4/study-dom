// The problems area's code: the list, the workspace where a problem is solved, the "Novo problema"
// guide and the save pipeline of its files. Loaded on first use (through ./provider); CodeMirror
// loads later still, when an editor is first shown, and the code runner only when something runs.
import './problems.css'

export { ProblemsScreen, type ProblemsScreenProps } from './list/ProblemsScreen'
export { ProblemGuide, type ProblemGuideProps } from './create/ProblemGuide'
export { dismissFresh, isFresh } from './create/fresh'
export {
  ProblemWorkspace,
  type AreaLayout,
  type AreaSizes,
  type ProblemWorkspaceProps,
  type WorkspaceActions,
} from './workspace/ProblemWorkspace'
export {
  ProblemsRuntime,
  createProblemsRuntime,
  type ProblemsNotice,
  type ProblemsRuntimeOptions,
} from './runtime'
export { problemsStrings } from './strings'
