export type Core = 'mihomo' | 'concord'
export interface ProxyDescriptor { name: string; type: string }
export interface PreviewInput {
  template: string
  core: Core
  proxies: readonly ProxyDescriptor[]
  hiddenProxies?: readonly string[]
  coreExcludedProxies?: readonly string[]
}
export interface PreviewRequest extends PreviewInput { id: string }
export interface PreviewResult {
  id: string
  targetCore: string
  core: Core
  groups: { name: string; members: string[]; fallback: string | null; complete: boolean }[]
  diagnostics: { code: string; severity: 'info' | 'warning' | 'error'; subject: string | null }[]
  hasBlockingErrors: boolean
}

declare global {
  // Installed in jsdom by test/worker.js.
  var tunhubPreviewSync: ((request: PreviewRequest) => PreviewResult) | undefined
}

export function previewSync(request: PreviewRequest) {
  if (!globalThis.tunhubPreviewSync) throw new Error('compiler_unavailable')
  return globalThis.tunhubPreviewSync(request)
}

interface Pending {
  id: string
  resolve: (value: PreviewResult | undefined) => void
  reject: (error: unknown) => void
}

export class CompilerClient {
  private worker?: Worker
  private pending?: Pending
  private timer?: ReturnType<typeof setTimeout>
  private sequence = 0

  constructor(private readonly delay = 150) {}

  // Superseded calls settle with undefined, including calls already in flight.
  preview(input: PreviewInput): Promise<PreviewResult | undefined> {
    this.cancel()
    const request = { ...input, id: String(++this.sequence) }
    return new Promise((resolve, reject) => {
      if (typeof Worker === 'undefined') {
        resolve(previewSync(request))
        return
      }
      this.pending = { id: request.id, resolve, reject }
      this.timer = setTimeout(() => {
        try {
          this.worker ??= this.createWorker()
          this.worker.postMessage(request)
        } catch (error) {
          this.fail(error)
        }
      }, this.delay)
    })
  }

  private createWorker() {
    const worker = new Worker(import.meta.env.BASE_URL + 'tunhub-compiler.js')
    worker.onmessage = ({ data }: MessageEvent<PreviewResult>) => {
      if (data.id !== this.pending?.id) return
      this.pending.resolve(data)
      this.pending = undefined
    }
    worker.onerror = event => this.fail(new Error(event.message))
    worker.onmessageerror = () => this.fail(new Error('invalid_worker_message'))
    return worker
  }

  private fail(error: unknown) {
    this.pending?.reject(error)
    this.dispose()
  }

  private cancel() {
    clearTimeout(this.timer)
    this.pending?.resolve(undefined)
    this.pending = undefined
  }

  dispose() {
    this.cancel()
    this.worker?.terminate()
    this.worker = undefined
  }
}
