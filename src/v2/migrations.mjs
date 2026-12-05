import { defaultDocument, LEGACY_FIELDS } from '../modules.mjs';
import { fail, validateRules, VARIABLE_PATTERN } from './schema.mjs';
import { hashValue } from './store.mjs';

export const referenceDefaults = () => ({ character: 'face-only', outfit: 'auto', scene: 'auto', props: 'auto', maxImages: 4 });
export const newProfile = (world, purpose) => ({ id: world + '-' + purpose, target: { world, purpose }, modules: [],
  modelOverrides: [], referencePolicy: referenceDefaults(), requiredFeatures: [] });
const baseModule = (id, name, prompt, scope = 'all') => ({ id, name, prompt, scope, category: 'presentation',
  channel: 'positive', mode: 'fixed', priority: 0, enabled: true, candidates: [] });

export function defaultsV2() {
  return validateRules({
    schemaVersion: 2,
    commonModules: defaultDocument().modules.filter(m => !['sceneSetting','directorPriority'].includes(m.id)).map(m => ({ ...m, channel: 'positive' })),
    profiles: [
      { ...newProfile('life','photo'), modules: [{ ...baseModule('lifeSetting','生活场景','Show the activity {{activity}} at {{place}}. Room: {{life.room}}. Decor: {{life.decor}}.'), mode: 'scene' }] },
      { ...newProfile('journey','photo'), modules: [{ ...baseModule('travelSetting','旅行场景','Show the travel scene at {{place}} in {{city}}.'), mode: 'scene' }] },
    ],
  });
}

const moduleKeys = ['id','name','category','scope','mode','enabled','priority','prompt','candidates','channel','when'];
const v1Keys = ['version','enabled','model','strategy','modules'];
const inputKeys = ['document','fields','negative','sourceVersion','world','templates','drafts','historySummary','negativeSources','warnings','sourceHash','profiles','modules','version','ok'];
function pick(value, keys, label) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail('INVALID_LEGACY', label + '不是对象');
  for (const key of Object.keys(value)) if (!keys.includes(key)) fail('INVALID_LEGACY', label + '有未识别字段 ' + key);
  return value;
}
function classic(fields) {
  pick(fields, LEGACY_FIELDS, '旧三项');
  return Object.fromEntries(LEGACY_FIELDS.map(key => {
    const value = fields[key] ?? '';
    if (typeof value !== 'string' || value.length > 24000) fail('INVALID_LEGACY', '旧三项文本无效');
    return [key, value.trim()];
  }));
}
function checkArchive(value, depth = 0) {
  if (depth > 24) fail('INVALID_LEGACY', '归档数据嵌套过深');
  if (typeof value === 'string' && /^data:image\//i.test(value)) fail('INVALID_LEGACY', '迁移文件不能包含图片正文');
  if (!value || typeof value !== 'object') return;
  for (const [key, nested] of Object.entries(value)) {
    if (/^(?:api.?key|secret|token|authorization|password|credentials|config|workflow|worldState|imageBase64)$/i.test(key)) {
      fail('INVALID_LEGACY', '归档数据包含无关字段 ' + key);
    }
    checkArchive(nested, depth + 1);
  }
}
export function migrateLegacyRules(source, target, base, conflictPolicy = 'keep') {
  if (!['keep','replace'].includes(conflictPolicy)) fail('INVALID_LEGACY', '未知迁移冲突处理方式');
  const original = source?.version === 1 && !Object.hasOwn(source, 'world') ? { document: source } : pick(source, inputKeys, '导入来源');
  checkArchive(original);
  const reserved = ['templates','drafts','historySummary','profiles','negativeSources'].filter(key => Object.hasOwn(original, key));
  const legacy = original.document ?? (Array.isArray(original.modules) ? { version: 1, enabled: true, modules: original.modules } : null);
  if (!legacy && !original.fields && typeof original.negative !== 'string') fail('INVALID_LEGACY', '没有可迁移的提示词字段');
  if (legacy && (pick(legacy, v1Keys, '旧模块').version !== 1 || !Array.isArray(legacy.modules) ||
      typeof legacy.enabled !== 'boolean' || (legacy.model !== undefined && typeof legacy.model !== 'string') ||
      !['modules','combined'].includes(legacy.strategy ?? 'modules'))) fail('INVALID_LEGACY', '旧模块格式无效');
  if (original.negative !== undefined && typeof original.negative !== 'string') fail('INVALID_LEGACY', '负向提示词必须为字符串');
  const fields = original.fields ? classic(original.fields) : null;
  if (legacy?.strategy === 'combined' && !fields) fail('INVALID_LEGACY', '组合模式需要同时提供旧三项 fields，无法从模块猜测');
  const saved = validateRules(base);
  const destination = target === 'common' ? null : saved.profiles.find(p => p.id === target);
  if (!destination && target !== 'common') fail('PROFILE_NOT_FOUND', '导入目标不存在');
  const model = legacy?.model?.trim() ?? '';
  if (model && !destination) fail('INVALID_LEGACY', '带模型绑定的数据必须导入具体规则组');
  const changes = [], warnings = [];
  if (reserved.length) warnings.push('以下资料只归档，未作为规则启用：' + reserved.join('、'));
  const appendClassic = !legacy || legacy.strategy === 'combined';
  if (fields && !appendClassic) warnings.push('旧三项随原件归档。原设置仅使用模块，这三项未加入生效规则。');
  let modules = (legacy?.modules ?? []).filter(m => !(appendClassic && LEGACY_FIELDS.includes(m.id))).map(m => {
    pick(m, moduleKeys, '迁移模块');
    const rewrite = m.mode === 'scene' && typeof m.prompt === 'string' ? m.prompt.replace(VARIABLE_PATTERN, (all, name) => {
      if (!['room','decor'].includes(name)) return all;
      if (destination?.target.world !== 'life') fail('INVALID_LEGACY', '房间和装修变量只能导入生活规则组');
      changes.push(m.id + '：' + name + ' → life.' + name);
      return '{{life.' + name + '}}';
    }) : m.prompt;
    return { ...m, prompt: rewrite, channel: m.channel ?? 'positive', enabled: legacy.enabled && m.enabled };
  });
  if (fields && appendClassic) {
    const active = text => text && text.toLowerCase() !== 'none';
    const prefixes = [];
    if (active(fields.imageStyle)) prefixes.push(baseModule('legacyLandscapeStyle','旧默认画风',fields.imageStyle,'landscape'));
    const cast = fields.imageStyleCast || fields.imageStyle;
    if (active(cast)) prefixes.push(baseModule('legacyCastStyle','旧出镜画风',cast,'character'));
    if (active(fields.imageCast)) prefixes.push(baseModule('legacyCast','旧出镜描述',fields.imageCast,'character'));
    // Preserve the prior explicit order: classic parts always preceded ordinary modules.
    modules = [...prefixes.map(m => ({ ...m, priority: 10000, enabled: legacy?.enabled !== false })),
      ...modules.sort((a,b) => b.priority - a.priority).map((m, i) => ({ ...m, priority: 9999 - i }))];
  }
  if (original.negative?.trim()) modules.push({ ...baseModule('legacyNegative','旧负向',original.negative),
    channel: 'negative', enabled: legacy?.enabled !== false });
  if (legacy?.enabled === false) warnings.push('原规则已禁用，导入模块保持停用');
  if (legacy) warnings.push('旧程序自动拼接的开场、脸参和导演正文需单独核对；本次不宣称最终文本等价');
  const priorLayer = destination ? destination.modules : saved.commonModules;
  const conflicts = modules.filter(m => priorLayer.some(p => p.id === m.id)).map(m => m.id);
  const inheritedIdentity = [...(destination ? saved.commonModules : []), ...priorLayer]
    .filter(m => m.category === 'identity' && m.enabled && m.mode !== 'disabled');
  const identityConflicts = modules.filter(m => m.category === 'identity' && m.enabled &&
    inheritedIdentity.some(old => old.id !== m.id) && !inheritedIdentity.some(old => old.id === m.id));
  if (identityConflicts.length) {
    warnings.push('新身份标识与现有身份不同，导入草稿先停用这些模块，请在编辑器中核对后选择身份');
    const ids = new Set(identityConflicts.map(m => m.id));
    modules = modules.map(m => ids.has(m.id) ? { ...m, enabled: false } : m);
  }
  if (model) {
    if (destination.modelOverrides.some(x => x.match.model === model && Object.keys(x.match).length === 1)) {
      fail('PROFILE_AMBIGUOUS', '目标规则组已存在该模型的精确覆盖，请先处理冲突');
    }
    const id = 'legacy-' + hashValue(model).slice(0,12);
    destination.modelOverrides.push({ id, priority: 0, match: { model }, modules });
  } else {
    const map = new Map(priorLayer.map(m => [m.id,m]));
    const seen = new Set();
    for (const m of modules) {
      if (seen.has(m.id)) fail('INVALID_LEGACY', '导入内容含重复模块 ' + m.id);
      seen.add(m.id);
      if (conflictPolicy === 'replace' || !map.has(m.id)) map.set(m.id,m);
    }
    if (destination) destination.modules = [...map.values()];
    else saved.commonModules = [...map.values()];
  }
  const sourceHash = hashValue(original);
  return { document: validateRules(saved), original, report: { importId: hashValue([sourceHash,target]), sourceHash, conflictPolicy,
    target, sourceVersion: original.sourceVersion ?? legacy?.version ?? null,
    originalEnabled: legacy?.enabled ?? null, originalStrategy: legacy?.strategy ?? null, model,
    modules: modules.map(m => m.id), conflicts, identityConflicts: identityConflicts.map(m => m.id), changes, warnings } };
}
