import { key, type OptionsDefinition } from '../options-types'

export const paintMaterialsOptions: OptionsDefinition = {
  sections: [
    {
      id: 'pbrMaterial',
      // Bound to the active object's material (not stored options).
      fields: [{ id: 'material', type: 'custom', component: 'material' }],
    },
    {
      id: 'paintBrush',
      fields: [
        { id: 'brushes', type: 'custom', component: 'brushes' },
        // "Whole material" (B8.5): one stroke paints colour, roughness and metallic together.
        { id: 'paintChannel', type: 'select', default: 'albedo', choices: ['albedo', 'roughness', 'metallic', 'emission', 'material'].map((c) => key(c, `options.choices.${c === 'material' ? 'wholeMaterial' : c}`)), helpKey: 'options.help.paintChannel' },
        { id: 'paintColor', type: 'color', default: '#8b8fff' },
        // Paint with a texture (ADR 0036): repeating pattern or stamp, and how it is laid on the model.
        { id: 'paintTexture', type: 'custom', component: 'paintTexture' },
        { id: 'paintColor2', type: 'color', default: '#2a2420', helpKey: 'options.help.paintColor2', showIf: { field: 'paintSource', is: ['pattern', 'stamp'] } },
        { id: 'textureTint', type: 'switch', default: true, helpKey: 'options.help.textureTint', showIf: { field: 'paintSource', is: ['pattern', 'stamp'] } },
        { id: 'textureProjection', type: 'select', default: 'triplanar', choices: [key('triplanar', 'options.choices.projTriplanar'), key('uv', 'options.choices.projUv')], helpKey: 'options.help.textureProjection', showIf: { field: 'paintSource', is: ['pattern'] } },
        { id: 'textureRepeats', type: 'slider', default: 4, min: 0.5, max: 32, step: 0.5, helpKey: 'options.help.textureRepeats', showIf: { field: 'paintSource', is: ['pattern'] } },
        { id: 'textureRotation', type: 'slider', default: 0, min: 0, max: 360, step: 1, unit: '°', showIf: { field: 'paintSource', is: ['pattern'] } },
        // Roughness / metallic are painted as a value (0 = smooth / dielectric).
        { id: 'paintValue', type: 'slider', default: 0.5, min: 0, max: 1, step: 0.01, showIf: { field: 'paintChannel', is: ['roughness', 'metallic'] } },
        { id: 'paintRoughness', type: 'slider', default: 0.5, min: 0, max: 1, step: 0.01, showIf: { field: 'paintChannel', is: ['material'] } },
        { id: 'paintMetallic', type: 'slider', default: 0, min: 0, max: 1, step: 0.01, showIf: { field: 'paintChannel', is: ['material'] } },
        { id: 'brushSize', type: 'slider', default: 30, min: 1, max: 500, unit: 'px' },
        { id: 'brushHardness', type: 'slider', default: 0.5, min: 0, max: 1, step: 0.05 },
        { id: 'opacity', type: 'slider', default: 100, min: 0, max: 100, unit: '%' },
        { id: 'paintMask', type: 'select', default: 'none', choices: ['none', 'convex', 'concave'].map((c) => key(c, `options.choices.paintMask_${c}`)), helpKey: 'options.help.paintMask' },
        { id: 'paintMaskSharpness', type: 'slider', default: 1, min: 0.25, max: 4, step: 0.25, showIf: { field: 'paintMask', is: ['convex', 'concave'] } },
        { id: 'paintResolution', type: 'select', default: '2048', choices: ['1024', '2048', '4096'].map((v) => ({ value: v, label: `${v} × ${v} px` })), helpKey: 'options.help.paintResolution' },
        { id: 'paintHint', type: 'note' },
      ],
    },
    {
      id: 'brushDynamics',
      collapsed: true,
      fields: [
        { id: 'brushSpacing', type: 'slider', default: 10, min: 1, max: 200, unit: '%', helpKey: 'options.help.brushSpacing' },
        { id: 'brushAngle', type: 'slider', default: 0, min: -180, max: 180, step: 1, unit: '°' },
        { id: 'brushFollow', type: 'switch', default: false, helpKey: 'options.help.brushFollow' },
        { id: 'brushScatter', type: 'slider', default: 0, min: 0, max: 200, unit: '%' },
        { id: 'brushSizeJitter', type: 'slider', default: 0, min: 0, max: 100, unit: '%' },
        { id: 'brushAngleJitter', type: 'slider', default: 0, min: 0, max: 180, step: 1, unit: '°' },
        { id: 'brushOpacityJitter', type: 'slider', default: 0, min: 0, max: 100, unit: '%' },
        { id: 'brushPressureSize', type: 'switch', default: false, helpKey: 'options.help.brushPressureSize' },
      ],
    },
    {
      id: 'paintLayers',
      fields: [{ id: 'paintLayers', type: 'custom', component: 'paintLayers' }],
    },
  ],
}
