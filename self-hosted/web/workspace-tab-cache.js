/** Session-only LRU of clean, already decoded drafts. Never cache dirty work
 * or persist private media in browser storage. Active draft is held separately.
 * Eviction releases Blob and history references; object URLs belong to the UI.
 */
export function createWorkspaceTabCache({maxEntries=6,maxBytes=512*1024*1024}={}){
 const entries=new Map();let total=0;
 function weight(value){
  const seen=new Set();let bytes=0;
  function walk(v){
   if(typeof v==='string'){bytes+=v.length*2;return;}
   if(v===null||typeof v!=='object'){bytes+=8;return;}
   if(seen.has(v))return;seen.add(v);
   if(v instanceof Blob){bytes+=v.size;return;}
   if(v instanceof Map){bytes+=64;for(const [k,item] of v){walk(k);walk(item);}return;}
   bytes+=64;for(const [k,item] of Object.entries(v)){bytes+=k.length*2;walk(item);}
  }
  walk(value);return bytes;
 }
 function remove(id){const entry=entries.get(id);if(entry){total-=entry.bytes;entries.delete(id);}return entry?.value;}
 function remember(value){
  remove(value.doc.id);const bytes=weight(value);
  if(bytes>maxBytes||maxEntries<=0)return;
  entries.set(value.doc.id,{value,bytes});total+=bytes;
  while(entries.size>maxEntries||total>maxBytes)remove(entries.keys().next().value);
 }
 // Touch only after successful activation; a failed network or focus
 // confirmation must not discard an otherwise valid inactive draft.
 function find(id){return entries.get(id)?.value}
 return Object.freeze({remember,find,remove,stats:()=>({entries:entries.size,bytes:total})});
}
