import { AI_PROVIDERS } from '@/ai/providers/registry'
import { key, lit, type OptionsDefinition } from '../options-types'
import { MODEL_NAMES } from '@shared/ai/model-names'
import { BAKE_DETAIL_SIZES } from '@/core/ai/baked-detail'

/** Every shape model except ForMax Shape Max 2, which has its own resolution and steps. */
const NOT_TRELLIS2 = AI_PROVIDERS.map((p) => p.id).filter((id) => id !== 'trellis2')

export const aiOptions: OptionsDefinition = {
  sections: [
    {
      id: 'aiModel',
      studio: 'model',
      fields: [
        {
          id: 'aiShapeModel',
          type: 'select',
          default: 'hunyuan3d',
          choices: AI_PROVIDERS.map((p) => ({ value: p.id, label: `${p.name} (${p.kind === 'local' ? 'local' : 'API'})`, disabled: !p.available, paid: p.kind === 'remote', multiview: p.capabilities.multiview })),
          helpKey: 'options.help.aiProvider',
        },
        { id: 'manageModels', type: 'button', command: 'ai.models', variant: 'outline' },
        // FlashVDM (ADR 0043): turbo weights + fast decoder, 5 steps (Steps is ignored while it is on).
        { id: 'fastShape', type: 'switch', default: true, helpKey: 'options.help.fastShape', showIf: { field: 'aiShapeModel', is: ['hunyuan3d'] } },
        { id: 'steps', type: 'number', default: 30, min: 1, max: 100, showIf: { field: 'aiShapeModel', is: NOT_TRELLIS2 } },
        { id: 'guidance', type: 'number', default: 5, min: 0, max: 20, step: 0.5, helpKey: 'options.help.guidance', showIf: { field: 'aiShapeModel', is: NOT_TRELLIS2 } },
        { id: 'octree', type: 'select', default: '384', choices: [lit('256'), lit('384'), lit('512')], showIf: { field: 'aiShapeModel', is: NOT_TRELLIS2 } },
        // ForMax Shape Max 2 (TRELLIS.2, ADR 0046): its own resolution and steps per sampler.
        { id: 'shapeResolution', type: 'select', default: '1024', choices: [lit('512'), lit('1024'), lit('1536')], helpKey: 'options.help.shapeResolution', showIf: { field: 'aiShapeModel', is: ['trellis2'] } },
        { id: 'trellis2Steps', type: 'number', default: 12, min: 4, max: 50, helpKey: 'options.help.trellis2Steps', showIf: { field: 'aiShapeModel', is: ['trellis2'] } },
        { id: 'seed', type: 'number', default: 42, min: 0 },
        // B19.0.3: the same image with several settings, to compare models, steps and painters.
        { id: 'compareSettings', type: 'button', command: 'ai.compare', variant: 'outline' },
      ],
    },
    {
      // Who draws images (image studio, references for texturing): ADR 0034.
      id: 'aiImage',
      studio: 'image',
      fields: [
        {
          id: 'aiImageModel',
          type: 'select',
          default: 'auto',
          choices: [
            key('auto', 'options.choices.imageAuto'),
            lit('hunyuan-image-3', `${MODEL_NAMES['hunyuan-image-3'].alias} (local)`),
            lit('z-image-turbo', `${MODEL_NAMES['z-image-turbo'].alias} (local)`),
            lit('sdxl-image', `${MODEL_NAMES['sdxl-image'].alias} (local)`),
            lit('hunyuan3d-2mini', `${MODEL_NAMES['hunyuan3d-2mini'].alias} (local)`),
          ],
          helpKey: 'options.help.aiImageModel',
        },
        { id: 'imageSize', type: 'select', default: '1024', choices: [lit('768', '768 px'), lit('1024', '1024 px'), lit('1280', '1280 px')], helpKey: 'options.help.imageSize' },
        { id: 'manageModels', type: 'button', command: 'ai.models', variant: 'outline' },
      ],
    },
    {
      id: 'aiPrep',
      studio: 'model',
      fields: [
        { id: 'prepFrame', type: 'switch', default: true, helpKey: 'options.help.prepFrame' },
        { id: 'prepBackground', type: 'select', default: 'keep', choices: [key('keep', 'options.choices.prepKeep'), key('white', 'options.choices.prepWhite'), key('gray', 'options.choices.prepGray')], helpKey: 'options.help.prepBackground' },
      ],
    },
    {
      id: 'aiTexture',
      studio: 'model',
      fields: [
        { id: 'generateTexture', type: 'switch', default: false, helpKey: 'options.help.generateTexture' },
        { id: 'aiTextureModel', type: 'select', default: 'trellis2-texture', choices: [lit('hunyuan3d-2paint', `${MODEL_NAMES['hunyuan3d-2paint'].alias} (local)`), lit('trellis2-texture', `${MODEL_NAMES['trellis2-texture'].alias} (local)`), { ...lit('meshy', 'Meshy (API)'), paid: true }, { ...lit('tripo', 'Tripo (API)'), paid: true }], helpKey: 'options.help.aiTextureModel' },
        { id: 'atlasResolution', type: 'select', default: '1024', choices: [lit('1024', '1024 px'), lit('2048', '2048 px'), lit('4096', '4096 px')] },
        { id: 'trellisResolution', type: 'select', default: '512', choices: [lit('512', '512'), lit('1024', '1024')], helpKey: 'options.help.trellisResolution', showIf: { field: 'aiTextureModel', is: ['trellis2-texture'] } },
        { id: 'faceLimit', type: 'number', default: 40000, min: 0, step: 1000, helpKey: 'options.help.faceLimit' },
        // Only the local painter removes the lighting baked into the reference; cloud services do their own thing.
        { id: 'delight', type: 'switch', default: true, helpKey: 'options.help.delight', showIf: { field: 'aiTextureModel', is: ['hunyuan3d-2paint'] } },
        { id: 'textureNewVersion', type: 'button', command: 'ai.texture', variant: 'primary', aiTask: 'texture' },
      ],
    },
    {
      id: 'postprocess',
      studio: 'model',
      collapsed: true,
      fields: [
        { id: 'removeBackground', type: 'switch', default: true },
        { id: 'autoDecimate', type: 'switch', default: false },
        { id: 'targetTriangles', type: 'number', default: 20000, min: 100, step: 1000 },
        { id: 'bakeDetail', type: 'switch', default: false, helpKey: 'options.help.bakeDetail' },
        { id: 'bakeDetailSize', type: 'select', default: '1024', choices: BAKE_DETAIL_SIZES.map((s) => lit(s, `${s} px`)), helpKey: 'options.help.bakeDetailSize' },
        { id: 'autoHardSurface', type: 'switch', default: false, helpKey: 'options.help.autoHardSurface' },
        { id: 'hardSurfaceAngle', type: 'number', default: 12, min: 2, max: 30, step: 1, helpKey: 'options.help.hardSurfaceAngle' },
        { id: 'hardSurfaceNow', type: 'button', command: 'ai.hardSurface', variant: 'outline' },
        { id: 'autoSeparate', type: 'switch', default: false, helpKey: 'options.help.autoSeparate' },
        { id: 'separateNow', type: 'button', command: 'modeling.separate', variant: 'outline' },
      ],
    },
  ],
}
