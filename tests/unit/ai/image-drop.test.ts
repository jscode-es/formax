import { describe, expect, it } from 'vitest'
import { imageMime } from '@/lib/ai/image-mime'

describe('dropped reference images', () => {
  it('takes PNG, JPG and WebP by type or by extension', () => {
    expect(imageMime('a.png', 'image/png')).toBe('image/png')
    expect(imageMime('photo.JPG', '')).toBe('image/jpeg')
    expect(imageMime('x.webp', 'application/octet-stream')).toBe('image/webp')
  })

  it('skips anything else', () => {
    expect(imageMime('model.glb', 'model/gltf-binary')).toBeNull()
    expect(imageMime('anim.gif', 'image/gif')).toBeNull()
  })
})
