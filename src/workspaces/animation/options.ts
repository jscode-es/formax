import { key, lit, type OptionsDefinition } from '../options-types'

export const animationOptions: OptionsDefinition = {
  sections: [
    {
      id: 'keyframes',
      fields: [
        { id: 'interpolation', type: 'select', default: 'bezier', choices: [key('bezier', 'options.choices.bezier'), key('linear', 'options.choices.linear'), key('constant', 'options.choices.constant')] },
        { id: 'easing', type: 'select', default: 'auto', choices: [key('auto', 'options.choices.auto'), key('easeIn', 'options.choices.easeIn'), key('easeOut', 'options.choices.easeOut'), key('easeInOut', 'options.choices.easeInOut')] },
      ],
    },
    {
      id: 'aiAnimationSettings',
      fields: [
        { id: 'motionStyle', type: 'select', default: 'walk', choices: ['walk', 'run', 'idle', 'jump', 'dance'].map((m) => key(m, `options.choices.${m}`)) },
        { id: 'durationSeconds', type: 'number', default: 2, min: 0.5, max: 30, step: 0.5, unit: 's' },
        { id: 'loopable', type: 'switch', default: true },
        { id: 'generateAnimation', type: 'button', command: 'animation.aiAnimation', variant: 'primary' },
      ],
    },
    {
      id: 'sceneTime',
      collapsed: true,
      fields: [{ id: 'timeUnit', type: 'select', default: 'frames', choices: [key('frames', 'options.choices.frames'), lit('seconds', 's')] }],
    },
  ],
}
