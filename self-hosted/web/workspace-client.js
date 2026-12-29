/** Browser client for the opt-in workspace API. No UI state or implicit writes. */
const ROOT='/api/workspace', SHA=/^[a-f0-9]{64}$/, UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const MAX_BLOB=128*1024*1024,MAX_ORIGINAL=250*1024*1024,BATCH=64;
const record=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const blob=v=>v instanceof Blob;
const id=v=>{if(typeof v!=='string'||!UUID.test(v))throw new TypeError('Invalid draft or import ID');return v;};
const revision=v=>{if(!Number.isSafeInteger(v)||v<1)throw new TypeError('Expected committed revision');return v;};
const key=v=>{if(typeof v!=='string'||!SHA.test(v))throw new TypeError('Invalid SHA-256');return v;};
export class WorkspaceError extends Error {
 constructor(message,{status=0,code='workspace_error',revision}={}){super(message);this.name='WorkspaceError';this.status=status;this.code=code;if(Number.isSafeInteger(revision))this.revision=revision;}
}
const conflict=err=>err instanceof WorkspaceError&&err.status===409&&err.code==='revision_conflict';
export const isWorkspaceConflict=conflict;
function copy(value){
 if(blob(value)||value===null||typeof value!=='object')return value;
 if(value instanceof Map)return new Map([...value].map(([k,v])=>[copy(k),copy(v)]));
 if(Array.isArray(value))return value.map(copy);
 return Object.fromEntries(Object.entries(value).map(([k,v])=>[k,copy(v)]));
}
function scheduler(limit){
 let running=0;const queue=[];
 function pump(){while(running<limit&&queue.length){running++;const {fn,resolve,reject}=queue.shift();Promise.resolve().then(fn).then(resolve,reject).finally(()=>{running--;pump();});}}
 return fn=>new Promise((resolve,reject)=>{queue.push({fn,resolve,reject});pump();});
}
async function sha256(file){
 const digest=await crypto.subtle.digest('SHA-256',await file.arrayBuffer());
 return Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('');
}
function malformed(message){return new WorkspaceError(message,{code:'invalid_response'});}
const own=(v,k)=>Object.hasOwn(v,k);
function refKey(ref){return key(ref.__quizBlob)+':'+ref.type;}
function draftPath(value){return ROOT+'/drafts/'+id(value);}
function summary(value){
 if(!record(value)||value.schema_version!==1||typeof value.migrated!=='boolean'||!Array.isArray(value.drafts))throw malformed('Invalid workspace summary');
 const ids=new Set();
 for(const draft of value.drafts){if(!record(draft)||typeof draft.name!=='string'||!UUID.test(draft.id)||ids.has(draft.id)||!Number.isSafeInteger(draft.revision)||draft.revision<1)throw malformed('Invalid workspace catalog entry');ids.add(draft.id);}
 if(!value.migrated&&(!Number.isSafeInteger(value.legacy_revision)||value.legacy_revision<0))throw malformed('Invalid legacy revision');
 return value;
}
const finiteLimit=(value,min,max)=>Math.max(min,Math.min(max,Number.isFinite(value)?Math.floor(value):min));

export function createWorkspaceClient({fetchImpl=globalThis.fetch,baseUrl='',blobConcurrency=4,session=crypto.randomUUID()}={}){
 if(typeof fetchImpl!=='function')throw new TypeError('fetchImpl is required');
 if(baseUrl&&globalThis.location&&new URL(baseUrl,location.href).origin!==location.origin)throw new TypeError('Workspace requests must stay same-origin');
 const url=path=>baseUrl.replace(/\/$/,'')+path;
 const schedule=scheduler(finiteLimit(blobConcurrency,1,8));
 // Memoize Blob identity, not bytes in an unbounded global cache. Content
 // hashes and inflight uploads are shared across draft snapshots.
 const memo=new WeakMap(),sent=new Set(),inflight=new Map();
 let batchSupported=true;
 async function request(path,{method='GET',json,body,signal,allow404=false}={}){
  let response;try{
   response=await fetchImpl(url(path),{method,cache:'no-store',credentials:'same-origin',redirect:'error',headers:{'X-Quiz-Workspace':'1',...(json!==undefined?{'Content-Type':'application/json'}:{})},...(json!==undefined?{body:JSON.stringify(json)}:body!==undefined?{body}:{}),signal});
  }catch(error){throw new WorkspaceError(error?.message||'Workspace connection failed',{code:signal?.aborted?'request_aborted':'network_error'});}
  if(allow404===true&&response.status===404)return null;
  if(!response.ok){let detail;try{detail=await response.json();}catch{}if(allow404==='endpoint'&&response.status===404&&(!detail?.code||detail.code==='workspace_disabled'))return null;throw new WorkspaceError(detail?.error||`Workspace HTTP ${response.status} for ${method}`,{status:response.status,code:detail?.code||'http_error',revision:detail?.revision});}
  return response;
 }
 async function data(path,options){const response=await request(path,options);if(response===null)return null;try{return await response.json();}catch{throw malformed('Invalid JSON response');}}
 async function probe(){const value=await data(ROOT,{allow404:true});return value===null?{mode:'legacy',drafts:[]}:{...summary(value),mode:value.migrated?'workspace':'migration'};}
 async function migrate(legacyRevision){if(!Number.isSafeInteger(legacyRevision)||legacyRevision<0)throw new TypeError('Expected displayed legacy revision');const value=summary(await data(ROOT+'/migrate',{method:'POST',json:{legacyRevision}}));if(!value.migrated)throw malformed('Migration did not initialize workspace');return {...value,mode:'workspace'};}
 async function catalog({signal}={}){return summary(await data(ROOT,{signal}));}
 function digest(file){if(!blob(file))throw new TypeError('Expected Blob');let pending=memo.get(file);if(!pending){pending=schedule(()=>sha256(file));memo.set(file,pending);pending.catch(()=>{if(memo.get(file)===pending)memo.delete(file);});}return pending;}
 async function reference(file){if(file.size>MAX_BLOB)throw new WorkspaceError('Media exceeds 128 MiB',{code:'media_too_large'});if(file.type.length>200)throw new WorkspaceError('Media MIME type is too long',{code:'invalid_media'});return {__quizBlob:await digest(file),type:file.type};}
 async function exists(hashes){
  const found=new Set();
  for(let offset=0;offset<hashes.length;offset+=BATCH){
   const group=hashes.slice(offset,offset+BATCH);
   if(batchSupported){const result=await data('/api/blobs/exists',{method:'POST',json:{hashes:group},allow404:true});
    if(result!==null){if(!record(result)||!Array.isArray(result.exists)||result.exists.some(x=>!group.includes(x))||new Set(result.exists).size!==result.exists.length)throw malformed('Invalid blob existence response');for(const x of result.exists)found.add(x);continue;}batchSupported=false;}
   await Promise.all(group.map(hash=>schedule(async()=>{if(await request('/api/blob/'+hash,{method:'HEAD',allow404:true}))found.add(hash);})));
  }
  return found;
 }
 async function ensureMedia(byHash){
  const unknown=[...byHash].filter(([hash])=>!sent.has(hash)&&!inflight.has(hash));
  // Reserve all keys before the first await: concurrent draft saves may share
  // an upload, but never treat it as committed until the PUT resolves.
  if(unknown.length){
   const checks=exists(unknown.map(([hash])=>hash));
   for(const [hash,file] of unknown){const work=checks.then(found=>found.has(hash)?null:schedule(()=>request('/api/blob/'+hash,{method:'PUT',body:file}))).then(()=>{sent.add(hash);});inflight.set(hash,work);work.catch(()=>{}).finally(()=>{if(inflight.get(hash)===work)inflight.delete(hash);});}
  }
  await Promise.all([...byHash.keys()].map(hash=>inflight.get(hash)).filter(Boolean));
 }
 async function storeMedia(file){const ref=await reference(file);await ensureMedia(new Map([[ref.__quizBlob,file]]));return ref;}
 function collect(value,files){
  if(blob(value)){files.add(value);return;}
  if(value===null||typeof value!=='object')return;
  if(value instanceof Map){for(const [k,v] of value){collect(k,files);collect(v,files);}return;}
  for(const item of Object.values(value))collect(item,files);
 }
 function encode(value,refs){
  if(blob(value))return refs.get(value);
  if(value===null||typeof value!=='object')return value;
  if(value instanceof Map)return {__quizMap:[...value].map(([k,v])=>[encode(k,refs),encode(v,refs)])};
  if(Array.isArray(value))return value.map(x=>encode(x,refs));
  return Object.fromEntries(Object.entries(value).map(([k,v])=>[k,encode(v,refs)]));
 }
 async function encodeDoc(snapshot){
  const files=new Set(),refs=new Map(),known=new Map(),byHash=new Map();
  const {name,current,media,merge=null}=snapshot;
  if(!(media instanceof Map))throw new TypeError('Draft media must be a Map');
  const source={name,current,media:[...media],merge};if(own(snapshot,'originalImportId')&&snapshot.originalImportId!==undefined)source.originalImportId=snapshot.originalImportId;
  collect(source,files);
  await Promise.all([...files].map(async file=>{const ref=await reference(file);refs.set(file,ref);known.set(refKey(ref),file);byHash.set(ref.__quizBlob,file);}));
  await ensureMedia(byHash);return {body:encode(source,refs),known};
 }
 async function decodeDoc(doc,{progress,known=new Map()}={}){
  if(!record(doc)||!UUID.test(doc.id)||typeof doc.name!=='string'||!Number.isSafeInteger(doc.revision)||doc.revision<1||!Array.isArray(doc.media)||!own(doc,'current')||!own(doc,'merge'))throw malformed('Invalid draft response');
  const downloads=new Map();let loaded=0;const total=doc.media.length;
  async function get(ref){
   if(typeof ref.type!=='string'||ref.type.length>200)throw malformed('Invalid stored media type');
   const cacheKey=refKey(ref);if(known.has(cacheKey))return known.get(cacheKey);
   if(!downloads.has(cacheKey))downloads.set(cacheKey,schedule(async()=>{
    const response=await request('/api/blob/'+ref.__quizBlob);
    if(Number(response.headers.get('Content-Length')||0)>MAX_BLOB)throw new WorkspaceError('Stored media exceeds 128 MiB',{code:'media_corrupt'});
    const bytes=await response.blob(),typed=new Blob([bytes],{type:ref.type});
    if(typed.size>MAX_BLOB||await sha256(typed)!==ref.__quizBlob)throw new WorkspaceError('Downloaded media checksum mismatch. Preserve your current draft.',{code:'media_corrupt'});
    memo.set(typed,Promise.resolve(ref.__quizBlob));sent.add(ref.__quizBlob);return typed;
   }));
   return downloads.get(cacheKey);
  }
  async function decode(value){
   if(value===null||typeof value!=='object')return value;
   if(own(value,'__quizBlob'))return get(value);
   if(own(value,'__quizMap')){if(!Array.isArray(value.__quizMap)||value.__quizMap.some(pair=>!Array.isArray(pair)||pair.length!==2))throw malformed('Invalid stored map');return new Map(await Promise.all(value.__quizMap.map(async ([k,v])=>[await decode(k),await decode(v)])));}
   if(Array.isArray(value))return Promise.all(value.map(decode));
   return Object.fromEntries(await Promise.all(Object.entries(value).map(async ([k,v])=>[k,await decode(v)])));
  }
  const media=new Map(await Promise.all(doc.media.map(async pair=>{if(!Array.isArray(pair)||pair.length!==2||typeof pair[0]!=='string'||!record(pair[1]))throw malformed('Invalid media index');const entry=[pair[0],await get(pair[1])];progress?.(++loaded,total);return entry;})));
  if(media.size!==total)throw malformed('Duplicate media ID');
  return {...doc,media,merge:await decode(doc.merge)};
 }
 async function load(draftId,{reuseMedia,...options}={}){
  // Optional caller-owned, previously decoded media. Only reuse objects with a
  // verified digest from this client, never arbitrary IDs or unchecked bytes.
  const known=new Map();
  if(reuseMedia instanceof Map)for(const file of new Set(reuseMedia.values())){
   const hashed=memo.get(file);if(hashed)known.set((await hashed)+':'+file.type,file);
  }
  return decodeDoc(await data(draftPath(draftId)),{...options,known});
 }
 async function loadRevision(draftId,number,options={}){return decodeDoc(await data(draftPath(draftId)+'/revisions/'+revision(number)),options);}
 async function create(snapshot,{progress}={}){const {body,known}=await encodeDoc(copy(snapshot));return decodeDoc(await data(ROOT+'/drafts',{method:'POST',json:body}),{known,progress});}
 async function save(snapshot,{progress}={}){
  const local=copy(snapshot),path=draftPath(local.id);revision(local.revision);
  try{const {body,known}=await encodeDoc(local);return decodeDoc(await data(path,{method:'PUT',json:{...body,revision:local.revision}}),{known,progress});}
  catch(error){if(conflict(error))error.localSnapshot=local;throw error;}
 }
 // Explicit conflict recovery: create a distinct draft, never retry stale PUT
 // with a guessed newer revision or change the remote document.
 async function recoverConflict(snapshot,{name,progress}={}){if(!name)throw new TypeError('Name the recovered local copy');return create({...snapshot,name},{progress});}
 async function duplicate(draftId,{revision:rev,name}={}){return decodeDoc(await data(draftPath(draftId)+'/duplicate',{method:'POST',json:{revision:revision(rev),name}}));}
 async function history(draftId){return data(draftPath(draftId)+'/history');}
 async function restore(draftId,{revision:rev,restoreRevision,dryRun}={}){if(typeof dryRun!=='boolean')throw new TypeError('Explicit dryRun required');return decodeDoc(await data(draftPath(draftId)+'/restore',{method:'POST',json:{revision:revision(rev),restoreRevision:revision(restoreRevision),dryRun}}));}
 async function focus({draftId,roundId=null,themeId=null,questionId=null}={}){
  if(draftId!==null)id(draftId);
  return data(ROOT+'/context',{method:'PUT',json:{session,draftId,roundId,themeId,questionId},allow404:'endpoint'});
 }
 async function getContext({own:mine=false}={}){return data(ROOT+'/context'+(mine?'?session='+encodeURIComponent(session):''),{allow404:'endpoint'});}
 function watch({onCatalog,onError,intervalMs=1500}={}){
  if(typeof onCatalog!=='function')throw new TypeError('onCatalog callback required');
  let stopped=false,timer,previous;const interval=finiteLimit(intervalMs,250,60000),controller=new AbortController();
  async function tick(){try{const next=await catalog({signal:controller.signal}),fingerprint=JSON.stringify(next);if(!stopped&&fingerprint!==previous){await onCatalog(next);previous=fingerprint;}}
   catch(error){if(!stopped){try{await onError?.(error);}catch{}}}
   finally{if(!stopped)timer=setTimeout(tick,interval);}}
  void tick();return()=>{stopped=true;clearTimeout(timer);controller.abort();};
 }
 async function beginImport(file,{retain=false}={}){
  if(retain!==true)return null; // no file read, upload or implicit attempt
  if(!blob(file)||typeof file.name!=='string'||!file.name.trim()||file.name.length>255||/[\\/\u0000-\u001f\u007f-\u009f]/.test(file.name)||file.name==='.'||file.name==='..')throw new TypeError('Original import requires a valid filename');
  if(file.size>MAX_ORIGINAL)throw new WorkspaceError('Original exceeds 250 MiB',{code:'original_too_large'});
  const hash=await digest(file),path=ROOT+'/originals/'+hash;
  // Server HEAD verifies the existing bytes; POST begin rechecks them. Avoid
  // uploading an already retained archive, but fail closed on corrupt data.
  const retained=await request(path,{method:'HEAD',allow404:true});
  if(retained&&Number(retained.headers.get('Content-Length'))!==file.size)throw malformed('Retained original size mismatch');
  if(!retained){
   const saved=await data(path,{method:'PUT',body:file});if(saved?.sha256!==hash||saved.bytes!==file.size)throw malformed('Original archive receipt mismatch');
  }
  const attempt=await data(ROOT+'/import-attempts',{method:'POST',json:{sha256:hash,filename:file.name}});
  if(!record(attempt)||!UUID.test(attempt.id)||attempt.sha256!==hash||attempt.bytes!==file.size||attempt.status!=='pending')throw malformed('Import attempt receipt mismatch');
  return attempt;
 }
 async function finishImport(attemptId,{status,report}={}){
  if(!['accepted','review','failed'].includes(status)||!record(report))throw new TypeError('Expected explicit import outcome and report');
  return data(ROOT+'/import-attempts/'+id(attemptId)+'/report',{method:'POST',json:{status,report}});
 }
 async function cancelImport(attemptId,{report={}}={}){return finishImport(attemptId,{status:'failed',report:{...report,reason:'cancelled'}});}
 async function importAttempt(attemptId){return data(ROOT+'/import-attempts/'+id(attemptId));}
 async function listImportAttempts(){return data(ROOT+'/import-attempts');}
 async function downloadOriginal(hash){const file=await (await request(ROOT+'/originals/'+key(hash))).blob();if(await digest(file)!==hash)throw malformed('Downloaded original SHA-256 mismatch');return file;}
 return Object.freeze({session,probe,migrate,catalog,load,loadRevision,create,save,recoverConflict,duplicate,history,restore,storeMedia,focus,getContext,watch,beginImport,finishImport,cancelImport,importAttempt,listImportAttempts,downloadOriginal});
}
