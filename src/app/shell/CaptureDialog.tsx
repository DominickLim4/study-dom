import { CaptureField } from '@/features/tasks'
import { Dialog, DialogContent } from '@/ui'
import { strings } from '@/app/strings'
import { useTasksHost } from '@/app/tasks-host'

/** Quick capture from anywhere: the top bar's button or the palette's command. */
export function CaptureDialog() {
  const { actions, today, captureOpen, setCaptureOpen } = useTasksHost()
  return (
    <Dialog open={captureOpen} onOpenChange={setCaptureOpen}>
      <DialogContent
        title={strings.shell.capture}
        hideTitle
        variant="palette"
        className="app-capture"
      >
        <CaptureField
          writer={actions.writer}
          today={today}
          autoFocus
          onCaptured={() => {
            setCaptureOpen(false)
          }}
        />
      </DialogContent>
    </Dialog>
  )
}
