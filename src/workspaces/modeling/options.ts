import { key, type OptionsDefinition } from '../options-types'

export const modelingOptions: OptionsDefinition = {
  sections: [
    {
      id: 'objectTransform',
      fields: [
        { id: 'location', type: 'vector3', default: [0, 0, 0], step: 0.1, unit: 'm', bind: 'position' },
        { id: 'rotation', type: 'vector3', default: [0, 0, 0], step: 1, unit: '°', bind: 'rotation' },
        { id: 'scaleVec', type: 'vector3', default: [1, 1, 1], step: 0.1, bind: 'scale' },
        { id: 'dimensions', type: 'vector3', default: [1, 1, 1], step: 0.1, unit: 'm', bind: 'dimensions' },
      ],
    },
    {
      id: 'pointCloud',
      collapsed: true,
      fields: [{ id: 'pointCloudSettings', type: 'custom', component: 'pointCloud' }],
    },
    {
      id: 'meshEditSettings',
      fields: [
        { id: 'extrudeDistance', type: 'number', default: 0.25, step: 0.05, unit: 'm' },
        { id: 'insetAmount', type: 'slider', default: 0.2, min: 0.01, max: 0.9, step: 0.01 },
        { id: 'bevelWidth', type: 'number', default: 0.1, min: 0.001, step: 0.01, unit: 'm' },
      ],
    },
    {
      id: 'pivotSnap',
      fields: [
        { id: 'pivot', type: 'select', default: 'median', choices: [key('median', 'options.choices.median'), key('cursor', 'options.choices.cursor3d'), key('origin', 'options.choices.individualOrigins')] },
        { id: 'orientation', type: 'select', default: 'global', choices: [key('global', 'options.choices.global'), key('local', 'options.choices.local3d')] },
        { id: 'snap', type: 'switch', default: false },
        { id: 'snapIncrement', type: 'number', default: 0.25, min: 0.001, step: 0.05, unit: 'm' },
      ],
    },
    {
      id: 'modifiers',
      collapsed: true,
      fields: [{ id: 'modifierStack', type: 'custom', component: 'modifiers' }],
    },
  ],
}
