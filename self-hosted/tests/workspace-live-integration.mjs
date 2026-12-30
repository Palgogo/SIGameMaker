import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm,writeFile,access} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawn} from 'node:child_process';
import {createHash} from 'node:crypto';
import {createServer} from 'node:net';
import {once} from 'node:events';
import {setTimeout as delay} from 'node:timers/promises';
import {unzipSync,strFromU8} from '../web/vendor/fflate.js';
const root=dirname(dirname(fileURLToPath(import.meta.url))),data=await mkdtemp(join(tmpdir(),'maker-live-api-'));
const header={'X-Quiz-Workspace':'1'},prefix='/api/workspace',drafts=prefix+'/drafts';
const original=Buffer.from('neutral original bytes'),otherOriginal=Buffer.from('another neutral original');
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScL6WQAAAABJRU5ErkJggg==','base64');
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const ref={__quizBlob:sha(png),type:'image/png'};
let proc,base;
async function start(preview=true){
 const p=createServer();p.listen(0,'127.0.0.1');await once(p,'listening');const port=p.address().port;await new Promise(r=>p.close(r));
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
const img=(id,mediaId='media')=>({id,type:'image',filename:'neutral.png',mediaId,value:'',caption:'Neutral caption',duration:2,wait:true});
const question=(id,answer='Neutral answer')=>({id,type:'simple',price:300,answer,alternatives:' first\nline \nsecond',wrong:' wrong ',siqAnswerLists:{primaryPresent:true,alternatives:[' first\nline ','second'],wrong:[' wrong ']},source:'Question source',comment:'Neutral notes',info:{sources:['Question source'],authors:['Question author'],showmanComments:'Neutral notes'},steps:[
 {id:id+'-text',type:'text',value:'Neutral clue',duration:3,wait:true,placement:'screen'},img(id+'-img'),{id:id+'-answer',type:'answer',duration:10,wait:true}]});
const makePack=(id,source=false)=>({id:id+'-pack',name:id+' pack',author:source?'Alice, Bob':'Target publisher',description:'Neutral description',difficulty:0,language:'ru-RU',
 siqMetadata:{author:source?'Alice, Bob':'Target publisher',description:'Neutral description',difficulty:0,language:'ru-RU',
  info:{authors:source?['Alice','Bob']:['Target publisher'],sources:[source?'Pack source':'Target source']},attrs:{difficulty:'0',publisher:source?'Source pub':'Target pub'},tags:['Neutral tag'],fileManifest:true,
  logoMedia:img(id+'-logo','logo'),extraMedia:[img(id+'-extra','extra')]},
 pricing:source?{basePrice:170,priceStep:35,questions:3,multiplyPrices:false}:{basePrice:100,priceStep:100,questions:5,multiplyPrices:true},
 rounds:[{id:id+'-round',name:id+' round',type:'standard',...(source?{priceMultiplier:4}:{}),info:{authors:['Round author'],sources:['Round source']},themes:[{id:id+'-theme',name:id+' theme',info:{sources:['Theme source']},questions:[question(id+'-q')]}]}]});
async function accepted(bytes,filename){
 const hash=sha(bytes),upload=await req(prefix+'/originals/'+hash,{method:'PUT',body:bytes});assert.equal(upload.status,200);
 const attempt=await json(prefix+'/import-attempts','POST',{sha256:hash,filename},201);
 await json(prefix+'/import-attempts/'+attempt.id+'/report','POST',{status:'accepted',report:{format:'neutral fixture'}},201);
 return attempt.id;
}
const media=[['media',ref],['logo',ref],['extra',ref]];
const focus=(session,doc)=>({session,draftId:doc.id,roundId:doc.current.rounds[0].id,themeId:doc.current.rounds[0].themes[0].id,questionId:doc.current.rounds[0].themes[0].questions[0].id});
const clear=session=>({session,draftId:null,roundId:null,themeId:null,questionId:null});
try{
 await start(false);
 await json(prefix+'/context','GET',undefined,404);
 await stop();await start();
 await json(prefix+'/context','GET',undefined,409);
 assert.equal((await json(prefix)).migrated,false);
 assert.equal((await req('/api/blob/'+ref.__quizBlob,{method:'PUT',body:png})).status,200);
 assert.deepEqual(await json('/api/blobs/exists','POST',{hashes:[ref.__quizBlob,'f'.repeat(64),ref.__quizBlob]}),{exists:[ref.__quizBlob]});
 await json('/api/blobs/exists','POST',{hashes:['bad']},400);
 await json(prefix+'/migrate','POST',{legacyRevision:0});
 const targetOriginal=await accepted(original,'target.siq'),sourceOriginal=await accepted(otherOriginal,'source.siq');
 const target=await json(drafts,'POST',{name:'Target',current:makePack('target'),media,merge:null,originalImportId:targetOriginal},201);
 const source=await json(drafts,'POST',{name:'Source',current:makePack('source',true),media,merge:null,originalImportId:sourceOriginal},201);
 const url=drafts+'/'+target.id,sourceURL=drafts+'/'+source.id;
 const ctxA=focus('session-a',target),ctxB=focus('session-b',source);
 assert.deepEqual(await json(prefix+'/context','PUT',ctxA),ctxA);
 assert.deepEqual(await json(prefix+'/context','PUT',ctxB),ctxB);
 assert.deepEqual(await json(prefix+'/context'),ctxB);
 assert.deepEqual(await json(prefix+'/context?session=session-a'),ctxA);
 assert.deepEqual(await json(prefix+'/context','PUT',clear('session-a')),null);
 assert.deepEqual(await json(prefix+'/context'),ctxB,'inactive clear cannot clobber active session');
 assert.deepEqual(await json(prefix+'/context','PUT',ctxA),ctxA);
 await json(prefix+'/context','PUT',{...ctxA,themeId:'missing'},400);
 assert.deepEqual(await json(prefix+'/context'),ctxA);
 const before=await readFile(join(data,'workspace.json'));
 const ops=[
  {op:'copyTheme',sourceDraftId:source.id,sourceRevision:1,themeId:'source-theme',targetRoundId:'target-round'},
  {op:'copyRound',sourceDraftId:source.id,sourceRevision:1,roundId:'source-round'},
  {op:'setQuestion',questionId:'target-q',fields:{answer:'Edited primary',alternatives:[' exact\nmultiline ','second  '],wrong:[' wrong ']}},
 ];
 const preview=await json(url+'/apply','POST',{revision:1,operations:ops});
 assert.equal(preview.dryRun,true);assert.equal(preview.revision,1);assert.deepEqual(await readFile(join(data,'workspace.json')),before);
 assert.deepEqual(await json(url),target);
 const stale=await json(url+'/apply','POST',{revision:1,operations:[{...ops[0],sourceRevision:2}],dryRun:false},409);
 assert.equal(stale.code,'source_revision_conflict');assert.equal(stale.operationIndex,0);
 const fail=await json(url+'/apply','POST',{revision:1,operations:[ops[0],{op:'setQuestion',questionId:'missing',fields:{answer:'Never'}}],dryRun:false},404);
 assert.equal(fail.operationIndex,1);assert.deepEqual(await json(url),target);
 const output=await json(url+'/apply','POST',{revision:1,operations:ops,dryRun:false});
 assert.equal(output.revision,2);assert.equal(output.dryRun,false);assert.equal(output.originalImportId,targetOriginal);
 assert.deepEqual(output.changes,preview.changes);assert.deepEqual(output.current,preview.current);assert.deepEqual(output.media,preview.media);
 assert.deepEqual(await json(sourceURL),source);assert.deepEqual(output.current.siqMetadata,target.current.siqMetadata);
 assert.equal(output.changes[0].sourceOriginalImportId,sourceOriginal);
 const copied=output.current.rounds[0].themes[1];assert.notEqual(copied.id,'source-theme');
 assert.deepEqual(copied.workspaceCopySources,[{draftId:source.id,revision:1,entityId:'source-theme',originalImportId:sourceOriginal}]);
 assert.deepEqual(copied.info.authors,['Alice','Bob','Round author']);assert.deepEqual(copied.info.sources,['Theme source','Pack source','Round source']);
 assert.equal(copied.questions[0].price,300);assert.deepEqual(copied.questions[0].siqAnswerLists,source.current.rounds[0].themes[0].questions[0].siqAnswerLists);
 assert.equal(output.current.rounds[1].priceMultiplier,4);assert.deepEqual(output.current.rounds[1].pricing,source.current.pricing);
 assert.deepEqual(output.current.rounds[0].themes[0].questions[0].siqAnswerLists.alternatives,[' exact\nmultiline ','second  ']);
 await json(url+'/apply','POST',{revision:1,operations:ops,dryRun:false},409);
 await json(url+'/export','GET',undefined,400);
 await json(url+'/export?revision=1','GET',undefined,409);
 const download=await req(url+'/export?revision=2');
 assert.equal(download.status,200);assert.equal(download.headers.get('Content-Type'),'application/zip');
 const files=unzipSync(new Uint8Array(await download.arrayBuffer()));
 const xml=strFromU8(files['content.xml']);
 for(const text of ['Edited primary',' exact\nmultiline ','second  ','Alice','Bob','Pack source','Neutral caption','Target pub'])assert.ok(xml.includes(text),text);
 for(const [name,bytes] of Object.entries(files))if(name.startsWith('Images/'))assert.deepEqual(Buffer.from(bytes),png,name);
 const sidecar=JSON.parse(strFromU8(files['SIGameMaker.json']));assert.equal(sidecar.rounds[1].priceMultiplier,4);
 assert.deepEqual(sidecar.rounds[1].pricing,source.current.pricing);
 assert.equal((await json(url)).revision,2,'export is read-only');
 const mediaFile=join(data,'blobs',ref.__quizBlob),corrupt=Buffer.from(png);corrupt[0]^=255;
 await writeFile(mediaFile,corrupt);
 assert.equal((await json(url+'/export?revision=2','GET',undefined,409)).code,'media_corrupt');
 assert.equal((await req('/api/blob/'+ref.__quizBlob)).status,409);
 assert.equal((await req('/api/blob/'+ref.__quizBlob,{method:'HEAD'})).status,409);
 assert.equal((await req('/api/blob/'+ref.__quizBlob,{method:'PUT',body:png})).status,409);
 assert.equal((await json('/api/blobs/exists','POST',{hashes:[ref.__quizBlob]},409)).code,'media_corrupt');
 assert.deepEqual(await readFile(mediaFile),corrupt,'corrupt original is not silently overwritten');
 await writeFile(mediaFile,png);
 const undo=await json(url+'/restore','POST',{revision:2,restoreRevision:1,dryRun:false});
 assert.equal(undo.revision,3);assert.equal(undo.originalImportId,targetOriginal);assert.deepEqual(undo.current,target.current);
 assert.deepEqual((await json(url+'/revisions/2')).current,output.current);
 await stop();await start();
 assert.deepEqual(await json(prefix+'/context?session=session-a'),ctxA);
 assert.deepEqual(await json(prefix+'/context?session=session-b'),ctxB);
 assert.deepEqual(await json(sourceURL),source);
 const saved=await json(url),changed=structuredClone(saved);changed.current.rounds[0].themes[0].questions=[];
 await json(url,'PUT',changed);
 assert.equal(await json(prefix+'/context?session=session-a'),null);
 assert.deepEqual(await json(prefix+'/context'),ctxB);
 const roundDraft=await json(drafts,'POST',{name:'Round lifecycle',current:makePack('rounds'),media,merge:null},201);
 const rurl=drafts+'/'+roundDraft.id;
 const create=[{op:'createRound',name:'Empty',type:'standard'}];
 const rp=await json(rurl+'/apply','POST',{revision:1,operations:create});
 assert.equal(rp.revision,1);assert.deepEqual(await json(rurl),roundDraft);
 const rc=await json(rurl+'/apply','POST',{revision:1,operations:create,dryRun:false});
 assert.equal(rc.revision,2);assert.deepEqual(rc.changes,rp.changes);
 const rid=rc.changes[0].roundId;
 assert.deepEqual(rc.current.rounds[1].themes,[]);
 assert.equal((await json(rurl+'/export?revision=2','GET',undefined,400)).code,'export_not_ready');
 const focusRound={session:'round-session',draftId:rc.id,roundId:rid,themeId:null,questionId:null};
 assert.deepEqual(await json(prefix+'/context','PUT',focusRound),focusRound);
 const filled=await json(rurl+'/apply','POST',{revision:2,dryRun:false,operations:[{op:'setRound',roundId:rid,fields:{name:'Filled'}},{op:'copyTheme',sourceDraftId:source.id,sourceRevision:1,themeId:'source-theme',targetRoundId:rid}]});
 assert.equal((await req(rurl+'/export?revision=3')).status,200);
 const remove=[{op:'deleteRound',roundId:rid}];
 assert.equal((await json(rurl+'/apply','POST',{revision:2,dryRun:false,operations:remove},409)).code,'revision_conflict');
 const dp=await json(rurl+'/apply','POST',{revision:3,operations:remove});
 assert.equal(dp.changes[0].questions,1);assert.equal(dp.changes[0].media,1);assert.equal(dp.changes[0].blobsDeleted,0);
 assert.equal((await json(rurl)).revision,3);
 const dc=await json(rurl+'/apply','POST',{revision:3,dryRun:false,operations:remove});
 assert.deepEqual(dc.changes,dp.changes);assert.deepEqual(dc.media,filled.media);
 assert.equal((await req('/api/blob/'+ref.__quizBlob)).status,200);
 await stop();await start();
 assert.deepEqual((await json(rurl)).current,dc.current);
 const restored=await json(rurl+'/restore','POST',{revision:4,restoreRevision:3,dryRun:false});
 assert.deepEqual(restored.current,filled.current);
 assert.equal((await req(rurl+'/export?revision=5')).status,200);
 // A newly authored four-option question and conversion of a media-rich
 // existing text question use the same guarded actual HTTP transaction.
 const authored=await json(drafts,'POST',{name:'Choices',current:makePack('choices'),media,merge:null},201);
 const choiceURL=drafts+'/'+authored.id;
 const options=[{label:'А',text:'Один'},{label:'Б',text:'Два & <два>'},{label:'В',text:'Три = три'},{label:'Г',text:'Четыре'}];
 const themeOp={op:'createTheme',roundId:'choices-round',name:'New choice theme'};
 const savedBefore=await readFile(join(data,'workspace.json'));
 const themePreview=await json(choiceURL+'/apply','POST',{revision:1,operations:[themeOp]});
 assert.deepEqual(await readFile(join(data,'workspace.json')),savedBefore);
 const themeCreated=await json(choiceURL+'/apply','POST',{revision:1,dryRun:false,operations:[themeOp]});
 assert.deepEqual(themeCreated.changes,themePreview.changes);
 const themeId=themeCreated.changes[0].themeId;
 const newChoice={op:'createQuestion',themeId,price:200,text:'Which option?',options,correctOption:'Б',comment:'Host note'};
 const convert={op:'setQuestion',questionId:'choices-q',fields:{options,correctOption:'Г',alternatives:[],wrong:[]}};
 const pendingBefore=await readFile(join(data,'workspace.json'));
 await json(choiceURL+'/apply','POST',{revision:2,dryRun:false,operations:[newChoice,{...convert,fields:{...convert.fields,correctOption:'missing'}}]},400);
 assert.deepEqual(await readFile(join(data,'workspace.json')),pendingBefore,'invalid second operation cannot commit first');
 const previewChoice=await json(choiceURL+'/apply','POST',{revision:2,operations:[newChoice,convert]});
 assert.deepEqual(await readFile(join(data,'workspace.json')),pendingBefore);
 const choiceCommit=await json(choiceURL+'/apply','POST',{revision:2,dryRun:false,operations:[newChoice,convert]});
 assert.equal(choiceCommit.revision,3);assert.deepEqual(choiceCommit.changes,previewChoice.changes);
 assert.deepEqual(choiceCommit.current,previewChoice.current);assert.deepEqual(choiceCommit.media,authored.media);
 const createdChoice=choiceCommit.current.rounds[0].themes[1].questions[0],converted=choiceCommit.current.rounds[0].themes[0].questions[0];
 assert.equal(createdChoice.id,choiceCommit.changes[0].questionId);assert.equal(createdChoice.correctOption,'Б');assert.equal(createdChoice.answer,options[1].text);
 assert.equal(converted.correctOption,'Г');assert.equal(converted.answer,options[3].text);assert.deepEqual(converted.steps,authored.current.rounds[0].themes[0].questions[0].steps);
 const editOptions=[options[2],options[0],{label:'Д',text:'Five'},options[3]];
 const edit={op:'setQuestion',questionId:createdChoice.id,fields:{options:editOptions,correctOption:'Д'}};
 await json(choiceURL+'/apply','POST',{revision:2,dryRun:false,operations:[edit]},409);
 const edited=await json(choiceURL+'/apply','POST',{revision:3,dryRun:false,operations:[edit]});
 const exportChoices=await req(choiceURL+'/export?revision=4');assert.equal(exportChoices.status,200);
 const choiceFiles=unzipSync(new Uint8Array(await exportChoices.arrayBuffer()));
 const choiceXML=strFromU8(choiceFiles['content.xml']);
 for(const snippet of ['<param name="answerType">select</param>','<param name="answerOptions" type="group">','<right><answer>Г</answer></right>','<right><answer>Д</answer></right>','Host note','Which option?'])
  assert.ok(choiceXML.includes(snippet),snippet);
 for(const [name,bytes] of Object.entries(choiceFiles))if(name.startsWith('Images/'))assert.deepEqual(Buffer.from(bytes),png,name);
 await stop();await start();
 const reopened=await json(choiceURL);assert.deepEqual(reopened.current,edited.current);assert.equal(reopened.revision,4);
 assert.deepEqual(reopened.current.rounds[0].themes[1].questions[0].options,editOptions);
 assert.equal(reopened.current.rounds[0].themes[1].questions[0].answer,'Five');
 const undoChoice=await json(choiceURL+'/restore','POST',{revision:4,restoreRevision:3,dryRun:false});
 assert.equal(undoChoice.revision,5);assert.deepEqual(undoChoice.current,choiceCommit.current);
 await stop();await start(false);
 await json(prefix+'/context','GET',undefined,404);
 console.log('PASS: independent live focus/catalog, exact revision atomic apply/preview, rich media/answer/metadata/pricing/provenance copy, source unchanged, actual Maker SIQ read-only export/byte checks, undo/history/context across restart');
}finally{await stop();await rm(data,{recursive:true,force:true});}
