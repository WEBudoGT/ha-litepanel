import { z } from 'zod'

const receipt = z.strictObject({
  type: z.literal('receipt'),
  seq: z.number().int().positive(),
  beat: z.number().int().positive().optional()
})

// One independent delivery window per viewer. A native pong says nothing
// about whether JavaScript has applied any of the frames on that socket.
export class Delivery {
  private sent = 0
  private processed = 0
  private processedAt = 0
  private beat = 0
  private answered = 0
  private repliedAt = 0
  private resyncSeq = 0
  private resyncs = 0
  private check?: NodeJS.Timeout
  private deadline: NodeJS.Timeout
  private pulse: NodeJS.Timeout

  constructor(
    heartbeat: (beat: number) => void,
    private resync: () => void,
    private timeout: () => void
  ) {
    this.pulse = setInterval(() => heartbeat(++this.beat), 10000)
    this.deadline = setTimeout(timeout, 25000)
  }

  track(seq: number) {
    this.sent = seq
    if (this.check || this.processed < this.resyncSeq) return
    // Measure the oldest outstanding batch. Continuous changes must not
    // postpone recovery, and a slow viewer gets at most one pending snapshot.
    this.check = setTimeout(() => {
      this.check = undefined
      if (this.processed < seq) {
        this.resyncSeq = this.sent + 1
        this.resyncs++
        this.resync()
      } else if (this.processed < this.sent) this.track(this.sent)
    }, 3000)
  }

  accept(frame: unknown) {
    const result = receipt.safeParse(frame)
    if (!result.success) return false
    const { seq, beat } = result.data
    if (seq < this.processed || seq > this.sent) return false
    if (beat !== undefined) {
      if (beat <= this.answered || beat > this.beat) return false
      this.answered = beat
      this.repliedAt = Date.now()
      // Replies from a page stuck behind its recovery snapshot cannot
      // keep the socket alive indefinitely.
      if (seq >= this.resyncSeq) {
        clearTimeout(this.deadline)
        this.deadline = setTimeout(this.timeout, 25000)
      }
    }
    if (seq > this.processed) {
      this.processed = seq
      this.processedAt = Date.now()
    }
    if (seq === this.sent) {
      clearTimeout(this.check)
      this.check = undefined
    } else if (seq >= this.resyncSeq && !this.check) {
      // More changes may have arrived while a recovery snapshot was in flight.
      this.track(this.sent)
    }
    return true
  }

  diagnostics() {
    return {
      sent: this.sent,
      processed: this.processed,
      processedAt: this.processedAt,
      repliedAt: this.repliedAt,
      missedHeartbeat: this.beat - this.answered > 1,
      resyncs: this.resyncs,
      syncing: this.processed < this.resyncSeq
    }
  }

  close() {
    clearInterval(this.pulse)
    clearTimeout(this.check)
    clearTimeout(this.deadline)
  }
}
