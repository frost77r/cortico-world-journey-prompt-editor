import { createHash } from 'node:crypto';
import { readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { compileModules, defaultDocument, migrateLegacy, MODULE_FILE, validateDocument } from './modules.mjs';
import { writeJsonAtomic } from './store.mjs';
import { assertAllowedKeys, assertPlainObject } from './validation.mjs';

const sample = {
  city: 'Hangzhou', place: 'West Lake', weather: 'light rain', season: 'autumn',
  activity: 'walking by the lake', mood: 'quiet curiosity', time: 'late afternoon', subject: 'ground',
};

function readJson(path, fallback) {
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return fallback;
    throw error;
  }
}

function revision(document) {
  return document === null ? null
    : createHash('sha256').update(JSON.stringify(document)).digest('hex');
}

export function createModulePanel(store, bridge, { moduleOnly } = {}) {
  const normalize = moduleOnly ?? validateDocument;
  const path = join(store.storeDir, MODULE_FILE);
  const draftPath = join(store.storeDir, 'prompt-module-draft.json');
  const templatePath = join(store.storeDir, 'module-templates.json');
  const readDocument = () => {
    const saved = readJson(path, null);
    return saved === null ? null : validateDocument(saved);
  };

  const invoke = async (method, args) => {
    if (method === 'load') {
      const saved = readDocument();
      let backend = null;
      let defaults = defaultDocument();
      try {
        if (!moduleOnly) {
          const state = await bridge.readPrompts();
          backend = state.backend;
          if (Object.values(state.fields).some(Boolean)) defaults = migrateLegacy(state.fields);
        }
      } catch {
        // 模块仍可离线编辑。
      }
      const document = normalize(saved ?? defaults);
      const pending = readJson(draftPath, null);
      return { document, revision: revision(saved), reviewRevision: revision(document),
        pending: pending ? { ...pending, revision: revision(pending.document) } : null, templates: readJson(templatePath, {}), model: backend?.model ?? '' };
    }
    if (method === 'readModules') {
      assertPlainObject(args);
      assertAllowedKeys(args, []);
      const state = await invoke('load', {});
      const pending = state.pending?.base === state.reviewRevision ? state.pending.document : null;
      return { document: state.document, pending, revision: revision(pending ?? state.document), model: state.model };
    }
    if (method === 'stageModules') {
      assertPlainObject(args);
      assertAllowedKeys(args, ['revision', 'changes', 'remove', 'order']);
      const state = await invoke('load', {});
      const currentPending = readJson(draftPath, null);
      const base = currentPending?.base === state.reviewRevision ? currentPending.document : state.document;
      if (args.revision !== revision(base) || revision(readDocument()) !== state.revision) {
        throw new Error('当前配置或草稿已变化，请重新读取');
      }
      const { changes = [], remove = [], order } = args;
      if (![changes, remove].every((list) => Array.isArray(list) && list.length <= 256)) {
        throw new Error('修改和删除列表无效');
      }
      const items = new Map(base.modules.map((item) => [item.id, item]));
      for (const id of remove) {
        if (!items.delete(id)) throw new Error('删除项必须是已存在的模块标识');
      }
      for (const change of changes) {
        assertPlainObject(change);
        assertAllowedKeys(change, ['id', 'name', 'prompt', 'category', 'scope', 'mode', 'enabled', 'priority', 'candidates']);
        if (typeof change.id !== 'string') throw new Error('缺少模块标识');
        items.set(change.id, { ...items.get(change.id), ...change });
      }
      if (order !== undefined && (!Array.isArray(order) || order.length !== items.size ||
          new Set(order).size !== items.size || order.some((id) => !items.has(id)))) {
        throw new Error('排序需包含更新后所有模块的唯一标识');
      }
      const document = normalize({ ...base, modules: [...(order ?? items.keys())].map((id) => items.get(id)) });
      if (revision(document) === revision(base)) throw new Error('没有需要暂存的改动');
      writeJsonAtomic(draftPath, { base: state.reviewRevision, document });
      return { pending: true, revision: revision(document), message: '请在提示词模块面板审阅并保存 AI 草稿' };
    }
    if (method === 'discardPending') {
      const pending = readJson(draftPath, null);
      if (!pending || args.revision !== revision(pending.document)) throw new Error('草稿已变化，请刷新');
      rmSync(draftPath);
      return { ok: true };
    }
    if (method === 'defaults') return normalize(defaultDocument());
    if (method === 'previous') {
      const previous = readJson(join(store.storeDir, 'prompt-modules.previous.json'), null);
      if (!previous) throw new Error('暂无上一版模块。');
      return normalize(previous);
    }
    if (method === 'save') {
      const document = normalize(args.document);
      const previous = readDocument();
      if (args.pendingRevision) {
        const state = await invoke('load', {});
        if (!state.pending || state.pending.base !== state.reviewRevision ||
            args.pendingRevision !== revision(state.pending.document) ||
            args.pendingRevision !== revision(document) || revision(readDocument()) !== state.revision) {
          throw new Error('AI 草稿或原配置已变化，请刷新后重新审阅');
        }
      }
      if (args.revision !== revision(previous)) throw new Error('配置已变化，请刷新后重新审阅');
      if (previous) writeJsonAtomic(join(store.storeDir, 'prompt-modules.previous.json'), previous);
      writeJsonAtomic(path, document);
      if (args.pendingRevision) rmSync(draftPath, { force: true });
      return { document, revision: revision(document) };
    }
    if (method === 'template') {
      const name = typeof args.name === 'string' ? args.name.trim() : '';
      if (!name || name.length > 80 || Object.hasOwn(Object.prototype, name) || name === 'prototype') {
        throw new Error('模板名称无效');
      }
      const entries = readJson(templatePath, {});
      if (args.remove) delete entries[name];
      else entries[name] = normalize(args.document);
      if (Object.keys(entries).length > 50) throw new Error('最多可保存 50 套模板');
      writeJsonAtomic(templatePath, entries);
      return entries;
    }
    if (method === 'validate') return normalize(args.document);
    if (method === 'preview' || method === 'test') {
      const document = validateDocument(args.document);
      if (typeof args.cast !== 'boolean') throw new Error('请选择有人出镜或纯风景');
      if (method === 'test') {
        if (typeof args.expectedPrompt !== 'string' || !args.expectedPrompt ||
            typeof args.expectedModel !== 'string' || typeof args.expectedCaptureKey !== 'string') {
          throw new Error('请先生成当前场景预览');
        }
        return bridge.moduleRequest('moduleTest', [document, args.cast, args.expectedPrompt, args.expectedModel, args.expectedCaptureKey]);
      }
      try {
        return { ...await bridge.moduleRequest('modulePreview', [document, args.cast]), live: true };
      } catch (error) {
        let legacy;
        if (document.strategy === 'combined') {
          try {
            legacy = (await bridge.readPrompts()).fields;
          } catch {
            throw new Error('暂时读不到 Journey 的原三项配置，无法预览组合提示词');
          }
        }
        return { ...compileModules(document, sample, { cast: args.cast, seed: sample.place, legacy }),
          live: false, reason: error.message };
      }
    }
    throw new Error('未知的提示词模块操作');
  };
  return invoke;
}
