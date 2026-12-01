// Courses: the list, a course's outline, the bar shown with a lesson, the activity blocks drawn in
// notes, and the flows that bring content in (a new course asked of an assistant, a lesson asked
// for, a package imported). Loaded on first use: it reads YAML (activities, packages), which stays
// out of the first-load bundle. CodeMirror loads later still, with the first exercise shown.
import './courses.css'

export { CoursesScreen, type CoursesScreenProps } from './list/CoursesScreen'
export { CourseScreen, type CourseScreenProps } from './course/CourseScreen'
export { LessonBar, type LessonBarProps } from './lesson/LessonBar'
export { ActivityBlock, type ActivityBlockProps } from './activities/ActivityBlock'
export { NewCourseDialog, type NewCourseDialogProps } from './import/NewCourseDialog'
export { ImportPackageDialog, type ImportPackageDialogProps } from './import/ImportPackageDialog'
export { LessonRequestDialog, type LessonRequestDialogProps } from './import/LessonRequestDialog'
export type { CoursesServices } from './services'
