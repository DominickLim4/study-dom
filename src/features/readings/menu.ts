import type { ModuleMenu } from '@/kernel'
import { readingsLabels as text } from './labels'
import type { ReadingsLocation } from './module'

// Leituras' menu in the menu bar: the queue. Loaded when the bar is shown, never with ./module.

export const menu: ModuleMenu<ReadingsLocation> = {
  entries: (context) => [context.item('readings', text.queue, { reading: null })],
}
