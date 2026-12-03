import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import test from 'node:test';
import { defaultDocument, MODULE_FILE } from '../src/modules.mjs';

const stage = process.env.JOURNEY_MODULE_TEST_STAGE;

test('patched Journey shares preview with cloud and ComfyUI, rejects stale tests, and retains legacy routing',
  { skip: !stage }, async (t) => {
    const load = (name) => import(pathToFileURL(join(stage, 'src', name)).href);
    const { photoMethods } = await load('world-photo.ts');
    const { webUiMethods } = await load('world-webui.ts');
    const { cityByName, CITIES } = await load('geo/cities.ts');
    const { JOURNEY_DEFAULTS } = await load('config.ts');
    const city = cityByName('杭州') ?? CITIES[0];
    const dataDir = join(stage, 'test-data');
    mkdirSync(join(dataDir, 'journey-prompt-editor'), { recursive: true });
    const cfg = {
      ...JOURNEY_DEFAULTS(), imageProtocol: 'openai', imagePreset: 'custom',
      imageApi: 'http://127.0.0.1:9/v1', imageModel: 'test-model',
      imageStyle: 'LEGACY_STYLE_MARKER', imageUseRefs: false, imageCastChance: 1,
      imageDirector: 'manual',
    };
    const scene = { ok: true, city, hour: 14, dateKey: '2026-11-30', spot: '西湖', onRoad: false, mode: '' };
    const subject = {
      ...photoMethods, cfg, opts: { dataDir }, st: { leg: null }, photoGeneration: 0,
      photos: { generation: () => 0 },
      realNow: () => new Date('2026-11-30T06:00:00Z'),
      worldNow: () => new Date('2026-11-30T06:00:00Z'),
      photoSceneNow: () => scene,
      weatherForCity: () => null,
      photoConfigProblem: () => null,
      imageKey: () => '',
      resolveHome: () => ({ city }),
      cityOrNull: () => undefined,
      photoDoingNow: () => 'exploring the waterfront',
      photoCompanionsAt: () => [],
      readLifeLibraryHint: () => '',
      loadRefDataUrls: () => ({ urls: [], dropped: [] }),
      shooting: false,
    };
    const requests = [];
    t.mock.method(globalThis, 'fetch', async (url, init) => {
      requests.push({ url: String(url), body: JSON.parse(init.body) });
      return new Response('fixture stops after request dispatch', { status: 403 });
    });
    const invoke = (method, args) => webUiMethods.panelInvoke.call(subject, 'settings', method, args);
    const doc = { ...defaultDocument(), enabled: true, model: 'test-model' };
    const review = await invoke('modulePreview', [doc, true]);
    assert.equal(review.ok, true, review.reason);
    assert.match(review.prompt, /core facial identity/);
    assert.equal(requests.length, 0);
    assert.equal(subject.photoGeneration, 0);
    const wrong = await invoke('moduleTest', [doc, true, 'different', review.model, review.captureKey]);
    assert.equal(wrong.ok, false);
    assert.equal(requests.length, 0);
    await invoke('moduleTest', [doc, true, review.prompt, review.model, review.captureKey]);
    assert.equal(requests.length, 1);
    assert.equal(requests[0].body.prompt, review.prompt);

    writeFileSync(join(dataDir, 'journey-prompt-editor', MODULE_FILE), JSON.stringify(doc), 'utf8');
    await subject.maybePhoto(city, scene.hour, scene.dateKey, scene.spot, null, true);
    assert.equal(requests[1].body.prompt, review.prompt);

    const combined = { ...doc, strategy: 'combined' };
    cfg.imageCast = 'LEGACY_CAST_MARKER';
    cfg.imageStyleCast = 'LEGACY_CAST_STYLE_MARKER';
    const combinedReview = await invoke('modulePreview', [combined, true]);
    assert.equal(combinedReview.ok, true, combinedReview.reason);
    assert.match(combinedReview.prompt, /LEGACY_CAST_STYLE_MARKER/);
    assert.match(combinedReview.prompt, /LEGACY_CAST_MARKER/);
    assert.match(combinedReview.prompt, /core facial identity/);
    assert.doesNotMatch(combinedReview.prompt, /LEGACY_STYLE_MARKER/);
    const combinedLandscape = await invoke('modulePreview', [combined, false]);
    assert.match(combinedLandscape.prompt, /LEGACY_STYLE_MARKER/);
    assert.doesNotMatch(combinedLandscape.prompt, /LEGACY_CAST_MARKER|LEGACY_CAST_STYLE_MARKER|core facial identity/);
    writeFileSync(join(dataDir, 'journey-prompt-editor', MODULE_FILE), JSON.stringify(combined), 'utf8');
    await subject.maybePhoto(city, scene.hour, scene.dateKey, scene.spot, null, true);
    assert.equal(requests.pop().body.prompt, combinedReview.prompt);
    cfg.imageCast = '';
    cfg.imageStyleCast = '';

    cfg.imageModel = 'other-model';
    await subject.maybePhoto(city, scene.hour, scene.dateKey, scene.spot, null, true);
    assert.match(requests[2].body.prompt, /LEGACY_STYLE_MARKER/);

    cfg.imageProtocol = 'comfyui';
    cfg.imageApi = 'http://127.0.0.1:9';
    cfg.imageWorkflow = JSON.stringify({ 1: { class_type: 'CLIPTextEncode', inputs: { text: 'original' } } });
    cfg.imagePromptNode = '1';
    const landscape = await invoke('modulePreview', [{ ...doc, model: '' }, false]);
    assert.equal(landscape.ok, true, landscape.reason);
    assert.doesNotMatch(landscape.prompt, /core facial identity/);
    await invoke('moduleTest', [{ ...doc, model: '' }, false, landscape.prompt, landscape.model, landscape.captureKey]);
    assert.equal(requests[3].body.prompt['1'].inputs.text, landscape.prompt);
  });
