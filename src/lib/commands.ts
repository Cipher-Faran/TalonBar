export interface DevCommandInfo {
  /** Full usage shown to the user, e.g. ">port <num>" */
  usage: string
  /** Command token without ">" */
  cmd: string
  desc: string
}

export const DEV_COMMANDS: DevCommandInfo[] = [
  { cmd: 'ip', usage: '>ip', desc: 'Show local and public IP address' },
  { cmd: 'port', usage: '>port ', desc: 'Find the process that listens on a port' },
  { cmd: 'kill', usage: '>kill ', desc: 'Terminate a process by name' },
  { cmd: 'lock', usage: '>lock', desc: 'Lock this Windows session' },
  { cmd: 'sleep', usage: '>sleep', desc: 'Put the PC to sleep' },
  { cmd: 'empty-bin', usage: '>empty-bin', desc: 'Empty the Recycle Bin' },
]
