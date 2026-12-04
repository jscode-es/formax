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
        { id: 'canvasAsTexture', type: 'button', command: 'design-2d.useAsTexture', variant: 'outline' },
      ],
    },
    {
      id: 'imageExport',
      fields: [
        { id: 'exportFormat', type: 'select', default: 'png', choices: [key('png', 'options.choices.formatPng'), key('jpeg', 'options.choices.formatJpeg'), key('webp', 'options.choices.formatWebp')] },
        { id: 'exportScale', type: 'select', default: '1', choices: [key('0.25', 'options.choices.scale25'), key('0.5', 'options.choices.scale50'), key('1', 'options.choices.scale100'), key('2', 'options.choices.scale200'), key('4', 'options.choices.scale400')] },
        { id: 'exportCanvasPng', type: 'button', command: 'design-2d.exportPng', variant: 'outline' },
      ],
    },
    {
      id: 'spriteSheet',
      fields: [
        { id: 'spriteSource', type: 'select', default: 'layers', choices: [key('layers', 'options.choices.spriteLayers'), key('canvases', 'options.choices.spriteCanvases')] },
        { id: 'spriteColumns', type: 'number', default: 0, min: 0, max: 64 },
        { id: 'spritePadding', type: 'number', default: 2, min: 0, max: 64, unit: 'px' },
        { id: 'spriteTrim', type: 'switch', default: false },
        { id: 'spritePowerOfTwo', type: 'switch', default: false },
        { id: 'spriteFps', type: 'number', default: 12, min: 1, max: 120 },
        { id: 'spriteHint', type: 'note' },
        { id: 'exportSpriteSheet', type: 'button', command: 'design-2d.spriteSheet', variant: 'primary' },
      ],
    },
  ],
}
