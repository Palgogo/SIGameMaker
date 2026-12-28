const escape=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const repairReason=issue=>{
 if(issue.canRepair)return 'Можно заменить только неподдерживаемый тип вопроса. Текст, ответ и медиа останутся на месте.';
 if(issue.code==='question-type')return 'Для этого типа вопроса нет безопасного автоматического преобразования. Можно очистить вопрос в импортируемой копии.';
 if(issue.code==='script')return 'Собственный сценарий содержит игровую логику. Автоматически менять его нельзя; сохраните оригинал и перепишите сценарий вручную.';
 if(issue.code==='unsupported-info')return 'Исправьте сведения в исходном редакторе и сохраните новую копию пака.';
 return 'Безопасное автоисправление для этой проблемы не предусмотрено. Очистка затронутого вопроса или раунда доступна только в импортируемой копии.';
};
function issueActions(issue,index,revision){
 if(!issue.target)return '';
 if(issue.canSkipInfo)return `<div class="import-problem-actions">
  <span>В копии и при экспорте будет отсутствовать весь этот блок сведений, включая поддерживаемые записи. Исходный файл сохранится.</span>
  <button type="button" class="secondary" data-action="import-skip-info" data-index="${index}" data-revision="${revision}">Пропустить только сведения</button>
 </div>`;
 return `<div class="import-problem-actions">${issue.canRepair?`<button type="button" class="primary import-repair-button" data-action="import-repair" data-index="${index}" data-revision="${revision}">Исправить тип вопроса</button>`:`<span class="import-repair-unavailable">Автоисправление недоступно. ${escape(repairReason(issue))}</span>`}<button type="button" class="secondary import-clear-button" data-action="import-clear" data-index="${index}" data-revision="${revision}" ${issue.target?'':`disabled title="Не удалось определить вопрос или раунд"`}>${issue.target?.kind==='round'?'Очистить раунд':'Очистить вопрос'}</button><span>${issue.target?.kind==='question'?'Очистка удалит содержимое вопроса только в импортируемой копии.':issue.target?.kind==='round'?'Очистка затронет все вопросы раунда только в импортируемой копии.':'Структура пака недоступна; очистка невозможна.'}</span></div>`;
}
export function importReportHTML(error,filename,{interactive=false,downloadReport=false,revision=0,notice='',outcome=''}={}){
 const issues=error.issues?.length?error.issues:[{location:'Файл',message:error.message||'Не удалось прочитать файл.'}];
 return `<p class="dialog-description">Не удалось открыть «${escape(filename)}». Найдено причин: ${issues.length}.</p>${notice?`<p class="import-review-notice ${outcome==='failure'?'is-failure':outcome==='partial'?'is-partial':'is-success'}" role="status">${escape(notice)}</p>`:''}${interactive||downloadReport?'<button type="button" class="secondary import-report-download" data-action="download-import-report">Скачать отчёт об импорте</button>':''}<ol class="import-problems" aria-label="Причины отказа импорта">${issues.map((issue,index)=>`<li data-problem-key="${escape(JSON.stringify([issue.target?.key||issue.location,issue.code,issue.message]))}"><strong>${escape(issue.location)}</strong><p>${escape(issue.message)}</p>${interactive?issueActions(issue,index,revision):''}</li>`).join('')}</ol><p class="dialog-description">Текущий черновик не заменён. ${interactive?'Исправляйте только те проблемы, для которых доступно безопасное действие. После устранения всех ошибок появится кнопка «Открыть пак». Исходный .siq не изменяется.':'Проверьте исходный файл и повторите импорт.'}</p>`;
}

export function importReadyHTML(state,filename){
 const cleared=state.summary?.clearedQuestions||state.summary?.clearedRounds;
 const repaired=state.summary?.repairedQuestions||0;
 const skipped=state.summary?.skippedInfo||[];
 return `<p class="dialog-description">«${escape(filename)}»</p><section class="import-review-notice is-success" role="status"><strong>Проблем импорта больше нет</strong><p>${escape(state.notice||'Пак проверен и готов к открытию.')}</p></section>${skipped.length?`<details class="import-review-notice is-partial"><summary>Пропущено блоков сведений — ${skipped.length}</summary><p>Авторы, источники, комментарии и расширения из этих блоков не попадут в экспорт.</p><ul>${skipped.map(location=>`<li>${escape(location)}</li>`).join('')}</ul></details>`:''}${repaired?`<p class="dialog-description">Исправлено типов вопросов: ${repaired}.</p>`:''}<p class="dialog-description import-ready-description">Проверка пройдена. Теперь можно открыть пак в редакторе.</p>${cleared?'<p class="dialog-description">Очищенные вопросы остались пустыми. Их нужно заполнить перед экспортом.</p>':''}<p class="dialog-description">Текущий черновик пока не заменён. Исходный файл не изменён.</p>`;
}
