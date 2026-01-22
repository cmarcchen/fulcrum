declare module 'pino-roll' {
  import { DestinationStream } from 'pino'

  interface PinoRollOptions {
    dateFormat?: string
    extension?: string
    file: string
    frequency?: 'daily' | 'hourly' | number
    limit?: { count?: number }
    mkdir?: boolean
    size?: string
  }

  function pinoRoll(options: PinoRollOptions): DestinationStream

  export default pinoRoll
}
