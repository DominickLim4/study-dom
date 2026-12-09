// The event log's writing side, loaded on demand by events-host: the event schemas reach the
// problems module of the vault (and the YAML library behind it), which stays out of the first load.
export {
  createEventOutbox,
  flushOutbox,
  newActivityEvent,
  newAttemptEvent,
  newLessonDoneEvent,
  newMarkChangeEvent,
  newMarkEvent,
  newReviewEvent,
  newRoadmapNodeEvent,
  newStudiedEvent,
  recordEvent,
} from '@/vault'
export { deviceId } from './device-id'
