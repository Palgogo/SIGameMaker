import {trackGoal} from './analytics.js';
import {numberField,syncNumberControls,nudgeNumber} from './number-control.js';
import {previewBoardHTML,previewStageHTML,previewAvatar,mountPreviewShowman,createPreviewStageMotion,truncatePreviewSummaries} from './preview-view.js';
import {createRevealMotion} from './reveal-motion.js';
import {createPreviewDemo,runDemoEvents} from './preview-demo.js';
import {oversizedMedia,mediaWarning} from './media-warning.js';
import {createMerger} from './merge.js';
import {collectLibraryMedia,mountMediaLibrary} from './media-library.js';
import {createAnswerListMotion} from './answer-list-motion.js';
import {createPanelMotion} from './panel-motion.js';
import {roundMultiplier,newRoundTheme,newQuestionPrice,newRound,validMultiplier,interludePrice,roundSettingsError,applyRoundSettings,resizedThemeQuestions} from './pricing.js';
import {scenarioParts,insertScenarioStep,ensureAnswerStep,removeScenarioStep,revealMode,setRevealMode,canReorderScenario} from './scenario.js';
import {pointImage,pointRadius,pointAnswerError,pointAt,pointMarker} from './point.js';
import {usedMediaIds,answerFormat,setAnswerFormat,restoreQuestionDraft,numericAnswerError,numericAnswerRange,isAnswerInteger,renameOption,optionMode,selectedOptionIndex,selectOption,setOptionMode,invalidOptionLabels,duplicateOptionIndices,orderOptionLabels,optionError,uid,kinds,stepKind,step,stepSummary,question,initial,questions,issues,questionAnswerEntries,questionAnswerEdit,setQuestionAnswerEntries,questionChecklist,questionTypes,questionType,isAuction,auctionLabel,answerLabel,canAddQuestion,catSettings,catSettingsError} from './model.js';
import {exportSIQ,siqFilename,verifyImportHashes} from './siq.js';
import {importReportHTML,importReadyHTML} from './import-report.js';
import {createImportReview} from './import-review.js';
import {createImportMotion} from './import-motion.js';
import * as storage from './storage.js';
import {createWorkspaceClient,isWorkspaceConflict} from './workspace-client.js';
import {createWorkspaceTabCache} from './workspace-tab-cache.js';
import {installStepDrag,reorderSteps} from './step-drag.js';
import {installRoundDrag,reorderRounds} from './round-drag.js';
import {welcomeHTML,installWelcomeDrop} from './welcome.js';
import {mountSetup} from './setup-ui.js';
import {captureSetupHome} from './setup-entry-motion.js';
import {planLegacyEntry,offerLegacyMove,tryAutomaticRecovery} from './legacy-move.js';
document.querySelector('#app').innerHTML='<main class="loading" role="status"><div class="loading-copy"><h1>Открываем редактор…</h1><p>Если редактор уже открыт в другой вкладке, закройте её. Эта вкладка продолжит работу автоматически.</p></div></main>';
const workspaceClient=createWorkspaceClient();
const workspaceTabCache=createWorkspaceTabCache();
let workspaceMode='legacy',workspaceCatalog=[],workspaceProbe;
try{workspaceProbe=await workspaceClient.probe();workspaceMode=workspaceProbe.mode;workspaceCatalog=workspaceProbe.drafts||[];document.documentElement.classList.toggle('workspace-enabled',workspaceMode!=='legacy');document.body.classList.toggle('workspace-enabled',workspaceMode!=='legacy');if(workspaceMode!=='workspace')await storage.acquireWorkspace();}catch(error){document.querySelector('#app').querySelector('p').textContent=error.message;await new Promise(()=>{});}
const previewStageMotion=createPreviewStageMotion(),revealMotion=createRevealMotion(),panelMotion=createPanelMotion(),answerListMotion=createAnswerListMotion(),importMotion=createImportMotion();
const $=s=>document.querySelector(s),e=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const btn=(action,label,cls='',extra='')=>`<button ${extra.includes('type="submit"')?'':'type="button"'} class="${cls}" data-action="${action}" ${extra}>${label}</button>`;
const icon=name=>`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${{settings:'<path d="m9 3-.7 2.2-2 .9-2.1-.5-1.5 2.6 1.5 1.7v2.2l-1.5 1.7 1.5 2.6 2.1-.5 2 .9L9 19h3l.7-2.2 2-.9 2.1.5 1.5-2.6-1.5-1.7V9.9l1.5-1.7-1.5-2.6-2.1.5-2-.9L12 3Z"/><circle cx="10.5" cy="11" r="3"/>',edit:'<path d="m15 5 4 4M4 20l5-1L20 8a2.8 2.8 0 0 0-4-4L5 15Z"/>',trash:'<path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7M14 10v7"/>',media:'<rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="8" cy="8" r="1"/><path d="m3 17 5-5 4 4 4-6 5 7"/>',grid:'<rect x="3" y="3" width="18" height="18" rx="1.5"/><path d="M9 3v18M15 3v18M3 9h18M3 15h18"/>',auction:'<g transform="rotate(90 12 12)"><path d="m14 13-8 8-3-3 8-8M14 3l7 7-4 4-7-7 4-4Z"/></g><path d="M8 22h13"/>',group:'<circle cx="9" cy="7" r="3.5"/><path d="M2 20v-2a6 5 0 0 1 6-5h2a6 5 0 0 1 6 5v2M16 4a3.5 3.5 0 0 1 0 7m2 2a5 5 0 0 1 4 5v2"/>',heart:'<path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8L12 21l8.8-8.6a5.5 5.5 0 0 0 0-7.8Z"/>',home:'<path d="m3 11 9-8 9 8M5 10v11h14V10M9 21v-7h6v7"/>'}[name]||''}</svg>`;
let previewDemo=null,roundDrag=null;
let stepFocus=null,stopPreviewTimer=()=>{},previewReading=()=>{};
let answerExtraOwner=null,answerExtraOpen=false;
let setupEntryOrigin=null,setupEntryScene=null;
let screen='home',hasDraft=false,mediaLoaded=false,opening=false;
const pendingMedia=new Set();
let pack,media=new Map(),urls=new Map(),roundId,themeId,questionId,previewIndex=0,history=[],future=[],saveQueue=Promise.resolve(),saveRevision=0,savedRevision=0,storageOK=true,focused=false,uploadTarget;
let workspaceDoc=null,workspaceFailure=null,workspaceBusy=false,workspaceUnsavedMerge,watchStop=()=>{},watchRetry=null,focusQueue=Promise.resolve(),focusPending=0,remoteFocus=null,lastFocus='';
let audienceMode='question',audienceIndex=0,pendingWorkspaceOpen=null;
const workspaceKey='siq-studio-preview-ui-v1';
function readWorkspaceUI(){
 for(const store of [sessionStorage,localStorage])try{
  const v=JSON.parse(store.getItem(workspaceKey)||'null');
  if(v&&typeof v==='object'&&Array.isArray(v.closed)&&v.selections&&typeof v.selections==='object')
   return {active:typeof v.active==='string'?v.active:null,closed:v.closed.filter(x=>typeof x==='string'),selections:v.selections,retain:v.retain===true};
 }catch{}
 return {active:null,closed:[],selections:{},retain:false};
}
let workspaceUI=readWorkspaceUI();
function writeWorkspaceUI(){for(const store of [sessionStorage,localStorage])try{store.setItem(workspaceKey,JSON.stringify(workspaceUI));}catch{}}
const inWorkspace=()=>workspaceMode==='workspace';
const focusKey=({draftId,roundId=null,themeId=null,questionId=null})=>JSON.stringify(draftId?{draftId,roundId,themeId,questionId}:{draftId:null});
function rememberWorkspaceFocus(){
 if(!inWorkspace())return;
 const active=screen==='editor'&&workspaceDoc;
 const next=active?{draftId:active.id,roundId:roundId??null,themeId:themeId??null,questionId:questionId??null}:{draftId:null};
 if(active){
  workspaceUI.active=active.id;
  const previous=workspaceUI.selections[active.id]||{};
  workspaceUI.selections[active.id]={roundId,themeId,questionId,rounds:{...previous.rounds,...(roundId?{[roundId]:{themeId,questionId}}:{})}};
  writeWorkspaceUI();
 }
 const key=focusKey(next);if(lastFocus===key)return;lastFocus=key;remoteFocus=null;focusPending++;
 focusQueue=focusQueue.catch(()=>{}).then(async()=>{if(lastFocus===key)try{await workspaceClient.focus(next);}catch{if(lastFocus===key)lastFocus='';}}).finally(()=>{focusPending--;});
}
function restoreWorkspaceSelection(id){
 const selected=workspaceUI.selections[id]||{},r=pack.rounds.find(x=>x.id===selected.roundId)||pack.rounds[0],t=r?.themes.find(x=>x.id===selected.themeId)||r?.themes[0],q=t?.questions.find(x=>x.id===selected.questionId)||t?.questions[0];
 select(r,t,q);
}
function upsertWorkspaceCatalog(doc){const item={id:doc.id,name:doc.name,revision:doc.revision};const i=workspaceCatalog.findIndex(x=>x.id===doc.id);if(i<0)workspaceCatalog=[...workspaceCatalog,item];else if(workspaceCatalog[i].revision<=doc.revision)workspaceCatalog=workspaceCatalog.map((x,j)=>j===i?item:x);}
function cleanWorkspace(){return !workspaceFailure&&storageOK&&savedRevision===saveRevision&&!pendingMedia.size;}
function cacheCurrentWorkspace(nextId){
 if(!workspaceDoc||workspaceDoc.id===nextId||!cleanWorkspace())return;
 workspaceTabCache.remember({doc:workspaceDoc,pack,media,history,future});
}
async function getWorkspaceDraft(id){
 const cached=workspaceTabCache.find(id),entry=workspaceCatalog.find(d=>d.id===id);
 if(cached&&entry&&cached.doc.revision===entry.revision)return {doc:cached.doc,cached};
 // Existing verified immutable Blobs can be reused by content hash, never ID.
 // Cold explicit load still validates every downloaded byte. A changed media
 // reference must be fetched and verified before touching the current editor.
 const previous=workspaceDoc?.id===id?workspaceDoc:cached?.doc;
 let doc=await workspaceClient.load(id,{reuseMedia:previous?.media});
 const latest=workspaceCatalog.find(d=>d.id===id);
 if(latest&&doc.revision<latest.revision)doc=await workspaceClient.load(id,{reuseMedia:doc.media});
 if((workspaceCatalog.find(d=>d.id===id)?.revision||0)>doc.revision)throw Error('Пак изменяется агентом. Повторите открытие.');
 return {doc};
}
function applyWorkspaceDoc(doc,{keepHistory=false,selection=null,cached=null}={}){
 // Remove activated entry before inserting departing state so that activating
 // a cached draft cannot evict itself and exceed the inactive memory budget.
 workspaceTabCache.remove(doc.id);cacheCurrentWorkspace(doc.id);
 for(const ref of urls.values())URL.revokeObjectURL(ref);urls=new Map();
 workspaceDoc=doc;
 if(cached){pack=cached.pack;media=cached.media;history=cached.history;future=cached.future;}
 else{pack=structuredClone(doc.current||initial(false));media=new Map(doc.media);questions(pack).forEach(restoreQuestionDraft);if(!keepHistory){history=[];future=[];}}
 mediaLoaded=true;hasDraft=true;storageOK=true;workspaceFailure=null;workspaceUnsavedMerge=undefined;focused=false;
 savedRevision=saveRevision;workspaceUI.active=doc.id;workspaceUI.closed=workspaceUI.closed.filter(id=>id!==doc.id);upsertWorkspaceCatalog(doc);
 if(selection){const previous=workspaceUI.selections[doc.id]||{};workspaceUI.selections[doc.id]={roundId:selection.roundId,themeId:selection.themeId,questionId:selection.questionId,rounds:{...previous.rounds,...(selection.roundId?{[selection.roundId]:{themeId:selection.themeId,questionId:selection.questionId}}:{})}};}
 restoreWorkspaceSelection(doc.id);writeWorkspaceUI();screen='editor';render();
}
function updateWorkspaceTabs(){const tabs=$('[data-workspace-tabs]');if(!tabs)return;const x=document.createElement('template');x.innerHTML=workspaceTabsHTML();tabs.replaceWith(x.content.firstElementChild);}
function workspaceStatus(message){const s=$('#save-status');if(s){s.textContent=message;s.title=workspaceFailure?.message||'';}const tabs=$('[data-workspace-tabs]');if(tabs)updateWorkspaceTabs();}
function workspaceSnapshot(data=structuredClone(pack),files=new Map(media),merge=workspaceDoc?.merge){
 return {...workspaceDoc,name:String(data.name||'Без названия').trim().slice(0,256)||'Без названия',current:data,media:files,merge};
}
async function flushWorkspace(){
 await saveQueue.catch(()=>{});
 if(!inWorkspace())return true;
 if(pendingMedia.size){toast('Медиа ещё сохраняются. Подождите перед переключением.');return false;}
 if(!workspaceFailure&&storageOK&&savedRevision===saveRevision)return true;
 toast('Есть несохранённые изменения. Сохраните отдельную копию перед переключением.');return false;
}
async function persistWorkspace(){
 const id=workspaceDoc?.id;if(!id)return;
 const data=structuredClone(pack),kept=usedMediaIds([data,...history,...future]),files=new Map([...media].filter(([key])=>kept.has(key)||pendingMedia.has(key))),seq=++saveRevision;
 workspaceStatus('Сохраняем…');
 saveQueue=saveQueue.catch(()=>{}).then(async()=>{
  if(workspaceFailure)throw workspaceFailure;if(workspaceDoc?.id!==id)throw Error('Черновик выбран заново');
  workspaceDoc=await workspaceClient.save(workspaceSnapshot(data,files));upsertWorkspaceCatalog(workspaceDoc);
 });
 try{await saveQueue;savedRevision=seq;storageOK=true;if(seq===saveRevision){workspaceStatus('Сохранено на NUC');rememberWorkspaceFocus();}}
 catch(error){workspaceFailure=error;storageOK=false;if(seq===saveRevision){workspaceStatus('Не сохранено');toast(isWorkspaceConflict(error)?'Черновик изменён агентом или другим редактором. Ваши правки можно сохранить отдельной копией.':error.message||'Не удалось сохранить черновик.');}}
}
function drainWorkspaceOpen(){
 if(!workspaceBusy&&!importingPack&&pendingWorkspaceOpen){
  const next=pendingWorkspaceOpen;pendingWorkspaceOpen=null;
  void openWorkspaceDraft(next);
 }
}
async function openWorkspaceDraft(id){
 if(!inWorkspace()||importingPack)return;
 // A background catalog/focus refresh must not swallow a visible tab click.
 if(workspaceBusy){pendingWorkspaceOpen=id;return;}
 if(workspaceDoc?.id===id&&screen==='editor'){await closeDialog(true);render();return;}
 workspaceBusy=true;$('#app').inert=true;try{if(!await flushWorkspace())return;await closeDialog(true);const {doc,cached}=await getWorkspaceDraft(id);applyWorkspaceDoc(doc,{cached});}
 catch(error){toast(error.message||'Не удалось открыть пак');}
 finally{workspaceBusy=false;$('#app').inert=false;drainWorkspaceOpen();}
}
async function closeWorkspaceTab(id){
 if(workspaceBusy||importingPack)return;
 if(workspaceDoc?.id===id&&!await flushWorkspace())return;
 const closed=new Set(workspaceUI.closed);closed.add(id);workspaceUI.closed=[...closed];writeWorkspaceUI();
 if(workspaceDoc?.id!==id){updateWorkspaceTabs();return;}
 const next=workspaceCatalog.find(d=>!closed.has(d.id));
 if(next){await openWorkspaceDraft(next.id);return;}
 cacheCurrentWorkspace(null);workspaceDoc=null;pack=initial(false);media=new Map();history=[];future=[];for(const ref of urls.values())URL.revokeObjectURL(ref);urls=new Map();workspaceUI.active=null;writeWorkspaceUI();screen='home';rememberWorkspaceFocus();render();
}
async function createWorkspaceDraft(next,files=new Map(),originalImportId){
 if(workspaceBusy)throw Error('Рабочее пространство обновляется, повторите действие.');workspaceBusy=true;$('#app').inert=true;
 try{if(!await flushWorkspace())throw Error('Сначала сохраните изменения текущего пака.');
 const doc=await workspaceClient.create({name:String(next.name||'Новый пак').trim().slice(0,256)||'Новый пак',current:next,media:files,merge:null,...(originalImportId?{originalImportId}:{})});
 applyWorkspaceDoc(doc);return doc;}finally{workspaceBusy=false;$('#app').inert=false;drainWorkspaceOpen();}
}
async function rescueWorkspace(){
 if(!workspaceFailure||workspaceBusy||!workspaceDoc)return;
 workspaceBusy=true;$('#app').inert=true;
 try{
  const copy=workspaceSnapshot(structuredClone(pack),new Map(media),workspaceUnsavedMerge??workspaceDoc.merge);
  const title=(pack.name||'Пак').slice(0,230)+' · локальная копия';copy.current.name=title;copy.name=title;
  const doc=await workspaceClient.recoverConflict(copy,{name:title});workspaceUI.selections[doc.id]=structuredClone(workspaceUI.selections[workspaceDoc.id]||{});applyWorkspaceDoc(doc);toast('Локальные правки сохранены отдельным паком. Исходный пак не изменён.');
 }catch(error){toast('Не удалось сохранить копию: '+error.message+'; экспортируйте .siq.');}
 finally{workspaceBusy=false;$('#app').inert=false;drainWorkspaceOpen();}
}
function canFollowWorkspaceFocus(){return inWorkspace()&&!workspaceBusy&&!focusPending&&!workspaceFailure&&storageOK&&savedRevision===saveRevision&&!pendingMedia.size&&!importingPack&&!opening&&['editor','home'].includes(screen)&&!$('#dialog')?.open&&!stepWindow.open&&!document.activeElement?.matches('input,textarea,select,[contenteditable=true]');}
async function followOwnWorkspaceFocus(){
 if(!remoteFocus||!canFollowWorkspaceFocus())return false;
 const observed=lastFocus,seq=saveRevision,session=workspaceClient.session;
 workspaceBusy=true;
 const unchanged=()=>!pendingWorkspaceOpen&&lastFocus===observed&&seq===saveRevision&&savedRevision===seq&&!workspaceFailure&&!focusPending&&!pendingMedia.size&&!importingPack&&!opening&&['editor','home'].includes(screen)&&!$('#dialog')?.open&&!stepWindow.open&&!document.activeElement?.matches('input,textarea,select,[contenteditable=true]');
 try{
  // Re-read this browser's session to avoid applying delayed catalog echoes or
  // a focus from another browser. A local click increments the focus queue.
  const confirmed=await workspaceClient.getContext({own:true});
  if(!unchanged())return false;
  if(!confirmed||confirmed.session!==session||!confirmed.draftId){remoteFocus=null;return false;}
  const key=focusKey(confirmed);
  if(key===lastFocus){remoteFocus=null;return false;}
  const latest=workspaceCatalog.find(d=>d.id===confirmed.draftId);
  if(!latest){remoteFocus=null;return false;}
  const loadNeeded=workspaceDoc?.id!==confirmed.draftId||workspaceDoc.revision<latest.revision;
  const {doc,cached}=loadNeeded?await getWorkspaceDraft(confirmed.draftId):{doc:workspaceDoc};
  const check=await workspaceClient.getContext({own:true});
  if(!unchanged()||!check||check.session!==session||focusKey(check)!==key||(workspaceCatalog.find(d=>d.id===doc.id)?.revision||0)>doc.revision)return false;
  // Render the confirmed selection in one pass; don't PUT it back as a local
  // click unless we normalized a draft-only focus to its first visible cell.
  remoteFocus=null;lastFocus=key;
  if(loadNeeded)applyWorkspaceDoc(doc,{selection:confirmed,cached});
  else{
   const previous=workspaceUI.selections[doc.id]||{};
   workspaceUI.selections[doc.id]={roundId:confirmed.roundId,themeId:confirmed.themeId,questionId:confirmed.questionId,rounds:{...previous.rounds,...(confirmed.roundId?{[confirmed.roundId]:{themeId:confirmed.themeId,questionId:confirmed.questionId}}:{})}};
   restoreWorkspaceSelection(doc.id);workspaceUI.closed=workspaceUI.closed.filter(id=>id!==doc.id);screen='editor';render();
  }
  toast('Агент выбрал пак или вопрос');return true;
 }catch(error){toast(error.message||'Не удалось открыть выбранный агентом пак');return false;}
 finally{workspaceBusy=false;drainWorkspaceOpen();}
}
async function onWorkspaceCatalog(summary){
 if(!inWorkspace())return;const context=summary.context;if(context?.session===workspaceClient.session&&context.draftId&&focusKey(context)!==lastFocus)remoteFocus=context;
 const oldEntries=new Map(workspaceCatalog.map(d=>[d.id,d]));const next=(summary.drafts||[]).map(d=>oldEntries.get(d.id)?.revision>d.revision?oldEntries.get(d.id):d);if(workspaceDoc){const i=next.findIndex(d=>d.id===workspaceDoc.id);const local={id:workspaceDoc.id,name:workspaceDoc.name,revision:workspaceDoc.revision};if(i<0)next.push(local);else if(next[i].revision<local.revision)next[i]=local;}const changedCatalog=JSON.stringify(next)!==JSON.stringify(workspaceCatalog);workspaceCatalog=next;if(changedCatalog){updateWorkspaceTabs();if(screen==='home'&&!importingPack&&!$('#dialog')?.open)render();}
 if(await followOwnWorkspaceFocus())return;
 const entry=workspaceCatalog.find(d=>d.id===workspaceDoc?.id);
 if(!entry||entry.revision<=workspaceDoc.revision||workspaceBusy||workspaceFailure||savedRevision!==saveRevision||importingPack||opening||screen!=='editor'||$('#dialog')?.open||stepWindow.open||document.activeElement?.matches('input,textarea,select,[contenteditable=true]'))return;
 workspaceBusy=true;const id=workspaceDoc.id,seq=saveRevision;
 try{
  const {doc}=await getWorkspaceDraft(id);
  if(!pendingWorkspaceOpen&&workspaceDoc?.id===id&&!workspaceFailure&&seq===saveRevision&&savedRevision===seq&&!importingPack&&!opening&&screen==='editor'&&!$('#dialog')?.open&&!stepWindow.open&&!document.activeElement?.matches('input,textarea,select,[contenteditable=true]')){
   applyWorkspaceDoc(doc);toast('Пак обновлён из рабочего пространства');
  }
 }catch(error){toast(error.message||'Не удалось обновить пак');}finally{workspaceBusy=false;drainWorkspaceOpen();}
}
function startWorkspaceWatch(){watchStop();clearInterval(watchRetry);watchStop=workspaceClient.watch({onCatalog:onWorkspaceCatalog,onError:()=>{},intervalMs:1200});watchRetry=setInterval(()=>{if(remoteFocus||workspaceDoc&&workspaceCatalog.some(d=>d.id===workspaceDoc.id&&d.revision>workspaceDoc.revision))onWorkspaceCatalog({drafts:workspaceCatalog});},1200);}
function workspaceTabsHTML(){
 const open=workspaceCatalog.filter(d=>!workspaceUI.closed.includes(d.id)),busy=importingPack?' disabled':'';
 return '<section class="workspace-pack-tabs" data-workspace-tabs aria-label="Паки"><nav aria-label="Открытые паки">'+open.map(d=>'<div class="workspace-pack-tab" '+(d.id===workspaceDoc?.id?'data-current="true"':'')+'>'+btn('workspace-open',e(d.id===workspaceDoc?.id?pack.name:d.name),'workspace-pack-label','data-id="'+d.id+'" '+(d.id===workspaceDoc?.id?'aria-current="true"':'')+' title="'+e(d.name)+'"'+busy)+btn('workspace-close','×','workspace-pack-close','data-id="'+d.id+'" aria-label="Закрыть вкладку '+e(d.name)+'"'+busy)+'</div>').join('')+'</nav><div class="workspace-tab-actions">'+btn('import',importingPack?'Открываем…':'＋ .siq','workspace-tab-button','aria-label="Открыть новый .siq"'+busy)+btn('workspace-new','Новый','workspace-tab-button',busy)+btn('workspace-library','Паки ▾','workspace-tab-button',busy)+(workspaceDoc?.originalImportId?btn('workspace-original','Оригинал','workspace-tab-button','data-id="'+workspaceDoc.originalImportId+'"'):'')+'<label class="workspace-retain"><input type="checkbox" data-workspace-retain '+(workspaceUI.retain?'checked':'')+busy+'> Оригинал и отчёт</label></div>'+(workspaceFailure?'<div class="workspace-conflict" role="alert">Правки не сохранены. '+btn('workspace-rescue','Сохранить отдельную копию','secondary')+'</div>':'')+'</section>';
}
function workspaceLibraryHTML(){return '<div class="workspace-library-list">'+workspaceCatalog.map(d=>btn('workspace-open','<span>'+e(d.name)+'</span><small>Ревизия '+d.revision+(workspaceUI.closed.includes(d.id)?' · закрыт':'')+'</small>','workspace-library-item','data-id="'+d.id+'"')).join('')+(workspaceCatalog.length?'':'<p>Пока нет сохранённых паков.</p>')+'</div>'}
function workspaceHomeHTML(){
 const base=welcomeHTML(pack,inWorkspace()?false:hasDraft,storageOK);
 if(workspaceMode==='legacy')return base;
 const banner=workspaceMode==='migration'?'<section class="workspace-home-card"><h2>Несколько паков · предварительная версия</h2><p>Рабочее пространство выключено. Сделайте резервную копию данных и включайте только на отдельном экземпляре. Текущий черновик останется в старом хранилище, которое после переноса станет доступно только для чтения.</p>'+btn('workspace-migrate','Включить рабочее пространство','secondary')+'</section>':'<section class="workspace-home-card"><h2>Мои паки</h2><p>Каждый пак сохраняется отдельно. Закрытие вкладки не удаляет пак.</p>'+workspaceLibraryHTML()+(workspaceFailure?'<div class="workspace-conflict" role="alert">Правки не сохранены. '+btn('workspace-rescue','Сохранить отдельную копию','secondary')+'</div>':'')+btn('workspace-reports','Отчёты импорта','secondary')+'<label class="workspace-retain"><input type="checkbox" data-workspace-retain '+(workspaceUI.retain?'checked':'')+'> Сохранять исходный .siq и отчёт импорта</label></section>';
 return base.replace('<div class="welcome-actions">',banner+'<div class="welcome-actions">');
}
async function showWorkspaceReports(){
 try{
  const {attempts}=await workspaceClient.listImportAttempts();
  const status={accepted:'Проверен',review:'Требует проверки',failed:'Не открыт',pending:'Не завершён'};
  dialog('Отчёты импорта','<div class="workspace-library-list">'+attempts.map(item=>btn('workspace-original','<span>'+e(item.filename)+'</span><small>'+e(status[item.status]||item.status)+'</small>','workspace-library-item','data-id="'+item.id+'"')).join('')+(attempts.length?'':'<p>Пока нет сохранённых оригиналов.</p>')+'</div>');
 }catch(error){toast(error.message);}
}
async function showWorkspaceOriginal(id){
 try{const item=await workspaceClient.importAttempt(id);dialog('Исходный .siq','<p>'+e(item.filename)+'</p><p class="muted">SHA-256: '+e(item.sha256)+'</p><pre class="workspace-report">'+e(JSON.stringify(item.report??{status:item.status},null,2))+'</pre>',btn('workspace-download-original','Скачать оригинал','primary','data-sha="'+e(item.sha256)+'" data-filename="'+e(item.filename)+'"'));}
 catch(error){toast(error.message);}
}
async function downloadWorkspaceOriginal(b){
 b.disabled=true;try{const blob=await workspaceClient.downloadOriginal(b.dataset.sha),href=URL.createObjectURL(blob),a=document.createElement('a');a.href=href;a.download=b.dataset.filename||'original.siq';a.click();setTimeout(()=>URL.revokeObjectURL(href),10000);}catch(error){toast(error.message);}finally{b.disabled=false;}
}
async function migrateWorkspace(){
 if(workspaceMode!=='migration'||workspaceBusy)return;
 await saveQueue.catch(()=>{});if(!storageOK||savedRevision!==saveRevision)return toast('Сначала сохраните текущий черновик.');
 workspaceBusy=true;
 try{const p=await workspaceClient.probe();if(p.mode!=='migration')return toast('Рабочее пространство уже изменилось. Обновите страницу.');if(!confirm('Перенести текущий черновик (ревизия '+p.legacy_revision+') в отдельное рабочее пространство? Старое хранилище останется резервной копией только для чтения. Продолжайте только на тестовом экземпляре.'))return;await workspaceClient.migrate(p.legacy_revision);location.reload();}
 catch(error){toast(error.message||'Не удалось перенести черновик');}finally{workspaceBusy=false;drainWorkspaceOpen();}
}

const activeRound=()=>pack.rounds.find(r=>r.id===roundId)||pack.rounds[0];
const activeTheme=()=>activeRound()?.themes.find(t=>t.id===themeId)||activeRound()?.themes[0];
const activeQuestion=()=>activeTheme()?.questions.find(q=>q.id===questionId)||activeTheme()?.questions[0];
function select(r,t,q){roundId=r?.id;themeId=t?.id;questionId=q?.id;previewIndex=0;audienceMode='question';audienceIndex=0;}
function snapshot(){history.push(structuredClone(pack));if(history.length>40)history.shift();future=[];}
function toast(message){$('#toast').textContent=message;$('#toast').classList.add('visible');clearTimeout(toast.timer);toast.timer=setTimeout(()=>$('#toast').classList.remove('visible'),4500);}
function changed(redraw=true){persist();if(redraw)render();else{if(inWorkspace()){rememberWorkspaceFocus();refreshAudiencePreview();}const undo=$('[data-action="undo"]'),redo=$('[data-action="redo"]');if(undo)undo.disabled=!history.length;if(redo)redo.disabled=!future.length;const status=$('.question-status');if(status){const bad=issues(pack,media).some(x=>x.question===activeQuestion()?.id);status.textContent=bad?'В работе':'Готово';status.classList.toggle('draft',bad);}}}
async function persist(){if(inWorkspace())return persistWorkspace();const data=structuredClone(pack),revision=++saveRevision;$('#save-status')?.replaceChildren(document.createTextNode('Сохраняем…'));saveQueue=saveQueue.catch(()=>{}).then(async()=>{const removed=await storage.saveDraft(data,[pack,...history,...future],pendingMedia);for(const id of removed){media.delete(id);if(urls.has(id)){URL.revokeObjectURL(urls.get(id));urls.delete(id);}}});try{await saveQueue;savedRevision=revision;storageOK=true;hasDraft=true;if(revision===saveRevision){const status=$('#save-status');status?.replaceChildren(document.createTextNode('Сохранено на NUC'));if(status)status.title='';}}catch(error){storageOK=false;const status=$('#save-status');status?.replaceChildren(document.createTextNode('Не сохранено'));if(status)status.title=error.message||'Ошибка сохранения';toast(error.message||'Не удалось сохранить. Скачайте .siq, чтобы не потерять изменения.');}}
const url=id=>{if(!media.has(id))return '';if(!urls.has(id))urls.set(id,URL.createObjectURL(media.get(id)));return urls.get(id);};

function specialLabel(q){
 const type=questionType(q);
 if(isAuction(q))return auctionLabel(q);
 return type!=='simple'&&Object.hasOwn(questionTypes,type)?questionTypes[type]:'';
}
function cellTitle(q){
 const label=specialLabel(q);
 return (label?label+' · ':'')+(q.steps.find(st=>st.type==='text')?.value||'Новый вопрос');
}
function board(){const r=activeRound(),q=activeQuestion(),bad=new Set(issues(pack,media).map(x=>x.question));if(r?.type==='final')return finalBoard(r,q,bad);return `<section class="studio-board-pane" aria-labelledby="board-title"><div class="studio-pane-heading"><div><h2 id="board-title">Игровое поле</h2><p>Выберите вопрос, чтобы собрать его сценарий.</p></div></div><div class="studio-board-scroll" data-round="${r?.id||''}"><div class="studio-board">${r?.themes.map(t=>`<div class="studio-board-row" data-theme-id="${t.id}">${btn('theme-settings',`<span title="${e(t.name)}">${e(t.name)}</span><i class="studio-theme-edit" aria-hidden="true">${icon('edit')}</i>`,'studio-theme-name',`data-id="${t.id}" aria-label="Настройки темы ${e(t.name)}" aria-haspopup="dialog"`)}<div class="studio-price-row">${t.questions.map(qq=>`<button type="button" class="studio-question-cell ${isAuction(qq)?'studio-question-auction':questionType(qq)==='bagcat'?'studio-question-cat':questionType(qq)==='forAll'?'studio-question-all':questionType(qq)==='noRisk'?'studio-question-no-risk':''} ${!bad.has(qq.id)?'complete':''}" data-action="board-question" data-theme="${t.id}" data-id="${qq.id}" ${qq.id===q?.id?'aria-current="true"':''} aria-label="${e(t.name)}, ${specialLabel(qq).toLowerCase()||'вопрос'} за ${qq.price}" title="${e(cellTitle(qq))}"><span>${r.type==='final'?'?':qq.price}</span>${isAuction(qq)?`<b class="studio-question-kind" aria-hidden="true">${icon('auction')}</b>`:questionType(qq)==='bagcat'?'<b class="studio-question-kind" aria-hidden="true">?</b>':questionType(qq)==='forAll'?`<b class="studio-question-kind" aria-hidden="true">${icon('group')}</b>`:questionType(qq)==='noRisk'?`<b class="studio-question-kind" aria-hidden="true">${icon('heart')}</b>`:''}<i aria-hidden="true"></i></button>`).join('')}${btn('board-add-question','+','studio-add-cell',`data-id="${t.id}" aria-label="Добавить вопрос в тему ${e(t.name)}"`)}</div></div>`).join('')||'<div class="studio-board-empty">Добавьте первую тему — здесь появятся ваши вопросы.</div>'}${btn('add-theme','+','studio-add-cell studio-add-theme','aria-label="Добавить тему" title="Добавить тему"')}</div></div><div class="studio-board-bottom"><div class="studio-board-legend"><span><i></i> В работе</span><span><i class="ready"></i> Готов</span></div></div></section>`;}
function finalBoard(r,q,bad){return `<section class="studio-board-pane" aria-labelledby="board-title"><div class="studio-pane-heading"><div><h2 id="board-title">Темы финала</h2><p>По одному вопросу в теме. Игроки исключают темы, пока не останется одна.</p></div></div><div class="studio-board-scroll" data-round="${r.id}"><div class="studio-board studio-final-board">${r.themes.map(t=>`<div class="studio-final-theme" data-theme-id="${t.id}"><div class="studio-final-questions">${t.questions.map((qq,i)=>btn('board-question',`<span>${e(t.name)}</span><small>${t.questions.length>1?`Вопрос ${i+1} · оставьте один в теме`:'Финальный вопрос'}</small><i aria-hidden="true"></i>`,`studio-question-cell studio-final-question ${!bad.has(qq.id)?'complete':''}`,`data-theme="${t.id}" data-id="${qq.id}" ${qq.id===q?.id?'aria-current="true"':''} aria-label="${e(t.name)}, финальный вопрос${t.questions.length>1?' '+(i+1):''}"`)).join('')||btn('board-add-question',`<span>${e(t.name)}</span><small>+ Добавить единственный вопрос</small>`,'studio-question-cell studio-final-question',`data-id="${t.id}"`)}</div></div>`).join('')||'<div class="studio-board-empty">Добавьте тему — в ней появится один финальный вопрос.</div>'}${btn('add-theme','+ Добавить тему','studio-add-cell studio-add-theme','aria-label="Добавить тему"')}</div></div><div class="studio-board-bottom"><div class="studio-board-legend"><span><i></i> В работе</span><span><i class="ready"></i> Готов</span></div></div></section>`;}
function questionHeadingHTML(t,q,bad){
 const final=activeRound()?.type==='final';
 const title=final?`<span class="studio-final-title-field"><span class="studio-final-title-measure" aria-hidden="true">${e(t.name||'Название темы')}</span><input id="final-theme-title" class="studio-final-theme-title" data-theme-field="name" data-theme-id="${t.id}" aria-label="Название темы финала" placeholder="Название темы" value="${e(t.name)}" maxlength="150"></span>`:`<span class="studio-question-price-heading">Вопрос за ${btn('question-settings',e(q.price),'studio-question-price-button',`aria-label="${activeRound()?.type==='interlude'?'Изменить стоимость всех вопросов интерлюдии':'Изменить стоимость вопроса'}: ${q.price}" aria-haspopup="dialog" title="${activeRound()?.type==='interlude'?'Стоимость всех вопросов интерлюдии':'Изменить стоимость'}"`)}</span>`;
 return `<p class="studio-question-theme">${final?'Финальный вопрос':e(t.name)}</p><h1 id="question-title">${title}${btn('question-readiness',bad?'В работе':'Готово',`question-status ${bad?'draft':''}`,'aria-haspopup="dialog" title="Что нужно для готовности вопроса"')}</h1>`;
}
function saveFinalThemeName(input){
 const r=activeRound(),t=activeTheme();
 if(r?.type!=='final'||!t||input.dataset.themeId!==t.id||t.name===input.value)return;
 if(!focused){snapshot();focused=true;}
 t.name=input.value;
 const measure=input.parentElement?.querySelector('.studio-final-title-measure');if(measure)measure.textContent=t.name||input.placeholder;
 const row=$(`.studio-final-theme[data-theme-id="${t.id}"]`);
 if(row)for(const [index,button] of [...row.querySelectorAll('.studio-final-question')].entries()){
  button.querySelector('span').textContent=t.name;
  button.setAttribute('aria-label',`${t.name}, финальный вопрос${t.questions.length>1?' '+(index+1):''}`);
 }
 changed(false);syncQuestionState();
}
function pointSummary(q){
 return pointAnswerError(q)||'Точка на изображении';
}
function pointAnswerHTML(q){
 const image=pointImage(q),src=image&&url(image.mediaId),radius=pointRadius(q);
 const percent=Number((radius*100).toFixed(4));
 const instruction=!image?'Добавьте изображение последним шагом перед ответом игроков.':!src?'Выберите файл для последнего изображения.':'Нажмите на изображение, чтобы отметить правильную точку. Зелёная область показывает, какие ответы засчитает игра.';
 const action=!image?btn('add-step','Добавить изображение','secondary','data-type="image" data-section="before"'):btn('edit-step','Выбрать изображение','secondary',`data-id="${image.id}"`);
 return `<div class="studio-answer-heading"><div class="studio-answer-copy"><h2 id="correct-answer-title">Правильная точка</h2><p>${instruction}</p></div></div>
 <div class="studio-point-editor">${src?`
  <button type="button" class="studio-point-map" aria-label="Указать точку на изображении" aria-describedby="point-position" data-point-map>
   <img src="${src}" alt="${e(image.filename)}" draggable="false">
   ${pointMarker(image.point,radius)}
  </button>
  <div class="studio-point-controls"><label for="point-radius">Радиус</label>
   <input id="point-radius" type="range" min="2" max="${Math.max(50,Math.ceil(percent))}" step="0.5" value="${percent}" aria-valuetext="${percent}% высоты изображения">
   <output for="point-radius">${percent}%</output>
  </div>
  <p class="studio-point-position" role="status" id="point-position" ${image.point?'hidden':''}>Для выбора с клавиатуры используйте стрелки.</p>`:action}</div>`;
}
function syncPoint(q){
 const map=$('[data-point-map]'),image=pointImage(q);
 if(!map||!image)return;
 map.querySelector('.studio-point-zone')?.remove();
 map.insertAdjacentHTML('beforeend',pointMarker(image.point,pointRadius(q)));
 $('#point-position').hidden=Boolean(image.point);
}
function placePoint(event){
 const map=event.target.closest?.('[data-point-map]');if(!map)return;
 const q=activeQuestion(),image=pointImage(q),img=map.querySelector('img');
 if(q.answerType!=='point'||!image||!img.naturalWidth||!img.naturalHeight)return;
 const rect=img.getBoundingClientRect();
 let {x,y}=image.point||{x:.5,y:.5};
 if(event.type==='keydown'){
  const amount=event.shiftKey ? .05 : .005;
  if(event.key==='ArrowLeft')x-=amount;
  else if(event.key==='ArrowRight')x+=amount;
  else if(event.key==='ArrowUp')y-=amount;
  else if(event.key==='ArrowDown')y+=amount;
  else return;
  event.preventDefault();
 }else if(event.detail){
  x=(event.clientX-rect.left)/rect.width;
  y=(event.clientY-rect.top)/rect.height;
 }else if(image.point)return;
 const next=pointAt(x,y,img.naturalWidth,img.naturalHeight);
 if(image.point&&image.point.x===next.x&&image.point.y===next.y&&image.point.ratio===next.ratio)return;
 if(!event.repeat)snapshot();
 image.point=next;
 focused=false;syncPoint(q);changed(false);syncQuestionState();
}
function answerPrompt(q){
 return q.options?'Укажите правильный вариант ниже':'Заполните поле «Правильный ответ» ниже';
}
function formatHTML(q){
 if(q.type==='secretNoQuestion')return '';
 const format=answerFormat(q);
 return `<section class="studio-format"><h2 class="studio-type-label">Формат ответа</h2><div class="studio-binary-switch studio-format-switch studio-reveal-mode" data-mode="${format}" role="group" aria-label="Формат ответа"><span class="studio-binary-thumb" aria-hidden="true"></span>${[['text','Свой ответ'],['select','Выбор из вариантов'],['number','Числовой ответ'],['point','Указание точки']].map(([mode,label])=>btn('answer-format',label,'studio-binary-option',`data-type="${mode}" aria-pressed="${format===mode}"`)).join('')}</div></section>`;
}
function numericAnswerHint(q){
 const range=numericAnswerRange(q);
 if(!range)return numericAnswerError(q);
 const [min,max]=range;
 return min===max?`Принимается только число ${min}`:`Принимаются ответы от ${min} до ${max} включительно`;
}
function numericAnswerHTML(q){
 const invalid=Boolean(numericAnswerError(q));
 return `<div class="studio-answer-heading"><div class="studio-answer-copy"><h2 id="correct-answer-title">Правильный ответ</h2><p>Игроки вводят целое число.</p></div></div>
 <div class="studio-numeric-fields">
  <label for="numeric-answer">Число<input id="numeric-answer" type="text" inputmode="numeric" data-field="answer" value="${e(q.answer)}" placeholder="0" aria-invalid="${!isAnswerInteger(q.answer)}" aria-describedby="numeric-answer-hint"></label>
  <label for="answer-deviation">Погрешность (±)<input id="answer-deviation" type="text" inputmode="numeric" data-field="answerDeviation" value="${e(q.answerDeviation??'')}" placeholder="0" aria-invalid="${!isAnswerInteger(q.answerDeviation,0)}" aria-describedby="numeric-answer-hint"></label>
 </div>
 <p id="numeric-answer-hint" class="studio-numeric-hint" data-invalid="${invalid}" aria-live="polite">${e(numericAnswerHint(q))}</p>`;
}
function syncNumericAnswer(q){
 const hint=$('#numeric-answer-hint');
 if(!hint)return;
 hint.textContent=numericAnswerHint(q);
 hint.dataset.invalid=String(Boolean(numericAnswerError(q)));
 $('#numeric-answer').setAttribute('aria-invalid',String(!isAnswerInteger(q.answer)));
 $('#answer-deviation').setAttribute('aria-invalid',String(!isAnswerInteger(q.answerDeviation,0)));
}
function answerCardHTML(q){
 return `<section data-reveal-body class="studio-answer" aria-labelledby="correct-answer-title">${q.answerType==='point'?pointAnswerHTML(q):q.options?optionsHTML(q):answerFormat(q)==='number'?numericAnswerHTML(q):`<div class="studio-answer-heading"><div class="studio-answer-copy"><h2 id="correct-answer-title"><label for="correct-answer">Правильный ответ</label></h2><p id="correct-answer-hint">${q.type==='secretNoQuestion'?'Из пака, не используется в игре':'До ответа видит только ведущий'}</p></div></div><textarea rows="1" id="correct-answer" class="studio-free-answer" aria-describedby="correct-answer-hint" data-field="answer" placeholder="Что должны назвать игроки?">${e(q.answer)}</textarea>`}${answerExtraHTML(q)}</section>`;
}
function syncOptionDuplicates(options,rows){
 const duplicates=duplicateOptionIndices(options);
 for(const field of rows.querySelectorAll('[data-option]')){
  const invalid=String(duplicates.has(Number(field.dataset.option)));
  if(field.getAttribute('aria-invalid')!==invalid)field.setAttribute('aria-invalid',invalid);
 }
}
function optionRowsHTML(q){
 const duplicates=duplicateOptionIndices(q.options),invalid=invalidOptionLabels(q.options);
 const custom=optionMode(q)==='custom',selected=selectedOptionIndex(q);
 return q.options.map(({text,label},i)=>`<div class="studio-option${custom?' is-custom':''}">
  <label title="Отметить правильный ответ">
   <input type="radio" name="correct-option" value="${i}" aria-label="Верный вариант ${custom?i+1:e(label)}" ${i===selected?'checked':''}>
   <span aria-hidden="true">${custom?'':e(label)}</span>
  </label>
  ${custom?`<input type="text" class="studio-option-key" data-option-key="${i}" aria-label="Метка варианта ${i+1}" placeholder="Метка" aria-invalid="${invalid.has(i)}" value="${e(label)}">`:''}
  <div class="studio-option-field"><textarea rows="1" data-option="${i}" aria-invalid="${duplicates.has(i)}" aria-errormessage="option-repeat-${i}" aria-label="Вариант ${custom?i+1:e(label)}" placeholder="Вариант ${i+1}">${e(text)}</textarea>
   <span class="studio-option-repeat" id="option-repeat-${i}">Повтор</span></div>
  ${btn('remove-option','×','icon-button',`data-index="${i}" aria-label="Удалить вариант ${custom?i+1:e(label)}" title="Удалить вариант" ${q.options.length<=2?'disabled':''}`)}
 </div>`).join('');
}
const optionModes={letters:'Буквы',numbers:'Цифры',custom:'Своё'};
function optionsHTML(q){
 const mode=optionMode(q);
 return `<div class="studio-answer-heading"><div class="studio-answer-copy">
 <h2 id="correct-answer-title">Варианты ответа</h2>
 <p>Нажмите кнопку слева от правильного ответа.</p></div></div>
 <div class="studio-option-settings"><span>Метки</span>
 <div class="studio-binary-switch studio-key-switch" role="group" aria-label="Метки вариантов" data-mode="${mode}">
 <span class="studio-binary-thumb" aria-hidden="true"></span>
 ${Object.entries(optionModes).map(([key,title])=>btn('option-mode',title,'studio-binary-option',`data-mode="${key}" aria-pressed="${key===mode}"`)).join('')}
 </div></div>
 <fieldset class="studio-options" aria-label="Выберите правильный вариант">${optionRowsHTML(q)}</fieldset>
 <div class="studio-option-footer">
 ${btn('add-option','<span aria-hidden="true">+</span> Добавить вариант','studio-option-add')}
 <p data-option-error aria-live="polite">${e(optionError(q))}</p></div>
 ${q.alternatives||q.wrong?'<p class="studio-option-note">Другие формулировки останутся в черновике. В пак войдут только эти варианты.</p>':''}`;
}
function changeFormat(format){
 const q=activeQuestion(),panel=$('[data-answer-panel]'),control=$('.studio-format-switch');
 if(!q||!panel||!control)return;
 if(answerFormat(q)!==format){
  snapshot();setAnswerFormat(q,format);focused=false;
  control.dataset.mode=format;
  for(const button of control.querySelectorAll('[data-type]')){
   button.setAttribute('aria-pressed',String(button.dataset.type===format));
  }
  revealMotion.run(panel,()=>{
   panel.innerHTML=answerCardHTML(q);
   const field=panel.querySelector('#correct-answer');
   if(field){
    field.style.transition='none';fitText(field);
    field.getBoundingClientRect();
    field.style.removeProperty('transition');
   }
  });
  changed(false);syncQuestionState();
 }
 control.querySelector('[aria-pressed="true"]')?.focus({preventScroll:true});
}
function changeOptionMode(button){
 const q=activeQuestion(),mode=button.dataset.mode;
 if(!q?.options||mode===optionMode(q))return;
 snapshot();focused=false;
 setOptionMode(q,mode);
 const control=button.closest('.studio-key-switch');
 control.dataset.mode=mode;
 for(const b of control.querySelectorAll('button'))b.setAttribute('aria-pressed',String(b===button));
 $('.studio-options').innerHTML=optionRowsHTML(q);
 $('[data-option-error]').textContent=optionError(q);
 changed(false);syncQuestionState();
}
function editOptions(action,index){
 const q=activeQuestion();if(!q?.options)return;
 const list=q.options,selected=selectedOptionIndex(q);
 if(action!=='add'&&!list[index])return;
 if(action==='remove'&&list.length<=2)return;
 if(action==='choose'&&selected===index)return;
 snapshot();focused=false;
 q.labelMode=optionMode(q);
 if(action==='add'){
  index=list.length;
  list.push({label:'',text:''});
  selectOption(q,selected);
 }else if(action==='remove'){
  list.splice(index,1);
  selectOption(q,index===selected?-1:selected-Number(index<selected));
  index=Math.min(index,list.length-1);
 }else selectOption(q,index);
 if(action!=='choose')orderOptionLabels(q);
 const rows=$('.studio-options');
 if(action!=='choose'&&rows){
  rows.innerHTML=optionRowsHTML(q);
  const target=action==='add'&&q.labelMode==='custom'?'data-option-key':'data-option';
  rows.querySelector(`[${target}="${index}"]`)?.focus();
 }
 $('[data-option-error]').textContent=optionError(q);
 changed(false);syncQuestionState();
}
function editor(){const t=activeTheme(),q=activeQuestion();if(!q)return `<section class="studio-question-pane studio-empty"><span>✦</span><h2>С чего начнём?</h2><p>Добавьте тему или выберите вопрос на поле слева.</p>${btn(t?'add-question':activeRound()?'add-theme':'add-round','+ Добавить '+(t?'вопрос':activeRound()?'тему':'раунд'),'primary')}</section>`;const bad=issues(pack,media).some(x=>x.question===q.id);return `<section class="studio-question-pane" aria-labelledby="question-title"><div class="studio-question-heading ${activeRound()?.type==='final'?'studio-final-question-heading':''}"><div>${questionHeadingHTML(t,q,bad)}</div><div class="studio-question-actions">${btn('preview','▷ Смотреть','secondary','title="Предпросмотр вопроса"')}${btn('delete-question',icon('trash'),'icon-button studio-delete-question',activeRound()?.type==='final'&&t.questions.length===1?'aria-label="Удалить тему с вопросом" title="Удалить тему с вопросом"':'aria-label="Удалить вопрос" title="Удалить вопрос"')}</div></div><div class="question-layout"><div class="studio-question-content" data-question="${q.id}">${scenarioHTML(q)}</div><aside class="question-inspector" aria-label="Ответ и правила"><div class="studio-answer-panel" data-answer-panel>${answerCardHTML(q)}</div>${questionTypeHTML(q)}${formatHTML(q)}</aside></div></section>`;}
const answerListTitles={alternatives:'Другие верные формулировки',wrong:'Неверные ответы'};
function answerListHTML(q,field){const entries=questionAnswerEntries(q,field),title=answerListTitles[field];
 return `<section class="studio-answer-list" data-answer-list="${field}" aria-label="${title}"><ul role="list"><li class="studio-answer-list-heading" role="presentation">${title}:</li>${entries.map((text,i)=>`<li>${btn('answer-entry-edit',e(text),'studio-answer-entry',`data-answer-field="${field}" data-index="${i}" aria-label="Изменить ответ: ${e(text)}" title="${e(text)} — изменить"`)}</li>`).join('')}<li class="studio-answer-add-slot" role="presentation">${btn('answer-entry-add','+','studio-answer-list-add',`data-answer-field="${field}" aria-label="Добавить: ${title.toLowerCase()}" title="Добавить ответ"`)}</li></ul></section>`;
}

function updateAnswerList(q,field,{index,after,remove}){
 const card=$('.studio-answer'),list=card?.querySelector(`[data-answer-list="${field}"]`);if(!card||!list)return;
 const inserted=index===null&&!remove?(after===null?questionAnswerEntries(q,field).length-1:after+1):null;
 const items=phase=>{
  const result=new Map();
  for(const group of card.querySelectorAll('[data-answer-list]'))for(const li of group.querySelectorAll('li')){
   const entry=li.querySelector('[data-action="answer-entry-edit"]');let key;
   if(entry){let i=Number(entry.dataset.index);if(phase==='after'&&group.dataset.answerList===field){if(remove&&i>=index)i++;else if(inserted!==null){if(i===inserted){result.set(`${field}:new`,li);continue;}if(i>inserted)i--;}}key=`entry:${i}`;}
   else key=li.classList.contains('studio-answer-add-slot')?'add':'heading';
   result.set(`${group.dataset.answerList}:${key}`,li);
  }
  for(const label of card.querySelectorAll('.studio-extra-fields>label'))result.set(`field:${label.querySelector('[data-field]').dataset.field}`,label);
  return result;
 };
 answerListMotion.run(card,items,()=>{const template=document.createElement('div');template.innerHTML=answerListHTML(q,field);list.replaceWith(template.firstElementChild);});
}

function answerExtraHTML(q){const open=answerExtraOwner===q.id?answerExtraOpen:Boolean(q.alternatives||q.wrong||q.comment||q.source);
 return `<div class="studio-extra ${open?'is-open':''}">${btn('toggle-answer-extra',`<span>${answerFormat(q)!=='text'?'Заметки':'Варианты ответа и заметки'}</span><span class="studio-extra-chevron" aria-hidden="true">⌄</span>`,'studio-extra-toggle',`aria-expanded="${open}" aria-controls="answer-extra-content"`)}<div class="studio-extra-reveal" id="answer-extra-content" aria-hidden="${!open}" ${open?'':'inert'}><div class="studio-extra-clip"><div class="studio-extra-fields">${answerFormat(q)!=='text'?'':answerListHTML(q,'alternatives')+answerListHTML(q,'wrong')}<label>Комментарий ведущему<textarea data-field="comment" placeholder="Уточнения и пояснения">${e(q.comment)}</textarea></label><label>Источник<input data-field="source" value="${e(q.source)}" placeholder="Ссылка или название источника"></label></div></div></div></div>`;
}
function toggleAnswerExtra(button){
 const block=button.closest('.studio-extra'),open=!block.classList.contains('is-open');answerExtraOwner=activeQuestion().id;answerExtraOpen=open;
 block.classList.toggle('is-open',open);button.setAttribute('aria-expanded',String(open));const reveal=block.querySelector('.studio-extra-reveal');reveal.inert=!open;reveal.setAttribute('aria-hidden',String(!open));
}
function answerEntryPopup(anchor,edit=false){
 const q=activeQuestion(),field=anchor.dataset.answerField;if(!q||!Object.hasOwn(answerListTitles,field))return;
 const entries=questionAnswerEntries(q,field),index=edit?Number(anchor.dataset.index):null,after=anchor.hasAttribute('data-after')?Number(anchor.dataset.after):null;
 if(edit&&(!Number.isInteger(index)||index<0||index>=entries.length))return;
 dialog(edit?'Изменить ответ':field==='alternatives'?'Добавить верную формулировку':'Добавить неверный ответ',`<form id="answer-entry-form" class="studio-answer-entry-form" data-question="${q.id}" data-answer-field="${field}" ${index===null?'':`data-index="${index}"`} ${after===null?'':`data-after="${after}"`}><label for="answer-entry-input">${field==='alternatives'?'Верная формулировка':'Неверный ответ'}</label><textarea id="answer-entry-input" name="text" placeholder="Введите ответ" required autocomplete="off">${e(edit?entries[index]:'')}</textarea><div class="dialog-footer">${edit?btn('answer-entry-delete',icon('trash')+' Удалить','studio-answer-entry-delete'):''}${btn('save-answer-entry',edit?'Сохранить':'Добавить','primary','type="submit"')}</div></form>`,'',anchor);
 const form=$('#answer-entry-form');form.elements.text.value=edit?entries[index]:'';form.dataset.original=JSON.stringify(questionAnswerEntries(q,field));$('#dialog').classList.add('studio-answer-entry-dialog');positionSettings();
 // This window opens specifically for text input; the close button never receives initial focus.
 form.elements.text.focus({preventScroll:true});
}
async function saveAnswerEntry(form,remove=false){
 if(panelMotion.isClosing($('#dialog')))return;
 const q=activeQuestion(),field=form.dataset.answerField;if(!q||q.id!==form.dataset.question||!Object.hasOwn(answerListTitles,field))return;
 if(JSON.stringify(questionAnswerEntries(q,field))!==form.dataset.original){toast('Список изменился. Откройте ответ заново.');return;}
 const index=form.hasAttribute('data-index')?Number(form.dataset.index):null,after=form.hasAttribute('data-after')?Number(form.dataset.after):null;
 let next;try{next=questionAnswerEdit(q,field,{text:form.elements.text.value,index,after,remove});}catch(err){form.elements.text.setCustomValidity(err.message);form.elements.text.reportValidity();return;}
 const modified=JSON.stringify(next)!==form.dataset.original;if(modified){snapshot();setQuestionAnswerEntries(q,field,next);focused=false;changed(false);}
 await closeDialog();if(screen!=='editor'||activeQuestion()!==q)return;
 if(modified)updateAnswerList(q,field,{index,after,remove});
 const list=$(`[data-answer-list="${field}"]`),newIndex=remove?null:index??(after===null?next.length-1:after+1);
 const target=newIndex===null?list?.querySelector('.studio-answer-list-add'):list?.querySelector(`[data-action="answer-entry-edit"][data-index="${newIndex}"]`);target?.focus({preventScroll:true});

}

function questionReadinessPopup(anchor){
 const q=activeQuestion(),r=activeRound();if(!q)return;
 const checks=questionChecklist(q,r,media),missing=checks.filter(check=>!check.passed).length;
 dialog('Готовность вопроса',`<ul class="studio-readiness-list">${checks.map(check=>`<li class="${check.passed?'is-complete':'is-missing'}">${check.passed?`<span class="studio-readiness-mark" aria-hidden="true">✓</span><span>${e(check.label)}</span>`:btn('fix-readiness',`<span class="studio-readiness-mark" aria-hidden="true">○</span><span>${e(check.label)}</span>`,'studio-readiness-fix',`data-target="${check.target}" data-step="${check.stepId||''}" data-field="${check.field||''}"`)}</li>`).join('')}</ul><p class="studio-readiness-note">${missing?'Нажмите на пункт, чтобы заполнить.':'Все необходимые поля заполнены.'}</p>`,'',anchor);
 $('#dialog').dataset.question=q.id;$('#dialog').classList.add('studio-readiness-dialog');positionSettings();
}
async function fixReadiness(button){
 const q=activeQuestion(),owner=q?.id;if(!q||$('#dialog').dataset.question!==owner)return;
 const target=button.dataset.target,id=button.dataset.step,field=button.dataset.field;
 await closeDialog();if(activeQuestion()?.id!==owner||screen!=='editor')return;
 if(target==='type'){if(questionType(q)==='bagcat')catSettingsDialog();else questionTypePicker($('#question-type'));return;}
 if(target==='reveal'){const control=$('[data-action="reveal-mode"][data-mode="standard"]');control?.scrollIntoView({block:'nearest'});control?.focus({preventScroll:true});return;}
 if(target==='answer'){const input=$('.studio-point-editor button')||$('.studio-numeric-fields [aria-invalid=true]')||$('.studio-option textarea, #correct-answer, #numeric-answer');input?.scrollIntoView({block:'nearest'});input?.focus({preventScroll:true});return;}
 let st=q.steps.find(st=>st.id===id);
 if(target==='content'){
  const before=scenarioParts(q.steps).before;st=before.find(st=>st.type==='text'&&!st.value.trim()||['image','audio','video'].includes(st.type)&&!media.has(st.mediaId));
  if(!st){st=step('text');snapshot();q.steps=insertScenarioStep(q.steps,st,'before');changed();}
 }
 if(!st)return;
 $(`.studio-step[data-step="${st.id}"]`)?.scrollIntoView({block:'nearest'});openStepEditor(st.id);
 if(field==='duration'){
  const options=stepWindow.querySelector('.studio-step-options');if(options)setStepOptions(options,true);
  const control=stepWindow.querySelector('[data-duration-toggle]');control?.focus({preventScroll:true});
 }else stepWindow.querySelector(st.type==='text'?'textarea':'.studio-upload')?.focus({preventScroll:true});
}

const questionTypeChoices=[['simple','Обычный вопрос',icon('grid')],['forAll','Отвечают все',icon('group')],['stake','Вопрос-аукцион',icon('auction')],['bagcat','Кот в мешке','?'],['noRisk','Без риска',icon('heart')]];
function questionTypeHTML(q){if(activeRound()?.type==='final')return `<section class="studio-final-rules"><strong>Скрытые ставки</strong><p>Все финалисты делают свою ставку и дают ответ. Стоимость определяется ставкой каждого игрока.</p>${questionType(q)!=='simple'?btn('use-final-rules','Применить правила финала','secondary'):''}</section>`;
 const type=questionType(q),choice=type==='secretNoQuestion'?[type,questionTypes[type],'?']:questionTypeChoices.find(c=>c[0]===(isAuction(q)?'stake':type))||questionTypeChoices[0];
 return `<section class="studio-question-type" aria-labelledby="question-type-title"><h2 class="studio-type-label" id="question-type-title">Тип вопроса</h2><div class="studio-type-rows"><div class="studio-type-row">${btn('question-type-picker',`<span class="studio-round-choice-symbol" aria-hidden="true">${choice[2]}</span><span>${choice[1]}</span>`,'studio-round-choice studio-type-trigger',`id="question-type" aria-label="Тип вопроса: ${choice[1]}" aria-haspopup="dialog"`)}<p id="question-type-help">${isAuction(q)?'Игроки делают ставки. За верный ответ ставка прибавляется, за неверный — вычитается.':type==='forAll'?'Все игроки отвечают одновременно, без кнопки и ставок.':['bagcat','secretNoQuestion'].includes(type)?catHelp(q):type==='noRisk'?`Отвечает выбравший вопрос. За верный ответ — ${q.price*2}, за ошибку — без потери очков.`:'Отвечает первый нажавший кнопку. После ошибки могут отвечать другие игроки.'}</p></div>${type==='forAll'?allModeHTML(q):isAuction(q)?`<section class="studio-mode-panel"><header><div class="studio-auction-switch studio-binary-switch" data-second="${questionType(q)==='stakeAll'}" role="group" aria-label="Режим аукциона"><span class="studio-binary-thumb" aria-hidden="true"></span>${[['stake','Открытые торги'],['stakeAll','Скрытые ставки']].map(([mode,label])=>btn('select-auction-mode',label,'studio-binary-option',`data-type="${mode}" aria-pressed="${questionType(q)===mode}"`)).join('')}</div></header><dl class="studio-mode-summary"><div><dt>Как проходит</dt><dd>${auctionHelp(q)}</dd></div></dl></section>`:['bagcat','secretNoQuestion'].includes(type)?`<section class="studio-mode-panel"><header>${btn('cat-settings','Настроить кота','secondary','aria-haspopup="dialog" aria-controls="step-editor" aria-expanded="false"')}</header><dl class="studio-mode-summary" data-cat-summary>${catSummary(q)}</dl></section>`:''}</div></section>`;
}
function focusMode(selector,type,second){
  const control=$(selector),thumb=control?.querySelector('.studio-binary-thumb');
  if(thumb&&!matchMedia('(prefers-reduced-motion: reduce)').matches)thumb.animate([{transform:!second?'translateX(100%)':'translateX(0)'},{transform:second?'translateX(100%)':'translateX(0)'}],{duration:250,easing:'cubic-bezier(.2,.8,.2,1)'});
  control?.querySelector(`[data-type="${type}"]`)?.focus({preventScroll:true});
}
function allModeHTML(q){
 const race=q.completionMode==='firstCorrect';
 return `<section class="studio-mode-panel"><header><div class="studio-all-switch studio-binary-switch" data-second="${race}" role="group" aria-label="Какие ответы учитывать"><span class="studio-binary-thumb" aria-hidden="true"></span>${[['all','Все ответы'],['firstCorrect','Первый верный']].map(([mode,label])=>btn('select-all-mode',label,'studio-binary-option',`data-type="${mode}" aria-pressed="${race===(mode==='firstCorrect')}"`)).join('')}</div></header><dl class="studio-mode-summary"><div><dt>Как проходит</dt><dd>${race?'Первый верный ответ завершает вопрос. Очки получает только победитель.':'Каждому за верный ответ прибавляют стоимость вопроса, за ошибку её вычитают.'}</dd></div></dl></section>`;
}
function auctionHelp(q){return questionType(q)==='stakeAll'?'Все допущенные игроки делают ставку и дают ответ. Допуск определяется правилами SIGame.':`Отвечает только победитель торгов. Номинальная стоимость — ${q.price}.`;}
function catHelp(q){if(q.type==='secretNoQuestion')return 'Получатель получает очки без ответа.';return catSettings(q).showBeforeTransfer?'Тема и стоимость известны до передачи вопроса. Отвечает только получатель кота.':'Выбравший вопрос передаёт его игроку. Затем раскрывается тема, выбирается стоимость и отвечает только получатель кота.';}
function catSummary(q){
 const c=catSettings(q),p=c.price,price=p.maximum===0?'Минимум или максимум раунда':p.minimum===p.maximum?String(p.minimum):`${p.minimum}–${p.maximum}${p.step?' · шаг '+p.step:''}`;
 return [['Тема',c.theme||activeTheme()?.name],['Стоимость',price],['Передача',c.selectionMode==='any'?'Любому, включая себя':'Только другому игроку'],['Раскрытие',c.showBeforeTransfer?'До передачи':'После передачи']].map(([label,value])=>`<div><dt>${label}</dt><dd>${e(value)}</dd></div>`).join('');
}
function catChoiceButtons(name,current,choices){return `<div class="studio-round-choices studio-cat-choices" role="group" aria-label="${name==='selectionMode'?'Кому можно отдать вопрос':'Стоимость кота'}">${choices.map(([value,label,symbol])=>btn('cat-choice',`<span class="studio-round-choice-symbol" aria-hidden="true">${symbol}</span><span>${label}</span>`,'studio-round-choice',`data-field-name="${name}" data-value="${value}" aria-pressed="${current===value}"`)).join('')}</div>`;}
function catSettingsBody(q){
 const c=catSettings(q),p=c.price,mode=p.maximum===0?'round':p.minimum===p.maximum?'fixed':'range';
 const field=numberField;
 const symbol=(paths,viewBox='0 0 24 24')=>`<svg viewBox="${viewBox}" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${paths}</svg>`;
 return `<form id="cat-settings-form" class="settings-form" novalidate data-question="${q.id}" data-round="${activeRound().id}"><div class="studio-step-body"><label>Тема кота<input name="theme" value="${e(c.theme)}" placeholder="${e(activeTheme().name)}"></label><p class="dialog-description">Пустое поле — тема с игрового поля.</p><label class="studio-cat-reveal-toggle"><input type="checkbox" name="showBeforeTransfer" ${c.showBeforeTransfer?'checked':''}><span>Показывать тему и стоимость до передачи</span></label><fieldset class="studio-cat-choice-field"><legend>Кому можно отдать вопрос</legend><input type="hidden" name="selectionMode" value="${c.selectionMode}">${catChoiceButtons('selectionMode',c.selectionMode,[['exceptCurrent','Другому игроку',symbol('<circle cx="5" cy="6" r="3"/><path d="M1 21v-5a4 4 0 0 1 8 0v5"/><circle cx="31" cy="6" r="3"/><path d="M27 21v-5a4 4 0 0 1 8 0v5M13 12h10m-3-3 3 3-3 3"/>','0 0 36 24')],['any','Можно себе',symbol('<circle cx="16" cy="12" r="3"/><path d="M10 24v-2a6 6 0 0 1 12 0v2M7 6a13 13 0 1 1-3 17M4 28v-5h5"/>','0 0 32 32')]])}</fieldset><fieldset class="studio-cat-choice-field"><legend>Стоимость кота</legend><input type="hidden" name="priceMode" value="${mode}">${catChoiceButtons('priceMode',mode,[['round','По раунду',symbol('<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 10h18M9 10v10m6-10v10"/>')],['fixed','Фиксированная',symbol('<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="12" cy="12" r="3"/><path d="M6 12h.01M18 12h.01"/>')],['range','Диапазон',symbol('<path d="M4 7h16M4 17h16"/><circle cx="8" cy="7" r="3" fill="white"/><circle cx="16" cy="17" r="3" fill="white"/>')]])}</fieldset><p class="dialog-description" data-cat-price-hint></p><div data-cat-prices><div data-cat-fixed>${field('Стоимость','fixed',p.maximum||q.price||100)}</div><div data-cat-range class="form-row">${field('От','minimum',mode==='range'?p.minimum:100)}${field('До','maximum',p.maximum||500)}${field('Шаг (0 — любой)','step',p.step)}</div></div><p class="dialog-description" role="alert" id="cat-settings-error"></p></div><div class="studio-step-window-footer"><span>Изменения сохраняются автоматически</span>${btn('close-step-editor','Готово','secondary')}</div></form>`;
}
function catSettingsDialog(){
 const q=activeQuestion();if(!q||!['bagcat','secretNoQuestion'].includes(questionType(q))||activeRound()?.type==='final')return;
 if(stepWindow.open)closeStepEditor(true);
 stepPanelMode='cat';stepOwner=q.id;focused=false;stepWindow.inert=false;stepWindow.replaceChildren();paintStepEditor();
 stepWindow.show();positionStepEditor();markEditedStep();const text=stepWindow.querySelector('textarea');(text||stepWindow.querySelector('h2')).focus({preventScroll:true});if(text){fitText(text);text.setSelectionRange(0,0);}panelMotion.open(stepWindow);
}
function selectCatChoice(button){
 const form=button.closest('#cat-settings-form');if(!form)return;
 const name=button.dataset.fieldName;if(form.elements[name].value===button.dataset.value)return;
 const update=()=>{form.elements[name].value=button.dataset.value;
 for(const choice of form.querySelectorAll(`[data-field-name="${name}"]`))choice.setAttribute('aria-pressed',String(choice===button));
 syncCatPriceFields();focused=false;saveCatSettings(form,name);focused=false;};
 if(name==='priceMode')animateCatLayout(update);else update();positionStepEditor();
}
let catLayoutMotion=null;
function stopCatLayoutMotion(){
 const state=catLayoutMotion;if(!state)return;catLayoutMotion=null;
 for(const motion of state.motions)motion.cancel();stepWindow.classList.remove('is-cat-resizing');
}
function animateCatLayout(update){
 const prices=stepWindow.querySelector('[data-cat-prices]'),before=stepWindow.getBoundingClientRect(),beforePrices=prices.getBoundingClientRect().height;
 stopCatLayoutMotion();update();positionStepEditor();
 if(matchMedia('(prefers-reduced-motion: reduce)').matches)return;
 const after=stepWindow.getBoundingClientRect(),afterPrices=prices.getBoundingClientRect().height;
 const state={motions:[]};catLayoutMotion=state;stepWindow.classList.add('is-cat-resizing');
 const options={duration:240,easing:'cubic-bezier(.2,.75,.25,1)'};
 const animate=(node,frames)=>{const motion=node.animate(frames,options);state.motions.push(motion);return motion;};
 const resize=animate(stepWindow,[{height:`${before.height}px`,top:`${before.top}px`},{height:`${after.height}px`,top:`${after.top}px`}]);
 animate(prices,[{height:`${beforePrices}px`},{height:`${afterPrices}px`}]);
 const incoming=prices.querySelector(':scope > :not([hidden])');
 for(const node of [incoming,stepWindow.querySelector('[data-cat-price-hint]')].filter(Boolean))animate(node,[{opacity:0,transform:'translateY(-4px)'},{opacity:1,transform:'translateY(0)'}]);
 resize.onfinish=()=>{if(catLayoutMotion!==state)return;stopCatLayoutMotion();positionStepEditor();};
}
function syncCatPriceFields(){const form=$('#cat-settings-form');if(!form)return;for(const [selector,mode]of [['[data-cat-fixed]','fixed'],['[data-cat-range]','range']]){const box=form.querySelector(selector),shown=form.elements.priceMode.value===mode;box.hidden=!shown;for(const input of box.querySelectorAll('input'))input.disabled=!shown;}syncNumberControls(form);form.querySelector('[data-cat-price-hint]').textContent=({round:'Получатель выберет минимум или максимум раунда.',fixed:'Эта стоимость назначается получателю.',range:'Получатель выберет стоимость в указанном диапазоне.'})[form.elements.priceMode.value];}
function saveCatSettings(form,field){
 if(!stepWindow.open||panelMotion.isClosing(stepWindow))return;
 const q=settingsTarget('question',form.dataset.question,form.dataset.round);if(!q||q.id!==activeQuestion()?.id||!['bagcat','secretNoQuestion'].includes(questionType(q)))return;
 const v=new FormData(form),cat=structuredClone(catSettings(q));
 if(field==='theme')cat.theme=v.get('theme').trim();
 else if(field==='selectionMode')cat.selectionMode=v.get('selectionMode');
 else if(field==='showBeforeTransfer'){cat.showBeforeTransfer=v.has('showBeforeTransfer');focused=false;}
 else{
  const mode=v.get('priceMode'),inputs=[...form.querySelectorAll('input[type="number"]')].filter(input=>!input.disabled);
  const valid=inputs.every(input=>input.value.trim()!==''&&input.validity.valid);
  const price=mode==='round'?{minimum:0,maximum:0,step:0}:mode==='fixed'?{minimum:Number(v.get('fixed')),maximum:Number(v.get('fixed')),step:0}:{minimum:Number(v.get('minimum')),maximum:Number(v.get('maximum')),step:Number(v.get('step'))};
  const error=!valid?'Заполните стоимость целыми неотрицательными числами.':catSettingsError({...cat,price})||(mode!=='round'&&price.maximum===0?'Для нулевой стоимости выберите правила раунда.':'');
  $('#cat-settings-error').textContent=error?`${error} Стоимость пока не сохранена.`:'';
  if(error)return;
  cat.price=price;
 }
 if(JSON.stringify(cat)===JSON.stringify(catSettings(q)))return;
 if(!focused){snapshot();focused=true;}q.cat=cat;changed(false);if(field==='showBeforeTransfer')focused=false;
 const summary=$('[data-cat-summary]');if(summary)summary.innerHTML=catSummary(q);const help=$('#question-type-help');if(help)help.textContent=catHelp(q);syncQuestionState();
}
function questionTypePicker(anchor){
 const q=activeQuestion();if(!q||activeRound()?.type==='final')return;
 dialog('Тип вопроса',`<div class="studio-round-choices">${questionTypeChoices.map(([type,label,symbol])=>{const available=Object.hasOwn(questionTypes,type);return btn('select-question-type',`<span class="studio-round-choice-symbol" aria-hidden="true">${symbol}</span><span>${label}</span>${available?'':'<small>Скоро</small>'}`,'studio-round-choice',`data-type="${type}" ${available?`aria-pressed="${questionType(q)===type||type==='stake'&&isAuction(q)}"`:'disabled aria-disabled="true"'} aria-label="${label}${available?'':' — скоро'}"`);}).join('')}</div>`,'',anchor);
 const d=$('#dialog');d.classList.add('studio-round-picker');d.dataset.question=q.id;d.dataset.round=activeRound().id;positionSettings();
}

function stepPalette(section,disabled=false){return `<div class="studio-step-palette"><div>${['text','image','audio','video','replic'].map(type=>btn('add-step',`<span aria-hidden="true">${kinds[type][1]}</span> ${{text:'Текст',image:'Фото',audio:'Аудио',video:'Видео',replic:'Слово ведущего'}[type]}`,'studio-add-step',`data-type="${type}" data-section="${section}" ${disabled?'disabled':''}`)).join('')}</div></div>`;}
function revealContentHTML(q){
 const custom=revealMode(q)==='custom',parts=scenarioParts(q.steps);
 return `<div data-reveal-body><div class="studio-section-steps">${custom?parts.after.map(st=>stepCard(st,q.steps.indexOf(st),q)).join(''):`<div class="studio-event-row"><article class="studio-step studio-timeline-event studio-type-answer studio-standard-reveal" data-step="standard-reveal-${q.id}"><span class="studio-step-handle" aria-hidden="true"></span><div class="studio-event-trigger"><span class="studio-step-number">${String(q.steps.length+1).padStart(2,'0')}</span><span class="studio-step-symbol answer" aria-hidden="true">✓</span><span class="studio-event-copy"><strong class="studio-step-label">Показать правильный ответ</strong><span class="studio-event-summary" data-standard-answer>${q.answerType==='point'?e(pointSummary(q)):e(q.answer)||answerPrompt(q)}</span></span></div></article></div>`}</div>${custom?stepPalette('after',!parts.answer.length):''}</div>`;
}
function scenarioHTML(q){
 if(q.type==='secretNoQuestion')return '<section class="studio-final-rules"><strong>Кот без вопроса</strong><p>Игрок получает очки сразу после передачи кота. Текст вопроса и ответ в игре не показываются. Чтобы добавить сценарий, смените тип вопроса.</p></section>';
 const parts=scenarioParts(q.steps);
 const cards=steps=>steps.map(st=>stepCard(st,q.steps.indexOf(st),q)).join('');
 return `<div class="studio-timeline-heading"><h2>Вопрос</h2><span>Нажмите на текст для правки</span></div><div class="studio-steps"><section class="studio-scenario-section" data-section="before" aria-label="До ответа игроков">${stepPalette('before')}<div class="studio-section-steps">${cards(parts.before)}</div></section><section class="studio-scenario-section studio-response-section" data-section="answer" aria-label="Ответ игроков"><div class="studio-section-steps">${cards(parts.answer)}</div></section><section class="studio-scenario-section" data-section="after" aria-label="После ответа игроков"><div class="studio-section-divider"><h3>${activeRound()?.type==='final'?'После ответов финалистов':questionType(q)==='forAll'&&q.completionMode==='firstCorrect'?'После первого верного ответа или окончания времени':['stakeAll','forAll'].includes(questionType(q))?'После ответов игроков':['stake','bagcat','noRisk'].includes(questionType(q))?'После ответа или окончания времени':'После таймера или верного ответа'}</h3></div><div class="studio-reveal-mode studio-binary-switch" data-second="${revealMode(q)==='custom'}" role="group" aria-label="Поведение после ответа игроков"><span class="studio-binary-thumb" aria-hidden="true"></span>${[['standard','Стандартное поведение'],['custom','Своё поведение']].map(([mode,label])=>btn('reveal-mode',label,'studio-binary-option',`data-mode="${mode}" aria-pressed="${revealMode(q)===mode}"`)).join('')}</div><div class="studio-reveal-content" data-reveal-content>${revealContentHTML(q)}</div></section></div>`;
}

function durationControl(st,i){
 const minimum=st.type==='image'&&st.caption?.trim()?2:1,custom=st.duration>0,label=st.type==='answer'?'Время на ответ':'Длительность шага';
 return `<div class="studio-duration"><label class="studio-check"><input type="checkbox" data-duration-toggle data-id="${st.id}" ${custom?'checked':''} aria-label="Своя длительность шага ${i+1}"> Своя длительность</label>${custom?`<div class="studio-duration-slider"><input type="range" min="${minimum}" max="60" step="1" data-step-field="duration" data-id="${st.id}" value="${Math.min(60,Math.max(minimum,st.duration))}" aria-label="${label}, шаг ${i+1}"><output class="studio-duration-value" data-id="${st.id}">${st.duration} сек</output></div><div class="studio-duration-scale"><span>${minimum} сек</span><span>60 сек</span></div>${st.duration>60?`<p>В загруженном паке — ${st.duration} сек. Слайдер задаёт от ${minimum} до 60 сек.</p>`:''}`:'<p>Время определит игра.</p>'}</div>`;
}

function inlineStep(st,i){
 if(st.type==='answer')return '';
 const speaker=stepKind(st)==='replic';
 if(st.type==='text')return `<textarea rows="1" class="studio-step-text inline-question ${speaker?'speaker':''}" data-step-field="value" data-id="${st.id}" aria-label="${speaker?'Слово ведущего':'Текст вопроса'}, шаг ${i+1}" placeholder="${speaker?'Реплика ведущего…':'Введите вопрос…'}">${e(st.value)}</textarea>`;
 const src=url(st.mediaId),name=e(st.filename||''),gif=st.type==='image'&&(/\.gif$/i.test(st.filename)||media.get(st.mediaId)?.type==='image/gif');
 let preview='';
 if(src){
  if(gif)preview=`<button type="button" class="gif-frame" data-action="toggle-gif" aria-pressed="false"><canvas hidden></canvas><img src="${src}" alt="${name}"><span>▶ GIF</span></button>`;
  else if(st.type==='image')preview=`<img src="${src}" alt="${name}">`;
  else if(st.type==='video')preview=`<video controls playsinline preload="metadata" src="${src}" aria-label="${name}"></video>`;
  else if(st.type==='audio')preview=`<audio controls preload="metadata" src="${src}" aria-label="${name}"></audio>`;
 }
 const caption=st.type==='image'?`<textarea rows="1" class="studio-step-text inline-caption" data-step-field="caption" data-id="${st.id}" aria-label="Подпись, шаг ${i+1}" placeholder="Добавить подпись…">${e(st.caption||'')}</textarea>`:'';
 return `<div class="inline-media">${preview}${caption}<div class="inline-file"><span>${src?name:st.mediaId?'Файл отсутствует на NUC':'Файл не выбран'}</span>${btn('upload',src?'Заменить':'Выбрать файл','inline-replace',`data-id="${st.id}"`)}</div></div>`;
}
document.addEventListener('load',event=>{
 const img=event.target;
 if(!img.matches?.('.gif-frame img'))return;
 const canvas=img.previousElementSibling;
 canvas.width=Math.min(1200,img.naturalWidth);
 canvas.height=Math.max(1,Math.round(img.naturalHeight*canvas.width/img.naturalWidth));
 canvas.getContext('2d').drawImage(img,0,0,canvas.width,canvas.height);
 img.hidden=true;canvas.hidden=false;
},true);
document.addEventListener('error',event=>{
 const box=event.target.closest?.('.inline-media');
 if(!box)return;
 box.querySelector('.inline-file span').textContent='Браузер не открыл файл. Проверьте формат или замените его.';
},true);
function stepTiming(st){
 return [st.duration?`${st.duration} с`:'',st.wait===false?'Вместе со следующим':''].filter(Boolean).join(' · ');
}
function stepCard(st,i,q){const [name,symbol]=kinds[stepKind(st)];return `<div class="studio-event-row"><article class="studio-step studio-timeline-event studio-type-${stepKind(st)} ${oversizedMedia(media.get(st.mediaId)?.size)?'has-media-warning':''}" data-step="${st.id}"><button type="button" class="studio-step-handle" draggable="true" aria-label="Перетащить шаг ${i+1}" title="Перетащить шаг">⠿</button>${btn('edit-step',`<span class="studio-step-number">${String(i+1).padStart(2,'0')}</span><span class="studio-step-symbol ${stepKind(st)}" aria-hidden="true">${symbol}</span><span class="studio-event-copy"><strong class="studio-step-label">${st.type==='answer'?answerLabel(q,activeRound()):name}</strong><span class="studio-event-summary">${oversizedMedia(media.get(st.mediaId)?.size)?'⚠ Больше 1 МБ · ':''}${e(stepSummary(st))}</span></span><span class="step-timing">${e(stepTiming(st))}</span>`,'studio-event-trigger',`data-id="${st.id}" aria-haspopup="dialog" aria-controls="step-editor" aria-expanded="false" title="Параметры шага и время показа"`)}${inlineStep(st,i)}</article>${btn('step-actions','⋯','studio-event-actions',`data-id="${st.id}" aria-label="Действия с событием ${i+1}" aria-haspopup="dialog" title="Действия с событием"`)}</div>`;}
function stepEditorBody(st,i){return `<div class="studio-step-body">${oversizedMedia(media.get(st.mediaId)?.size)?`<p class="media-size-warning" role="note">⚠ ${mediaWarning}</p>`:''}${st.type==='answer'?`${durationControl(st,i)}`:st.type==='text'?`<textarea rows="1" class="studio-step-text" data-step-field="value" data-id="${st.id}" aria-label="${stepKind(st)==='replic'?'Слово ведущего':'Текст'} шага ${i+1}" placeholder="${stepKind(st)==='replic'?'Напишите реплику ведущего…':'Напишите вопрос или часть истории…'}">${e(st.value)}</textarea>${stepKind(st)==='replic'?'<p class="studio-replic-hint">Ведущий произносит этот текст. На игровом экране он не показывается.</p>':''}`:`<button type="button" class="studio-upload" data-action="upload" data-id="${st.id}">${st.mediaId&&st.type==='image'?`<img src="${url(st.mediaId)}" alt="${e(st.filename)}">`:`<span aria-hidden="true">${st.mediaId?'✓':'↥'}</span>`}<strong>${st.mediaId?e(st.filename):'Выбрать файл'}</strong><small>${st.mediaId?'Нажмите, чтобы заменить файл':st.type==='image'?'PNG, JPG, WebP или GIF':st.type==='audio'?'MP3, WAV или OGG':'MP4 или WebM'}</small></button>${st.type==='image'?`<label class="studio-image-caption">Подпись (необязательно)<textarea rows="2" data-step-field="caption" data-id="${st.id}" placeholder="Текст рядом с изображением">${e(st.caption||'')}</textarea><span>Показывается вместе с изображением.</span></label>`:''}`}<div class="studio-step-bottom">${st.type!=='answer'?`<div class="studio-step-options">${btn('toggle-step-options','Параметры шага <span aria-hidden="true">⌄</span>','studio-options-toggle',`aria-expanded="false" aria-controls="step-options-${st.id}"`)}<div class="studio-options-reveal" id="step-options-${st.id}" aria-hidden="true" inert><div class="studio-options-clip">${durationControl(st,i)}<label class="studio-check"><input type="checkbox" data-step-field="wait" data-id="${st.id}" ${st.wait?'checked':''}> Пауза перед следующим шагом</label></div></div></div>`:'<span></span>'}</div></div>`;}
const stepWindow=document.createElement('dialog');stepWindow.id='step-editor';stepWindow.className='studio-step-editor';document.body.append(stepWindow);
let stepOwner=null,stepClosingFocus=null,stepPanelMode='step';
function markEditedStep(){document.querySelectorAll('button.studio-event-trigger').forEach(b=>{const selected=stepPanelMode==='step'&&stepWindow.open&&!panelMotion.isClosing(stepWindow)&&b.dataset.id===stepFocus;b.setAttribute('aria-expanded',String(selected));b.closest('.studio-step').classList.toggle('is-editing',selected);});const cat=$('[data-action="cat-settings"]');cat?.setAttribute('aria-expanded',String(stepPanelMode==='cat'&&stepWindow.open&&!panelMotion.isClosing(stepWindow)));}
function positionStepEditor(){
 if(!stepWindow.open||panelMotion.isClosing(stepWindow)||catLayoutMotion)return;
 const anchor=stepPanelMode==='cat'?$('[data-action="cat-settings"]'):$(`.studio-event-trigger[data-id="${stepFocus}"]`),pane=$('.studio-question-content');if(!anchor||!pane)return;
 const a=anchor.getBoundingClientRect(),r=pane.getBoundingClientRect(),w=stepWindow.offsetWidth,h=stepWindow.offsetHeight;
 // Sit beside the timeline, overlapping the board instead of obscuring the event list.
 const left=Math.max(12,Math.min(r.left-w+14,innerWidth-w-12));
 const top=Math.max(12,Math.min(a.top-12,innerHeight-h-12));
 stepWindow.style.left=`${left}px`;stepWindow.style.top=`${top}px`;stepWindow.style.transformOrigin=`right ${Math.max(20,Math.min(a.top+a.height/2-top,h-20))}px`;
}
function paintStepEditor(){
 const q=activeQuestion();
 if(stepPanelMode==='cat'){
  if(screen!=='editor'||q?.id!==stepOwner||!['bagcat','secretNoQuestion'].includes(questionType(q))||activeRound()?.type==='final'){closeStepEditor(true);return;}
  // Keep an in-progress settings form intact when unrelated editor content redraws.
  if(!stepWindow.querySelector('#cat-settings-form')){
   stepWindow.className='studio-step-editor studio-type-text studio-cat-editor';
   stepWindow.innerHTML=`<div class="studio-step-window-heading"><div><p>Настройки вопроса</p><h2 id="step-editor-title" tabindex="-1">Кот в мешке</h2></div>${btn('close-step-editor','×','icon-button','aria-label="Закрыть настройки кота"')}</div>${catSettingsBody(q)}`;
   if(q.type==='secretNoQuestion')stepWindow.querySelector('.studio-cat-reveal-toggle')?.remove();
   stepWindow.setAttribute('aria-labelledby','step-editor-title');syncCatPriceFields();
  }
  positionStepEditor();markEditedStep();return;
 }
 const st=q?.steps.find(st=>st.id===stepFocus);
 if(screen!=='editor'||q?.id!==stepOwner||!st){closeStepEditor(true);return;}
 const previousFocus=stepWindow.contains(document.activeElement)?document.activeElement:null,focusAction=previousFocus?.dataset.action,optionsOpen=stepWindow.querySelector('.studio-step-options')?.classList.contains('is-open'),scroll=stepWindow.scrollTop;
 const i=q.steps.indexOf(st);stepWindow.className=`studio-step-editor studio-type-${stepKind(st)}`;
 stepWindow.innerHTML=`<div class="studio-step-window-heading"><div><p>Событие ${i+1} из ${q.steps.length}</p><h2 id="step-editor-title" tabindex="-1">${st.type==='answer'?answerLabel(q,activeRound()):kinds[stepKind(st)][0]}</h2></div>${btn('close-step-editor','×','icon-button','aria-label="Закрыть редактирование события"')}</div>${stepEditorBody(st,i)}<div class="studio-step-window-footer"><span>Изменения сохраняются автоматически</span>${btn('close-step-editor','Готово','secondary')}</div>`;
 stepWindow.setAttribute('aria-labelledby','step-editor-title');const options=stepWindow.querySelector('.studio-step-options');if(options&&optionsOpen)setStepOptions(options,true);stepWindow.scrollTop=scroll;if(stepWindow.open&&previousFocus){const next=focusAction?stepWindow.querySelector(`[data-action="${focusAction}"]`):null;(next&&!next.disabled?next:stepWindow.querySelector('h2')).focus({preventScroll:true});}positionStepEditor();markEditedStep();
}
function openStepEditor(id){
 if(!activeQuestion()?.steps.some(st=>st.id===id))return;
 if(stepWindow.open)closeStepEditor(true);
 stepPanelMode='step';stepFocus=id;stepOwner=activeQuestion()?.id;focused=false;stepWindow.inert=false;stepWindow.replaceChildren();paintStepEditor();
 if(!stepWindow.querySelector('#step-editor-title'))return;
 stepWindow.show();positionStepEditor();markEditedStep();const text=stepWindow.querySelector('textarea');(text||stepWindow.querySelector('h2')).focus({preventScroll:true});if(text){fitText(text);text.setSelectionRange(0,0);}panelMotion.open(stepWindow);
}
function closeStepEditor(immediate=false,{restoreFocus=true}={}){
 stopCatLayoutMotion();const id=stepFocus,mode=stepPanelMode;if(!panelMotion.isClosing(stepWindow))stepClosingFocus={restore:restoreFocus};else if(!restoreFocus)stepClosingFocus.restore=false;const focusPolicy=stepClosingFocus;stepWindow.inert=true;focused=false;const result=panelMotion.close(stepWindow,{immediate});markEditedStep();
 result.then(()=>{if(stepWindow.open)return;markEditedStep();const trigger=mode==='cat'?$('[data-action="cat-settings"]'):$(`.studio-event-trigger[data-id="${id}"]`);if(!focusPolicy.restore){if(document.activeElement===trigger)trigger.blur();return;}if(stepWindow.contains(document.activeElement)||document.activeElement===document.body)trigger?.focus({preventScroll:true});});return result;
}
new ResizeObserver(positionStepEditor).observe(stepWindow);
window.addEventListener('resize',positionStepEditor);document.addEventListener('scroll',positionStepEditor,true);
stepWindow.addEventListener('close',()=>{if(!stepWindow.open)markEditedStep();});
document.addEventListener('keydown',ev=>{if(ev.key==='Escape'&&stepWindow.open&&!$('#dialog').open){ev.preventDefault();closeStepEditor();}});
document.addEventListener('pointerdown',ev=>{if(stepWindow.open&&!stepWindow.contains(ev.target)&&!ev.target.closest('[data-action="edit-step"],[data-action="cat-settings"]'))closeStepEditor(false,{restoreFocus:false});});

function setStepOptions(options,open){
 options.classList.toggle('is-open',open);options.querySelector('.studio-options-toggle').setAttribute('aria-expanded',String(open));
 const reveal=options.querySelector('.studio-options-reveal');reveal.inert=!open;reveal.setAttribute('aria-hidden',String(!open));
}
function stepActions(anchor){
 const q=activeQuestion(),i=q?.steps.findIndex(st=>st.id===anchor.dataset.id);if(i===undefined||i<0)return;
 dialog('Действия с событием',`<div class="studio-event-menu">${btn('step-menu-up','<span aria-hidden="true">↑</span> Поднять','',`data-id="${anchor.dataset.id}" ${i===0||revealMode(q)==='standard'&&q.steps[i].type==='answer'?'disabled':''}`)}${btn('step-menu-down','<span aria-hidden="true">↓</span> Опустить','',`data-id="${anchor.dataset.id}" ${i===q.steps.length-1||revealMode(q)==='standard'&&q.steps[i+1]?.type==='answer'?'disabled':''}`)}${q.steps[i].type==='answer'?'':btn('step-menu-delete',icon('trash')+' Удалить','studio-event-delete',`data-id="${anchor.dataset.id}"`)}</div>`,'',anchor);
 $('#dialog').classList.add('studio-event-menu-dialog');$('#dialog').dataset.question=q.id;positionSettings();
}
function stepMenuAction(button,action){
 if($('#dialog').dataset.question!==activeQuestion()?.id)return;
 closeDialog();action(button);
}

let disposeMediaLibrary=()=>{};
function openMediaLibrary(){
 dialog('Медиатека','<div class="media-library"></div>');$('#dialog').classList.add('studio-media-dialog');
 disposeMediaLibrary=mountMediaLibrary($('.media-library'),{items:collectLibraryMedia(pack),blob:id=>media.get(id),size:id=>media.get(id)?.size||0,onNavigate:async use=>{await closeDialog();const r=pack.rounds.find(r=>r.id===use.roundId),t=r?.themes.find(t=>t.id===use.themeId),q=t?.questions.find(q=>q.id===use.questionId);if(!q)return toast('Это место использования больше не существует.');select(r,t,q);render();openStepEditor(use.stepId);}});
}
function previewContent(q,index){if(!q)return '<p>Выберите вопрос</p>';const s=q.steps[index];if(!s)return '<p>Добавьте первый шаг</p>';if(stepKind(s)==='replic')return '';if(s.type==='answer')return `${(()=>{const previous=q.steps.slice(0,index).findLastIndex(st=>['text','image'].includes(st.type)&&(!st.placement||st.placement==='screen'));return previous>=0?previewContent(q,previous):'';})()}<div class="answer-preview"><span>⌁</span><h3>${answerLabel(q,activeRound())}</h3><p>Осталось <strong id="preview-countdown" role="timer">${s.duration||10}</strong> сек${s.duration?'':'<br>В предпросмотре — 10 сек; в игре — по её настройкам'}</p></div>`;if(s.type==='text')return `<p class="screen-text">${e(s.value)||'Текст вашего вопроса'}</p>`;if(!s.mediaId)return `<div class="screen-placeholder">${kinds[s.type][1]}<small>Загрузите ${s.type==='image'?'изображение':s.type==='audio'?'аудио':'видео'}</small></div>`;if(s.type==='image')return `<figure class="preview-captioned-image"><img src="${url(s.mediaId)}" alt="${e(s.filename)}">${s.caption?.trim()?`<figcaption>${e(s.caption)}</figcaption>`:''}</figure>`;if(s.type==='audio')return `<div class="screen-audio"><span>♫</span><audio controls src="${url(s.mediaId)}"></audio></div>`;return `<video controls src="${url(s.mediaId)}"></video>`;}
function captureEditorMotion(){
 if(screen!=="editor")return null;
 const groups=[[".studio-round-item","data-round-id"],[".studio-board-row","data-theme-id"],[".studio-question-cell","data-id"],[".studio-step","data-step"]],items=new Map();
 for(const [selector,attr] of groups)for(const node of document.querySelectorAll(selector)){const key=node.getAttribute(attr);if(!key)continue;const rect=node.getBoundingClientRect();items.set(`${selector}:${key}`,{node,rect,selector,key});}
 return {items,question:document.querySelector(".studio-question-content")?.dataset.question||null};
}
function animateEditorMotion(before){
 if(!before||matchMedia("(prefers-reduced-motion: reduce)").matches)return;
 const groups=[[".studio-round-item","data-round-id"],[".studio-board-row","data-theme-id"],[".studio-question-cell","data-id"],[".studio-step","data-step"]],live=new Set();
 for(const [selector,attr] of groups)for(const node of document.querySelectorAll(selector)){const key=node.getAttribute(attr),id=`${selector}:${key}`,old=before.items.get(id);live.add(id);const rect=node.getBoundingClientRect();if(!old){node.animate([{opacity:0,transform:"translateY(9px) scale(.985)"},{opacity:1,transform:"translateY(0) scale(1)"}],{duration:240,easing:"cubic-bezier(.2,.75,.25,1)"});continue;}const dx=old.rect.left-rect.left,dy=old.rect.top-rect.top;if(Math.abs(dx)>1||Math.abs(dy)>1)node.animate([{transform:`translate(${dx}px,${dy}px)`},{transform:"translate(0,0)"}],{duration:210,easing:"cubic-bezier(.2,.75,.25,1)"});}
 for(const [id,old] of before.items)if(old.selector!=='.studio-step'&&!live.has(id)&&old.rect.width&&old.rect.height){const ghost=old.node.cloneNode(true),r=old.rect;Object.assign(ghost.style,{position:"fixed",left:`${r.left}px`,top:`${r.top}px`,width:`${r.width}px`,height:`${r.height}px`,margin:"0",zIndex:"999",pointerEvents:"none",transformOrigin:"center"});document.body.append(ghost);ghost.animate([{opacity:1,transform:"scale(1) translateY(0)"},{opacity:0,transform:"scale(.96) translateY(-5px)"}],{duration:190,easing:"ease-in"}).onfinish=()=>ghost.remove();}
 const content=document.querySelector(".studio-question-content");if(content&&before.question&&before.question!==content.dataset.question)content.animate([{opacity:.45,transform:"translateY(7px)"},{opacity:1,transform:"translateY(0)"}],{duration:230,easing:"cubic-bezier(.2,.75,.25,1)"});
}
let merger,mergerRoot,mergerDraftId;
async function openMerger(){
 if(inWorkspace()){
  if(!await flushWorkspace())return;
  if(!workspaceDoc){try{await createWorkspaceDraft(initial(false));}catch(error){toast(error.message);return;}}
  if(mergerDraftId!==workspaceDoc.id){merger=null;mergerRoot=null;mergerDraftId=workspaceDoc.id;}
 }
 screen='merge';rememberWorkspaceFocus();
 document.body.classList.remove('at-home','at-setup','at-editor');
 document.body.classList.add('at-merge');
 $('#app').replaceChildren();
 if(!merger){
  mergerRoot=document.createElement('div');mergerRoot.id='merge-root';
  merger=createMerger({root:mergerRoot,onHome:()=>{screen='home';render();},toast,...(inWorkspace()?{
   readDraft:async()=>workspaceDoc?.merge,
   writeDraft:async value=>{
    try{if(workspaceFailure)throw workspaceFailure;workspaceDoc=await workspaceClient.save(workspaceSnapshot(structuredClone(pack),new Map(media),value));workspaceUnsavedMerge=undefined;upsertWorkspaceCatalog(workspaceDoc);}
    catch(error){workspaceFailure=error;workspaceUnsavedMerge=value;storageOK=false;throw error;}
   }
  }:{})});
 }
 $('#app').append(mergerRoot);
 await merger.open();
}
function ensurePreviewSelectionVisible(){
 if(!inWorkspace())return;
 const board=$('.studio-board-scroll'),cell=board?.querySelector('[aria-current=true]');
 if(board&&cell){const outer=board.getBoundingClientRect(),inner=cell.getBoundingClientRect();if(inner.top<outer.top)board.scrollTop-=outer.top-inner.top+6;else if(inner.bottom>outer.bottom)board.scrollTop+=inner.bottom-outer.bottom+6;}
 const list=$('[data-workspace-tabs] nav'),tab=list?.querySelector('[data-current=true]');
 if(list&&tab){const outer=list.getBoundingClientRect(),inner=tab.getBoundingClientRect();if(inner.left<outer.left)list.scrollLeft-=outer.left-inner.left+4;else if(inner.right>outer.right)list.scrollLeft+=inner.right-outer.right+4;}
}
window.addEventListener('resize',()=>requestAnimationFrame(ensurePreviewSelectionVisible));
function render(){roundDrag?.cancel();revealMotion.stop($('[data-reveal-content]'));revealMotion.stop($('[data-answer-panel]'));document.body.classList.remove('at-merge');if(stepWindow.open&&(screen!=='editor'||activeQuestion()?.id!==stepOwner))closeStepEditor(true);const motionBefore=captureEditorMotion();document.body.classList.toggle('at-home',screen==='home');document.body.classList.toggle('at-setup',screen==='setup');document.body.classList.toggle('at-editor',screen==='editor');if(screen==='setup'){mountSetup($('#app'),{entryOrigin:setupEntryOrigin,entryScene:setupEntryScene,hasDraft:inWorkspace()?false:hasDraft,draftName:pack.name,onCreate:next=>startPack(next,next.name),onCancel:home=>{screen='home';render();if(home&&!inWorkspace())$('#app').replaceChildren(home);},onBackup:async()=>{await loadMedia();return download();}});setupEntryOrigin=null;setupEntryScene=null;return;}if(screen==='home'){$('#app').innerHTML=workspaceHomeHTML();rememberWorkspaceFocus();return;}const roundScroll=$('.studio-round-tabs')?.scrollLeft||0;const oldLogo=$('.studio-header .brand-logo'),oldBoard=$('.studio-board-scroll'),oldQuestion=$('.studio-question-content');const r=activeRound(),t=activeTheme(),q=activeQuestion();const boardScroll=oldBoard?.dataset.round===r?.id?{top:oldBoard.scrollTop,left:oldBoard.scrollLeft}:null,questionScroll=oldQuestion?.dataset.question===q?.id?oldQuestion.scrollTop:0;roundId=r?.id;themeId=t?.id;questionId=q?.id;$('#app').innerHTML=`<div class="studio-shell${inWorkspace()?' workspace-preview':''}"><header class="studio-header"><a class="brand" href="./" data-action="home" aria-label="SIGameMaker — на главную"><img class="brand-logo" src="./assets/logo-horizontal.png" alt="SIGameMaker"></a><span class="studio-header-divider"></span>${btn('pack-settings',`<span>${e(pack.name)}</span>${icon('settings')}`,'studio-pack-name',`title="${e(pack.name)} · Настройки пака" aria-label="Настройки пака: ${e(pack.name)}" aria-haspopup="dialog"`)}<span class="studio-save" id="save-status">${!storageOK?'Не сохранено':saveRevision>savedRevision?'Сохраняем…':'Сохранено на NUC'}</span><div class="studio-history">${btn('undo','↶','icon-button','aria-label="Отменить" '+(!history.length?'disabled':''))}${btn('redo','↷','icon-button','aria-label="Повторить" '+(!future.length?'disabled':''))}</div><nav class="studio-header-actions" aria-label="Действия с паком">${btn('view-media',(collectLibraryMedia(pack).some(item=>oversizedMedia(media.get(item.id)?.size))?'⚠':icon('media'))+'<span>Медиатека</span>','studio-header-button '+(collectLibraryMedia(pack).some(item=>oversizedMedia(media.get(item.id)?.size))?'has-media-warning':''))}${btn('home',icon('home')+'<span>В меню</span>','studio-header-button','aria-label="Вернуться в меню"')}</nav>${btn('export','↓ Экспорт .siq','primary')}</header>${inWorkspace()?workspaceTabsHTML():''}<div class="studio-round-bar"><nav class="studio-round-tabs" aria-label="Раунды пака">${pack.rounds.map((rr,i)=>`<div class="studio-round-item" data-round-id="${rr.id}" ${rr.id===r?.id?'data-current="true"':''}>${btn('round-handle','⠿','studio-round-handle',`aria-label="Переместить раунд ${e(rr.name)}" title="Перетащите, чтобы изменить порядок · Alt + ← / →" aria-keyshortcuts="Alt+ArrowLeft Alt+ArrowRight" ${pack.rounds.length<2?'disabled':''}`)}${btn('select-round',`<span data-round-number>${rr.type==='final'?'⚑':rr.type==='interlude'?'♪':String(i+1).padStart(2,'0')}</span><span class="studio-round-name">${e(rr.name)}</span>`,'studio-round-tab',`data-id="${rr.id}" ${rr.id===r?.id?'aria-current="true"':''}`)}${btn('round-settings',icon('settings'),'studio-round-settings',`data-id="${rr.id}" aria-label="Настройки раунда ${e(rr.name)}" title="Настройки раунда ${e(rr.name)}"`)}</div>`).join('')}${btn('add-round','+','studio-add-round','aria-label="Добавить раунд" title="Добавить раунд"')}</nav></div><main class="studio-workspace">${inWorkspace()?'<div class="workspace-board-stack">'+board()+audiencePreviewHTML()+'</div>':board()}${editor()}</main></div>`;$('.studio-round-tabs').scrollLeft=roundScroll;if(oldLogo)$('.studio-header .brand-logo')?.replaceWith(oldLogo);if(boardScroll)$('.studio-board-scroll').scrollTo(boardScroll.left,boardScroll.top);const content=$('.studio-question-content');if(content)content.scrollTop=questionScroll;if(inWorkspace()&&oldQuestion?.dataset.question!==q?.id)ensurePreviewSelectionVisible();animateEditorMotion(motionBefore);if(stepWindow.open&&!panelMotion.isClosing(stepWindow))paintStepEditor();rememberWorkspaceFocus();}
function dialog(title,body,foot='',anchor=null){disposeMediaLibrary();disposeMediaLibrary=()=>{};closeStepEditor(true);stopPreviewTimer();previewReading();const d=$('#dialog');if(panelMotion.isClosing(d))closeDialog(true);if(d.open&&d.classList.contains('studio-settings-popover'))closeDialog(true);clearSettingsAnchor();d.className=anchor?'studio-settings-popover':'';d.innerHTML=`<div class="dialog-heading"><h2 id="dialog-title" tabindex="-1" autofocus>${title}</h2>${btn('close-dialog','×','icon-button','aria-label="Закрыть"')}</div>${body}${foot?`<div class="dialog-footer">${foot}</div>`:''}`;d.removeAttribute('aria-label');d.setAttribute('aria-labelledby','dialog-title');if(!d.open)d.showModal();d.querySelector('#dialog-title').focus({preventScroll:true});syncNumberControls(d);if(anchor)anchorSettings(d,anchor);else panelMotion.open(d);}
function closeDialog(immediate=false){previewStageMotion.stop();const d=$('#dialog'),dispose=disposeMediaLibrary;disposeMediaLibrary=()=>{};stopPreviewTimer();previewReading();importMotion.stop(d);return panelMotion.close(d,{immediate}).then(()=>{dispose();});}
// Settings keep their focus/keyboard behavior while opening beside their trigger.
let settingsAnchor=null,settingsObserver=null,settingsPreferredSide=null;
function settingsButton(type,id){
 const buttons=[...document.querySelectorAll(`[data-action="${type}-settings"]`)];
 return buttons.find(b=>b.dataset.id===id)||buttons[0]||$('.studio-pack-name[data-action="pack-settings"]');
}
function clearSettingsAnchor(){
 settingsObserver?.disconnect();settingsObserver=null;settingsPreferredSide=null;
 settingsAnchor?.removeAttribute('aria-expanded');settingsAnchor=null;
 const d=$('#dialog');d.style.removeProperty('left');d.style.removeProperty('top');d.style.removeProperty('transform-origin');
}
function positionSettings(){
 const d=$('#dialog');if(!d.open||!settingsAnchor||panelMotion.isClosing(d))return;
 const rect=settingsAnchor.getBoundingClientRect(),gap=8,edge=12;
 const width=d.offsetWidth,height=d.offsetHeight;
 const left=Math.max(edge,Math.min(rect.left,innerWidth-width-edge));
 const below=innerHeight-rect.bottom-gap-edge,above=rect.top-gap-edge;
 settingsPreferredSide??=height>below&&above>below?'above':'below';
 const opensAbove=settingsPreferredSide==='above';
 const top=Math.max(edge,Math.min(opensAbove?rect.top-gap-height:rect.bottom+gap,innerHeight-height-edge));
 d.style.left=`${left}px`;d.style.top=`${top}px`;
 d.style.transformOrigin=`${Math.max(16,Math.min(rect.left+rect.width/2-left,width-16))}px ${opensAbove?'bottom':'top'}`;
 d.dataset.side=opensAbove?'above':'below';
}
function anchorSettings(d,anchor){
 settingsAnchor=anchor;anchor.setAttribute('aria-expanded','true');
 positionSettings();settingsObserver=new ResizeObserver(positionSettings);settingsObserver.observe(d);
 panelMotion.open(d);
}
window.addEventListener('resize',()=>{settingsPreferredSide=null;positionSettings();});
document.addEventListener('scroll',positionSettings,true);
function roundChoices(action,current){return `<div class="studio-round-choices">${[['standard','Обычный раунд','▦'],['final','Финальный раунд','⚑'],['interlude','Интерлюдия','♪']].map(([type,label,symbol])=>btn(action,`<span class="studio-round-choice-symbol" aria-hidden="true">${symbol}</span><span>${label}</span>`,'studio-round-choice',`data-type="${type}" ${current?`aria-pressed="${current===type}"`:''} aria-label="${label}"`)).join('')}</div>`;}
document.addEventListener('setup-open-round-picker',event=>{if(screen!=='setup')return;roundPicker(event.detail.owner);for(const b of $('#dialog').querySelectorAll('[data-type]'))b.disabled=b.dataset.type==='final'?event.detail.hasFinal:event.detail.atLimit;});
function roundPicker(anchor){
 dialog('Добавить раунд',roundChoices('create-round'),'',anchor||$('[data-action="add-round"]'));
 if(screen!=='setup'&&pack.rounds.some(r=>r.type==='final'))$('#dialog').querySelector('[data-type="final"]').disabled=true;
 $('#dialog').classList.add('studio-round-picker');positionSettings();
}
function createEditorRound(type){
 if(screen==='setup'){const detail={type,accepted:false};$('#sm-flow')?.dispatchEvent(new CustomEvent('setup-add-round',{detail}));if(detail.accepted)closeDialog().then(()=>$('#sm-flow #nu-round-name')?.focus({preventScroll:true}));return;}
 let r;try{r=newRound(pack,type);}catch(err){toast(err.message);return;}if(!r)return;
 snapshot();const closing=closeDialog();const fi=pack.rounds.findIndex(rr=>rr.type==='final');pack.rounds.splice(fi<0?pack.rounds.length:fi,0,r);select(r,r.themes[0],r.themes[0].questions[0]);changed();
 const tab=$(`.studio-round-item[data-round-id="${r.id}"] .studio-round-tab`);tab?.scrollIntoView({block:'nearest',inline:'nearest'});closing.then(()=>{if(tab?.isConnected){if(type==='interlude')settings('round',r.id,$(`.studio-round-item[data-round-id="${r.id}"] .studio-round-settings`));else tab.focus({preventScroll:true});}});
}
function multiplierFields(r){const automatic=!validMultiplier(r.priceMultiplier),index=Math.max(1,pack.rounds.indexOf(r)+1);return `<fieldset class="studio-multiplier" ${r.type!=='standard'?'hidden disabled':''}><label class="studio-auto-multiplier"><input name="autoMultiplier" type="checkbox" ${automatic?'checked':''} data-auto-value="${index}"> По номеру раунда (×${index})</label><div class="studio-multiplier-reveal ${automatic?'':'is-open'}" aria-hidden="${automatic}" ${automatic?'inert':''}><div class="studio-multiplier-reveal-clip">${numberField('Множитель очков','priceMultiplier',roundMultiplier(pack,r),{min:1,max:Number.MAX_SAFE_INTEGER,increment:1,disabled:automatic,className:'studio-manual-multiplier'})}</div></div><p>Для новых тем и вопросов. Существующие цены не меняются.</p></fieldset>`;}

function interludePriceFields(r){return `<fieldset class="studio-interlude-pricing" ${r.type!=='interlude'?'hidden disabled':''}>${numberField('Стоимость вопросов','questionPrice',interludePrice(r),{description:'interlude-price-help'})}<p id="interlude-price-help">Одна стоимость для всех вопросов раунда. При сохранении изменятся и существующие вопросы.</p></fieldset>`;}

function settingsTarget(type,id,ownerRoundId){
 if(type==='pack')return pack.id===id?pack:null;
 if(type==='round'||type==='interlude-price')return pack.rounds.find(r=>r.id===id&&(type==='round'||r.type==='interlude'));
 const r=pack.rounds.find(r=>r.id===ownerRoundId);
 if(type==='theme')return r?.themes.find(t=>t.id===id);
 if(type==='question')return r?.themes.flatMap(t=>t.questions).find(q=>q.id===id);
 return null;
}
function interludePriceSettings(r,anchor){
 if(!r||r.type!=='interlude')return;
 dialog('Стоимость вопросов',`<form id="settings-form" data-type="interlude-price" data-id="${r.id}" data-round="${r.id}" class="settings-form">${numberField('Стоимость вопросов','questionPrice',interludePrice(r),{showLabel:false,description:'interlude-price-help'})}<p class="dialog-description" id="interlude-price-help">Общая стоимость всех вопросов этой интерлюдии.</p><div class="dialog-footer">${btn('save-settings','Сохранить','primary','type="submit"')}</div></form>`,'',anchor||settingsButton('question'));
}
function themeSettings(r,t,anchor){
 if(!r||!t)return;
 dialog('Настройки темы',`<form id="settings-form" data-type="theme" data-id="${t.id}" data-round="${r.id}" class="settings-form">${r.type==='final'?'':numberField('Вопросов в теме','questionCount',t.questions.length,{min:1,max:Math.max(100,t.questions.length),increment:1})}<div class="dialog-footer">${btn('delete-theme','Удалить тему','danger',`data-id="${t.id}" data-round="${r.id}"`)}${btn('save-settings','Сохранить','primary','type="submit"')}</div></form>`,'',anchor||settingsButton('theme',t.id));
 editableSettingsTitle('theme',t.name);
}
function editableSettingsTitle(type,name){
 const d=$('#dialog'),label={pack:'Название пака',round:'Название раунда',theme:'Название темы'}[type];
 d.classList.add('studio-named-settings');d.removeAttribute('aria-labelledby');d.setAttribute('aria-label',{pack:'Настройки пака',round:'Настройки раунда',theme:'Настройки темы'}[type]);
 $('#dialog-title').outerHTML=`<input id="dialog-title" class="studio-settings-title" form="settings-form" name="name" aria-label="${label}" placeholder="${label}" value="${e(name)}" required maxlength="150">`;
 $('#dialog-title').focus({preventScroll:true});positionSettings();
}
function roundSettings(r,anchor){
 if(!r)return;
 dialog('Настройки раунда',`<form id="settings-form" data-type="round" data-id="${r.id}" data-round="${r.id}" class="settings-form">${r.type==='standard'?multiplierFields(r):r.type==='interlude'?interludePriceFields(r):''}<div class="dialog-footer">${btn('delete-round','Удалить раунд','danger',`data-id="${r.id}" data-round="${r.id}"`)}${btn('save-settings','Сохранить','primary','type="submit"')}</div></form>`,'',anchor||settingsButton('round',r.id));
 editableSettingsTitle('round',r.name);
}
function settings(type,id,anchor){
 if(type==='round')return roundSettings(id?pack.rounds.find(r=>r.id===id):activeRound(),anchor);
 if(type==='theme'){const r=activeRound(),t=id?r?.themes.find(t=>t.id===id):activeTheme();return themeSettings(r,t,anchor);}
 if(type==='question'&&activeRound()?.type==='interlude')return interludePriceSettings(activeRound(),anchor);
 if(type==='question'&&activeRound()?.type==='final')return;
 const r=activeRound(),q=activeQuestion(),target=type==='pack'?pack:q;
 if(!target)return;
 const input=(label,field,value,attrs='')=>`<label>${label}<input name="${field}" value="${e(value)}" ${attrs}></label>`;
 dialog(type==='pack'?'Настройки пака':'Стоимость вопроса',`<form id="settings-form" data-type="${type}" data-id="${e(target.id)}" data-round="${r?.id||''}" class="settings-form">${type==='question'?numberField('Стоимость вопроса','price',q.price,{max:1000000,showLabel:false}):`${input('Автор','author',pack.author)}<label>Описание<textarea name="description">${e(pack.description)}</textarea></label><div class="form-row studio-pack-options">${numberField('Сложность','difficulty',pack.difficulty,{min:1,max:10,increment:1})}<div class="studio-language-group"><span class="studio-language-label">Язык вопросов</span><input type="hidden" name="language" value="${pack.language==='en-US'?'en-US':'ru-RU'}"><button type="button" class="studio-language studio-binary-switch" data-action="pack-language" aria-pressed="${pack.language==='en-US'}" aria-label="Язык вопросов: ${pack.language==='en-US'?'английский':'русский'}. Нажмите, чтобы переключить"><span class="studio-binary-thumb" aria-hidden="true"></span><span class="studio-binary-option" data-state="first">Русский</span><span class="studio-binary-option" data-state="second">English</span></button></div></div>`}<div class="dialog-footer">${btn('save-settings','Сохранить','primary','type="submit"')}</div></form>`,'',anchor||settingsButton(type,target.id));
 if(type==='pack')editableSettingsTitle('pack',pack.name);
}
function showValidation(forExport=false){const list=issues(pack,media);if(!list.length){if(forExport)return download();toast('Пак готов к игре!');return;}dialog('Немного доработаем пак',`<p class="dialog-description">Перед экспортом исправьте ${list.length} замечаний.</p><div class="issues-list">${list.map(x=>`<button data-action="go-issue" data-round="${x.round||''}" data-theme="${x.theme||''}" data-id="${x.question||''}"><span>!</span>${e(x.message)} <b>›</b></button>`).join('')}</div>`);}
async function download(){const b=$('[data-action="export"]');if(b)b.disabled=true;try{const bytes=await exportSIQ(pack,media),link=document.createElement('a'),href=URL.createObjectURL(new Blob([bytes],{type:'application/zip'}));link.href=href;link.download=siqFilename(pack.name);link.click();setTimeout(()=>URL.revokeObjectURL(href),10000);toast('Пак .siq готов. Загрузите его в SIGame.');trackGoal('pack_export');return true;}catch(err){toast(err.message);return false;}finally{if(b)b.disabled=false;}}
function pointPreviewHTML(q){
 const image=pointImage(q);
 if(pointAnswerError(q)||!media.has(image?.mediaId))return `<p>${e(pointAnswerError(q)||'Загрузите изображение для указания точки')}</p>`;
 return `<div class="studio-point-map"><img src="${url(image.mediaId)}" alt="${e(image.filename)}">${pointMarker(image.point,pointRadius(q))}</div>`;
}
function audiencePreviewHTML(){
 const q=activeQuestion();if(!q)return '';
 const marker=q.steps.findIndex(s=>s.type==='answer'),split=marker<0?q.steps.length:marker,questionSide=audienceMode==='question';
 let indices=(questionSide?q.steps.slice(0,split).map((_,i)=>i):q.steps.slice(split+1).map((_,i)=>split+1+i)).filter(i=>stepKind(q.steps[i])!=='replic'&&q.steps[i].type!=='answer');
 const standardAnswer=!questionSide&&revealMode(q)!=='custom';
 if(standardAnswer)indices=[];
 audienceIndex=Math.min(Math.max(0,indices.length-1),Math.max(0,audienceIndex));
 const content=q.type==='secretNoQuestion'?'<p class="screen-text">Кот без вопроса · начисление очков</p>':standardAnswer?(q.answerType==='point'?pointPreviewHTML(q):'<p class="screen-text">'+e(q.answer||'Ответ не указан')+'</p>'):indices.length?previewContent(q,indices[audienceIndex]):'<p class="screen-text">Нет содержимого</p>';
 const tabs=['question','answer'].map(mode=>btn('audience-mode',mode==='question'?'Вопрос':'Ответ','audience-mode','data-mode="'+mode+'" aria-pressed="'+(audienceMode===mode)+'"')).join('');
 return '<section class="workspace-audience" data-audience-preview aria-label="Экран зрителей"><div class="workspace-audience-header"><h2>Экран зрителей</h2><div class="workspace-audience-modes">'+tabs+'</div></div><div class="game-screen workspace-audience-screen"><div class="screen-header"><span>'+e(activeTheme()?.name||'')+'</span><b>'+e(activeRound()?.type==='final'?'Финал':q.price)+'</b></div><div class="screen-content">'+content+(questionSide&&q.options?'<div class="workspace-audience-options">'+q.options.map(o=>'<span>'+e(o.label)+' · '+e(o.text)+'</span>').join('')+'</div>':'')+'</div><div class="screen-brand">'+(questionSide?'ВОПРОС':'РАСКРЫТИЕ ОТВЕТА')+'</div></div><div class="workspace-audience-controls">'+btn('audience-prev','←','secondary',audienceIndex<=0?'disabled':'')+'<span>'+String(indices.length?audienceIndex+1:1)+' / '+String(Math.max(1,indices.length))+'</span>'+btn('audience-next','→','secondary',audienceIndex>=indices.length-1?'disabled':'')+btn('preview','Полный просмотр','secondary')+'</div></section>';
}
function refreshAudiencePreview(){
 const panel=$('[data-audience-preview]');if(!panel)return;
 const x=document.createElement('template');x.innerHTML=audiencePreviewHTML();panel.replaceWith(x.content.firstElementChild||document.createTextNode(''));
}
function showPreview(){
 if(activeQuestion()?.type==='secretNoQuestion')return toast('В этом типе кота нет показа вопроса. Получателю начисляются очки.');
 previewStageMotion.stop();
 const q=activeQuestion();
 if(!q?.steps.length)return toast('Сначала добавьте шаг в сценарий.');
 const error=pointAnswerError(q);if(error)return toast(error);
 previewDemo=createPreviewDemo(q,activeRound(),activeTheme());previewIndex=0;paintPreviewDialog();
}
function paintPreviewDialog(){
 const q=activeQuestion();if(!q)return;if(previewDemo?.questionId!==q.id)previewDemo=createPreviewDemo(q,activeRound(),activeTheme());
 previewReading();previewReading=()=>{};$('#dialog').querySelectorAll('audio,video').forEach(player=>player.pause());const wasPreview=$('#dialog').open&&$('#dialog').classList.contains('studio-preview-dialog'),frames=previewDemo.frames,frame=frames[previewIndex];if(!frame)return;
 const content=frame.showPoint?pointPreviewHTML(q):frame.board?previewBoardHTML(frame.board):frame.contentIndex!==undefined?previewContent(q,frame.contentIndex):frame.kind==='replic'?'':`<div class="demo-stage"><h3>${e(frame.scene||frame.title)}</h3></div>`;
 const playArea=`<div class="game-screen"><div class="screen-header"><span>${e(frame.title)}</span><b>${frame.board?'Игровое поле':activeRound().type==='final'?'Финал':specialLabel(q)||q.price}</b></div><div class="screen-content${frame.answerWindow&&q.options?' has-options':''}">${content}${frame.answerWindow&&q.options?`<div class="demo-options">${q.options.map(o=>`<span><b>${e(o.label)}</b> ${e(o.text)}</span>`).join('')}</div>`:''}</div><div class="screen-brand">${frame.answerWindow?'<span id="preview-countdown" role="timer"></span>':frame.reveal?'ПРАВИЛЬНЫЙ ОТВЕТ':'СВОЯ ИГРА ✦'}</div></div>${frame.kind==='replic'?`<section class="demo-showman-replic" aria-label="Слово ведущего" aria-live="polite"><header><strong>Слово ведущего</strong><button type="button" class="icon-button" data-dismiss-showman aria-label="Скрыть слово ведущего">×</button></header><p>${e(frame.replic)||'Добавьте реплику ведущего'}</p></section>`:''}<div class="demo-players" aria-label="Игроки">${frame.players.map((p,i)=>`<article class="demo-player" data-demo-player="${i}"><div class="demo-bubble-slot" aria-live="polite"></div><span class="demo-avatar">${previewAvatar}</span><strong>${p.name}</strong><b data-demo-score>${p.hidden?'######':p.score}</b></article>`).join('')}</div>`;
 if(!wasPreview){
  dialog('Предпросмотр вопроса',`<div class="demo-layout"><main class="demo-play-area">${playArea}</main><aside class="demo-sidebar" aria-label="Этапы предпросмотра"><h3>Этапы</h3><ol>${frames.map((f,i)=>previewStageHTML(f,i,{board:icon('grid'),stake:icon('auction')})).join('')}</ol><div class="demo-controls">${btn('play-prev','← Назад','secondary')}${btn('play-next','Далее →','primary','data-preview-next')}${btn('preview','↻ Начать заново','secondary')}</div></aside></div>`);
  $('#dialog').classList.add('studio-preview-dialog','studio-demo-dialog');
 }else $('#dialog .demo-play-area').innerHTML=playArea;
 const back=$('#dialog [data-action="play-prev"]'),next=$('#dialog [data-preview-next]');back.disabled=previewIndex===0;next.dataset.action=frame.finished?'close-dialog':'play-next';next.textContent=frame.finished?'Закрыть':'Далее →';
 previewStageMotion.show($('#dialog .demo-sidebar ol'),previewIndex);
 // The runner owns the answer frame, including its pauses. Reading is separate.
 if(frame.kind!=='replic')animatePreview(frame.answerWindow?null:frame.step);
 const stopShowman=mountPreviewShowman($('#dialog .demo-showman-replic'));
 const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches,screen=$('#dialog .game-screen');
 let bubbleMotions=[];
 const cancelBubbles=()=>{for(const m of bubbleMotions)m.cancel();bubbleMotions=[];};
 const clockFrame=frame.answerWindow?document.createElement('div'):null;
 if(clockFrame){clockFrame.className='preview-time-frame';clockFrame.innerHTML='<svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><rect x="1" y="1" width="98" height="98" pathLength="1"/></svg>';screen.append(clockFrame);}
 const stop=runDemoEvents(frame,{
  onEvent:event=>{
   cancelBubbles();if(event.boardSelection!==undefined){screen.querySelector('[data-demo-selected]')?.classList.toggle('is-selected',event.boardSelection);}if(event.exit){for(const bubble of $('#dialog').querySelectorAll('.demo-bubble')){if(reduced)bubble.remove();else bubbleMotions.push(bubble.animate([{opacity:1,transform:'none'},{opacity:0,transform:'translateY(-5px)'}],{duration:220,fill:'forwards'}));}return;}for(const slot of $('#dialog').querySelectorAll('.demo-bubble-slot'))slot.replaceChildren();
   event.players.forEach((p,i)=>{const player=$(`[data-demo-player="${i}"]`);if(!player)return;player.classList.toggle('is-active',event.popup?.player===i);const score=player.querySelector('[data-demo-score]'),text=p.hidden?'######':String(p.score);if(score.textContent!==text){score.textContent=text;if(!reduced)bubbleMotions.push(score.animate([{transform:'scale(1.15)',color:'#f4d578'},{transform:'none'}],{duration:400}));}});
   if(event.popup){const {player,text,verdict,delta}=event.popup,slot=$(`[data-demo-player="${player}"] .demo-bubble-slot`),bubble=document.createElement('div');bubble.className='demo-bubble '+(verdict||'');bubble.innerHTML=`<span>${e(text)}</span>${delta?`<b>${e(delta)}</b>`:''}`;slot.append(bubble);
    if(!reduced)bubbleMotions.push(bubble.animate(verdict==='wrong'?[{transform:'translateX(0)',opacity:.4},{transform:'translateX(-6px)',opacity:1,offset:.25},{transform:'translateX(6px)',offset:.5},{transform:'translateX(-3px)',offset:.75},{transform:'none',opacity:1}]:[{transform:'translateY(8px) scale(.94)',opacity:0},{transform:'none',opacity:1}],{duration:verdict?400:220,easing:'ease-out'}));
   }
  },
  onClock:(left,running)=>{if(!frame.answerWindow)return;const label=$('#preview-countdown');if(label)label.textContent=`${Math.ceil(left)} сек${running?'':' · пауза'}`;const rect=clockFrame.querySelector('rect');rect.style.strokeDashoffset=String(1-left/frame.clockSeconds);clockFrame.classList.toggle('is-paused',!running);},
  onDone:()=>{if((frame.answerWindow||frame.autoAdvance)&&$('#dialog').open&&$('#dialog').classList.contains('studio-demo-dialog'))actions['play-next']();}
 });
 const stopReading=previewReading;previewReading=()=>{stop();cancelBubbles();stopShowman();stopReading();};
 const player=$('#dialog audio, #dialog video');if(player)player.play().catch(()=>{});
}

function remove(type,id,ownerRoundId=activeRound()?.id){
 const fallback=type==='round'?activeRound():type==='theme'?activeTheme():activeQuestion();
 const target=settingsTarget(type,id||fallback?.id,ownerRoundId);
 if(!target)return;
 if(!confirm(`Удалить ${{round:'раунд со всеми темами',theme:'тему со всеми вопросами',question:'этот вопрос'}[type]}? Действие можно отменить.`))return;
 snapshot();
 if(type==='round')pack.rounds=pack.rounds.filter(r=>r.id!==target.id);
 const r=pack.rounds.find(r=>r.id===ownerRoundId);
 if(type==='theme')r.themes=r.themes.filter(t=>t.id!==target.id);
 if(type==='question'){const t=r.themes.find(t=>t.questions.some(q=>q.id===target.id));t.questions=t.questions.filter(q=>q.id!==target.id);}
 closeDialog();changed();
}

const actions={
 'workspace-migrate':()=>migrateWorkspace(),
 'workspace-open':b=>openWorkspaceDraft(b.dataset.id),
 'workspace-close':b=>closeWorkspaceTab(b.dataset.id),
 'workspace-library':()=>dialog('Мои паки',workspaceLibraryHTML(),btn('close-dialog','Закрыть','secondary')),
 'workspace-reports':()=>showWorkspaceReports(),
 'workspace-original':b=>showWorkspaceOriginal(b.dataset.id),
 'workspace-download-original':b=>downloadWorkspaceOriginal(b),
 'workspace-new':()=>startPack(initial(false),'Новый пак'),
 'workspace-rescue':()=>rescueWorkspace(),
 'audience-mode':b=>{audienceMode=b.dataset.mode;audienceIndex=0;refreshAudiencePreview();},
 'audience-prev':()=>{audienceIndex=Math.max(0,audienceIndex-1);refreshAudiencePreview();},
 'audience-next':()=>{audienceIndex++;refreshAudiencePreview();},
 'nudge-number':nudgeNumber,
 'close-dialog':()=>{cancelPendingImport();closeDialog();},
 'toggle-gif':b=>{
  const play=b.getAttribute('aria-pressed')!=='true';
  b.setAttribute('aria-pressed',String(play));
  b.querySelector('img').hidden=!play;b.querySelector('canvas').hidden=play;
  b.querySelector('span').textContent=play?'■ Стоп':'▶ GIF';
 },
 'import-skip-info':b=>resolveImportIssue(b,'skip-info'),
 'import-repair':b=>resolveImportIssue(b,'repair'),
 'import-clear':b=>resolveImportIssue(b,'clear'),
 'import-open':b=>openReviewedPack(b),
 'download-import-report':()=>downloadImportReport(),
 'toggle-answer-extra':b=>toggleAnswerExtra(b),
 'answer-entry-add':b=>answerEntryPopup(b),
 'answer-entry-edit':b=>answerEntryPopup(b,true),
 'answer-entry-delete':b=>saveAnswerEntry(b.closest('form'),true),
 'edit-step':b=>openStepEditor(b.dataset.id),
 'reveal-mode':b=>{const q=activeQuestion(),mode=b.dataset.mode;if(!q||!['standard','custom'].includes(mode)||revealMode(q)===mode)return;snapshot();closeStepEditor(true);revealMotion.run($('[data-reveal-content]'),()=>{setRevealMode(q,mode);b.closest('.studio-reveal-mode').dataset.second=String(mode==='custom');focused=false;const panel=$('[data-reveal-content]');if(panel)panel.innerHTML=revealContentHTML(q);document.querySelectorAll('[data-action="reveal-mode"]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.mode===mode)));changed(false);syncQuestionState();});b.focus({preventScroll:true});},
 'question-readiness':b=>questionReadinessPopup(b),
 'fix-readiness':b=>fixReadiness(b),
 'step-actions':b=>stepActions(b),
 'step-menu-up':b=>stepMenuAction(b,x=>moveStep(x,-1)),
 'step-menu-down':b=>stepMenuAction(b,x=>moveStep(x,1)),
 'step-menu-delete':b=>stepMenuAction(b,x=>actions['delete-step'](x)),
 'toggle-step-options':b=>{const options=b.closest('.studio-step-options');setStepOptions(options,!options.classList.contains('is-open'));},
 'close-step-editor':()=>closeStepEditor(),
'view-media':()=>openMediaLibrary(),
 'select-round':b=>{const r=pack.rounds.find(r=>r.id===b.dataset.id);if(!r)return;const saved=inWorkspace()?workspaceUI.selections[workspaceDoc.id]?.rounds?.[r.id]:null,t=r.themes.find(t=>t.id===saved?.themeId)||r.themes[0],q=t?.questions.find(q=>q.id===saved?.questionId)||t?.questions[0];select(r,t,q);render();},
 'board-question':b=>{themeId=b.dataset.theme;questionId=b.dataset.id;previewIndex=0;audienceMode='question';audienceIndex=0;render();if(inWorkspace()&&matchMedia('(max-width:760px)').matches)$('[data-audience-preview]')?.scrollIntoView({block:'nearest'});},
 'add-round':b=>roundPicker(b),'create-round':b=>createEditorRound(b.dataset.type),
 'add-theme':()=>{const r=activeRound();if(!r)return actions['add-round']();let t;try{t=newRoundTheme(pack,r);}catch(err){toast(err.message);return;}snapshot();r.themes.push(t);select(r,t,t.questions[0]);changed();if(r.type==='final'){const title=$('#final-theme-title');title?.focus({preventScroll:true});title?.select();}else settings('theme');},
 'add-question':()=>{const r=activeRound(),t=activeTheme();if(!t)return actions['add-theme']();if(!canAddQuestion(r,t))return;let price;try{price=newQuestionPrice(pack,r,t.questions.length);}catch(err){toast(err.message);return;}snapshot();const q=question(price);t.questions.push(q);questionId=q.id;changed();},
 'board-add-question':b=>{themeId=b.dataset.id;actions['add-question']();},
 'add-step':b=>{const q=activeQuestion();if(!q||b.dataset.section==='after'&&revealMode(q)!=='custom'||!['text','image','audio','video','replic'].includes(b.dataset.type))return;const st=step(b.dataset.type),next=insertScenarioStep(q.steps,st,b.dataset.section);if(next===q.steps)return;snapshot();q.steps=next;previewIndex=q.steps.indexOf(st);stepFocus=st.id;changed();const detail=$(`.studio-step[data-step="${st.id}"]`);detail?.scrollIntoView({block:'nearest'});
 if(st.type==='text')detail?.querySelector('textarea')?.focus();else detail?.querySelector('[data-action="upload"]')?.click();},
 'delete-step':b=>{const q=activeQuestion(),next=removeScenarioStep(q.steps,b.dataset.id);if(next===q.steps)return;snapshot();closeStepEditor(true);q.revealMode=revealMode(q);q.steps=next;changed();},
 'upload':b=>{uploadTarget={q:activeQuestion(),id:b.dataset.id};const s=uploadTarget.q.steps.find(s=>s.id===uploadTarget.id);$('#media-file').accept=({image:'.png,.jpg,.jpeg,.webp,.gif',audio:'.mp3,.wav,.ogg',video:'.mp4,.webm'})[s.type];$('#media-file').click();},
 'pack-language':b=>{
  const input=b.closest('form').elements.language,english=input.value!=='en-US';
  input.value=english?'en-US':'ru-RU';b.setAttribute('aria-pressed',String(english));
  b.setAttribute('aria-label',`Язык вопросов: ${english?'английский':'русский'}. Нажмите, чтобы переключить`);
 },
 'pack-settings':b=>settings('pack',null,b),'round-settings':b=>settings('round',b?.dataset.id,b),'theme-settings':b=>settings('theme',b?.dataset.id,b),'question-settings':b=>settings('question',null,b),
 'delete-round':b=>remove('round',b?.dataset.id),'delete-theme':b=>remove('theme',b?.dataset.id,b?.dataset.round||activeRound()?.id),'delete-question':()=>remove(activeRound()?.type==='final'&&activeTheme().questions.length===1?'theme':'question'),
 'use-final-rules':()=>{if(activeRound()?.type!=='final')return;snapshot();activeQuestion().type='simple';changed();},
 'cat-settings':()=>catSettingsDialog(),
 'cat-choice':b=>selectCatChoice(b),
 'answer-format':b=>changeFormat(b.dataset.type),
 'option-mode':changeOptionMode,
 'add-option':()=>editOptions('add'),
 'remove-option':b=>editOptions('remove',Number(b.dataset.index)),
 'question-type-picker':b=>questionTypePicker(b),
 'select-all-mode':b=>{
  const q=activeQuestion(),mode=b.dataset.type;
  if(!q||questionType(q)!=='forAll'||activeRound()?.type==='final'||!['all','firstCorrect'].includes(mode)||(q.completionMode||'all')===mode)return;
  closeStepEditor(true);snapshot();
  if(mode==='firstCorrect')q.completionMode=mode;else delete q.completionMode;
  focused=false;changed();
  focusMode('.studio-all-switch',mode,mode==='firstCorrect');
 },
 'select-auction-mode':b=>{
  const q=activeQuestion(),type=b.dataset.type;
  if(!q||!isAuction(q)||activeRound()?.type==='final'||!['stake','stakeAll'].includes(type)||questionType(q)===type)return;
  closeStepEditor(true);snapshot();q.type=type;focused=false;changed();
  focusMode('.studio-auction-switch',type,type==='stakeAll');
 },
 'select-question-type':b=>{const d=$('#dialog'),r=pack.rounds.find(r=>r.id===d.dataset.round),q=settingsTarget('question',d.dataset.question,d.dataset.round),type=b.dataset.type==='stake'&&q&&isAuction(q)?questionType(q):b.dataset.type;if(!q||r?.type==='final'||!Object.hasOwn(questionTypes,type))return;const different=questionType(q)!==type;const closing=closeDialog();if(different){snapshot();q.type=type;focused=false;changed();}closing.then(()=>$('#question-type')?.focus({preventScroll:true}));},
 'create-pack':()=>createPackForm(),
 'merge-packs':()=>openMerger(),
 'home':async()=>{if(inWorkspace()&&!await flushWorkspace())return;await saveQueue.catch(()=>{});screen='home';render();},
 'resume-pack':()=>enterEditor(),
 'open-demo':()=>openDemo(),
 'export':()=>showValidation(true),'import':()=>$('#import-file').click(),
 'undo':()=>{if(!history.length)return;if(stepPanelMode==='cat')closeStepEditor(true);future.push(structuredClone(pack));pack=history.pop();for(const q of questions(pack))q.steps=ensureAnswerStep(q.steps);changed();},'redo':()=>{if(!future.length)return;if(stepPanelMode==='cat')closeStepEditor(true);history.push(structuredClone(pack));pack=future.pop();for(const q of questions(pack))q.steps=ensureAnswerStep(q.steps);changed();},
 'preview':()=>showPreview(),

 'play-prev':()=>{previewIndex=Math.max(0,previewIndex-1);paintPreviewDialog();},'play-next':()=>{previewIndex=Math.min((previewDemo?.frames.length||1)-1,previewIndex+1);paintPreviewDialog();},
 'go-issue':b=>{closeDialog();if(!b.dataset.round)return settings('pack');roundId=b.dataset.round;themeId=b.dataset.theme;questionId=b.dataset.id;render();},
 'help':()=>dialog('Соберите свой хороший вечер',`<div class="help-content"><p><b>1. Постройте игровое поле</b><br>Создайте раунды и темы. Меняйте порядок раундов, перетаскивая их за ⠿ в верхней ленте; с клавиатуры — Alt + ← / → на ручке. В каждой теме уже есть пять слотов для вопросов.</p><p><b>2. Расскажите вопрос по шагам</b><br>Выберите обычный вопрос или аукцион. В настройках аукциона выберите открытые торги с одним отвечающим или скрытые ставки всех игроков. Добавьте текст, картинку, аудио или видео. Перетаскивайте шаги за ручку ⠿ или используйте стрелки. Шаг «Игроки отвечают» отделяет вопрос от раскрытия ответа.</p><p><b>3. Укажите правильный ответ</b><br>Добавьте допустимые формулировки и заметки ведущему.</p><p><b>4. Проверьте и скачайте .siq</b><br>Экспорт включает все медиафайлы. Откройте SIGame Online и выберите скачанный пак при создании игры.</p><p class="muted">Черновик хранится в этом браузере. Для резервной копии скачайте .siq. Импортируются обычные вопросы и аукционы SIQ 4 и 5, скрытые ставки всех игроков и коты SIQ 5; остальные специальные типы и скрипты пока не поддерживаются.</p><p><a href="https://github.com/VladimirKhil/SI/wiki/SIQ-file-format-version-5" target="_blank" rel="noreferrer">О формате SIQ ↗</a></p></div>`,btn('close-dialog','Всё понятно','primary'))
};
roundDrag=installRoundDrag({onMove:({id,beforeId})=>{
 if(screen==='setup'){const detail={id,beforeId,accepted:false};$('#sm-flow')?.dispatchEvent(new CustomEvent('setup-round-move',{detail}));return detail.accepted;}
 if(screen!=='editor')return false;
 const next=reorderRounds(pack.rounds,id,beforeId);if(next===pack.rounds)return false;
 snapshot();pack.rounds=next;focused=false;changed(false);
 // Preserve the selected question, open panels, focus and all workspace scroll positions.
 next.forEach((r,i)=>{const number=$(`.studio-round-item[data-round-id="${r.id}"] [data-round-number]`);if(number)number.textContent=r.type==='final'?'⚑':r.type==='interlude'?'♪':String(i+1).padStart(2,'0');});
 toast(`«${next.find(r=>r.id===id).name}»: позиция ${next.findIndex(r=>r.id===id)+1} из ${next.length}`);return true;
}});
installStepDrag({getQuestion:()=>screen==='editor'?activeQuestion():null,onMove:({id,beforeId,questionId})=>{const q=activeQuestion();if(q?.id!==questionId)return;const next=reorderSteps(q.steps,id,beforeId);if(next===q.steps||!canReorderScenario(q,next))return;snapshot();q.revealMode=revealMode(q);q.steps=next;changed();toast('Порядок шагов изменён');}});
function moveStep(b,delta){const q=activeQuestion(),a=q.steps,i=a.findIndex(s=>s.id===b.dataset.id);if(i<0||i+delta<0||i+delta>=a.length)return;const next=[...a];[next[i],next[i+delta]]=[next[i+delta],next[i]];if(!canReorderScenario(q,next))return;snapshot();q.revealMode=revealMode(q);q.steps=next;changed();}
document.addEventListener('click',ev=>{const b=ev.target.closest('[data-action]');if(panelMotion.isClosing($('#dialog'))&&b?.closest('#dialog'))return;if(panelMotion.isClosing(stepWindow)&&b?.closest('#step-editor'))return;if(!b||b.disabled||b.type==='submit'&&b.closest('form'))return;if(b.tagName==='A')ev.preventDefault();actions[b.dataset.action]?.(b);});
document.addEventListener('submit',ev=>{if(panelMotion.isClosing($('#dialog'))&&ev.target.closest('#dialog')){ev.preventDefault();return;}if(ev.target.id==='cat-settings-form'){ev.preventDefault();return;}if(ev.target.id==='answer-entry-form'){ev.preventDefault();saveAnswerEntry(ev.target);return;}if(ev.target.id!=='settings-form')return;ev.preventDefault();const form=ev.target,type=form.dataset.type,target=settingsTarget(type,form.dataset.id,form.dataset.round);if(!target){toast('Объект больше не существует. Откройте настройки заново.');return;}const values=new FormData(form);
 if(type==='interlude-price'){
  const raw=values.get('questionPrice'),settings={type:'interlude',questionPrice:raw===null||String(raw).trim()===''?NaN:Number(raw)};
  const error=roundSettingsError(target,settings);if(error){toast(error);return;}
  snapshot();applyRoundSettings(target,settings);
 }else if(type==='theme'){
  const owner=pack.rounds.find(r=>r.id===form.dataset.round),name=String(values.get('name')||'').trim();
  if(!name){toast('Введите название темы.');return;}
  const count=owner.type==='final'?target.questions.length:Number(values.get('questionCount'));
  let next;try{next=resizedThemeQuestions(pack,owner,target,count);}catch(error){toast(error.message);return;}
  snapshot();target.name=name;target.questions=next;
 }else if(type==='round'){
  const settings={name:String(values.get('name')).trim(),type:target.type,questionPrice:values.get('questionPrice')===null||String(values.get('questionPrice')).trim()===''?NaN:Number(values.get('questionPrice')),priceMultiplier:values.has('autoMultiplier')?null:values.get('priceMultiplier')===null||String(values.get('priceMultiplier')).trim()===''?NaN:Number(values.get('priceMultiplier'))};
  if(!settings.name){toast('Введите название раунда.');return;}
  const error=roundSettingsError(target,settings);if(error){toast(error);return;}
  snapshot();applyRoundSettings(target,settings);
 }else{
  if(type==='pack'&&!String(values.get('name')||'').trim()){toast('Введите название пака.');return;}
  if(type==='pack'){
   const difficulty=Number(values.get('difficulty'));
   if(!Number.isInteger(difficulty)||difficulty<1||difficulty>10){toast('Укажите сложность от 1 до 10.');return;}
   if(!['ru-RU','en-US'].includes(values.get('language'))){toast('Выберите язык вопросов.');return;}
  }
  // A stale question-price form cannot override the interlude's shared price.
  const owner=pack.rounds.find(r=>r.id===form.dataset.round);
  if(type==='question'&&owner?.type==='interlude'){toast('Откройте стоимость вопроса заново, чтобы изменить цену всех вопросов интерлюдии.');return;}
  snapshot();for(const [key,value]of values)target[key]=['price','difficulty'].includes(key)?Number(value):value.trim();
 }
 closeDialog();changed();});
function syncQuestionState(){const q=activeQuestion();if(!q)return;syncNumericAnswer(q);const standard=$('[data-standard-answer]');if(standard)standard.textContent=q.answerType==='point'?pointSummary(q):q.answer||answerPrompt(q);
for(const st of q.steps){const card=$(`.studio-step[data-step="${st.id}"]`);if(!card)continue;
 for(const input of card.querySelectorAll('textarea[data-step-field]')){
  const value=st[input.dataset.stepField]||'';
  if(input!==document.activeElement&&input.value!==value){input.value=value;fitText(input);}
 }
 card.querySelector('.studio-event-summary').textContent=stepSummary(st);card.querySelector('.step-timing').textContent=stepTiming(st);if(st.type==='answer')card.querySelector('.studio-step-label').textContent=answerLabel(q,activeRound());}const bad=issues(pack,media).some(x=>x.question===q.id);const cell=$(`.studio-question-cell[data-id="${q.id}"]`);if(cell){cell.classList.toggle('complete',!bad);cell.title=cellTitle(q);}}

document.addEventListener('change',ev=>{
 if(ev.target.matches('[name="correct-option"]'))editOptions('choose',Number(ev.target.value));
});
document.addEventListener('input',ev=>{
 const el=ev.target;if(!el.matches('[data-option],[data-option-key]'))return;
 const q=activeQuestion(),index=Number(el.dataset.optionKey??el.dataset.option),option=q?.options?.[index];if(!option)return;
 if(!focused){snapshot();focused=true;}
 const rows=el.closest('.studio-options');
 if(el.hasAttribute('data-option-key')){
  renameOption(q,index,el.value);
  const invalid=invalidOptionLabels(q.options);
  for(const field of rows.querySelectorAll('[data-option-key]'))field.setAttribute('aria-invalid',String(invalid.has(Number(field.dataset.optionKey))));
 }else{
  option.text=el.value;
  if(selectedOptionIndex(q)===index)q.answer=option.text;
  syncOptionDuplicates(q.options,rows);
 }
 $('[data-option-error]').textContent=optionError(q);changed(false);syncQuestionState();
});
document.addEventListener('click',placePoint);
document.addEventListener('keydown',placePoint);
document.addEventListener('input',ev=>{
 const control=ev.target;if(control.id!=='point-radius')return;
 const q=activeQuestion();if(q.answerType!=='point')return;
 if(!control.dataset.editing){snapshot();control.dataset.editing='true';}
 q.pointDeviation=Number(control.value)/100;
 control.setAttribute('aria-valuetext',control.value+'% высоты изображения');
 control.nextElementSibling.textContent=control.value+'%';
 focused=false;syncPoint(q);changed(false);syncQuestionState();
});
document.addEventListener('change',ev=>{if(ev.target.id==='point-radius')delete ev.target.dataset.editing;});

document.addEventListener('focusin',ev=>{if(ev.target.matches('[data-option],[data-option-key],[data-field],[data-step-field],[data-theme-field],#cat-settings-form input'))focused=false;});
document.addEventListener('input',ev=>{const form=ev.target.closest('#cat-settings-form');if(form)saveCatSettings(form,ev.target.name);});
document.addEventListener('input',ev=>{if(ev.target.id==='answer-entry-input')ev.target.setCustomValidity('');const el=ev.target,q=activeQuestion();if(!q||!el.matches('[data-field],[data-step-field]'))return;if(!focused){snapshot();focused=true;}if(el.dataset.field)q[el.dataset.field]=el.value;else{const s=q.steps.find(s=>s.id===el.dataset.id);s[el.dataset.stepField]=el.type==='checkbox'?el.checked:el.type==='range'?Math.max(Number(el.min)||1,Math.min(60,Math.round(Number(el.value)||1))):el.value;if(el.dataset.stepField==='caption'){if(s.caption.trim()&&s.duration===1)s.duration=2;const slider=stepWindow.querySelector('[data-step-field="duration"]');if(slider){slider.min=s.caption.trim()?'2':'1';slider.value=s.duration;}const scale=stepWindow.querySelector('.studio-duration-scale span');if(scale)scale.textContent=(s.caption.trim()?'2':'1')+' сек';}}if(['duration','caption'].includes(el.dataset.stepField)){const out=$(`.studio-duration-value[data-id="${el.dataset.id}"]`);if(out)out.textContent=`${q.steps.find(st=>st.id===el.dataset.id).duration} сек`;}changed(false);syncQuestionState();});
document.addEventListener('change',ev=>{const el=ev.target;if(!el.matches('[name="autoMultiplier"]'))return;const input=el.closest('form').elements.priceMultiplier;const reveal=input.closest('.studio-multiplier-reveal');input.disabled=el.checked;reveal.classList.toggle('is-open',!el.checked);reveal.inert=el.checked;reveal.setAttribute('aria-hidden',String(el.checked));if(el.checked)input.value=el.dataset.autoValue;syncNumberControls(el.closest('form'));});
document.addEventListener('change',ev=>{const el=ev.target;if(!el.matches('[data-duration-toggle]'))return;const q=activeQuestion(),st=q?.steps.find(st=>st.id===el.dataset.id);if(!st)return;snapshot();if(el.checked)st.duration=Math.max(st.type==='image'&&st.caption?.trim()?2:1,st.customDuration||10);else{st.customDuration=st.duration;st.duration=0;}focused=false;el.closest('.studio-duration').outerHTML=durationControl(st,q.steps.indexOf(st));changed(false);syncQuestionState();});
document.addEventListener('change',ev=>{if(ev.target.matches('[data-option],[data-option-key],[data-field],[data-step-field],[data-theme-field]')){focused=false;}});
document.addEventListener('keydown',ev=>{if((ev.metaKey||ev.ctrlKey)&&ev.key.toLowerCase()==='z'&&!ev.target.matches('input,textarea')&&!$('#dialog').open&&screen==='editor'){ev.preventDefault();actions[ev.shiftKey?'redo':'undo']();}});
$('#dialog').addEventListener('close',()=>{if($('#dialog').open)return;previewStageMotion.stop();previewReading();disposeMediaLibrary();disposeMediaLibrary=()=>{};importMotion.stop($('#dialog'));if(!importingPack)pendingImport=null;clearSettingsAnchor();stopPreviewTimer();$('#dialog').querySelectorAll('audio,video').forEach(player=>player.pause());});
$('#dialog').addEventListener('cancel',ev=>{ev.preventDefault();if($('#dialog').classList.contains('import-review-dialog'))cancelPendingImport();closeDialog();});
// A click on the transparent backdrop dismisses compact settings, not clicks inside or text selection dragged outside.
let compactPointerOutside=false;
function outsideCompactDialog(ev){const d=$('#dialog'),r=d.getBoundingClientRect();return d.open&&d.classList.contains('studio-settings-popover')&&ev.target===d&&(ev.clientX<r.left||ev.clientX>r.right||ev.clientY<r.top||ev.clientY>r.bottom);}
$('#dialog').addEventListener('pointerdown',ev=>{compactPointerOutside=outsideCompactDialog(ev);});
$('#dialog').addEventListener('click',ev=>{if(compactPointerOutside&&outsideCompactDialog(ev))closeDialog();compactPointerOutside=false;});
$('#media-file').addEventListener('change',async ev=>{const file=ev.target.files[0];ev.target.value='';if(!file||!uploadTarget)return;if(file.size>100*1024*1024)return toast('Выберите файл до 100 МБ');const {q,id}=uploadTarget,s=q.steps.find(s=>s.id===id);if(!s)return;const current=()=>questions(pack).includes(q)&&q.steps.includes(s);if(!current())return toast('Загрузка отменена: вопрос или шаг изменён.');const allowed={image:['png','jpg','jpeg','webp','gif'],audio:['mp3','wav','ogg'],video:['mp4','webm']};if(!allowed[s.type].includes(file.name.split('.').pop().toLowerCase()))return toast('Формат файла не подходит для этого шага');const mediaId=uid();pendingMedia.add(mediaId);try{if(inWorkspace())await workspaceClient.storeMedia(file);else await storage.putMedia(mediaId,file);if(!current())return toast('Загрузка отменена: вопрос или шаг изменён.');snapshot();media.set(mediaId,file);delete s.point;s.mediaId=mediaId;s.filename=file.name;s.value='';changed();toast('Файл добавлен и сохранён на NUC');}catch{toast('Не удалось сохранить файл. Проверьте доступность и свободное место NUC.');}finally{pendingMedia.delete(mediaId);}});
let importingPack=false,pendingImport=null,queuedImport=null;
function settleImportQueue(){if(!inWorkspace())return;updateWorkspaceTabs();if(queuedImport){const file=queuedImport;queuedImport=null;if(!pendingImport)queueMicrotask(()=>openPackFile(file));else toast('Сначала завершите проверку текущего пака, затем откройте следующий.');}}
function importReportData(state,details={}){return {issueCount:state?.issues?.length||0,issues:(state?.issues||[]).slice(0,120).map(i=>({code:String(i.code||'unknown').slice(0,100),location:String(i.location||'').slice(0,180),message:String(i.message||'').slice(0,500)})),summary:state?.summary||{},...details};}
async function finalizeOriginal(session,status,report){
 if(!inWorkspace()||!session?.retain)return null;
 if(!session.attempt||session.attemptFinalized){session.attempt=await workspaceClient.beginImport(session.file,{retain:true});session.attemptFinalized=false;}
 await workspaceClient.finishImport(session.attempt.id,{status,report});session.attemptFinalized=true;
 return session.attempt.id;
}
function cancelPendingImport(){
 const session=pendingImport;pendingImport=null;
 if(session?.attempt&&!session.attemptFinalized)workspaceClient.cancelImport(session.attempt.id,{report:{reason:'cancelled'}}).catch(error=>toast('Отчёт не сохранён: '+error.message));
}
async function reportImportFailure(session,error){if(session?.attempt&&(!session.attemptFinalized||session.acceptedOriginal&&!session.draftCreated))try{await finalizeOriginal(session,'failed',importReportData({issues:error?.issues||[]},{reason:String(error?.message||'failed').slice(0,300)}));}catch(err){toast('Отчёт не сохранён: '+err.message);}}

async function showImportReview(session,state,{row=null}={}){
 const d=$('#dialog'),updating=d.open&&d.classList.contains('import-review-dialog');
 const valid=()=>pendingImport===session&&d.open&&d.classList.contains('import-review-dialog')&&!panelMotion.isClosing(d);
 const renderReview=()=>{
  session.state=state;
  const scroll=$('.import-problems')?.scrollTop||0,ready=Boolean(state.result);
  const body=ready?importReadyHTML(state,session.filename):importReportHTML(state.error,session.filename,{interactive:true,revision:state.revision,notice:state.notice,outcome:state.outcome});
  const footer=btn('close-dialog','Отмена','secondary')+(ready?btn('import-open','Открыть пак','primary',`data-revision="${state.revision}"`):'');
  dialog(ready?'Пак готов к открытию':'Проблемы импорта',`<div class="import-review-body">${body}</div>`,footer);
  d.classList.add('import-review-dialog');const list=$('.import-problems');if(list)list.scrollTop=scroll;
 };
 if(updating)await importMotion.update(d,renderReview,{row:state.outcome==='success'?row:null,valid});
 else if(pendingImport===session){renderReview();panelMotion.open(d);await importMotion.enter(d);}
}
async function openReviewedPack(button){
 const session=pendingImport;
 if(!session?.state?.result||importingPack||Number(button.dataset.revision)!==session.state.revision)return;
 importingPack=true;const label=button.textContent;button.disabled=true;button.setAttribute('aria-busy','true');button.textContent='Открываем…';
 try{await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));if(pendingImport===session)await finishImport(session,session.state);}
 catch(error){await reportImportFailure(session,error);dialog('Не удалось открыть пак',importFailureReport(error,session.filename,session.fileSize),btn('close-dialog','Понятно','primary'));}
 finally{importingPack=false;settleImportQueue();if(button.isConnected){button.disabled=false;button.removeAttribute('aria-busy');button.textContent=label;}}
}
async function finishImport(session,state){
 const result=state.result;if(pendingImport!==session)return;
 const warnings=await verifyImportHashes(result);if(warnings.length&&!confirm(warnings.map(w=>w.message).join('\n')+'\nПродолжить импорт копии?')){cancelPendingImport();closeDialog();return;}
 const incoming=questions(result.pack);
 const filled=incoming.filter(q=>q.steps.some(st=>st.mediaId||st.value?.trim())).length;
 if(!filled&&!incoming.some(q=>q.type==='secretNoQuestion'||q.answer?.trim()||q.wrong?.trim()||q.alternatives?.trim()))throw Error('В паке нет текста вопросов, ответов или медиа. Проверьте исходный .siq. Пустая копия не заменит черновик.');
 if(inWorkspace()){
  if(!await flushWorkspace())throw Error('Сначала сохраните изменения текущего пака.');
  const originalImportId=await finalizeOriginal(session,'accepted',importReportData(state,{questions:incoming.length,media:result.media.size,warnings:warnings.map(w=>({code:w.code,count:w.count})),repairs:result.repairs?.length||0}));session.acceptedOriginal=Boolean(originalImportId);
  if(pendingImport!==session)return;
  for(const q of incoming)q.steps=ensureAnswerStep(q.steps);
  await createWorkspaceDraft(result.pack,result.media,originalImportId);session.draftCreated=true;
  pendingImport=null;await closeDialog(true);await importMotion.revealEditor($('#app'));toast('Пак открыт отдельным черновиком');return;
 }
 if(hasDraft&&!confirm(`Прочитано вопросов с содержимым: ${filled} из ${incoming.length}. С ответами: ${incoming.filter(q=>q.answer?.trim()).length}. Медиа: ${result.media.size}.\nОткрыть «${result.pack.name}» вместо черновика «${pack.name}»? Для отдельной копии сначала скачайте текущий пак. Замену можно отменить в редакторе.`)){pendingImport=null;closeDialog();return;}
 for(const id of result.media.keys())pendingMedia.add(id);
 try{
 await loadMedia();if(pendingImport!==session)return;
 let count=0;
 for(const [id,blob]of result.media){
  if(pendingImport!==session)return;
  const status=`Сохраняем медиа на NUC · ${++count} из ${result.media.size}`;
  const button=$('#dialog[open] [data-action="import-open"]');
  if(button)button.textContent=status;else toast(status);
  await storage.putMedia(id,blob);
 }
 if(pendingImport!==session)return;
 if($('#dialog').classList.contains('import-review-dialog')){await closeDialog();if(pendingImport!==session)return;}
 snapshot();pack=result.pack;for(const q of questions(pack))q.steps=ensureAnswerStep(q.steps);
 for(const [id,blob]of result.media)media.set(id,blob);
 select(pack.rounds[0],pack.rounds[0]?.themes[0],pack.rounds[0]?.themes[0]?.questions[0]);screen='editor';pendingImport=null;closeDialog();changed();await importMotion.revealEditor($('#app'));toast(session.edited?'Ошибки импорта устранены. Пак открыт.':'Пак открыт');trackGoal('pack_import');
 }finally{for(const id of result.media.keys())pendingMedia.delete(id);}
}
async function resolveImportIssue(button,action){
 const session=pendingImport;if(!session||importingPack)return;
 const issue=session.state.issues[Number(button.dataset.index)];
 if(action==='clear'&&!confirm(`${issue.location}\nУдалить ${issue.target.kind==='round'?'все вопросы и ответы раунда':'содержимое вопроса и ответ'} из импортируемой копии? Для сохранения содержимого нажмите «Отмена».`))return;
 importingPack=true;const label=button.textContent;button.disabled=true;button.setAttribute('aria-busy','true');button.textContent=action==='clear'?'Очищаем…':'Применяем…';
 try{
  await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));if(pendingImport!==session)return;
  const state=session.review.apply(Number(button.dataset.index),action,Number(button.dataset.revision));
  if(!state||pendingImport!==session)return;
  session.edited=true;
  await showImportReview(session,state,{row:button.closest('li')});
 }catch(error){await reportImportFailure(session,error);dialog('Не удалось открыть пак',importFailureReport(error,session.filename,session.fileSize),btn('close-dialog','Понятно','primary'));}
 finally{importingPack=false;settleImportQueue();if(button.isConnected){button.disabled=false;button.removeAttribute('aria-busy');button.textContent=label;}}
}
function importFailureReport(error,filename,fileSize=0){
 const issues=error?.issues?.length?error.issues:[{location:'Импорт',code:error?.code||'operation-failed',message:error?.message||'Неизвестная ошибка'}];
 pendingImport={filename,fileSize,state:{error,issues}};
 return importReportHTML({issues},filename,{downloadReport:true});
}
function downloadImportReport(){
 const session=pendingImport,state=session?.state;if(!state)return toast('Отчёт недоступен: повторите импорт файла.');
 const issues=state.error?.issues?.length?state.error.issues:state.issues||[];
 const lines=['SIGameMaker — отчёт импорта',`Файл: ${session.filename}`,`Размер: ${session.fileSize||'неизвестен'} байт`,`Время: ${new Date().toISOString()}`,`Причин: ${issues.length}`,''];
 issues.forEach((issue,index)=>lines.push(`${index+1}. [${issue.code||'unknown'}] ${issue.location||'Файл'}`,`   ${issue.message||'Нет описания'}`,`   Автоисправление: ${issue.canRepair?'доступно':issue.canSkipInfo?'можно пропустить только сведения':'недоступно'}`));
 const blob=new Blob([lines.join('\n')+'\n'],{type:'text/plain;charset=utf-8'}),href=URL.createObjectURL(blob),link=document.createElement('a');
 link.href=href;link.download=`${session.filename.replace(/\.siq$/i,'').replace(/[^\p{L}\p{N}._-]+/gu,'-')||'siq'}-import-report.txt`;link.click();setTimeout(()=>URL.revokeObjectURL(href),1000);toast('Отчёт содержит имена файлов и сообщения об ошибках. Проверьте его перед отправкой.');
}
async function openPackFile(file){
 if(!file)return;if(importingPack){if(inWorkspace()){queuedImport=file;toast('Следующий пак будет открыт после текущего.');}return;}
 if(!/\.siq$/i.test(file.name))return toast('Выберите файл пака в формате .siq');
 if(file.size>250*1024*1024)return dialog('Не удалось открыть пак',importReportHTML(new Error('Пак больше 250 МБ. Разделите его на несколько паков.'),file.name),btn('close-dialog','Понятно','primary'));
 importingPack=true;pendingImport=null;if(inWorkspace())updateWorkspaceTabs();
 try{
  const session={filename:file.name,fileSize:file.size,file,edited:false,retain:inWorkspace()&&workspaceUI.retain};
  pendingImport=session;
  if(session.retain)session.attempt=await workspaceClient.beginImport(file,{retain:true});
  session.review=createImportReview(new Uint8Array(await file.arrayBuffer()));
  const state=session.review.scan();session.state=state;
  if(state.result)await finishImport(session,state);
  else {if(session.retain)await finalizeOriginal(session,state.issues.some(i=>i.target||i.canRepair||i.canSkipInfo)?'review':'failed',importReportData(state));await showImportReview(session,state);}
 }catch(error){await reportImportFailure(pendingImport,error);dialog('Не удалось открыть пак',importFailureReport(error,file.name,file.size),btn('close-dialog','Понятно','primary'));}
 finally{importingPack=false;settleImportQueue();}
}
$('#import-file').addEventListener('change',ev=>{const file=ev.target.files[0];ev.target.value='';openPackFile(file);});
installWelcomeDrop({enabled:()=>screen==='home'&&!$('#dialog').open&&!importingPack,onFile:openPackFile,onError:toast});
window.addEventListener('beforeunload',ev=>{if(!storageOK||saveRevision>savedRevision){ev.preventDefault();ev.returnValue='';}});
async function loadMedia(){if(inWorkspace()||mediaLoaded)return;if(!storageOK&&!hasDraft){mediaLoaded=true;return;}try{media=await storage.getMedia((i,total)=>{
 const button=$('[data-action="resume-pack"] .draft-continue');if(button&&opening)button.textContent=`Загрузка медиа · ${i} из ${total}`;
 });mediaLoaded=true;}catch(error){storageOK=false;toast(error.message||'Не удалось восстановить медиафайлы черновика.');throw error;}}
function ensurePackAnswers(){let repaired=false;for(const q of questions(pack)){const next=ensureAnswerStep(q.steps);if(next!==q.steps){if(!repaired)snapshot();repaired=true;q.steps=next;}}return repaired;}
async function enterEditor(){if(opening)return;opening=true;try{await loadMedia();const repaired=ensurePackAnswers();screen='editor';if(repaired)changed();else render();await importMotion.revealEditor($('#app'));trackGoal('draft_resume');}catch(err){if(screen==='home')render();toast(err.message);}finally{opening=false;}}
function createPackForm(){setupEntryOrigin=$('[data-action="create-pack"]')?.getBoundingClientRect()||null;setupEntryScene=captureSetupHome($('.welcome-page'));if($('#dialog').open)closeDialog(true);screen='setup';render();window.scrollTo(0,0);}
async function startPack(next,name,isDemo=false){if(opening)return;opening=true;try{if(inWorkspace()){next.name=name;for(const q of questions(next))q.steps=ensureAnswerStep(q.steps);await createWorkspaceDraft(next);closeDialog();if(!isDemo)trackGoal('pack_create');return;}await loadMedia();if(hasDraft)snapshot();next.name=name;pack=next;for(const q of questions(pack))q.steps=ensureAnswerStep(q.steps);select(pack.rounds[0],pack.rounds[0]?.themes[0],pack.rounds[0]?.themes[0]?.questions[0]);closeDialog();screen='editor';changed();await importMotion.revealEditor($('#app'));if(!isDemo)trackGoal('pack_create');}catch(err){toast(err.message);}finally{opening=false;}}
async function openDemo(){if(!inWorkspace()&&hasDraft&&!confirm(`Открыть пример вместо черновика «${pack.name}»? Для отдельной копии сначала скачайте текущий пак. Замену можно отменить в редакторе.`))return;await startPack(initial(true),'Хороший вечер',true);}
if(inWorkspace()){
 pack=initial(false);mediaLoaded=true;
 const id=workspaceCatalog.find(d=>d.id===workspaceUI.active&&!workspaceUI.closed.includes(d.id))?.id||workspaceCatalog.find(d=>!workspaceUI.closed.includes(d.id))?.id;
 if(id)try{applyWorkspaceDoc(await workspaceClient.load(id));}catch(error){toast(error.message);screen='home';render();}
 else render();
 startWorkspaceWatch();
}else{
try{await storage.openDB();const draft=await storage.getDraft();hasDraft=!!draft;pack=draft||initial(false);if(draft)questions(pack).forEach(restoreQuestionDraft);}catch{pack=initial(false);storageOK=false;toast('Хранилище NUC недоступно. Скачивайте .siq для сохранения работы.');}if(storageOK&&!hasDraft&&await tryAutomaticRecovery(storage,location.origin,location.search)){const recovered=await storage.getDraft();if(recovered){pack=recovered;hasDraft=true;questions(pack).forEach(restoreQuestionDraft);}toast('Черновики перенесены со старого адреса.');}const legacyEntry=storageOK?await planLegacyEntry(storage,location.origin,location.search):null;if(legacyEntry&&!legacyEntry.hasDrafts){location.replace(legacyEntry.target+'/');await new Promise(()=>{});}if(storageOK)try{await storage.pruneMedia([pack]);}catch{storageOK=false;toast('Не удалось прочитать данные NUC. Скачайте резервную копию пака.');}select(pack.rounds[0],pack.rounds[0]?.themes[0],pack.rounds[0]?.themes[0]?.questions[0]);render();
if(legacyEntry?.hasDrafts)offerLegacyMove({target:legacyEntry.target,storage});
}



function fitText(el){
 if(!el.matches('#correct-answer,.studio-step-text'))return;
 const style=getComputedStyle(el),measure=document.createElement('textarea');
 for(const key of ['fontFamily','fontSize','fontWeight','fontStyle','lineHeight','letterSpacing','paddingTop','paddingBottom','paddingLeft','paddingRight','borderTopWidth','borderBottomWidth','borderLeftWidth','borderRightWidth','boxSizing','wordBreak','overflowWrap'])measure.style[key]=style[key];
 Object.assign(measure.style,{position:'fixed',left:'-10000px',top:'0',width:el.getBoundingClientRect().width+'px',height:'0',minHeight:'0',maxHeight:'none',visibility:'hidden',overflow:'hidden'});measure.tabIndex=-1;measure.setAttribute('aria-hidden','true');measure.value=el.value;document.body.append(measure);
 const next=Math.min(320,Math.max(el.id==='correct-answer'?44:36,measure.scrollHeight+parseFloat(style.borderTopWidth)+parseFloat(style.borderBottomWidth)));measure.remove();if(el.style.height!==next+'px')el.style.height=next+'px';
}
document.addEventListener('input',ev=>{if(ev.target.matches('#correct-answer,.studio-step-text'))fitText(ev.target);});
const textSizing=new MutationObserver(()=>document.querySelectorAll('#correct-answer,.studio-step-text').forEach(fitText));textSizing.observe($('#app'),{childList:true,subtree:true});textSizing.observe(stepWindow,{childList:true,subtree:true});
window.addEventListener('resize',()=>document.querySelectorAll('#correct-answer,.studio-step-text').forEach(fitText));
function animatePreview(st){
 const screen=$('#dialog .game-screen'),content=screen?.querySelector('.screen-content'),text=content?.querySelector('.screen-text');if(!screen)return;
 if(matchMedia('(prefers-reduced-motion: reduce)').matches)return;
 content.animate([{opacity:0,transform:'translateY(8px)'},{opacity:1,transform:'none'}],{duration:260,easing:'ease-out'});
 let timer;const animations=[];
 if(st?.type==='text'&&text&&text.textContent.length<=10000){const chars=Array.from(text.textContent);text.replaceChildren(...chars.map(char=>{const span=document.createElement('span');span.textContent=char;span.style.visibility='hidden';return span;}));let index=0;timer=setInterval(()=>{for(let n=0;n<2&&index<text.children.length;n++)text.children[index++].style.visibility='visible';if(index===text.children.length)clearInterval(timer);},40);}
 if(st?.type==='answer'){screen.classList.add('is-answering');const frame=document.createElement('div');frame.className='preview-time-frame';frame.innerHTML='<svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><rect x="1" y="1" width="98" height="98" pathLength="1"/></svg>';screen.append(frame);animations.push(frame.querySelector('rect').animate([{strokeDashoffset:0},{strokeDashoffset:1}],{duration:(st.duration||10)*1000,fill:'forwards',easing:'linear'}));}
 previewReading=()=>{clearInterval(timer);for(const animation of animations)animation.cancel();};
}

window.addEventListener('resize',()=>truncatePreviewSummaries($('#dialog .demo-sidebar ol')));

document.addEventListener('change',ev=>{if(ev.target.matches('[data-workspace-retain]')){workspaceUI.retain=ev.target.checked;writeWorkspaceUI();}});
document.addEventListener('input',ev=>{const control=ev.target.closest('.studio-number-control');if(control)syncNumberControls(control.parentElement);});

document.addEventListener('input',event=>{if(event.target.matches('[data-theme-field="name"]'))saveFinalThemeName(event.target);});
