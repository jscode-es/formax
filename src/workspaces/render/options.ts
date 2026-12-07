import { key, type OptionsDefinition } from '../options-types'

export const renderOptions: OptionsDefinition = {
  sections: [
    {
      id: 'renderEngine',
      fields: [
        { id: 'engine', type: 'select', default: 'raster', choices: [key('raster', 'options.choices.raster'), key('pathtracing', 'options.choices.pathtracing')] },
        { id: 'samples', type: 'number', default: 8, min: 1, max: 4096, helpKey: 'options.help.renderSamples' },
        { id: 'resolutionWidth', type: 'number', default: 1920, min: 16, unit: 'px' },
        { id: 'resolutionHeight', type: 'number', default: 1080, min: 16, unit: 'px' },
      ],
    },
    {
      id: 'environment',
      fields: [
        { id: 'environmentMap', type: 'custom', component: 'environment' },
        { id: 'environmentLight', type: 'switch', default: true, helpKey: 'options.help.environmentLight' },
        { id: 'environmentIntensity', type: 'slider', default: 0.6, min: 0, max: 3, step: 0.05 },
        { id: 'environmentRotation', type: 'slider', default: 0, min: -180, max: 180, step: 1, unit: '°' },
        { id: 'background', type: 'select', default: 'hdri', choices: [key('hdri', 'options.choices.hdri'), key('color', 'options.choices.solidColor'), key('transparent', 'options.choices.transparent')] },
        { id: 'backgroundColor', type: 'color', default: '#202228' },
        { id: 'exposure', type: 'slider', default: 0, min: -5, max: 5, step: 0.1, unit: 'EV' },
        { id: 'shadows', type: 'switch', default: true },
      ],
    },
    {
      id: 'lightCamera',
      fields: [{ id: 'lightCamera', type: 'custom', component: 'lightCamera' }],
    },
    {
      id: 'renderOutput',
      fields: [
        { id: 'renderImageButton', type: 'button', command: 'render.renderImage', variant: 'primary' },
        { id: 'renderTurntableButton', type: 'button', command: 'render.renderTurntable', variant: 'outline' },
        { id: 'spriteSize', type: 'number', default: 256, min: 16, max: 2048, unit: 'px', helpKey: 'options.help.spriteSize' },
        { id: 'spriteStep', type: 'number', default: 1, min: 1, max: 60 },
        { id: 'spriteColumns', type: 'number', default: 0, min: 0, max: 64 },
        { id: 'spritePadding', type: 'number', default: 2, min: 0, max: 64, unit: 'px' },
        { id: 'spriteTrim', type: 'switch', default: false },
        { id: 'spritePowerOfTwo', type: 'switch', default: false },
        { id: 'renderSpriteSheetButton', type: 'button', command: 'render.renderSpriteSheet', variant: 'outline' },
      ],
    },
  ],
}
