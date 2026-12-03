import type { OptionsDefinition } from '../options-types'

export const design2dOptions: OptionsDefinition = {
  sections: [
    {
      id: 'brushSettings',
      fields: [
        { id: 'brushSize', type: 'slider', default: 12, min: 1, max: 500, unit: 'px' },
        { id: 'opacity', type: 'slider', default: 100, min: 0, max: 100, unit: '%' },
        { id: 'hardness', type: 'slider', default: 80, min: 0, max: 100, unit: '%' },
        { id: 'primaryColor', type: 'color', default: '#8b8fff' },
        { id: 'secondaryColor', type: 'color', default: '#e6e7eb' },
      ],
    },
    {
      id: 'canvasSettings',
      fields: [
        { id: 'canvasWidth', type: 'number', default: 1024, min: 1, unit: 'px' },
        { id: 'canvasHeight', type: 'number', default: 1024, min: 1, unit: 'px' },
        { id: 'transparentBg', type: 'switch', default: true },
        { id: 'pixelGrid', type: 'switch', default: false },
      ],
    },
  ],
}
