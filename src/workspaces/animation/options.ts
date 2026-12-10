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
        { id: 'motionPrompt', type: 'text', default: '', placeholder: 'options.placeholders.motionPrompt' },
        { id: 'motionStyle', type: 'select', default: 'walk', choices: ['walk', 'run', 'idle', 'jump', 'wave', 'dance', 'nod', 'shake'].map((m) => key(m, `options.choices.${m}`)) },
        { id: 'durationSeconds', type: 'number', default: 2, min: 0.5, max: 30, step: 0.5, unit: 's' },
        { id: 'motionSpeed', type: 'slider', default: 1, min: 0.25, max: 2, step: 0.05 },
        { id: 'motionNote', type: 'note' },
        { id: 'generateAnimation', type: 'button', command: 'animation.aiAnimation', variant: 'primary' },
        // Motion from text with ForMax Motion Text (HY-Motion, ADR 0045): the same description and duration.
        { id: 'textMotionButton', type: 'button', command: 'animation.textMotion', variant: 'outline', helpKey: 'options.help.textMotionButton' },
      ],
    },
    {
      id: 'mocap',
      fields: [
        { id: 'mocapToSelected', type: 'switch', default: true, helpKey: 'options.help.mocapToSelected' },
        { id: 'importMocapButton', type: 'button', command: 'animation.importMocap', variant: 'outline' },
        // Motion from video (B12.3, ADR 0040): ForMax Motion reads the actor's joints, applied to the selected armature.
        { id: 'videoMaxSeconds', type: 'number', default: 30, min: 1, max: 120, step: 1, unit: 's', helpKey: 'options.help.videoMaxSeconds' },
        { id: 'videoRootMotion', type: 'switch', default: true, helpKey: 'options.help.videoRootMotion' },
        { id: 'videoMotionButton', type: 'button', command: 'animation.videoMotion', variant: 'outline' },
      ],
    },
    {
      id: 'sceneTime',
      collapsed: true,
      fields: [{ id: 'timeUnit', type: 'select', default: 'frames', choices: [key('frames', 'options.choices.frames'), lit('seconds', 's')] }],
    },
  ],
}
