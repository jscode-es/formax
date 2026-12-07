import { lit, type OptionsDefinition } from '../options-types'

export const uvTexturesOptions: OptionsDefinition = {
  sections: [
    {
      id: 'uvSettings',
      fields: [
        { id: 'activeUvSource', type: 'note' },
        { id: 'seamHint', type: 'note' },
        { id: 'angleLimit', type: 'slider', default: 66, min: 1, max: 89, step: 1, helpKey: 'options.help.angleLimit' },
        { id: 'islandMargin', type: 'slider', default: 0.01, min: 0, max: 0.1, step: 0.005 },
        { id: 'rotateIslands', type: 'switch', default: true },
        { id: 'textureResolution', type: 'select', default: '1024', choices: [lit('512', '512 × 512 px'), lit('1024', '1024 × 1024 px'), lit('2048', '2048 × 2048 px'), lit('4096', '4096 × 4096 px')] },
        { id: 'previewUv', type: 'button', command: 'uv-textures.preview', variant: 'primary' },
        { id: 'exportUvTemplate', type: 'button', command: 'uv-textures.exportTemplate', variant: 'outline' },
      ],
    },
    {
      id: 'normals',
      collapsed: true,
      fields: [
        { id: 'bakeNormal', type: 'switch', default: true },
        { id: 'bakeHeight', type: 'switch', default: false, helpKey: 'options.help.bakeHeight' },
        { id: 'cageExtrusion', type: 'number', default: 0.02, min: 0, step: 0.005, unit: 'm' },
      ],
    },
    {
      id: 'ambientOcclusion',
      collapsed: true,
      fields: [
        { id: 'bakeAo', type: 'switch', default: true },
        { id: 'aoSamples', type: 'number', default: 16, min: 1, max: 256 },
        { id: 'aoDistance', type: 'number', default: 0.5, min: 0, step: 0.05, unit: 'm' },
        { id: 'bakeApply', type: 'button', command: 'uv-textures.bakeMaps', variant: 'primary' },
        { id: 'bakeCurvatureButton', type: 'button', command: 'uv-textures.bakeCurvature', variant: 'outline', helpKey: 'options.help.bakeCurvature' },
        { id: 'bakeHint', type: 'note' },
      ],
    },
  ],
}
