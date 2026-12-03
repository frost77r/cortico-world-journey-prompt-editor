import { existsSync, watch } from 'node:fs';
import { dirname, basename } from 'node:path';
import { WATCH_DEBOUNCE_MS, WATCH_POLL_INTERVAL_MS } from './constants.mjs';
import { matchProfileForBackend } from './profiles.mjs';
import { buildPromptDiff } from './validation.mjs';

/**
 * 监听『大肥鱼环游世界』生图模型切换，并在命中模型提示词方案时自动热更新生效。
 *
 * 防误覆盖原则：
 * 1. 首次观测只记录当前模型签名，不覆盖现有提示词。
 * 2. 只有当模型签名（protocol + preset + effectiveModel）真正发生变化时才触发自动切换；
 *    同一模型下手动微调提示词不会被自动覆写。
 * 3. 自动切换前必定写入备份快照（action: 'auto-switch'），随时可回滚。
 */
export class ModelAutoSwitcher {
  constructor({
    bridge,
    store,
    isEnabled = () => true,
    debounceMs = WATCH_DEBOUNCE_MS,
    pollIntervalMs = WATCH_POLL_INTERVAL_MS,
  }) {
    this.bridge = bridge;
    this.store = store;
    this.isEnabled = isEnabled;
    this.debounceMs = debounceMs;
    this.pollIntervalMs = pollIntervalMs;
    this.watcher = null;
    this.pollTimer = null;
    this.debounceTimer = null;
    this.running = false;
    this.checking = false;
    this.pendingRecheck = false;
  }

  start() {
    if (this.running) return;
    this.running = true;

    const configDir = dirname(this.bridge.configPath);
    const configName = basename(this.bridge.configPath).toLowerCase();
    if (existsSync(configDir)) {
      try {
        this.watcher = watch(configDir, (_eventType, filename) => {
          if (!filename || String(filename).toLowerCase() === configName) {
            this.scheduleCheck();
          }
        });
        this.watcher.on('error', () => {
          // 监听异常时由轮询兜底，不崩溃主进程
        });
      } catch {
        this.watcher = null;
      }
    }

    if (this.pollIntervalMs > 0) {
      this.pollTimer = setInterval(() => {
        void this.checkNow({ trigger: 'poll' });
      }, this.pollIntervalMs);
      this.pollTimer.unref?.();
    }

    // 启动时做一次初始记录（不会覆盖当前提示词，除非上次已记录过不同模型）
    void this.checkNow({ trigger: 'boot' });
  }

  stop() {
    this.running = false;
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
    if (this.watcher) {
      try {
        this.watcher.close();
      } catch {
        // ignore
      }
      this.watcher = null;
    }
  }

  scheduleCheck() {
    if (!this.running) return;
    if (this.debounceTimer) clearTimeout(this.debounceTimer);
    this.debounceTimer = setTimeout(() => {
      this.debounceTimer = null;
      void this.checkNow({ trigger: 'watch' });
    }, this.debounceMs);
    this.debounceTimer.unref?.();
  }

  /**
   * 检查当前生图模型是否变化；如变化且启用了自动切换，则应用匹配方案。
   * 返回本次检查结果，方便测试与诊断。
   */
  async checkNow({ trigger = 'manual' } = {}) {
    if (this.checking) {
      this.pendingRecheck = true;
      return { status: 'busy' };
    }
    this.checking = true;
    try {
      let current;
      try {
        current = await this.bridge.readPrompts();
      } catch {
        return { status: 'read-failed' };
      }

      const backend = current.backend;
      const syncState = this.store.loadSyncState();
      const prevSig = syncState.lastSeenSignature;
      const prevLabel = syncState.lastSeenLabel;

      if (!prevSig) {
        this.store.saveSyncState({
          lastSeenSignature: backend.signature,
          lastSeenLabel: backend.displayLabel,
          lastAutoSwitch: syncState.lastAutoSwitch,
        });
        return { status: 'initialized', backend };
      }

      if (prevSig === backend.signature) {
        return { status: 'unchanged', backend };
      }

      // 模型确实变化了：先记下新签名，避免重复触发
      this.store.saveSyncState({
        lastSeenSignature: backend.signature,
        lastSeenLabel: backend.displayLabel,
        lastAutoSwitch: syncState.lastAutoSwitch,
      });

      if (!this.isEnabled()) {
        return { status: 'disabled', previousLabel: prevLabel, backend };
      }

      const profiles = this.store.loadProfiles();
      const matched = matchProfileForBackend(profiles, backend);
      if (!matched) {
        return { status: 'no-match', previousLabel: prevLabel, backend };
      }

      const diff = buildPromptDiff(current.fields, matched.profile.fields);
      if (!diff.hasChanges) {
        return {
          status: 'already-synced',
          profileId: matched.profile.id,
          profileName: matched.profile.name,
          backend,
        };
      }

      const patch = {};
      for (const field of diff.changedFields) {
        patch[field] = matched.profile.fields[field];
      }

      const writeResult = await this.bridge.writePrompts(patch);
      const finalDiff = buildPromptDiff(current.fields, writeResult.fields);
      const reason = `检测到生图模型切换（${prevLabel || prevSig} → ${backend.displayLabel}），自动应用方案「${matched.profile.name}」`;

      const snapshot = this.store.appendSnapshot({
        action: 'auto-switch',
        reason,
        applyMode: writeResult.applyMode,
        profileId: matched.profile.id,
        modelLabel: backend.displayLabel,
        changedFields: finalDiff.changedFields,
        before: current.fields,
        after: writeResult.fields,
      });
      this.store.clearDraft();

      const autoSwitchRecord = {
        at: snapshot.createdAt,
        trigger,
        fromModel: prevLabel || prevSig,
        toModel: backend.displayLabel,
        profileId: matched.profile.id,
        profileName: matched.profile.name,
        snapshotId: snapshot.id,
        liveApplied: writeResult.liveApplied,
      };
      this.store.saveSyncState({
        lastSeenSignature: backend.signature,
        lastSeenLabel: backend.displayLabel,
        lastAutoSwitch: autoSwitchRecord,
      });

      return {
        status: 'switched',
        ...autoSwitchRecord,
        changedFields: finalDiff.changedFields,
      };
    } finally {
      this.checking = false;
      if (this.pendingRecheck && this.running) {
        this.pendingRecheck = false;
        this.scheduleCheck();
      }
    }
  }
}
