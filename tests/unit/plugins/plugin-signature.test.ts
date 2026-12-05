import { describe, expect, it } from 'vitest'
import { generateKeyPairSync, sign } from 'node:crypto'
import { checkPluginSignature, parseSignatureFile, parseTrustedKeys, signingPayload } from '../../../electron/main/plugins/signature'

const manifest = JSON.stringify({ id: 'com.acme.tool', version: '1.0.0', main: 'main.js' })
const script = 'formax.commands.register("x", () => {})'

function signed(keyName = 'acme') {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519')
  const signature = sign(null, Buffer.from(signingPayload('com.acme.tool', '1.0.0', manifest, script)), privateKey).toString('base64')
  return { signature: { keyId: keyName, signature }, trusted: { [keyName]: publicKey.export({ type: 'spki', format: 'pem' }).toString() } }
}

describe('plugin signatures', () => {
  it('accepts a plugin signed by a trusted key', () => {
    const s = signed()
    expect(checkPluginSignature({ id: 'com.acme.tool', version: '1.0.0', manifestBytes: manifest, scriptBytes: script, ...s })).toEqual({ trust: 'signed', keyId: 'acme' })
  })

  it('refuses a plugin changed after signing (script, manifest or version)', () => {
    const s = signed()
    const base = { id: 'com.acme.tool', version: '1.0.0', manifestBytes: manifest, scriptBytes: script, ...s }
    expect(() => checkPluginSignature({ ...base, scriptBytes: script + ' // evil' })).toThrow(/modified/)
    expect(() => checkPluginSignature({ ...base, manifestBytes: manifest.replace('1.0.0', '1.0.1') })).toThrow()
    expect(() => checkPluginSignature({ ...base, version: '2.0.0' })).toThrow()
  })

  it('tells unsigned plugins and unknown publishers apart', () => {
    const base = { id: 'com.acme.tool', version: '1.0.0', manifestBytes: manifest, scriptBytes: script }
    expect(checkPluginSignature({ ...base, signature: null, trusted: {} }).trust).toBe('unsigned')
    expect(checkPluginSignature({ ...base, signature: signed().signature, trusted: {} })).toEqual({ trust: 'untrusted', keyId: 'acme' })
  })

  it('validates plugin.sig and the trusted keys file', () => {
    expect(() => parseSignatureFile('{"keyId":"a b","signature":"x"}')).toThrow()
    const s = signed()
    expect(parseSignatureFile(JSON.stringify(s.signature))).toEqual(s.signature)
    const { publicKey } = generateKeyPairSync('rsa', { modulusLength: 1024 })
    const keys = parseTrustedKeys(JSON.stringify({ ...s.trusted, rsa: publicKey.export({ type: 'spki', format: 'pem' }), bad: 'nope' }))
    expect(Object.keys(keys)).toEqual(['acme']) // only Ed25519 keys count
  })
})
