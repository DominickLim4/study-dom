import CodeEditor, { type CodeEditorProps } from '@/ui/CodeEditor'

// The exercise's code editor: the app's CodeMirror editor, in this module so that an exercise
// loads it on demand (import() of this file) and a lesson without exercises never does.

export default function ExerciseCodeEditor(props: CodeEditorProps) {
  return <CodeEditor {...props} className="crs-editor" />
}
