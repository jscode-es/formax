import { key, lit, type OptionsDefinition } from '../options-types'

export const aiOptions: OptionsDefinition = {
  sections: [
    {
      id: 'aiModel',
      fields: [
        { id: 'aiProvider', type: 'select', default: 'local', choices: [key('local', 'options.choices.local'), key('remote', 'options.choices.remote')] },
        { id: 'aiShapeModel', type: 'select', default: 'hunyuan3d-2.1', choices: [lit('hunyuan3d-2.1', 'Hunyuan3D 2.1'), lit('trellis', 'TRELLIS'), lit('triposr', 'TripoSR'), lit('sf3d', 'Stable Fast 3D')] },
        { id: 'steps', type: 'number', default: 30, min: 1, max: 100 },
        { id: 'guidance', type: 'number', default: 5, min: 0, max: 20, step: 0.5, helpKey: 'options.help.guidance' },
        { id: 'octree', type: 'select', default: '384', choices: [lit('256'), lit('384'), lit('512')] },
        { id: 'seed', type: 'number', default: 42, min: 0 },
      ],
    },
    {
      id: 'aiTexture',
      fields: [
        { id: 'aiTextureModel', type: 'select', default: 'hunyuan3d-paint-2.1', choices: [lit('hunyuan3d-paint-2.1', 'Hunyuan3D Paint 2.1 PBR'), lit('none', '—')] },
        { id: 'textureSteps', type: 'number', default: 15, min: 1, max: 100 },
        { id: 'textureGuidance', type: 'number', default: 3, min: 0, max: 20, step: 0.5 },
        { id: 'atlasResolution', type: 'select', default: '1024', choices: [lit('1024', '1024 px'), lit('2048', '2048 px'), lit('4096', '4096 px')] },
        { id: 'faceLimit', type: 'number', default: 40000, min: 0, step: 1000, helpKey: 'options.help.faceLimit' },
        { id: 'delight', type: 'switch', default: true, helpKey: 'options.help.delight' },
        { id: 'textureNewVersion', type: 'button', command: 'ai.texture', variant: 'primary' },
      ],
    },
    {
      id: 'postprocess',
      collapsed: true,
      fields: [
        { id: 'removeBackground', type: 'switch', default: true },
        { id: 'autoDecimate', type: 'switch', default: false },
        { id: 'targetTriangles', type: 'number', default: 20000, min: 100, step: 1000 },
      ],
    },
  ],
}
