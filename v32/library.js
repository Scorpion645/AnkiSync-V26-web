'use strict';
window.F31=(()=>{
  const E=Engine31,$=id=>document.getElementById(id),folders=new Map(),hash=AnkiSyncMergeCore.hash;
  let active='',ready=false,busy=false,timer,generation=0,writing=Promise.resolve();
  const states=()=>appState.sync31||{};
  const dataFor=d=>E.copy({decks:{[d.id]:d},categories:[],pendingStarredLinks:[],starredCollectionDeleted:false});
  function status(message,error=false){
    $('status31').textContent=message;
    $('status31').dataset.error=String(error);
    const select=$('deck32'),list=Object.keys(states()).filter(id=>appState.decks[id]);
    if(!list.includes(active))active=list[0]||'';
    select.replaceChildren(...list.map(id=>new Option(appState.decks[id].name,id)));
    select.value=active;select.hidden=list.length<2;
    $('merge31').hidden=$('leave31').hidden=!folders.has(active);
    $('folder31').hidden=!window.showDirectoryPicker;
    $('export31').hidden=!states()[active]?.pending.length;
    $('open31').textContent=window.showDirectoryPicker?'Open files':'Open from Files';
  }
  function normal(){
    const s=states()[active];
    status(!s?(window.showDirectoryPicker?'Choose a folder with one original .apkg':'Manual sync · Select a linked .apkg and its JSON updates'):
      s.name+' · '+(folders.has(active)?'Folder connected · iCloud upload unconfirmed':'Manual transfer')+
      (s.pending.length?' · '+s.pending.length+' awaiting consolidation':' · Revision '+s.revision));
  }
  function fail(e){if(e.name==='AbortError')normal();else status(e.message||String(e),true)}
  async function run(fn){
    if(!ready||busy){status('Sync in progress · Try again shortly');return false;}
    busy=true;
    try{await fn();normal();return true}catch(e){fail(e);return false}finally{busy=false}
  }
  function remembered(id,value){
    return new Promise(resolve=>{
      if(!idbDB)return resolve(null);
      try{
        const tx=idbDB.transaction('state',value===undefined?'readonly':'readwrite'),store=tx.objectStore('state');
        const request=value===undefined?store.get('folder32:'+id):value?store.put(value,'folder32:'+id):store.delete('folder32:'+id);
        tx.oncomplete=()=>resolve(request.result);
        tx.onabort=tx.onerror=()=>resolve(null);
      }catch{resolve(null)}
    });
  }
  function device(){
    let id=localStorage.getItem('V32-Web:publisher');
    if(!id){id=E.uid();localStorage.setItem('V32-Web:publisher',id)}
    return id;
  }
  function single(main){
    const entries=Object.entries(main.data.decks);
    E.check(entries.length===1&&entries[0][0]===entries[0][1].id&&!ankiIsStarDeck(entries[0][0]),'Use a single deck in each folder.');
    return entries[0][0];
  }
  async function writeEvent(dir,library,event){
    const name='update-'+event.id+'.json',text=await E.pack(library,[event]);
    const existing=await E.get(dir,name);
    if(existing)E.check(await existing.text()===text,'Update changed. Both copies retained.');
    else await E.put(dir,name,new Blob([text],{type:'application/json'}));
  }
  function changed(){
    if(!ready)return;
    generation++;
    try{
      for(const [id,s] of Object.entries(states())){
        const d=appState.decks[id];if(!d)continue;
        const {changes,next}=E.diff(s.shadow,dataFor(d));
        if(!changes.length)continue;
        const event={id:E.uid(),after:s.heads,changes};
        s.pending.push(event);s.heads=[event.id];s.shadow=next;active=id;
        const dir=folders.get(id);
        if(dir){
          status('Saving update…');
          writing=writing.then(()=>writeEvent(dir,s.library,event)).then(()=>{if(!busy)normal()}).catch(fail);
          idle();
        }else normal();
      }
    }catch(e){fail(e)}
  }
  async function install(main,result,name,dir){
    const id=single(main),s=states()[id],seen=new Set(main.seen);
    E.check(single(result)===id,'Deck identifier changed.');
    const pending=(s?.pending||[]).filter(e=>!seen.has(e.id));
    const extra=result.seen.filter(k=>!seen.has(k));
    const deck=result.data.decks[id];
    appState.sync31??={};
    appState.sync31[id]={name,library:main.library,revision:main.revision,baseHash:hash(main.data),seen:main.seen,heads:extra,
      shadow:E.shadow(dataFor(deck)),pending};
    if(hash(appState.decks[id])!==hash(deck))appState.decks[id]=E.copy(deck);
    if(deck.category&&!appState.categories.includes(deck.category))appState.categories.push(deck.category);
    active=id;
    if(dir)folders.set(id,dir);
    renderCategories();renderDecks();refreshAnkiImportDeckOptions();
    E.check(await saveLocalState(),'Browser save failed. Keep this page open and export pending changes.');
    if(dir)await remembered(id,dir);
  }
  async function inspect(file,name){
    E.check(file?.size,name+' is empty. Download it in iCloud Drive and try again.');
    const zip=await JSZip.loadAsync(await file.arrayBuffer(),{checkCRC32:true});
    if(zip.file('ankisync-v31.json'))return {main:await E.read(file),zip};
    return {zip};
  }
  async function sync(dir,file,name,texts=[],expected=''){
    const g=generation;
    status('Checking '+name+'…');
    E.check(typeof JSZip!=='undefined','Archive tools did not load. Check your connection and reload.');
    const {main,zip}=await inspect(file,name);
    if(!main){
      E.check(typeof initSqlJs==='function','Anki import tools did not load. Check your internet connection and reload.');
      E.check(dir&&!expected&&!texts.length,'Connect the original folder on a desktop first. Use Import for local study.');
      for await(const path of dir.keys())E.check(!/^update-.*\.json$/i.test(path),'Unlinked archive with updates. Restore the linked archive before syncing.');
      const deck=await handleAnkiFileUpload({target:{files:[new File([file],name)],value:''}},{parseOnly:true,folderBatch:true});
      E.check(!Object.values(states()).some(s=>s.name===name),'A deck with this filename is already linked. Check the original folder.');
      E.check(confirm('Link '+name+' ('+deck.cards.length+' cards)? A backup will be verified before adding AnkiSync data to this archive. Its original Anki database stays unchanged. Use Save As for an updated Anki export.'),'Link cancelled.');
      const first={format:'AnkiSync31',library:E.uid(),publisher:device(),revision:1,seen:[],data:dataFor(deck),preserve:true};
      E.shadow(first.data);
      E.check(g===generation,'Local changes detected. Retry.');
      await E.publish(dir,file,first,new Map(),body=>embed(zip,body),status,name);
      return install(first,first,name,dir);
    }
    const id=single(main),s=states()[id];
    E.check(!expected||expected===id,'Different deck in this folder.');
    E.check(dir||!folders.has(id),'Disconnect this deck before opening it manually.');
    E.check(s?s.library===main.library&&main.revision>=s.revision&&(main.revision!==s.revision||hash(main.data)===s.baseHash)&&s.seen.every(k=>main.seen.includes(k)):!appState.decks[id],
      'Older or different deck. Local changes retained.');
    const files=new Map();
    if(dir){
      for(const event of s?.pending||[])if(!main.seen.includes(event.id))await writeEvent(dir,main.library,event);
      for await(const path of dir.keys())if(/^update-.*\.json$/i.test(path)){
        const update=await E.get(dir,path);
        E.check(update,'An update moved. Retry sync.');
        files.set(path,await update.text());
      }
      texts=[...files.values()];
    }
    const result=await E.merge(main,[...texts,await E.pack(main.library,s?.pending||[])]);
    E.check(single(result)===id&&(s?.heads||[]).every(k=>result.seen.includes(k)),'Include all previous updates and the latest deck.');
    E.check(g===generation,'New edits retained. Retry sync.');
    if(!$('view-study').classList.contains('hidden')&&hash(appState.decks[id])!==hash(result.data.decks[id]))
      throw Error('Updates waiting. Return to Decks to sync.');
    let base=main;
    if(dir&&files.size&&main.publisher===device()){
      const build=body=>main.preserve?embed(zip,body):rebuild(name,body);
      if(result.revision>main.revision)await E.publish(dir,file,result,files,build,status,name);
      base=result;
    }
    E.check(g===generation,'New edits retained. Retry sync.');
    await install(base,result,name,dir);
  }
  function embed(zip,body){
    zip.file('ankisync-v31.json',JSON.stringify(body),{compression:'DEFLATE'});
    return zip.generateAsync({type:'blob'});
  }
  async function rebuild(name,body){
    return (await saveAllDecksToFile(null,{buildOnly:true,exportFilename:name,state31:body})).blob;
  }
  async function connect(id=''){
    const dir=await showDirectoryPicker({mode:'readwrite',id:'anki32'});
    await writing;
    const names=[];
    for await(const path of dir.keys())if(/\.apkg$/i.test(path))names.push(path);
    if(!names.length&&id&&!states()[id]){
      for await(const path of dir.keys())throw Error('Choose an empty folder for a new copy.');
      const d=appState.decks[id],name=/\.apkg$/i.test(d.sourceFileName)?d.sourceFileName:d.name.replace(/[\\/:*?"<>|]/g,'_')+'.apkg';
      E.check(confirm('Create '+name+' in '+dir.name+'? This browser will consolidate updates.'),'Cancelled.');
      const first={format:'AnkiSync31',library:E.uid(),publisher:device(),revision:1,seen:[],data:dataFor(d)};
      const g=generation;
      await E.publish(dir,null,first,new Map(),body=>rebuild(name,body),status,name);
      E.check(g===generation,'Deck changed during creation. Local edits kept.');
      await install(first,first,name,dir);
    }else{
      E.check(names.length===1,'Select a folder containing one .apkg. For a new copy use the deck menu and an empty folder.');
      const name=names[0];
      E.check(!id||states()[id],'For a local copy select an empty folder. Use Connect folder above to open an existing archive.');
      await sync(dir,await E.get(dir,name),name,[],id);
    }
    idle();
  }
  async function refresh(id){
    await writing;
    const dir=folders.get(id),name=states()[id].name;
    const file=await E.get(dir,name);
    E.check(file,'Missing '+name+'. Check the iCloud folder.');
    await sync(dir,file,name,[],id);
  }
  function all(){
    if(!folders.size)return;
    run(async()=>{const errors=[];for(const id of folders.keys())if(appState.decks[id]){
      try{await refresh(id)}catch(e){errors.push(e.message)}
    }E.check(!errors.length,errors.join(' '))});
  }
  function idle(){clearTimeout(timer);if(folders.size)timer=setTimeout(all,300000)}
  function tile(parent,id){
    if(ankiIsStarDeck(id)||!window.showDirectoryPicker)return;
    const b=document.createElement('button');
    b.textContent=folders.has(id)?'Sync now':states()[id]?'Reconnect folder':'Create linked copy';
    b.onclick=e=>{e.stopPropagation();run(()=>folders.has(id)?refresh(id):connect(id))};
    parent.appendChild(b);
  }
  function boot(){
    ready=true;normal();
    $('deck32').onchange=e=>{active=e.target.value;normal()};
    $('folder31').onclick=()=>run(()=>connect());
    $('merge31').onclick=()=>run(()=>refresh(active));
    $('leave31').onclick=()=>run(async()=>{const id=active;await writing;folders.delete(id);await remembered(id,null);renderDecks()});
    $('open31').onclick=()=>$('files31').click();
    if(!window.showDirectoryPicker)$('files31').removeAttribute('accept');
    $('files31').onchange=e=>{
      const files=[...e.target.files];e.target.value='';
      if(files.length)run(async()=>{
        const archives=files.filter(f=>/\.apkg$/i.test(f.name)),updates=files.filter(f=>/\.json$/i.test(f.name));
        E.check(archives.length===1&&updates.length+1===files.length,'Select one linked .apkg and its update files.');
        await sync(null,archives[0],archives[0].name,await Promise.all(updates.map(f=>f.text())));
      });
    };
    $('export31').onclick=()=>run(async()=>{
      const s=states()[active],a=document.createElement('a');
      a.href=URL.createObjectURL(new Blob([await E.pack(s.library,s.pending)],{type:'application/json'}));
      a.download='update-'+E.uid()+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),60000);
    });
    for(const event of ['pointerdown','keydown','input','scroll'])addEventListener(event,idle,{passive:true});
    document.addEventListener('visibilitychange',()=>{if(!document.hidden)all()});
    if(window.showDirectoryPicker)run(async()=>{
      for(const id of Object.keys(states())){
        const dir=await remembered(id);
        if(dir&&appState.decks[id]&&await dir.queryPermission({mode:'readwrite'})==='granted')folders.set(id,dir);
      }
      renderDecks();idle();setTimeout(all,0);
    });
  }
  return {boot,changed,tile,home:all,beforeStudy:id=>folders.has(id)?run(()=>refresh(id)):!busy};
})();
