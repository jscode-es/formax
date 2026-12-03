import type { OptionsDefinition } from '../options-types'

export const retopologyOptions: OptionsDefinition = {
  sections: [
    {
      id: 'remeshSettings',
      fields: [
        { id: 'targetFaces', type: 'number', default: 5000, min: 100, step: 500 },
        { id: 'adaptiveDensity', type: 'slider', default: 0.5, min: 0, max: 1, step: 0.05, helpKey: 'options.help.adaptive' },
        { id: 'preserveHardEdges', type: 'switch', default: true },
        { id: 'useSymmetry', type: 'switch', default: false },
        { id: 'applyRetopo', type: 'button', command: 'retopology.apply', variant: 'primary' },
      ],
    },
    {
      id: 'manualSettings',
      fields: [
        { id: 'snapOffset', type: 'number', default: 0.001, min: 0, step: 0.001, unit: 'm' },
        { id: 'xray', type: 'switch', default: true },
      ],
    },
  ],
}
