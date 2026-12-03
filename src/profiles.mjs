import {
  ALLOWED_PRESETS,
  ALLOWED_PROTOCOLS,
  IMAGE_PRESET_DEFAULTS,
} from './constants.mjs';
import { isPlainObject, readPromptFieldsFromObject } from './validation.mjs';

function cleanStr(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function basenameOf(filePath) {
  const s = cleanStr(filePath);
  if (!s) return '';
  const parts = s.split(/[\\/]/).filter(Boolean);
  return parts[parts.length - 1] ?? s;
}

/**
 * 解析当前『大肥鱼环游世界』生效的生图模型与后端标识。
 * 兼容 RPC imageSettings 返回结构与 config.json worlds.journey 原始结构。
 */
export function resolveImageBackend(raw) {
  const obj = isPlainObject(raw) ? raw : {};
  const rawProtocol = cleanStr(obj.protocol ?? obj.imageProtocol);
  const protocol = /^comfy/i.test(rawProtocol) ? 'comfyui' : 'openai';

  const rawPreset = cleanStr(obj.preset ?? obj.imagePreset).toLowerCase();
  const preset = ['doubao', 'openai', 'qwen', 'custom'].includes(rawPreset)
    ? rawPreset
    : 'custom';

  const presetInfo = (isPlainObject(obj.presets) && isPlainObject(obj.presets[preset]))
    ? obj.presets[preset]
    : (IMAGE_PRESET_DEFAULTS[preset] ?? null);

  const rawModel = cleanStr(obj.model ?? obj.imageModel);
  const model = protocol === 'comfyui' ? '' : rawModel;
  const api = cleanStr(obj.api ?? obj.imageApi) || cleanStr(presetInfo?.api);
  const workflow = cleanStr(obj.workflow ?? obj.imageWorkflow);
  const workflowName = basenameOf(workflow);

  const effectiveModel = protocol === 'comfyui'
    ? (workflowName || 'comfyui')
    : (model || cleanStr(presetInfo?.model));

  const signature = [
    protocol,
    protocol === 'comfyui' ? '' : preset,
    effectiveModel.toLowerCase(),
    protocol === 'comfyui' ? workflowName.toLowerCase() : '',
  ].join('|');

  let displayLabel;
  if (protocol === 'comfyui') {
    displayLabel = workflowName ? `ComfyUI (${workflowName})` : 'ComfyUI（未选 workflow）';
  } else if (effectiveModel) {
    displayLabel = preset !== 'custom'
      ? `${effectiveModel} (${preset})`
      : `${effectiveModel} (openai/custom)`;
  } else {
    displayLabel = preset !== 'custom' ? `${preset}（未填模型）` : '未配置生图模型';
  }

  return {
    protocol,
    preset: protocol === 'comfyui' ? 'custom' : preset,
    model,
    effectiveModel,
    api,
    workflow: workflowName,
    signature,
    displayLabel,
  };
}

export function slugifyProfileId(input, fallbackPrefix = 'profile') {
  const base = cleanStr(input)
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return base || `${fallbackPrefix}-${Date.now().toString(36).slice(-6)}`;
}

export function validateProfileId(id) {
  const cleaned = cleanStr(id);
  if (!cleaned) throw new TypeError('profileId 不能为空');
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/.test(cleaned)) {
    throw new TypeError('profileId 只能包含英文字母、数字、点、下划线和连字符，且以字母或数字开头（最多 64 字符）');
  }
  return cleaned;
}

export function normalizeMatchRule(raw) {
  const obj = isPlainObject(raw) ? raw : {};
  const protocol = cleanStr(obj.protocol).toLowerCase();
  if (!ALLOWED_PROTOCOLS.includes(protocol)) {
    throw new TypeError(`matchProtocol 只能是空字符串、openai 或 comfyui，收到：${protocol}`);
  }
  const preset = cleanStr(obj.preset).toLowerCase();
  if (!ALLOWED_PRESETS.includes(preset)) {
    throw new TypeError(`matchPreset 只能是空字符串、custom、doubao、openai 或 qwen，收到：${preset}`);
  }
  return {
    model: cleanStr(obj.model),
    preset,
    protocol,
    api: cleanStr(obj.api),
  };
}

export function hasMatchCriteria(match) {
  return Boolean(match.model || match.preset || match.protocol || match.api);
}

export function describeMatchRule(match) {
  const parts = [];
  if (match.model) parts.push(`模型=${match.model}`);
  if (match.preset) parts.push(`预设=${match.preset}`);
  if (match.protocol) parts.push(`协议=${match.protocol}`);
  if (match.api) parts.push(`接口包含=${match.api}`);
  return parts.length ? parts.join('，') : '仅手动切换（未绑定模型规则）';
}

function wildcardToRegExp(pattern) {
  const escaped = pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
  return new RegExp(`^${escaped}$`, 'i');
}

function matchModelPattern(pattern, backend) {
  const pat = cleanStr(pattern);
  if (!pat) return { matched: true, score: 0 };

  const targets = [backend.effectiveModel, backend.model, backend.workflow]
    .map((s) => cleanStr(s))
    .filter(Boolean);
  if (targets.length === 0) return { matched: false, score: 0 };

  const patLower = pat.toLowerCase();
  if (targets.some((t) => t.toLowerCase() === patLower)) {
    return { matched: true, score: 100 };
  }
  if (pat.includes('*')) {
    const re = wildcardToRegExp(pat);
    if (targets.some((t) => re.test(t))) {
      return { matched: true, score: 70 + Math.min(20, pat.replace(/\*/g, '').length) };
    }
    return { matched: false, score: 0 };
  }
  if (targets.some((t) => t.toLowerCase().includes(patLower))) {
    return { matched: true, score: 50 + Math.min(15, pat.length) };
  }
  return { matched: false, score: 0 };
}

/**
 * 计算某个方案对当前后端的匹配得分；不匹配或未设置任何匹配规则时返回 null。
 */
export function scoreProfileForBackend(profile, backend) {
  const match = profile?.match;
  if (!match || !hasMatchCriteria(match)) return null;

  let score = 0;

  if (match.protocol) {
    if (backend.protocol !== match.protocol) return null;
    score += 10;
  }

  if (match.preset) {
    if (backend.protocol === 'comfyui' || backend.preset !== match.preset) return null;
    score += 20;
  }

  if (match.api) {
    if (!backend.api || !backend.api.toLowerCase().includes(match.api.toLowerCase())) {
      return null;
    }
    score += 30;
  }

  if (match.model) {
    const res = matchModelPattern(match.model, backend);
    if (!res.matched) return null;
    score += res.score;
  }

  return score;
}

/**
 * 为当前后端选出最佳匹配方案（按匹配得分降序，同分按最近更新时间降序）。
 */
export function matchProfileForBackend(profiles, backend) {
  let best = null;
  for (const profile of profiles) {
    const score = scoreProfileForBackend(profile, backend);
    if (score === null) continue;
    if (
      !best
      || score > best.score
      || (score === best.score && String(profile.updatedAt ?? '') > String(best.profile.updatedAt ?? ''))
    ) {
      best = { profile, score };
    }
  }
  return best;
}

export function buildMatchRuleFromBackend(backend) {
  if (backend.protocol === 'comfyui') {
    return {
      protocol: 'comfyui',
      preset: '',
      model: backend.workflow || '',
      api: '',
    };
  }
  return {
    protocol: 'openai',
    preset: backend.preset !== 'custom' ? backend.preset : '',
    model: backend.effectiveModel || backend.model || '',
    api: '',
  };
}

export function normalizeStoredProfile(raw) {
  if (!isPlainObject(raw) || typeof raw.id !== 'string' || !raw.id.trim()) return null;
  let match;
  try {
    match = normalizeMatchRule(raw.match);
  } catch {
    match = { model: '', preset: '', protocol: '', api: '' };
  }
  return {
    id: raw.id.trim(),
    name: cleanStr(raw.name) || raw.id.trim(),
    match,
    fields: readPromptFieldsFromObject(raw.fields),
    note: cleanStr(raw.note),
    createdAt: cleanStr(raw.createdAt),
    updatedAt: cleanStr(raw.updatedAt),
  };
}
