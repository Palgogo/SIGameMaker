import assert from 'node:assert/strict';
import {mkdtemp,readFile,readdir,rm,writeFile,access} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawn} from 'node:child_process';
import {createHash,randomUUID} from 'node:crypto';
import {createServer} from 'node:net';
import {request as httpRequest} from 'node:http';
import {once} from 'node:events';
import {Readable} from 'node:stream';
import {setTimeout as delay} from 'node:timers/promises';
import {zipSync,strToU8} from '../web/vendor/fflate.js';
import {MAX_ORIGINAL} from '../original-archive-store.mjs';

const root=dirname(dirname(fileURLToPath(import.meta.url))),data=await mkdtemp(join(tmpdir(),'maker-originals-test-'));
const header={'X-Quiz-Workspace':'1'},prefix='/api/workspace';
const originalDir=join(data,'originals');
let proc,base;
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const originalPath=hash=>prefix+'/originals/'+hash;
const attempts=prefix+'/import-attempts';
const drafts=prefix+'/drafts';
const exists=async file=>{try{await access(file);return true;}catch(e){if(e.code==='ENOENT')return false;throw e;}};
async function start(preview=true){
 const probe=createServer();probe.listen(0,'127.0.0.1');await once(probe,'listening');
 const {port}=probe.address();await new Promise((resolve,reject)=>probe.close(e=>e?reject(e):resolve()));
 base='http://127.0.0.1:'+port;
 proc=spawn(process.execPath,['server.mjs'],{cwd:root,env:{...process.env,DATA_DIR:data,PORT:String(port),HOST:'127.0.0.1',WORKSPACE_PREVIEW:preview?'1':'0'},stdio:['ignore','ignore','inherit']});
 for(let i=0;i<100;i++){if(proc.exitCode!==null)throw Error('server exited');try{if((await req('/api/state')).ok)return;}catch{}await delay(50);}
 throw Error('server not ready');
}
async function stop(){if(proc?.exitCode===null){proc.kill();await once(proc,'exit');}}
const req=(url,options={})=>fetch(base+url,{...options,headers:{...header,...options.headers}});
async function json(url,method='GET',body,status=200){
 const response=await req(url,{method,...(body===undefined?{}:{body:JSON.stringify(body),headers:{'Content-Type':'application/json'}})});
 const value=await response.json();assert.equal(response.status,status,JSON.stringify(value));return value;
}
async function upload(hash,body,status=200){
 const response=await req(originalPath(hash),{method:'PUT',body:Readable.from([body.subarray(0,7),body.subarray(7)]),duplex:'half'});
 const value=await response.json();assert.equal(response.status,status,JSON.stringify(value));return value;
}
async function download(hash,bytes){
 const response=await req(originalPath(hash));
 assert.equal(response.status,200);assert.equal(response.headers.get('Content-Type'),'application/octet-stream');
 assert.match(response.headers.get('Content-Disposition'),/^attachment;/);
 assert.equal(response.headers.get('Cache-Control'),'no-store');
 assert.equal(response.headers.get('Content-Length'),String(bytes.length));
 assert.deepEqual(Buffer.from(await response.arrayBuffer()),bytes);
}
const neutral=Buffer.from(zipSync({'content.xml':strToU8('<package name="Neutral fixture"><rounds/></package>'),'opaque.bin':new Uint8Array([0,8,255])}));
const other=Buffer.from('Invalid archive — retained for failed import review','utf8');
const alternate=Buffer.from(zipSync({'content.xml':strToU8('<package name="Neutral alternate"><rounds/></package>')}));
const hash=sha(neutral),otherHash=sha(other),alternateHash=sha(alternate);
async function begin(hash,filename='Neutral fixture.siq'){return json(attempts,'POST',{sha256:hash,filename},201);}
async function finish(id,status,report){return json(attempts+'/'+id+'/report','POST',{status,report},201);}
const fields={name:'Neutral draft',current:null,media:[],merge:null};
try{
 await start(false);
 assert.equal((await req(originalPath(hash),{method:'PUT',body:neutral})).status,404);
 assert.equal(await exists(originalDir),false);
 await stop();await start();
 assert.equal((await req(originalPath(hash),{method:'PUT',body:neutral})).status,409);
 assert.equal(await exists(originalDir),false);
 await json(prefix+'/migrate','POST',{legacyRevision:0});
 assert.equal((await fetch(base+originalPath(hash),{method:'PUT',body:neutral})).status,403);
 assert.equal((await req(originalPath(hash),{method:'PUT',body:neutral,headers:{'Sec-Fetch-Site':'cross-site'}})).status,403);
 assert.equal(await exists(originalDir),false);
 const oversized=await new Promise((resolve,reject)=>{
  const r=httpRequest(base+originalPath(hash),{method:'PUT',headers:{...header,'Content-Length':MAX_ORIGINAL+1}},res=>{res.resume();resolve(res.statusCode);});
  r.on('error',reject);r.end();
 });
 assert.equal(oversized,413);
 assert.equal(await exists(originalDir),false);
 assert.equal((await upload('a'.repeat(64),neutral,400)).code,'original_checksum_mismatch');
 assert.deepEqual(await readdir(join(originalDir,'archives')),[]);
 const initial=await upload(hash,neutral);
 assert.deepEqual(initial,{sha256:hash,bytes:neutral.length,deduplicated:false});
 assert.deepEqual(await upload(hash,neutral),{...initial,deduplicated:true});
 assert.equal((await upload(hash,other,400)).code,'original_checksum_mismatch');
 assert.deepEqual(await readdir(join(originalDir,'archives')),[hash]);
 await download(hash,neutral);await download(hash,neutral);
 assert.equal((await req(originalPath(hash),{method:'HEAD'})).headers.get('Content-Length'),String(neutral.length));
 assert.equal((await req(originalPath(hash),{method:'DELETE'})).status,404);
 await json(attempts,'POST',{sha256:hash,filename:'../unsafe.siq'},400);
 await json(attempts,'POST',{sha256:'f'.repeat(64),filename:'Missing.siq'},404);
 const pending=await begin(hash);
 assert.equal(pending.status,'pending');
 assert.equal((await json(drafts,'POST',{...fields,originalImportId:pending.id},400)).code,'invalid_original_import');
 await json(attempts+'/'+pending.id+'/report','POST',{status:'accepted',report:'not a report'},400);
 let nested={};for(let i=0;i<66;i++)nested={child:nested};
 await json(attempts+'/'+pending.id+'/report','POST',{status:'accepted',report:nested},400);
 await json(attempts+'/'+pending.id+'/report','POST',{status:'accepted',report:{tooLarge:'x'.repeat(255*1024)}},413);
 assert.equal((await json(attempts+'/'+pending.id)).status,'pending');
 const report={warningCount:0,rounds:1,details:['neutral accepted'],format:'v5'};
 // Same-length corruption must not let an attempt finalize or become
 // provenance for a new revision. Test repairs only its own fixture.
 const originalFile=join(originalDir,'archives',hash);
 const sameSizeCorruption=Buffer.from(neutral);sameSizeCorruption[0]^=255;
 await writeFile(originalFile,sameSizeCorruption);
 assert.equal((await json(attempts+'/'+pending.id+'/report','POST',{status:'accepted',report},409)).code,'original_corrupt');
 assert.equal((await json(attempts+'/'+pending.id)).status,'pending');
 await writeFile(originalFile,neutral);
 const completed=await finish(pending.id,'accepted',report);
 assert.equal(completed.status,'accepted');assert.deepEqual(completed.report,report);
 assert.equal((await json(attempts+'/'+pending.id+'/report','POST',{status:'failed',report:{}},409)).code,'import_already_finalized');
 assert.deepEqual(await json(attempts+'/'+pending.id),completed);
 await writeFile(originalFile,sameSizeCorruption);
 const beforeCorruptBind=await json(prefix);
 assert.equal((await json(drafts,'POST',{...fields,originalImportId:pending.id},409)).code,'original_corrupt');
 assert.deepEqual(await json(prefix),beforeCorruptBind);
 await writeFile(originalFile,neutral);
 await upload(otherHash,other);
 const rejected=await begin(otherHash,'Unreadable.siq');
 const rejectedReport=await finish(rejected.id,'failed',{errors:[{code:'invalid_zip',message:'Neutral invalid archive'}]});
 await download(otherHash,other);
 assert.equal((await json(drafts,'POST',{...fields,originalImportId:rejected.id},400)).code,'invalid_original_import');
 const review=await begin(hash,'Needs review.siq');
 await finish(review.id,'review',{issues:[{code:'unsupported'}]});
 assert.equal((await json(drafts,'POST',{...fields,originalImportId:review.id},400)).code,'invalid_original_import');
 await upload(alternateHash,alternate);
 const acceptedAgain=await begin(alternateHash,'Retest fixture.siq');
 const concurrent=await Promise.all(['accepted','review'].map(status=>req(attempts+'/'+acceptedAgain.id+'/report',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({status:'accepted',report:{format:'fixture retest',on:status}})})));
 assert.deepEqual(concurrent.map(r=>r.status).sort(),[201,409]);
 assert.equal((await json(attempts+'/'+acceptedAgain.id)).status,'accepted');
 const list=await json(attempts);
 assert.equal(list.attempts.length,4);assert.ok(list.attempts.every(x=>!Object.hasOwn(x,'report')));
 assert.equal((await json(drafts,'POST',{...fields,originalImportId:randomUUID()},400)).code,'invalid_original_import');
 const created=await json(drafts,'POST',{...fields,originalImportId:pending.id},201);
 assert.equal(created.originalImportId,pending.id);
 const id=created.id,url=drafts+'/'+id;
 const {originalImportId,...oldClient}=created;
 const updated=await json(url,'PUT',{...oldClient,name:'Edited independently'});
 assert.equal(updated.originalImportId,pending.id,'old client omitting new field must not detach provenance');
 await json(url,'PUT',{...updated,originalImportId:null},400);
 await json(url,'PUT',{...created,originalImportId:acceptedAgain.id},409);
 const replaced=await json(url,'PUT',{...updated,originalImportId:acceptedAgain.id});
 assert.equal(replaced.originalImportId,acceptedAgain.id);
 assert.equal((await json(url+'/revisions/1')).originalImportId,pending.id);
 assert.equal((await json(url+'/revisions/3')).originalImportId,acceptedAgain.id);
 const duplicate=await json(url+'/duplicate','POST',{revision:3,name:'Copy'},201);
 assert.equal(duplicate.originalImportId,acceptedAgain.id);
 const preview=await json(url+'/restore','POST',{revision:3,restoreRevision:1,dryRun:true});
 assert.equal(preview.originalImportId,pending.id);
 assert.equal((await json(url)).originalImportId,acceptedAgain.id);
 const restore=await json(url+'/restore','POST',{revision:3,restoreRevision:1,dryRun:false});
 assert.equal(restore.originalImportId,pending.id);assert.equal(restore.revision,4);
 // Detect corruption; neither repeat upload nor download overwrites corrupt bytes.
 const file=join(originalDir,'archives',hash);
 await writeFile(file,Buffer.from('corrupt but private fixture only'));
 assert.equal((await req(originalPath(hash))).status,409);
 assert.equal((await upload(hash,neutral,409)).code,'original_corrupt');
 assert.deepEqual(await readFile(file),Buffer.from('corrupt but private fixture only'));
 await writeFile(file,neutral); // Test-fixture repair only; no server repair path.
 const snapshot=await readFile(join(originalDir,'attempts',pending.id+'.report.json'));
 await stop();await start();
 await download(hash,neutral);await download(otherHash,other);await download(alternateHash,alternate);
 assert.deepEqual(await json(attempts+'/'+pending.id),completed);
 assert.deepEqual(await json(attempts+'/'+rejected.id),rejectedReport);
 assert.deepEqual(await readFile(join(originalDir,'attempts',pending.id+'.report.json')),snapshot);
 assert.equal((await json(url)).originalImportId,pending.id);
 assert.equal((await json(url+'/revisions/3')).originalImportId,acceptedAgain.id);
 assert.equal((await json(drafts+'/'+duplicate.id)).originalImportId,acceptedAgain.id);
 await stop();await start(false);
 assert.equal((await req(originalPath(hash))).status,404);
 assert.equal((await req(attempts)).status,404);
 console.log('PASS: opt-in private original upload/download, bounded streaming/checksum/no overwrite, failed/review/pending attempts and immutable reports, independent stable draft revisions/duplicate/restore, restart and corruption refusal');
}finally{await stop();await rm(data,{recursive:true,force:true});}
