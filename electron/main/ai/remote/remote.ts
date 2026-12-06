import { net } from 'electron'
import {
  API_BASES, RemoteAiError, runRemoteGeneration, runRemoteTexture,
  type HttpCall, type RemoteAiProviderId, type RemoteDeps, type RemoteTextureProviderId, type RemoteTextureRequest,
} from '../../../../shared/ai/remote-providers'
import type { AiGenerateRequest } from '../../../../shared/types/ai'
import { appLog } from '../../logging/app-log'
import { getKey } from './keys'

/**
 * Cloud generation (ADR 0023): the pure runner in shared/ai/remote-providers with real network.
 * API calls only go to the provider's fixed host; the result is downloaded over https with a size
 * limit. The key goes in the Authorization header and nowhere else (not in logs or errors).
 */
const CALL_TIMEOUT_MS = 60_000
const DOWNLOAD_TIMEOUT_MS = 5 * 60_000
const MAX_DOWNLOAD = 512 * 1024 * 1024

function body(call: HttpCall): { body?: string | FormData; headers: Record<string, string> } {
  if (call.json !== undefined) return { body: JSON.stringify(call.json), headers: { 'Content-Type': 'application/json' } }
  if (call.form) {
    const form = new FormData()
    for (const f of call.form) {
      if (typeof f.value === 'string') form.append(f.name, f.value)
      else form.append(f.name, new Blob([f.value.data.slice()], { type: f.value.mime }), f.value.filename)
    }
    return { body: form, headers: {} }
  }
  return { headers: {} }
}

/** The service's own message, without echoing anything that could carry the key. */
async function failure(res: Response): Promise<never> {
  let message = ''
  try {
    const j = (await res.json()) as Record<string, unknown>
    message = String(j.message ?? j.error ?? j.detail ?? '').slice(0, 300)
  } catch {
    /* not JSON */
  }
  if (res.status === 401 || res.status === 403) throw new RemoteAiError('auth')
  if (res.status === 402) throw new RemoteAiError('credits')
  if (res.status === 429) throw new RemoteAiError('rate-limit')
  throw new RemoteAiError(message || `HTTP ${res.status}`)
}

/** Network for the pure runners: fixed hosts, the key in the header only, https downloads with a limit. */
async function remoteDeps(provider: RemoteAiProviderId, onProgress: (p: number | null) => void, signal: AbortSignal): Promise<RemoteDeps> {
  const key = await getKey(provider)
  if (!key) throw new RemoteAiError('no-key')
  return {
    signal,
    onProgress,
    sleep: (ms, s) =>
      new Promise((resolve) => {
        const t = setTimeout(resolve, ms)
        s.addEventListener('abort', () => (clearTimeout(t), resolve()), { once: true })
      }),
    call: async (call) => {
      if (!API_BASES[provider].some((base) => call.url.startsWith(`${base}/`))) throw new RemoteAiError('Blocked request to an unexpected host')
      const { body: b, headers } = body(call)
      // Method and path only: query strings can carry signed tokens; the key never reaches the log.
      appLog('debug', 'ai', `${provider}: ${call.method} ${call.url.split('?')[0]}`)
      let res: Response
      try {
        res = await net.fetch(call.url, {
          method: call.method,
          headers: { ...headers, Authorization: `Bearer ${key}` },
          ...(b ? { body: b } : {}),
          redirect: 'error',
          signal: AbortSignal.any([signal, AbortSignal.timeout(CALL_TIMEOUT_MS)]),
        })
      } catch (err) {
        if (signal.aborted) throw new RemoteAiError('cancelled')
        throw new RemoteAiError(`network: ${(err as Error).message}`)
      }
      if (!res.ok) {
        appLog('warn', 'ai', `${provider}: HTTP ${res.status} on ${call.url.split('?')[0]}`)
        await failure(res)
      }
      const retry = Number(res.headers.get('retry-after'))
      return { json: (await res.json()) as unknown, retryAfter: Number.isFinite(retry) && retry > 0 ? retry : null }
    },
    // Signed result URLs live on each service's storage/CDN: https only, no key sent, size-capped.
    download: async (url) => {
      if (!url.startsWith('https://')) throw new RemoteAiError('The result URL is not https')
      const res = await net.fetch(url, { signal: AbortSignal.any([signal, AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS)]) })
      if (!res.ok) throw new RemoteAiError(`download failed (HTTP ${res.status})`)
      const length = Number(res.headers.get('content-length'))
      if (Number.isFinite(length) && length > MAX_DOWNLOAD) throw new RemoteAiError('The model is too large')
      const bytes = new Uint8Array(await res.arrayBuffer())
      if (bytes.byteLength > MAX_DOWNLOAD) throw new RemoteAiError('The model is too large')
      return bytes
    },
  }
}

export async function generateRemote(provider: RemoteAiProviderId, req: AiGenerateRequest, onProgress: (p: number | null) => void, signal: AbortSignal): Promise<Uint8Array> {
  return runRemoteGeneration(provider, req, await remoteDeps(provider, onProgress, signal))
}

/** Paints a texture on an existing mesh with a cloud service (Meshy Retexture, Tripo texture). */
export async function textureRemote(provider: RemoteTextureProviderId, req: RemoteTextureRequest, onProgress: (p: number | null) => void, signal: AbortSignal): Promise<Uint8Array> {
  return runRemoteTexture(provider, req, await remoteDeps(provider, onProgress, signal))
}
