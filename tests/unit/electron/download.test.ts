import { createHash, randomBytes } from 'node:crypto'
import fsp from 'node:fs/promises'
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { ChecksumError, DiskSpaceError, downloadVerified, ensureFreeSpace, freeBytes, HttpError, sha256File, verifyFile } from '../../../electron/main/services/download'

const hex = (data: Uint8Array | string) => createHash('sha256').update(data).digest('hex')
const body = randomBytes(300_000)
const sha = hex(body)

/** Small file server: Range support can be turned off, and the first N bytes of a reply corrupted. */
const server = { ranges: true, corruptReplies: 0, requests: [] as { url: string; range: string | undefined }[], base: '' }
let httpServer: http.Server
let dir: string

beforeAll(async () => {
  httpServer = http.createServer((req, res) => {
    server.requests.push({ url: req.url ?? '', range: req.headers.range })
    if (req.url !== '/model.bin') return void res.writeHead(404).end()
    const range = server.ranges ? /^bytes=(\d+)-$/.exec(req.headers.range ?? '') : null
    const start = range ? Number(range[1]) : 0
    if (start >= body.length) return void res.writeHead(416).end()
    const chunk = Buffer.from(body.subarray(start))
    if (server.corruptReplies > 0) {
      server.corruptReplies--
      chunk[0] = chunk[0]! ^ 0xff
    }
    res.writeHead(range ? 206 : 200, { 'content-length': chunk.length })
    res.end(chunk)
  })
  await new Promise<void>((resolve) => httpServer.listen(0, '127.0.0.1', resolve))
  server.base = `http://127.0.0.1:${(httpServer.address() as AddressInfo).port}`
  dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'formax-download-'))
})

afterAll(async () => {
  await new Promise((resolve) => httpServer.close(resolve))
  await fsp.rm(dir, { recursive: true, force: true })
})

beforeEach(async () => {
  server.ranges = true
  server.corruptReplies = 0
  server.requests = []
  await fsp.rm(dir, { recursive: true, force: true })
  await fsp.mkdir(dir, { recursive: true })
})

const exists = (p: string) => fsp.access(p).then(() => true, () => false)
const get = (over: Partial<Parameters<typeof downloadVerified>[0]> = {}) => {
  const dest = path.join(dir, 'weights', 'model.bin')
  return { dest, run: downloadVerified({ url: `${server.base}/model.bin`, dest, sha256: sha, size: body.length, retryDelayMs: 1, ...over }) }
}

describe('hash verification', () => {
  it('hashes files and tells a good file from a bad or missing one', async () => {
    const file = path.join(dir, 'a.bin')
    await fsp.writeFile(file, 'formax')
    expect(await sha256File(file)).toBe(hex('formax'))
    expect(await verifyFile(file, { sha256: hex('formax').toUpperCase(), size: 6 })).toBe(true)
    expect(await verifyFile(file, { sha256: hex('formax'), size: 7 })).toBe(false)
    expect(await verifyFile(file, { sha256: hex('other') })).toBe(false)
    expect(await verifyFile(path.join(dir, 'missing.bin'), { sha256: hex('formax') })).toBe(false)
  })
})

describe('verified downloads', () => {
  it('downloads to a .part file and only moves it into place once verified', async () => {
    const seen: number[] = []
    const { dest, run } = get({ onProgress: (p) => seen.push(p.received) })
    await run
    expect(hex(await fsp.readFile(dest))).toBe(sha)
    expect(await exists(`${dest}.part`)).toBe(false)
    expect(seen.at(-1)).toBe(body.length)
    expect(server.requests).toEqual([{ url: '/model.bin', range: undefined }])
  })

  it('resumes an interrupted download with a Range request', async () => {
    const dest = path.join(dir, 'weights', 'model.bin')
    await fsp.mkdir(path.dirname(dest), { recursive: true })
    await fsp.writeFile(`${dest}.part`, body.subarray(0, 120_000))
    const seen: number[] = []
    await downloadVerified({ url: `${server.base}/model.bin`, dest, sha256: sha, size: body.length, onProgress: (p) => seen.push(p.received) })
    expect(server.requests).toEqual([{ url: '/model.bin', range: 'bytes=120000-' }])
    expect(seen[0]).toBe(120_000)
    expect(hex(await fsp.readFile(dest))).toBe(sha)
  })

  it('starts over when the server ignores the range', async () => {
    server.ranges = false
    const dest = path.join(dir, 'weights', 'model.bin')
    await fsp.mkdir(path.dirname(dest), { recursive: true })
    await fsp.writeFile(`${dest}.part`, body.subarray(0, 120_000))
    await downloadVerified({ url: `${server.base}/model.bin`, dest, sha256: sha, size: body.length })
    expect(hex(await fsp.readFile(dest))).toBe(sha)
  })

  it('verifies a part that was already complete without downloading again', async () => {
    const dest = path.join(dir, 'weights', 'model.bin')
    await fsp.mkdir(path.dirname(dest), { recursive: true })
    await fsp.writeFile(`${dest}.part`, body)
    await downloadVerified({ url: `${server.base}/model.bin`, dest, sha256: sha, size: body.length })
    expect(server.requests).toHaveLength(0)
    expect(hex(await fsp.readFile(dest))).toBe(sha)
  })

  it('deletes a corrupt download and tries again', async () => {
    server.corruptReplies = 2
    const { dest, run } = get()
    await run
    expect(server.requests).toHaveLength(3)
    expect(hex(await fsp.readFile(dest))).toBe(sha)
  })

  it('gives up after three corrupt downloads and leaves nothing behind', async () => {
    server.corruptReplies = 99
    const { dest, run } = get()
    await expect(run).rejects.toBeInstanceOf(ChecksumError)
    expect(server.requests).toHaveLength(3)
    expect(await exists(dest)).toBe(false)
    expect(await exists(`${dest}.part`)).toBe(false)
  })

  it('never replaces a good file with a corrupt one', async () => {
    const { dest, run } = get()
    await run
    server.corruptReplies = 99
    await expect(downloadVerified({ url: `${server.base}/model.bin`, dest, sha256: sha, size: body.length, retryDelayMs: 1 })).rejects.toBeInstanceOf(ChecksumError)
    expect(hex(await fsp.readFile(dest))).toBe(sha)
  })

  it('does not retry what the server refuses', async () => {
    const dest = path.join(dir, 'nope.bin')
    await expect(downloadVerified({ url: `${server.base}/nope.bin`, dest, sha256: sha, retryDelayMs: 1 })).rejects.toBeInstanceOf(HttpError)
    expect(server.requests).toHaveLength(1)
  })

  it('retries when the network fails, and stops when there is none', async () => {
    let calls = 0
    const flaky: typeof fetch = (input, init) => (++calls === 1 ? Promise.reject(new TypeError('fetch failed')) : fetch(input, init))
    const { dest, run } = get({ fetch: flaky })
    await run
    expect(calls).toBe(2)
    expect(hex(await fsp.readFile(dest))).toBe(sha)

    let offlineCalls = 0
    const offline: typeof fetch = () => (offlineCalls++, Promise.reject(new TypeError('fetch failed')))
    await expect(downloadVerified({ url: `${server.base}/model.bin`, dest: path.join(dir, 'x.bin'), sha256: sha, fetch: offline, retryDelayMs: 1 })).rejects.toThrow('fetch failed')
    expect(offlineCalls).toBe(3)
  })

  it('cancelling keeps the part so the download can continue later', async () => {
    const controller = new AbortController()
    const dest = path.join(dir, 'weights', 'model.bin')
    await fsp.mkdir(path.dirname(dest), { recursive: true })
    await fsp.writeFile(`${dest}.part`, body.subarray(0, 50_000))
    controller.abort()
    await expect(downloadVerified({ url: `${server.base}/model.bin`, dest, sha256: sha, size: body.length, signal: controller.signal })).rejects.toThrow()
    expect((await fsp.stat(`${dest}.part`)).size).toBe(50_000)
    expect(await exists(dest)).toBe(false)
  })
})

describe('disk space', () => {
  it('reads the free space of a folder that may not exist yet', async () => {
    const free = await freeBytes(path.join(dir, 'not', 'created', 'yet'))
    expect(free === null || free > 0).toBe(true)
  })

  it('refuses a download that does not fit', async () => {
    await expect(ensureFreeSpace(dir, Number.MAX_SAFE_INTEGER / 2)).rejects.toBeInstanceOf(DiskSpaceError)
    await expect(ensureFreeSpace(dir, 1, 0)).resolves.toBeUndefined()
  })
})
