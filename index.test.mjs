import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import pkg from './package.json' with { type: 'json' };
import definition, { createJourneyPromptEditorWorld } from './index.mjs';
import webUiBundle from './webui/client.mjs';

const PACKAGE_DIR = dirname(fileURLToPath(import.meta.url));

function makeTempDeployment(initialConfig = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'journey-prompt-editor-test-'));
  const dataDir = join(dir, 'data');
  const configPath = join(dir, 'config.json');
  writeFileSync(configPath, `${JSON.stringify(initialConfig, null, 2)}\n`, 'utf8');
  return {
    botDir: dir,
    dataDir,
    configPath,
    readConfig: () => JSON.parse(readFileSync(configPath, 'utf8')),
    cleanup: () => rmSync(dir, { recursive: true, force: true }),
  };
}

function makeWorldContext(dep, { cfgOverrides = {}, secrets = {} } = {}) {
  return {
    id: definition.id,
    cfg: { ...definition.defaults(), ...cfgOverrides },
    timezone: 'Asia/Shanghai',
    botName: '伴侣',
    botDir: dep.botDir,
    packageDir: PACKAGE_DIR,
    dataDir: dep.dataDir,
    repoRoot: dep.botDir,
    secret: (name) => secrets[name] ?? '',
    storeSecret: () => {},
    persist: () => {},
    restart: async () => {},
  };
}

function getToolsMap(world) {
  return Object.fromEntries(world.tools().map((tool) => [tool.name, tool]));
}

async function startMockCoopanionServer({
  initialJourney,
  configPath,
  password = '',
}) {
  const liveCfg = {
    imageProtocol: initialJourney.imageProtocol ?? 'openai',
    imagePreset: initialJourney.imagePreset ?? 'custom',
    imageApi: initialJourney.imageApi ?? 'https://api.siliconflow.cn/v1',
    imageModel: initialJourney.imageModel ?? 'Kwai-Kolors/Kolors',
    imageWorkflow: initialJourney.imageWorkflow ?? '',
    imageStyle: initialJourney.imageStyle ?? '',
    imageCast: initialJourney.imageCast ?? '',
    imageStyleCast: initialJourney.imageStyleCast ?? '',
  };
  const cookieToken = 'test-session-token-123';
  const calls = [];

  function snapshotPayload() {
    return {
      protocol: /^comfy/i.test(liveCfg.imageProtocol) ? 'comfyui' : 'openai',
      preset: liveCfg.imagePreset || 'custom',
      api: liveCfg.imageApi.trim(),
      model: liveCfg.imageModel.trim(),
      workflow: liveCfg.imageWorkflow.trim(),
      style: liveCfg.imageStyle.trim(),
      cast: liveCfg.imageCast.trim(),
      styleCast: liveCfg.imageStyleCast.trim(),
      presets: {
        doubao: { api: 'https://ark.cn-beijing.volces.com/api/v3', model: 'doubao-seedream-5-0-260128' },
        openai: { api: 'https://api.openai.com/v1', model: 'gpt-image-1' },
        qwen: { api: 'https://dashscope.aliyuncs.com', model: 'qwen-image-3.0-pro' },
      },
    };
  }

  const server = createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const rawBody = Buffer.concat(chunks).toString('utf8');
    let body = {};
    try {
      body = rawBody ? JSON.parse(rawBody) : {};
    } catch {
      body = {};
    }

    calls.push({ method: req.method, url: req.url, cookie: req.headers.cookie ?? '', body });

    if (req.url === '/api/auth/login' && req.method === 'POST') {
      if (password && body.password !== password) {
        res.writeHead(401, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'wrong password' }));
        return;
      }
      res.writeHead(200, {
        'Content-Type': 'application/json',
        'Set-Cookie': `cortico_session=${cookieToken}; Path=/; HttpOnly`,
      });
      res.end(JSON.stringify({ ok: true }));
      return;
    }

    if (password && req.headers.cookie !== `cortico_session=${cookieToken}`) {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'unauthorized' }));
      return;
    }

    const prefix = '/api/webui/providers/world%3Ajourney/panels/settings/';
    if (req.url === `${prefix}imageSettings` && req.method === 'POST') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(snapshotPayload()));
      return;
    }

    if (req.url === `${prefix}saveImageSettings` && req.method === 'POST') {
      const patch = Array.isArray(body.args) ? body.args[0] : null;
      const allowed = new Set(['imageStyle', 'imageCast', 'imageStyleCast']);
      if (!patch || typeof patch !== 'object' || Object.keys(patch).some((k) => !allowed.has(k))) {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'unexpected field' }));
        return;
      }
      for (const [k, v] of Object.entries(patch)) {
        liveCfg[k] = String(v ?? '').trim();
      }
      if (configPath && existsSync(configPath)) {
        const disk = JSON.parse(readFileSync(configPath, 'utf8'));
        disk.worlds ??= {};
        disk.worlds.journey ??= {};
        Object.assign(disk.worlds.journey, liveCfg);
        writeFileSync(configPath, `${JSON.stringify(disk, null, 2)}\n`, 'utf8');
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(snapshotPayload()));
      return;
    }

    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'not found' }));
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  return {
    port: addr.port,
    baseUrl: `http://127.0.0.1:${addr.port}`,
    liveCfg,
    calls,
    close: () => new Promise((resolve) => server.close(() => resolve())),
  };
}

test('Prompt center API 6 manifest, module tools and WebUI bundle match', async () => {
  assert.equal(pkg.cortico.kind, 'world');
  assert.equal(pkg.cortico.api, 6);
  assert.equal(pkg.cortico.webUiClient, 'webui/client.mjs');
  assert.equal(definition.id, 'journey-prompt-editor');
  assert.deepEqual(definition.defaults(), {
    enabled: false,
    autoSwitchByModel: true,
    maxSnapshots: 30,
    webUrl: '',
  });
  assert.equal(typeof webUiBundle.panels?.modules?.mount, 'function');
  assert.equal(typeof webUiBundle.panels?.['reference-library']?.mount, 'function');

  const dep = makeTempDeployment();
  try {
    const world = definition.create(makeWorldContext(dep));
    const tools = getToolsMap(world);
    assert.deepEqual(Object.keys(tools), [
      'journey_editor_modules_read',
      'journey_editor_modules_stage',
    ]);
    for (const { name, summary, ...schema } of definition.describe.tools) {
      const { handler, ...registered } = tools[name];
      assert.deepEqual(registered, { name, ...schema });
      assert.equal(typeof handler, 'function');
    }

    const vars = await world.envPromptVars();
    assert.equal(vars, null);

    const describeJson = JSON.parse(readFileSync(join(PACKAGE_DIR, 'describe.json'), 'utf8'));
    assert.deepEqual(describeJson.tools, definition.describe.tools);
    assert.deepEqual(describeJson.events, definition.describe.events);
  } finally {
    dep.cleanup();
  }
});

test('End-to-end live RPC lifecycle: read -> preview/stage -> save -> history -> rollback -> undo rollback', async () => {
  const initialJourney = {
    enabled: true,
    homeCity: '成都',
    imageKey: 'secret-untouched',
    imageProtocol: 'openai',
    imagePreset: 'custom',
    imageApi: 'https://api.siliconflow.cn/v1',
    imageModel: 'Kwai-Kolors/Kolors',
    imageStyle: 'Photorealistic travel photography',
    imageCast: 'Anime traveling companion',
    imageStyleCast: 'Refined 2D anime in real world',
  };
  const dep = makeTempDeployment({
    web: { port: 1 },
    worlds: { journey: { ...initialJourney } },
  });
  const mockServer = await startMockCoopanionServer({
    initialJourney,
    configPath: dep.configPath,
  });

  try {
    const cfgDisk = dep.readConfig();
    cfgDisk.web.port = mockServer.port - 1;
    writeFileSync(dep.configPath, `${JSON.stringify(cfgDisk, null, 2)}\n`, 'utf8');

    const world = createJourneyPromptEditorWorld(makeWorldContext(dep));
    const tools = getToolsMap(world);

    const readRes = JSON.parse((await tools.journey_editor_prompt_read.handler({})).text);
    assert.equal(readRes.source, 'live-rpc');
    assert.equal(readRes.liveConnected, true);
    assert.equal(readRes.activeBackend.effectiveModel, 'Kwai-Kolors/Kolors');
    assert.equal(readRes.fields.imageStyle, initialJourney.imageStyle);

    const previewRes = JSON.parse((await tools.journey_editor_prompt_preview.handler({
      imageStyle: '  Watercolor travel journal\nsoft daylight  ',
      imageStyleCast: '',
      reason: '尝试水彩手账画风',
    })).text);
    assert.equal(previewRes.staged, true);
    assert.deepEqual(previewRes.changedFields, ['imageStyle', 'imageStyleCast']);
    assert.equal(mockServer.liveCfg.imageStyle, initialJourney.imageStyle);

    const saveRes = JSON.parse((await tools.journey_editor_prompt_save.handler({})).text);
    assert.equal(saveRes.saved, true);
    assert.equal(saveRes.liveApplied, true);
    assert.equal(mockServer.liveCfg.imageStyle, 'Watercolor travel journal\nsoft daylight');
    assert.equal(mockServer.liveCfg.imageStyleCast, '');
    assert.equal(dep.readConfig().worlds.journey.homeCity, '成都');
    assert.equal(dep.readConfig().worlds.journey.imageKey, 'secret-untouched');

    const rbPreview = JSON.parse((await tools.journey_editor_prompt_rollback.handler({ previewOnly: true })).text);
    assert.equal(rbPreview.previewOnly, true);
    assert.equal(rbPreview.after.imageStyle, initialJourney.imageStyle);

    const rbRes = JSON.parse((await tools.journey_editor_prompt_rollback.handler({})).text);
    assert.equal(rbRes.rolledBack, true);
    assert.equal(mockServer.liveCfg.imageStyle, initialJourney.imageStyle);

    const undoRb = JSON.parse((await tools.journey_editor_prompt_rollback.handler({})).text);
    assert.equal(undoRb.rolledBack, true);
    assert.equal(undoRb.fields.imageStyle, 'Watercolor travel journal\nsoft daylight');
  } finally {
    await mockServer.close();
    dep.cleanup();
  }
});

test('Per-model prompt profiles: save, match priority, preview/apply, syncMatchedProfile, WebUI invoke and delete', async () => {
  const initialJourney = {
    imageProtocol: 'openai',
    imagePreset: 'custom',
    imageApi: 'https://api.siliconflow.cn/v1',
    imageModel: 'Kwai-Kolors/Kolors',
    imageStyle: 'Kolors travel photo',
    imageCast: 'Character A',
    imageStyleCast: 'Kolors anime cast style',
  };
  const dep = makeTempDeployment({
    worlds: { journey: { ...initialJourney } },
  });
  const mockServer = await startMockCoopanionServer({
    initialJourney,
    configPath: dep.configPath,
  });

  try {
    const world = createJourneyPromptEditorWorld(
      makeWorldContext(dep, { cfgOverrides: { webUrl: mockServer.baseUrl } }),
    );
    const tools = getToolsMap(world);

    // 1. Capture current Kolors prompts as bound profile
    const kolorsSaved = JSON.parse((await tools.journey_editor_prompt_profile_save.handler({
      profileId: 'kolors',
      name: 'Kolors 专属方案',
      bindCurrentModel: true,
      fromCurrent: true,
      note: '硅基流动 Kolors',
    })).text);
    assert.equal(kolorsSaved.saved, true);
    assert.equal(kolorsSaved.created, true);
    assert.equal(kolorsSaved.profile.match.model, 'Kwai-Kolors/Kolors');
    assert.equal(kolorsSaved.matchesCurrentBackend, true);

    // 2. Save a wildcard Qwen profile + a generic preset Qwen profile + a ComfyUI profile + a manual-only profile
    await tools.journey_editor_prompt_profile_save.handler({
      profileId: 'qwen-preset',
      name: '千问通用预设',
      matchPreset: 'qwen',
      imageStyle: '千问通用风景摄影',
      imageCast: '日系旅行角色',
      imageStyleCast: '千问柔和二次元',
    });
    await tools.journey_editor_prompt_profile_save.handler({
      profileId: 'qwen-pro',
      name: '千问 3.0 Pro 专用',
      matchModel: 'qwen-image-3*',
      imageStyle: '千问3.0电影级实拍风景',
      imageCast: '日系旅行角色（精细衣着）',
      imageStyleCast: '千问3.0细腻日系插画',
    });
    await tools.journey_editor_prompt_profile_save.handler({
      profileId: 'comfy-local',
      name: '本地 ComfyUI 二次元底模',
      matchProtocol: 'comfyui',
      imageStyle: 'none',
      imageCast: '1girl, solo, casual travel outfit',
      imageStyleCast: 'masterpiece, best quality, anime',
    });
    await tools.journey_editor_prompt_profile_save.handler({
      profileId: 'manual-watercolor',
      name: '手动水彩风',
      imageStyle: 'watercolor travel sketch',
      imageCast: 'traveler in watercolor',
      imageStyleCast: '',
    });

    // 3. List profiles: Kolors should be best match & in sync
    const listRes = JSON.parse((await tools.journey_editor_prompt_profiles.handler({})).text);
    assert.equal(listRes.total, 5);
    assert.equal(listRes.matchedProfile.profileId, 'kolors');
    assert.equal(listRes.matchedProfile.inSync, true);

    // 4. Switch mock server to qwen preset (effectiveModel = qwen-image-3.0-pro):
    // wildcard qwen-image-3* (score 82) MUST outrank preset-only qwen (score 20)!
    mockServer.liveCfg.imagePreset = 'qwen';
    mockServer.liveCfg.imageModel = '';
    mockServer.liveCfg.imageApi = 'https://dashscope.aliyuncs.com';

    const readQwen = JSON.parse((await tools.journey_editor_prompt_read.handler({})).text);
    assert.equal(readQwen.activeBackend.effectiveModel, 'qwen-image-3.0-pro');
    assert.equal(readQwen.matchedProfile.profileId, 'qwen-pro');
    assert.equal(readQwen.matchedProfile.inSync, false);

    // 5. Preview auto-matched apply (no profileId needed)
    const previewApply = JSON.parse((await tools.journey_editor_prompt_profile_apply.handler({
      previewOnly: true,
    })).text);
    assert.equal(previewApply.profileId, 'qwen-pro');
    assert.equal(previewApply.matchedAutomatically, true);
    assert.equal(previewApply.hasChanges, true);

    // 6. Apply auto-matched profile -> live hot-apply + backup snapshot
    const applied = JSON.parse((await tools.journey_editor_prompt_profile_apply.handler({})).text);
    assert.equal(applied.applied, true);
    assert.equal(applied.profileId, 'qwen-pro');
    assert.equal(mockServer.liveCfg.imageStyle, '千问3.0电影级实拍风景');
    assert.equal(mockServer.liveCfg.imageStyleCast, '千问3.0细腻日系插画');

    // 7. Save with syncMatchedProfile=true updates qwen-pro profile automatically
    const syncedSave = JSON.parse((await tools.journey_editor_prompt_save.handler({
      imageStyle: '千问3.0极简自然光风景',
      syncMatchedProfile: true,
    })).text);
    assert.equal(syncedSave.syncedProfileId, 'qwen-pro');
    const qwenDetail = JSON.parse((await tools.journey_editor_prompt_profiles.handler({ profileId: 'qwen-pro' })).text);
    assert.equal(qwenDetail.profile.fields.imageStyle, '千问3.0极简自然光风景');

    // 8. WebUI panel invoke works for both profiles and history panels
    const webUi = world.webUi('zh');
    const overview = await webUi.invoke('profiles', 'overview', []);
    assert.equal(overview.profiles.length, 5);
    assert.equal(overview.state.matchedProfile.profileId, 'qwen-pro');
    const histPanel = await webUi.invoke('history', 'historyList', [{ limit: 10 }]);
    assert.equal(histPanel.total, 8);
    const syncRecord = histPanel.snapshots.find(({ action }) => action === 'profile-sync');
    assert.equal(syncRecord.profileId, 'qwen-pro');
    const syncDetail = await webUi.invoke('history', 'historyDetail', [{ snapshotId: syncRecord.snapshotId }]);
    assert.equal(syncDetail.snapshot.before.imageStyle, '千问3.0电影级实拍风景');
    assert.equal(syncDetail.snapshot.after.imageStyle, '千问3.0极简自然光风景');

    const edit = JSON.parse((await tools.journey_editor_prompt_profile_save.handler({
      profileId: 'qwen-pro', imageCast: '历史记录测试角色',
    })).text);
    assert.ok(edit.snapshotId);
    const detail = await webUi.invoke('history', 'historyDetail', [{ snapshotId: edit.snapshotId }]);
    assert.equal(detail.canRollback, false);
    assert.equal(detail.snapshot.action, 'profile-edit');
    assert.equal(detail.snapshot.profileId, 'qwen-pro');
    assert.deepEqual(detail.snapshot.changedFields, ['imageCast']);
    assert.equal(detail.snapshot.before.imageCast, qwenDetail.profile.fields.imageCast);
    assert.equal(detail.snapshot.after.imageCast, '历史记录测试角色');
    assert.notEqual(mockServer.liveCfg.imageCast, '历史记录测试角色');
    assert.match((await tools.journey_editor_prompt_rollback.handler({ snapshotId: edit.snapshotId })).text, /模型方案/);
    assert.equal((await tools.journey_editor_prompt_profile_save.handler({
      profileId: 'qwen-pro', imageCast: '历史记录测试角色',
    })).failed, undefined);
    assert.equal((await webUi.invoke('history', 'historyList', [{ limit: 8, offset: 8 }])).snapshots.length, 1);
    const lastActive = JSON.parse((await tools.journey_editor_prompt_rollback.handler({ previewOnly: true })).text);
    assert.equal(lastActive.targetSnapshotId, syncedSave.snapshotId);

    // 9. Delete profile removes only the profile entry
    const del = JSON.parse((await tools.journey_editor_prompt_profile_delete.handler({
      profileId: 'manual-watercolor',
    })).text);
    assert.equal(del.deleted, true);
    assert.equal(del.remainingCount, 4);
  } finally {
    await mockServer.close();
    dep.cleanup();
  }
});

test('ModelAutoSwitcher auto-applies matching profile on model switch without clobbering same-model edits', async () => {
  const initialJourney = {
    imageProtocol: 'openai',
    imagePreset: 'custom',
    imageApi: 'https://api.siliconflow.cn/v1',
    imageModel: 'Kwai-Kolors/Kolors',
    imageStyle: 'Kolors style',
    imageCast: 'Kolors cast',
    imageStyleCast: 'Kolors styleCast',
  };
  const dep = makeTempDeployment({
    worlds: { journey: { ...initialJourney } },
  });
  const mockServer = await startMockCoopanionServer({
    initialJourney,
    configPath: dep.configPath,
  });

  try {
    const ctx = makeWorldContext(dep, {
      cfgOverrides: { webUrl: mockServer.baseUrl, autoSwitchByModel: true },
    });
    const world = createJourneyPromptEditorWorld(ctx, { watchPollIntervalMs: 0 });
    const tools = getToolsMap(world);

    await tools.journey_editor_prompt_profile_save.handler({
      profileId: 'kolors',
      name: 'Kolors',
      matchModel: 'Kwai-Kolors/Kolors',
      imageStyle: 'Kolors style',
      imageCast: 'Kolors cast',
      imageStyleCast: 'Kolors styleCast',
    });
    await tools.journey_editor_prompt_profile_save.handler({
      profileId: 'comfyui',
      name: 'ComfyUI 本地二次元',
      matchProtocol: 'comfyui',
      imageStyle: 'none',
      imageCast: 'anime traveler',
      imageStyleCast: 'cel shaded anime',
    });

    // Initial check only initializes lastSeenSignature (does not overwrite)
    const initCheck = await world.autoSwitcher.checkNow({ trigger: 'boot' });
    assert.equal(initCheck.status, 'initialized');

    // Manual edit under the SAME model must NOT be reverted by autoSwitcher
    mockServer.liveCfg.imageStyle = 'Manual tweak under Kolors';
    const sameModelCheck = await world.autoSwitcher.checkNow({ trigger: 'watch' });
    assert.equal(sameModelCheck.status, 'unchanged');
    assert.equal(mockServer.liveCfg.imageStyle, 'Manual tweak under Kolors');

    // Now user switches Journey to ComfyUI -> autoSwitcher detects signature change & applies comfyui profile!
    mockServer.liveCfg.imageProtocol = 'comfyui';
    mockServer.liveCfg.imageWorkflow = 'C:\\workflows\\anime.json';
    const switched = await world.autoSwitcher.checkNow({ trigger: 'watch' });
    assert.equal(switched.status, 'switched');
    assert.equal(switched.profileId, 'comfyui');
    assert.equal(switched.liveApplied, true);
    assert.equal(mockServer.liveCfg.imageStyle, 'none');
    assert.equal(mockServer.liveCfg.imageCast, 'anime traveler');
    assert.equal(mockServer.liveCfg.imageStyleCast, 'cel shaded anime');

    // History captured the auto-switch snapshot and supports rollback!
    const hist = JSON.parse((await tools.journey_editor_prompt_history.handler({})).text);
    assert.equal(hist.snapshots[0].action, 'auto-switch');
    assert.equal(hist.snapshots[0].profileId, 'comfyui');
    const rb = JSON.parse((await tools.journey_editor_prompt_rollback.handler({})).text);
    assert.equal(rb.rolledBack, true);
    assert.equal(mockServer.liveCfg.imageStyle, 'Manual tweak under Kolors');

    // When autoSwitchByModel is disabled, switching back to Kolors does not auto-apply
    ctx.cfg.autoSwitchByModel = false;
    mockServer.liveCfg.imageProtocol = 'openai';
    mockServer.liveCfg.imageModel = 'Kwai-Kolors/Kolors';
    const disabledCheck = await world.autoSwitcher.checkNow({ trigger: 'watch' });
    assert.equal(disabledCheck.status, 'disabled');
    assert.equal(mockServer.liveCfg.imageStyle, 'Manual tweak under Kolors');
  } finally {
    await mockServer.close();
    dep.cleanup();
  }
});

test('Live RPC authenticates automatically when WebUI password is enabled', async () => {
  const dep = makeTempDeployment({
    worlds: {
      journey: {
        imageStyle: 'Original style',
        imageCast: 'Original cast',
        imageStyleCast: '',
      },
    },
  });
  const mockServer = await startMockCoopanionServer({
    initialJourney: dep.readConfig().worlds.journey,
    configPath: dep.configPath,
    password: 'my-secret-password',
  });

  try {
    const world = createJourneyPromptEditorWorld(
      makeWorldContext(dep, {
        cfgOverrides: { webUrl: mockServer.baseUrl },
        secrets: { CORTICO_WEB_PASSWORD: 'my-secret-password' },
      }),
    );
    const tools = getToolsMap(world);

    const readRes = JSON.parse((await tools.journey_editor_prompt_read.handler({})).text);
    assert.equal(readRes.source, 'live-rpc');
    assert.equal(readRes.fields.imageStyle, 'Original style');

    const saveRes = JSON.parse((await tools.journey_editor_prompt_save.handler({
      imageStyle: 'Authenticated new style',
      reason: '密码登录热更新测试',
    })).text);
    assert.equal(saveRes.saved, true);
    assert.equal(saveRes.liveApplied, true);
    assert.equal(mockServer.liveCfg.imageStyle, 'Authenticated new style');
    assert.ok(mockServer.calls.some((c) => c.url === '/api/auth/login'));
  } finally {
    await mockServer.close();
    dep.cleanup();
  }
});

test('Offline config.json fallback works atomically, detects draft drift, and prunes history', async () => {
  const dep = makeTempDeployment({
    web: { port: 19991 },
    worlds: {
      journey: {
        enabled: true,
        homeCity: '成都',
        imageStyle: 'Disk style A',
        imageCast: 'Disk cast A',
        imageStyleCast: 'Disk cast style A',
      },
    },
  });

  try {
    const offlineFetch = async () => {
      throw new Error('ECONNREFUSED');
    };
    const world = createJourneyPromptEditorWorld(
      makeWorldContext(dep, { cfgOverrides: { maxSnapshots: 5 } }),
      { fetchImpl: offlineFetch },
    );
    const tools = getToolsMap(world);

    const readRes = JSON.parse((await tools.journey_editor_prompt_read.handler({})).text);
    assert.equal(readRes.source, 'config-file');
    assert.equal(readRes.liveConnected, false);
    assert.equal(readRes.fields.imageStyle, 'Disk style A');

    const prev = JSON.parse((await tools.journey_editor_prompt_preview.handler({
      imageStyle: 'Disk style B',
    })).text);
    assert.equal(prev.staged, true);

    const disk = dep.readConfig();
    disk.worlds.journey.imageStyle = 'External manual edit';
    writeFileSync(dep.configPath, `${JSON.stringify(disk, null, 2)}\n`, 'utf8');

    const driftRefusal = await tools.journey_editor_prompt_save.handler({});
    assert.equal(driftRefusal.failed, true);
    assert.match(driftRefusal.text, /外部改动/);

    const forcedSave = JSON.parse((await tools.journey_editor_prompt_save.handler({ force: true })).text);
    assert.equal(forcedSave.saved, true);
    assert.equal(forcedSave.applyMode, 'config-file');
    assert.equal(forcedSave.liveApplied, false);
    assert.equal(dep.readConfig().worlds.journey.imageStyle, 'Disk style B');
    assert.equal(dep.readConfig().worlds.journey.homeCity, '成都');

    for (let i = 1; i <= 7; i += 1) {
      const res = JSON.parse((await tools.journey_editor_prompt_save.handler({
        imageStyle: `Version ${i}`,
      })).text);
      assert.equal(res.saved, true);
    }
    const hist = JSON.parse((await tools.journey_editor_prompt_history.handler({ limit: 20 })).text);
    assert.equal(hist.total, 5);
  } finally {
    dep.cleanup();
  }
});

test('Strict input validation rejects disallowed fields, prototype keys, and invalid profile parameters', async () => {
  const dep = makeTempDeployment({
    worlds: { journey: { imageStyle: 'A', imageCast: 'B', imageStyleCast: 'C' } },
  });
  try {
    const world = createJourneyPromptEditorWorld(makeWorldContext(dep), {
      fetchImpl: async () => { throw new Error('offline'); },
    });
    const tools = getToolsMap(world);

    for (const badArgs of [
      null,
      [],
      'str',
      { imageStyle: 123 },
      { imageCast: null },
      { imageStyleCast: true },
      { enabled: false },
      { imageKey: 'stolen' },
      { imageCastChance: '0.5' },
      { homeCity: '北京' },
      JSON.parse('{"__proto__":"pollute"}'),
    ]) {
      assert.equal((await tools.journey_editor_prompt_preview.handler(badArgs)).failed, true);
      assert.equal((await tools.journey_editor_prompt_save.handler(badArgs)).failed, true);
    }

    assert.equal((await tools.journey_editor_prompt_read.handler({ imageStyle: 'x' })).failed, true);
    assert.equal((await tools.journey_editor_prompt_history.handler({ limit: 0 })).failed, true);
    assert.equal((await tools.journey_editor_prompt_history.handler({ limit: 99 })).failed, true);
    assert.equal((await tools.journey_editor_prompt_rollback.handler({ target: 'invalid' })).failed, true);
    assert.equal((await tools.journey_editor_prompt_profile_save.handler({ matchProtocol: 'invalid', fromCurrent: true })).failed, true);
    assert.equal((await tools.journey_editor_prompt_profile_save.handler({ matchPreset: 'invalid', fromCurrent: true })).failed, true);
    assert.equal((await tools.journey_editor_prompt_profile_save.handler({ profileId: '../bad', fromCurrent: true })).failed, true);
    assert.equal((await tools.journey_editor_prompt_profile_delete.handler({ profileId: 'missing' })).failed, true);
  } finally {
    dep.cleanup();
  }
});
