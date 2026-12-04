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
        { id: 'paintChannel', type: 'select', default: 'albedo', choices: ['albedo', 'roughness', 'metallic', 'normal', 'height', 'emission'].map((c) => key(c, `options.choices.${c}`)) },
        { id: 'brushSize', type: 'slider', default: 30, min: 1, max: 500, unit: 'px' },
        { id: 'opacity', type: 'slider', default: 100, min: 0, max: 100, unit: '%' },
        { id: 'paintColor', type: 'color', default: '#8b8fff' },
      ],
    },
  ],
}
