export const MODULE_TOOLS = [
  {
    name: 'journey_editor_modules_read',
    description: 'Read Journey active prompt modules, their allowed configuration and any pending module draft. Use before editing.',
    parameters: { type: 'object', properties: {}, additionalProperties: false },
    tags: ['read'], summary: { zh: '读取模块和待审阅草稿。', en: 'Read prompt modules and pending draft.' },
  },
  {
    name: 'journey_editor_modules_stage',
    description: 'Stage changes to prompt modules for the owner to review and save in Coopanion. Pass the revision from modules_read. Existing modules accept partial changes. A new module requires all editable fields. A complete order list can reorder the draft. Changes only affect the pending draft.',
    parameters: {
      type: 'object', required: ['revision'], additionalProperties: false,
      properties: {
        revision: { type: 'string' },
        changes: { type: 'array', items: { type: 'object', required: ['id'], additionalProperties: false, properties: {
          id: { type: 'string' }, name: { type: 'string' }, prompt: { type: 'string' },
          category: { type: 'string', enum: ['identity', 'variation', 'presentation', 'quality'] },
          scope: { type: 'string', enum: ['all', 'character', 'landscape'] },
          mode: { type: 'string', enum: ['fixed', 'scene', 'random', 'disabled'] },
          enabled: { type: 'boolean' }, priority: { type: 'integer' },
          candidates: { type: 'array', items: { type: 'string' } },
        } } },
        remove: { type: 'array', items: { type: 'string' } },
        order: { type: 'array', items: { type: 'string' } },
      },
    },
    tags: ['write'], summary: { zh: '暂存模块改动，交给主人审阅。', en: 'Stage module changes for owner review.' },
  },
];

export function createModuleTools(panel) {
  return MODULE_TOOLS.map(({ summary, ...schema }, index) => ({
    ...structuredClone(schema),
    async handler(args) {
      try {
        const result = await panel(index === 0 ? 'readModules' : 'stageModules', args ?? {});
        return { text: JSON.stringify(result) };
      } catch (error) {
        return { failed: true, text: error.message };
      }
    },
  }));
}
