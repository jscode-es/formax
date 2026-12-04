import { key, lit, type OptionsDefinition } from '../options-types'

export const print3dOptions: OptionsDefinition = {
  sections: [
    {
      id: 'printer',
      fields: [
        { id: 'printerProfile', type: 'select', default: 'generic-fdm', choices: [key('generic-fdm', 'options.choices.genericFdm'), key('generic-resin', 'options.choices.genericResin')] },
        { id: 'units', type: 'select', default: 'mm', choices: [lit('mm'), lit('cm'), lit('in')] },
        { id: 'layerHeight', type: 'select', default: '0.2', choices: [lit('0.1', '0.1 mm'), lit('0.2', '0.2 mm'), lit('0.3', '0.3 mm')] },
      ],
    },
    {
      id: 'printChecks',
      fields: [
        { id: 'minThickness', type: 'number', default: 0.8, min: 0, step: 0.1, unit: 'mm' },
        { id: 'overhangAngle', type: 'slider', default: 45, min: 0, max: 90, unit: '°' },
        { id: 'targetSize', type: 'vector3', default: [100, 100, 100], step: 1, unit: 'mm' },
        { id: 'hollowThickness', type: 'number', default: 2, min: 0.4, step: 0.2, unit: 'mm', helpKey: 'options.help.hollow' },
        { id: 'runChecks', type: 'button', command: 'print-3d.runChecks', variant: 'primary' },
        { id: 'meshReport', type: 'custom', component: 'meshReport' },
      ],
    },
  ],
}
