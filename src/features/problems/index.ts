// The problems area: the list, the workspace where a problem is solved, and the save pipeline of
// its files. Loaded on first use; CodeMirror loads later still, when an editor is first shown, and
// the code runner only when something runs.
import './problems.css'

export { ProblemsScreen, type ProblemsScreenProps } from './list/ProblemsScreen'
export { NewProblemDialog, type NewProblemDialogProps } from './list/NewProblemDialog'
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
// For the app's "Novo problema" dialog: the vault's writer, reached through this module so that the
// YAML it writes loads with the problems and not with the first page.
export { createProblem } from '@/vault'
