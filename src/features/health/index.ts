// Saúde dos dados: what to tidy in the vault (broken links, orphan notes, broken or repeated cards,
// empty files, problems with issues, roadmap items that point to nothing, readings with something
// wrong), from the index's report (see '@/vault/health'). Loaded on first use.
export {
  HealthScreen,
  SHOWN_AT_FIRST,
  type BrokenLink,
  type FindingPlace,
  type HealthData,
  type HealthScreenProps,
} from './HealthScreen'
export { canCreateNote, healthStrings, healthSummary } from './strings'
