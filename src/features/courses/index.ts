// Courses: the list, the course screen (topics beside a lesson to read), the bar shown with a lesson, the activity blocks drawn in
// notes, and the flows that bring content in (the guide for a new course: written by hand, asked of
// an assistant or imported; a lesson asked for; a package imported). Loaded on first use: it reads YAML (activities, packages), which stays
// out of the first-load bundle. CodeMirror loads later still, with the first exercise shown.
import './courses.css'

export { CoursesScreen, type CoursesScreenProps } from './list/CoursesScreen'
export { CourseReader, type CourseReaderProps } from './reader/CourseReader'
export { LessonBar, type LessonBarProps } from './lesson/LessonBar'
export { ActivityBlock, type ActivityBlockProps } from './activities/ActivityBlock'
export { CourseGuide, type CourseGuideProps } from './create/CourseGuide'
export { ImportPackageDialog, type ImportPackageDialogProps } from './import/ImportPackageDialog'
export { LessonRequestDialog, type LessonRequestDialogProps } from './import/LessonRequestDialog'
export type {
  CoursesServices,
  LessonMarksCommands,
  LessonMarksRegistry,
  TrashCourseOutcome,
} from './services'
export { TrashCourseDialog, type TrashCourseDialogProps } from './course/TrashCourseDialog'
