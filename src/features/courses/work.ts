// Writes into course folders that are under way on this page: a package or a lesson being
// imported, a course being created by the guide. A course is not moved to the trash meanwhile
// (its files could land in a folder that is no longer there, and bring a broken course back).

let running = 0

/** Marks a write under way until the returned function is called (once is enough). */
export function beginCourseWork(): () => void {
  running++
  let ended = false
  return () => {
    if (ended) return
    ended = true
    running--
  }
}

/** Whether some course write of this page is under way. */
export function courseWorkRunning(): boolean {
  return running > 0
}
