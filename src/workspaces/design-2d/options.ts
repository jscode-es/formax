import { key, type OptionsDefinition } from '../options-types'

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
        { id: 'shapeKind', type: 'select', default: 'rect', choices: [key('rect', 'options.choices.shapeRect'), key('ellipse', 'options.choices.shapeEllipse'), key('line', 'options.choices.shapeLine')] },
        { id: 'shapeFilled', type: 'switch', default: true },
        { id: 'fillTolerance', type: 'slider', default: 32, min: 0, max: 255 },
      ],
    },
    {
      id: 'layers2d',
      fields: [{ id: 'layers2d', type: 'custom', component: 'layers2d' }],
    },
    {
      id: 'canvasSettings',
      fields: [
        { id: 'canvasWidth', type: 'number', default: 1024, min: 1, unit: 'px' },
        { id: 'canvasHeight', type: 'number', default: 1024, min: 1, unit: 'px' },
        { id: 'transparentBg', type: 'switch', default: true },
        { id: 'canvasHint', type: 'note' },
        { id: 'exportCanvasPng', type: 'button', command: 'design-2d.exportPng', variant: 'outline' },
        { id: 'canvasAsTexture', type: 'button', command: 'design-2d.useAsTexture', variant: 'outline' },
      ],
    },
  ],
}
