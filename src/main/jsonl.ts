import { StringDecoder } from 'node:string_decoder'

export interface JsonlDecoderOptions {
  maxBufferBytes?: number
  onOverflow?: (bytes: number) => void
}

const DEFAULT_MAX_BUFFER_BYTES = 32 * 1024 * 1024

export class JsonlDecoder {
  private readonly decoder = new StringDecoder('utf8')
  private readonly maxBufferBytes: number
  private buffer = ''

  constructor(
    private readonly onLine: (line: string) => void,
    private readonly options: JsonlDecoderOptions = {}
  ) {
    this.maxBufferBytes = options.maxBufferBytes ?? DEFAULT_MAX_BUFFER_BYTES
  }

  push(chunk: string | Uint8Array): void {
    this.buffer += typeof chunk === 'string' ? chunk : this.decoder.write(Buffer.from(chunk))
    this.drainLines()
    this.enforceLimit()
  }

  end(): void {
    this.buffer += this.decoder.end()
    this.drainLines()
    const tail = this.buffer.replace(/\r$/, '')
    this.buffer = ''
    if (tail.length > 0) {
      this.onLine(tail)
    }
  }

  private drainLines(): void {
    let newlineIndex = this.buffer.indexOf('\n')
    while (newlineIndex !== -1) {
      let line = this.buffer.slice(0, newlineIndex)
      this.buffer = this.buffer.slice(newlineIndex + 1)
      if (line.endsWith('\r')) {
        line = line.slice(0, -1)
      }
      if (line.length > 0) {
        this.onLine(line)
      }
      newlineIndex = this.buffer.indexOf('\n')
    }
  }

  private enforceLimit(): void {
    const bytes = Buffer.byteLength(this.buffer, 'utf8')
    if (bytes <= this.maxBufferBytes) {
      return
    }
    this.buffer = ''
    this.options.onOverflow?.(bytes)
  }
}
