import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import test from 'node:test';
import { compileImagePrompt } from '../src/v2/compile.mjs';
import { defaultsV2, migrateLegacyRules } from '../src/v2/migrations.mjs';
import { createRuleService } from '../src/v2/service.mjs';
import { readPublished } from '../src/v2/store.mjs';
import { documentSchema, ENGINE, PROTOCOL } from '../src/v2/schema.mjs';

const rule = (id, prompt, extra = {}) => ({ id, name: id, prompt, enabled: true, scope:'all',
  category:'presentation', channel:'positive', mode:'fixed', priority:0, candidates:[], ...extra });
const factory = t => {
  const directory = mkdtempSync(join(tmpdir(),'prompt-v2-'));
  t.after(() => rmSync(directory,{ recursive:true,force:true }));
  return directory;
};
const publish = async (rpc, state) => {
  const review = await rpc('reviewPublish',{ expectedRevision:state.draftRevision });
  return rpc('publish',{ expectedRevision:state.draftRevision, reviewedHash:review.hash });
};

test('strict rules and deterministic scoped compiler preserve explicit order, conditions and channels', () => {
  const doc = defaultsV2();
  doc.commonModules = [rule('style','shared'),rule('stable','',{mode:'random',candidates:['候选一','候选二','🌙']}),
    rule('face','reference',{scope:'character', when:{hasFaceRef:true}})];
  doc.profiles[0].modules = [rule('style','life override'),rule('room','Room {{life.room}}',{mode:'scene'}),
    rule('night','no blur',{channel:'negative',when:{timePhase:['night']}}),rule('director','direction',{channel:'director'})];
  doc.profiles[0].modelOverrides = [{id:'exact',priority:1,match:{model:'Model-X'},modules:[rule('style','model override')]}];
  const args={document:doc,world:'life',purpose:'photo',cast:true,moduleSeed:'中文🌙',
    scene:{life:{room:'room1'},timePhase:'night'},backendCaps:{model:'Model-X',negative:true},referenceFacts:{hasFaceRef:true}};
  const out=compileImagePrompt(args);
  assert.deepEqual(compileImagePrompt(args),out);
  assert.equal(out.positive.split('\n\n')[0],'model override');
  assert.match(out.positive,/Room room1/);
  assert.match(out.positive,/reference/);
  assert.equal(out.negative,'no blur');
  assert.equal(out.directorBrief,'direction');
  assert.equal(out.trace.find(m=>m.id==='style').layer,'life-photo/exact');
  assert.equal(compileImagePrompt({...args,cast:false,backendCaps:{negative:false}}).negativeAction,'unsupported');
  assert.throws(()=>compileImagePrompt({...args,scene:{}}),{code:'SCENE_REQUIRED'});
  assert.throws(()=>compileImagePrompt({...args,document:{...doc,unexpected:true}}),{code:'INVALID_RULE'});
  doc.profiles[0].modelOverrides.push({ ...doc.profiles[0].modelOverrides[0],id:'ambiguous' });
  assert.throws(()=>compileImagePrompt(args),{code:'PROFILE_AMBIGUOUS'});
  assert.deepEqual(JSON.parse(readFileSync(new URL('../src/v2/rules.schema.json',import.meta.url),'utf8')),documentSchema);
});

test('workspace isolates legacy files, locks concurrent revisions, publishes and rolls back immutably', async t=>{
  const dir=factory(t);const old=join(dir,'prompt-modules.json');
  writeFileSync(old,'{"sentinel":"old"}');
  const rpc=createRuleService(dir,{centerRequest:async()=>{ throw Object.assign(new Error('not found'),{code:'RPC_NOT_FOUND'}); }});
  const initial=await rpc('load');
  const saved=await rpc('saveDraft',{document:initial.document,expectedRevision:initial.draftRevision});
  await assert.rejects(rpc('saveDraft',{document:initial.document,expectedRevision:initial.draftRevision}),{code:'REVISION_CONFLICT'});
  await assert.rejects(rpc('publish',{expectedRevision:saved.draftRevision,reviewedHash:'wrong'}),{code:'REVISION_CONFLICT'});
  const first=await publish(rpc,saved);
  const reopened=createRuleService(dir,{});
  assert.equal((await reopened('load')).baseRevision,first.baseRevision);
  const updated=structuredClone(first.document);updated.commonModules[0].prompt='changed';
  const second=await publish(rpc,await rpc('saveDraft',{document:updated,expectedRevision:first.draftRevision}));
  assert.notEqual(first.baseRevision,second.baseRevision);
  const rolled=await publish(rpc,await rpc('restore',{revision:first.baseRevision,expectedRevision:second.draftRevision}));
  assert.notEqual(rolled.baseRevision,first.baseRevision);
  assert.deepEqual(rolled.document,first.document);
  assert.equal((await rpc('history')).length,3);
  assert.equal(readFileSync(old,'utf8'),'{"sentinel":"old"}');
  const pointer=join(dir,'v2','active.json');
  const active=JSON.parse(readFileSync(pointer));
  writeFileSync(pointer,JSON.stringify({...active,file:'../../other.json'}));
  assert.throws(()=>readPublished(join(dir,'v2')),{code:'RELEASE_INVALID'});
  assert.equal((await rpc('load')).releaseError.code,'RELEASE_INVALID');
});

test('AI staging is scoped, cannot publish, and expired edits cannot replace a fresh human draft', async t=>{
  const rpc=createRuleService(factory(t),{});
  const initial=await rpc('load');
  await assert.rejects(rpc('stageModules',{revision:initial.draftRevision,modules:[]}),{code:'INVALID_RULE'});
  await rpc('stageModules',{revision:initial.draftRevision,scope:'life-photo',modules:[rule('extra','note')]});
  const staged=await rpc('load');
  assert.deepEqual(staged.document,initial.document);
  assert.equal(staged.pending.document.profiles[0].modules[0].id,'extra');
  await assert.rejects(rpc('reviewPublish',{expectedRevision:staged.draftRevision}),{code:'REVISION_CONFLICT'});
  const updated=await rpc('saveDraft',{document:initial.document,expectedRevision:staged.draftRevision});
  await assert.rejects(rpc('reviewAssistant',{accept:true,pendingHash:staged.pendingHash,expectedRevision:updated.draftRevision}),{code:'REVISION_CONFLICT'});
});

test('migration preserves a restricted copy and requires a review; combined requires the original triplet',async t=>{
  const doc=defaultsV2();
  const old={ version:1, enabled:true, strategy:'combined', model:'local-model', modules:[
    { id:'oldRoom',name:'room',category:'variation',scope:'all',enabled:true,mode:'scene',priority:1,
      prompt:'Room {{room}}',candidates:[] }] };
  assert.throws(()=>migrateLegacyRules(old,'life-photo',doc),{code:'INVALID_LEGACY'});
  const source={document:old,fields:{imageStyle:'classic',imageCast:'cast',imageStyleCast:'none'},negative:'avoid blur'};
  const dir=factory(t);
  const rpc=createRuleService(dir,{});
  const state=await rpc('load');
  const inspect=await rpc('inspectMigration',{source,target:'life-photo'});
  const args={source,target:'life-photo',expectedRevision:state.draftRevision,reviewedHash:inspect.reviewHash};
  await assert.rejects(rpc('applyMigration',{...args,conflictPolicy:'replace'}),{code:'REVISION_CONFLICT'});
  const after=await rpc('applyMigration',args);
  assert.equal(after.current,null);
  const overrides=after.document.profiles[0].modelOverrides;
  assert.equal(overrides[0].match.model,'local-model');
  assert.equal(overrides[0].modules.find(m=>m.id==='oldRoom').prompt,'Room {{life.room}}');
  const archive=JSON.parse(readFileSync(join(dir,'v2','migrations',inspect.report.importId+'.json')));
  assert.deepEqual(archive.original,source);
  const again=await rpc('inspectMigration',{source:{...source,document:{...old,model:''}},target:'life-photo'});
  assert.ok(again.report.warnings.length);
  assert.throws(()=>migrateLegacyRules({...source,drafts:[{apiKey:'do-not-store'}]},'life-photo',doc),{code:'INVALID_LEGACY'});
});

test('consumer status separates unadapted World, drafts and verified published revisions',async t=>{
  const mock = { async centerRequest(world,method,payload) {
    if(world==='life')throw Object.assign(new Error('未发现新协议接口'),{code:'RPC_NOT_FOUND'});
    if(method==='imagePromptPreview') {
      assert.equal(payload.draftDocument.schemaVersion,2);
      return {ok:true,sceneOrigin:'live',positive:'real scene',source:'draft',previewToken:null,revision:null};
    }
    return {ok:true,world:'journey',protocol:PROTOCOL,protocolVersions:[1],schemaVersions:[2],engineIds:[ENGINE],
      mode:'center',status:'current',activeRevision:this.revision,supportedPurposes:['photo'],rpc:{preview:true},
      coverage:{ui:'supported'}};
  }};
  const rpc=createRuleService(factory(t),mock);
  const first=await rpc('load');
  const sample=await rpc('preview',{world:'life',purpose:'photo',cast:false});
  assert.equal(sample.previewToken,null);
  assert.equal(sample.sceneOrigin,'sample');
  const p=await publish(rpc,await rpc('saveDraft',{document:first.document,expectedRevision:first.draftRevision}));
  mock.revision=p.baseRevision;
  const status=await rpc('capabilities');
  assert.equal(status[0].state,'unavailable');
  assert.equal(status[1].state,'current');
  const live=await rpc('preview',{world:'journey',purpose:'photo',cast:true,document:p.document,live:true});
  assert.equal(live.positive,'real scene');
  mock.revision='old';
  assert.equal((await rpc('capabilities'))[1].state,'out-of-date');
});
