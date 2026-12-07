import { key, type OptionsDefinition } from '../options-types'

export const riggingOptions: OptionsDefinition = {
  sections: [
    {
      id: 'boneSettings',
      fields: [{ id: 'bone', type: 'custom', component: 'bone' }],
    },
    {
      id: 'skeletonSettings',
      fields: [
        { id: 'rigType', type: 'select', default: 'humanoid', choices: [key('humanoid', 'options.choices.humanoid'), key('quadruped', 'options.choices.quadruped'), key('custom', 'options.choices.custom')] },
        { id: 'boneSymmetry', type: 'switch', default: true },
        { id: 'fingerBones', type: 'switch', default: true },
        // Names game engines recognise on import (Unity Humanoid auto-maps the Mixamo ones).
        { id: 'boneNaming', type: 'select', default: 'formax', choices: [key('formax', 'options.choices.namingFormax'), key('mixamo', 'options.choices.namingMixamo'), key('unreal', 'options.choices.namingUnreal')] },
        { id: 'generateRig', type: 'button', command: 'rigging.autoRig', variant: 'primary' },
      ],
    },
    {
      id: 'weightPainting',
      fields: [
        { id: 'weightPaintInfo', type: 'custom', component: 'weightPaint' },
        { id: 'weightBrush', type: 'select', default: 'add', choices: [key('add', 'options.choices.weightAdd'), key('subtract', 'options.choices.weightSubtract'), key('smooth', 'options.choices.weightSmooth')] },
        { id: 'weightRadius', type: 'slider', default: 40, min: 5, max: 200, step: 1 },
        { id: 'weightStrength', type: 'slider', default: 0.3, min: 0.01, max: 1, step: 0.01 },
        { id: 'weightHardness', type: 'slider', default: 0.3, min: 0, max: 0.95, step: 0.05 },
      ],
    },
    {
      id: 'weights',
      fields: [
        // Distance-based weights for now; heat diffusion and AI weights are shown as pending.
        { id: 'weightMethod', type: 'select', default: 'envelope', choices: [key('envelope', 'options.choices.envelope'), { ...key('heat', 'options.choices.heat'), disabled: true }, { ...key('ai', 'options.choices.aiWeights'), disabled: true }] },
        { id: 'weightSmooth', type: 'slider', default: 0.3, min: 0, max: 1, step: 0.05 },
        { id: 'bindSkinButton', type: 'button', command: 'rigging.bindSkin', variant: 'primary' },
      ],
    },
    {
      id: 'ikSettings',
      fields: [
        { id: 'ikChain', type: 'number', default: 2, min: 1, max: 10 },
        { id: 'ikKeepBend', type: 'switch', default: true, helpKey: 'options.help.ikKeepBend' },
        { id: 'ikMaxAngle', type: 'number', default: 0, min: 0, max: 180, step: 5, unit: '°', helpKey: 'options.help.ikMaxAngle' },
        { id: 'ikHint', type: 'note' },
      ],
    },
  ],
}
