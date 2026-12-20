'use strict';
globalThis.Engine31=(()=>{
  const check=(ok,msg='Invalid sync file')=>{if(!ok)throw Error(msg)};
  const copy=x=>JSON.parse(JSON.stringify(x));
  const uid=()=>crypto.randomUUID();
  const digest=async data=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',
    data instanceof Blob?await data.arrayBuffer():new TextEncoder().encode(JSON.stringify(data)))),n=>n.toString(16).padStart(2,'0')).join('');
  const safe=k=>typeof k==='string'&&!['__proto__','constructor','prototype'].includes(k);
  const key=k=>safe(k)&&/^[a-zA-Z0-9_.:-]{1,200}$/.test(k);
  const hash=x=>AnkiSyncMergeCore.hash(x);
  function rows(data){
    const map=new Map([['library',{categories:data.categories,starredCollectionDeleted:!!data.starredCollectionDeleted,pendingStarredLinks:data.pendingStarredLinks||[]}]]);
    check(Array.isArray(data.categories)&&data.categories.every(x=>typeof x==='string'));
    for(const [d,{cards,...meta}] of Object.entries(data.decks)){
      check(key(d)&&Array.isArray(cards)&&typeof meta.name==='string','Invalid deck identifier or format');
      map.set(JSON.stringify([d]),meta);
      for(const c of cards){
        const id=JSON.stringify([d,String(c.id)]);
        check(c.id!=null&&!map.has(id),'Missing or duplicate card ID in '+meta.name);
        map.set(id,c);
      }
    }
    return map;
  }
  function shadow(data){
    return Object.fromEntries(Array.from(rows(data),([id,row])=>[id,Object.fromEntries(Object.entries(row).map(([k,v])=>[k,hash(v)]))]));
  }
  function diff(old,data){
    const changes=[],current=rows(data),next=shadow(data);
    for(const [id,row] of current){
      if(!old[id])changes.push([id,null,null,row]);
      else for(const k of new Set([...Object.keys(old[id]),...Object.keys(row)])){
        const before=old[id][k]??null;
        if(before!==(next[id][k]??null))changes.push(Object.hasOwn(row,k)?[id,k,before,row[k]]:[id,k,before]);
      }
    }
    for(const id of Object.keys(old))if(!current.has(id))changes.push([id,null,hash(old[id])]);
    return {changes,next};
  }
  function apply(data,event){
    const map=rows(data);
    for(const patch of event.changes){
      const [id,k,before,value]=patch,del=patch.length===3;
      check(typeof id==='string'&&(k===null||safe(k))&&(del||patch.length===4));
      const row=map.get(id);
      const conflict='Conflicting edits to '+(k||'a card or deck')+'. Files retained. Review both copies before retrying.';
      if(k===null){
        check(id!=='library');
        if(del){
          if(row)check(hash(Object.fromEntries(Object.entries(row).map(([f,v])=>[f,hash(v)])))===before,conflict);
          map.delete(id);
        }else{
          check(value&&typeof value==='object'&&!Array.isArray(value));
          check(!row||hash(row)===hash(value),conflict);
          map.set(id,copy(value));
        }
      }else{
        check(row,conflict);
        const actual=Object.hasOwn(row,k)?hash(row[k]):null;
        if(actual===(del?null:hash(value)))continue;
        if(actual!==before&&['lastIndex','lastCardId'].includes(k))continue;
        check(actual===before,conflict);
        if(del)delete row[k];else row[k]=copy(value);
      }
    }
    const out={...map.get('library'),decks:{}};
    for(const [id,v] of map){
      if(id==='library')continue;
      const parts=JSON.parse(id),[d,c]=parts;
      check(key(d)&&id===JSON.stringify(parts));
      if(parts.length===1)out.decks[d]={...v,cards:[]};
      else{
        check(parts.length===2&&String(v.id)===c&&Object.hasOwn(out.decks,d),'Deck changed or removed. Updates retained.');
        out.decks[d].cards.push(v);
      }
    }
    rows(out);
    return out;
  }
  async function pack(library,events){
    const body={format:'AnkiSync31-update',library,consolidate:true,events};
    return JSON.stringify({...body,checksum:await digest(body)});
  }
  async function merge(main,files){
    const result=copy(main),pending=new Map(),seen=new Set(main.seen);
    for(const text of files){
      const {checksum,...body}=JSON.parse(text);
      check(body.format==='AnkiSync31-update'&&body.library===main.library&&await digest(body)===checksum,'Wrong library or damaged update. Files retained.');
      for(const e of body.events){
        check(key(e.id)&&Array.isArray(e.changes)&&Array.isArray(e.after));
        if(seen.has(e.id))continue;
        if(pending.has(e.id))check(JSON.stringify(pending.get(e.id))===JSON.stringify(e),'Duplicate update ID');
        pending.set(e.id,e);
      }
    }
    while(pending.size){
      const size=pending.size;
      for(const [id,e] of pending)if(e.after.every(p=>seen.has(p))){
        result.data=apply(result.data,e);
        seen.add(id);pending.delete(id);
      }
      check(size!==pending.size,'Missing earlier update. Include the latest deck archive and all update files.');
    }
    result.seen=[...seen];
    if(result.seen.length!==main.seen.length)result.revision++;
    return result;
  }
  const empty=name=>name+' returned 0 bytes. Check the size in iCloud Drive and wait for the download. Keep all backups and updates.';
  async function bytes(file,name){
    check(file.size>0,empty(name));
    const data=await file.arrayBuffer();
    check(data.byteLength>0,empty(name));
    check(data.byteLength===file.size,name+' changed during reading. Reopen the file.');
    return data;
  }
  async function read(blob){
    const name=blob.name||'deck archive';
    let data,zip;
    try{data=await bytes(blob,name)}
    catch(e){
      if(e.name==='Error')throw e;
      throw Error(name+' could not be read. Wait for the download and select it again.');
    }
    try{zip=await JSZip.loadAsync(data,{checkCRC32:true})}
    catch{throw Error(name+' failed the archive check. Download a complete copy and keep your backups.')}
    check(zip.file('ankisync-v31.json')&&(zip.file('collection.anki2')||zip.file('collection.anki21')||zip.file('collection.anki21b')),'Select a linked deck archive.');
    const {checksum,...body}=JSON.parse(await zip.file('ankisync-v31.json').async('string'));
    check(body.format==='AnkiSync31'&&key(body.library)&&Array.isArray(body.seen)&&Number.isSafeInteger(body.revision)&&await digest(body)===checksum,'deck archive failed verification');
    rows(body.data);
    return body;
  }
  async function get(dir,name){
    let found=false;
    for(let attempt=0;attempt<4;attempt++){
      try{
        const handle=await dir.getFileHandle(name);
        found=true;
        const file=await handle.getFile();
        const data=await bytes(file,name);
        const current=await handle.getFile();
        check(current.size===data.byteLength&&current.lastModified===file.lastModified,name+' changed during reading. Retry when iCloud finishes.');
        return new Blob([data],{type:file.type});
      }catch(e){
        if(e.name==='NotFoundError'&&!found)return null;
        if(e.name==='NotAllowedError'||e.name==='SecurityError')throw e;
        if(attempt===3){
          if(e.name==='Error')throw e;
          throw Error(name+' is changing or unavailable. Wait for iCloud and reconnect the folder.');
        }
        await new Promise(resolve=>setTimeout(resolve,400*2**attempt));
      }
    }
  }
  async function put(dir,name,blob){
    const sum=await digest(blob);
    const stream=await (await dir.getFileHandle(name,{create:true})).createWritable();
    try{await stream.write(blob);await stream.close()}catch(e){await stream.abort().catch(()=>{});throw e}
    const saved=await get(dir,name);
    check(saved&&await digest(saved)===sum,'Write verification failed for '+name);
    return saved;
  }
  async function publish(dir,previous,main,files,build,status,archiveName){
    check(/\.apkg$/i.test(archiveName)&&!/[\\/]/.test(archiveName),'Invalid archive filename');
    const verified=new Set(main.seen);
    for(const [path,text] of files){
      const body=JSON.parse(text);
      check(/^update-.*\.json$/i.test(path)&&body.library===main.library&&body.events.length&&body.events.every(e=>verified.has(e.id)),'Unmerged update retained.');
      await merge(main,[text]);
    }
    const name=archiveName,oldSum=previous&&await digest(previous);
    status('Building '+name+'…');
    const blob=await build({...main,checksum:await digest(main)});
    const verify=async b=>check(JSON.stringify(await read(b))===JSON.stringify(main),'Archive mismatch. Updates retained.');
    await verify(blob);
    if(previous){
      status('Saving previous version…');
      const backups=await dir.getDirectoryHandle('AnkiSync Backups',{create:true});
      const folder=await backups.getDirectoryHandle(main.library,{create:true});
      const backup=main.revision===1?'Original.apkg':'Previous.apkg';
      if(backup==='Original.apkg')check(!await get(folder,backup),'Original backup already exists.');
      await put(folder,backup,previous);
    }
    const current=await get(dir,name);
    check(previous?current&&await digest(current)===oldSum:!current,'deck archive changed. Retry.');
    status('Writing and verifying '+name+'…');
    await verify(await put(dir,name,blob));
    status('Removing verified updates…');
    for(const [path,text] of files){
      check(/^update-.*\.json$/i.test(path));
      const file=await get(dir,path);
      if(file&&await file.text()===text)await dir.removeEntry(path);
    }
  }
  return {uid,check,copy,shadow,diff,pack,merge,read,get,put,publish};
})();
