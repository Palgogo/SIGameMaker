import {mediaMime,mediaExtension} from './web/media-types.js';
import {setRevealMode,revealMode} from './web/scenario.js';
import {questionType} from './web/model.js';
import {pointImage,pointAnswerError} from './web/point.js';

export const MAX_WORKSPACE_MEDIA=100*1024*1024;
const sha=/^[a-f0-9]{64}$/;
const safeFilename=filename=>!(typeof filename!=='string'||filename.length>255||!filename.trim()||/[\\/\u0000-\u001f\u007f-\u009f]/.test(filename)||filename==='.'||filename==='..');
export function parseMediaDescriptor(value,fail){
 if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).length!==4||
    !['sha256','bytes','filename','kind'].every(k=>Object.hasOwn(value,k)))
  fail('invalid_field','Expected media descriptor {sha256,bytes,filename,kind}');
 const {sha256,bytes,filename,kind}=value;
 if(typeof sha256!=='string'||sha256.length!==64||!sha.test(sha256))fail('invalid_field','Media SHA-256 must be lowercase hex');
 if(!Number.isSafeInteger(bytes)||bytes<1||bytes>MAX_WORKSPACE_MEDIA)fail('invalid_field','Media must be 1 byte to 100 MiB');
 if(!safeFilename(filename))
  fail('invalid_field','Media filename must be a basename without controls');
 const mime=mediaMime(kind,filename);
 if(!mime)fail('unsupported_media_format','Unsupported media extension for requested image/audio/video kind');
 return {sha256,bytes,filename,kind,mime};
}
const starts=(b,a,offset=0)=>b.length>=offset+a.length&&a.every((x,i)=>b[offset+i]===x);
const ascii=(b,s,offset=0)=>starts(b,[...s].map(c=>c.charCodeAt(0)),offset);
const riff=(b,tag)=>ascii(b,'RIFF')&&ascii(b,tag,8);
const ebml=b=>starts(b,[0x1a,0x45,0xdf,0xa3]);
const asf=b=>starts(b,[0x30,0x26,0xb2,0x75,0x8e,0x66,0xcf,0x11,0xa6,0xd9,0x00,0xaa,0x00,0x62,0xce,0x6c]);
function brands(b){
 if(!ascii(b,'ftyp',4)||b.length<16)return [];
 const size=b.readUInt32BE(0);
 if(size<16||size>b.length||size%4!==0)return [];
 const result=[b.toString('ascii',8,12)];
 for(let i=16;i+4<=size;i+=4)result.push(b.toString('ascii',i,i+4));
 return result;
}
const imageBrand=b=>['avif','avis','heic','heix','hevc','hevx','mif1','msf1','heim','heis'].includes(b);
const mediaBMFF=b=>brands(b).length>0&&!brands(b).some(imageBrand);
function ts(b){return [0,4].some(start=>[188,192].some(stride=>[0,1,2].every(i=>b[start+i*stride]===0x47)));}
export function matchesMediaSignature(descriptor,header){
 const b=Buffer.from(header),ext=mediaExtension(descriptor.filename);
 switch(ext){
 case 'png':return starts(b,[137,80,78,71,13,10,26,10]);
 case 'jpg':case 'jpeg':return starts(b,[255,216,255]);
 case 'webp':return riff(b,'WEBP');
 case 'gif':return ascii(b,'GIF87a')||ascii(b,'GIF89a');
 case 'avif':return brands(b).some(x=>x==='avif'||x==='avis');
 case 'heic':case 'heif':return brands(b).some(x=>imageBrand(x)&&x!=='avif'&&x!=='avis');
 case 'bmp':return ascii(b,'BM');
 case 'ico':return starts(b,[0,0,1,0]);
 case 'tif':case 'tiff':return starts(b,[73,73,42,0])||starts(b,[77,77,0,42])||starts(b,[73,73,43,0])||starts(b,[77,77,0,43]);
 case 'mp3':return ascii(b,'ID3')||(b.length>=2&&b[0]===255&&(b[1]&224)===224&&(b[1]&6)!==0);
 case 'wav':case 'wave':return riff(b,'WAVE')||(ascii(b,'RF64')&&ascii(b,'WAVE',8));
 case 'ogg':case 'oga':case 'opus':case 'ogv':return ascii(b,'OggS');
 case 'flac':return ascii(b,'fLaC');
 case 'aac':return b.length>=2&&b[0]===255&&(b[1]&246)===240;
 case 'm4a':case 'mp4':case 'm4v':return mediaBMFF(b);
 case 'mov':return mediaBMFF(b)||['moov','mdat','wide','free'].some(s=>ascii(b,s,4));
 case 'weba':case 'webm':case 'mkv':return ebml(b);
 case 'aif':case 'aiff':return ascii(b,'FORM')&&(ascii(b,'AIFF',8)||ascii(b,'AIFC',8));
 case 'avi':return riff(b,'AVI ');
 case 'mpg':case 'mpeg':return starts(b,[0,0,1,0xba])||starts(b,[0,0,1,0xb3]);
 case 'ts':case 'mts':case 'm2ts':return ts(b);
 case 'wma':case 'wmv':return asf(b);
 default:return false;
 }
}

export function editMediaOperation({operation,question,doc,media,allocate,operationIndex,fail,visitMediaIds}){
 const reuse=operation.op==='reuseMedia';
 if(questionType(question)==='secretNoQuestion')fail('invalid_field','No-question secret does not have a media scenario');
 if(!Array.isArray(question.steps)||question.steps.filter(s=>s.type==='answer').length!==1)fail('invalid_model','Media edit needs exactly one answer marker');
 let sourceStep=null,descriptor;
 if(reuse){
  if(typeof operation.fromStepId!=='string'||!operation.fromStepId)fail('invalid_field','Reuse requires an active media step ID');
  sourceStep=question.steps.find(s=>s.id===operation.fromStepId);
  if(!sourceStep)fail('not_found','Source media step is not active in this question',404);
  if(!['image','audio','video'].includes(sourceStep.type)||!sourceStep.mediaId)fail('invalid_field','Source step does not contain existing media');
  const ref=media.get(sourceStep.mediaId),filename=sourceStep.filename;
  if(!ref)fail('missing_media','Source media is missing from this draft',409);
  if(!safeFilename(filename))fail('invalid_field','Existing media filename must be a safe basename');
  descriptor={reuse:true,sourceStepId:sourceStep.id,mediaId:sourceStep.mediaId,sha256:ref.__quizBlob,filename,kind:sourceStep.type,mime:ref.type};
 }else descriptor=parseMediaDescriptor(operation.media,fail);
 let marker=question.steps.findIndex(s=>s.type==='answer');
 const beforeMode=revealMode(question);
 const roleOf=index=>index<marker?'question':index>marker?'answer':null;
 const fresh=(kind,old)=>allocate(operationIndex,kind,doc.id,doc.revision,old);
 const mediaId=reuse?sourceStep.mediaId:fresh('media',descriptor.sha256);
 let step,role,before=null,previousMediaId=null;
 if(operation.op==='insertMedia'||reuse){
  role=operation.role;
  if(!['question','answer'].includes(role))fail('invalid_field','Insert requires question or answer role');
  if(Object.hasOwn(operation,'restoreDormant')&&typeof operation.restoreDormant!=='boolean')fail('invalid_field','restoreDormant must be boolean');
  if(operation.restoreDormant&&role!=='answer')fail('invalid_field','restoreDormant applies only to answer insertion');
  if(role==='answer'&&beforeMode!=='custom'){
   if(question.customRevealSteps?.length&&!operation.restoreDormant)fail('incompatible_reveal','Custom reveal is dormant; explicitly choose restoreDormant to restore it before inserting',409);
   setRevealMode(question,'custom');
  }
  marker=question.steps.findIndex(s=>s.type==='answer');
  let at=role==='question'?marker:question.steps.length;
  if(operation.afterStepId!==undefined){
   if(typeof operation.afterStepId!=='string'||!operation.afterStepId)fail('invalid_field','Invalid insertion anchor');
   const anchor=question.steps.findIndex(s=>s.id===operation.afterStepId);
   if(anchor<0)fail('not_found','Insertion anchor is not an active step in this question',404);
   if(roleOf(anchor)!==role&&!(role==='answer'&&anchor===marker))fail('invalid_field','Insertion anchor belongs to another scenario role');
   at=anchor+1;
  }
  if(question.answerType==='point'&&role==='question'){
   const point=pointImage(question);
   if(!point)fail('invalid_field','Point question has no valid target image');
   const pointIndex=question.steps.indexOf(point);
   if(operation.afterStepId===undefined)at=pointIndex;
   if(at>pointIndex)fail('invalid_field','Cannot insert after point-target image');
  }
  step={id:fresh('step',descriptor.sha256),type:descriptor.kind,value:'',duration:0,wait:true,mediaId,filename:descriptor.filename};
  if(Object.hasOwn(operation,'duration')){
   if(!Number.isInteger(operation.duration)||operation.duration<0||operation.duration>35999)fail('invalid_field','Invalid media duration');
   step.duration=operation.duration;
  }
  if(Object.hasOwn(operation,'wait')){
   if(typeof operation.wait!=='boolean')fail('invalid_field','wait must be boolean');
   step.wait=operation.wait;
  }
  if(Object.hasOwn(operation,'caption')){
   if(step.type!=='image'||typeof operation.caption!=='string'||operation.caption.length>1024*1024||operation.caption.trim()&&step.duration===1)fail('invalid_field','Invalid image caption/timing');
   step.caption=operation.caption;
  }
  question.steps.splice(at,0,step);
 }else{
  const at=question.steps.findIndex(s=>s.id===operation.stepId);
  if(at<0)fail('not_found','Replacement needs an active step in this question',404);
  step=question.steps[at];role=roleOf(at);
  if(!role||!['image','audio','video'].includes(step.type)||step.type!==descriptor.kind)
   fail('invalid_field','Replacement must use the same media kind, not text or answer marker');
  if(operation.role!==undefined&&operation.role!==role)fail('invalid_field','Replacement role does not match the selected step');
  if(role==='answer'&&beforeMode!=='custom')fail('invalid_field','Replacement needs an active custom answer step');
  if(step.point||question.answerType==='point'&&pointImage(question)===step)
   fail('invalid_field','Replacing the point-target image requires explicit coordinate review in the browser');
  before=structuredClone(step);previousMediaId=step.mediaId??null;
  step.mediaId=mediaId;step.filename=descriptor.filename;step.value='';
 }
 if(question.answerType==='point'&&pointAnswerError(question))fail('invalid_field','Media operation would invalidate point answer');
 if(!reuse)media.set(mediaId,{__quizBlob:descriptor.sha256,type:descriptor.mime});
 let removedMediaId=null;
 if(previousMediaId&&previousMediaId!==mediaId){
  let retained=false;visitMediaIds(doc.current,(_value,id)=>{if(id===previousMediaId)retained=true;});
  if(!retained){media.delete(previousMediaId);removedMediaId=previousMediaId;}
 }
 return {descriptor,change:{op:operation.op,questionId:question.id,stepId:step.id,role,
  before,after:structuredClone(step),previousMediaId,removedMediaId,
  ...(reuse?{sourceStepId:sourceStep.id,reused:true}:{}),
  media:{id:mediaId,sha256:descriptor.sha256,...(reuse?{}:{bytes:descriptor.bytes}),filename:descriptor.filename,mime:descriptor.mime},
  revealModeBefore:beforeMode,revealModeAfter:revealMode(question),restoredDormant:beforeMode!=='custom'&&!!operation.restoreDormant}};
}
