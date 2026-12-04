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
        { id: 'paintChannel', type: 'select', default: 'albedo', choices: ['albedo', 'roughness', 'metallic', 'emission'].map((c) => key(c, `options.choices.${c}`)) },
        { id: 'paintColor', type: 'color', default: '#8b8fff' },
        // Roughness / metallic are painted as a value (0 = smooth / dielectric).
        { id: 'paintValue', type: 'slider', default: 0.5, min: 0, max: 1, step: 0.01 },
        { id: 'brushSize', type: 'slider', default: 30, min: 1, max: 500, unit: 'px' },
        { id: 'brushHardness', type: 'slider', default: 0.5, min: 0, max: 1, step: 0.05 },
        { id: 'opacity', type: 'slider', default: 100, min: 0, max: 100, unit: '%' },
        { id: 'paintResolution', type: 'select', default: '2048', choices: ['1024', '2048', '4096'].map((v) => ({ value: v, label: `${v} × ${v} px` })), helpKey: 'options.help.paintResolution' },
        { id: 'paintHint', type: 'note' },
      ],
    },
    {
      id: 'paintLayers',
      fields: [{ id: 'paintLayers', type: 'custom', component: 'paintLayers' }],
    },
  ],
}
