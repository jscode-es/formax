import type { OptionsDefinition } from '../options-types'

export const retopologyOptions: OptionsDefinition = {
  sections: [
    {
      id: 'decimateSettings',
      fields: [
        { id: 'decimateKeep', type: 'slider', default: 50, min: 1, max: 100, step: 1, unit: '%' },
        { id: 'preserveUv', type: 'switch', default: true },
        { id: 'lockBorder', type: 'switch', default: false, helpKey: 'options.help.lockBorder' },
        { id: 'decimateApply', type: 'button', command: 'retopology.decimate', variant: 'primary' },
        { id: 'lodLevels', type: 'number', default: 3, min: 1, max: 6, step: 1 },
        { id: 'lodStep', type: 'slider', default: 50, min: 10, max: 90, step: 5, unit: '%', helpKey: 'options.help.lodStep' },
        { id: 'lodApply', type: 'button', command: 'retopology.lods', variant: 'outline' },
      ],
    },
    {
      id: 'remeshSettings',
      fields: [
        { id: 'voxelSize', type: 'number', default: 0.01, min: 0.0005, step: 0.005, unit: 'm', helpKey: 'options.help.voxelSize' },
        { id: 'voxelRemeshApply', type: 'button', command: 'retopology.voxelRemesh', variant: 'outline' },
        { id: 'reconstructVoxel', type: 'number', default: 0, min: 0, step: 0.005, unit: 'm', helpKey: 'options.help.reconstructVoxel' },
        { id: 'reconstructApply', type: 'button', command: 'retopology.reconstruct', variant: 'outline' },
      ],
    },
    {
      id: 'quadRemeshSettings',
      fields: [
        { id: 'targetFaces', type: 'number', default: 5000, min: 100, step: 500 },
        { id: 'pureQuads', type: 'switch', default: false, helpKey: 'options.help.pureQuads' },
        { id: 'preserveHardEdges', type: 'switch', default: true },
        { id: 'quadSymmetryX', type: 'switch', default: false, helpKey: 'options.help.quadSymmetryX' },
        { id: 'applyRetopo', type: 'button', command: 'retopology.quadRemesh', variant: 'primary' },
        { id: 'quadRemeshNote', type: 'note' },
      ],
    },
    {
      id: 'compareSettings',
      fields: [{ id: 'compareReport', type: 'custom', component: 'compare' }],
    },
    {
      id: 'manualSettings',
      fields: [
        { id: 'retopoHint', type: 'note' },
        { id: 'snapOffset', type: 'number', default: 0.001, min: 0, step: 0.001, unit: 'm' },
        { id: 'xray', type: 'switch', default: true },
        { id: 'retopoSymmetry', type: 'switch', default: false },
      ],
    },
  ],
}
