import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DEFAULT_AUTO_SWITCH,
  DEFAULT_MAX_SNAPSHOTS,
  WORLD_ID,
  WORLD_LABEL_EN,
  WORLD_LABEL_ZH,
} from './src/constants.mjs';
import { JourneyPromptBridge } from './src/journey-bridge.mjs';
import { PromptEditorStore, clampMaxSnapshots } from './src/store.mjs';
import { TOOL_DESCRIPTIONS, createPromptEditorService, createPromptTools } from './src/tools.mjs';
import { createModuleTools } from './src/module-tools.mjs';
import { RULE_TOOLS } from './src/v2/tools.mjs';
import { createModulePanel } from './src/module-panel.mjs';
import { ModelAutoSwitcher } from './src/watcher.mjs';
import { centerLabel, createCenter } from './src/center.mjs';

const PACKAGE_DIR = dirname(fileURLToPath(import.meta.url));
const ENV_PROMPT_FILE = join(PACKAGE_DIR, 'ENV_PROMPT.md');

function buildConfigGroups(language) {
  const isZh = language === 'zh';
  return [
    {
      id: `${WORLD_ID}.settings`,
      owner: `world:${WORLD_ID}`,
      schema: {
        type: 'object',
        title: isZh ? '提示词管理设置' : 'Prompt Editor Settings',
        description: isZh
          ? '管理旧三项提示词的模型自动切换。'
          : 'Control automatic switching of legacy prompts by model.',
        properties: {
          [`worlds.${WORLD_ID}.autoSwitchByModel`]: {
            type: 'boolean',
            title: isZh ? '切换生图模型时自动套用对应提示词方案' : 'Auto-switch prompts when image model changes',
            description: isZh
              ? '开启后，当你在『大肥鱼环游世界』切换生图模型（如从 Kolors 切到千问、豆包或 ComfyUI）时，自动热更新对应模型的提示词方案并先备份旧值。'
              : 'Automatically apply the matching prompt profile (with automatic backup) whenever Journey switches image models.',
            default: DEFAULT_AUTO_SWITCH,
            'x-hot': true,
          },
        },
      },
    },
  ];
}

export function createJourneyPromptEditorWorld(ctx, options = {}) {
  const cfg = ctx?.cfg ?? {
    enabled: false,
    autoSwitchByModel: DEFAULT_AUTO_SWITCH,
    maxSnapshots: DEFAULT_MAX_SNAPSHOTS,
    webUrl: '',
  };
  const botDir = ctx?.botDir ?? process.cwd();
  const dataDir = ctx?.dataDir ?? join(botDir, 'data');

  const store = new PromptEditorStore(dataDir, () => clampMaxSnapshots(cfg.maxSnapshots));
  const bridge = new JourneyPromptBridge({
    botDir,
    getConfig: () => cfg,
    getSecret: (name) => (typeof ctx?.secret === 'function' ? ctx.secret(name) : ''),
    fetchImpl: options.fetchImpl ?? globalThis.fetch,
    timeoutMs: options.timeoutMs,
  });

  const service = createPromptEditorService({
    bridge,
    store,
    getConfig: () => cfg,
    onAfterWrite: (backend) => {
      if (!backend?.signature) return;
      const prev = store.loadSyncState();
      store.saveSyncState({
        lastSeenSignature: backend.signature,
        lastSeenLabel: backend.displayLabel,
        lastAutoSwitch: prev.lastAutoSwitch,
      });
    },
  });

  const autoSwitcher = new ModelAutoSwitcher({
    bridge,
    store,
    isEnabled: () => cfg.autoSwitchByModel !== false,
    debounceMs: options.watchDebounceMs,
    pollIntervalMs: options.watchPollIntervalMs,
  });

  const modules = createModulePanel(store, bridge);
  const tools = [...createPromptTools({ service }), ...createModuleTools(modules)];

  async function panelInvoke(panel, method, args = []) {
    const first = Array.isArray(args) ? args[0] : undefined;
    if (panel === 'modules') return modules(method, first ?? {});
    if (panel === 'profiles') {
      if (method === 'overview') {
        const [state, listed] = await Promise.all([
          service.readState(),
          service.listProfiles({}),
        ]);
        return { state, profiles: listed.profiles };
      }
      if (method === 'profileDetail') return service.listProfiles(first ?? {});
      if (method === 'saveProfile') return service.saveProfile(first ?? {});
      if (method === 'applyProfile') return service.applyProfile(first ?? {});
      if (method === 'deleteProfile') return service.deleteProfile(first ?? {});
      throw new Error(`面板 profiles 不支持方法：${method}`);
    }
    if (panel === 'history') {
      if (method === 'historyList') return service.readHistory(first ?? {});
      if (method === 'historyDetail') return service.readHistory(first ?? {});
      if (method === 'rollback') return service.rollbackPrompt(first ?? {});
      throw new Error(`面板 history 不支持方法：${method}`);
    }
    throw new Error(`未知面板：${panel}`);
  }

  return {
    id: WORLD_ID,
    autoSwitcher,
    async start() {
      autoSwitcher.start();
    },
    async stop() {
      autoSwitcher.stop();
    },
    tools: () => tools,
    envPromptVars: () => ({}),
    webUi: (language = 'zh') => {
      const isZh = language === 'zh';
      return {
        label: isZh ? WORLD_LABEL_ZH : WORLD_LABEL_EN,
        panels: [
          { id: 'modules', title: isZh ? '提示词模块' : 'Prompt modules' },
          { id: 'profiles', title: isZh ? '模型方案' : 'Model profiles' },
          { id: 'history', title: isZh ? '变更记录' : 'History' },
        ],
        invoke: (panel, method, args) => panelInvoke(panel, method, args),
        config: buildConfigGroups(language),
        promptDocs: [
          {
            key: `worlds.${WORLD_ID}.envPrompt`,
            title: isZh ? '生图提示词工具使用说明' : 'Journey Prompt Editor Instructions',
            description: isZh
              ? '告诉伴侣如何读取、预览对比、保存、回滚以及按不同生图模型管理『大肥鱼环游世界』的三项生图提示词。'
              : 'Guides the companion on reading, previewing, saving, rolling back, and managing per-model Journey image prompts.',
            path: ENV_PROMPT_FILE,
            role: 'envPrompt',
            vars: [],
          },
        ],
        storage: [
          {
            key: `${WORLD_ID}.profiles`,
            label: isZh ? '多模型提示词方案' : 'Model prompt profiles',
            kind: 'disk',
            location: store.profilesPath,
            danger: true,
            note: isZh
              ? '清除后所有为不同生图模型保存的提示词方案都会被删除，不会改动当前已生效的提示词。'
              : 'Deletes all saved per-model prompt profiles without changing currently active prompts.',
            stat: () => store.profilesStatText(),
            clear: () => {
              const removed = store.clearProfiles();
              return isZh ? `已清除 ${removed} 套模型提示词方案。` : `Cleared ${removed} prompt profile(s).`;
            },
          },
          {
            key: `${WORLD_ID}.history`,
            label: isZh ? '提示词与模型方案记录' : 'Prompt and profile history',
            kind: 'disk',
            location: store.storeDir,
            danger: true,
            note: isZh
              ? '清除 Journey 的回滚快照与模型方案的前后对比记录。'
              : 'Clears Journey rollback snapshots and model-profile comparisons.',
            stat: () => store.historyStatText(),
            clear: () => {
              const removed = store.clearHistory();
              return isZh ? `已清除 ${removed} 条提示词备份历史。` : `Cleared ${removed} backup snapshot(s).`;
            },
          },
          {
            key: `${WORLD_ID}.draft`,
            label: isZh ? '未保存的提示词草稿' : 'Staged prompt draft',
            kind: 'disk',
            location: store.draftPath,
            note: isZh
              ? '清除暂存的未保存修改，不会影响当前已生效的生图提示词。'
              : 'Clears any staged unsaved prompt draft without affecting active settings.',
            stat: () => store.draftStatText(),
            clear: () => {
              const cleared = store.clearDraft();
              return cleared
                ? (isZh ? '已清除待保存草稿。' : 'Cleared staged draft.')
                : (isZh ? '当前没有待保存草稿。' : 'No staged draft to clear.');
            },
          },
        ],
      };
    },
  };
}

const definition = {
  id: WORLD_ID,
  label: centerLabel,
  defaults: () => ({
    enabled: false,
    autoSwitchByModel: DEFAULT_AUTO_SWITCH,
    maxSnapshots: DEFAULT_MAX_SNAPSHOTS,
    webUrl: '',
  }),
  describe: {
    tools: RULE_TOOLS,
    events: [],
  },
  create: createCenter,
};

export default definition;
