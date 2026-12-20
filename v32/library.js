'use strict';
window.F31=(()=>{
  const E=Engine31,$=id=>document.getElementById(id),mainNameDefault='Main.apkg';
  let mainName=mainNameDefault;
  async function chooseArchive(dir){
    const names=[]; for await(const name of dir.keys())if(/\.apkg$/i.test(name)&&name!=='Previous.apkg')names.push(name);
    E.check(names.length<=1,'Multiple archives: use a folder containing one original deck.');
    return names[0]||mainNameDefault;
  }
  const snapshot=()=>E.copy({decks:appState.decks,categories:appState.categories,starredCollectionDeleted:!!appState.starredCollectionDeleted,pendingStarredLinks:appState.pendingStarredLinks||[]});
  let folder=null,ready=false,busy=false,timer,writing=Promise.resolve(),generation=0,problem='';
  let recoveryParent=null;
  const isFolder=name=>name==='AnkiSync31'||/^AnkiSync31-Copy-[a-f0-9]{12}$/.test(name);
  const studying=()=>!$('view-study').classList.contains('hidden');
  const state=()=>appState.sync31;
  const pending=()=>state()?.pending||[];
  function status(text,error=false){
    const el=$('status31');
    el.textContent=text;el.dataset.error=String(error);
    $('export31').hidden=!!folder||!pending().length;
    $('merge31').hidden=!folder;
    $('folder31').hidden=!!folder||!window.showDirectoryPicker;
    $('open31').hidden=!!folder;
    $('recover31').hidden=!error||!recoveryParent||!!state()||!!folder;
    $('open31').textContent=window.showDirectoryPicker?'Open files':'Open from Files';
    $('leave31').hidden=!folder;
  }
  function fail(e){
    if(e.name==='AbortError')return;
    problem=e.message||String(e);
    if(/End of data reached|Corrupted zip/i.test(problem))problem='Could not read the complete archive. Check its size and download it before retrying.';
    status(problem,true);
  }
  function normal(){
    if(problem)return status(problem,true);
    if(folder)return status('Saved in '+folder.name+' · iCloud upload unconfirmed');
    if(pending().length)return status(pending().length+' pending · Export and upload to iCloud Drive');
    if(!window.showDirectoryPicker&&!state())return status('Manual transfer · Choose Main.apkg and update files from iCloud Drive');
    status(state()?'Main.apkg · Revision '+state().revision+' · Manual transfer':'Open Main.apkg and updates, or import your original decks');
  }
  function download(blob,name){
    const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=name;
    a.click();setTimeout(()=>URL.revokeObjectURL(a.href),60000);
  }
  function idle(){
    clearTimeout(timer);
    if(folder)timer=setTimeout(()=>run(mergeFolder),300000);
  }
  async function run(fn){
    if(busy||!ready)return false;
    busy=true;problem='';
    try{await fn();return true}
    catch(e){fail(e);return false}
    finally{busy=false}
  }
  async function writeEvent(dir,library,event){
    const path='update-'+event.id+'.json',text=await E.pack(library,[event]);
    const file=await E.get(dir,path);
    if(file)E.check(await file.text()===text,'Update file changed. Original retained.');
    else await E.put(dir,path,new Blob([text],{type:'application/json'}));
  }
  function changed(){
    if(!ready)return;
    generation++;
    if(!state()){status(window.showDirectoryPicker?'Local decks · Connect folder to create Main.apkg':'Local decks · Open Main.apkg for manual transfer');return}
    try{
      const s=state(),{changes,next}=E.diff(s.shadow,snapshot());
      if(!changes.length)return;
      const event={id:E.uid(),after:s.heads,changes};
      s.pending.push(event);s.heads=[event.id];s.shadow=next;
      if(!folder){normal();return}
      const dir=folder;
      status('Saving update…');idle();
      writing=writing.then(()=>writeEvent(dir,s.library,event)).then(()=>{if(!busy)normal()}).catch(fail);
    }catch(e){fail(e)}
  }
  async function install(main,extra=[]){
    const current=state(),ids=new Set(main.seen);
    const pending=(current?.pending||[]).filter(e=>!ids.has(e.id));
    const data=main.data;
    appState.sync31={library:main.library,revision:main.revision,seen:main.seen,extra,shadow:E.shadow(data),pending,heads:[...extra,...pending.slice(-1).map(e=>e.id)]};
    if(AnkiSyncMergeCore.hash(snapshot())!==AnkiSyncMergeCore.hash(data)){
      Object.assign(appState,E.copy(data));
      appState.selectedCategory='ALL';
      renderCategories();renderDecks();refreshAnkiImportDeckOptions();
    }
    E.check(await saveLocalState(),'Browser save failed. Keep this page open and export changes.');
  }
  function compatible(main){
    const s=state();
    if(!s){
      E.check(!Object.values(appState.decks).some(d=>d.cards.length)||confirm('Replace local decks with this V31 library? Back up local decks first.'),'Open cancelled. Local decks retained.');
      return;
    }
    E.check(s.library===main.library,'Different library. Open the matching Main.apkg.');
    const ids=new Set(main.seen);
    E.check(main.revision>=s.revision&&s.seen.every(id=>ids.has(id)),'Older or divergent Main.apkg. Get the latest version and all pending updates.');
  }
  async function build(body){
    const result=await saveAllDecksToFile(null,{buildOnly:true,exportFilename:mainName,state31:body});
    return result.blob;
  }
  async function mergeFolder(){
    E.check(folder,'Choose your V31 folder first.');
    await writing;problem='';
    const dir=folder,g=generation;
    status('Checking Main.apkg and updates…');
    const previous=await E.get(dir,mainName);
    E.check(previous,'Missing Main.apkg. Check iCloud Drive before continuing.');
    const main=await E.read(previous);
    compatible(main);
    for(const event of pending())if(!main.seen.includes(event.id))await writeEvent(dir,main.library,event);
    const files=new Map();
    for await(const path of dir.keys()){
      if(/^update-.*\.json$/i.test(path)){
        const update=await E.get(dir,path);
        E.check(update,path+' disappeared. Recheck the folder.');
        files.set(path,await update.text());
      }
    }
    status('Applying '+files.size+' update files…');
    const merged=await E.merge(main,files.values());
    E.check((state()?.extra||[]).every(id=>merged.seen.includes(id)),'Previously opened updates are missing. Restore the files first.');
    E.check(g===generation,'New local changes. Consolidation deferred.');
    if(studying()&&AnkiSyncMergeCore.hash(snapshot())!==AnkiSyncMergeCore.hash(merged.data)){
      status('Updates waiting · Return to Decks to merge');return;
    }
    if(files.size)await E.publish(dir,previous,merged,files,build,status,mainName);
    E.check(g===generation,'New edits retained. Consolidate again.');
    await install(merged);
    status('Verified in '+dir.name+' · Revision '+merged.revision+' · iCloud upload unconfirmed');
  }
  function remembered(value){
    return new Promise(resolve=>{
      if(!idbDB)return resolve(null);
      try{
        const tx=idbDB.transaction('state',value===undefined?'readonly':'readwrite'),store=tx.objectStore('state');
        const request=value===undefined?store.get('publisher31'):value?store.put(value,'publisher31'):store.delete('publisher31');
        tx.oncomplete=()=>resolve(request.result);
        tx.onabort=tx.onerror=()=>resolve(null);
      }catch{resolve(null)}
    });
  }
  function device(){
    let id=localStorage.getItem('V31-Web:publisher');
    if(!id){id=E.uid();localStorage.setItem('V31-Web:publisher',id)}
    return id;
  }
  async function connect(saved,newCopy=false){
    recoveryParent=null;
    const parent=saved||await showDirectoryPicker({mode:'readwrite',id:'anki31'});
    const dir=parent;
    mainName=await chooseArchive(dir);
    status('Reading '+dir.name+'/'+mainName+'…');
    let previous;
    try{previous=await E.get(dir,mainName)}
    catch(e){
      if(!saved&&!state()&&/^Main.apkg returned 0 bytes/.test(e.message)&&Object.values(appState.decks).some(d=>d.cards.length)){
        for await(const entry of dir.keys())if(entry!==mainName)throw e;
        recoveryParent=parent;
        throw Error(dir.name+'/Main.apkg returned 0 bytes. Wait for iCloud or create a separate copy of local decks.');
      }
      throw e;
    }
    if(previous){
      const main=await E.read(previous);
      E.check(main.publisher===device(),'Only the original publishing browser can consolidate. Use Open files on this device.');
      folder=dir;
      try{await mergeFolder()}catch(e){folder=null;throw e}
    }else{
      E.check(!state(),'Select the original AnkiSync31 folder containing Main.apkg.');
      for await(const entry of dir.keys())throw Error('Folder is not empty. Restore Main.apkg before continuing.');
      E.check(Object.values(appState.decks).some(d=>d.cards.length),'Import your decks first, then choose this folder again.');
      E.check(!saved||newCopy,'Reconnect manually to create a library.');
      if(!saved)E.check(confirm('Create '+dir.name+'/Main.apkg from all local decks? Use this browser as the only publisher.'),'Creation cancelled.');
      const g=generation;
      const main={format:'AnkiSync31',library:E.uid(),publisher:device(),revision:1,seen:[],data:snapshot()};
      await E.publish(dir,null,main,[],build,status,mainName);
      E.check(g===generation,'Decks changed while creating the library. Back up local changes before reopening.');
      folder=dir;await install(main);normal();
    }
    await remembered(dir);idle();
  }
  async function open(files){
    const g=generation;
    const archives=files.filter(f=>/\.apkg$/i.test(f.name)),updates=files.filter(f=>/\.json$/i.test(f.name));
    E.check(archives.length===1&&updates.length+1===files.length,'Select one V31 Main.apkg and any pending JSON updates together.');
    status('Verifying library…');
    mainName=archives[0].name;
    const main=await E.read(archives[0]);compatible(main);
    const texts=await Promise.all(updates.map(async f=>{
      const text=await f.text();
      E.check(text.trim(),f.name+' is empty. Download it again before continuing.');
      return text;
    }));
    const incoming=await E.merge(main,texts);
    E.check((state()?.extra||[]).every(id=>incoming.seen.includes(id)),'Include all previously opened update files.');
    const merged=await E.merge(incoming,[await E.pack(main.library,pending())]);
    E.check(g===generation,'Local changes detected. Reopen the files.');
    const extra=incoming.seen.filter(id=>!main.seen.includes(id));
    await install({...main,data:merged.data},extra);
    normal();
  }
  async function send(){
    const events=pending().slice();
    E.check(events.length,'No changes to export.');
    const text=await E.pack(state().library,events);
    download(new Blob([text],{type:'application/json'}),'update-'+E.uid()+'.json');
    status('Save the downloaded JSON beside Main.apkg in iCloud Drive · Awaiting consolidation');
  }
  function boot(){
    if(!window.showDirectoryPicker)$('files31').removeAttribute('accept');
    ready=true;normal();
    if(state()&&window.showDirectoryPicker)remembered().then(async dir=>{
      if(dir&&!busy&&!folder&&await dir.queryPermission({mode:'readwrite'})==='granted')run(()=>connect(dir));
    }).catch(()=>{});
    $('folder31').onclick=()=>run(connect);
    $('recover31').onclick=()=>run(async()=>{
      E.check(recoveryParent&&!state()&&!folder,'Reconnect the folder to check the file.');
      const decks=Object.values(appState.decks),count=decks.reduce((n,d)=>n+d.cards.length,0);
      const name='AnkiSync31-Copy-'+E.uid().replaceAll('-','').slice(0,12);
      if(!confirm('Create '+name+'/Main.apkg from '+count+' local cards? This separate library excludes any missing decks or cloud updates. Your old files will stay untouched.'))return;
      const dir=await recoveryParent.getDirectoryHandle(name,{create:true});
      for await(const entry of dir.keys())throw Error('Copy folder already in use. Reconnect and retry.');
      await connect(dir,true);
    });
    $('leave31').onclick=()=>run(async()=>{await writing;folder=null;await remembered(null);clearTimeout(timer);normal()});
    $('merge31').onclick=()=>run(mergeFolder);
    $('export31').onclick=()=>run(send);
    $('open31').onclick=()=>$('files31').click();
    $('files31').onchange=e=>{const files=[...e.target.files];e.target.value='';if(files.length)run(()=>open(files))};
    for(const event of ['pointerdown','keydown','input','scroll'])addEventListener(event,idle,{passive:true});
    document.addEventListener('visibilitychange',()=>{if(document.hidden&&folder&&pending().length)run(mergeFolder)});
    addEventListener('pagehide',()=>{if(folder&&pending().length)run(mergeFolder)});
    if('serviceWorker' in navigator)navigator.serviceWorker.register('./sw.js').catch(()=>{});
  }
  return {boot,changed,home:()=>{if(folder&&!busy)run(mergeFolder)},beforeStudy:()=>folder?run(mergeFolder):!busy};
})();
