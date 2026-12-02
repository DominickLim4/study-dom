// The vault's modules that read YAML (activity blocks, course and lesson files, content packages)
// or load the FSRS library (reviews). Import this only from code the page loads on demand (a
// feature behind a lazy route, or a module reached with import()) or from the index worker, so
// neither enters the first-load bundle. Everything else is in '@/vault'.

export { activityKindOf, extractActivities, parseActivity, type ActivityBlock } from './activities'
export {
  readCourse,
  readCourseFrontmatter,
  readLesson,
  readLessonFrontmatter,
  type Course,
  type CourseLesson,
  type Lesson,
} from './courses'
export {
  importPackage,
  inspectPackage,
  type IdChange,
  type ImportOutcome,
  type ImportResult,
  type ImportedFile,
  type ImportedGroup,
  type PackageCheck,
  type PackageInput,
  type PackageNotice,
  type PackageProblem,
} from './packages'
export {
  ATTEMPT_RATING_TO_REVIEW,
  buildReviewQueue,
  createReviewScheduler,
  reduceReviews,
  type QueueOptions,
  type ReviewCatalog,
  type ReviewLedger,
  type ReviewScheduler,
  type ReviewSources,
} from './reviews'
export {
  DeckInputError,
  addDeckCard,
  createDeck,
  deckText,
  moveDeck,
  readDeckFrontmatter,
  removeDeckCard,
  storeDeckImage,
  updateDeckCard,
  updateDeckInfo,
  type CreatedDeck,
  type DeckCardChange,
  type DeckCardContent,
  type DeckCardResult,
  type DeckInfoChange,
  type DeckInfoResult,
  type NewDeck,
} from './decks'
