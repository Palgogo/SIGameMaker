import assert from 'node:assert/strict';
import {mkdtemp,mkdir,readFile,writeFile,symlink,rm,access} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {createServer} from 'node:net';
import {setTimeout as delay} from 'node:timers/promises';
const root=dirname(dirname(fileURLToPath(import.meta.url))),dir=await mkdtemp(join(tmpdir(),'maker-preview-launch-'));
const probe=createServer();probe.listen(0,'127.0.0.1');await once(probe,'listening');const port=probe.address().port;await new Promise(r=>probe.close(r));
let proc;
const source=join(dir,'working-snapshot'),copy=join(dir,'preview-copy'),empty=join(dir,'preview-empty'),invalid=join(dir,'unmarked');
const env=(data,chosenPort=port)=>({...process.env,PREVIEW_DATA_DIR:data,PREVIEW_PORT:String(chosenPort)});
function run(data,args,chosenPort=port){
 return new Promise(resolve=>{const p=spawn('bash',['preview.sh',...args],{cwd:root,env:env(data,chosenPort),stdio:['ignore','pipe','pipe']});let out='',err='';p.stdout.on('data',v=>out+=v);p.stderr.on('data',v=>err+=v);p.on('close',code=>resolve({code,out,err}));});
}
async function ok(data,args){const result=await run(data,args);assert.equal(result.code,0,result.err+result.out);return result;}
async function fail(data,args,chosenPort){const result=await run(data,args,chosenPort);assert.notEqual(result.code,0,result.out);}
async function present(path){try{await access(path);return true;}catch(error){if(error.code==='ENOENT')return false;throw error;}}
const headers={'X-Quiz-Workspace':'1'};
try{
 await mkdir(source);await mkdir(join(source,'history'));await mkdir(join(source,'blobs'));
 const state='{"revision":7,"current":null,"media":[],"merge":null}';
 await writeFile(join(source,'state.json'),state);await writeFile(join(source,'history','000000000006.json'),'{"revision":6}');
 const path=join(source,'blobs','neutral.bin');await writeFile(path,Buffer.from([1,2,3,4]));
 await fail(join(root,'data'),['init']);await fail(empty,['init'],4173);assert.equal(await present(empty),false);
 await mkdir(invalid);await fail(invalid,['node']);await fail(invalid,['init']);
 await symlink(source,join(dir,'link'));await fail(join(dir,'link'),['node']);
 await fail(copy,['copy',source]);assert.equal(await present(copy),false);
 await ok(copy,['copy',source,'--confirm-stopped']);assert.equal(await readFile(join(copy,'state.json'),'utf8'),state);assert.deepEqual(await readFile(join(copy,'blobs','neutral.bin')),await readFile(path));
 await fail(copy,['copy',source,'--confirm-stopped']);await ok(empty,['init']);assert.equal(await present(join(empty,'state.json')),false);
 proc=spawn('bash',['preview.sh','node'],{cwd:root,env:env(copy),stdio:['ignore','ignore','inherit']});
 const url='http://127.0.0.1:'+port;
 for(let i=0;i<100;i++){if(proc.exitCode!==null)throw Error('preview process exited');try{if((await fetch(url+'/api/workspace',{headers})).ok)break;}catch{}await delay(50);if(i===99)throw Error('preview not ready');}
 const status=await fetch(url+'/api/workspace',{headers}).then(r=>r.json());assert.equal(status.migrated,false);assert.equal(status.legacy_revision,7);
 const readOnly=JSON.parse((await ok(copy,['probe'])).out);assert.equal(readOnly.migrated,false);assert.equal(await present(join(copy,'workspace.json')),false);
 // Explicit migration only inside copied preview; verify original remains frozen.
 const response=await fetch(url+'/api/workspace/migrate',{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify({legacyRevision:7})});assert.equal(response.status,200);assert.equal((await response.json()).migrated,true);
 assert.equal(await present(join(copy,'workspace.json')),true);assert.equal(await present(join(source,'workspace.json')),false);assert.equal(await readFile(join(source,'state.json'),'utf8'),state);
 assert.equal(await readFile(join(source,'history','000000000006.json'),'utf8'),'{"revision":6}');assert.deepEqual(await readFile(path),Buffer.from([1,2,3,4]));
 console.log('PASS isolated Node preview: production path/port refused, no-clobber copy, no automatic migration, explicit copied migration + original unchanged');
}finally{if(proc?.exitCode===null){proc.kill();await once(proc,'exit');}await rm(dir,{recursive:true,force:true});}
