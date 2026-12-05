import { describe, expect, it } from 'vitest'
import {
  API_BASES, dataUri, isRemoteProvider, meshyRetexture, runRemoteTexture, tripoV3Status, tripoV3Texture, meshyStatus, meshySubmit, rodinModelUrl, rodinStatus, rodinSubmit, runRemoteGeneration, tripoStatus, tripoSubmit,
  type HttpCall, type RemoteDeps,
} from '@shared/ai/remote-providers'
import type { AiGenerateRequest, AiImageInput } from '@shared/types/ai'

const params = { seed: 7, steps: 30, guidance: 5, octreeResolution: 384, texture: true, faceCount: 20000, textureSize: 1024 }
const png = (view: AiImageInput['view']): AiImageInput => ({ view, mime: 'image/png', data: new Uint8Array([1, 2, 3]) })
const text: AiGenerateRequest = { jobId: 'j', provider: 'meshy', mode: 'text', images: [], prompt: '  a lamp ', negative: 'blurry', params }
const single: AiGenerateRequest = { ...text, mode: 'single', prompt: undefined, images: [png('front')] }
const multi: AiGenerateRequest = { ...single, mode: 'multiview', images: [png('back'), png('front'), png('left')] }
const json = (c: HttpCall) => c.json as Record<string, unknown>

describe('request builders', () => {
  it('knows the cloud providers', () => {
    expect(isRemoteProvider('tripo')).toBe(true)
    expect(isRemoteProvider('hunyuan3d')).toBe(false)
  })

  it('Meshy: endpoint per mode, data URIs, front first, texture and polycount', () => {
    const t = meshySubmit(text)
    expect(t.url).toBe('https://api.meshy.ai/openapi/v2/text-to-3d')
    expect(json(t)).toMatchObject({ prompt: 'a lamp', should_texture: true, texture_model: 'meshy-7', enable_pbr: true, target_polycount: 20000 })
    expect(json(meshySubmit(single)).image_url).toBe(dataUri(png('front')))
    const m = meshySubmit(multi)
    expect(m.url).toMatch(/multi-image-to-3d$/)
    expect((json(m).image_urls as string[])[0]).toBe('data:image/png;base64,AQID')
    expect(json(meshySubmit({ ...text, params: { ...params, texture: false, faceCount: 0 } }))).toEqual({ prompt: 'a lamp', should_texture: false, target_formats: ['glb'] })
    expect(() => meshySubmit({ ...text, prompt: ' ' })).toThrow()
  })

  it('Tripo: task types, multiview order and negative prompt', () => {
    const tokens = new Map([['front', { token: 'F', type: 'png' }], ['back', { token: 'B', type: 'png' }]] as const)
    expect(json(tripoSubmit(text, new Map()))).toMatchObject({ type: 'text_to_model', prompt: 'a lamp', negative_prompt: 'blurry', texture: true, pbr: true, face_limit: 20000 })
    const m = json(tripoSubmit(multi, tokens))
    expect(m.type).toBe('multiview_to_model')
    expect(m.files).toEqual([{ type: 'png', file_token: 'F' }, {}, { type: 'png', file_token: 'B' }, {}])
    expect(json(tripoSubmit(single, new Map([['front', { token: 'F', type: 'png' }]])))).toMatchObject({ type: 'image_to_model', file: { file_token: 'F' } })
  })

  it('Rodin: multipart with tier, glb, PBR and the images', () => {
    const r = rodinSubmit(multi)
    expect(r.url).toBe('https://api.hyper3d.com/api/v2/rodin')
    const names = r.form!.map((f) => f.name)
    expect(names.filter((n) => n === 'images')).toHaveLength(3)
    expect(r.form).toContainEqual({ name: 'material', value: 'PBR' })
    expect(r.form).toContainEqual({ name: 'tier', value: 'Gen-2' })
    expect(rodinSubmit(text).form).toContainEqual({ name: 'prompt', value: 'a lamp' })
  })
})

describe('response readers', () => {
  it('Meshy status', () => {
    expect(meshyStatus({ status: 'IN_PROGRESS', progress: 40 })).toEqual({ state: 'running', progress: 0.4 })
    expect(meshyStatus({ status: 'SUCCEEDED', output: { model_urls: { glb: 'https://x/m.glb' } } })).toEqual({ state: 'done', modelUrl: 'https://x/m.glb' })
    expect(meshyStatus({ status: 'FAILED', task_error: { message: 'bad image' } })).toEqual({ state: 'failed', error: 'bad image' })
  })

  it('Tripo status and errors', () => {
    expect(tripoStatus({ code: 0, data: { status: 'running', progress: 50 } })).toEqual({ state: 'running', progress: 0.5 })
    expect(tripoStatus({ code: 0, data: { status: 'success', output: { model: 'https://a', pbr_model: 'https://b' } } })).toEqual({ state: 'done', modelUrl: 'https://b' })
    expect(tripoStatus({ code: 0, data: { status: 'banned' } }).state).toBe('failed')
    expect(() => tripoStatus({ code: 2010, message: 'insufficient credit' })).toThrow('insufficient credit')
  })

  it('Rodin status and download', () => {
    expect(rodinStatus({ jobs: [{ status: 'Done' }, { status: 'Generating' }] })).toEqual({ state: 'running' })
    expect(rodinStatus({ jobs: [{ status: 'Done' }, { status: 'Done' }] })).toEqual({ state: 'done' })
    expect(rodinStatus({ jobs: [{ status: 'Failed' }] }).state).toBe('failed')
    expect(rodinModelUrl({ list: [{ name: 'preview.webp', url: 'https://p' }, { name: 'base_basic_pbr.glb', url: 'https://g' }] })).toBe('https://g')
  })
})

describe('runRemoteGeneration', () => {
  function deps(answers: unknown[], extra: Partial<RemoteDeps> = {}) {
    const calls: HttpCall[] = []
    const progress: (number | null)[] = []
    const d: RemoteDeps = {
      call: async (c) => {
        calls.push(c)
        return { json: answers.shift(), retryAfter: null }
      },
      download: async (url) => new TextEncoder().encode(url),
      sleep: async () => undefined,
      onProgress: (p) => progress.push(p),
      signal: new AbortController().signal,
      ...extra,
    }
    return { d, calls, progress }
  }

  it('Meshy: submit, poll with progress, download', async () => {
    const { d, calls, progress } = deps([{ id: 't1' }, { status: 'PENDING' }, { status: 'IN_PROGRESS', progress: 60 }, { status: 'SUCCEEDED', output: { model_urls: { glb: 'https://x/m.glb' } } }])
    const glb = await runRemoteGeneration('meshy', text, d)
    expect(new TextDecoder().decode(glb)).toBe('https://x/m.glb')
    expect(calls.map((c) => c.url.split('/').slice(-2).join('/'))).toEqual(['v2/text-to-3d', 'tasks/t1', 'tasks/t1', 'tasks/t1'])
    expect(progress).toContain(0.6)
  })

  it('Tripo: uploads each image before the task', async () => {
    const { d, calls } = deps([
      { code: 0, data: { image_token: 'F' } },
      { code: 0, data: { image_token: 'L' } },
      { code: 0, data: { image_token: 'B' } },
      { code: 0, data: { task_id: 'k' } },
      { code: 0, data: { status: 'success', output: { model: 'https://m' } } },
    ])
    await runRemoteGeneration('tripo', { ...multi, provider: 'tripo' }, d)
    expect(calls.slice(0, 3).every((c) => c.url.endsWith('/upload'))).toBe(true)
    expect((calls[3]!.json as { files: unknown[] }).files).toEqual([{ type: 'png', file_token: 'F' }, { type: 'png', file_token: 'L' }, { type: 'png', file_token: 'B' }, {}])
  })

  it('Rodin: polls the subscription and downloads the GLB', async () => {
    const { d, calls } = deps([{ uuid: 'u', jobs: { subscription_key: 's' } }, { jobs: [{ status: 'Waiting' }] }, { jobs: [{ status: 'Done' }] }, { list: [{ name: 'm.glb', url: 'https://g' }] }])
    expect(new TextDecoder().decode(await runRemoteGeneration('rodin', text, d))).toBe('https://g')
    expect(calls[1]!.json).toEqual({ subscription_key: 's' })
    expect(calls[3]!.json).toEqual({ task_uuid: 'u' })
  })

  it('stops on cancel, on a failed task and on timeout', async () => {
    const ctrl = new AbortController()
    const a = deps([{ id: 't' }], { sleep: async () => ctrl.abort(), signal: ctrl.signal })
    await expect(runRemoteGeneration('meshy', text, a.d)).rejects.toThrow('cancelled')
    const b = deps([{ id: 't' }, { status: 'FAILED', task_error: { message: 'nope' } }])
    await expect(runRemoteGeneration('meshy', text, b.d)).rejects.toThrow('nope')
    let clock = 0
    const c = deps([{ id: 't' }, { status: 'PENDING' }, { status: 'PENDING' }], { now: () => (clock += 20 * 60 * 1000), timeoutMs: 30 * 60 * 1000 })
    await expect(runRemoteGeneration('meshy', text, c.d)).rejects.toThrow('timeout')
  })
})

describe('cloud texturing', () => {
  const mesh = new Uint8Array([103, 108, 84, 70])

  it('Meshy Retexture sends the GLB inline with an image or a description', () => {
    const withImage = meshyRetexture({ mesh, image: { mime: 'image/png', data: new Uint8Array([1, 2, 3]) } })
    expect(withImage.url).toBe('https://api.meshy.ai/openapi/v2/retexture')
    expect(json(withImage)).toMatchObject({ model_url: 'data:model/gltf-binary;base64,Z2xURg==', texture_image_url: 'data:image/png;base64,AQID', texture_model: 'meshy-7', enable_pbr: true })
    expect(json(withImage).texture_prompt).toBeUndefined()
    expect(json(meshyRetexture({ mesh, prompt: ' oak ' }))).toMatchObject({ texture_prompt: 'oak' })
    expect(() => meshyRetexture({ mesh })).toThrow()
  })

  it('Tripo v3 texture uses the uploaded token and reads its tasks', () => {
    expect(json(tripoV3Texture('file_m', { text: 'rusty iron' }))).toMatchObject({ input: 'file_m', texture_prompt: { text: 'rusty iron' }, pbr: true })
    expect(json(tripoV3Texture('file_m', { imageToken: 'file_i' })).texture_prompt).toEqual({ image: 'file_i' })
    expect(tripoV3Status({ code: 0, data: { status: 'success', output: { model_url: 'https://cdn/x.glb' } } })).toEqual({ state: 'done', modelUrl: 'https://cdn/x.glb' })
    expect(tripoV3Status({ code: 0, data: { status: 'failed', error_message: 'bad mesh' } })).toEqual({ state: 'failed', error: 'bad mesh' })
    expect(API_BASES.tripo).toContain('https://openapi.tripo3d.ai/v3')
  })

  it('Tripo: uploads mesh and image, then textures and downloads', async () => {
    const answers: unknown[] = [
      { code: 0, data: { file_token: 'file_m' } },
      { code: 0, data: { file_token: 'file_i' } },
      { code: 0, data: { task_id: 't' } },
      { code: 0, data: { status: 'running', progress: 50 } },
      { code: 0, data: { status: 'success', output: { model_url: 'https://cdn/x.glb' } } },
    ]
    const calls: HttpCall[] = []
    const glb = await runRemoteTexture('tripo', { mesh, image: { mime: 'image/png', data: new Uint8Array([1]) } }, {
      call: async (c) => (calls.push(c), { json: answers.shift(), retryAfter: null }),
      download: async (url) => new TextEncoder().encode(url),
      sleep: async () => undefined,
      onProgress: () => undefined,
      signal: new AbortController().signal,
    })
    expect(new TextDecoder().decode(glb)).toBe('https://cdn/x.glb')
    expect(calls.map((c) => c.url.replace('https://openapi.tripo3d.ai/v3', ''))).toEqual(['/files', '/files', '/models/texture', '/tasks/t', '/tasks/t'])
  })
})
