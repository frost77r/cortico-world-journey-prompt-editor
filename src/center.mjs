import { createModulePanel } from './module-panel.mjs';
import { createModuleTools, MODULE_TOOLS } from './module-tools.mjs';
import { PromptEditorStore } from './store.mjs';
import { JourneyPromptBridge } from './journey-bridge.mjs';
import { validateDocument } from './modules.mjs';

export const centerLabel = '生图提示词中心';
export { MODULE_TOOLS };
const libraryMethods = new Map([['list', 'list'], ['save', 'upsert']]);
const categories = new Set(['characters', 'outfits', 'scenes', 'props']);

export function createCenter(ctx) {
  const store = new PromptEditorStore(ctx.dataDir);
  const bridge = new JourneyPromptBridge({ botDir: ctx.botDir, getConfig: () => ctx.cfg, getSecret: name => ctx.secret(name) });
  const moduleOnly = document => validateDocument({ ...document, enabled: true, strategy: 'modules', model: '' });
  const modules = createModulePanel(store, bridge, { moduleOnly });
  return {
    id: 'journey-prompt-editor',
    async start() {},
    async stop() {},
    envPromptVars: () => null,
    tools: () => createModuleTools(modules),
    webUi: () => ({
      label: centerLabel,
      panels: [{ id: 'modules', title: '提示词模块' }, { id: 'reference-library', title: '参考库' }],
      async invoke(panel, method, [args = {}] = []) {
        if (panel === 'modules') {
          if (method === 'preview') {
            if (typeof args.cast !== 'boolean') throw new Error('请选择是否有人出镜。');
            const document = moduleOnly(args.document);
            if (args.world === 'life') {
              const data = await bridge.centerRequest('life', 'modulePreview', { document, cast: args.cast });
              if (!data.ok || !data.preview?.prompt) throw new Error(data.reason || '无法预览生活照。');
              return { ...data.preview, live: true, model: data.preview.backend?.model };
            }
            return bridge.centerRequest('journey', 'modulePreview', { document, cast: args.cast });
          }
          if (method === 'test') throw new Error('请在对应 World 发起生图。');
          return modules(method, args);
        }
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
