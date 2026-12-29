/** Private, opaque SIQ originals and immutable import attempt reports. No ZIP parsing. */
import fs from 'node:fs/promises';
import {createReadStream} from 'node:fs';
import {createHash,randomUUID} from 'node:crypto';
import path from 'node:path';

export const MAX_ORIGINAL=250*1024*1024;
export const MAX_IMPORT_JSON=256*1024;
const MAX_ARCHIVE_TOTAL=4*1024*1024*1024;
const MAX_ARCHIVES=1000,MAX_ATTEMPTS=1000;
const SHA=/^[a-f0-9]{64}$/;
const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const RECORD=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
const fail=(status,message,code)=>Object.assign(new Error(message),{status,code});
const missing=e=>e.code==='ENOENT';

async function syncDir(dir){
 const h=await fs.open(dir,'r');
 try{await h.sync();}finally{await h.close();}
}
async function regular(file){
 try{const st=await fs.lstat(file);if(!st.isFile())throw Error('Nonregular original archive or record');return st;}
 catch(e){if(missing(e))return null;throw e;}
}
async function hashFile(file){
 const h=createHash('sha256');let bytes=0;
 for await(const chunk of createReadStream(file)){bytes+=chunk.length;if(bytes>MAX_ORIGINAL)throw Error('Stored original exceeds limit');h.update(chunk);}
 return {sha256:h.digest('hex'),bytes};
}
async function readRecord(file){
 const st=await regular(file);
 if(!st)return null;
 if(st.size>MAX_IMPORT_JSON+2048)throw Error('Stored original import record exceeds limit');
 return JSON.parse(await fs.readFile(file,'utf8'));
}
/** Publish a new immutable file, never overwrite even on a duplicate race. */
async function publishNew(temp,file){
 try{await fs.link(temp,file);}
 catch(e){if(e.code==='EEXIST')return false;throw e;}
 await syncDir(path.dirname(file));return true;
}
async function writeRecord(file,value){
 const temp=file+'.'+randomUUID()+'.tmp';
 try{
  const h=await fs.open(temp,'wx',0o600);
  try{await h.writeFile(JSON.stringify(value));await h.sync();}finally{await h.close();}
  if(!await publishNew(temp,file))throw fail(409,'Import record already finalized','import_already_finalized');
 }finally{await fs.rm(temp,{force:true});}
}
function safeReport(report){
 if(!RECORD(report))throw fail(400,'Expected structured import report','invalid_import_report');
 const stack=[{value:report,depth:0}];let nodes=0;
 while(stack.length){
  const {value,depth}=stack.pop();
  if(++nodes>50000||depth>64)throw fail(400,'Import report exceeds nesting limit','invalid_import_report');
  if(value&&typeof value==='object')for(const v of Object.values(value))stack.push({value:v,depth:depth+1});
 }
 if(Buffer.byteLength(JSON.stringify(report))>MAX_IMPORT_JSON-1024)throw fail(413,'Import report too large','import_report_too_large');
 return report;
}
function safeName(name){
 if(typeof name!=='string'||!name.trim()||name.length>255||/[\\/\u0000-\u001f\u007f-\u009f]/.test(name)||name==='.'||name==='..')throw fail(400,'Use a filename without path components','invalid_original_name');
 return name;
}
export class OriginalArchiveStore {
 #data;#root;#archives;#records;
 constructor(data){
  this.#data=data;this.#root=path.join(data,'originals');
  this.#archives=path.join(this.#root,'archives');this.#records=path.join(this.#root,'attempts');
 }
 async #initialize(){
  await fs.mkdir(this.#archives,{recursive:true,mode:0o700});
  await fs.mkdir(this.#records,{recursive:true,mode:0o700});
  await syncDir(this.#root);await syncDir(this.#data);
 }
 #archive(sha){if(!SHA.test(sha))throw fail(400,'Invalid original SHA-256','invalid_original_hash');return path.join(this.#archives,sha);}
 #attempt(id,suffix){if(!UUID.test(id))throw fail(400,'Invalid import attempt ID','invalid_import_id');return path.join(this.#records,id+suffix+'.json');}
 async #files(dir){
  try{return await fs.readdir(dir);}catch(e){if(missing(e))return [];throw e;}
 }
 async #stats(){
  let bytes=0,count=0;
  for(const name of await this.#files(this.#archives)){
   if(!SHA.test(name)&&!/^\.[a-f0-9-]+\.tmp$/.test(name))continue;
   const st=await regular(path.join(this.#archives,name));
   if(st){bytes+=st.size;if(SHA.test(name))count++;}
  }
  return {bytes,count};
 }
 async #checkedArchive(sha,{verifyHash=false}={}){
  const file=this.#archive(sha),st=await regular(file);
  if(!st)throw fail(404,'Original archive not found','original_not_found');
  if(st.size>MAX_ORIGINAL)throw fail(409,'Stored original exceeds limit','original_corrupt');
  if(verifyHash){
   const sum=await hashFile(file);
   if(sum.sha256!==sha||sum.bytes!==st.size)throw fail(409,'Original archive checksum mismatch','original_corrupt');
  }
  return {file,bytes:st.size,sha256:sha};
 }
 /** Called under archive serialization lock, independent of draft save lock. */
 async upload(sha,request){
  const file=this.#archive(sha),length=request.headers['content-length'];
  if(length!==undefined&&(!/^\d+$/.test(length)||Number(length)>MAX_ORIGINAL))throw fail(413,'Original exceeds 250 MiB','original_too_large');
  await this.#initialize();
  const existing=await regular(file),stats=await this.#stats();
  if(!existing&&stats.count>=MAX_ARCHIVES)throw fail(413,'Original archive count limit reached','original_storage_limit');
  // Verify supplied bytes even on deduplication, without making a second copy.
  let temp,handle,bytes=0;const digest=createHash('sha256');
  try{
   if(!existing){
    temp=path.join(this.#archives,'.'+randomUUID()+'.tmp');
    handle=await fs.open(temp,'wx',0o600);
   }
   for await(const chunk of request){
    bytes+=chunk.length;
    if(bytes>MAX_ORIGINAL)throw fail(413,'Original exceeds 250 MiB','original_too_large');
    if(!existing&&stats.bytes+bytes>MAX_ARCHIVE_TOTAL)throw fail(413,'Original archive storage limit reached','original_storage_limit');
    digest.update(chunk);
    if(handle)await handle.writeFile(chunk);
   }
   if(digest.digest('hex')!==sha)throw fail(400,'Original archive checksum mismatch','original_checksum_mismatch');
   if(existing){
    const checked=await this.#checkedArchive(sha,{verifyHash:true});
    return {sha256:sha,bytes:checked.bytes,deduplicated:true};
   }
   await handle.sync();await handle.close();handle=null;
   const published=await publishNew(temp,file);
   if(!published){
    const checked=await this.#checkedArchive(sha,{verifyHash:true});
    return {sha256:sha,bytes:checked.bytes,deduplicated:true};
   }
   return {sha256:sha,bytes,deduplicated:false};
  }finally{if(handle)await handle.close();if(temp)await fs.rm(temp,{force:true});}
 }
 async download(sha){return this.#checkedArchive(sha,{verifyHash:true});}
 async begin(input){
  if(!RECORD(input)||typeof input.sha256!=='string'||!SHA.test(input.sha256))throw fail(400,'Expected original SHA-256 and filename','invalid_original');
  const filename=safeName(input.filename),archive=await this.#checkedArchive(input.sha256,{verifyHash:true});
  await this.#initialize();
  if((await this.#files(this.#records)).filter(n=>n.endsWith('.attempt.json')).length>=MAX_ATTEMPTS)throw fail(413,'Import attempt count limit reached','original_storage_limit');
  const value={id:randomUUID(),sha256:archive.sha256,bytes:archive.bytes,filename,createdAt:new Date().toISOString()};
  await writeRecord(this.#attempt(value.id,'.attempt'),value);
  return {...value,status:'pending'};
 }
 async get(id){
  const attempt=await readRecord(this.#attempt(id,'.attempt'));
  if(!attempt)throw fail(404,'Import attempt not found','import_not_found');
  if(attempt.id!==id||typeof attempt.sha256!=='string'||!SHA.test(attempt.sha256)||!Number.isSafeInteger(attempt.bytes))throw Error('Invalid stored import attempt');
  const result=await readRecord(this.#attempt(id,'.report'));
  if(result&&(result.id!==id||!['accepted','review','failed'].includes(result.status)||!RECORD(result.report)))throw Error('Invalid stored import result');
  return {...attempt,status:result?.status??'pending',...(result?{completedAt:result.completedAt,report:result.report}:{})};
 }
 async list(){
  const files=(await this.#files(this.#records)).filter(n=>n.endsWith('.attempt.json'));
  if(files.length>MAX_ATTEMPTS)throw Error('Import attempt count exceeds limit');
  const records=[];
  for(const file of files){
   const {report,...summary}=await this.get(file.slice(0,-'.attempt.json'.length));
   records.push(summary);
  }
  return records.sort((a,b)=>b.createdAt.localeCompare(a.createdAt)||a.id.localeCompare(b.id));
 }
 async finish(id,input){
  if(!RECORD(input)||!['accepted','review','failed'].includes(input.status))throw fail(400,'Expected accepted, review or failed status','invalid_import_report');
  const report=safeReport(input.report),attempt=await this.get(id);
  if(attempt.status!=='pending')throw fail(409,'Import report already finalized','import_already_finalized');
  // An outcome is bound to the same original, not another uploaded archive.
  const archive=await this.#checkedArchive(attempt.sha256,{verifyHash:true});
  if(archive.bytes!==attempt.bytes)throw fail(409,'Original archive size changed','original_corrupt');
  await writeRecord(this.#attempt(id,'.report'),{id,status:input.status,completedAt:new Date().toISOString(),report});
  return this.get(id);
 }
 async verifyAccepted(id,{verifyHash=true}={}){
  let attempt;
  try{attempt=await this.get(id);}
  catch(e){if(e.code==='import_not_found')throw fail(400,'Draft refers to an unknown import attempt','invalid_original_import');throw e;}
  if(attempt.status!=='accepted')throw fail(400,'Draft must refer to an accepted import attempt','invalid_original_import');
  const archive=await this.#checkedArchive(attempt.sha256,{verifyHash});
  if(archive.bytes!==attempt.bytes)throw fail(409,'Original archive size changed','original_corrupt');
 }
}
