import { key, lit, type OptionsDefinition } from '../options-types'

export const exportOptions: OptionsDefinition = {
  sections: [
    {
      id: 'exportSettings',
      fields: [
        { id: 'exportProfile', type: 'select', default: 'unity', choices: [lit('unity', 'Unity'), lit('unreal', 'Unreal Engine'), lit('godot', 'Godot'), lit('web', 'Web'), key('print', 'options.choices.print3d')] },
        { id: 'exportFormat', type: 'select', default: 'glb', choices: ['glb', 'gltf', 'fbx', 'obj', 'stl', 'ply', '3mf', 'usd'].map((f) => lit(f, f.toUpperCase())) },
        { id: 'exportScale', type: 'number', default: 1, min: 0.001, step: 0.1 },
        { id: 'upAxis', type: 'select', default: 'y', choices: [lit('y', 'Y'), lit('z', 'Z')] },
      ],
    },
    {
      id: 'include',
      fields: [
        { id: 'includeTextures', type: 'switch', default: true },
        { id: 'includeAnimations', type: 'switch', default: true },
        { id: 'includeSkeleton', type: 'switch', default: true },
        { id: 'compressDraco', type: 'switch', default: false, helpKey: 'options.help.draco' },
        { id: 'exportNow', type: 'button', command: 'export.run', variant: 'primary' },
      ],
    },
  ],
}
