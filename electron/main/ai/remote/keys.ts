import { app, safeStorage } from 'electron'
import { promises as fsp } from 'node:fs'
import path from 'node:path'
import { REMOTE_PROVIDERS } from '../../../../shared/ai/remote-providers'

/**
 * API keys of the optional cloud services (ADR 0023). Encrypted with the OS keychain
 * (safeStorage: DPAPI on Windows, Keychain on macOS, libsecret/kwallet on Linux) and stored in
 * userData. Never written in clear text, never sent to the renderer: it only learns which
 * services have a key. Without a working keychain, keys are refused instead of stored in clear.
 */
const file = () => path.join(app.getPath('userData'), 'ai-keys.json')

/** Keys kept here: the cloud services'. */
export const KEY_IDS = [...REMOTE_PROVIDERS] as const
/**
 * Keys the app no longer uses, removed from the file the next time it is read: the Hugging Face
 * token (ADR 0028) is gone since every model downloads from the ForMax CDN (ADR 0047).
 */
const RETIRED_KEYS = ['huggingface'] as const
export type KeyId = (typeof KEY_IDS)[number]

type Stored = Partial<Record<KeyId, string>> // base64 of the encrypted bytes

async function read(): Promise<Stored> {
  try {
    const raw = JSON.parse(await fsp.readFile(file(), 'utf8')) as unknown
    if (!raw || typeof raw !== 'object') return {}
    if (RETIRED_KEYS.some((id) => id in raw)) {
      const kept = Object.fromEntries(Object.entries(raw).filter(([id]) => !(RETIRED_KEYS as readonly string[]).includes(id)))
      await write(kept as Stored)
    }
    const out: Stored = {}
    for (const id of KEY_IDS) {
      const v = (raw as Record<string, unknown>)[id]
      if (typeof v === 'string') out[id] = v
    }
    return out
  } catch {
    return {}
  }
}

async function write(data: Stored): Promise<void> {
  const tmp = `${file()}.tmp`
  await fsp.writeFile(tmp, JSON.stringify(data), { mode: 0o600 })
  await fsp.rename(tmp, file())
}

export const keychainAvailable = (): boolean => safeStorage.isEncryptionAvailable()

export async function keyStatus(): Promise<{ keychain: boolean; configured: KeyId[] }> {
  const data = await read()
  return { keychain: keychainAvailable(), configured: KEY_IDS.filter((id) => !!data[id]) }
}

export async function setKey(id: KeyId, key: string): Promise<void> {
  if (!keychainAvailable()) throw new Error('keychain-unavailable')
  const data = await read()
  data[id] = safeStorage.encryptString(key).toString('base64')
  await write(data)
}

export async function clearKey(id: KeyId): Promise<void> {
  const data = await read()
  delete data[id]
  await write(data)
}

/** Decrypted key, only inside the main process (for the request header). */
export async function getKey(id: KeyId): Promise<string | null> {
  const enc = (await read())[id]
  if (!enc || !keychainAvailable()) return null
  try {
    return safeStorage.decryptString(Buffer.from(enc, 'base64'))
  } catch {
    return null
  }
}
