import { key, type OptionsDefinition } from '../options-types'

export const renderOptions: OptionsDefinition = {
  sections: [
    {
      id: 'renderEngine',
      fields: [
        { id: 'engine', type: 'select', default: 'raster', choices: [key('raster', 'options.choices.raster'), key('pathtracing', 'options.choices.pathtracing')] },
        { id: 'samples', type: 'number', default: 128, min: 1, max: 4096 },
        { id: 'resolutionWidth', type: 'number', default: 1920, min: 16, unit: 'px' },
        { id: 'resolutionHeight', type: 'number', default: 1080, min: 16, unit: 'px' },
      ],
    },
    {
      id: 'environment',
      fields: [
        { id: 'background', type: 'select', default: 'hdri', choices: [key('hdri', 'options.choices.hdri'), key('color', 'options.choices.solidColor'), key('transparent', 'options.choices.transparent')] },
        { id: 'exposure', type: 'slider', default: 0, min: -5, max: 5, step: 0.1, unit: 'EV' },
        { id: 'shadows', type: 'switch', default: true },
        { id: 'bloom', type: 'switch', default: false },
      ],
    },
  ],
}
