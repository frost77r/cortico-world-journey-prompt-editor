import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { compileImagePrompt } from './compile.mjs';
import { defaultsV2, migrateLegacyRules } from './migrations.mjs';
import { ENGINE, MAX_BYTES, PROTOCOL, TARGETS, fail, validateRules } from './schema.mjs';
import { hashValue, RuleStore } from './store.mjs';

const sample = {
  life: { place: '示例住处', activity: 'reading', time: 'late afternoon', timePhase: 'day',
    life: { room: 'living room', decor: 'wooden bookcase' } },
  journey: { city: '示例城市', place: '示例河岸', activity: 'walking', weather: 'clear', timePhase: 'dusk',
    cover: { month: '2026-12', title: '示例月报', summary: '冬日的旅程' } },
};
const entries = ['tool','ui','auto','currentRepaint','recordedRetry','cover'];
const coverageValues = ['supported','builtin','disabled','unavailable'];
const preview = (document, profile, cast, fields = {}) => {
  try {
    return compileImagePrompt({ document, ...profile.target, cast, scene: sample[profile.target.world],
      moduleSeed: 'center-sample-1', backendCaps: { negative: true, ...fields } });
  } catch (error) { return { error: { code: error.code, message: error.message } }; }
};

function reviewDiff(previous, next) {
  const scope = p => p.target.world + ':' + p.target.purpose;
  const before = new Map((previous?.profiles ?? []).map(p => [scope(p),p]));
  const after = new Map(next.profiles.map(p => [scope(p),p]));
  const commonChanged = hashValue(previous?.commonModules ?? []) !== hashValue(next.commonModules);
  const commonBefore = previous?.commonModules ?? [];
  const modulesDiff = (a, b) => {
    const old = new Map(a.map(m => [m.id,m])), current = new Map(b.map(m => [m.id,m]));
    return [...new Set([...old.keys(),...current.keys()])].flatMap(id => {
      const before = old.get(id), after = current.get(id);
      if (hashValue(before ?? null) === hashValue(after ?? null)) return [];
      return [{ id, category: after?.category ?? before.category, channel: after?.channel ?? before.channel,
        action: !before ? 'add' : !after ? 'remove' : 'change' }];
    });
  };
  return {
    hash: hashValue(next), commonChanged, commonModules: modulesDiff(commonBefore, next.commonModules),
    targets: [...new Set([...before.keys(), ...after.keys()])].flatMap(key => {
      const a = before.get(key), b = after.get(key);
      if (!commonChanged && hashValue(a ?? null) === hashValue(b ?? null)) return [];
      return [{ key, kind: !a ? 'add' : !b ? 'remove' : 'update', modules: modulesDiff(a?.modules ?? [], b?.modules ?? []),
        modelOverrides: hashValue(a?.modelOverrides ?? []) !== hashValue(b?.modelOverrides ?? []),
        referencePolicy: hashValue(a?.referencePolicy ?? null) !== hashValue(b?.referencePolicy ?? null),
        samples: [false,true].map(cast => ({ cast, before: a ? preview(previous, a, cast) : null, after: b ? preview(next, b, cast) : null })) }];
    }),
  };
}

export function createRuleService(legacyRoot, bridge) {
  const store = new RuleStore(legacyRoot, defaultsV2);
  const load = () => {
    const state = store.load();
    return { ...state, pendingHash: state.pending ? hashValue(state.pending) : null };
  };
  async function capabilities(world, revision) {
    try {
      const reply = await bridge.centerRequest(world, 'imagePromptCapabilities', { protocol: PROTOCOL, protocolVersion: 1 });
      if (reply.ok !== true || reply.protocol !== PROTOCOL || reply.world !== world ||
          !Array.isArray(reply.protocolVersions) || !reply.protocolVersions.includes(1) ||
          !Array.isArray(reply.schemaVersions) || !reply.schemaVersions.includes(2) ||
          !Array.isArray(reply.engineIds) || !reply.engineIds.includes(ENGINE) ||
          !Array.isArray(reply.supportedPurposes) || !['builtin','center'].includes(reply.mode) ||
          !['builtin','current','cached','blocked'].includes(reply.status)) {
        return { world, state: 'incompatible', reason: '消费者未声明完整的 IPC/1、Schema 2 与编译能力' };
      }
      const { mode, status, activeRevision, lastGoodRevision, supportedPurposes, coverage, rpc, worldVersion } = reply;
      const verifiedCoverage = Object.fromEntries(entries.map(key =>
        [key, coverageValues.includes(coverage?.[key]) ? coverage[key] : 'unknown']));
      const anyVerified = Object.values(verifiedCoverage).includes('supported');
      const matchingRevision = status === 'current' && mode === 'center' && revision && activeRevision === revision;
      return { world, mode, status, activeRevision, lastGoodRevision, supportedPurposes,
        coverage: verifiedCoverage, rpc, worldVersion,
        state: matchingRevision ? (anyVerified ? 'current' : 'unverified-coverage')
          : status === 'current' ? 'out-of-date' : status };
    } catch (error) {
      return { world, state: 'unavailable', reason: error.message, code: error.code ?? 'RPC_UNAVAILABLE' };
    }
  }
  const checkTarget = ({ world, purpose }) => {
    if (!Object.hasOwn(TARGETS, world) || !TARGETS[world].includes(purpose)) fail('PROFILE_NOT_FOUND', 'World 或用途无效');
  };
  const sourceOf = args => {
    if (args.useLocalLegacy) {
      let source;
      try { source = readFileSync(join(legacyRoot, 'prompt-modules.json')); }
      catch (error) {
        if (error.code === 'ENOENT') fail('INVALID_LEGACY', '未发现本机旧版公共模块');
        throw error;
      }
      if (source.length > MAX_BYTES) fail('INVALID_LEGACY', '旧规则超过 2 MiB');
      return JSON.parse(source);
    }
    if (args.source === null || args.source === undefined || Buffer.byteLength(JSON.stringify(args.source)) > MAX_BYTES) {
      fail('INVALID_LEGACY', '请选择不超过 2 MiB 的提示词 JSON');
    }
    return args.source;
  };
  return async function invoke(method, a = {}) {
    switch (method) {
      case 'load': return load();
      case 'validate': return validateRules(a.document);
      case 'saveDraft': return store.save(a.document, a.expectedRevision);
      case 'reviewPublish': {
        const s = load();
        if (s.releaseError) fail(s.releaseError.code, s.releaseError.message);
        if (!s.draft || s.draftRevision !== a.expectedRevision) fail('REVISION_CONFLICT', '请保存当前草稿后重新审阅');
        return reviewDiff(s.current?.release.document, s.draft.document);
      }
      case 'publish': return store.publish(a.expectedRevision, a.reviewedHash);
      case 'inspectAssistant': {
        const s = load();
        if (!s.pending || s.pendingHash !== a.pendingHash) fail('REVISION_CONFLICT', 'AI 草稿已变化');
        return { ...reviewDiff(s.document, s.pending.document), stale: s.pending.baseDraftRevision !== s.draftRevision };
      }
      case 'reviewAssistant': return store.review(a.expectedRevision, a.pendingHash, a.accept === true);
      case 'history': return store.history();
      case 'inspectRelease': return store.inspect(a.revision);
      case 'restore': return store.restore(a.revision, a.expectedRevision);
      case 'capabilities': {
        const revision = load().baseRevision;
        return Promise.all(['life','journey'].map(world => capabilities(world, revision)));
      }
      case 'preview': {
        checkTarget(a);
        if (typeof a.cast !== 'boolean') fail('SCENE_REQUIRED', '请选择是否有主角出镜');
        if (a.live === true) {
          const cap = await capabilities(a.world, load().baseRevision);
          if (!cap.rpc?.preview || !cap.supportedPurposes?.includes(a.purpose)) fail('UNSUPPORTED_FEATURE', 'World 尚未开放该用途的真实预览');
          const recorded = a.mode === 'recorded';
          if (recorded && (typeof a.photoId !== 'string' || !a.photoId.trim() || a.photoId.length > 200)) fail('SCENE_REQUIRED', '需要照片标识');
          if (!recorded && !a.document && !['current','cached','out-of-date','unverified-coverage'].includes(cap.state)) fail('UNSUPPORTED_FEATURE', 'World 尚未选择中心来源');
          const draftDocument = !recorded && a.document ? validateRules(a.document) : undefined;
          const reply = await bridge.centerRequest(a.world, 'imagePromptPreview', { protocolVersion: 1,
            purpose: a.purpose, cast: a.cast, mode: recorded ? 'recorded' : 'current',
            ...(draftDocument ? { draftDocument } : {}), ...(recorded ? { photoId: a.photoId } : {}) });
          if (reply.ok !== true || !['live','recorded'].includes(reply.sceneOrigin) || typeof reply.positive !== 'string' ||
              (draftDocument && (reply.source !== 'draft' || reply.previewToken != null || reply.revision != null))) {
            fail('UNSUPPORTED_PROTOCOL', 'World 预览返回格式不符合约定');
          }
          return reply;
        }
        const doc = validateRules(a.document ?? load().document);
        return { ...compileImagePrompt({ document: doc, world: a.world, purpose: a.purpose, cast: a.cast,
          scene: { ...sample[a.world], ...(a.timePhase ? { timePhase: a.timePhase } : {}) }, moduleSeed: a.moduleSeed || 'center-sample-1',
          referenceFacts: { hasFaceRef: a.hasFaceRef === true },
          backendCaps: { negative: a.supportsNegative !== false, model: a.model, protocol: a.protocol, preset: a.preset } }),
          sceneOrigin: 'sample', previewToken: null };
      }
      case 'exportLegacy': {
        if (!['life','journey'].includes(a.world)) fail('PROFILE_NOT_FOUND', '未知 World');
        const cap = await capabilities(a.world, load().baseRevision);
        if (!cap.rpc?.exportLegacy) fail('UNSUPPORTED_FEATURE', '该 World 尚未开放旧提示词导出');
        return bridge.centerRequest(a.world, 'imagePromptExportLegacy', { protocolVersion: 1 });
      }
      case 'inspectMigration': {
        const state = load();
        const result = migrateLegacyRules(sourceOf(a), a.target, state.document, a.conflictPolicy);
        return { report: result.report, reviewHash: hashValue([state.draftRevision,result.report]),
          diff: reviewDiff(state.document, result.document) };
      }
      case 'applyMigration': {
        const state = load();
        const result = migrateLegacyRules(sourceOf(a), a.target, state.document, a.conflictPolicy);
        if (a.reviewedHash !== hashValue([state.draftRevision,result.report])) fail('REVISION_CONFLICT', '迁移内容已变，请重新审阅');
        return store.migrate(result, a.expectedRevision, result.report.importId);
      }
      case 'readModules': {
        const s = load();
        return { schemaVersion: 2, baseRevision: s.baseRevision, revision: s.draftRevision, document: s.document,
          pending: s.pending, scopes: ['common',...s.document.profiles.map(p => p.id)] };
      }
      case 'stageModules': {
        const s = load();
        if (a.revision !== s.draftRevision) fail('REVISION_CONFLICT', '请重新读取规则');
        if (typeof a.scope !== 'string') fail('INVALID_RULE', '必须指定 common 或规则组标识');
        const document = validateRules(s.document);
        if (a.scope === 'common') document.commonModules = a.modules;
        else {
          const group = document.profiles.find(p => p.id === a.scope);
          if (!group) fail('PROFILE_NOT_FOUND', '指定的规则组不存在');
          if (a.overrideId !== undefined) {
            const override = group.modelOverrides.find(o => o.id === a.overrideId);
            if (!override) fail('PROFILE_NOT_FOUND', '指定的模型覆盖不存在');
            override.modules = a.modules;
          } else group.modules = a.modules;
        }
        const result = store.stage(document, a.revision, a.scope);
        return { pending: true, baseRevision: result.baseRevision, revision: result.draftRevision, scope: a.scope };
      }
      default: fail('UNKNOWN_OPERATION', '未知的规则中心操作');
    }
  };
}
