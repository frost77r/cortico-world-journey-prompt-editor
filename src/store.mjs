import { randomUUID } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import {
  DEFAULT_MAX_SNAPSHOTS,
  MAX_SNAPSHOTS_LIMIT,
  MIN_SNAPSHOTS,
  WORLD_ID,
} from './constants.mjs';
import { normalizeStoredProfile } from './profiles.mjs';
import { buildPromptDiff, isPlainObject, readPromptFieldsFromObject } from './validation.mjs';

export const PROFILE_EDIT_ACTIONS = new Set(['profile-create', 'profile-edit', 'profile-sync']);
const VALID_ACTIONS = new Set(['save', 'rollback', 'profile-apply', 'auto-switch', ...PROFILE_EDIT_ACTIONS]);

export function writeJsonAtomic(filePath, data) {
  mkdirSync(dirname(filePath), { recursive: true });
  const suffix = `${process.pid}-${randomUUID()}`;
  const tmpPath = `${filePath}.tmp-${suffix}`;
  const bakPath = `${filePath}.bak-${suffix}`;
  const serialized = `${JSON.stringify(data, null, 2)}\n`;
  writeFileSync(tmpPath, serialized, 'utf8');

  if (!existsSync(filePath)) {
    renameSync(tmpPath, filePath);
    return;
  }

  renameSync(filePath, bakPath);
  try {
    renameSync(tmpPath, filePath);
  } catch (error) {
    try {
      renameSync(bakPath, filePath);
    } catch {
      // 保留备份文件供手动恢复
    }
    try {
      rmSync(tmpPath, { force: true });
    } catch {
      // ignore
    }
    throw error;
  }
  try {
    rmSync(bakPath, { force: true });
  } catch {
    // ignore
  }
}

export function clampMaxSnapshots(raw) {
  const num = Number(raw);
  if (!Number.isFinite(num)) return DEFAULT_MAX_SNAPSHOTS;
  return Math.min(MAX_SNAPSHOTS_LIMIT, Math.max(MIN_SNAPSHOTS, Math.round(num)));
}

function makeSnapshotId(now = new Date()) {
  const pad = (n, len = 2) => String(n).padStart(len, '0');
  const stamp = [
    now.getFullYear(),
    pad(now.getMonth() + 1),
    pad(now.getDate()),
    '-',
    pad(now.getHours()),
    pad(now.getMinutes()),
    pad(now.getSeconds()),
  ].join('');
  const shortRand = randomUUID().replace(/-/g, '').slice(0, 6);
  return `snap-${stamp}-${shortRand}`;
}

export class PromptEditorStore {
  constructor(dataDir, getMaxSnapshots = () => DEFAULT_MAX_SNAPSHOTS) {
    this.storeDir = join(dataDir, WORLD_ID);
    this.historyPath = join(this.storeDir, 'history.json');
    this.profileHistoryPath = join(this.storeDir, 'profile-history.json');
    this.draftPath = join(this.storeDir, 'draft.json');
    this.profilesPath = join(this.storeDir, 'profiles.json');
    this.syncStatePath = join(this.storeDir, 'sync-state.json');
    this.getMaxSnapshots = getMaxSnapshots;
  }

  // --- Backup Snapshots ---

  loadHistory() {
    return this.readSnapshots(this.historyPath);
  }

  loadChangeHistory() {
    return [...this.readSnapshots(this.profileHistoryPath), ...this.loadHistory()]
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  readSnapshots(path) {
    if (!existsSync(path)) return [];
    let parsed;
    try {
      parsed = JSON.parse(readFileSync(path, 'utf8'));
    } catch {
      return [];
    }
    const items = Array.isArray(parsed)
      ? parsed
      : (isPlainObject(parsed) && Array.isArray(parsed.snapshots) ? parsed.snapshots : []);
    return items
      .filter((item) => isPlainObject(item) && typeof item.id === 'string')
      .map((item) => ({
        id: item.id,
        createdAt: typeof item.createdAt === 'string' ? item.createdAt : '',
        action: VALID_ACTIONS.has(item.action) ? item.action : 'save',
        reason: typeof item.reason === 'string' ? item.reason : '',
        applyMode: typeof item.applyMode === 'string' ? item.applyMode : 'unknown',
        restoredFrom: typeof item.restoredFrom === 'string' ? item.restoredFrom : undefined,
        profileName: typeof item.profileName === 'string' ? item.profileName : undefined,
        profileId: typeof item.profileId === 'string' ? item.profileId : undefined,
        modelLabel: typeof item.modelLabel === 'string' ? item.modelLabel : undefined,
        changedFields: Array.isArray(item.changedFields)
          ? item.changedFields.filter((f) => typeof f === 'string')
          : [],
        before: readPromptFieldsFromObject(item.before),
        after: readPromptFieldsFromObject(item.after),
      }));
  }

  appendSnapshot({
    action = 'save',
    reason = '',
    applyMode = 'live-rpc',
    restoredFrom,
    profileId,
    modelLabel,
    changedFields = [],
    before,
    after,
    now = new Date(),
  }) {
    const history = this.loadHistory();
    const entry = {
      id: makeSnapshotId(now),
      createdAt: now.toISOString(),
      action: VALID_ACTIONS.has(action) ? action : 'save',
      reason,
      applyMode,
      ...(restoredFrom ? { restoredFrom } : {}),
      ...(profileId ? { profileId } : {}),
      ...(modelLabel ? { modelLabel } : {}),
      changedFields: [...changedFields],
      before: readPromptFieldsFromObject(before),
      after: readPromptFieldsFromObject(after),
    };
    const maxCount = clampMaxSnapshots(this.getMaxSnapshots());
    const next = [entry, ...history].slice(0, maxCount);
    writeJsonAtomic(this.historyPath, { version: 1, snapshots: next });
    return entry;
  }

  getSnapshot(snapshotId) {
    if (!snapshotId) return this.loadHistory()[0] ?? null;
    return this.loadChangeHistory().find((item) => item.id === snapshotId) ?? null;
  }

  clearHistory() {
    const count = this.loadChangeHistory().length;
    rmSync(this.historyPath, { force: true });
    rmSync(this.profileHistoryPath, { force: true });
    return count;
  }

  historyStatText() {
    const history = this.loadChangeHistory();
    if (!history.length) return '0 条备份';
    const bytes = [this.historyPath, this.profileHistoryPath]
      .reduce((size, path) => size + (statSync(path, { throwIfNoEntry: false })?.size ?? 0), 0);
    const kb = Math.max(1, Math.ceil(bytes / 1024));
    return `${history.length} 条备份（${kb} KB）`;
  }

  // --- Draft ---

  loadDraft() {
    if (!existsSync(this.draftPath)) return null;
    let parsed;
    try {
      parsed = JSON.parse(readFileSync(this.draftPath, 'utf8'));
    } catch {
      return null;
    }
    if (!isPlainObject(parsed) || !isPlainObject(parsed.patch)) return null;
    const patch = {};
    for (const [k, v] of Object.entries(parsed.patch)) {
      if (typeof v === 'string') patch[k] = v;
    }
    if (Object.keys(patch).length === 0) return null;
    return {
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : '',
      baseHash: typeof parsed.baseHash === 'string' ? parsed.baseHash : '',
      reason: typeof parsed.reason === 'string' ? parsed.reason : '',
      patch,
    };
  }

  saveDraft({ baseHash, patch, reason = '', now = new Date() }) {
    const entry = {
      version: 1,
      updatedAt: now.toISOString(),
      baseHash,
      reason,
      patch: { ...patch },
    };
    writeJsonAtomic(this.draftPath, entry);
    return entry;
  }

  clearDraft() {
    if (existsSync(this.draftPath)) {
      rmSync(this.draftPath, { force: true });
      return true;
    }
    return false;
  }

  draftStatText() {
    const draft = this.loadDraft();
    if (!draft) return '无未保存草稿';
    const keys = Object.keys(draft.patch);
    return `1 份待保存草稿（涉及 ${keys.join('、')}）`;
  }

  // --- Per-Model Prompt Profiles ---

  loadProfiles() {
    if (!existsSync(this.profilesPath)) return [];
    let parsed;
    try {
      parsed = JSON.parse(readFileSync(this.profilesPath, 'utf8'));
    } catch {
      return [];
    }
    const items = Array.isArray(parsed)
      ? parsed
      : (isPlainObject(parsed) && Array.isArray(parsed.profiles) ? parsed.profiles : []);
    return items.map(normalizeStoredProfile).filter(Boolean);
  }

  getProfile(profileId) {
    if (!profileId) return null;
    return this.loadProfiles().find((item) => item.id === profileId) ?? null;
  }

  upsertProfile({ id, name, match, fields, note = '', synced = false, now = new Date() }) {
    const profiles = this.loadProfiles();
    const idx = profiles.findIndex((item) => item.id === id);
    const ts = now.toISOString();
    const existing = idx >= 0 ? profiles[idx] : null;
    const entry = {
      id,
      name: name || existing?.name || id,
      match: {
        model: match.model ?? '',
        preset: match.preset ?? '',
        protocol: match.protocol ?? '',
        api: match.api ?? '',
      },
      fields: readPromptFieldsFromObject(fields),
      note: typeof note === 'string' ? note : (existing?.note ?? ''),
      createdAt: existing?.createdAt || ts,
      updatedAt: ts,
    };

    const next = idx >= 0
      ? profiles.map((item, i) => (i === idx ? entry : item))
      : [entry, ...profiles];

    const before = readPromptFieldsFromObject(existing?.fields);
    const { changedFields } = buildPromptDiff(before, entry.fields);
    const action = !existing ? 'profile-create' : synced ? 'profile-sync' : 'profile-edit';
    const snapshot = !existing || changedFields.length ? {
      id: makeSnapshotId(now),
      createdAt: ts,
      action,
      applyMode: 'profile-storage',
      profileId: id,
      profileName: entry.name,
      changedFields,
      before,
      after: entry.fields,
    } : null;

    writeJsonAtomic(this.profilesPath, { version: 1, profiles: next });
    if (snapshot) {
      try {
        const history = this.readSnapshots(this.profileHistoryPath);
        const maxCount = clampMaxSnapshots(this.getMaxSnapshots());
        writeJsonAtomic(this.profileHistoryPath, { version: 1, snapshots: [snapshot, ...history].slice(0, maxCount) });
      } catch (error) {
        writeJsonAtomic(this.profilesPath, { version: 1, profiles });
        throw error;
      }
    }
    return { profile: entry, created: idx < 0, snapshot };
  }

  deleteProfile(profileId) {
    const profiles = this.loadProfiles();
    const target = profiles.find((item) => item.id === profileId);
    if (!target) return null;
    const next = profiles.filter((item) => item.id !== profileId);
    writeJsonAtomic(this.profilesPath, { version: 1, profiles: next });
    return target;
  }

  clearProfiles() {
    const count = this.loadProfiles().length;
    if (existsSync(this.profilesPath)) {
      rmSync(this.profilesPath, { force: true });
    }
    return count;
  }

  profilesStatText() {
    const profiles = this.loadProfiles();
    if (!profiles.length) return '0 套模型方案';
    const kb = existsSync(this.profilesPath)
      ? Math.max(1, Math.ceil(statSync(this.profilesPath).size / 1024))
      : 0;
    return `${profiles.length} 套模型方案（${kb} KB）`;
  }

  // --- Auto-Switch Sync State ---

  loadSyncState() {
    if (!existsSync(this.syncStatePath)) return { lastSeenSignature: '', lastSeenLabel: '', lastAutoSwitch: null };
    try {
      const parsed = JSON.parse(readFileSync(this.syncStatePath, 'utf8'));
      if (!isPlainObject(parsed)) return { lastSeenSignature: '', lastSeenLabel: '', lastAutoSwitch: null };
      return {
        lastSeenSignature: typeof parsed.lastSeenSignature === 'string' ? parsed.lastSeenSignature : '',
        lastSeenLabel: typeof parsed.lastSeenLabel === 'string' ? parsed.lastSeenLabel : '',
        lastAutoSwitch: isPlainObject(parsed.lastAutoSwitch) ? parsed.lastAutoSwitch : null,
      };
    } catch {
      return { lastSeenSignature: '', lastSeenLabel: '', lastAutoSwitch: null };
    }
  }

  saveSyncState(state) {
    writeJsonAtomic(this.syncStatePath, {
      version: 1,
      lastSeenSignature: state.lastSeenSignature ?? '',
      lastSeenLabel: state.lastSeenLabel ?? '',
      lastAutoSwitch: state.lastAutoSwitch ?? null,
    });
  }
}
