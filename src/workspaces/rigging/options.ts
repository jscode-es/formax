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
        { id: 'generateRig', type: 'button', command: 'rigging.autoRig', variant: 'primary' },
      ],
    },
    {
      id: 'weights',
      fields: [
        { id: 'weightMethod', type: 'select', default: 'heat', choices: [key('heat', 'options.choices.heat'), key('envelope', 'options.choices.envelope'), key('ai', 'options.choices.aiWeights')] },
        { id: 'weightSmooth', type: 'slider', default: 0.3, min: 0, max: 1, step: 0.05 },
        { id: 'ikChain', type: 'number', default: 2, min: 1, max: 10 },
      ],
    },
  ],
}
