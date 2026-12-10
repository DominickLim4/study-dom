// The kernel: what the shell and the modules share without knowing each other. Today the command
// registry; later the module contract and the ports the shell implements.
export {
  getCommands,
  isAvailable,
  noteRanFromKeyboard,
  ranFromKeyboardWithin,
  registerCommands,
  runCommand,
  subscribeCommands,
  useCommands,
  type Command,
} from './commands'
