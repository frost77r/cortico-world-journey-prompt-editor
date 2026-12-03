export const MODULE_FILE = 'prompt-modules.json';
export const CATEGORIES = ['identity', 'variation', 'presentation', 'quality'];
export const MODES = ['fixed', 'scene', 'random', 'disabled'];
export const LEGACY_FIELDS = ['imageStyle', 'imageCast', 'imageStyleCast'];
export const SCOPES = ['all', 'character', 'landscape'];
export const SCENE_KEYS = ['city', 'place', 'weather', 'season', 'activity', 'mood', 'date', 'time', 'subject'];

export const SCENE_FALLBACKS = Object.freeze({
  city: 'the destination',
  place: 'the current location',
  weather: 'natural local weather',
  season: 'the current season',
  activity: 'quietly exploring the surroundings',
  mood: 'relaxed travel atmosphere',
  date: 'today',
  time: 'daytime',
  subject: 'ground',
});

const defaults = [
  ['identityCore', '角色身份与五官', 'identity', 'fixed', 'character', 0,
    'Preserve the main character\'s core facial identity and recognizable features from the user\'s character description and supplied references. Let expression and gaze respond naturally to the scene.'],
  ['anatomyCore', '体型与特征结构', 'identity', 'fixed', 'character', 0,
    'Keep anatomy and proportions consistent with the depicted character or species and supplied references. Maintain coherent joints, limbs and physical contact without duplicated or misplaced body parts.'],
  ['characterRenderStyle', '人物绘画风格', 'identity', 'fixed', 'character', 0,
    'Follow the user\'s selected visual style and supplied character references consistently across the character, clothing and belongings. Keep rendering coherent throughout the image.'],
  ['hairColorSetting', '发色', 'variation', 'fixed', 'character', 0,
    'When hair is present, follow the character description and references for its color, allowing natural changes from scene lighting.'],
  ['hairStylingSetting', '发型', 'variation', 'scene', 'character', 0,
    'When hair is present, keep its recognizable features consistent with the character references and let its arrangement respond naturally to {{activity}} and {{weather}} at {{place}}.'],
  ['accessorySetting', '装饰与配饰', 'variation', 'scene', 'character', 0,
    'Use accessories and carried items supported by the character description, references or current activity {{activity}}. Keep their placement and interaction physically coherent.'],
  ['outfitSetting', '服装', 'variation', 'scene', 'character', 0,
    'Follow any specified outfit or clothing reference. Otherwise choose clothing appropriate to {{activity}}, {{place}} and {{weather}}, consistent with the character and setting.'],
  ['sceneSetting', '场景', 'variation', 'scene', 'all', 0,
    'Depict {{place}} in {{city}} on {{date}}, at {{time}} under {{weather}}. Use details appropriate to the actual indoor or outdoor setting and current activity {{activity}}.'],
  ['subjectFocusSetting', '拍摄题材重点', 'presentation', 'scene', 'all', 0,
    'Adapt composition to shot subject "{{subject}}" and activity "{{activity}}". Give the intended character, surroundings, food, sky or detail a clear visual focus as appropriate to the scene.'],
  ['actionSetting', '动作', 'variation', 'scene', 'character', 0,
    'Use natural posture and movement appropriate to {{activity}} at {{place}}, consistent with the character and any specific shot direction. Keep balance and interactions believable.'],
  ['expressionSetting', '表情', 'variation', 'scene', 'character', 0,
    'Use expression and gaze appropriate to the character, mood {{mood}} and activity {{activity}}, consistent with any specific shot direction.'],
  ['moodSetting', '情绪氛围', 'variation', 'scene', 'all', 0,
    'Express the mood {{mood}} through scene details, color and lighting appropriate to {{place}}, {{time}} and {{weather}}.'],
  ['storyMomentSetting', '故事瞬间', 'variation', 'scene', 'all', 0,
    'Show a coherent moment of {{activity}} at {{place}}, using relevant environmental details to support the current daily-life or travel scene.'],
  ['cameraCompositionSetting', '镜头及构图', 'presentation', 'scene', 'all', 0,
    'Choose framing, viewpoint and depth of field that make the intended subject and activity clear. Keep perspective, scale and spatial relationships coherent.'],
  ['lightingSetting', '光照', 'presentation', 'scene', 'all', 0,
    'Use lighting appropriate to the indoor or outdoor setting, {{time}} and {{weather}}, with coherent exposure, color temperature and shadow direction.'],
  ['backgroundStyleSetting', '背景画风', 'presentation', 'fixed', 'all', 0,
    'Follow the user\'s selected visual style for the surroundings. Keep environmental rendering coherent with the subject and supplied scene references.'],
  ['visibilitySetting', '人物可见与遮挡', 'presentation', 'scene', 'character', -4,
    'Let framing and perspective determine which parts of the character are visible. Keep occlusion and contact with clothing, furniture and other objects physically coherent.'],
  ['integrationSetting', '人物与背景融合', 'presentation', 'fixed', 'character', -5,
    'Integrate the character and surroundings with consistent perspective, scale, lighting and contact shadows, following the selected visual style and references.'],
  ['qualityGuard', '通用质量约束', 'quality', 'fixed', 'all', 0,
    'Keep forms, proportions, material boundaries and depth ordering coherent. Avoid unintended duplicates, intersections, watermarks, borders and garbled text.'],
  ['directorPriority', '镜头导演指令衔接', 'quality', 'fixed', 'all', -10,
    'When a "Shot direction:" note is supplied, follow its specific subject, action, expression, attire, props and framing while preserving the user-defined character identity and selected visual style.'],
];

export function defaultDocument() {
  return {
    version: 1, enabled: false, model: '', strategy: 'modules',
    modules: defaults.map(([id, name, category, mode, scope, priority, prompt]) => ({
      id, name, category, mode, scope, prompt, candidates: [], priority, enabled: true,
    })),
  };
}

export function migrateLegacy(fields) {
  const base = defaultDocument();
  const useCastStyle = Boolean(fields.imageStyleCast?.trim());
  const modules = [
    ['imageStyle', '原默认画风', useCastStyle ? 'landscape' : 'all'],
    ['imageCast', '原出镜角色描述', 'character'],
    ['imageStyleCast', '原出镜专属画风', 'character'],
  ].map(([id, name, scope]) => ({
    id, name, scope, category: id === 'imageCast' ? 'identity' : 'presentation',
    mode: 'fixed', enabled: true, prompt: fields[id] ?? '', priority: 0, candidates: [],
  }));
  return { ...base, modules: [...modules, ...base.modules.map((module) => ({ ...module, enabled: false }))] };
}

function string(value, max = 24000) {
  if (typeof value !== 'string' || value.length > max) throw new Error('提示词配置的文本格式或长度无效');
  return value;
}

export function validateDocument(value) {
  if (value?.version !== 1 || typeof value.enabled !== 'boolean' ||
      !Array.isArray(value.modules) || value.modules.length > 256) {
    throw new Error('需要版本 1 的模块配置，最多可保存 256 项');
  }
  const ids = new Set();
  const modules = value.modules.map((entry) => {
    const id = string(entry?.id, 64).trim();
    const name = string(entry.name, 100).trim();
    if (!/^[A-Za-z][A-Za-z0-9_-]*$/.test(id) || ids.has(id) || !name) {
      throw new Error('名称不能为空，字段标识须唯一并以英文字母开头');
    }
    ids.add(id);
    if (!CATEGORIES.includes(entry.category) || !MODES.includes(entry.mode) ||
        !SCOPES.includes(entry.scope) || !Number.isSafeInteger(entry.priority) ||
        Math.abs(entry.priority) > 9999 || typeof entry.enabled !== 'boolean' ||
        !Array.isArray(entry.candidates) || entry.candidates.length > 60) {
      throw new Error(`「${name}」的分类、模式、范围、优先级或候选配置无效`);
    }
    const candidates = entry.candidates.map((value) => string(value)).filter((value) => value.trim());
    if (entry.enabled && entry.mode === 'random' && !candidates.length) {
      throw new Error(`「${name}」至少需要一个候选`);
    }
    const prompt = string(entry.prompt);
    if (entry.enabled && entry.mode === 'scene') {
      for (const match of prompt.matchAll(/\{\{\s*(\w+)\s*\}\}/g)) {
        if (!SCENE_KEYS.includes(match[1])) throw new Error(`「${name}」使用了未知场景变量 ${match[1]}`);
      }
    }
    return { id, name, category: entry.category, scope: entry.scope, mode: entry.mode,
      priority: entry.priority, enabled: entry.enabled, prompt, candidates };
  });
  if (JSON.stringify(modules).length > 380000) throw new Error('模块配置过大');
  const strategy = value.strategy === undefined ? 'modules' : value.strategy;
  if (!['modules', 'combined'].includes(strategy)) throw new Error('提示词组合模式无效');
  return { version: 1, enabled: value.enabled, model: string(value.model ?? '', 180).trim(), strategy, modules };
}

function candidateIndex(seed, id, count) {
  let hash = 2166136261;
  for (const char of `${seed}:${id}`) hash = Math.imul(hash ^ char.codePointAt(0), 16777619);
  return (hash >>> 0) % count;
}

export function compileModules(document, scene, { cast = false, facialReference = false, seed = '', legacy = {} } = {}) {
  const scope = cast ? 'character' : 'landscape';
  const modules = document.modules
    .filter((module) => module.enabled && module.mode !== 'disabled' && ['all', scope].includes(module.scope)
      && !(document.strategy === 'combined' && LEGACY_FIELDS.includes(module.id)))
    .sort((a, b) => b.priority - a.priority);
  const used = [];
  const parts = [];
  if (document.strategy === 'combined') {
    const style = cast && legacy.imageStyleCast?.trim() ? 'imageStyleCast' : 'imageStyle';
    for (const field of cast ? [style, 'imageCast'] : [style]) {
      const text = legacy[field]?.trim();
      if (!text || text.toLowerCase() === 'none') continue;
      parts.push(text);
      used.push(field);
    }
  }
  for (const module of modules) {
    let prompt = module.prompt;
    if (module.mode === 'scene') {
      prompt = prompt.replace(/\{\{\s*(\w+)\s*\}\}/g, (_, key) => {
        const val = typeof scene?.[key] === 'string' ? scene[key].trim() : scene?.[key];
        return val || SCENE_FALLBACKS[key] || 'natural setting';
      });
    }
    if (module.mode === 'random') prompt = module.candidates[candidateIndex(seed, module.id, module.candidates.length)];
    if (!prompt.trim()) continue;
    parts.push(prompt.trim());
    used.push(module.id);
  }
  if (!parts.length) return { prompt: '', used };
  const context = SCENE_KEYS
    .map((key) => [key, typeof scene?.[key] === 'string' ? scene[key].trim() : scene?.[key]])
    .filter(([, val]) => Boolean(val))
    .map(([key, val]) => `${key}: ${val}`);
  if (context.length) parts.unshift(`Current travel scene: ${context.join(' | ')}.`);
  parts.push(cast
    ? 'The main character appears in the scene.'
    : 'Frame the location without the main character or any featured subject. Incidental people may remain in the background.');
  if (cast && facialReference) parts.push(
    "Use the facial reference solely for the main character's facial identity, facial proportions, eye design, and facial illustration style. Choose hairstyle arrangement, accessories, clothing, expression, pose, activity, camera, and composition from the current scene.",
  );
  return { prompt: parts.join('\n\n'), used };
}
