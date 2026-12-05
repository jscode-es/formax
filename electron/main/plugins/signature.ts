import { createHash, createPublicKey, verify, type KeyObject } from 'node:crypto'

/**
 * Plugin signatures (ADR 0018). A signed plugin carries `plugin.sig` next to `plugin.json`:
 *   { "keyId": "<name of the publisher key>", "signature": "<base64 Ed25519 signature>" }
 * over `signingPayload(...)`: the plugin id, its version and the SHA-256 of the manifest and the
 * script, so changing any byte of either breaks the signature. Node only (node:crypto), no Electron,
 * so it can be tested and shared with scripts/sign-plugin.mjs.
 */
export type PluginTrust = 'builtin' | 'signed' | 'untrusted' | 'unsigned'

export interface PluginSignatureFile {
  keyId: string
  signature: string
}

/** Publisher keys the user trusts: keyId → Ed25519 public key (PEM, SPKI). */
export type TrustedKeys = Record<string, string>

const sha256 = (bytes: Uint8Array | string) => createHash('sha256').update(bytes).digest('hex')

export function signingPayload(id: string, version: string, manifestBytes: Uint8Array | string, scriptBytes: Uint8Array | string): string {
  return ['formax-plugin-v1', id, version, sha256(manifestBytes), sha256(scriptBytes)].join('\n')
}

export function parseSignatureFile(text: string): PluginSignatureFile {
  const raw = JSON.parse(text) as unknown
  if (!raw || typeof raw !== 'object') throw new Error('plugin.sig is not an object')
  const { keyId, signature } = raw as Record<string, unknown>
  if (typeof keyId !== 'string' || !/^[A-Za-z0-9._-]{1,64}$/.test(keyId)) throw new Error('plugin.sig: bad keyId')
  if (typeof signature !== 'string' || !/^[A-Za-z0-9+/=]{40,200}$/.test(signature)) throw new Error('plugin.sig: bad signature')
  return { keyId, signature }
}

function publicKey(pem: string): KeyObject | null {
  try {
    const key = createPublicKey(pem)
    return key.asymmetricKeyType === 'ed25519' ? key : null
  } catch {
    return null
  }
}

/**
 * Checks a plugin's signature. Throws when the signature is present but does not match (the
 * plugin was changed after signing, or the signature is forged): such a plugin must not load.
 * Otherwise says how far it is trusted.
 */
export function checkPluginSignature(opts: {
  id: string
  version: string
  manifestBytes: Uint8Array | string
  scriptBytes: Uint8Array | string
  signature: PluginSignatureFile | null
  trusted: TrustedKeys
}): { trust: Exclude<PluginTrust, 'builtin'>; keyId?: string } {
  if (!opts.signature) return { trust: 'unsigned' }
  const { keyId, signature } = opts.signature
  const pem = opts.trusted[keyId]
  const key = pem ? publicKey(pem) : null
  // Without the key the signature cannot be checked: the plugin is "signed by someone unknown".
  if (!key) return { trust: 'untrusted', keyId }
  const ok = verify(null, Buffer.from(signingPayload(opts.id, opts.version, opts.manifestBytes, opts.scriptBytes)), key, Buffer.from(signature, 'base64'))
  if (!ok) throw new Error(`invalid signature (key "${keyId}"): the plugin was modified after it was signed`)
  return { trust: 'signed', keyId }
}

/** Reads userData/plugins/trusted-keys.json ({ keyId: PEM }); bad entries are ignored. */
export function parseTrustedKeys(text: string): TrustedKeys {
  const raw = JSON.parse(text) as unknown
  const out: TrustedKeys = {}
  if (!raw || typeof raw !== 'object') return out
  for (const [id, pem] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof pem === 'string' && /^[A-Za-z0-9._-]{1,64}$/.test(id) && publicKey(pem)) out[id] = pem
  }
  return out
}
