import {importSIQ,SIQImportError} from './siq.js';
// All decisions address positions in the original archive: clearing never shifts them.
// Nothing in a review writes to the current draft or modifies the input archive.
export function createImportReview(bytes){
 const decisions={repairQuestions:new Set(),clearQuestions:new Set(),clearRounds:new Set(),skipInfo:new Set()};
 let state,revision=0;
 const scan=(notice,outcome='')=>{
  revision++;
  const summary={repairedQuestions:decisions.repairQuestions.size,clearedQuestions:decisions.clearQuestions.size,clearedRounds:decisions.clearRounds.size,skippedInfo:[...decisions.skipInfo]};
  try{state={revision,result:importSIQ(bytes,decisions),issues:[],notice,outcome,summary};}
  catch(error){if(!(error instanceof SIQImportError))throw error;state={revision,error,issues:error.issues,notice,outcome,summary};}
  return state;
 };
 return {
  scan(){return scan('');},
  apply(index,action,expectedRevision){
   if(!state)return null;
   if(state.result)return state;
   if(expectedRevision!==revision)return scan('Список проблем уже обновился. Проверьте актуальные сообщения и выберите действие ещё раз.','failure');
   const issue=state.issues[index];if(!issue||!['repair','clear','skip-info'].includes(action))return scan('Не удалось выполнить действие: проблема уже изменилась. Проверьте актуальный список.','failure');
   if(action==='skip-info'||issue.canSkipInfo){
    if(action!=='skip-info'||!issue.canSkipInfo||!issue.location)return scan('Действие недоступно для этой проблемы. Выберите действие из текущего списка.','failure');
    decisions.skipInfo.add(issue.location);
    const next=scan('');
    next.notice=`${issue.location}. Пропущен только блок сведений. Вопросы, ответы и медиа этим действием не затронуты.`;
    next.outcome=next.result?'success':'partial';
    if(!next.result)next.notice+=` Осталось проблем: ${next.issues.length}.`;
    return next;
   }
   if(action==='repair'){
    if(!issue.canRepair||issue.target?.kind!=='question')return scan('Автоисправление для этой проблемы недоступно: редактор не может изменить её без риска потерять данные. Можно очистить проблемный вопрос или раунд в импортируемой копии.','failure');
    decisions.repairQuestions.add(issue.target.key);
    const next=scan('');
    const remainingForTarget=next.issues.filter(item=>item.target?.key===issue.target.key);
    if(next.result){next.notice='Тип «Другой» заменён на обычный финальный вопрос. Остальные данные вопроса сохранены.';next.outcome='success';}
    else if(remainingForTarget.length){next.notice=`Тип вопроса исправлен безопасным способом, но у этого вопроса осталось проблем: ${remainingForTarget.length}. Подробности перечислены ниже.`;next.outcome='partial';}
    else{next.notice=`Тип вопроса исправлен. Осталось проблем в паке: ${next.issues.length}. Проверьте список ниже.`;next.outcome='partial';}
    return next;
   }
   if(!issue.target)return scan('Очистка недоступна: не удалось определить вопрос или раунд. Проверьте исходный файл.','failure');
   const {kind,key}=issue.target;
   if(kind==='question')decisions.clearQuestions.add(key);
   else if(kind==='round')decisions.clearRounds.add(key);
   else return scan('Очистка недоступна для этого типа проблемы. Исходный пак не изменён.','failure');
   const next=scan('');
   next.notice=kind==='question'?'Вопрос очищен в импортируемой копии. Его место на поле сохранено.':'Раунд очищен в импортируемой копии. Темы и места вопросов сохранены.';
   next.outcome=next.result?'success':'partial';
   if(!next.result)next.notice+=` Осталось проблем: ${next.issues.length}.`;
   return next;
  }
 };
}
