import { PROFILE_EDIT_ACTIONS } from './store.mjs';
import { PROMPT_FIELDS } from './constants.mjs';
import {
  buildMatchRuleFromBackend,
  describeMatchRule,
  hasMatchCriteria,
  matchProfileForBackend,
  normalizeMatchRule,
  scoreProfileForBackend,
  slugifyProfileId,
  validateProfileId,
} from './profiles.mjs';
import {
  applyPromptPatch,
  assertAllowedKeys,
  buildPromptDiff,
  computeFieldsHash,
  effectiveCastStyleNote,
  extractPromptPatch,
  summarizeText,
} from './validation.mjs';

export const TOOL_DESCRIPTIONS = Object.freeze([
  {
    name: 'journey_editor_prompt_read',
    description: '读取『大肥鱼环游世界』当前生效的生图提示词配置（imageStyle、imageCast、imageStyleCast）、当前使用的生图模型信息、命中的模型方案、待保存草稿状态以及最近一次备份快照 ID。',
    parameters: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
    tags: ['read', 'snapshot'],
    summary: {
      zh: '读取当前生效的三项生图提示词、当前生图模型与匹配方案状态。',
      en: 'Read active Journey image prompts, current image model, and matched profile.',
    },
  },
  {
    name: 'journey_editor_prompt_preview',
    description: '修改并预览对比『大肥鱼环游世界』生图提示词（仅限 imageStyle、imageCast、imageStyleCast）。省略字段表示保持原值，传空字符串 "" 表示清空。默认将本次修改暂存为草稿（stage=true），便于主人确认后直接调用 journey_editor_prompt_save 保存；不传字段时可查看当前待保存草稿的对比；传 discardDraft=true 可清空草稿。',
    parameters: {
      type: 'object',
      properties: {
        imageStyle: {
          type: 'string',
          description: '默认画风提示词；省略保持原值，传 "" 清空。',
        },
        imageCast: {
          type: 'string',
          description: '出镜角色外貌描述；省略保持原值，传 "" 清空（画面不含出镜角色）。',
        },
        imageStyleCast: {
          type: 'string',
          description: '角色出镜时的专属画风；省略保持原值，传 "" 清空（回退到 imageStyle）。',
        },
        reason: {
          type: 'string',
          description: '本次修改的可选备注说明，保存时会写入备份历史。',
        },
        stage: {
          type: 'boolean',
          description: '是否将修改暂存为待保存草稿，默认 true；传 false 仅预览不改动草稿。',
        },
        mergeWithDraft: {
          type: 'boolean',
          description: '是否在已有草稿基础上增量修改，默认 false（以当前生效配置为基准）。',
        },
        discardDraft: {
          type: 'boolean',
          description: '传 true 时放弃并清空当前待保存草稿。',
        },
      },
      additionalProperties: false,
    },
    tags: ['read', 'write'],
    summary: {
      zh: '修改/暂存生图提示词草稿，并生成修改前后的逐字段预览对比。',
      en: 'Modify/stage Journey image prompt changes and preview before/after diffs.',
    },
  },
  {
    name: 'journey_editor_prompt_save',
    description: '保存『大肥鱼环游世界』生图提示词修改到底层配置并尽量通过热更新立即生效（同时持久化到 config.json），保存前会自动备份旧值供回滚。可直接保存之前用 journey_editor_prompt_preview 暂存的草稿，也可直接传入 imageStyle、imageCast、imageStyleCast 一步修改并保存；支持 syncMatchedProfile=true 同步更新当前生图模型命中的方案。',
    parameters: {
      type: 'object',
      properties: {
        imageStyle: {
          type: 'string',
          description: '直接保存的新默认画风；不传任何提示词字段时默认保存已暂存的草稿。',
        },
        imageCast: {
          type: 'string',
          description: '直接保存的新出镜角色描述；传 "" 表示清空。',
        },
        imageStyleCast: {
          type: 'string',
          description: '直接保存的新出镜专属画风；传 "" 表示清空（回退到 imageStyle）。',
        },
        reason: {
          type: 'string',
          description: '本次保存的变更备注（写入历史备份，方便日后识别回滚）。',
        },
        expectedBaseHash: {
          type: 'string',
          description: '可选防并发校验值（来自 read 或 preview 返回的 baseHash）；若当前配置已被外部改动则拒绝覆盖。',
        },
        force: {
          type: 'boolean',
          description: '当草稿基准与当前配置发生外部漂移时，传 true 强制覆盖保存；默认 false。',
        },
        syncMatchedProfile: {
          type: 'boolean',
          description: '传 true 且当前生图模型命中了某套已保存方案时，同步把新提示词写回该模型方案；默认 false。',
        },
      },
      additionalProperties: false,
    },
    tags: ['write', 'act'],
    summary: {
      zh: '保存生图提示词修改并自动备份旧版本，热更新立即生效。',
      en: 'Save image prompt changes with automatic backup and live hot-apply.',
    },
  },
  {
    name: 'journey_editor_prompt_history',
    description: '查看『大肥鱼环游世界』生图提示词的历史备份快照列表（含手动保存、方案切换、自动随模型切换与回滚记录），或按 snapshotId 查看某一条备份的完整内容及与当前生效配置的差异。',
    parameters: {
      type: 'object',
      properties: {
        limit: {
          type: 'integer',
          minimum: 1,
          maximum: 50,
          description: '返回的最近备份条数，默认 10，最多 50。',
        },
        snapshotId: {
          type: 'string',
          description: '可选：指定某条快照 ID，返回该快照的完整三字段内容及与当前配置的对比。',
        },
      },
      additionalProperties: false,
    },
    tags: ['read'],
    summary: {
      zh: '查询生图提示词的备份历史列表或指定快照详情。',
      en: 'List backup snapshots or inspect a specific snapshot in detail.',
    },
  },
  {
    name: 'journey_editor_prompt_rollback',
    description: '将『大肥鱼环游世界』生图提示词回滚到历史备份版本。省略 snapshotId 时默认回滚到最近一次修改前的状态；支持 previewOnly=true 先预览回滚对比再执行。正式回滚前会自动把当前配置备份为一条新快照，确保回滚操作本身也可撤销。',
    parameters: {
      type: 'object',
      properties: {
        snapshotId: {
          type: 'string',
          description: '要回滚的目标快照 ID（来自 journey_editor_prompt_history）；省略时默认使用最新一条备份。',
        },
        target: {
          type: 'string',
          enum: ['before', 'after'],
          description: '恢复该快照记录的修改前状态（before，默认）或修改后状态（after）。',
        },
        previewOnly: {
          type: 'boolean',
          description: '传 true 仅预览回滚对比，不写入配置；默认 false。',
        },
        reason: {
          type: 'string',
          description: '可选回滚备注说明。',
        },
      },
      additionalProperties: false,
    },
    tags: ['write', 'act'],
    summary: {
      zh: '将生图提示词回滚到指定或上一份备份快照（支持仅预览对比）。',
      en: 'Rollback Journey image prompts to a previous backup snapshot (with preview mode).',
    },
  },
  {
    name: 'journey_editor_prompt_profiles',
    description: '查看为不同生图模型保存的提示词方案列表，展示当前『大肥鱼环游世界』正在使用的生图模型及其最佳匹配方案；传入 profileId 时返回该方案的完整提示词内容与当前生效配置的差异对比。',
    parameters: {
      type: 'object',
      properties: {
        profileId: {
          type: 'string',
          description: '可选：查看指定方案 ID 的完整提示词内容及与当前生效配置的差异。',
        },
      },
      additionalProperties: false,
    },
    tags: ['read', 'snapshot'],
    summary: {
      zh: '列出所有多模型生图提示词方案或查看某套方案详情。',
      en: 'List all per-model image prompt profiles or inspect one in detail.',
    },
  },
  {
    name: 'journey_editor_prompt_profile_save',
    description: '新增或更新一套绑定特定生图模型的提示词方案。可以传 bindCurrentModel=true 自动绑定当前生图模型、fromCurrent=true 从当前生效提示词复制三项内容，或直接指定 matchModel/matchPreset/matchProtocol 与三项提示词。开启自动切换后，切换生图模型时会自动套用匹配的方案。',
    parameters: {
      type: 'object',
      properties: {
        profileId: {
          type: 'string',
          description: '方案唯一 ID（如 kolors、qwen、doubao、comfyui-anime）；新建时省略将自动生成。',
        },
        name: {
          type: 'string',
          description: '方案显示名称（如「Kolors 写实+二次元」「千问水彩风」）。',
        },
        matchModel: {
          type: 'string',
          description: '绑定的模型名匹配规则，支持精确名、子串或通配符 *（如 Kwai-Kolors/Kolors、qwen-image*、doubao-seedream*）；留空不限模型名。',
        },
        matchPreset: {
          type: 'string',
          enum: ['', 'custom', 'doubao', 'openai', 'qwen'],
          description: '绑定的云端预设（doubao / openai / qwen / custom）；留空不限预设。',
        },
        matchProtocol: {
          type: 'string',
          enum: ['', 'openai', 'comfyui'],
          description: '绑定的生图协议（openai 云端 / comfyui 本地）；留空不限协议。',
        },
        matchApi: {
          type: 'string',
          description: '可选：接口地址包含的域名或关键字（如 siliconflow.cn、dashscope.aliyuncs.com）。',
        },
        bindCurrentModel: {
          type: 'boolean',
          description: '传 true 时自动以当前生图模型的协议/预设/模型名作为绑定规则（显式传入的 match* 字段优先覆盖）。',
        },
        fromCurrent: {
          type: 'boolean',
          description: '传 true 时以当前生效的三项提示词作为底稿（显式传入的提示词字段优先覆盖）。',
        },
        imageStyle: {
          type: 'string',
          description: '该方案的默认画风提示词；传 "" 表示清空。',
        },
        imageCast: {
          type: 'string',
          description: '该方案的出镜角色描述；传 "" 表示清空。',
        },
        imageStyleCast: {
          type: 'string',
          description: '该方案的出镜专属画风；传 "" 表示清空（回退到 imageStyle）。',
        },
        note: {
          type: 'string',
          description: '可选方案说明备注。',
        },
        applyNow: {
          type: 'boolean',
          description: '保存方案后是否立即热更新应用到当前『大肥鱼环游世界』配置；默认 false。',
        },
      },
      additionalProperties: false,
    },
    tags: ['write'],
    summary: {
      zh: '新建或更新指定生图模型的提示词方案（支持一键绑定当前模型）。',
      en: 'Create or update a prompt profile bound to a specific image model.',
    },
  },
  {
    name: 'journey_editor_prompt_profile_apply',
    description: '将某套已保存的模型提示词方案应用到『大肥鱼环游世界』（省略 profileId 时自动匹配当前生图模型对应的方案）。支持 previewOnly=true 先查看切换前后对比；正式应用时热更新立即生效并自动备份旧值。',
    parameters: {
      type: 'object',
      properties: {
        profileId: {
          type: 'string',
          description: '要应用的方案 ID；省略时自动按当前生图模型匹配最佳方案。',
        },
        previewOnly: {
          type: 'boolean',
          description: '传 true 仅预览应用后的差异对比，不写入配置；默认 false。',
        },
        reason: {
          type: 'string',
          description: '可选变更备注说明。',
        },
      },
      additionalProperties: false,
    },
    tags: ['write', 'act'],
    summary: {
      zh: '应用指定或当前模型匹配的提示词方案（支持先预览对比）。',
      en: 'Apply a saved prompt profile (or auto-match current model) with optional preview.',
    },
  },
  {
    name: 'journey_editor_prompt_profile_delete',
    description: '删除一套已保存的模型提示词方案（仅删除方案条目，不影响当前生效的生图提示词和历史备份快照）。',
    parameters: {
      type: 'object',
      properties: {
        profileId: {
          type: 'string',
          description: '要删除的方案 ID。',
        },
      },
      required: ['profileId'],
      additionalProperties: false,
    },
    tags: ['write'],
    summary: {
      zh: '删除指定 ID 的模型提示词方案。',
      en: 'Delete a saved per-model prompt profile by ID.',
    },
  },
]);

function assertOptionalBoolean(args, key) {
  if (Object.hasOwn(args, key) && args[key] !== undefined && typeof args[key] !== 'boolean') {
    throw new TypeError(`${key} 必须是布尔值`);
  }
}

function assertOptionalString(args, key) {
  if (Object.hasOwn(args, key) && args[key] !== undefined && typeof args[key] !== 'string') {
    throw new TypeError(`${key} 必须是字符串`);
  }
}

function okJson(payload) {
  return { text: JSON.stringify(payload, null, 2) };
}

function failText(message) {
  return { failed: true, text: message };
}

function makeTool(declaration, handler) {
  const { summary, ...schema } = declaration;
  return {
    ...structuredClone(schema),
    handler: async (args) => {
      try {
        const safeArgs = args === undefined ? {} : args;
        assertAllowedKeys(safeArgs, Object.keys(schema.parameters.properties));
        return await handler(safeArgs);
      } catch (error) {
        return failText(error instanceof Error ? error.message : String(error));
      }
    },
  };
}

/**
 * 共享业务服务：供 Agent 工具与 WebUI 面板 RPC 共用同一套校验、热更新与备份逻辑。
 */
export function createPromptEditorService({
  bridge,
  store,
  getConfig = () => ({}),
  onAfterWrite,
}) {
  function isAutoSwitchEnabled() {
    return getConfig()?.autoSwitchByModel !== false;
  }

  function buildMatchedInfo(profiles, backend, currentFields) {
    const matched = matchProfileForBackend(profiles, backend);
    if (!matched) return null;
    const diff = buildPromptDiff(currentFields, matched.profile.fields);
    return {
      profileId: matched.profile.id,
      name: matched.profile.name,
      score: matched.score,
      matchDescription: describeMatchRule(matched.profile.match),
      inSync: !diff.hasChanges,
      diffFields: diff.changedFields,
    };
  }

  async function readState() {
    const current = await bridge.readPrompts();
    const baseHash = computeFieldsHash(current.fields);
    const draft = store.loadDraft();
    const history = store.loadHistory();
    const profiles = store.loadProfiles();
    const syncState = store.loadSyncState();
    const latest = history[0] ?? null;

    const draftInfo = draft
      ? {
          exists: true,
          updatedAt: draft.updatedAt,
          reason: draft.reason || undefined,
          changedFields: Object.keys(draft.patch),
          baseDrifted: Boolean(draft.baseHash && draft.baseHash !== baseHash),
        }
      : { exists: false };

    return {
      source: current.source,
      liveConnected: current.liveConnected,
      ...(current.webUrl ? { webUrl: current.webUrl } : {}),
      ...(current.rpcError ? { rpcNotice: `当前未能连接运行中的大肥鱼环游世界面板，已从 config.json 读取：${current.rpcError}` } : {}),
      baseHash,
      activeBackend: current.backend,
      matchedProfile: buildMatchedInfo(profiles, current.backend, current.fields),
      autoSwitchByModel: isAutoSwitchEnabled(),
      ...(syncState.lastAutoSwitch ? { lastAutoSwitch: syncState.lastAutoSwitch } : {}),
      fields: current.fields,
      effectiveStyleNote: effectiveCastStyleNote(current.fields),
      draft: draftInfo,
      profileCount: profiles.length,
      historyCount: history.length,
      latestSnapshotId: latest?.id ?? null,
    };
  }

  async function previewChanges(args = {}) {
    assertOptionalString(args, 'reason');
    assertOptionalBoolean(args, 'stage');
    assertOptionalBoolean(args, 'mergeWithDraft');
    assertOptionalBoolean(args, 'discardDraft');

    const incomingPatch = extractPromptPatch(args, { allowEmpty: true });
    const hasIncomingFields = Object.keys(incomingPatch).length > 0;

    if (args.discardDraft === true) {
      if (hasIncomingFields) {
        throw new TypeError('discardDraft=true 时不能同时传入提示词字段');
      }
      const cleared = store.clearDraft();
      return {
        discarded: cleared,
        message: cleared ? '已清空待保存草稿。' : '当前没有待保存草稿。',
      };
    }

    const current = await bridge.readPrompts();
    const baseHash = computeFieldsHash(current.fields);
    const existingDraft = store.loadDraft();
    const shouldStage = args.stage !== false;

    if (!hasIncomingFields) {
      if (!existingDraft) {
        return {
          source: current.source,
          liveConnected: current.liveConnected,
          activeBackend: current.backend,
          baseHash,
          hasDraft: false,
          hasChanges: false,
          fields: current.fields,
          changes: [],
          diffMarkdown: '当前没有待保存草稿，且未传入任何修改字段。',
        };
      }
      const proposed = applyPromptPatch(current.fields, existingDraft.patch);
      const diff = buildPromptDiff(current.fields, proposed);
      return {
        source: current.source,
        liveConnected: current.liveConnected,
        activeBackend: current.backend,
        baseHash,
        hasDraft: true,
        staged: true,
        draftUpdatedAt: existingDraft.updatedAt,
        draftBaseDrifted: Boolean(existingDraft.baseHash && existingDraft.baseHash !== baseHash),
        ...(existingDraft.reason ? { reason: existingDraft.reason } : {}),
        hasChanges: diff.hasChanges,
        changedFields: diff.changedFields,
        changes: diff.changes,
        before: current.fields,
        after: proposed,
        effectiveStyleNote: effectiveCastStyleNote(proposed),
        diffMarkdown: diff.diffMarkdown,
      };
    }

    const baseForMerge = args.mergeWithDraft === true && existingDraft
      ? applyPromptPatch(current.fields, existingDraft.patch)
      : current.fields;
    const proposed = applyPromptPatch(baseForMerge, incomingPatch);
    const diff = buildPromptDiff(current.fields, proposed);

    const effectivePatch = {};
    for (const field of PROMPT_FIELDS) {
      if (proposed[field] !== current.fields[field]) {
        effectivePatch[field] = proposed[field];
      }
    }

    let staged = false;
    const reasonText = typeof args.reason === 'string'
      ? args.reason.trim()
      : (args.mergeWithDraft === true && existingDraft?.reason ? existingDraft.reason : '');

    if (shouldStage) {
      if (diff.hasChanges) {
        store.saveDraft({
          baseHash,
          patch: effectivePatch,
          reason: reasonText,
        });
        staged = true;
      } else {
        store.clearDraft();
      }
    }

    return {
      source: current.source,
      liveConnected: current.liveConnected,
      activeBackend: current.backend,
      baseHash,
      staged,
      ...(reasonText ? { reason: reasonText } : {}),
      hasChanges: diff.hasChanges,
      changedFields: diff.changedFields,
      changes: diff.changes,
      before: current.fields,
      after: proposed,
      effectiveStyleNote: effectiveCastStyleNote(proposed),
      diffMarkdown: diff.diffMarkdown,
      nextStep: diff.hasChanges
        ? (staged ? '修改已暂存为草稿；确认无误后可直接调用 journey_editor_prompt_save 保存生效。' : '当前为纯预览模式（未暂存草稿）；如需保存请调用 journey_editor_prompt_save 并传入字段。')
        : '修改后与当前配置一致，无需保存。',
    };
  }

  async function saveChanges(args = {}) {
    assertOptionalString(args, 'reason');
    assertOptionalString(args, 'expectedBaseHash');
    assertOptionalBoolean(args, 'force');
    assertOptionalBoolean(args, 'syncMatchedProfile');

    const directPatch = extractPromptPatch(args, { allowEmpty: true });
    const hasDirectPatch = Object.keys(directPatch).length > 0;
    const draft = store.loadDraft();

    if (!hasDirectPatch && !draft) {
      throw new Error('没有可保存的内容：请先调用 journey_editor_prompt_preview 暂存修改，或在 journey_editor_prompt_save 中直接传入要修改的字段。');
    }

    const current = await bridge.readPrompts();
    const currentHash = computeFieldsHash(current.fields);

    if (args.expectedBaseHash && args.expectedBaseHash !== currentHash) {
      throw new Error(
        `保存已中止：当前生图提示词配置已发生变化（期望基准 ${args.expectedBaseHash}，当前为 ${currentHash}）。请先重新读取并预览对比后再保存。`,
      );
    }

    if (!hasDirectPatch && draft?.baseHash && draft.baseHash !== currentHash && args.force !== true) {
      throw new Error(
        `保存已中止：自上次预览暂存草稿后，底层配置已被外部改动（草稿基准 ${draft.baseHash}，当前为 ${currentHash}）。请先调用 journey_editor_prompt_preview 重新对比确认，或传 force=true 强制覆盖。`,
      );
    }

    const activePatch = hasDirectPatch ? directPatch : draft.patch;
    const proposed = applyPromptPatch(current.fields, activePatch);
    const diff = buildPromptDiff(current.fields, proposed);

    if (!diff.hasChanges) {
      store.clearDraft();
      return {
        saved: false,
        unchanged: true,
        source: current.source,
        liveApplied: false,
        activeBackend: current.backend,
        fields: current.fields,
        message: '目标内容与当前生效配置完全一致，未执行写入，也未新增备份。',
      };
    }

    const writePatch = {};
    for (const field of diff.changedFields) {
      writePatch[field] = proposed[field];
    }

    const writeResult = await bridge.writePrompts(writePatch);
    const finalDiff = buildPromptDiff(current.fields, writeResult.fields);
    const reasonText = typeof args.reason === 'string' && args.reason.trim()
      ? args.reason.trim()
      : (!hasDirectPatch && draft?.reason ? draft.reason : '');

    const snapshot = store.appendSnapshot({
      action: 'save',
      reason: reasonText,
      applyMode: writeResult.applyMode,
      modelLabel: writeResult.backend.displayLabel,
      changedFields: finalDiff.changedFields,
      before: current.fields,
      after: writeResult.fields,
    });
    store.clearDraft();

    let syncedProfileId = null;
    if (args.syncMatchedProfile === true) {
      const matched = matchProfileForBackend(store.loadProfiles(), writeResult.backend);
      if (matched) {
        store.upsertProfile({
          id: matched.profile.id,
          name: matched.profile.name,
          match: matched.profile.match,
          fields: writeResult.fields,
          note: matched.profile.note,
          synced: true,
        });
        syncedProfileId = matched.profile.id;
      }
    }

    onAfterWrite?.(writeResult.backend);

    return {
      saved: true,
      snapshotId: snapshot.id,
      createdAt: snapshot.createdAt,
      applyMode: writeResult.applyMode,
      liveApplied: writeResult.liveApplied,
      activeBackend: writeResult.backend,
      ...(syncedProfileId ? { syncedProfileId } : {}),
      ...(writeResult.webUrl ? { webUrl: writeResult.webUrl } : {}),
      ...(writeResult.rpcError ? { rpcNotice: writeResult.rpcError } : {}),
      note: writeResult.liveApplied
        ? '已实时写入运行中的『大肥鱼环游世界』并保存到 config.json，下一张生图立即生效。'
        : '已写入 config.json，但未连上运行中的『大肥鱼环游世界』面板，重启 Coopanion 或重启该 World 后生效。',
      ...(reasonText ? { reason: reasonText } : {}),
      changedFields: finalDiff.changedFields,
      changes: finalDiff.changes,
      fields: writeResult.fields,
      baseHash: computeFieldsHash(writeResult.fields),
      effectiveStyleNote: effectiveCastStyleNote(writeResult.fields),
      diffMarkdown: finalDiff.diffMarkdown,
    };
  }

  async function readHistory(args = {}) {
    if (Object.hasOwn(args, 'limit') && args.limit !== undefined) {
      if (!Number.isInteger(args.limit) || args.limit < 1 || args.limit > 50) {
        throw new TypeError('limit 必须是 1 到 50 之间的整数');
      }
    }
    assertOptionalString(args, 'snapshotId');

    const history = store.loadChangeHistory();
    if (args.snapshotId) {
      const target = history.find((item) => item.id === args.snapshotId);
      if (!target) {
        throw new Error(`未找到快照：${args.snapshotId}`);
      }
      if (PROFILE_EDIT_ACTIONS.has(target.action)) return { snapshot: target, canRollback: false };
      const current = await bridge.readPrompts();
      const diffToBefore = buildPromptDiff(current.fields, target.before);
      const diffToAfter = buildPromptDiff(current.fields, target.after);
      return {
        snapshot: target,
        currentFields: current.fields,
        rollbackToBeforeDiff: {
          hasChanges: diffToBefore.hasChanges,
          changedFields: diffToBefore.changedFields,
          diffMarkdown: diffToBefore.diffMarkdown,
        },
        rollbackToAfterDiff: {
          hasChanges: diffToAfter.hasChanges,
          changedFields: diffToAfter.changedFields,
          diffMarkdown: diffToAfter.diffMarkdown,
        },
      };
    }

    const limit = args.limit ?? 10;
    const offset = args.offset ?? 0;
    if (!Number.isSafeInteger(offset) || offset < 0) throw new TypeError('offset 必须是非负整数');
    const entries = history.slice(offset, offset + limit).map((item) => ({
      snapshotId: item.id,
      createdAt: item.createdAt,
      action: item.action,
      ...(item.reason ? { reason: item.reason } : {}),
      ...(item.profileName ? { profileName: item.profileName } : {}),
      ...(item.profileId ? { profileId: item.profileId } : {}),
      ...(item.modelLabel ? { modelLabel: item.modelLabel } : {}),
      ...(item.restoredFrom ? { restoredFrom: item.restoredFrom } : {}),
      applyMode: item.applyMode,
      changedFields: item.changedFields,
      beforeSummary: {
        imageStyle: summarizeText(item.before.imageStyle),
        imageCast: summarizeText(item.before.imageCast),
        imageStyleCast: summarizeText(item.before.imageStyleCast),
      },
      afterSummary: {
        imageStyle: summarizeText(item.after.imageStyle),
        imageCast: summarizeText(item.after.imageCast),
        imageStyleCast: summarizeText(item.after.imageStyleCast),
      },
    }));

    return {
      total: history.length,
      showing: entries.length,
      snapshots: entries,
    };
  }

  async function rollbackPrompt(args = {}) {
    assertOptionalString(args, 'snapshotId');
    assertOptionalString(args, 'target');
    assertOptionalBoolean(args, 'previewOnly');
    assertOptionalString(args, 'reason');

    const targetSide = args.target ?? 'before';
    if (targetSide !== 'before' && targetSide !== 'after') {
      throw new TypeError('target 只能是 before 或 after');
    }

    const snapshot = store.getSnapshot(args.snapshotId);
    if (!snapshot) {
      throw new Error(
        args.snapshotId
          ? `未找到可回滚的备份快照：${args.snapshotId}`
          : '暂无历史备份快照，无法回滚。',
      );
    }

    if (PROFILE_EDIT_ACTIONS.has(snapshot.action)) {
      throw new Error('这条记录属于模型方案，只能在变更记录查看前后差异');
    }

    const current = await bridge.readPrompts();
    const desired = targetSide === 'after' ? snapshot.after : snapshot.before;
    const diff = buildPromptDiff(current.fields, desired);

    if (args.previewOnly === true) {
      return {
        previewOnly: true,
        targetSnapshotId: snapshot.id,
        targetSide,
        snapshotCreatedAt: snapshot.createdAt,
        hasChanges: diff.hasChanges,
        changedFields: diff.changedFields,
        changes: diff.changes,
        before: current.fields,
        after: desired,
        effectiveStyleNote: effectiveCastStyleNote(desired),
        diffMarkdown: diff.diffMarkdown,
      };
    }

    if (!diff.hasChanges) {
      return {
        rolledBack: false,
        unchanged: true,
        targetSnapshotId: snapshot.id,
        targetSide,
        fields: current.fields,
        message: '当前生效配置已经与目标备份版本一致，无需回滚。',
      };
    }

    const writePatch = {};
    for (const field of diff.changedFields) {
      writePatch[field] = desired[field];
    }

    const writeResult = await bridge.writePrompts(writePatch);
    const finalDiff = buildPromptDiff(current.fields, writeResult.fields);
    const reasonText = typeof args.reason === 'string' && args.reason.trim()
      ? args.reason.trim()
      : `回滚到 ${snapshot.id}（${targetSide === 'after' ? '修改后' : '修改前'}）`;

    const backupSnapshot = store.appendSnapshot({
      action: 'rollback',
      reason: reasonText,
      applyMode: writeResult.applyMode,
      restoredFrom: `${snapshot.id}:${targetSide}`,
      modelLabel: writeResult.backend.displayLabel,
      changedFields: finalDiff.changedFields,
      before: current.fields,
      after: writeResult.fields,
    });
    store.clearDraft();
    onAfterWrite?.(writeResult.backend);

    return {
      rolledBack: true,
      restoredFromSnapshotId: snapshot.id,
      targetSide,
      newBackupSnapshotId: backupSnapshot.id,
      createdAt: backupSnapshot.createdAt,
      applyMode: writeResult.applyMode,
      liveApplied: writeResult.liveApplied,
      ...(writeResult.webUrl ? { webUrl: writeResult.webUrl } : {}),
      ...(writeResult.rpcError ? { rpcNotice: writeResult.rpcError } : {}),
      note: writeResult.liveApplied
        ? '已完成回滚并实时热更新生效，回滚前的状态已自动备份为新快照。'
        : '已将回滚结果写入 config.json，但未连上运行中的『大肥鱼环游世界』面板，重启后生效。',
      changedFields: finalDiff.changedFields,
      changes: finalDiff.changes,
      fields: writeResult.fields,
      baseHash: computeFieldsHash(writeResult.fields),
      effectiveStyleNote: effectiveCastStyleNote(writeResult.fields),
      diffMarkdown: finalDiff.diffMarkdown,
    };
  }

  async function listProfiles(args = {}) {
    assertOptionalString(args, 'profileId');

    const current = await bridge.readPrompts();
    const profiles = store.loadProfiles();
    const best = matchProfileForBackend(profiles, current.backend);

    if (args.profileId) {
      const target = profiles.find((p) => p.id === args.profileId);
      if (!target) {
        throw new Error(`未找到模型提示词方案：${args.profileId}`);
      }
      const diff = buildPromptDiff(current.fields, target.fields);
      const score = scoreProfileForBackend(target, current.backend);
      return {
        activeBackend: current.backend,
        profile: {
          ...target,
          matchDescription: describeMatchRule(target.match),
          matchesCurrentBackend: score !== null,
          isBestMatch: best?.profile.id === target.id,
          inSyncWithActive: !diff.hasChanges,
        },
        diffAgainstActive: {
          hasChanges: diff.hasChanges,
          changedFields: diff.changedFields,
          changes: diff.changes,
          diffMarkdown: diff.diffMarkdown,
        },
      };
    }

    return {
      activeBackend: current.backend,
      autoSwitchByModel: isAutoSwitchEnabled(),
      matchedProfile: buildMatchedInfo(profiles, current.backend, current.fields),
      total: profiles.length,
      profiles: profiles.map((p) => {
        const score = scoreProfileForBackend(p, current.backend);
        const diff = buildPromptDiff(current.fields, p.fields);
        return {
          profileId: p.id,
          name: p.name,
          match: p.match,
          matchDescription: describeMatchRule(p.match),
          autoMatchEnabled: hasMatchCriteria(p.match),
          matchesCurrentBackend: score !== null,
          isBestMatch: best?.profile.id === p.id,
          inSyncWithActive: !diff.hasChanges,
          diffFields: diff.changedFields,
          note: p.note || undefined,
          updatedAt: p.updatedAt,
          fields: p.fields,
          fieldsSummary: {
            imageStyle: summarizeText(p.fields.imageStyle),
            imageCast: summarizeText(p.fields.imageCast),
            imageStyleCast: summarizeText(p.fields.imageStyleCast),
          },
        };
      }),
    };
  }

  async function saveProfile(args = {}) {
    assertOptionalString(args, 'profileId');
    assertOptionalString(args, 'name');
    assertOptionalString(args, 'matchModel');
    assertOptionalString(args, 'matchPreset');
    assertOptionalString(args, 'matchProtocol');
    assertOptionalString(args, 'matchApi');
    assertOptionalString(args, 'note');
    assertOptionalBoolean(args, 'bindCurrentModel');
    assertOptionalBoolean(args, 'fromCurrent');
    assertOptionalBoolean(args, 'applyNow');

    const incomingFields = extractPromptPatch(args, { allowEmpty: true });
    const hasIncomingFields = Object.keys(incomingFields).length > 0;
    const current = await bridge.readPrompts();

    const existing = args.profileId ? store.getProfile(args.profileId.trim()) : null;

    if (!existing && !hasIncomingFields && args.fromCurrent !== true) {
      throw new TypeError('新建方案时，请至少提供 imageStyle/imageCast/imageStyleCast 之一，或传 fromCurrent=true 复制当前配置');
    }

    const baseMatch = args.bindCurrentModel === true
      ? buildMatchRuleFromBackend(current.backend)
      : (existing?.match ?? { model: '', preset: '', protocol: '', api: '' });

    const mergedMatch = normalizeMatchRule({
      model: Object.hasOwn(args, 'matchModel') && args.matchModel !== undefined ? args.matchModel : baseMatch.model,
      preset: Object.hasOwn(args, 'matchPreset') && args.matchPreset !== undefined ? args.matchPreset : baseMatch.preset,
      protocol: Object.hasOwn(args, 'matchProtocol') && args.matchProtocol !== undefined ? args.matchProtocol : baseMatch.protocol,
      api: Object.hasOwn(args, 'matchApi') && args.matchApi !== undefined ? args.matchApi : baseMatch.api,
    });

    const baseFields = args.fromCurrent === true
      ? current.fields
      : (existing?.fields ?? { imageStyle: '', imageCast: '', imageStyleCast: '' });
    const finalFields = applyPromptPatch(baseFields, incomingFields);

    const displayName = (typeof args.name === 'string' && args.name.trim())
      ? args.name.trim()
      : (existing?.name || mergedMatch.model || mergedMatch.preset || mergedMatch.protocol || current.backend.displayLabel);

    const profileId = args.profileId && args.profileId.trim()
      ? validateProfileId(args.profileId)
      : slugifyProfileId(mergedMatch.model || mergedMatch.preset || displayName || 'model');

    const noteText = Object.hasOwn(args, 'note') && args.note !== undefined
      ? args.note.trim()
      : (existing?.note ?? '');

    const { profile, created, snapshot } = store.upsertProfile({
      id: profileId,
      name: displayName,
      match: mergedMatch,
      fields: finalFields,
      note: noteText,
    });

    let applyResult = null;
    if (args.applyNow === true) {
      applyResult = await applyProfile({
        profileId: profile.id,
        reason: `保存并应用方案「${profile.name}」`,
      });
    }

    return {
      saved: true,
      created,
      profileId: profile.id,
      ...(snapshot ? { snapshotId: snapshot.id } : {}),
      profile: {
        ...profile,
        matchDescription: describeMatchRule(profile.match),
      },
      activeBackend: current.backend,
      matchesCurrentBackend: scoreProfileForBackend(profile, current.backend) !== null,
      ...(applyResult ? { applyResult } : {}),
    };
  }

  async function applyProfile(args = {}) {
    assertOptionalString(args, 'profileId');
    assertOptionalBoolean(args, 'previewOnly');
    assertOptionalString(args, 'reason');

    const current = await bridge.readPrompts();
    const profiles = store.loadProfiles();

    let target;
    let matchedAutomatically = false;
    if (args.profileId && args.profileId.trim()) {
      target = profiles.find((p) => p.id === args.profileId.trim());
      if (!target) {
        throw new Error(`未找到模型提示词方案：${args.profileId}`);
      }
    } else {
      const matched = matchProfileForBackend(profiles, current.backend);
      if (!matched) {
        throw new Error(
          `当前生图模型「${current.backend.displayLabel}」没有匹配到已保存的提示词方案。请先用 journey_editor_prompt_profile_save 创建绑定方案，或显式传入 profileId。`,
        );
      }
      target = matched.profile;
      matchedAutomatically = true;
    }

    const diff = buildPromptDiff(current.fields, target.fields);

    if (args.previewOnly === true) {
      return {
        previewOnly: true,
        profileId: target.id,
        profileName: target.name,
        matchedAutomatically,
        activeBackend: current.backend,
        hasChanges: diff.hasChanges,
        changedFields: diff.changedFields,
        changes: diff.changes,
        before: current.fields,
        after: target.fields,
        effectiveStyleNote: effectiveCastStyleNote(target.fields),
        diffMarkdown: diff.diffMarkdown,
      };
    }

    if (!diff.hasChanges) {
      return {
        applied: false,
        unchanged: true,
        profileId: target.id,
        profileName: target.name,
        matchedAutomatically,
        activeBackend: current.backend,
        fields: current.fields,
        message: `当前生效提示词已经与方案「${target.name}」一致，无需重复写入。`,
      };
    }

    const writePatch = {};
    for (const field of diff.changedFields) {
      writePatch[field] = target.fields[field];
    }

    const writeResult = await bridge.writePrompts(writePatch);
    const finalDiff = buildPromptDiff(current.fields, writeResult.fields);
    const reasonText = typeof args.reason === 'string' && args.reason.trim()
      ? args.reason.trim()
      : `应用模型方案「${target.name}」（当前模型：${writeResult.backend.displayLabel}）`;

    const snapshot = store.appendSnapshot({
      action: 'profile-apply',
      reason: reasonText,
      applyMode: writeResult.applyMode,
      profileId: target.id,
      modelLabel: writeResult.backend.displayLabel,
      changedFields: finalDiff.changedFields,
      before: current.fields,
      after: writeResult.fields,
    });
    store.clearDraft();
    onAfterWrite?.(writeResult.backend);

    return {
      applied: true,
      profileId: target.id,
      profileName: target.name,
      matchedAutomatically,
      snapshotId: snapshot.id,
      createdAt: snapshot.createdAt,
      applyMode: writeResult.applyMode,
      liveApplied: writeResult.liveApplied,
      activeBackend: writeResult.backend,
      note: writeResult.liveApplied
        ? `已将方案「${target.name}」热更新应用到『大肥鱼环游世界』并保存到 config.json，下一张生图立即生效。`
        : `已将方案「${target.name}」写入 config.json，但未连上运行中面板，重启后生效。`,
      changedFields: finalDiff.changedFields,
      changes: finalDiff.changes,
      fields: writeResult.fields,
      baseHash: computeFieldsHash(writeResult.fields),
      effectiveStyleNote: effectiveCastStyleNote(writeResult.fields),
      diffMarkdown: finalDiff.diffMarkdown,
    };
  }

  async function deleteProfile(args = {}) {
    assertOptionalString(args, 'profileId');
    const id = typeof args.profileId === 'string' ? args.profileId.trim() : '';
    if (!id) throw new TypeError('profileId 不能为空');
    const deleted = store.deleteProfile(id);
    if (!deleted) {
      throw new Error(`未找到要删除的模型提示词方案：${id}`);
    }
    return {
      deleted: true,
      profileId: deleted.id,
      name: deleted.name,
      remainingCount: store.loadProfiles().length,
    };
  }

  return {
    readState,
    previewChanges,
    saveChanges,
    readHistory,
    rollbackPrompt,
    listProfiles,
    saveProfile,
    applyProfile,
    deleteProfile,
  };
}

export function createPromptTools(deps) {
  const service = deps.service ?? createPromptEditorService(deps);
  const [
    readDecl,
    previewDecl,
    saveDecl,
    historyDecl,
    rollbackDecl,
    profilesDecl,
    profileSaveDecl,
    profileApplyDecl,
    profileDeleteDecl,
  ] = TOOL_DESCRIPTIONS;

  return [
    makeTool(readDecl, async () => okJson(await service.readState())),
    makeTool(previewDecl, async (args) => okJson(await service.previewChanges(args))),
    makeTool(saveDecl, async (args) => okJson(await service.saveChanges(args))),
    makeTool(historyDecl, async (args) => okJson(await service.readHistory(args))),
    makeTool(rollbackDecl, async (args) => okJson(await service.rollbackPrompt(args))),
    makeTool(profilesDecl, async (args) => okJson(await service.listProfiles(args))),
    makeTool(profileSaveDecl, async (args) => okJson(await service.saveProfile(args))),
    makeTool(profileApplyDecl, async (args) => okJson(await service.applyProfile(args))),
    makeTool(profileDeleteDecl, async (args) => okJson(await service.deleteProfile(args))),
  ];
}
