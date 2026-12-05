#!/usr/bin/env node
/**
 * Plugin signing tool (ADR 0018).
 *
 *   node scripts/sign-plugin.mjs keygen <name>        → <name>.private.pem and <name>.public.pem
 *   node scripts/sign-plugin.mjs sign <pluginDir> <private.pem> <keyId>
 *                                                      → <pluginDir>/plugin.sig
 *
 * Keep the private key out of the repository. Users trust a publisher by adding its public key to
 * userData/plugins/trusted-keys.json as { "<keyId>": "<public PEM>" }.
 * The payload must match electron/main/plugins/signature.ts (signingPayload).
 */
import { createHash, createPrivateKey, generateKeyPairSync, sign } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex')
const payload = (id, version, manifestBytes, scriptBytes) => ['formax-plugin-v1', id, version, sha256(manifestBytes), sha256(scriptBytes)].join('\n')

const [cmd, ...args] = process.argv.slice(2)
if (cmd === 'keygen' && args[0]) {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519')
  writeFileSync(`${args[0]}.private.pem`, privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600 })
  writeFileSync(`${args[0]}.public.pem`, publicKey.export({ type: 'spki', format: 'pem' }))
  console.log(`Wrote ${args[0]}.private.pem (keep it secret) and ${args[0]}.public.pem`)
} else if (cmd === 'sign' && args.length === 3) {
  const [dir, keyFile, keyId] = args
  if (!/^[A-Za-z0-9._-]{1,64}$/.test(keyId)) throw new Error('keyId: letters, digits, . _ - (max 64)')
  const manifestBytes = readFileSync(path.join(dir, 'plugin.json'))
  const manifest = JSON.parse(manifestBytes.toString('utf8'))
  const scriptBytes = readFileSync(path.join(dir, manifest.main))
  const key = createPrivateKey(readFileSync(keyFile))
  const signature = sign(null, Buffer.from(payload(manifest.id, manifest.version, manifestBytes, scriptBytes)), key).toString('base64')
  writeFileSync(path.join(dir, 'plugin.sig'), JSON.stringify({ keyId, signature }, null, 2) + '\n')
  console.log(`Signed ${manifest.id} ${manifest.version} with "${keyId}"`)
} else {
  console.log('Usage:\n  node scripts/sign-plugin.mjs keygen <name>\n  node scripts/sign-plugin.mjs sign <pluginDir> <private.pem> <keyId>')
  process.exitCode = 1
}
