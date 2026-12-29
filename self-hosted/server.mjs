import http from 'node:http';
import fs from 'node:fs/promises';
import {createReadStream,createWriteStream,openAsBlob} from 'node:fs';
import {createHash,randomUUID} from 'node:crypto';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {Transform} from 'node:stream';
import {pipeline} from 'node:stream/promises';
import {WorkspaceStore,draftFields,workspaceError} from './workspace-store.mjs';
import {OriginalArchiveStore,MAX_IMPORT_JSON} from './original-archive-store.mjs';
import {applyWorkspaceOperations} from './workspace-ops.mjs';
import {matchesMediaSignature} from './workspace-media.mjs';
import {exportSIQ} from './web/siq.js';
import {issues} from './web/model.js';

const root=path.dirname(fileURLToPath(import.meta.url));
const web=path.join(root,'web');
const data=path.resolve(process.env.DATA_DIR||path.join(root,'data'));
const blobs=path.join(data,'blobs'), history=path.join(data,'history'), statePath=path.join(data,'state.json');
const MAX_BLOB=128*1024*1024,MAX_STATE=32*1024*1024,MAX_HISTORY=50,MAX_PROBE=512,MAX_EXPORT=250*1024*1024;
const sha=/^[a-f0-9]{64}$/;
await fs.mkdir(blobs,{recursive:true});await fs.mkdir(history,{recursive:true});
let state={revision:0,current:null,media:[],merge:null};
try{state=JSON.parse(await fs.readFile(statePath,'utf8'));}catch(e){if(e.code!=='ENOENT')throw e;}
let serial=Promise.resolve();
const lock=fn=>{const task=serial.then(fn);serial=task.catch(()=>{});return task;};
const exists=async p=>{try{await fs.access(p);return true;}catch(e){if(e.code==='ENOENT')return false;throw e;}};
const error=(status,message)=>Object.assign(new Error(message),{status});
async function atomic(p,bytes){
 const temp=p+'.'+randomUUID()+'.tmp';
 try{const h=await fs.open(temp,'wx',0o600);try{await h.writeFile(bytes);await h.sync();}finally{await h.close();}await fs.rename(temp,p);const d=await fs.open(path.dirname(p),'r');try{await d.sync();}finally{await d.close();}}
 finally{await fs.rm(temp,{force:true});}
}
function json(res,status,body){res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(body));}
function validateOrigin(req){
 if(req.headers['x-quiz-workspace']!=='1'||['cross-site','same-site'].includes(req.headers['sec-fetch-site']))throw error(403,'Private same-origin workspace only');
}
async function readJson(req,limit=MAX_STATE){
 let size=0,chunks=[];for await(const chunk of req){size+=chunk.length;if(size>limit)throw error(413,'Request JSON too large');chunks.push(chunk);}
 try{return JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{throw error(400,'Invalid JSON');}
}
async function verifyRefs(input,{allowMissingBlobs=new Set()}={}){
 const refs=new Set();let nodes=0;
 function visit(v,depth=0){
  if(++nodes>1_000_000||depth>100)throw error(400,'Draft exceeds nesting limit');
  if(!v||typeof v!=='object')return;
  if(Object.hasOwn(v,'__quizBlob')){
   if(typeof v.__quizBlob!=='string'||!sha.test(v.__quizBlob)||typeof v.type!=='string'||v.type.length>200||Object.hasOwn(v,'__quizMap'))throw error(400,'Invalid media reference');
   refs.add(v.__quizBlob);
  }
  if(Object.hasOwn(v,'__quizMap')&&(!Array.isArray(v.__quizMap)||v.__quizMap.some(entry=>!Array.isArray(entry)||entry.length!==2)))throw error(400,'Invalid encoded map');
  for(const x of Object.values(v))visit(x,depth+1);
 }
 visit(input);
 const all=[...refs].filter(ref=>!allowMissingBlobs.has(ref));
 for(let offset=0;offset<all.length;offset+=64){
  const present=await Promise.all(all.slice(offset,offset+64).map(async ref=>{
   try{return (await fs.lstat(path.join(blobs,ref))).isFile();}catch(e){if(e.code==='ENOENT')return false;throw e;}
  }));
  if(present.some(value=>!value))throw error(400,'Missing media blob');
 }
}
// Storage preview is opt-in: the shipped single-project UI does not yet
// speak the multi-project API. Never migrate as a side effect of a read.
const originals=new OriginalArchiveStore(data);
let archiveSerial=Promise.resolve();
const archiveLock=fn=>{const task=archiveSerial.then(fn);archiveSerial=task.catch(()=>{});return task;};
const workspace=await WorkspaceStore.open({data,atomic,verifyRefs,verifyOriginal:(id,opts)=>originals.verifyAccepted(id,opts),verifyMediaInput});
const workspacePreview=process.env.WORKSPACE_PREVIEW==='1';
function requireWorkspace(){
 if(!workspacePreview)throw workspaceError(404,'Workspace preview is disabled','workspace_disabled');
}
function requireMigrated(){
 if(!workspace.migrated)throw workspaceError(409,'Explicit migration is required','workspace_uninitialized');
}
// The immutable media store uses content addresses, not only file names.
// Check the actual SHA at download, reuse, and export boundaries; ordinary
// autosaves only check regular-file references to avoid rereading all media.
async function verifyMediaBlob(key,{allowMissing=false}={}){
 const file=path.join(blobs,key);let stat;
 try{stat=await fs.lstat(file);}catch(e){if(e.code==='ENOENT'){if(allowMissing)return null;throw workspaceError(404,'Media not found','missing_media');}throw e;}
 if(!stat.isFile()||stat.size>MAX_BLOB)throw workspaceError(409,'Invalid media blob','media_corrupt');
 const digest=createHash('sha256');let bytes=0;
 for await(const chunk of createReadStream(file)){bytes+=chunk.length;if(bytes>MAX_BLOB)throw workspaceError(409,'Media blob changed','media_corrupt');digest.update(chunk);}
 if(bytes!==stat.size||digest.digest('hex')!==key)throw workspaceError(409,'Media checksum mismatch','media_corrupt');
 return {file,size:bytes};
}
// A dry-run may reference local data not uploaded yet. It remains
// advisory until the exact SHA/size/container is verified at execute.
async function verifyMediaInput(descriptor,{dryRun=false}={}){
 const blob=await verifyMediaBlob(descriptor.sha256,{allowMissing:!descriptor.reuse});
 if(!blob){
  if(dryRun)return false;
  throw workspaceError(409,'Upload verified media blob before executing plan','media_upload_required');
 }
 // Reuse is an existing trusted reference, not another file import.
 // Keep unusual imported containers/types unchanged; exact stored hash is mandatory.
 if(descriptor.reuse)return true;
 if(blob.size!==descriptor.bytes)throw workspaceError(409,'Media byte length does not match descriptor','media_corrupt');
 const file=await fs.open(blob.file,'r');
 try{
  const header=Buffer.alloc(Math.min(blob.size,65536));
  const {bytesRead}=await file.read(header,0,header.length,0);
  if(!matchesMediaSignature(descriptor,header.subarray(0,bytesRead)))throw workspaceError(400,'Media signature does not match the declared format','media_format_mismatch');
 }finally{await file.close();}
 return true;
}
// Snapshot export uses the actual Maker serializer, with exact revision
// and verified content-addressed media. Bound concurrent export memory.
let exporting=false;
async function exportDraft(doc){
 if(!doc.current)throw workspaceError(400,'Draft does not contain a pack','invalid_model');
 const refs=new Map(doc.media),files=new Map(),ids=new Set();
 const p=doc.current;
 for(const r of p.rounds)for(const t of r.themes)for(const q of t.questions)
  for(const step of q.steps)if(step.mediaId)ids.add(step.mediaId);
 if(p.siqMetadata?.logoMedia?.mediaId)ids.add(p.siqMetadata.logoMedia.mediaId);
 for(const step of p.siqMetadata?.extraMedia??[])if(step.mediaId)ids.add(step.mediaId);
 let total=0;
 for(const id of ids){
  const ref=refs.get(id);
  if(!ref||!sha.test(ref.__quizBlob))throw workspaceError(409,'Draft media reference is missing','missing_media');
  const blob=await verifyMediaBlob(ref.__quizBlob,{allowMissing:true});
  if(!blob)throw workspaceError(409,'Draft media blob is missing','missing_media');
  if((total+=blob.size)>MAX_EXPORT)throw workspaceError(413,'Pack media exceeds 250 MiB','export_too_large');
  files.set(id,await openAsBlob(blob.file,{type:ref.type}));
 }
 const problems=issues(p,files);
 if(problems.length)throw workspaceError(400,'Pack is not ready for export: '+problems.length+' editor issues','export_not_ready');
 try{return await exportSIQ(p,files);}catch(e){throw workspaceError(400,'Maker export rejected: '+e.message,'export_invalid');}
}
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.png':'image/png','.jpg':'image/jpeg','.svg':'image/svg+xml','.json':'application/json','.txt':'text/plain; charset=utf-8','.xml':'application/xml'};
const policy="default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; media-src 'self' blob:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'";
const server=http.createServer(async(req,res)=>{
 res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('X-Frame-Options','DENY');res.setHeader('Content-Security-Policy',policy);res.setHeader('Referrer-Policy','no-referrer');res.setHeader('Permissions-Policy','camera=(), microphone=(), geolocation=()');
 try{
  const pathname=new URL(req.url,'http://localhost').pathname;
  if(pathname.startsWith('/api/')){
   validateOrigin(req);
   if(pathname==='/api/state'&&req.method==='GET')return json(res,200,state);
   if(pathname==='/api/state'&&req.method==='PUT'){
    const next=await readJson(req);
    return await lock(async()=>{
     if(!workspace.legacyWritable)throw workspaceError(409,'Legacy workspace has been migrated. Preserve unsaved edits; use the preview API.','workspace_migrated');
     if(!next||typeof next!=='object'||Array.isArray(next)||!Number.isSafeInteger(next.revision)||next.revision<0)throw error(400,'Invalid draft revision');
     if(next.revision!==state.revision)throw error(409,'Draft changed on another device. Export unsaved edits before reloading.');
     if(!Array.isArray(next.media)||!Object.hasOwn(next,'current')||!Object.hasOwn(next,'merge'))throw error(400,'Invalid draft');
     await verifyRefs(next);
     const updated={revision:state.revision+1,current:next.current,media:next.media,merge:next.merge};
     if(state.revision>0)await atomic(path.join(history,String(state.revision).padStart(12,'0')+'.json'),JSON.stringify(state));
     await atomic(statePath,JSON.stringify(updated));state=updated;
     const files=(await fs.readdir(history)).filter(x=>/^\d{12}\.json$/.test(x)).sort();
     for(const file of files.slice(0,Math.max(0,files.length-MAX_HISTORY)))await fs.rm(path.join(history,file)).catch(()=>{});
     return json(res,200,{revision:state.revision});
    });
   }
   if(pathname==='/api/workspace'||pathname.startsWith('/api/workspace/')){
    requireWorkspace();
    if(pathname==='/api/workspace'&&req.method==='GET'){
     return json(res,200,workspace.migrated?{...workspace.summary(),migrated:true}:{schema_version:1,migrated:false,legacy_revision:state.revision,drafts:[]});
    }
    if(pathname==='/api/workspace/migrate'&&req.method==='POST'){
     const input=await readJson(req);
     return await lock(async()=>{
      if(!input||typeof input!=='object'||Array.isArray(input)||!Number.isSafeInteger(input.legacyRevision)||input.legacyRevision<0)throw error(400,'Expected legacyRevision');
      if(input.legacyRevision!==state.revision)throw workspaceError(409,'Legacy draft changed. Reload migration preview.','revision_conflict',{revision:state.revision});
      await workspace.ensureMigrated(state);
      return json(res,200,{...workspace.summary(),migrated:true});
     });
    }
    requireMigrated();
    if(pathname==='/api/workspace/context'){
     if(req.method==='GET'){
      const session=new URL(req.url,'http://localhost').searchParams.get('session');
      return json(res,200,workspace.context(session));
     }
     if(req.method==='PUT'){
      const input=await readJson(req);
      return await lock(async()=>json(res,200,await workspace.setContext(input)));
     }
    }
    const originalMatch=pathname.match(/^\/api\/workspace\/originals\/([a-f0-9]{64})$/);
    if(originalMatch){
     const key=originalMatch[1];
     if(req.method==='PUT')return await archiveLock(async()=>json(res,200,await originals.upload(key,req)));
     if(req.method==='GET'||req.method==='HEAD'){
      const archive=await originals.download(key);
      res.writeHead(200,{'Content-Type':'application/octet-stream','Content-Length':archive.bytes,'Content-Disposition':'attachment; filename="original-'+key+'.siq"'});
      if(req.method==='HEAD')return res.end();
      return await pipeline(createReadStream(archive.file),res);
     }
    }
    if(pathname==='/api/workspace/import-attempts'){
     if(req.method==='GET')return json(res,200,{attempts:await originals.list()});
     if(req.method==='POST'){
      const input=await readJson(req,MAX_IMPORT_JSON);
      return await archiveLock(async()=>json(res,201,await originals.begin(input)));
     }
    }
    const attemptMatch=pathname.match(/^\/api\/workspace\/import-attempts\/([a-f0-9-]+)(\/report)?$/);
    if(attemptMatch){
     const [,id,action]=attemptMatch;
     if(!action&&req.method==='GET')return json(res,200,await originals.get(id));
     if(action==='/report'&&req.method==='POST'){
      const input=await readJson(req,MAX_IMPORT_JSON);
      return await archiveLock(async()=>json(res,201,await originals.finish(id,input)));
     }
    }
    const revisionMatch=pathname.match(/^\/api\/workspace\/drafts\/([a-f0-9-]+)\/revisions\/([0-9]+)$/);
    if(revisionMatch&&req.method==='GET')return await lock(async()=>json(res,200,await workspace.revision(revisionMatch[1],Number(revisionMatch[2]))));
    if(pathname==='/api/workspace/drafts'&&req.method==='POST'){
     const input=await readJson(req);
     return await lock(async()=>json(res,201,await workspace.create(draftFields(input,{create:true}))));
    }
    const draftMatch=pathname.match(/^\/api\/workspace\/drafts\/([a-f0-9-]+)(\/(?:history|restore|duplicate|apply|export))?$/);
    if(draftMatch){
     const [,id,action]=draftMatch;
     if(!action&&req.method==='GET')return await lock(async()=>json(res,200,await workspace.get(id)));
     if(!action&&req.method==='PUT'){
      const input=await readJson(req);
      return await lock(async()=>json(res,200,await workspace.update(id,input)));
     }
     if(action==='/apply'&&req.method==='POST'){
      const input=await readJson(req);
      return await lock(async()=>json(res,200,await workspace.apply(id,input,applyWorkspaceOperations)));
     }
     if(action==='/export'&&req.method==='GET'){
      const revisionText=new URL(req.url,'http://localhost').searchParams.get('revision');
      if(!revisionText||!/^\d+$/.test(revisionText))throw error(400,'Exact revision required');
      if(exporting)throw workspaceError(429,'Another export is in progress','export_busy');
      exporting=true;
      try{
       const doc=await lock(()=>workspace.requireRevision(id,Number(revisionText)));
       const bytes=await exportDraft(doc);
       if(res.destroyed)return;
       res.writeHead(200,{'Content-Type':'application/zip','Content-Length':bytes.length,'Content-Disposition':'attachment; filename="workspace-'+doc.id+'-r'+doc.revision+'.siq"'});
       return await new Promise(resolve=>{res.once('finish',resolve);res.once('close',resolve);res.end(bytes);if(res.writableFinished||res.destroyed)resolve();});
      }finally{exporting=false;}
     }
     if(action==='/history'&&req.method==='GET')return json(res,200,workspace.history(id));
     if(action==='/restore'&&req.method==='POST'){
      const input=await readJson(req);
      return await lock(async()=>json(res,200,await workspace.restore(id,input)));
     }
     if(action==='/duplicate'&&req.method==='POST'){
      const input=await readJson(req);
      return await lock(async()=>{
       const source=await workspace.get(id);
       if(!input||typeof input!=='object'||!Number.isSafeInteger(input.revision))throw error(400,'Expected source revision');
       if(input.revision!==source.revision)throw workspaceError(409,'Draft changed. Reload before duplicating.','revision_conflict',{revision:source.revision});
       return json(res,201,await workspace.create({...source,name:input.name}));
      });
     }
    }
    throw error(404,'Unknown workspace preview endpoint');
   }
   if(pathname==='/api/blobs/exists'&&req.method==='POST'){
    const body=await readJson(req),keys=body?.hashes;
    if(!Array.isArray(keys)||keys.length>MAX_PROBE||keys.some(key=>typeof key!=='string'||!sha.test(key)))throw error(400,'Invalid media hashes');
    const unique=[...new Set(keys)],found=[];
    for(let offset=0;offset<unique.length;offset+=4){
     const chunk=unique.slice(offset,offset+4),present=await Promise.all(chunk.map(key=>verifyMediaBlob(key,{allowMissing:true})));
     for(let i=0;i<chunk.length;i++)if(present[i])found.push(chunk[i]);
    }
    return json(res,200,{exists:found});
   }
   const match=pathname.match(/^\/api\/blob\/([a-f0-9]{64})$/);
   if(match){
    const key=match[1],file=path.join(blobs,key);
    if(req.method==='GET'||req.method==='HEAD'){
     const blob=await verifyMediaBlob(key);
     res.writeHead(200,{'Content-Type':'application/octet-stream','Content-Length':blob.size});
     if(req.method==='HEAD')return res.end();return await pipeline(createReadStream(file),res);
    }
    if(req.method==='PUT'){
     if(Number(req.headers['content-length']||0)>MAX_BLOB)throw error(413,'Media exceeds 128 MiB');
     const temp=path.join(blobs,'.'+randomUUID()+'.tmp'),hash=createHash('sha256');let size=0;
     try{
      const limiter=new Transform({transform(chunk,_,cb){size+=chunk.length;if(size>MAX_BLOB)return cb(error(413,'Media exceeds 128 MiB'));hash.update(chunk);cb(null,chunk);}});
      await pipeline(req,limiter,createWriteStream(temp,{flags:'wx',mode:0o600}));
      if(hash.digest('hex')!==key)throw error(400,'Media checksum mismatch');
      const h=await fs.open(temp,'r');try{await h.sync();}finally{await h.close();}
      // A duplicate stream is checked before reuse; never replace an
      // existing content address, including a corrupted one.
      try{await fs.link(temp,file);}catch(e){if(e.code!=='EEXIST')throw e;await verifyMediaBlob(key);}
      const d=await fs.open(blobs,'r');try{await d.sync();}finally{await d.close();}
      return json(res,200,{ok:true});
     }finally{await fs.rm(temp,{force:true});}
    }
   }
   throw error(404,'Unknown API endpoint');
  }
  if(!['GET','HEAD'].includes(req.method))throw error(405,'Method not allowed');
  const relative=decodeURIComponent(pathname).replace(/^\/+/,''),file=path.resolve(web,relative);
  if(file!==web&&!file.startsWith(web+path.sep))throw error(403,'Forbidden');
  let target=file;try{if((await fs.stat(target)).isDirectory())target=path.join(target,'index.html');const stat=await fs.stat(target);if(!stat.isFile())throw error(404,'Not found');res.writeHead(200,{'Content-Type':mime[path.extname(target)]||'application/octet-stream','Content-Length':stat.size});if(req.method==='HEAD')return res.end();await pipeline(createReadStream(target),res);}catch(e){if(e.code==='ENOENT')throw error(404,'Not found');throw e;}
 }catch(e){
  const status=e.status||500,requestPath=new URL(req.url,'http://localhost').pathname;
  const body={error:e.status?e.message:'Server save failed; preserve your local export and check server logs'};
  if(e.status&&typeof e.code==='string')body.code=e.code;
  if(e.status&&Number.isSafeInteger(e.revision))body.revision=e.revision;
  if(e.status&&Number.isSafeInteger(e.operationIndex))body.operationIndex=e.operationIndex;
  if(!res.headersSent&&!res.destroyed)json(res,status,body);else if(!res.destroyed)res.destroy();
  if(requestPath.startsWith('/api/')&&(status>=500||req.method==='PUT'||req.method==='POST'))console.error(`[api-error] ${req.method} ${requestPath} HTTP ${status}: ${e.code||e.message||e.name}`);
  else if(!e.status)console.error(`[server-error] ${req.method} ${requestPath}: ${e.code||e.message||e.name}`);
 }
});
server.requestTimeout=180_000;server.headersTimeout=15_000;
server.listen(Number(process.env.PORT||4173),process.env.HOST||'0.0.0.0',()=>console.log('Private Quiz Studio ready'));
