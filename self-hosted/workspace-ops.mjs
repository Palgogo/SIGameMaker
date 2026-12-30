// The workspace server owns locking, target revision checks, blob existence,
// persistence and history. This pure helper never mutates any input snapshot.
import {createHash} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {answerFormat,catSettings,catSettingsError,isAnswerInteger,questionType,questionTypes,roundOrderError,selectOption,setAnswerFormat,invalidOptionLabels,duplicateOptionIndices,optionError,validQuestionPrice,questionAnswerEntries,setQuestionAnswerEntries,answerEntries} from './web/model.js';
import {pointAnswerError,pointImage} from './web/point.js';
import {priceSettings,roundMultiplier} from './web/pricing.js';
import {editMediaOperation} from './workspace-media.mjs';
import {revealMode,setRevealMode} from './web/scenario.js';

const MAX_OPS=128, MAX_TEXT=1024*1024, MAX_ID=256;
const SHA256=/^[a-f0-9]{64}$/, ROUND_TYPES=['standard','interlude','final'];
export class WorkspaceOperationError extends Error {
  constructor(code,message,status=400,operationIndex=null) {
    super(message); this.name='WorkspaceOperationError'; this.code=code; this.status=status; this.operationIndex=operationIndex;
  }
}
function fail(code,message,status=400){throw new WorkspaceOperationError(code,message,status);}
const own=(v,k)=>Object.hasOwn(v,k);
const record=v=>Boolean(v&&typeof v==='object'&&!Array.isArray(v)&&[Object.prototype,null].includes(Object.getPrototypeOf(v)));
const clone=v=>structuredClone(v);
const validId=v=>typeof v==='string'&&v.length>0&&v.length<=MAX_ID&&!/[\x00-\x1f\x7f]/.test(v);
const validRevision=v=>Number.isSafeInteger(v)&&v>=0;
const validDuration=v=>Number.isInteger(v)&&v>=0&&v<=35999;
const validText=v=>typeof v==='string'&&v.length<=MAX_TEXT;
function requireId(v,field){if(!validId(v))fail('invalid_field','Invalid '+field);return v;}
function exactKeys(v,required,optional=[],code='invalid_operation'){
  if(!record(v)||required.some(k=>!own(v,k))||Object.keys(v).some(k=>!required.includes(k)&&!optional.includes(k)))fail(code,'Missing or unsupported fields');
}
function fields(v,allowed){exactKeys(v,[],allowed,'invalid_field');if(!Object.keys(v).length)fail('invalid_field','No fields to update');}
function requireText(v,field){if(!validText(v))fail('invalid_field',field+' must be a string no longer than 1 MiB');}
function validateSnapshot(doc){
  if(!record(doc)||!validId(doc.id)||!validRevision(doc.revision)||!own(doc,'current')||!own(doc,'media')||!own(doc,'merge'))fail('invalid_model','Invalid workspace draft');
}
function indexMedia(entries){
  if(!Array.isArray(entries))fail('invalid_model','Invalid draft media index');
  const media=new Map();
  for(const entry of entries){
    if(!Array.isArray(entry)||entry.length!==2||!validId(entry[0])||media.has(entry[0])||
       !record(entry[1])||!own(entry[1],'__quizBlob')||typeof entry[1].__quizBlob!=='string'||!SHA256.test(entry[1].__quizBlob)||
       !own(entry[1],'type')||typeof entry[1].type!=='string'||entry[1].type.length>200)
      fail('invalid_model','Invalid or duplicate media identifier');
    media.set(entry[0],entry[1]);
  }
  return media;
}
function questionSteps(q){
  if(!Array.isArray(q.steps)||(own(q,'customRevealSteps')&&!Array.isArray(q.customRevealSteps)))fail('invalid_model','Invalid question steps');
  return [...q.steps,...(q.customRevealSteps||[])];
}
// Only editor object IDs are remapped; opaque metadata is copied verbatim.
function walkEntity(kind,item,visit){
  if(!record(item))fail('invalid_model','Invalid editor object');
  visit(kind,item);
  if(kind==='round'){
    if(!Array.isArray(item.themes))fail('invalid_model','Invalid round themes');
    for(const t of item.themes)walkEntity('theme',t,visit);
  }else if(kind==='theme'){
    if(!Array.isArray(item.questions))fail('invalid_model','Invalid theme questions');
    for(const q of item.questions)walkEntity('question',q,visit);
  }else if(kind==='question'){
    for(const s of questionSteps(item))walkEntity('step',s,visit);
  }
}
function indexPack(pack){
  if(!record(pack)||!validId(pack.id)||!Array.isArray(pack.rounds))fail('invalid_model','Draft does not contain an editor pack');
  const ids=new Set([pack.id]),rounds=new Map(),themes=new Map(),questions=new Map();
  const add=item=>{
    if(!record(item)||!validId(item.id)||ids.has(item.id))fail('invalid_model','Missing or duplicate editor object identifier');
    ids.add(item.id);
  };
  for(const round of pack.rounds){
    add(round);
    if(!ROUND_TYPES.includes(round.type)||!Array.isArray(round.themes))fail('invalid_model','Invalid round type or themes');
    rounds.set(round.id,{round});
    for(const theme of round.themes){
      add(theme);
      if(!Array.isArray(theme.questions))fail('invalid_model','Invalid theme questions');
      themes.set(theme.id,{round,theme});
      for(const question of theme.questions){
        add(question);questions.set(question.id,{round,theme,question});
        for(const step of questionSteps(question))add(step);
      }
    }
  }
  if(roundOrderError(pack.rounds))fail('incompatible_round','Final must be the only final round and must be last',409);
  return {ids,rounds,themes,questions};
}
function lookup(index,id,label){
  requireId(id,label+'Id');if(!index.has(id))fail('not_found',label+' not found',404);return index.get(id);
}
function validateQuestionContext(question,round){
  const type=questionType(question);
  if(typeof type!=='string'||!own(questionTypes,type))fail('invalid_field','Unsupported question type');
  if(round.type==='final'&&type!=='simple')fail('incompatible_round','Final questions use the ordinary question type',409);
  if(round.type!=='final'&&!validQuestionPrice(question.price))fail('invalid_field','Question price must be an integer from 0 to 2147483647');
  if(round.type==='interlude'&&(!validQuestionPrice(round.questionPrice)||question.price!==round.questionPrice))
    fail('incompatible_round','Interlude questions must keep the round price',409);
  if(['bagcat','secretNoQuestion'].includes(type)&&catSettingsError(catSettings(question)))fail('invalid_field','Invalid secret-question settings');
  if(type==='secretNoQuestion'&&(question.steps.some(s=>s.type!=='answer')||question.revealMode==='custom'))fail('invalid_field','A no-question secret cannot contain active scenario/reveal; edit explicitly in the browser first');
}
// Drafts may be incomplete while edited. Validate structural constraints, not
// every unrelated clue or answer's export readiness.
function validateRound(round,{copied=false}={}){
  if(round.type==='final'&&round.themes.some(t=>copied?t.questions.length!==1:t.questions.length>1))
    fail('incompatible_round','A final theme may contain only one question',409);
  if(round.type==='interlude'&&!validQuestionPrice(round.questionPrice))fail('incompatible_round','Invalid interlude price',409);
  for(const t of round.themes)for(const q of t.questions)validateQuestionContext(q,round);
}
// Traverse all authored values, including dormant custom reveal data and any
// future nested media references. Unknown fields are retained, never flattened.
function visitMediaIds(root,visit){
  const stack=[{value:root,depth:0}];let nodes=0;
  while(stack.length){
    const {value,depth}=stack.pop();
    if(++nodes>1_000_000||depth>100)fail('invalid_model','Draft exceeds nesting or node limit');
    if(!value||typeof value!=='object')continue;
    if(own(value,'mediaId')&&value.mediaId!==null&&value.mediaId!==''&&value.mediaId!==undefined){
      if(!validId(value.mediaId))fail('invalid_model','Invalid referenced media identifier');
      visit(value,value.mediaId);
    }
    for(const child of Object.values(value))stack.push({value:child,depth:depth+1});
  }
}
function validateReferences(pack,media){
  visitMediaIds(pack,(_value,id)=>{if(!media.has(id))fail('missing_media','Referenced media is missing from the draft',409);});
}
// Deterministic collision-safe UUIDs make dry-run/apply agree at the same
// revisions. A successful transaction changes the target revision.
function makeAllocator(doc,used){
  return (operationIndex,kind,sourceId,sourceRevision,original)=>{
    for(let salt=0;salt<1024;salt++){
      const digest=createHash('sha256').update(JSON.stringify([doc.id,doc.revision,operationIndex,kind,sourceId,sourceRevision,original,salt])).digest();
      digest[6]=(digest[6]&15)|80;digest[8]=(digest[8]&63)|128;
      const hex=digest.subarray(0,16).toString('hex');
      const id=[hex.slice(0,8),hex.slice(8,12),hex.slice(12,16),hex.slice(16,20),hex.slice(20)].join('-');
      if(!used.has(id)){used.add(id);return id;}
    }
    fail('id_collision','Could not allocate a fresh identifier',409);
  };
}
function ancestryInfo(pack,parents){
  const authors=[],sources=[];
  if(own(pack,'author')&&typeof pack.author!=='string')fail('invalid_model','Invalid source package author');
  const rawPackage=pack.siqMetadata;
  if(rawPackage!==undefined&&!record(rawPackage))fail('invalid_model','Invalid source package metadata');
  const packageInfo=rawPackage?.info;
  if(packageInfo!==undefined&&packageInfo!==null&&!record(packageInfo))fail('invalid_model','Invalid source package attribution');
  // Match actual Maker exporter: use the imported author list while the
  // editable projection is unchanged, otherwise the single edited value.
  const projectedAuthor=pack.author??'';
  if(rawPackage&&projectedAuthor===rawPackage.author&&Array.isArray(packageInfo?.authors)){
    if(packageInfo.authors.some(value=>typeof value!=='string'))fail('invalid_model','Invalid source package author list');
    authors.push(...packageInfo.authors);
  }else if(projectedAuthor.trim())authors.push(projectedAuthor);
  for(const parent of [{info:packageInfo??pack.info},...parents]){
    const info=parent.info;if(!info)continue;
    if(!record(info))fail('invalid_model','Invalid source attribution');
    for(const [key,list] of [['authors',authors],['sources',sources]]){
      if(!own(info,key))continue;
      if(!Array.isArray(info[key])||info[key].some(v=>typeof v!=='string'))fail('invalid_model','Invalid source attribution');
      list.push(...info[key]);
    }
  }
  return {authors,sources};
}
function preserveAncestry(item,kind,provenance){
  if(!provenance.authors.length&&!provenance.sources.length)return;
  if(item.info!==undefined&&!record(item.info))fail('invalid_model','Invalid copied attribution');
  const info=item.info||{};
  const add=(key,values)=>{
    if(!values.length)return;
    if(own(info,key)&&(!Array.isArray(info[key])||info[key].some(v=>typeof v!=='string')))fail('invalid_model','Invalid copied attribution');
    const existing=info[key]||[];
    info[key]=[...existing,...new Set(values.filter(v=>!existing.includes(v)))];
  };
  add('authors',provenance.authors);
  if(kind==='question'&&provenance.sources.length){
    // If the user edited source text, q.source is authoritative in export.
    // Keep the old info list rather than reviving stale attribution.
    if(own(info,'sources')&&(!Array.isArray(info.sources)||info.sources.some(v=>typeof v!=='string')))fail('invalid_model','Invalid copied attribution');
    const saved=info.sources||[],current=item.source??'';
    if(typeof current!=='string')fail('invalid_model','Invalid copied question source');
    if(current!==saved.join('\n'))info.sources=current?[current]:[];
    add('sources',provenance.sources);
    item.source=info.sources.join('\n');
  }else add('sources',provenance.sources);
  item.info=info;
}
function sourceSnapshot(target,operation,getDraft){
  requireId(operation.sourceDraftId,'sourceDraftId');
  if(!validRevision(operation.sourceRevision))fail('invalid_field','Invalid sourceRevision');
  if(operation.sourceDraftId===target.id)fail('invalid_field','Cross-pack copy requires a separate source draft');
  const source=getDraft(operation.sourceDraftId);
  if(!source)fail('not_found','Source draft not found',404);
  validateSnapshot(source);
  if(source.id!==operation.sourceDraftId)fail('invalid_model','Source draft identity mismatch');
  if(source.revision!==operation.sourceRevision)fail('stale_source','Source draft changed; reload its revision',409);
  return {doc:source,index:indexPack(source.current),media:indexMedia(source.media)};
}
function copyEntity({target,operation,operationIndex,getDraft,index,media,allocate}){
  const source=sourceSnapshot(target,operation,getDraft);
  let kind,item,parents,sourceRound,targetRound,destination,insert;
  if(operation.op==='copyQuestion'){
    kind='question';
    const from=lookup(source.index.questions,operation.questionId,'question'),to=lookup(index.themes,operation.targetThemeId,'target theme');
    item=from.question;parents=[from.round,from.theme];sourceRound=from.round;targetRound=to.round;destination=to.theme.id;
    if(targetRound.type==='final'&&to.theme.questions.length!==0)fail('incompatible_round','Target final theme already contains a question',409);
    insert=copy=>to.theme.questions.push(copy);
  }else if(operation.op==='copyTheme'){
    kind='theme';
    const from=lookup(source.index.themes,operation.themeId,'theme'),to=lookup(index.rounds,operation.targetRoundId,'target round');
    item=from.theme;parents=[from.round];sourceRound=from.round;targetRound=to.round;destination=targetRound.id;
    if(targetRound.type==='final'&&item.questions.length!==1)fail('incompatible_round','A copied final theme must contain exactly one question',409);
    insert=copy=>targetRound.themes.push(copy);
  }else{
    kind='round';
    const from=lookup(source.index.rounds,operation.roundId,'round');
    item=from.round;parents=[];sourceRound=item;destination=target.current.id;
    if(item.type==='final'&&target.current.rounds.some(r=>r.type==='final'))fail('incompatible_round','Target draft already contains a final round',409);
    validateRound(item,{copied:true});
    insert=copy=>{const final=target.current.rounds.findIndex(r=>r.type==='final');target.current.rounds.splice(final<0?target.current.rounds.length:final,0,copy);};
  }
  if(targetRound){
    if(sourceRound.type!==targetRound.type)fail('incompatible_round','Copy requires matching round types',409);
    if(targetRound.type==='interlude'&&sourceRound.questionPrice!==targetRound.questionPrice)fail('incompatible_round','Interlude prices differ; copy would change authored prices',409);
    walkEntity(kind,item,(entityKind,node)=>{
      if(entityKind==='question'){validateQuestionContext(node,sourceRound);validateQuestionContext(node,targetRound);}
    });
  }
  const copy=clone(item),ids=[],mediaChanges=[],remappedMedia=new Map();
  const newId=(kind,old)=>allocate(operationIndex,kind,source.doc.id,source.doc.revision,old);
  walkEntity(kind,copy,(entityKind,node)=>{
    const oldId=node.id;node.id=newId(entityKind,oldId);ids.push({kind:entityKind,oldId,newId:node.id});
  });
  visitMediaIds(copy,(value,oldId)=>{
    if(!source.media.has(oldId))fail('missing_media','Source copy references missing media',409);
    if(!remappedMedia.has(oldId)){
      const id=newId('media',oldId),ref=clone(source.media.get(oldId));
      remappedMedia.set(oldId,id);media.set(id,ref);mediaChanges.push({oldId,newId:id,hash:ref.__quizBlob});
    }
    value.mediaId=remappedMedia.get(oldId);
  });
  preserveAncestry(copy,kind,ancestryInfo(source.doc.current,parents));
  // Existing prices never change. An entire round carries its effective
  // pricing defaults/multiplier, even if its new ordinal differs.
  // A theme/question cannot carry per-theme settings: the destination
  // round governs only future cells; expose both policies in the diff.
  const sourcePricing={pricing:priceSettings(source.doc.current,sourceRound),multiplier:roundMultiplier(source.doc.current,sourceRound)};
  let pricing;
  if(kind==='round'&&sourceRound.type==='standard'){
    copy.pricing=sourcePricing.pricing;copy.priceMultiplier=sourcePricing.multiplier;
    pricing={policy:'preserve_round_settings',source:sourcePricing,target:sourcePricing};
  }else if(targetRound&&targetRound.type==='standard'){
    pricing={policy:'keep_existing_prices_use_destination_for_new_cells',source:sourcePricing,
      target:{pricing:priceSettings(target.current,targetRound),multiplier:roundMultiplier(target.current,targetRound)}};
  }else pricing={policy:'keep_existing_prices'};
  if(source.doc.originalImportId){
    const chain=copy.workspaceCopySources??[];
    if(!Array.isArray(chain)||chain.length>=128)fail('invalid_model','Invalid or excessive copy provenance');
    copy.workspaceCopySources=[...chain,{draftId:source.doc.id,revision:source.doc.revision,entityId:item.id,originalImportId:source.doc.originalImportId}];
  }
  insert(copy);
  if(targetRound)validateRound(targetRound);
  return {op:operation.op,sourceDraftId:source.doc.id,sourceRevision:source.doc.revision,sourceId:item.id,targetId:copy.id,destinationId:destination,ids,media:mediaChanges,pricing,...(source.doc.originalImportId?{sourceOriginalImportId:source.doc.originalImportId}:{})};
}

const QUESTION_FIELDS=['type','price','answer','alternatives','wrong','comment','source','cat','options','correctOption','answerDeviation','pointDeviation','completionMode'];
const STEP_FIELDS=['value','duration','wait','placement','caption','point'];
function patchCat(question,patch){
  fields(patch,['theme','selectionMode','showBeforeTransfer','price']);
  const previous=catSettings(question);
  if(!record(previous)||!record(previous.price))fail('invalid_model','Invalid existing secret-question settings');
  const cat=clone(previous);
  if(own(patch,'theme'))requireText(patch.theme,'cat.theme');
  if(own(patch,'selectionMode')&&!['any','exceptCurrent'].includes(patch.selectionMode))fail('invalid_field','Invalid cat.selectionMode');
  if(own(patch,'showBeforeTransfer')&&typeof patch.showBeforeTransfer!=='boolean')fail('invalid_field','cat.showBeforeTransfer must be boolean');
  if(own(patch,'price')){
    fields(patch.price,['minimum','maximum','step','min','max']);
    for(const value of Object.values(patch.price))if(!validQuestionPrice(value))fail('invalid_field','Invalid cat price');
    const price={...patch.price};
    for(const [alias,key] of [['min','minimum'],['max','maximum']])if(own(price,alias)){
      if(own(price,key))fail('invalid_field','Duplicate cat price alias');
      price[key]=price[alias];delete price[alias];
    }
    cat.price={...cat.price,...price};
  }
  for(const key of ['theme','selectionMode','showBeforeTransfer'])if(own(patch,key))cat[key]=patch[key];
  if(catSettingsError(cat))fail('invalid_field','Invalid secret-question settings');
  question.cat=cat;
}
function diff(before,after){
  return [...new Set([...Object.keys(before),...Object.keys(after)])]
    .filter(field=>own(before,field)!==own(after,field)||!isDeepStrictEqual(before[field],after[field]))
    .map(field=>({field,beforeExists:own(before,field),before:own(before,field)?clone(before[field]):null,
      afterExists:own(after,field),after:own(after,field)?clone(after[field]):null}));
}
// Explicit, complete choice replacement. Preserve scenario/media and the
// previous free answer just as the browser's answer-format switch does.
// Labels are stable keys, not positions. Keep same-label opaque attributes.
function replaceOptions(question,patch){
  const beforeFormat=answerFormat(question);
  if(!['text','select'].includes(beforeFormat)||questionType(question)==='secretNoQuestion')
    fail('invalid_field','Choice options require a text or select question with active content');
  if(own(patch,'answer'))fail('invalid_field','Choose the correct option instead of an independent answer');
  if(!own(patch,'correctOption')||!validId(patch.correctOption))fail('invalid_field','Option replacement requires one explicit correctOption label');
  if(!Array.isArray(patch.options)||patch.options.length<2||patch.options.length>100)
    fail('invalid_field','Provide two to 100 options');
  let size=0;
  for(const entry of patch.options){
    exactKeys(entry,['label','text'],[],'invalid_field');
    if(!validId(entry.label)||!entry.label.trim()||entry.label!==entry.label.trim()||
       /[\uFFFE\uFFFF]/u.test(entry.label)||!entry.label.isWellFormed())
      fail('invalid_field','Each option label must contain visible characters without leading/trailing whitespace or controls');
    requireChoiceText(entry.text,'Option text');
    size+=entry.label.length+entry.text.length;
  }
  if(size>MAX_TEXT)fail('invalid_field','Combined option length exceeds 1 MiB');
  if(invalidOptionLabels(patch.options).size||duplicateOptionIndices(patch.options).size)
    fail('invalid_field','Option labels and answer texts must be distinct');
  const selected=patch.options.findIndex(o=>o.label===patch.correctOption);
  if(selected<0)fail('invalid_field','Correct option label is not present');
  // Apply explicit clearing before switching a text question. Never silently
  // omit alternate/incorrect answers from SIQ export merely by changing format.
  if(beforeFormat==='text'){
    for(const key of ['alternatives','wrong']){
      if(own(patch,key)){
        if(!(patch[key]===''||Array.isArray(patch[key])&&patch[key].length===0))
          fail('invalid_field',key+' must be explicitly empty to convert to select');
        setQuestionAnswerEntries(question,key,[]);
      }
      if(questionAnswerEntries(question,key).length)
        fail('invalid_field','Clear '+key+' explicitly before converting to select');
    }
    setAnswerFormat(question,'select');
  }
  const old=question.options;
  if(!Array.isArray(old)||old.some(o=>!record(o)||typeof o.label!=='string'||typeof o.text!=='string'))
    fail('invalid_model','Invalid existing select options');
  question.options=patch.options.map(entry=>{
    const same=old.filter(o=>o.label===entry.label);
    // Duplicate existing labels may be repaired, but never arbitrarily inherit
    // metadata from an ambiguous row; the explicit replacement defines new rows.
    return {...(same.length===1?clone(same[0]):{}),...entry};
  });
  // Explicit labels must survive browser restore; generated modes renumber rows.
  question.labelMode='custom';
  selectOption(question,selected);
  if(optionError(question))fail('invalid_field','Invalid choice question');
}
function requireChoiceText(value,name){
  requireText(value,name);
  // Reject characters XML export would strip or the XML parser would normalize.
  if(!value.trim()||/[\x00-\x08\x0B-\x0D\x0E-\x1F\uFFFE\uFFFF]/u.test(value)||!value.isWellFormed())
    fail('invalid_field',name+' must be nonempty XML-compatible text without carriage returns');
}
function patchQuestion(index,operation){
  fields(operation.fields,QUESTION_FIELDS);
  const {round,question}=lookup(index.questions,operation.questionId,'question');
  const before=clone(question),patch=operation.fields;
  if(own(patch,'type')){
    if(typeof patch.type!=='string'||!own(questionTypes,patch.type))fail('invalid_field','Unsupported question type');
    if(patch.type==='secretNoQuestion'&&questionType(question)!=='secretNoQuestion'&&
      (question.steps.length||(question.customRevealSteps??[]).length||question.revealMode==='custom'||catSettings(question).showBeforeTransfer||answerFormat(question)!=='text'||question.completionMode))
      fail('invalid_field','No-question secret conversion would discard scenario content; edit explicitly in browser');
    if(questionType(question)==='secretNoQuestion'&&patch.type!=='secretNoQuestion')
      fail('invalid_field','No-question secret conversion requires creating a scenario explicitly in browser');
    question.type=patch.type;
  }
  if(own(patch,'price')){
    if(!validQuestionPrice(patch.price))fail('invalid_field','Invalid question price');
    if(round.type==='final'&&patch.price!==0)fail('incompatible_round','Final questions use hidden stakes, not a face value',409);
    question.price=patch.price;
  }
  if(own(patch,'cat')){
    if(!['bagcat','secretNoQuestion'].includes(questionType(question)))fail('invalid_field','cat requires a secret question');
    if(questionType(question)==='secretNoQuestion'&&own(patch.cat,'showBeforeTransfer'))fail('invalid_field','No-question secret does not export showBeforeTransfer');
    patchCat(question,patch.cat);
  }
  if(own(patch,'completionMode')){
    if(questionType(question)!=='forAll'||!['all','firstCorrect'].includes(patch.completionMode))fail('invalid_field','completionMode requires a forAll question');
    if(patch.completionMode==='all')delete question.completionMode;else question.completionMode=patch.completionMode;
  }
  if(own(patch,'options'))replaceOptions(question,patch);
  const format=answerFormat(question);
  if(own(patch,'correctOption')&&!own(patch,'options')){
    if(format!=='select'||!Array.isArray(question.options)||!validId(patch.correctOption))fail('invalid_field','correctOption requires an existing select label');
    if(question.options.some(o=>!record(o)||typeof o.label!=='string'||typeof o.text!=='string'))fail('invalid_model','Invalid existing select options');
    const matches=question.options.map((o,i)=>o.label===patch.correctOption?i:-1).filter(i=>i!==-1);
    if(matches.length!==1||!question.options[matches[0]].text.trim())fail('invalid_field','Select label is missing, ambiguous or empty');
    selectOption(question,matches[0]);
    if(optionError(question))fail('invalid_field','Existing select options are invalid; replace them explicitly');
  }
  if(own(patch,'answer')){
    requireText(patch.answer,'answer');
    if(format==='select'||format==='point')fail('invalid_field','Edit the correct option or point, not the derived answer');
    if(format==='number'&&!isAnswerInteger(patch.answer))fail('invalid_field','Invalid numeric answer');
    if(format==='text'&&patch.answer!==question.answer&&question.siqAnswerLists){
      question.siqAnswerLists={...question.siqAnswerLists,primaryPresent:!!patch.answer.trim()};
    }
    question.answer=patch.answer;
  }
  for(const key of ['alternatives','wrong','comment','source']){
    if(!own(patch,key))continue;
    const value=patch[key];
    if(['alternatives','wrong'].includes(key)){
      if(Array.isArray(value)){
        if(value.length>10000||value.some(v=>!validText(v))||value.reduce((n,v)=>n+v.length+1,0)>MAX_TEXT)fail('invalid_field','Invalid exact answer array');
        if(format!=='text'&&value.length)fail('invalid_field',key+' requires a text answer');
        if(!isDeepStrictEqual(questionAnswerEntries(question,key),value))setQuestionAnswerEntries(question,key,value);
      }else{
        requireText(value,key);
        if(format!=='text'&&value!=='')fail('invalid_field',key+' requires a text answer');
        // Same legacy projection is intentionally a no-op, preserving raw
        // imported boundaries/whitespace; changed projection is explicit.
        if(value!==question[key])setQuestionAnswerEntries(question,key,answerEntries(value));
      }
    }else{requireText(value,key);question[key]=value;}
  }
  if(own(patch,'answerDeviation')){
    if(format!=='number'||typeof patch.answerDeviation!=='string'||!isAnswerInteger(patch.answerDeviation,0))fail('invalid_field','answerDeviation requires a nonnegative integer string for a number answer');
    question.answerDeviation=patch.answerDeviation;
  }
  if(own(patch,'pointDeviation')){
    if(format!=='point'||!Number.isFinite(patch.pointDeviation)||patch.pointDeviation<0)fail('invalid_field','pointDeviation requires a nonnegative finite point radius');
    question.pointDeviation=patch.pointDeviation;
  }
  validateQuestionContext(question,round);
  if(round.type==='final'||round.type==='interlude')validateRound(round);
  return {op:operation.op,questionId:question.id,fields:diff(before,question)};
}
function patchStep(index,operation){
  fields(operation.fields,STEP_FIELDS);
  const {question}=lookup(index.questions,operation.questionId,'question');
  requireId(operation.stepId,'stepId');
  if(questionType(question)==='secretNoQuestion')fail('invalid_field','No-question secret has no exported scenario');
  const step=questionSteps(question).find(st=>st.id===operation.stepId);
  if(!step)fail('not_found','Step not found in this question',404);
  const before=clone(step),patch=operation.fields;
  if(own(patch,'value')){
    requireText(patch.value,'value');
    if(step.type!=='text')fail('invalid_field','Only text steps have editable text');
    step.value=patch.value;
  }
  if(own(patch,'caption')){
    requireText(patch.caption,'caption');
    if(step.type!=='image')fail('invalid_field','Only images have captions');
    step.caption=patch.caption;
  }
  if(own(patch,'duration')){
    if(!validDuration(patch.duration))fail('invalid_field','Duration must be an integer from 0 to 35999 seconds');
    step.duration=patch.duration;
  }
  if(own(patch,'wait')){
    if(step.type==='answer'||typeof patch.wait!=='boolean')fail('invalid_field','wait requires a content step and boolean value');
    step.wait=patch.wait;
  }
  if(own(patch,'placement')){
    const allowed=step.type==='text'?['screen','replic']:step.type==='audio'?['screen','background']:['image','video'].includes(step.type)?['screen']:[];
    if(!allowed.includes(patch.placement))fail('invalid_field','Invalid placement for this step');
    step.placement=patch.placement;
  }
  if(own(patch,'point')){
    exactKeys(patch.point,['x','y','ratio'],[],'invalid_field');
    const {x,y,ratio}=patch.point;
    if(question.answerType!=='point'||pointImage(question)!==step||
      ![x,y].every(n=>Number.isFinite(n)&&n>=0&&n<=1)||!Number.isFinite(ratio)||ratio<=0)
      fail('invalid_field','point requires normalized coordinates on the point-answer image');
    if(step.point!==undefined&&!record(step.point))fail('invalid_model','Invalid existing point');
    step.point={...(step.point||{}),x,y,ratio};
    if(pointAnswerError(question))fail('invalid_field','Invalid point-answer settings');
  }
  if(step.type==='image'&&step.caption!==undefined&&typeof step.caption!=='string')fail('invalid_model','Invalid existing image caption');
  if(step.type==='image'&&step.caption?.trim()&&step.duration===1)fail('invalid_field','A captioned image needs at least two seconds or zero for default timing');
  return {op:operation.op,questionId:question.id,stepId:step.id,fields:diff(before,step)};
}
// A visible answer explanation is independent of right answers and host notes.
function insertRevealText({target,index,operation,operationIndex,allocate}){
  const {question,round}=lookup(index.questions,operation.questionId,'question');
  if(questionType(question)==='secretNoQuestion')fail('invalid_field','No-question secret has no exported scenario');
  if(!Array.isArray(question.steps)||question.steps.filter(s=>s.type==='answer').length!==1)
    fail('invalid_model','Reveal text requires exactly one answer marker');
  requireText(operation.value,'value');
  if(!operation.value.trim())fail('invalid_field','Reveal text must not be empty');
  if(own(operation,'duration')&&!validDuration(operation.duration))fail('invalid_field','Invalid text duration');
  if(own(operation,'wait')&&typeof operation.wait!=='boolean')fail('invalid_field','wait must be boolean');
  if(own(operation,'restoreDormant')&&typeof operation.restoreDormant!=='boolean')fail('invalid_field','restoreDormant must be boolean');
  const beforeMode=revealMode(question);
  if(beforeMode!=='custom'){
    if(question.customRevealSteps?.length&&!operation.restoreDormant)
      fail('incompatible_reveal','Custom reveal is dormant; explicitly choose restoreDormant to restore it before inserting',409);
    setRevealMode(question,'custom');
  }
  const marker=question.steps.findIndex(s=>s.type==='answer');
  let at=question.steps.length;
  if(own(operation,'afterStepId')){
    requireId(operation.afterStepId,'afterStepId');
    const anchor=question.steps.findIndex(s=>s.id===operation.afterStepId);
    if(anchor<0)fail('not_found','Insertion anchor is not an active step in this question',404);
    if(anchor<marker)fail('invalid_field','Insertion anchor must be the answer marker or active reveal step');
    at=anchor+1;
  }
  const step={id:allocate(operationIndex,'step',target.id,target.revision,operation.value),type:'text',value:operation.value,duration:operation.duration??0,wait:operation.wait??true};
  question.steps.splice(at,0,step);
  if(question.answerType==='point'&&pointAnswerError(question))fail('invalid_field','Reveal text would invalidate point answer');
  validateQuestionContext(question,round);
  return {op:operation.op,questionId:question.id,stepId:step.id,role:'answer',after:clone(step),revealModeBefore:beforeMode,revealModeAfter:revealMode(question)};
}
function patchAnswerDuration(index,operation){
  const {question}=lookup(index.questions,operation.questionId,'question');
  if(questionType(question)==='secretNoQuestion')fail('invalid_field','No-question secret has no answer timer');
  const markers=question.steps.filter(s=>s.type==='answer');
  if(markers.length!==1)fail('invalid_field','Answer duration requires exactly one answer marker');
  const marker=markers[0],before=clone(marker);
  if(!validDuration(operation.duration))fail('invalid_field','Duration must be an integer from 0 to 35999 seconds');
  marker.duration=operation.duration;
  return {op:operation.op,questionId:question.id,stepId:marker.id,fields:diff(before,marker)};
}
// Metadata edits are deliberately narrow: changing round types or pricing
// would require rebuilding game semantics, and is not an implicit side effect.
function patchMetadata(pack,index,operation){
  let item,idKey,allowed;
  if(operation.op==='setPack'){
    requireId(operation.packId,'packId');
    if(operation.packId!==pack.id)fail('not_found','Pack not found in this draft',404);
    item=pack;idKey='packId';allowed=['name','author','description','difficulty','language'];
  }else if(operation.op==='setRound'){
    item=lookup(index.rounds,operation.roundId,'round').round;idKey='roundId';allowed=['name'];
  }else{
    item=lookup(index.themes,operation.themeId,'theme').theme;idKey='themeId';allowed=['name'];
  }
  fields(operation.fields,allowed);
  const before={};
  for(const [key,value] of Object.entries(operation.fields)){
    if(key==='difficulty'){
      if(!Number.isInteger(value)||value<0||value>10)fail('invalid_field','Difficulty must be an integer from 0 to 10');
    }else requireText(value,key);
    if(own(item,key))before[key]=clone(item[key]);
    item[key]=value;
  }
  const after=Object.fromEntries(Object.keys(operation.fields).map(key=>[key,item[key]]));
  return {op:operation.op,[idKey]:item.id,fields:diff(before,after)};
}
// Empty rounds are valid editing drafts, not necessarily playable exports.
// Use the same price defaults and final-last ordering as the graphical editor.
function manageRound({target,index,media,operation,operationIndex,allocate}){
  const rounds=target.current.rounds;
  if(operation.op==='createRound'){
    requireText(operation.name,'name');
    if(!operation.name.trim()||operation.name.length>150||/[\x00-\x1f\x7f]/.test(operation.name))fail('invalid_field','Round name must contain 1–150 visible characters');
    if(!ROUND_TYPES.includes(operation.type))fail('invalid_field','Unsupported round type');
    if(operation.type==='final'&&rounds.some(r=>r.type==='final'))fail('incompatible_round','Target draft already contains a final round',409);
    const pricing=priceSettings(target.current);
    const round={id:allocate(operationIndex,'round',target.id,target.revision,'create'),name:operation.name,type:operation.type,priceMultiplier:pricing.multiplyPrices?null:1,themes:[]};
    if(round.type==='interlude')round.questionPrice=validQuestionPrice(pricing.basePrice)?pricing.basePrice:100;
    const final=rounds.findIndex(r=>r.type==='final');
    const position=final<0?rounds.length:final;
    rounds.splice(position,0,round);
    return {op:operation.op,roundId:round.id,name:round.name,type:round.type,position,themes:0,questions:0,media:0,exportReady:false};
  }
  const {round}=lookup(index.rounds,operation.roundId,'round');
  const removedIds=new Set(),remainingIds=new Set();
  visitMediaIds(round,(_item,id)=>removedIds.add(id));
  const position=rounds.indexOf(round);
  rounds.splice(position,1);
  visitMediaIds(target.current,(_item,id)=>remainingIds.add(id));
  const hashes=new Set([...removedIds].map(id=>media.get(id).__quizBlob));
  return {op:operation.op,roundId:round.id,name:round.name,type:round.type,position,
    themes:round.themes.length,questions:round.themes.reduce((n,t)=>n+t.questions.length,0),
    media:removedIds.size,uniqueBlobs:hashes.size,unreferencedMedia:[...removedIds].filter(id=>!remainingIds.has(id)).length,blobsDeleted:0};
}
function createThemeOrQuestion({target,index,operation,operationIndex,allocate}){
  const fresh=(kind,original)=>allocate(operationIndex,kind,target.id,target.revision,original);
  if(operation.op==='createTheme'){
    const {round}=lookup(index.rounds,operation.roundId,'round');
    requireText(operation.name,'name');
    if(!operation.name.trim()||operation.name.length>150||/[\x00-\x1f\x7f\uFFFE\uFFFF]/u.test(operation.name)||!operation.name.isWellFormed())
      fail('invalid_field','Theme name must contain 1–150 visible characters');
    const theme={id:fresh('theme','create'),name:operation.name,questions:[]};
    const position=round.themes.length;
    round.themes.push(theme);validateRound(round);
    return {op:operation.op,roundId:round.id,themeId:theme.id,name:theme.name,position,questions:0,exportReady:false};
  }
  const {round,theme}=lookup(index.themes,operation.themeId,'theme');
  if(round.type==='final'&&theme.questions.length!==0)
    fail('incompatible_round','Final themes may contain only one question',409);
  const price=own(operation,'price')?operation.price:round.type==='final'?0:round.type==='interlude'?round.questionPrice:undefined;
  if(!validQuestionPrice(price))fail('invalid_field','Question price must be an integer from 0 to 2147483647');
  if(round.type==='final'&&price!==0)fail('incompatible_round','Final questions use hidden stakes, not a face value',409);
  requireChoiceText(operation.text,'Question text');
  const withOptions=own(operation,'options');
  if((withOptions&&own(operation,'answer'))||(!withOptions&&own(operation,'correctOption')))
    fail('invalid_field','Provide either a text answer or options with a correct label');
  if(!withOptions)requireChoiceText(operation.answer,'Answer');
  for(const key of ['comment','source'])if(own(operation,key))requireText(operation[key],key);
  // Match the browser's ordinary question/step defaults; IDs are allocated by
  // the existing transaction allocator, never by randomUUID during a preview.
  const textStep={id:fresh('step','clue'),type:'text',value:operation.text,duration:0,wait:true};
  const answerStep={id:fresh('step','answer'),type:'answer',value:'',duration:0,wait:true};
  const question={id:fresh('question','create'),type:'simple',price,answer:withOptions?'':operation.answer,
    alternatives:'',wrong:'',comment:operation.comment??'',source:operation.source??'',steps:[textStep,answerStep]};
  if(withOptions)replaceOptions(question,operation);
  validateQuestionContext(question,round);
  const position=theme.questions.length;theme.questions.push(question);validateRound(round);
  return {op:operation.op,roundId:round.id,themeId:theme.id,questionId:question.id,position,price,
    stepIds:[textStep.id,answerStep.id],after:clone(question)};
}
const OP_FIELDS={
  setQuestion:['questionId','fields'],setStep:['questionId','stepId','fields'],
  setAnswerDuration:['questionId','duration'],
  copyQuestion:['sourceDraftId','sourceRevision','questionId','targetThemeId'],
  copyTheme:['sourceDraftId','sourceRevision','themeId','targetRoundId'],
  copyRound:['sourceDraftId','sourceRevision','roundId'],
  setPack:['packId','fields'],setTheme:['themeId','fields'],setRound:['roundId','fields'],
  insertMedia:['questionId','role','media'],replaceMedia:['questionId','stepId','media'],reuseMedia:['questionId','fromStepId','role'],
  createRound:['name','type'],deleteRound:['roundId'],
  createTheme:['roundId','name'],createQuestion:['themeId','text'],
  insertRevealText:['questionId','value'],
};
/** Return a proposed target doc and private changes, without I/O.
 * @param {{target: object, operations: object[], getDraft: (id:string)=>object|null}} args
 */
export function applyWorkspaceOperations({target,operations,getDraft}){
  validateSnapshot(target);
  if(!Array.isArray(operations)||!operations.length||operations.length>MAX_OPS||typeof getDraft!=='function')
    fail('invalid_operation','Provide one to 128 operations and a source draft resolver');
  const working=clone(target);
  let index=indexPack(working.current);
  const media=indexMedia(working.media);
  validateReferences(working.current,media);
  const used=new Set([...index.ids,...media.keys()]),allocate=makeAllocator(working,used);
  const changes=[],mediaInputs=[];
  for(const [operationIndex,operation] of operations.entries()){
    try{
      if(!record(operation)||typeof operation.op!=='string'||!own(OP_FIELDS,operation.op))fail('invalid_operation','Unsupported operation');
      exactKeys(operation,['op',...OP_FIELDS[operation.op]],['insertMedia','reuseMedia'].includes(operation.op)?['afterStepId','restoreDormant','duration','wait','caption']:operation.op==='replaceMedia'?['role']:operation.op==='insertRevealText'?['afterStepId','restoreDormant','duration','wait']:operation.op==='createQuestion'?['price','answer','options','correctOption','comment','source']:[]);
      let change;
      if(['insertMedia','replaceMedia','reuseMedia'].includes(operation.op)){
        const {question}=lookup(index.questions,operation.questionId,'question');
        const result=editMediaOperation({operation,question,doc:working,media,allocate,operationIndex,fail,visitMediaIds});
        change=result.change;mediaInputs.push({...result.descriptor,operationIndex});
        index=indexPack(working.current);
      }else if(operation.op==='insertRevealText'){
        change=insertRevealText({target:working,index,operation,operationIndex,allocate});
        index=indexPack(working.current);
      }else if(['createRound','deleteRound'].includes(operation.op)){
        change=manageRound({target:working,index,media,operation,operationIndex,allocate});
        index=indexPack(working.current);
      }else if(['createTheme','createQuestion'].includes(operation.op)){
        change=createThemeOrQuestion({target:working,index,operation,operationIndex,allocate});
        index=indexPack(working.current);
      }else if(operation.op==='setQuestion')change=patchQuestion(index,operation);
      else if(operation.op==='setStep')change=patchStep(index,operation);
      else if(operation.op==='setAnswerDuration')change=patchAnswerDuration(index,operation);
      else if(['setPack','setRound','setTheme'].includes(operation.op))change=patchMetadata(working.current,index,operation);
      else{
        change=copyEntity({target:working,operation,operationIndex,getDraft,index,media,allocate});
        index=indexPack(working.current);
      }
      changes.push({operationIndex,...change});
    }catch(error){
      if(error instanceof WorkspaceOperationError&&error.operationIndex===null)error.operationIndex=operationIndex;
      throw error;
    }
  }
  validateReferences(working.current,media);
  return {current:working.current,media:[...media],merge:working.merge,changes,...(mediaInputs.length?{mediaInputs}:{})};
}
