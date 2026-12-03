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
    'Keep the traveling companion character\'s core facial identity, facial proportions, eye shape, iris color, and recognizable features consistent across shots, while letting expression, blush, and gaze vary naturally with the moment.'],
  ['anatomyCore', '体型与特征结构', 'identity', 'fixed', 'character', 0,
    'Maintain coherent body proportions, natural joints, and believable five-fingered hands. If the character has signature non-human traits (such as animal ears, horns, wings, or a tail), keep their attachment points, symmetry, and color pattern anatomically consistent whenever visible from the camera angle, without extra or duplicated appendages.'],
  ['characterRenderStyle', '人物绘画风格', 'identity', 'fixed', 'character', 0,
    'Render the main character—including face, skin, hair, body, clothing, footwear, and carried items—in one cohesive 2D anime illustration style with clean colored linework, expressive eyes, layered cel shading, and controlled highlights. Avoid turning the character or their garments into photorealistic cosplay or 3D doll rendering.'],
  ['hairColorSetting', '发色', 'variation', 'fixed', 'character', 0,
    'Preserve the character\'s signature hair color and tonal transitions consistently under changing environmental light.'],
  ['hairStylingSetting', '发型', 'variation', 'scene', 'character', 0,
    'Keep the character\'s recognizable front bangs or signature hair silhouette consistent, while letting the rest of the hair move naturally with breeze and motion or take varied scene-suited styling (loose, tied up, braided, or half-up) for "{{place}}", "{{weather}}", and "{{activity}}".'],
  ['accessorySetting', '装饰与配饰', 'variation', 'scene', 'character', 0,
    'Use optional, tasteful accessories or travel items when they suit "{{activity}}" and the outfit, varying or omitting them naturally across shots rather than repeating the exact same piece every time.'],
  ['outfitSetting', '服装', 'variation', 'scene', 'character', 0,
    'Let the character freely choose clothing style, silhouette, colors, layers, and footwear suited to their personality, "{{place}}", and context "{{activity}}", varying looks naturally across shots without repeating a default outfit. Match the actual temperature and weather in "{{weather}}" (consistent with local passersby in "{{city}}") rather than relying on the calendar season word "{{season}}" alone.'],
  ['sceneSetting', '场景', 'variation', 'scene', 'all', 0,
    'Photograph {{place}} in {{city}} on {{date}}, at {{time}} ({{weather}}). Let regional architecture, street layout, terrain, vegetation, and everyday local details make the location visually recognizable. Avoid invented entrance arches, prominent plaques bearing the place name, captions, or overlaid labels; keep ordinary street signage incidental.'],
  ['subjectFocusSetting', '拍摄题材重点', 'presentation', 'scene', 'all', 0,
    'Adapt framing to shot subject "{{subject}}": for "ground" or "street", showcase recognizable scenery, streetscapes, and local life; for "food", make authentic local food, drinks, or street snacks a clear visual anchor—whether held in hand while strolling, bought at a stall, or enjoyed at a seat; for "sky", tilt upward so sky, clouds, sunset, or stars lead the frame; for "festival", highlight seasonal decorations and lively local atmosphere; for "detail", use a closer shot centered on tactile travel objects and small moments.'],
  ['actionSetting', '动作', 'variation', 'scene', 'character', 0,
    'Let the character freely choose body posture, gesture, and movement according to their mood, "{{place}}", and context "{{activity}}", varying poses naturally across shots without repeating a static standing stance. Whether mid-motion, interacting with the surroundings, or posing naturally for a travel photo, keep balance, joints, and hand grips physically believable.'],
  ['expressionSetting', '表情', 'variation', 'scene', 'character', 0,
    'Allow a full emotional range—let the character freely express whatever genuine feeling, mood, and gaze direction fit the moment and context "{{activity}}", whether looking toward the camera or engaging with the scene, rather than defaulting to the same neutral smile or distant side glance.'],
  ['moodSetting', '情绪氛围', 'variation', 'scene', 'all', 0,
    'Convey the authentic atmosphere of {{place}} at {{time}} under {{weather}} through believable environmental details true to that specific indoor or outdoor setting, without forcing generic street or foliage elements where they do not belong.'],
  ['storyMomentSetting', '故事瞬间', 'variation', 'scene', 'all', 0,
    'Capture a vivid, personal travel moment grounded in {{place}} (context: "{{activity}}"), letting the mood and storytelling feel authentic to the trip rather than a repetitive template shot.'],
  ['cameraCompositionSetting', '镜头及构图', 'presentation', 'scene', 'all', 0,
    'Choose any camera angle, distance, focal length, and depth of field that best serves the moment—freely ranging across close-ups, handheld or selfie angles, medium shots, candid off-center framing, low or high viewpoints, over-the-shoulder views, and wide environmental compositions. Use natural background blur when focusing on close moments, and keep scenery clear when showcasing the location.'],
  ['lightingSetting', '光照', 'presentation', 'scene', 'all', 0,
    'Use believable natural or practical light for {{time}} and {{weather}}, with balanced exposure, authentic colors, and consistent shadow direction.'],
  ['backgroundStyleSetting', '背景画风', 'presentation', 'fixed', 'all', 0,
    'Render the surroundings—architecture, streets, landscapes, furniture, tableware, food, vegetation, water, and sky—as authentic photorealistic travel photography with genuine material textures. Incidental background people remain realistic and photographic.'],
  ['visibilitySetting', '人物可见与遮挡', 'presentation', 'scene', 'character', -4,
    'Let framing, furniture, and perspective naturally determine which parts of the character are visible without forcing full-body shots. Keep garments and any character-specific features physically coherent with body orientation, gravity, and solid obstacles—never emerging from the wrong side of the body and never passing through solid chair backs, railings, tables, walls, or fabric.'],
  ['integrationSetting', '人物与背景融合', 'presentation', 'fixed', 'character', -5,
    'Place the 2D illustrated character into the real photograph with matching perspective, human scale, light direction, color temperature, bounce light, and grounded contact shadows where shoes, clothes, or hands meet real surfaces. Avoid white sticker outlines, and never add unrequested extra anime characters or invented companion bodies.'],
  ['qualityGuard', '通用质量约束', 'quality', 'fixed', 'all', 0,
    'Keep structures, proportions, physical contact, and material boundaries coherent with strict depth ordering. Avoid duplicated structures, unintended intersections, watermarks, borders, or garbled text.'],
  ['directorPriority', '镜头导演指令衔接', 'quality', 'fixed', 'all', -10,
    'When a "Shot direction:" note appears below, treat its specific action, posture, expression, gaze, attire, food or props, and framing as the primary direction for this shot, overriding generic scene defaults above while strictly preserving all fixed art-style and identity rules.'],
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
