import { key, type OptionsDefinition } from '../options-types'

export const sculptOptions: OptionsDefinition = {
  sections: [
    {
      id: 'brushSettings',
      fields: [
        { id: 'radius', type: 'slider', default: 50, min: 1, max: 500, unit: 'px' },
        { id: 'strength', type: 'slider', default: 0.5, min: 0, max: 1, step: 0.01 },
        { id: 'falloff', type: 'slider', default: 0.5, min: 0, max: 1, step: 0.01 },
        { id: 'frontFacesOnly', type: 'switch', default: true },
        { id: 'paintColor', type: 'color', default: '#c8553d' },
        { id: 'brushAlpha', type: 'select', default: 'none', choices: [key('none', 'options.choices.alphaNone'), key('noise', 'options.choices.alphaNoise'), key('dots', 'options.choices.alphaDots'), key('stripes', 'options.choices.alphaStripes'), key('square', 'options.choices.alphaSquare'), key('crosshatch', 'options.choices.alphaCrosshatch'), key('custom', 'options.choices.alphaCustom')] },
        { id: 'loadAlpha', type: 'button', command: 'sculpt.loadAlpha', variant: 'outline' },
      ],
    },
    {
      id: 'symmetry',
      fields: [
        { id: 'symmetryX', type: 'switch', default: true },
        { id: 'symmetryY', type: 'switch', default: false },
        { id: 'symmetryZ', type: 'switch', default: false },
      ],
    },
    {
      id: 'polygroups',
      fields: [
        { id: 'polygroupMode', type: 'select', default: 'angle', choices: [key('angle', 'options.choices.polygroupAngle'), key('parts', 'options.choices.polygroupParts')] },
        { id: 'polygroupAngle', type: 'slider', default: 30, min: 1, max: 90, unit: '°' },
        { id: 'makePolygroups', type: 'button', command: 'sculpt.polygroupsMake', variant: 'outline' },
        { id: 'showPolygroups', type: 'switch', default: true },
        { id: 'polygroupLock', type: 'switch', default: false, helpKey: 'options.help.polygroupLock' },
        { id: 'maskPolygroup', type: 'button', command: 'sculpt.maskPolygroup', variant: 'outline', helpKey: 'options.help.maskPolygroup' },
        { id: 'clearPolygroups', type: 'button', command: 'sculpt.polygroupsClear', variant: 'outline' },
      ],
    },
    {
      id: 'dynamicTopology',
      fields: [
        { id: 'dyntopo', type: 'switch', default: false, helpKey: 'options.help.dyntopo' },
        { id: 'detailSize', type: 'slider', default: 12, min: 1, max: 40, unit: 'px' },
        { id: 'voxelSize', type: 'number', default: 0.02, min: 0.001, step: 0.005, unit: 'm' },
      ],
    },
  ],
}
