export function createLogger(debugEnabled = false, write = console.log) {
  function log(level: string, message: string) {
    write(`${new Date().toISOString()} [${level}] ${message}`)
  }
  return {
    info: (message: string) => log('INFO', message),
    warn: (message: string) => log('WARN', message),
    debug: (message: string) => {
      if (debugEnabled) log('DEBUG', message)
    }
  }
}

export type Logger = ReturnType<typeof createLogger>
