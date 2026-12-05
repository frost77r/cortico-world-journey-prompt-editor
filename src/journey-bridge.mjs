import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  DEFAULT_RPC_TIMEOUT_MS,
  DEFAULT_WEB_HOST,
  DEFAULT_WEB_PORT,
  JOURNEY_RPC_PAGE,
  JOURNEY_RPC_PANEL,
  PROMPT_FIELDS,
  RPC_FIELD_MAP,
  TARGET_WORLD_ID,
  WEB_PASSWORD_SECRET,
  WEB_PORT_PROBE_COUNT,
} from './constants.mjs';
import { resolveImageBackend } from './profiles.mjs';
import { writeJsonAtomic } from './store.mjs';
import { isPlainObject, readPromptFieldsFromObject } from './validation.mjs';

function normalizeHostForClient(rawHost) {
  const host = typeof rawHost === 'string' ? rawHost.trim() : '';
  if (!host || host === '0.0.0.0' || host === '::') return DEFAULT_WEB_HOST;
  if (host.includes(':') && !host.startsWith('[') && !host.endsWith(']')) return `[${host}]`;
  return host;
}

function normalizeBaseUrl(rawUrl) {
  const trimmed = typeof rawUrl === 'string' ? rawUrl.trim() : '';
  if (!trimmed) return '';
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error(`webUrl 格式无效：${trimmed}`);
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`webUrl 仅支持 http/https：${trimmed}`);
  }
  return parsed.origin;
}

function extractSessionCookie(headers) {
  const rawList = typeof headers?.getSetCookie === 'function'
    ? headers.getSetCookie()
    : (headers?.get?.('set-cookie') ? [headers.get('set-cookie')] : []);
  for (const line of rawList) {
    if (typeof line !== 'string') continue;
    const first = line.split(';')[0]?.trim() ?? '';
    if (first.startsWith('cortico_session=')) return first;
  }
  return null;
}

function mapRpcSnapshotToFields(payload) {
  if (!isPlainObject(payload)) return null;
  for (const field of PROMPT_FIELDS) {
    const rpcKey = RPC_FIELD_MAP[field];
    if (typeof payload[rpcKey] !== 'string') return null;
  }
  return readPromptFieldsFromObject({
    imageStyle: payload.style,
    imageCast: payload.cast,
    imageStyleCast: payload.styleCast,
  });
}

function panelRpcPath(method) {
  return `/api/webui/providers/${encodeURIComponent(JOURNEY_RPC_PAGE)}`
    + `/panels/${encodeURIComponent(JOURNEY_RPC_PANEL)}`
    + `/${encodeURIComponent(method)}`;
}

export class JourneyPromptBridge {
  constructor({
    botDir,
    getConfig = () => ({}),
    getSecret = () => '',
    fetchImpl = globalThis.fetch,
    timeoutMs = DEFAULT_RPC_TIMEOUT_MS,
  }) {
    this.botDir = botDir;
    this.configPath = join(botDir, 'config.json');
    this.getConfig = getConfig;
    this.getSecret = getSecret;
    this.fetchImpl = fetchImpl;
    this.timeoutMs = timeoutMs;
    this.cachedBaseUrl = null;
    this.sessionCookies = new Map();
    this.lastStatus = { mode: 'unknown', checkedAt: null, webUrl: null, error: null };
  }

  readConfigRoot() {
    if (!existsSync(this.configPath)) return {};
    let parsed;
    try {
      parsed = JSON.parse(readFileSync(this.configPath, 'utf8'));
    } catch {
      throw new Error(`配置文件 ${this.configPath} 解析失败，拒绝读写（请检查 JSON 语法）`);
    }
    if (!isPlainObject(parsed)) {
      throw new Error(`配置文件 ${this.configPath} 根节点不是 JSON 对象`);
    }
    return parsed;
  }

  readJourneySectionFromConfigFile() {
    const root = this.readConfigRoot();
    const worlds = isPlainObject(root.worlds) ? root.worlds : {};
    return isPlainObject(worlds[TARGET_WORLD_ID]) ? worlds[TARGET_WORLD_ID] : {};
  }

  readFieldsFromConfigFile() {
    const journey = this.readJourneySectionFromConfigFile();
    return readPromptFieldsFromObject(journey);
  }

  readBackendFromConfigFile() {
    const journey = this.readJourneySectionFromConfigFile();
    return resolveImageBackend(journey);
  }

  writeFieldsToConfigFile(patch) {
    const root = this.readConfigRoot();
    if (!isPlainObject(root.worlds)) root.worlds = {};
    if (!isPlainObject(root.worlds[TARGET_WORLD_ID])) root.worlds[TARGET_WORLD_ID] = {};
    const section = root.worlds[TARGET_WORLD_ID];
    for (const field of PROMPT_FIELDS) {
      if (Object.hasOwn(patch, field)) {
        section[field] = patch[field];
      }
    }
    writeJsonAtomic(this.configPath, root);
    return {
      fields: readPromptFieldsFromObject(section),
      backend: resolveImageBackend(section),
    };
  }

  resolveWebCandidates(rawConfig) {
    const pluginCfg = this.getConfig() ?? {};
    const override = normalizeBaseUrl(pluginCfg.webUrl);
    if (override) return [override];

    const web = isPlainObject(rawConfig?.web) ? rawConfig.web : {};
    const host = normalizeHostForClient(web.host);
    const rawPort = Number(web.port);
    const basePort = Number.isInteger(rawPort) && rawPort >= 1 && rawPort <= 65535
      ? rawPort
      : DEFAULT_WEB_PORT;

    const candidates = [];
    for (let i = 0; i < WEB_PORT_PROBE_COUNT; i += 1) {
      const port = basePort + i;
      if (port <= 65535) candidates.push(`http://${host}:${port}`);
    }
    if (this.cachedBaseUrl && candidates.includes(this.cachedBaseUrl)) {
      return [
        this.cachedBaseUrl,
        ...candidates.filter((url) => url !== this.cachedBaseUrl),
      ];
    }
    return candidates;
  }

  resolveWebPassword(rawConfig) {
    const fromEnv = typeof this.getSecret === 'function' ? this.getSecret(WEB_PASSWORD_SECRET) : '';
    if (typeof fromEnv === 'string' && fromEnv) return fromEnv;
    const fromCfg = isPlainObject(rawConfig?.web) && typeof rawConfig.web.password === 'string'
      ? rawConfig.web.password
      : '';
    return fromCfg;
  }

  async postJson(url, body, cookie, timeoutMs = this.timeoutMs) {
    if (typeof this.fetchImpl !== 'function') {
      throw new Error('当前运行时缺少 fetch 实现');
    }
    const headers = { 'Content-Type': 'application/json' };
    if (cookie) headers.Cookie = cookie;
    const init = {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
    };
    if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function' && timeoutMs > 0) {
      init.signal = AbortSignal.timeout(timeoutMs);
    }
    return this.fetchImpl(url, init);
  }

  async loginIfNeeded(baseUrl, rawConfig) {
    const password = this.resolveWebPassword(rawConfig);
    if (!password) {
      return { ok: false, error: 'WebUI 已启用访问密码，但未找到 CORTICO_WEB_PASSWORD 或 web.password' };
    }
    const res = await this.postJson(`${baseUrl}/api/auth/login`, { password }, null);
    if (!res.ok) {
      return { ok: false, error: `WebUI 登录失败（HTTP ${res.status}）` };
    }
    const cookie = extractSessionCookie(res.headers);
    if (cookie) this.sessionCookies.set(baseUrl, cookie);
    return { ok: true, cookie };
  }

  async invokeJourneyPanel(method, args, rawConfig) {
    const candidates = this.resolveWebCandidates(rawConfig);
    const errors = [];

    for (const baseUrl of candidates) {
      const url = `${baseUrl}${panelRpcPath(method)}`;
      let cookie = this.sessionCookies.get(baseUrl) ?? null;

      try {
        let res = await this.postJson(url, { args }, cookie);
        if (res.status === 401) {
          const auth = await this.loginIfNeeded(baseUrl, rawConfig);
          if (!auth.ok) {
            errors.push(`${baseUrl}: ${auth.error}`);
            continue;
          }
          cookie = auth.cookie;
          res = await this.postJson(url, { args }, cookie);
        }

        const text = await res.text();
        let data = null;
        try {
          data = text ? JSON.parse(text) : null;
        } catch {
          data = null;
        }

        if (!res.ok) {
          const msg = isPlainObject(data) && typeof data.error === 'string'
            ? data.error
            : `HTTP ${res.status}`;
          errors.push(`${baseUrl}: ${msg}`);
          if (this.cachedBaseUrl === baseUrl) this.cachedBaseUrl = null;
          continue;
        }

        const fields = mapRpcSnapshotToFields(data);
        if (!fields) {
          errors.push(`${baseUrl}: 返回结构不符合大肥鱼环游世界生图设置格式`);
          if (this.cachedBaseUrl === baseUrl) this.cachedBaseUrl = null;
          continue;
        }

        this.cachedBaseUrl = baseUrl;
        return {
          ok: true,
          baseUrl,
          fields,
          backend: resolveImageBackend(data),
          raw: data,
        };
      } catch (error) {
        const detail = error instanceof Error ? error.message : String(error);
        errors.push(`${baseUrl}: ${detail}`);
        if (this.cachedBaseUrl === baseUrl) this.cachedBaseUrl = null;
      }
    }

    return {
      ok: false,
      error: errors[0] ?? '未找到可连接的 Coopanion WebUI 面板服务',
    };
  }

  async centerRequest(world, method, payload) {
    const ipc = ['imagePromptCapabilities', 'imagePromptPreview', 'imagePromptExportLegacy'];
    const allowed = world === 'life' ? [...ipc, 'modulePreview', 'list', 'upsert'] : [...ipc, 'modulePreview'];
    if (!['life', 'journey'].includes(world) || !allowed.includes(method)) throw new Error('未知的中心操作。');
    const config = this.readConfigRoot();
    const panel = world === 'life' ? 'extensions' : 'prompts';
    let failure;
    for (const base of this.resolveWebCandidates(config)) {
      if (!['localhost', '127.0.0.1', '[::1]'].includes(new URL(base).hostname)) continue;
      const url = `${base}/api/webui/providers/world%3A${world}/panels/${panel}/${method}`;
      try {
        let response = await this.postJson(url, { args: [payload] }, this.sessionCookies.get(base));
        if (response.status === 401) {
          const auth = await this.loginIfNeeded(base, config);
          if (!auth.ok) throw new Error(auth.error);
          response = await this.postJson(url, { args: [payload] }, auth.cookie);
        }
        if (ipc.includes(method) && [401, 403, 404, 405].includes(response.status)) {
          const denied = response.status === 401 || response.status === 403;
          throw Object.assign(new Error(denied ? '本机 World 接口鉴权失败' : '未发现新协议接口（旧版或未运行）'),
            { code: denied ? 'RPC_AUTH' : 'RPC_NOT_FOUND' });
        }
        const data = await response.json();
        if (!response.ok || data.ok === false) {
          const message = data.error?.message || data.reason || (typeof data.error === 'string' ? data.error : 'World 接口暂不可用。');
          throw Object.assign(new Error(message), { code: data.error?.code });
        }
        this.cachedBaseUrl = base;
        return data;
      } catch (error) {
        failure = error;
        // An unacknowledged write cannot be retried against a different port.
        if (method === 'upsert') break;
      }
    }
    throw failure ?? new Error('未连接到本机 Coopanion。');
  }

  async moduleRequest(method, args) {
    if (method !== 'modulePreview' && method !== 'moduleTest') throw new Error('未知模块接口');
    const test = method === 'moduleTest';
    if (test && !this.modulePreviewUrl) throw new Error('请先连接 Journey 并预览');
    const config = this.readConfigRoot();
    const bases = test ? [this.modulePreviewUrl] : this.resolveWebCandidates(config);
    let failure;
    for (const base of bases) {
      try {
        const url = new URL(base);
        if (!['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) continue;
        const path = base + panelRpcPath(method);
        let response = await this.postJson(path, { args }, this.sessionCookies.get(base), test ? 360_000 : this.timeoutMs);
        if (response.status === 401) {
          const auth = await this.loginIfNeeded(base, config);
          if (!auth.ok) throw new Error(auth.error);
          response = await this.postJson(path, { args }, auth.cookie, test ? 360_000 : this.timeoutMs);
        }
        const data = await response.json();
        if (!response.ok || data.ok !== true) throw new Error(data.reason ?? data.error ?? 'Journey 模块接口不可用');
        if (!test) {
          if (typeof data.prompt !== 'string') throw new Error('Journey 未返回生图提示词');
          this.modulePreviewUrl = base;
        }
        return data;
      } catch (error) {
        failure = error;
      }
    }
    throw failure ?? new Error('未找到本机 Journey 模块接口');
  }

  async readPrompts() {
    let rawConfig = {};
    try {
      rawConfig = this.readConfigRoot();
    } catch (error) {
      const rpc = await this.invokeJourneyPanel('imageSettings', [], {});
      if (rpc.ok) {
        this.lastStatus = {
          mode: 'live-rpc',
          checkedAt: new Date().toISOString(),
          webUrl: rpc.baseUrl,
          error: null,
        };
        return {
          fields: rpc.fields,
          backend: rpc.backend,
          source: 'live-rpc',
          liveConnected: true,
          webUrl: rpc.baseUrl,
        };
      }
      throw error;
    }

    const rpc = await this.invokeJourneyPanel('imageSettings', [], rawConfig);
    if (rpc.ok) {
      this.lastStatus = {
        mode: 'live-rpc',
        checkedAt: new Date().toISOString(),
        webUrl: rpc.baseUrl,
        error: null,
      };
      return {
        fields: rpc.fields,
        backend: rpc.backend,
        source: 'live-rpc',
        liveConnected: true,
        webUrl: rpc.baseUrl,
      };
    }

    const journey = isPlainObject(rawConfig.worlds?.[TARGET_WORLD_ID])
      ? rawConfig.worlds[TARGET_WORLD_ID]
      : {};
    const fields = readPromptFieldsFromObject(journey);
    const backend = resolveImageBackend(journey);
    this.lastStatus = {
      mode: 'config-file',
      checkedAt: new Date().toISOString(),
      webUrl: null,
      error: rpc.error,
    };
    return {
      fields,
      backend,
      source: 'config-file',
      liveConnected: false,
      rpcError: rpc.error,
    };
  }

  async writePrompts(patch) {
    const cleanPatch = {};
    for (const field of PROMPT_FIELDS) {
      if (Object.hasOwn(patch, field)) {
        if (typeof patch[field] !== 'string') {
          throw new TypeError(`${field} 必须是字符串`);
        }
        cleanPatch[field] = patch[field];
      }
    }
    if (Object.keys(cleanPatch).length === 0) {
      throw new Error('没有可写入的生图提示词字段');
    }

    let rawConfig = {};
    try {
      rawConfig = this.readConfigRoot();
    } catch {
      rawConfig = {};
    }

    const rpc = await this.invokeJourneyPanel('saveImageSettings', [cleanPatch], rawConfig);
    if (rpc.ok) {
      this.lastStatus = {
        mode: 'live-rpc',
        checkedAt: new Date().toISOString(),
        webUrl: rpc.baseUrl,
        error: null,
      };
      return {
        fields: rpc.fields,
        backend: rpc.backend,
        applyMode: 'live-rpc',
        liveApplied: true,
        webUrl: rpc.baseUrl,
      };
    }

    const diskResult = this.writeFieldsToConfigFile(cleanPatch);
    this.lastStatus = {
      mode: 'config-file',
      checkedAt: new Date().toISOString(),
      webUrl: null,
      error: rpc.error,
    };
    return {
      fields: diskResult.fields,
      backend: diskResult.backend,
      applyMode: 'config-file',
      liveApplied: false,
      rpcError: rpc.error,
    };
  }
}
