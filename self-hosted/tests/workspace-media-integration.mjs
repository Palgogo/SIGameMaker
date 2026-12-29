import assert from 'node:assert/strict';
import {mkdtemp,readFile,readdir,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawn,execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {createServer} from 'node:net';
import {once} from 'node:events';
import {setTimeout as delay} from 'node:timers/promises';
import {unzipSync,strFromU8} from '../web/vendor/fflate.js';
import {mediaMime} from '../web/media-types.js';
const root=dirname(dirname(fileURLToPath(import.meta.url))),data=await mkdtemp(join(tmpdir(),'maker-media-api-'));
const fixtures=await mkdtemp(join(tmpdir(),'maker-neutral-media-'));
const header={'X-Quiz-Workspace':'1'},prefix='/api/workspace';
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScL6WQAAAABJRU5ErkJggg==','base64');
const ff=(args)=>execFileSync('ffmpeg',['-v','error','-y',...args],{stdio:['ignore','ignore','pipe']});
const fixture=async(filename,kind,args)=>{
 if(args)ff([...args,join(fixtures,filename)]);
 const bytes=args?await readFile(join(fixtures,filename)):png;
 return {bytes,descriptor:{sha256:sha(bytes),bytes:bytes.length,filename,kind}};
};
let proc,base;
async function start(){
 const p=createServer();p.listen(0,'127.0.0.1');await once(p,'listening');const port=p.address().port;await new Promise(r=>p.close(r));
 base='http://127.0.0.1:'+port;
 proc=spawn(process.execPath,['server.mjs'],{cwd:root,env:{...process.env,DATA_DIR:data,PORT:String(port),HOST:'127.0.0.1',WORKSPACE_PREVIEW:'1'},stdio:['ignore','ignore','inherit']});
 for(let i=0;i<100;i++){if(proc.exitCode!==null)throw Error('server exited');try{if((await req('/api/state')).ok)return;}catch{}await delay(50);}
 throw Error('server not ready');
}
async function stop(){if(proc?.exitCode===null){proc.kill();await once(proc,'exit');}}
const req=(url,options={})=>fetch(base+url,{...options,headers:{...header,...options.headers}});
async function json(url,method='GET',body,status=200){
 const response=await req(url,{method,...(body===undefined?{}:{body:JSON.stringify(body),headers:{'Content-Type':'application/json'}})});
 const value=await response.json();assert.equal(response.status,status,JSON.stringify(value));return value;
}
const question={id:'q',type:'simple',price:100,answer:'Neutral answer',alternatives:'',wrong:'',source:'',comment:'',steps:[
 {id:'clue',type:'text',value:'Neutral clue',duration:0,wait:true},{id:'timer',type:'answer',duration:0,wait:true}]};
const pack={id:'pack',name:'Neutral media',author:'',description:'',difficulty:0,language:'ru-RU',siqMetadata:{fileManifest:true},rounds:[{id:'r',name:'Round',type:'standard',themes:[{id:'t',name:'Theme',questions:[question]}]}]};
const qOf=doc=>doc.current.rounds[0].themes[0].questions[0];
async function upload(f){assert.equal((await req('/api/blob/'+f.descriptor.sha256,{method:'PUT',body:f.bytes})).status,200);}
async function exportFiles(url,revision){const response=await req(url+'/export?revision='+revision);assert.equal(response.status,200);return unzipSync(new Uint8Array(await response.arrayBuffer()));}
function assertExport(files,media){
 const hashes=Object.entries(files).filter(([n])=>/^(Images|Audio|Video)\//.test(n)).map(([n,b])=>[n,sha(b)]);
 for(const f of media)assert.ok(hashes.some(([n,h])=>h===f.descriptor.sha256&&n.startsWith({image:'Images/',audio:'Audio/',video:'Video/'}[f.descriptor.kind])),f.descriptor.filename);
}
try{
 const media=await Promise.all([
  fixture('clue.PNG','image'),
  fixture('reveal.avif','image',['-f','lavfi','-i','color=c=red:s=64x64:d=0.1','-frames:v','1','-c:v','libaom-av1','-still-picture','1','-threads','1']),
  fixture('clue.wav','audio',['-f','lavfi','-i','anullsrc=r=8000:cl=mono','-t','0.3','-c:a','pcm_s16le']),
  fixture('reveal.opus','audio',['-f','lavfi','-i','anullsrc=r=48000:cl=mono','-t','0.3','-c:a','libopus']),
  fixture('clue.mp4','video',['-f','lavfi','-i','color=c=blue:s=64x64:d=0.3:r=10','-an','-c:v','libx264','-pix_fmt','yuv420p','-threads','1']),
  fixture('reveal.webm','video',['-f','lavfi','-i','color=c=green:s=64x64:d=0.3:r=10','-an','-c:v','libvpx-vp9','-threads','1']),
 ]);
 await start();await json(prefix+'/migrate','POST',{legacyRevision:0});
 const doc=await json(prefix+'/drafts','POST',{name:'Neutral media',current:pack,media:[],merge:null},201),url=prefix+'/drafts/'+doc.id;
 const operations=media.map((f,i)=>({op:'insertMedia',questionId:'q',role:i%2?'answer':'question',media:f.descriptor,...(i===1?{duration:2,caption:'Neutral image caption'}:{})}));
 const before=await readFile(join(data,'workspace.json')),beforeBlobs=await readdir(join(data,'blobs'));
 const preview=await json(url+'/apply','POST',{revision:1,operations});assert.equal(preview.dryRun,true);assert.equal(preview.revision,1);
 assert.ok(preview.mediaUploads.every(x=>x.present===false));assert.deepEqual(await readFile(join(data,'workspace.json')),before);
 assert.deepEqual(await readdir(join(data,'blobs')),beforeBlobs);assert.deepEqual(await json(url),doc);
 const absent=await json(url+'/apply','POST',{revision:1,operations,dryRun:false},409);assert.equal(absent.code,'media_upload_required');assert.equal(absent.operationIndex,0);
 for(const f of media)await upload(f);
 const uploadedPreview=await json(url+'/apply','POST',{revision:1,operations});assert.ok(uploadedPreview.mediaUploads.every(x=>x.present===true));
 const saved=await json(url+'/apply','POST',{revision:1,operations,dryRun:false});assert.equal(saved.revision,2);
 assert.deepEqual(saved.changes,preview.changes);assert.deepEqual(saved.current,preview.current);assert.equal(qOf(saved).revealMode,'custom');
 const steps=qOf(saved).steps,marker=steps.findIndex(s=>s.type==='answer');
 assert.equal(marker,4);assert.deepEqual(steps.slice(1,marker).map(s=>s.type),['image','audio','video']);
 assert.deepEqual(steps.slice(marker+1).map(s=>s.type),['image','audio','video']);
 const refs=new Map(saved.media);
 for(const ch of saved.changes){const ref=refs.get(ch.media.id);assert.equal(ref.__quizBlob,ch.media.sha256);assert.equal(ref.type,ch.media.mime);}
 assert.equal(mediaMime('audio','reveal.opus'),'audio/ogg');assert.equal(mediaMime('image','reveal.avif'),'image/avif');
 const firstFiles=await exportFiles(url,2);assertExport(firstFiles,media);
 const firstXml=strFromU8(firstFiles['content.xml']);assert.ok(firstXml.includes('Neutral image caption'));assert.ok(firstXml.includes('<param name="answer" type="content">'));
 const replacements=[1,3,5].map(i=>({op:'replaceMedia',questionId:'q',stepId:saved.changes[i].stepId,role:'answer',media:media[i-1].descriptor}));
 const replaced=await json(url+'/apply','POST',{revision:2,operations:replacements,dryRun:false});assert.equal(replaced.revision,3);
 for(let i=0;i<3;i++){const ch=replaced.changes[i];assert.equal(ch.before.id,ch.after.id);assert.equal(ch.before.duration,ch.after.duration);assert.equal(ch.before.caption,ch.after.caption);assert.equal(ch.after.id,saved.changes[[1,3,5][i]].stepId);}
 assertExport(await exportFiles(url,3),[media[0],media[2],media[4]]);
 for(const f of media)assert.deepEqual(Buffer.from(await (await req('/api/blob/'+f.descriptor.sha256)).arrayBuffer()),f.bytes);
 assert.equal((await json(url+'/apply','POST',{revision:2,operations:replacements,dryRun:false},409)).code,'revision_conflict');
 await json(url+'/apply','POST',{revision:3,operations:[{...replacements[0],role:'question'}]},400);
 await json(url+'/apply','POST',{revision:3,operations:[{...replacements[0],media:media[2].descriptor}]},400);
 await json(url+'/apply','POST',{revision:3,operations:[{...operations[0],media:{...media[0].descriptor,filename:'../unsafe.png'}}]},400);
 await json(url+'/apply','POST',{revision:3,operations:[{...operations[0],media:{...media[0].descriptor,kind:'constructor'}}]},400);
 await json(url+'/apply','POST',{revision:3,operations:[{...operations[0],media:{...media[0].descriptor,bytes:0}}]},400);
 const wrong=Buffer.from('not image'),wrongDescriptor={sha256:sha(wrong),bytes:wrong.length,filename:'bad.png',kind:'image'};await upload({bytes:wrong,descriptor:wrongDescriptor});
 assert.equal((await json(url+'/apply','POST',{revision:3,operations:[{...operations[0],media:wrongDescriptor}]},400)).code,'media_format_mismatch');
 const bad=await json(url+'/apply','POST',{revision:3,operations:[operations[0],{...operations[0],afterStepId:'missing'}],dryRun:false},404);assert.equal(bad.operationIndex,1);
 assert.deepEqual((await json(url)).current,replaced.current);
 const undone=await json(url+'/restore','POST',{revision:3,restoreRevision:2,dryRun:false});assert.equal(undone.revision,4);assert.deepEqual(undone.current,saved.current);assert.deepEqual(undone.media,saved.media);
 assertExport(await exportFiles(url,4),media);
 // Reuse question media in the answer without a new media index entry or blob.
 const reuseOps=[0,2,4].map(i=>({op:'reuseMedia',questionId:'q',fromStepId:saved.changes[i].stepId,role:'answer',duration:3,wait:false,...(i===0?{caption:'Reuse caption'}:{})}));
 const currentBefore=await json(url),blobNames=await readdir(join(data,'blobs'));
 const rp=await json(url+'/apply','POST',{revision:4,operations:reuseOps});
 assert.equal(rp.dryRun,true);assert.equal(rp.revision,4);assert.deepEqual(await json(url),currentBefore);
 assert.equal(rp.mediaUploads,undefined);assert.equal(rp.mediaReuses.length,3);assert.ok(rp.mediaReuses.every(x=>x.reuse&&x.present));
 const rc=await json(url+'/apply','POST',{revision:4,operations:reuseOps,dryRun:false});
 assert.equal(rc.revision,5);assert.deepEqual(rc.changes,rp.changes);assert.deepEqual(rc.media,currentBefore.media);
 assert.deepEqual(await readdir(join(data,'blobs')),blobNames);
 for(const ch of rc.changes){
  const source=qOf(currentBefore).steps.find(s=>s.id===ch.sourceStepId),actual=qOf(rc).steps.find(s=>s.id===ch.sourceStepId);
  assert.deepEqual(actual,source);assert.notEqual(ch.stepId,source.id);assert.equal(ch.after.mediaId,source.mediaId);
  assert.equal(ch.after.filename,source.filename);assert.equal(ch.after.duration,3);assert.equal(ch.after.wait,false);
 }
 const reuseFiles=await exportFiles(url,5),reuseXML=strFromU8(reuseFiles['content.xml']);
 assert.equal(Object.keys(reuseFiles).filter(n=>/^(Images|Audio|Video)\//.test(n)).length,6);
 for(const ch of rc.changes){
  const ext=ch.after.filename.split('.').at(-1),name=ch.after.mediaId+'.'+ext;
  const entry=({image:'Images',audio:'Audio',video:'Video'})[ch.after.type]+'/'+name;
  assert.equal(sha(reuseFiles[entry]),ch.media.sha256);
  assert.equal(reuseXML.split('>'+name+'</item>').length-1,2,'same ZIP file is referenced in both question and answer');
  assert.equal(reuseXML.split('name="'+entry+'"').length-1,1,'manifest hashes shared entry once');
 }
 assert.ok(reuseXML.includes('Reuse caption'));
 await json(url+'/apply','POST',{revision:4,operations:reuseOps,dryRun:false},409);
 await json(url+'/apply','POST',{revision:5,operations:[{...reuseOps[0],fromStepId:'missing'}]},404);
 await json(url+'/apply','POST',{revision:5,operations:[{...reuseOps[0],fromStepId:'clue'}]},400);
 await json(url+'/apply','POST',{revision:5,operations:[{...reuseOps[0],afterStepId:'clue'}]},400);
 const corruptFile=join(data,'blobs',media[0].descriptor.sha256),corrupt=Buffer.from(media[0].bytes);corrupt[0]^=255;
 await writeFile(corruptFile,corrupt);
 assert.equal((await json(url+'/apply','POST',{revision:5,operations:[reuseOps[0]]},409)).code,'media_corrupt');
 await writeFile(corruptFile,media[0].bytes);
 await rm(corruptFile);
 assert.equal((await json(url+'/apply','POST',{revision:5,operations:[reuseOps[0]],dryRun:false},404)).code,'missing_media');
 await writeFile(corruptFile,media[0].bytes);
 assert.equal((await json(url)).revision,5);
 await stop();await start();assert.equal((await json(url)).revision,5);assertExport(await exportFiles(url,5),media);
 const reuseUndo=await json(url+'/restore','POST',{revision:5,restoreRevision:4,dryRun:false});assert.deepEqual(reuseUndo.current,currentBefore.current);assert.deepEqual(reuseUndo.media,currentBefore.media);

 console.log('PASS: real PNG/AVIF WAV/Opus MP4/WebM in both scenario roles, dry-run no blob/draft writes, exact hashes, atomic insert/replace, stable IDs/timing, invalid/stale conflicts and undo/restart');
}finally{await stop();await rm(data,{recursive:true,force:true});await rm(fixtures,{recursive:true,force:true});}
