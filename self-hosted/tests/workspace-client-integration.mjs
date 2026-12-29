import assert from 'node:assert/strict';
import {mkdtemp,readFile,access,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawn} from 'node:child_process';
import {createServer} from 'node:net';
import {once} from 'node:events';
import {setTimeout as delay} from 'node:timers/promises';
import {createHash} from 'node:crypto';
import {createWorkspaceClient,isWorkspaceConflict} from '../web/workspace-client.js';
import {zipSync,strToU8} from '../web/vendor/fflate.js';

const root=process.env.MAKER_TEST_ROOT||dirname(dirname(fileURLToPath(import.meta.url))),dir=await mkdtemp(join(tmpdir(),'maker-client-test-'));
let server,base;
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
async function start(preview){
 const probe=createServer();probe.listen(0,'127.0.0.1');await once(probe,'listening');const port=probe.address().port;await new Promise(resolve=>probe.close(resolve));
 base='http://127.0.0.1:'+port;
 server=spawn(process.execPath,['server.mjs'],{cwd:root,env:{...process.env,PORT:String(port),HOST:'127.0.0.1',DATA_DIR:dir,WORKSPACE_PREVIEW:preview?'1':'0'},stdio:['ignore','ignore','inherit']});
 for(let i=0;i<100;i++){if(server.exitCode!==null)throw Error('server exited');try{if((await fetch(base+'/api/state',{headers:{'X-Quiz-Workspace':'1'}})).ok)return;}catch{}await delay(50);}throw Error('server not ready');
}
async function stop(){if(server?.exitCode===null){server.kill();await once(server,'exit');}}
const exists=async path=>{try{await access(path);return true;}catch(error){if(error.code==='ENOENT')return false;throw error;}};
const req=async(path,json)=>{const r=await fetch(base+path,{method:json?'PUT':'GET',headers:{'X-Quiz-Workspace':'1','Content-Type':'application/json'},...(json?{body:JSON.stringify(json)}:{})});assert.ok(r.ok);return r.json();};
const pack=(prefix,name,answer,mediaIds=[])=>({id:prefix+'-pack',name,rounds:[{id:prefix+'-round',name:'R',type:'standard',themes:[{id:prefix+'-theme',name:'T',questions:[{id:prefix+'-question',type:'simple',price:100,answer,steps:mediaIds.map((mediaId,i)=>({id:prefix+'-step-'+i,type:'image',mediaId,filename:'neutral.png'}))}]}]}]});
const question=doc=>doc.current.rounds[0].themes[0].questions[0];
function tracked(){const requests=[];const client=createWorkspaceClient({baseUrl:base,fetchImpl:(url,opts)=>{requests.push([opts.method,new URL(url).pathname]);return fetch(url,opts);}});return {client,requests};}
const neutral=Buffer.from(zipSync({'content.xml':strToU8('<package name="neutral"><rounds/></package>'),'opaque.bin':new Uint8Array([0,8,255])}));
const opaque=new File([neutral],'neutral.siq',{type:'application/zip'});
try{
 await start(false);
 let {client,requests}=tracked();assert.equal((await client.probe()).mode,'legacy');assert.deepEqual(requests,[['GET','/api/workspace']]);assert.equal(await exists(join(dir,'workspace.json')),false);
 await stop();await start(true);({client,requests}=tracked());
 assert.equal((await client.probe()).mode,'migration');
 await req('/api/state',{revision:0,current:pack('legacy','Legacy','Keep me'),media:[],merge:null});
 const frozen=await readFile(join(dir,'state.json'));
 await assert.rejects(client.migrate(0),e=>isWorkspaceConflict(e)&&e.revision===1);
 assert.equal(await exists(join(dir,'workspace.json')),false);
 assert.equal((await client.probe()).legacy_revision,1);
 const migration=await client.migrate(1);assert.equal(migration.mode,'workspace');assert.equal(migration.drafts.length,1);
 const legacy=await client.load(migration.drafts[0].id);assert.equal(question(legacy).answer,'Keep me');
 const bytes=new Uint8Array([1,2,3]),blob1=new Blob([bytes],{type:'image/png'}),blob2=new Blob([bytes],{type:'image/png'});
 const media=new Map([['one',blob1],['two',blob2]]);
 const alternate=await client.create({name:'Other',current:pack('other','Other','Initial',['one','two']),media,merge:null});
 assert.equal(alternate.revision,1);assert.equal(alternate.media.size,2);
 const hash=sha(bytes),puts=()=>requests.filter(([m,p])=>m==='PUT'&&p==='/api/blob/'+hash).length;
 assert.equal(puts(),1,'one upload for equal bytes');
 const heads=requests.filter(([m,p])=>m==='HEAD'&&p==='/api/blob/'+hash).length;assert.ok(heads===0||heads===1,'bounded fallback probe');
 if(process.env.REQUIRE_LIVE_BACKEND==='1'){assert.equal(heads,0,'live backend supports batch without per-file HEAD');assert.ok(requests.some(([m,p])=>m==='POST'&&p==='/api/blobs/exists'));}
 const more1=new Blob([new Uint8Array([5,6,7])]),more2=new Blob([new Uint8Array([5,6,7])]),hash2=sha(new Uint8Array([5,6,7]));
 await Promise.all([client.storeMedia(more1),client.storeMedia(more2)]);
 assert.equal(requests.filter(([m,p])=>m==='PUT'&&p==='/api/blob/'+hash2).length,1,'inflight uploads share digest');
 const peer=tracked().client;
 const old=await peer.load(alternate.id);
 assert.deepEqual(new Uint8Array(await old.media.get('one').arrayBuffer()),bytes);
 assert.equal(old.media.get('one'),old.media.get('two'),'download deduplicated across IDs');
 // Reuse is opt-in and based on previously verified digest+MIME, not media ID.
 const transport=tracked(),first=await transport.client.load(alternate.id);
 transport.requests.length=0;
 const reused=await transport.client.load(alternate.id,{reuseMedia:first.media});
 assert.equal(reused.media.get('one'),first.media.get('one'));
 assert.deepEqual(transport.requests,[['GET','/api/workspace/drafts/'+alternate.id]]);
 transport.requests.length=0;
 const untrusted=new Map([['one',new Blob([bytes],{type:'image/png'})]]);
 await transport.client.load(alternate.id,{reuseMedia:untrusted});
 assert.ok(transport.requests.some(([m,p])=>m==='GET'&&p==='/api/blob/'+hash),'unverified identity must fetch bytes');
 const changed=await client.create({name:'Changed media',current:pack('changed','Changed media','Changed',['one']),media:new Map([['one',new Blob([new Uint8Array([9,8,7])],{type:'image/png'})]]),merge:null});
 transport.requests.length=0;
 const changedLoaded=await transport.client.load(changed.id,{reuseMedia:first.media});
 assert.deepEqual(new Uint8Array(await changedLoaded.media.get('one').arrayBuffer()),new Uint8Array([9,8,7]));
 assert.ok(transport.requests.some(([m,p])=>m==='GET'&&p==='/api/blob/'+sha(new Uint8Array([9,8,7]))),'same ID/new hash must fetch verified bytes');

 question(alternate).answer='Winner';const saved=await client.save(alternate);
 assert.equal(saved.revision,2);assert.equal(alternate.revision,1);assert.equal(puts(),1);
 question(old).answer='Local loser kept';
 let conflict;try{await peer.save(old);}catch(error){conflict=error;}
 assert.ok(isWorkspaceConflict(conflict));assert.equal(conflict.revision,2);
 assert.equal(question(old).answer,'Local loser kept');assert.equal(question(conflict.localSnapshot).answer,'Local loser kept');
 const recovered=await peer.recoverConflict(conflict.localSnapshot,{name:'Recovered copy'});
 assert.notEqual(recovered.id,saved.id);assert.equal(question(recovered).answer,'Local loser kept');assert.equal(question(await client.load(saved.id)).answer,'Winner');
 const duplicate=await client.duplicate(saved.id,{revision:2,name:'Duplicate'});assert.notEqual(duplicate.id,saved.id);assert.equal(question(duplicate).answer,'Winner');
 const history=await client.history(saved.id);assert.deepEqual(history.history,[{revision:1}]);
 assert.equal(question(await client.loadRevision(saved.id,1)).answer,'Initial');
 const preview=await client.restore(saved.id,{revision:2,restoreRevision:1,dryRun:true});assert.equal(preview.dryRun,true);assert.equal(question(preview).answer,'Initial');assert.equal(question(await client.load(saved.id)).answer,'Winner');
 const restored=await client.restore(saved.id,{revision:2,restoreRevision:1,dryRun:false});assert.equal(restored.revision,3);assert.equal(question(restored).answer,'Initial');
 let watched;const watch=client.watch({intervalMs:250,onCatalog:v=>{watched=v;}});try{
  for(let i=0;i<20&&!watched;i++)await delay(30);assert.ok(watched?.drafts.some(x=>x.id===saved.id&&x.revision===3));
  question(restored).answer='Remote edit';const update=await peer.save(restored);assert.equal(update.revision,4);
  for(let i=0;i<30&&!watched?.drafts.some(x=>x.id===saved.id&&x.revision===4);i++)await delay(50);assert.ok(watched.drafts.some(x=>x.id===saved.id&&x.revision===4));assert.equal(question(restored).answer,'Remote edit');assert.equal(restored.revision,3);
 }finally{watch();}
 // Baseline #4 has no focus route; on new backend test exact focus contract.
 const focus=await client.focus({draftId:saved.id,roundId:'other-round'});if(focus){assert.equal(focus.draftId,saved.id);assert.equal((await client.getContext({own:true})).draftId,saved.id);assert.equal(await peer.focus({draftId:null}),null);assert.equal((await client.getContext()).draftId,saved.id,'clearing other session cannot clear current focus');await assert.rejects(client.focus({draftId:saved.id,roundId:'invalid-round'}),e=>e.code==='invalid_context');await client.focus({draftId:null});assert.equal(await client.getContext({own:true}),null);}else {assert.equal(await client.getContext(),null);assert.notEqual(process.env.REQUIRE_LIVE_BACKEND,'1','actual live context endpoint required');}
 const count=requests.length;assert.equal(await client.beginImport(opaque),null);assert.equal(requests.length,count,'opt-out performs no request');
 const attempt=await client.beginImport(opaque,{retain:true});assert.equal(attempt.sha256,sha(neutral));assert.equal(attempt.status,'pending');
 await assert.rejects(client.create({name:'Pending forbidden',current:null,media:new Map(),originalImportId:attempt.id}),e=>e.code==='invalid_original_import');
 const accepted=await client.finishImport(attempt.id,{status:'accepted',report:{warningCount:0,rounds:1}});
 assert.equal(accepted.status,'accepted');
 const bound=await client.create({name:'Bound',current:null,media:new Map(),originalImportId:attempt.id});assert.equal(bound.originalImportId,attempt.id);
 const again=await client.beginImport(opaque,{retain:true});assert.notEqual(again.id,attempt.id);
 assert.equal(requests.filter(([m,p])=>m==='PUT'&&p.startsWith('/api/workspace/originals/')).length,1,'original dedup');
 await client.finishImport(again.id,{status:'review',report:{warnings:['neutral review']}});
 const third=await client.beginImport(new File(['not a zip'],'invalid.siq'),{retain:true});const cancelled=await client.cancelImport(third.id);assert.equal(cancelled.status,'failed');assert.equal(cancelled.report.reason,'cancelled');
 const fourth=await client.beginImport(opaque,{retain:true});await client.finishImport(fourth.id,{status:'failed',report:{reason:'parser rejected input'}});
 await assert.rejects(client.finishImport(attempt.id,{status:'failed',report:{}}),e=>e.code==='import_already_finalized');
 assert.equal((await client.importAttempt(attempt.id)).status,'accepted');assert.deepEqual(Buffer.from(await (await client.downloadOriginal(attempt.sha256)).arrayBuffer()),neutral);
 const reports=await client.listImportAttempts();assert.equal(reports.attempts.length,4);assert.deepEqual(new Set(reports.attempts.map(a=>a.status)),new Set(['accepted','review','failed']));
 assert.deepEqual(await readFile(join(dir,'state.json')),frozen,'legacy bytes still frozen');
 await stop();await start(true);({client}=tracked());assert.equal((await client.probe()).mode,'workspace');assert.equal(question(await client.load(legacy.id)).answer,'Keep me');assert.equal(question(await client.load(saved.id)).answer,'Remote edit');assert.equal((await client.load(bound.id)).originalImportId,attempt.id);
 console.log('PASS workspace browser-client transport on actual server: fallback, explicit migration, independent drafts, deduplicated media, stale copy recovery, history, poll, exact originals immutable outcomes, restart');
}finally{await stop();await rm(dir,{recursive:true,force:true});}
