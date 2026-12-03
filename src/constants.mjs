export const WORLD_ID = 'journey-prompt-editor';
export const WORLD_LABEL_ZH = '大肥鱼环游世界 · 生图提示词';
export const WORLD_LABEL_EN = 'Journey Image Prompt Editor';

export const TARGET_WORLD_ID = 'journey';
export const JOURNEY_RPC_PAGE = `world:${TARGET_WORLD_ID}`;
export const JOURNEY_RPC_PANEL = 'settings';

export const PROMPT_FIELDS = Object.freeze([
  'imageStyle',
  'imageCast',
  'imageStyleCast',
]);

export const FIELD_LABELS = Object.freeze({
  imageStyle: '默认画风 (imageStyle)',
  imageCast: '出镜角色描述 (imageCast)',
  imageStyleCast: '出镜专属画风 (imageStyleCast)',
});

export const RPC_FIELD_MAP = Object.freeze({
  imageStyle: 'style',
  imageCast: 'cast',
  imageStyleCast: 'styleCast',
});

export const IMAGE_PRESET_DEFAULTS = Object.freeze({
  doubao: Object.freeze({
    api: 'https://ark.cn-beijing.volces.com/api/v3',
    model: 'doubao-seedream-5-0-260128',
  }),
  openai: Object.freeze({
    api: 'https://api.openai.com/v1',
    model: 'gpt-image-1',
  }),
  qwen: Object.freeze({
    api: 'https://dashscope.aliyuncs.com',
    model: 'qwen-image-3.0-pro',
  }),
});

export const ALLOWED_PROTOCOLS = Object.freeze(['', 'openai', 'comfyui']);
export const ALLOWED_PRESETS = Object.freeze(['', 'custom', 'doubao', 'openai', 'qwen']);

export const DEFAULT_WEB_HOST = '127.0.0.1';
export const DEFAULT_WEB_PORT = 7777;
export const WEB_PORT_PROBE_COUNT = 5;
export const WEB_PASSWORD_SECRET = 'CORTICO_WEB_PASSWORD';
export const DEFAULT_RPC_TIMEOUT_MS = 3000;

export const DEFAULT_MAX_SNAPSHOTS = 30;
export const MIN_SNAPSHOTS = 5;
export const MAX_SNAPSHOTS_LIMIT = 200;

export const DEFAULT_AUTO_SWITCH = true;
export const WATCH_DEBOUNCE_MS = 600;
export const WATCH_POLL_INTERVAL_MS = 10_000;
