import { moduleSchema } from './schema.mjs';
export const RULE_TOOLS = [
  { name: 'journey_editor_modules_read', description: 'Read schema 2 draft, revision, rule scopes and pending review.',
    parameters: { type: 'object', properties: {}, additionalProperties: false },
    tags: ['read'], summary: { zh: '读取新版规则和待审阅草稿。', en: 'Read v2 rules and pending draft.' } },
  { name: 'journey_editor_modules_stage', description: 'Stage a complete module list for exactly one scope or model override. Human review and publishing are separate.',
    parameters: { type: 'object', required: ['revision','scope','modules'], additionalProperties: false,
      properties: { revision: { type: 'string' }, scope: { type: 'string' }, overrideId: { type: 'string' },
        modules: { type: 'array', maxItems: 256, items: moduleSchema } } },
    tags: ['write'], summary: { zh: '暂存指定范围的改动，交给主人审阅。', en: 'Stage scoped edits for review.' } },
];
export function ruleTools(service) {
  return RULE_TOOLS.map(({ summary, ...schema }, index) => ({
    ...structuredClone(schema),
    async handler(args) {
      try { return { text: JSON.stringify(await service(index ? 'stageModules' : 'readModules', args)) }; }
      catch (error) { return { failed: true, text: (error.code ? error.code + '：' : '') + error.message }; }
    },
  }));
}
