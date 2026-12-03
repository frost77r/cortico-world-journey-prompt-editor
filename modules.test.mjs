import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { compileModules, defaultDocument, migrateLegacy, validateDocument } from './src/modules.mjs';
import { createModulePanel } from './src/module-panel.mjs';
import { PromptEditorStore } from './src/store.mjs';

test('default modules are selectable, scoped, ordered, and render scene fields', () => {
  const doc = validateDocument(defaultDocument());
  const bundled = validateDocument(JSON.parse(readFileSync(
    fileURLToPath(new URL('./default-prompt-modules.json', import.meta.url)), 'utf8',
  )));
  assert.equal(doc.modules.length, 20);
  assert.equal(bundled.enabled, true);
  assert.deepEqual(bundled.modules, doc.modules);
  assert.equal(doc.modules.find(({ id }) => id === 'anatomyCore').scope, 'character');
  assert.equal(doc.modules.find(({ id }) => id === 'directorPriority').priority, -10);
  doc.modules.find((module) => module.id === 'qualityGuard').priority = 20;
  const scene = { city: 'Kobe', place: 'Harbor', weather: 'rain, 24°C', season: 'winter', mood: 'calm', activity: 'walking', subject: 'food' };
  const landscape = compileModules(doc, scene);
  assert.equal(landscape.used[0], 'qualityGuard');
  assert.equal(landscape.used.at(-1), 'directorPriority');
  assert.match(landscape.prompt, /Harbor in Kobe/);
  assert.match(landscape.prompt, /shot subject "food"/);
  assert.doesNotMatch(landscape.prompt, /core facial identity|cel shading|2D anime/i);
  const character = compileModules(doc, scene, { cast: true, facialReference: true });
  assert.equal(character.used.at(-1), 'directorPriority');
  assert.match(character.prompt, /core facial identity/);
  assert.match(character.prompt, /solely for the main character's facial identity/);
  assert.match(character.prompt, /walking/);
  assert.doesNotMatch(character.prompt, /\{\{/);
  const emptyScene = compileModules(doc, { city: 'Xiamen', place: 'Gulangyu', activity: '' }, { cast: true });
  assert.doesNotMatch(emptyScene.prompt, /\bunspecified\b/i);
  assert.match(emptyScene.prompt, /quietly exploring the surroundings/);
});

test('custom modules support ordering, stable candidate draws and disabling', () => {
  const doc = defaultDocument();
  const example = doc.modules[0];
  doc.modules = [
    { ...example, id: 'a', prompt: 'A' },
    { ...example, id: 'b', prompt: 'B', mode: 'scene', enabled: false },
    { ...example, id: 'c', prompt: 'C', mode: 'disabled' },
    { ...example, id: 'd', mode: 'random', candidates: ['D1', 'D2'], priority: 2 },
    { ...example, id: 'e', prompt: 'E' },
  ];
  const clean = validateDocument(doc);
  const initial = compileModules(clean, {}, { cast: true, seed: 'travel' });
  assert.deepEqual(initial.used, ['d', 'a', 'e']);
  assert.deepEqual(compileModules(clean, {}, { cast: true, seed: 'travel' }), initial);
  const selected = Array.from({ length: 20 }, (_, seed) => compileModules(clean, {}, { cast: true, seed }).prompt.slice(0, 2));
  assert.deepEqual([...new Set(selected)].sort(), ['D1', 'D2']);
  doc.modules[4].id = 'a';
  assert.throws(() => validateDocument(doc), /唯一/);
});

test('legacy migration keeps exact three inputs, including newlines, scope and fallback', () => {
  const fields = { imageStyle: 'style\n', imageCast: 'person', imageStyleCast: 'portrait' };
  const doc = validateDocument(migrateLegacy(fields));
  assert.deepEqual(doc.modules.slice(0, 3).map((module) => module.prompt), Object.values(fields));
  assert.equal(doc.enabled, false);
  assert.deepEqual(compileModules(doc, {}, { cast: false }).used, ['imageStyle']);
  assert.deepEqual(compileModules(doc, {}, { cast: true }).used, ['imageCast', 'imageStyleCast']);
  assert.deepEqual(compileModules(migrateLegacy({ ...fields, imageStyleCast: '' }), {}, { cast: true }).used,
    ['imageStyle', 'imageCast']);
});

test('panel persists modules and templates, rejects stale saves, and sends exact preview to test', async (t) => {
  const directory = mkdtempSync(fileURLToPath(new URL('./module-test-', import.meta.url)));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const store = new PromptEditorStore(directory);
  const calls = [];
  let online = false;
  const bridge = {
    readPrompts: async () => ({ fields: { imageStyle: 'original' }, backend: { model: 'test-model' } }),
    async moduleRequest(method, args) {
      calls.push({ method, args });
      if (!online) throw new Error('unavailable');
      return method === 'modulePreview'
        ? { ok: true, prompt: 'exact prompt', model: 'test-model', captureKey: 'scene-version' }
        : { ok: true, title: 'Travel photo' };
    },
  };
  const panel = createModulePanel(store, bridge);
  const initial = await panel('load', {});
  assert.equal(initial.document.modules[0].prompt, 'original');
  const document = defaultDocument();
  document.enabled = true;
  const stored = await panel('save', { document, revision: initial.revision });
  assert.throws(() => validateDocument({ ...document, version: 99 }), /版本/);
  await assert.rejects(panel('save', { document, revision: initial.revision }), /配置已变化/);
  assert.deepEqual((await createModulePanel(store, bridge)('load', {})).document, stored.document);
  await panel('template', { name: 'Travel', document });
  assert.deepEqual((await panel('load', {})).templates.Travel, stored.document);
  await panel('save', { document: { ...document, enabled: false }, revision: stored.revision });
  assert.deepEqual(JSON.parse(readFileSync(join(store.storeDir, 'prompt-modules.previous.json'), 'utf8')), stored.document);
  assert.equal((await panel('preview', { document, cast: true })).live, false);
  online = true;
  const preview = await panel('preview', { document, cast: false });
  assert.equal(preview.live, true);
  await panel('test', { document, cast: false, expectedPrompt: preview.prompt, expectedModel: preview.model,
    expectedCaptureKey: preview.captureKey });
  assert.deepEqual(calls.at(-1), { method: 'moduleTest',
    args: [stored.document, false, 'exact prompt', 'test-model', 'scene-version'] });
});

test('combined mode reads live legacy fields once and keeps the original cast-style fallback', () => {
  const original = { imageStyle: 'LANDSCAPE_STYLE', imageCast: 'CAST_IDENTITY', imageStyleCast: 'CAST_STYLE' };
  const migrated = migrateLegacy(original);
  const doc = validateDocument({ ...migrated, strategy: 'combined',
    modules: [...migrated.modules, { ...defaultDocument().modules[0], id: 'customIdentity' }] });
  const landscape = compileModules(doc, {}, { legacy: original });
  assert.deepEqual(landscape.used, ['imageStyle']);
  assert.match(landscape.prompt, /LANDSCAPE_STYLE/);
  assert.doesNotMatch(landscape.prompt, /CAST_IDENTITY|CAST_STYLE/);
  const portrait = compileModules(doc, {}, { legacy: { ...original, imageCast: 'NEW_IDENTITY' }, cast: true });
  assert.deepEqual(portrait.used, ['imageStyleCast', 'imageCast', 'customIdentity']);
  assert.match(portrait.prompt, /NEW_IDENTITY/);
  assert.doesNotMatch(portrait.prompt, /CAST_IDENTITY|LANDSCAPE_STYLE/);
  assert.deepEqual(compileModules(doc, {}, { legacy: { ...original, imageStyleCast: '' }, cast: true }).used,
    ['imageStyle', 'imageCast', 'customIdentity']);
});

test('AI module draft has no active effect and requires a current panel review', async (t) => {
  const directory = mkdtempSync(fileURLToPath(new URL('./module-test-', import.meta.url)));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const panel = createModulePanel(new PromptEditorStore(directory), {
    readPrompts: async () => ({ fields: {}, backend: { model: 'test-model' } }),
  });
  const initial = await panel('readModules', {});
  const first = await panel('stageModules', {
    revision: initial.revision, changes: [{ id: 'identityCore', prompt: 'First proposal' }],
  });
  const review = await panel('load', {});
  assert.equal(review.document.modules[0].prompt, initial.document.modules[0].prompt);
  assert.equal(review.pending.document.modules[0].prompt, 'First proposal');
  await assert.rejects(panel('stageModules', {
    revision: initial.revision, changes: [{ id: 'identityCore', prompt: 'Stale proposal' }],
  }), /已变化/);
  await panel('stageModules', {
    revision: first.revision, changes: [{ id: 'identityCore', prompt: 'New proposal' }],
  });
  await assert.rejects(panel('save', {
    document: review.pending.document, revision: review.revision, pendingRevision: first.revision,
  }), /已变化/);
  const latest = await panel('load', {});
  await panel('save', {
    document: latest.pending.document, revision: latest.revision, pendingRevision: latest.pending.revision,
  });
  const final = await panel('load', {});
  assert.equal(final.document.modules[0].prompt, 'New proposal');
  assert.equal(final.pending, null);
});
