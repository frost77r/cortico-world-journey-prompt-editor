import { createHash } from 'node:crypto';
import { FIELD_LABELS, PROMPT_FIELDS } from './constants.mjs';

export function isPlainObject(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

export function assertPlainObject(value, label = '参数') {
  if (!isPlainObject(value)) {
    throw new TypeError(`${label}必须是普通对象`);
  }
}

export function assertAllowedKeys(obj, allowedKeys, label = '参数') {
  assertPlainObject(obj, label);
  const allowed = new Set(allowedKeys);
  for (const key of Reflect.ownKeys(obj)) {
    if (typeof key !== 'string' || !allowed.has(key)) {
      throw new TypeError(`${label}包含未允许字段：${String(key)}`);
    }
  }
}

/**
 * 与 Journey `saveImageSettings` 保持一致：去掉首尾空白，保留中间换行和空格。
 */
export function normalizePromptValue(value) {
  return value.trim();
}

export function readPromptFieldsFromObject(source, { strict = false } = {}) {
  const obj = isPlainObject(source) ? source : {};
  const result = {};
  for (const field of PROMPT_FIELDS) {
    const raw = Object.hasOwn(obj, field) ? obj[field] : '';
    if (raw === undefined || raw === null) {
      result[field] = '';
      continue;
    }
    if (typeof raw !== 'string') {
      if (strict) throw new TypeError(`${field} 必须是字符串`);
      result[field] = String(raw).trim();
      continue;
    }
    result[field] = normalizePromptValue(raw);
  }
  return result;
}

export function extractPromptPatch(args, { allowEmpty = true } = {}) {
  const patch = {};
  for (const field of PROMPT_FIELDS) {
    if (!Object.hasOwn(args, field) || args[field] === undefined) continue;
    if (typeof args[field] !== 'string') {
      throw new TypeError(`${field} 必须是字符串`);
    }
    patch[field] = normalizePromptValue(args[field]);
  }
  if (!allowEmpty && Object.keys(patch).length === 0) {
    throw new TypeError('至少需要提供 imageStyle、imageCast、imageStyleCast 中的一项');
  }
  return patch;
}

export function applyPromptPatch(baseFields, patch) {
  const next = { ...baseFields };
  for (const field of PROMPT_FIELDS) {
    if (Object.hasOwn(patch, field)) {
      next[field] = patch[field];
    }
  }
  return next;
}

export function computeFieldsHash(fields) {
  const canonical = JSON.stringify({
    imageStyle: fields.imageStyle ?? '',
    imageCast: fields.imageCast ?? '',
    imageStyleCast: fields.imageStyleCast ?? '',
  });
  return createHash('sha256').update(canonical, 'utf8').digest('hex').slice(0, 16);
}

export function effectiveCastStyleNote(fields) {
  if (!fields.imageCast) {
    return '当前 imageCast 为空（画面默认不含出镜角色），生图使用 imageStyle。';
  }
  if (!fields.imageStyleCast) {
    return '当前 imageStyleCast 为空，有角色出镜时会自动回退使用 imageStyle。';
  }
  return '当前已单独配置 imageStyleCast：无角色出镜用 imageStyle，有角色出镜用 imageStyleCast。';
}

export function buildPromptDiff(before, after) {
  const changes = [];
  for (const field of PROMPT_FIELDS) {
    const oldVal = before[field] ?? '';
    const newVal = after[field] ?? '';
    if (oldVal !== newVal) {
      changes.push({
        field,
        label: FIELD_LABELS[field],
        before: oldVal,
        after: newVal,
        beforeLength: oldVal.length,
        afterLength: newVal.length,
        deltaLength: newVal.length - oldVal.length,
      });
    }
  }

  if (changes.length === 0) {
    return {
      hasChanges: false,
      changedFields: [],
      changes: [],
      diffMarkdown: '无变更：修改后的提示词与当前生效配置完全一致。',
    };
  }

  const sections = changes.map((c) => {
    const beforeDisplay = c.before === '' ? '（空）' : c.before;
    const afterDisplay = c.after === '' ? '（空）' : c.after;
    const deltaSign = c.deltaLength > 0 ? `+${c.deltaLength}` : `${c.deltaLength}`;
    return [
      `### ${c.label}（${c.beforeLength} → ${c.afterLength} 字，${deltaSign}）`,
      `- 修改前：${beforeDisplay}`,
      `- 修改后：${afterDisplay}`,
    ].join('\n');
  });

  return {
    hasChanges: true,
    changedFields: changes.map((c) => c.field),
    changes,
    diffMarkdown: sections.join('\n\n'),
  };
}

export function summarizeText(text, maxChars = 60) {
  if (!text) return '（空）';
  const singleLine = text.replace(/\s+/g, ' ').trim();
  if (singleLine.length <= maxChars) return singleLine;
  return `${singleLine.slice(0, maxChars - 1)}…`;
}
