import CodeEditor, { type CodeEditorProps } from '@/ui/CodeEditor'

// The problem workspace's code editor: the app's CodeMirror editor, in this module so that the
// workspace loads it on demand (import() of this file).

export default function ProblemCodeEditor(props: CodeEditorProps) {
  return <CodeEditor {...props} className="prob-editor" />
}
