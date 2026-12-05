import { join } from 'node:path';
import { JourneyPromptBridge } from './journey-bridge.mjs';
import { createRuleService } from './v2/service.mjs';
import { ruleTools } from './v2/tools.mjs';

export const centerLabel = '生图提示词中心';
const libraryMethods = new Map([['list', 'list'], ['save', 'upsert']]);
const categories = new Set(['characters', 'outfits', 'scenes', 'props']);

export function createCenter(ctx) {
  const bridge = new JourneyPromptBridge({ botDir: ctx.botDir, getConfig: () => ctx.cfg, getSecret: name => ctx.secret(name) });
  const rules = createRuleService(join(ctx.dataDir, 'journey-prompt-editor'), bridge);
  return {
    id: 'journey-prompt-editor',
    async start() {},
    async stop() {},
    envPromptVars: () => null,
    tools: () => ruleTools(rules),
    webUi: () => ({
      label: centerLabel,
      panels: [{ id: 'modules', title: '规则工作台' }, { id: 'reference-library', title: '参考库' }],
      async invoke(panel, method, [args = {}] = []) {
        if (panel === 'modules') return rules(method, args);
        if (panel === 'reference-library' && libraryMethods.has(method)) {
          if (method === 'save' && (!categories.has(args.category) || typeof args.name !== 'string' || !args.name.trim())) {
            throw new Error('请填写有效的素材分类和名称。');
          }
          const data = await bridge.centerRequest('life', libraryMethods.get(method), args);
          return { entries: data.entries ?? [] };
        }
        throw new Error('未知的操作。');
      },
    }),
  };
}
