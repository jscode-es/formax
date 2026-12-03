import { key, type OptionsDefinition } from '../options-types'

export const paintMaterialsOptions: OptionsDefinition = {
  sections: [
    {
      id: 'pbrMaterial',
      fields: [
        { id: 'baseColor', type: 'color', default: '#dedfe6' },
        { id: 'metallic', type: 'slider', default: 0, min: 0, max: 1, step: 0.01 },
        { id: 'roughness', type: 'slider', default: 0.6, min: 0, max: 1, step: 0.01 },
        { id: 'normalStrength', type: 'slider', default: 1, min: 0, max: 2, step: 0.05 },
        { id: 'emissionColor', type: 'color', default: '#1d1e23' },
        { id: 'emissionStrength', type: 'number', default: 0, min: 0, step: 0.1 },
      ],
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
