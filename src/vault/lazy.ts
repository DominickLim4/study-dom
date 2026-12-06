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
  LESSONS_HEADING,
  ProblemLessonError,
  addProblemLesson,
  withLessonCard,
  type NewLesson,
  type ProblemLessonResult,
} from './problem-lessons'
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
export {
  BLOG_DIR,
  BLOG_LIMITS,
  BLOG_SETTINGS_PATH,
  BlogSettingsError,
  DEFAULT_BLOG_SETTINGS,
  POSTS_PER_PAGE,
  POST_TYPE,
  affectsBlog,
  archiveOf,
  cleanLabels,
  comparePosts,
  createPost,
  draftPosts,
  filterPosts,
  isInBlogDir,
  labelCounts,
  labelKey,
  neighbours,
  pageOf,
  parseBlogSettings,
  parsePost,
  postFields,
  publishedPosts,
  readBlog,
  writeBlogSettings,
  type ArchiveMonth,
  type ArchiveYear,
  type Blog,
  type BlogPost,
  type BlogSettings,
  type LabelCount,
  type PostFields,
  type PostFilter,
  type PostPage,
} from './blog'
export { writeZip, type ZipInput } from './zip'
export { splitExtension } from './names'
