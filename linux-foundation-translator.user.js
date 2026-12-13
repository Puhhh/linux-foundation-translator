// ==UserScript==
// @name         Linux Foundation Auto Translator
// @namespace    local.lf.translator
// @version      0.8.3
// @updateURL    https://raw.githubusercontent.com/Puhhh/linux-foundation-translator/main/linux-foundation-translator.user.js
// @downloadURL  https://raw.githubusercontent.com/Puhhh/linux-foundation-translator/main/linux-foundation-translator.user.js
// @description  Local EN -> RU, SCORM, contextual translation, custom glossary, backup and local read-aloud
// @match        https://linuxfoundation.org/*
// @match        https://*.linuxfoundation.org/*
// @match        https://*/scormcontent/*
// @match        https://*/*/scormcontent/*
// @run-at       document-idle
// @grant        none
// ==/UserScript==
(() => {
  'use strict';
  const isLF = host => /(^|\.)linuxfoundation\.org$/i.test(host);
  const topLevel = window === window.top;
  const channel = 'lf-local-translator-v5';
  const topOrigin = topLevel ? location.origin : location.ancestorOrigins?.[location.ancestorOrigins.length-1];
  try { if (!topOrigin || !isLF(new URL(topOrigin).hostname)) { return; } } catch (_) { return; }
  if (!topLevel && !isLF(location.hostname) && !/\/scormcontent\//i.test(location.pathname)) { return; }
  const frameId = crypto.randomUUID();
  const workers = new Map(), waiting = new Map();
  let remoteEpoch = -1, queued = 0, brokerPaused = false, helloTimer, helloAttempts = 0, acknowledged = false;
  const defaults = {auto:false, dynamic:false, bilingual:false, glossary:true, persistent:true, svg:false, collapsed:false, context:true, priority:true};
  const settingsKey='lf-auto-translator-v7-settings';
  let settings={...defaults};
  if(topLevel) { try { const current=localStorage.getItem(settingsKey); const saved=JSON.parse(current||localStorage.getItem('lf-auto-translator-v5-settings')||localStorage.getItem('lf-auto-translator-v4-settings')||'{}'); for(const k of Object.keys(defaults)) { if(typeof saved[k]==='boolean'&&(current||!['auto','dynamic'].includes(k))) { settings[k]=saved[k]; } } } catch (_) {} }
  function saveSettings(){if(topLevel) { try {localStorage.setItem(settingsKey,JSON.stringify(settings));}catch(_) {} }}
  const customKey='lf-auto-translator-v5-custom';
  let custom={glossary:[],corrections:[],position:null};
  const LIMIT=500, GROUP_MARK='LFXS';
  function validPairs(value, preserve=false){
    if(!Array.isArray(value)||value.length>LIMIT) { throw new Error('Слишком много записей (максимум 500)'); }
    const map=new Map();
    for(const pair of value){
      if(!Array.isArray(pair)||pair.length!==2||typeof pair[0]!=='string'||typeof pair[1]!=='string'){ throw new Error('Некорректная запись словаря'); }
      const a=pair[0].trim(),b=pair[1].trim();
      if(!a||!b||a.length>(preserve?200:6000)||b.length>(preserve?300:12000)||a.includes(GROUP_MARK)||b.includes(GROUP_MARK)){ throw new Error('Недопустимая длина или служебный маркер'); }
      map.set(a,b);
    }
    return [...map];
  }
  function validCustom(value){
    const pos=value?.position;
    return {glossary:validPairs(value?.glossary??[],true),corrections:validPairs(value?.corrections??[]),position:pos&&Number.isFinite(pos.x)&&Number.isFinite(pos.y)?{x:Math.max(0,pos.x),y:Math.max(0,pos.y)}:null};
  }
  if(topLevel){ try{custom=validCustom(JSON.parse(localStorage.getItem(customKey)||'{}'));}catch(_){} }
  function saveCustom(){try{localStorage.setItem(customKey,JSON.stringify(custom));return true;}catch(_){return false;}}
  const marker=i=>`LFXS${String(i).padStart(3,'0')}Z`;
  function joinGroup(parts){return parts.map((p,i)=>i?` ${marker(i)} ${p}`:p).join('');}
  function splitGroup(text,count){
    const found=[...text.matchAll(/LFXS\d{3}Z/g)];
    if(found.length!==count-1||found.some((m,i)=>m[0]!==marker(i+1))){ return null; }
    const pieces=text.split(/LFXS\d{3}Z/g).map(t=>t.trim());
    return pieces.every(Boolean)?pieces:null;
  }
  const stats={modelCalls:0,modelErrors:0,modelMs:0,groups:0,fallbacks:0,correctionHits:0};
  let modelTail=Promise.resolve(), lastModelEnd=-Infinity;
  async function modelTranslate(text){
    const version=epoch;clearTimeout(frameIdleTimer);frameIdleTimer=null;
    const job=async()=>{
      if(!active||version!==epoch){throw new Error('Перевод остановлен');}
      const delay=75-(performance.now()-lastModelEnd);
      if(delay>0){await new Promise(resolve=>setTimeout(resolve,delay));}
      if(!active||version!==epoch){throw new Error('Перевод остановлен');}
      const t=performance.now();stats.modelCalls++;modelUsers++;
      try {const instance=await acquireModel();if(!active||version!==epoch){throw new Error('Перевод остановлен');}return await instance.translate(text);}
      catch(e){stats.modelErrors++;throw e;}
      finally{lastModelEnd=performance.now();stats.modelMs+=lastModelEnd-t;modelUsers--;armModelIdle();}
    };
    const result=modelTail.then(job);modelTail=result.catch(()=>{});return result;
  }
  const terms = [
    'Scrutineer','OSS-CRS','Linux Foundation','Articulate Rise','Kubernetes','OpenShift','Docker','containerd','Podman','Helm','Istio','Envoy','Cilium','Calico','Falco','Trivy','Grype','Syft','Sigstore','Cosign','Rekor','Fulcio','Snyk','SonarQube','Semgrep','CodeQL','GitHub','GitLab','Jenkins','Argo CD','Argo Workflows','Flux CD','Prometheus','Grafana','OpenTelemetry','Terraform','OpenTofu','Ansible','Vault','OWASP','MITRE ATT&CK','NIST','CISA','CVE','CVSS','CWE','EPSS','SBOM','VEX','SLSA','SPDX','CycloneDX','DevOps','DevSecOps','SecOps','MLOps','LLM','RAG','MCP','API','SDK','CLI','CI/CD','IAM','RBAC','OIDC','OAuth','TLS','SSH','YAML','JSON','SCORM','SAST','DAST','SCA','SIEM','SOAR','EDR','XDR','eBPF','AI Security','OpenAI','ChatGPT','Claude','Gemini','Ollama','Hugging Face','OpenSSF','Linux','Python','JavaScript','TypeScript','Rust','Git','Nuclei','OSV','OSV-Scanner','Dependabot','Renovate','Google','Microsoft','AWS','Azure','GCP','Ubuntu','Debian','Fedora','RHEL','Alpine Linux'
  ];
  const exact = new Map(Object.entries({
    'start simple and iterate':'Начинайте с простого и постепенно совершенствуйте подход',
    'do not ignore ai':'Не игнорируйте ИИ',
    'don\'t assume ai can fix every vulnerability':'Не считайте, что ИИ может устранить любую уязвимость',
    'run ai multiple times':'Запускайте ИИ несколько раз',
    'tools and services to consider':'Инструменты и сервисы, которые стоит рассмотреть',
    'getting better results with structured workflows':'Улучшение результатов с помощью структурированных рабочих процессов',
    'applying processes to ai-powered vulnerability management':'Применение процессов управления уязвимостями с использованием ИИ',
    'vulnerability management':'Управление уязвимостями',
    'threat modeling':'Моделирование угроз',
    'prompt injection':'Инъекция промптов',
    'software supply chain':'Цепочка поставок программного обеспечения',
    'attack surface':'Поверхность атаки',
    'least privilege':'Принцип наименьших привилегий',
    'zero trust':'Нулевое доверие'
  }));
  const escapeRE = s=>s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
  function dictionary(){
    const map=new Map(terms.map(t=>[t,t]));for(const [a,b] of custom.glossary){ map.set(a,b); }return map;
  }
  function protect(text,glossary){
    const dict=glossary?dictionary():new Map();
    const patterns=[...dict.keys()].sort((a,b)=>b.length-a.length).map(escapeRE);
    const re=new RegExp('LFXS\\d{3}Z'+(patterns.length?'|(?<![A-Za-z0-9_])(?:'+patterns.join('|')+')(?![A-Za-z0-9_])':''),'g');
    const items=[],prefix='ZXQ'+crypto.randomUUID().replace(/-/g,'').slice(0,8).toUpperCase()+'T';
    const masked=text.replace(re,term=>{const token=prefix+items.length+'QXZ';items.push({token,term:dict.get(term)??term});return token;});
    return {masked,items};
  }
  async function glossaryTranslate(text,glossary=settings.glossary){
    if(glossary){
      const override=new Map(custom.glossary).get(text);if(override!==undefined){ return override; }
      if(exact.has(text.toLowerCase())){ return exact.get(text.toLowerCase()); }
      const quiz=text.match(/^Test Your Understanding((?:\s+[\d.& ]+)?)$/i);if(quiz){ return 'Проверьте свои знания'+quiz[1]; }
    }
    const {masked,items}=protect(text,glossary);
    if(!items.length){ return modelTranslate(text); }
    if(!masked.replace(/ZXQ[A-F0-9]{8}T\d+QXZ/g,'').match(/[a-zA-Z]{2}/)){
      let out=masked;for(const {token,term} of items){ out=out.replace(token,()=>term); }return out;
    }
    let out=await modelTranslate(masked);
    if(items.every(({token})=>out.split(token).length===2)){
      for(const {token,term} of items){ out=out.replace(token,()=>term); }return out;
    }
    // Context with damaged markers must fall back to per-node translation.
    if(/LFXS\d{3}Z/.test(text)){ return ''; }
    let pos=0,pieces=[];
    for(const {token,term} of items){const end=masked.indexOf(token,pos);pieces.push(await translateSpan(masked.slice(pos,end)),term);pos=end+token.length;}
    pieces.push(await translateSpan(masked.slice(pos)));return pieces.join('');
  }
  async function translateSpan(s){const core=s.trim();if(!/[A-Za-z]{2}/.test(core)){ return s; }const start=s.indexOf(core);return s.slice(0,start)+await modelTranslate(core)+s.slice(start+core.length);}
  // IndexedDB is only accessed by the top-level broker. Source text is not stored verbatim as a key.
  let dbPromise, hits=0, cacheGeneration=0, cacheError='', inFlight=new Map();
  function dbOpen(){
    if(!dbPromise) { dbPromise=new Promise((resolve,reject)=>{
      const req=indexedDB.open('lf-local-translator-v4',1);
      req.onupgradeneeded=()=>{const store=req.result.createObjectStore('translations',{keyPath:'key'});store.createIndex('time','time');};
      req.onsuccess=()=>{req.result.onversionchange=()=>{req.result.close();dbPromise=null;};resolve(req.result);};req.onerror=()=>reject(req.error);req.onblocked=()=>reject(new Error('IndexedDB blocked'));
    }).catch(e=>{cacheError=String(e);return null;}); }return dbPromise;
  }
  async function cacheKey(text,glossary,signature=''){const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode((signature?'v5|'+signature:'v4')+'|'+glossary+'|'+text));return Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');}
  async function dbOp(mode,fn){const db=await dbOpen();if(!db){ return undefined; }return new Promise((resolve,reject)=>{const tx=db.transaction('translations',mode);let value;const req=fn(tx.objectStore('translations'));if(req){ req.onsuccess=()=>{value=req.result;}; }tx.oncomplete=()=>resolve(value);tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error);}).catch(e=>{cacheError=String(e);return undefined;});}
  async function pruneDB(){const db=await dbOpen();if(!db){ return; }try{const tx=db.transaction('translations','readwrite'), store=tx.objectStore('translations');const count=store.count();count.onsuccess=()=>{let excess=count.result-4000;if(excess<=0){ return; }const req=store.index('time').openCursor();req.onsuccess=()=>{const cursor=req.result;if(cursor&&excess-->0){cursor.delete();cursor.continue();}};};tx.onerror=()=>{cacheError=String(tx.error);};}catch(e){cacheError=String(e);}}
  let writes=0, pendingWrites=new Map(), flushTail=Promise.resolve();
  function flushCache(){
    if(!topLevel||!pendingWrites.size){return flushTail;}
    const batch=[...pendingWrites.values()], generation=cacheGeneration;pendingWrites.clear();
    const task=async()=>{
      if(generation!==cacheGeneration){return;}
      const db=await dbOpen();if(!db||generation!==cacheGeneration){return;}
      await new Promise((resolve,reject)=>{const tx=db.transaction('translations','readwrite'),store=tx.objectStore('translations');for(const entry of batch){store.put(entry);}tx.oncomplete=resolve;tx.onerror=tx.onabort=()=>reject(tx.error);});
      writes+=batch.length;if(writes>=30){writes=0;void pruneDB();}
    };
    flushTail=flushTail.then(task).catch(e=>{cacheError=String(e);});return flushTail;
  }
  async function cachedTranslate(text){
    if(!topLevel) { return remoteTranslate(text); }
    const correctionMap=new Map(custom.corrections);
    if(correctionMap.has(text)){stats.correctionHits++;return correctionMap.get(text);}
    const separators=[...text.matchAll(/LFXS\d{3}Z/g)];
    const parts=separators.length?splitGroup(text,separators.length+1):null;
    if(parts&&parts.some(p=>correctionMap.has(p))){ return joinGroup(await Promise.all(parts.map(p=>cachedTranslate(p)))); }
    const version=epoch,glossary=settings.glossary,gen=cacheGeneration,signature=glossary&&custom.glossary.length?JSON.stringify(custom.glossary):'',key=JSON.stringify([glossary,signature,text]);
    if(cache.has(key)){hits++;return cache.get(key);}
    const flightKey=JSON.stringify([version,key]);
    if(inFlight.has(flightKey)){hits++;return inFlight.get(flightKey);}
    const task=(async()=>{
      let hash, stored;
      if(settings.persistent) {try{hash=await cacheKey(text,glossary,signature);stored=await dbOp('readonly',s=>s.get(hash));}catch(e){cacheError=String(e);}}
      
      if(!active||version!==epoch){throw new Error('Перевод остановлен');}
      let output;
      if(stored&&typeof stored.output==='string'&&(!parts||splitGroup(stored.output,parts.length))){output=stored.output;hits++;}else {stored=null;output=await glossaryTranslate(text,glossary);}
      if(parts&&!splitGroup(output,parts.length)){ return ''; }
      if(gen===cacheGeneration&&output){if(cache.size>=3000){ cache.delete(cache.keys().next().value); }cache.set(key,output);
        if(hash&&settings.persistent&&!stored&&text.length<=6000&&output.length<=12000){pendingWrites.set(hash,{key:hash,output,time:Date.now()});if(pendingWrites.size>=32){await flushCache();}}}
      return output;
    })();
    inFlight.set(flightKey,task);try{return await task;}finally{if(inFlight.get(flightKey)===task){inFlight.delete(flightKey);}armModelIdle();}
  }
  async function clearCache(){cacheError='';cacheGeneration++;cache.clear();inFlight.clear();pendingWrites.clear();hits=0;await flushTail;await dbOp('readwrite',s=>s.clear());}

  function descendant(w, root=window, depth=0) {
    if (!w || depth>20) { return false; }
    try { for(let i=0;i<root.length;i++) { const child=root.frames[i]; if(child===w || descendant(w,child,depth+1)) { return true; } } } catch (_) {}
    return false;
  }
  function send(target, origin, data) { try {target.postMessage({...data,channel},origin);} catch (_) {} }
  function toTop(data) {send(window.top,topOrigin,{...data,frameId});}
  function remoteTranslate(text) {
    return new Promise((resolve,reject)=>{
      const id=crypto.randomUUID();
      const timeout=setTimeout(()=>{waiting.delete(id);reject(new Error('Нет ответа от переводчика верхней страницы'));},90000);
      waiting.set(id,{resolve,reject,timeout});
      toTop({type:'translate',id,text,epoch:remoteEpoch});
    });
  }
  // Initial handshake only; no steady-state frame heartbeat.
  function hello(){
    if(topLevel || acknowledged){return;}
    toTop({type:'hello'});
    if(helloAttempts<6){helloTimer=setTimeout(hello,Math.min(30000,1000*2**helloAttempts++));}
  }
  function reconnect(){clearTimeout(helloTimer);acknowledged=false;helloAttempts=0;hello();}
  const initialized = Symbol.for('local.lf.translator.initialized');
  if (!document.body || window[initialized] || document.getElementById('lf-local-translator')) { return; }
  window[initialized]=true;
  const options = {sourceLanguage:'en', targetLanguage:'ru'};
  const skip = 'script,style,noscript,template,code,pre,kbd,samp,textarea,input,select,option,math,canvas,[contenteditable]:not([contenteditable="false"]),[role="textbox"],.monaco-editor,.ace_editor,.cm-editor,.CodeMirror,#lf-local-translator';
  const originals = new Map(), cache = new Map(), observers = new Map();
  let translator, modelPromise, modelUsers=0, frameIdleTimer;
  let active=false, running=false, timer, epoch=0, starting=false, localPass=false, passOpen=false, restoreVersion=0, remoteRestore=-1, lastRunEpoch=-1;
  const dirty=new Set(), frameListeners=new Map(), rootOwners=new Map();
  const paused=()=>document.hidden||(!topLevel&&brokerPaused);
  function releaseModel(){
    if(!topLevel||modelUsers||modelPromise){return;}
    const instance=translator;translator=null;
    try{instance?.destroy?.();}catch(e){console.warn('[LF Translator] destroy:',e);}
  }
  function armModelIdle(){
    if(!topLevel||modelUsers||modelPromise||queued||running||starting||localPass||inFlight.size){return;}
    pruneWorkers();clearTimeout(frameIdleTimer);frameIdleTimer=null;
    if([...workers.values()].some(w=>w.pending===epoch)){
      // A detached or suspended worker may never acknowledge completion.
      // Release an otherwise idle model once, without cancelling its pending pass.
      if(translator||passOpen){frameIdleTimer=setTimeout(()=>{passOpen=false;releaseModel();void flushCache();},30000);}
      return;
    }
    passOpen=false;releaseModel();void flushCache();
  }
  async function acquireModel(manual=false){
    if(translator){return translator;}
    if(modelPromise){return modelPromise;}
    const api=window.Translator;
    if(!api){throw new Error('Translator API недоступен. Нужен совместимый настольный Chrome.');}
    modelPromise=(async()=>{
      const availability=await api.availability(options);
      if(availability==='unavailable'){throw new Error('Модель EN → RU недоступна на устройстве.');}
      if(!manual&&availability!=='available'){throw new Error('Нажмите «Перевести на русский» для подготовки модели');}
      if(availability!=='available'){message('Подготовка локальной модели…',0);}
      translator=await api.create({...options,monitor(m){m.addEventListener('downloadprogress',e=>message(`Загрузка модели: ${Math.round(e.loaded*100)}%`,0));}});
      if(availability!=='available'){message('');}
      return translator;
    })();
    try{return await modelPromise;}finally{modelPromise=null;}
  }
  let reader=null;
  const panel = document.createElement('div');
  panel.id = 'lf-local-translator';
  panel.setAttribute('translate','no');
  panel.style.cssText = 'position:fixed;bottom:18px;right:18px;z-index:2147483647;display:flex;flex-direction:column;align-items:flex-end;gap:8px;max-width:min(440px,calc(100vw - 28px));font:13px system-ui,sans-serif;';
  const status = document.createElement('div');
  status.setAttribute('role','status');
  status.style.cssText = 'display:none;background:#fff;color:#222;padding:7px 10px;border-radius:6px;box-shadow:0 2px 8px #0002;white-space:pre-line;';
  function btn(label, variant='primary') {
    const b = document.createElement('button');
    b.type='button';
    b.textContent=label;
    const styles={
      primary:'background:#1758aa;color:#fff;border:0;',
      secondary:'background:#eef2f7;color:#1f2937;border:1px solid #d9e1ea;',
      ghost:'background:#fff;color:#334155;border:1px solid #d9e1ea;',
      danger:'background:#fff;color:#a61b29;border:1px solid #efc4c8;'
    };
    b.style.cssText='border-radius:12px;padding:10px 14px;cursor:pointer;font:600 13px/1.2 system-ui,sans-serif;box-shadow:0 4px 14px rgba(15,23,42,.08);'+(styles[variant]||styles.primary);
    return b;
  }
  const button = btn('Перевести на русский');
  const moreButton=btn('Перевести новый контент','secondary');moreButton.style.display='none';moreButton.onclick=()=>{void start(true,true);};
  const settingsButton=btn('Настройки','secondary'), collapse=btn('Свернуть','secondary');
  const controls=document.createElement('div');controls.style.cssText='display:flex;gap:8px;flex-wrap:wrap;justify-content:flex-end';controls.append(settingsButton,collapse);
  const settingsPanel=document.createElement('div');settingsPanel.style.cssText='display:none;width:min(440px,calc(100vw - 28px));max-height:min(78vh,760px);overflow:hidden;background:#fff;color:#0f172a;border-radius:18px;border:1px solid #e2e8f0;box-shadow:0 24px 64px rgba(15,23,42,.18);';
  const settingsHeader=document.createElement('div');settingsHeader.style.cssText='padding:18px 20px 14px;border-bottom:1px solid #edf2f7;background:linear-gradient(180deg,#ffffff 0%,#f8fbff 100%)';
  const settingsTitle=document.createElement('div');settingsTitle.textContent='Настройки переводчика';settingsTitle.style.cssText='font:700 18px/1.2 system-ui,sans-serif;color:#0f172a;margin-bottom:6px;';
  const settingsSubtitle=document.createElement('div');settingsSubtitle.textContent='Управление переводом Linux Foundation без изменения основной логики скрипта.';settingsSubtitle.style.cssText='font:13px/1.45 system-ui,sans-serif;color:#64748b;';
  settingsHeader.append(settingsTitle,settingsSubtitle);
  const settingsScroll=document.createElement('div');settingsScroll.style.cssText='padding:18px 20px;overflow:auto;max-height:min(calc(78vh - 146px),600px);display:grid;gap:18px;background:#fff;';
  const settingsFooter=document.createElement('div');settingsFooter.style.cssText='display:flex;flex-wrap:wrap;justify-content:space-between;gap:10px;padding:14px 20px 18px;border-top:1px solid #edf2f7;background:#fcfdff;';
  settingsPanel.append(settingsHeader,settingsScroll,settingsFooter);
  const inputs={};
  function createSection(title,desc=''){const box=document.createElement('section');box.style.cssText='display:grid;gap:10px;padding:14px;border:1px solid #e8eef5;border-radius:16px;background:#fbfdff;';const h=document.createElement('div');h.textContent=title;h.style.cssText='font:700 14px/1.25 system-ui,sans-serif;color:#0f172a;';box.append(h);if(desc){const p=document.createElement('div');p.textContent=desc;p.style.cssText='margin-top:-4px;font:12px/1.45 system-ui,sans-serif;color:#64748b;';box.append(p);}settingsScroll.append(box);return box;}
  function updateSwitch(input,track,thumb){track.style.background=input.checked?'#1758aa':'#cbd5e1';track.style.borderColor=input.checked?'#1758aa':'#cbd5e1';thumb.style.left=input.checked?'21px':'3px';}
  function addToggle(section,key,title,desc){const row=document.createElement('label');row.style.cssText='display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;gap:14px;padding:12px 14px;border-radius:14px;background:#fff;border:1px solid #e6edf5;cursor:pointer;';const textWrap=document.createElement('div');const t=document.createElement('div');t.textContent=title;t.style.cssText='font:600 14px/1.35 system-ui,sans-serif;color:#1e293b;';const d=document.createElement('div');d.textContent=desc;d.style.cssText='margin-top:3px;font:12px/1.45 system-ui,sans-serif;color:#64748b;';textWrap.append(t,d);const input=document.createElement('input');input.type='checkbox';input.checked=settings[key];input.style.cssText='position:absolute;opacity:0;pointer-events:none;';inputs[key]=input;const switchWrap=document.createElement('span');switchWrap.style.cssText='position:relative;display:inline-block;width:44px;height:26px;';const track=document.createElement('span');track.style.cssText='position:absolute;inset:0;border-radius:999px;border:1px solid #cbd5e1;';const thumb=document.createElement('span');thumb.style.cssText='position:absolute;top:3px;left:3px;width:18px;height:18px;border-radius:50%;background:#fff;box-shadow:0 1px 3px rgba(0,0,0,.24);';input.refreshSwitch=()=>updateSwitch(input,track,thumb);input.refreshSwitch();switchWrap.append(track,thumb);row.append(textWrap,switchWrap,input);section.append(row);input.addEventListener('change',()=>{updateSwitch(input,track,thumb);settings[key]=input.checked;saveSettings();if(key==='dynamic'&&active){void start(true,true);}else if(['glossary','bilingual','svg','context','priority'].includes(key)&&active){restart();}else { broadcast(); }});return row;}
  const secGeneral=createSection('Основное','Основные параметры отображения и автоматического запуска.');
  addToggle(secGeneral,'auto','Автоперевод при открытии курса','Автоматически запускать перевод после загрузки страницы.');
  addToggle(secGeneral,'dynamic','Динамический перевод','После запуска автоматически переводить новый контент. При отключении — только по кнопке.');
  addToggle(secGeneral,'bilingual','Двуязычный режим (EN / RU)','Показывать оригинал и перевод одновременно.');
  const secQuality=createSection('Качество перевода','Настройки, влияющие на терминологию и качество формулировок.');
  addToggle(secQuality,'glossary','Словарь AI / Security / DevOps','Сохранять названия инструментов и специальные переводы.');
  addToggle(secQuality,'context','Контекстный перевод абзацев','Улучшать качество перевода длинных фрагментов.');
  addToggle(secQuality,'svg','Перевод текста SVG','Экспериментальная функция для текста внутри SVG-графики.');
  const secPerf=createSection('Производительность','Ускорение повторных переводов и приоритет видимой области.');
  addToggle(secPerf,'persistent','Постоянный кеш (IndexedDB)','Сохранять переводы между сессиями браузера.');
  addToggle(secPerf,'priority','Сначала видимая область','Сначала переводить текст, который находится на экране.');
  const rescanButton=btn('Повторно проверить страницу','secondary');secPerf.append(rescanButton);rescanButton.onclick=()=>{void start(true,true);};
  const toolsBox=createSection('Дополнительно','Словарь, ручные исправления и резервное копирование.');
  function details(title){const d=document.createElement('details');d.style.cssText='border:1px solid #e6edf5;border-radius:14px;background:#fff;padding:12px 14px;';const sum=document.createElement('summary');sum.textContent=title;sum.style.cssText='cursor:pointer;list-style:none;font:600 14px/1.35 system-ui,sans-serif;color:#1e293b;';sum.addEventListener('click',()=>setTimeout(()=>applyPosition(),0));d.append(sum);toolsBox.append(d);return d;}
  function area(placeholder){const el=document.createElement('textarea');el.placeholder=placeholder;el.rows=4;el.style.cssText='box-sizing:border-box;width:100%;margin:10px 0 0;color:#0f172a;background:#fff;border:1px solid #cbd5e1;border-radius:12px;padding:10px 12px;font:13px/1.4 system-ui,sans-serif;resize:vertical;min-height:96px;';return el;}
  const glossaryBox=details('Мой словарь'), glossaryInput=area('Scrutineer\nAI agent = ИИ-агент'), glossarySave=btn('Сохранить словарь','primary');
  const glossaryHint=document.createElement('div');glossaryHint.textContent='Одна запись на строку. Термин без = сохраняется как есть. Регистр учитывается.';glossaryHint.style.cssText='margin-top:10px;font:12px/1.45 system-ui,sans-serif;color:#64748b;';
  glossaryBox.append(glossaryHint,glossaryInput,glossarySave);
  function refreshGlossary(){glossaryInput.value=custom.glossary.map(([a,b])=>a===b?a:a+' = '+b).join('\n');}
  refreshGlossary();
  function invalidate(){cacheGeneration++;cache.clear();inFlight.clear();pendingWrites.clear();}
  function changedCustom(){const ok=saveCustom();invalidate();if(active){ restart(); }message(ok?'Изменения сохранены':'Изменения действуют до перезагрузки: хранилище недоступно');}
  glossarySave.onclick=()=>{try{custom.glossary=validPairs(glossaryInput.value.split(/\r?\n/).map(x=>x.trim()).filter(Boolean).map(x=>{const i=x.indexOf('=');return i<0?[x,x]:[x.slice(0,i),x.slice(i+1)];}),true);refreshGlossary();changedCustom();}catch(e){message(e.message);}};
  const correctionBox=details('Ручные исправления'), correctionSource=area('Точный английский оригинал'),correctionOutput=area('Исправленный перевод'),correctionList=document.createElement('select');
  correctionList.style.cssText='width:100%;margin:10px 0 0;color:#0f172a;background:#fff;border:1px solid #cbd5e1;border-radius:12px;padding:10px 12px;font:13px/1.4 system-ui,sans-serif';
  const correctionSave=btn('Сохранить исправление','primary'),correctionDelete=btn('Удалить выбранное','danger');const correctionHint=document.createElement('div');correctionHint.textContent='Alt + клик по переведённому тексту заполняет поля. Исправление применяется к точному фрагменту.';correctionHint.style.cssText='margin-top:10px;font:12px/1.45 system-ui,sans-serif;color:#64748b;';const correctionActions=document.createElement('div');correctionActions.style.cssText='display:flex;flex-wrap:wrap;gap:8px;margin-top:10px;';correctionActions.append(correctionSave,correctionDelete);correctionBox.append(correctionHint,correctionSource,correctionOutput,correctionActions,correctionList);
  function refreshCorrections(){correctionList.replaceChildren(new Option('Выбрать исправление…',''));custom.corrections.forEach(([a],i)=>correctionList.add(new Option(a.slice(0,100),String(i))));}
  refreshCorrections();correctionList.onchange=()=>{const pair=correctionList.value===''?null:custom.corrections[Number(correctionList.value)];if(pair){ [correctionSource.value,correctionOutput.value]=pair; }};
  correctionSave.onclick=()=>{try{const map=new Map(custom.corrections);map.set(correctionSource.value.trim(),correctionOutput.value.trim());custom.corrections=validPairs([...map]);refreshCorrections();changedCustom();}catch(e){message(e.message);}};
  correctionDelete.onclick=()=>{if(correctionList.value===''){ return; }custom.corrections.splice(Number(correctionList.value),1);refreshCorrections();correctionSource.value=correctionOutput.value='';changedCustom();};
  function editCorrection(raw,output){if(reader&&reader.box.style.display!=='none'){reader.close();}settings.collapsed=false;applyCollapse();saveSettings();settingsPanel.style.display='block';correctionBox.open=true;correctionSource.value=raw;correctionOutput.value=output;correctionOutput.focus();}
  const backupBox=details('Импорт / экспорт'),exportBtn=btn('Экспорт JSON','secondary'),importBtn=btn('Импорт JSON','secondary'),cacheExport=document.createElement('input');cacheExport.type='checkbox';
  const cacheLabel=document.createElement('label');cacheLabel.style.cssText='display:flex;align-items:center;gap:8px;margin-top:10px;font:12px/1.45 system-ui,sans-serif;color:#475569;';cacheLabel.append(cacheExport,document.createTextNode('Включить кеш (содержит переводы курса)'));const backupActions=document.createElement('div');backupActions.style.cssText='display:flex;flex-wrap:wrap;gap:8px;margin-top:12px;';backupActions.append(exportBtn,importBtn);backupBox.append(cacheLabel,backupActions);
  const fileInput=document.createElement('input');fileInput.type='file';fileInput.accept='.json,application/json';fileInput.hidden=true;backupBox.append(fileInput);
  exportBtn.onclick=async()=>{exportBtn.disabled=true;try{const data={format:'lf-translator-backup',version:1,settings,custom};if(cacheExport.checked){await flushCache();data.cache=await dbOp('readonly',s=>s.getAll());if(!Array.isArray(data.cache)){ throw new Error('Кеш недоступен'); }}const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'})),a=document.createElement('a');a.href=url;a.download='lf-translator-backup.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),2000);message('Резервная копия подготовлена');}catch(e){message(e.message);}finally{exportBtn.disabled=false;}};
  importBtn.onclick=()=>fileInput.click();
  fileInput.onchange=async()=>{const file=fileInput.files[0];fileInput.value='';if(!file){ return; }try{if(file.size>32*1024*1024){ throw new Error('Файл превышает 32 МБ'); }const data=validateBackup(JSON.parse(await file.text()));if(!confirm('Заменить настройки и пользовательский словарь? Кеш из файла будет объединён с текущим.')){ return; }
    if(data.cache.length){const db=await dbOpen();if(!db){ throw new Error('Кеш недоступен'); }await new Promise((resolve,reject)=>{const tx=db.transaction('translations','readwrite'),store=tx.objectStore('translations');for(const entry of data.cache){ store.put(entry); }tx.oncomplete=resolve;tx.onabort=tx.onerror=()=>reject(tx.error);});void pruneDB();}
    settings=data.settings;custom=data.custom;saveSettings();for(const k of Object.keys(inputs)){ inputs[k].checked=settings[k];inputs[k].refreshSwitch?.(); }refreshGlossary();refreshCorrections();applyCollapse();applyPosition();changedCustom();message('Импорт выполнен');
  }catch(e){message('Ошибка импорта: '+e.message);}};
  function validateBackup(data){if(data?.format!=='lf-translator-backup'||data.version!==1){ throw new Error('Неизвестный формат'); }const next={...defaults};for(const k of Object.keys(defaults)){ if(typeof data.settings?.[k]==='boolean'){ next[k]=data.settings[k]; } }const entries=data.cache??[];if(!Array.isArray(entries)||entries.length>5000){ throw new Error('Слишком большой кеш'); }const cache=entries.map(e=>{if(typeof e?.key!=='string'||!/^[a-f0-9]{64}$/.test(e.key)||typeof e.output!=='string'||e.output.length>12000||!Number.isFinite(e.time)){ throw new Error('Некорректная запись кеша'); }return {key:e.key,output:e.output,time:e.time};});return {settings:next,custom:validCustom(data.custom),cache};}
  const hint=document.createElement('div');hint.style.cssText='font:12px/1.5 system-ui,sans-serif;color:#64748b;';hint.textContent='Кеш хранится только в браузере для этого сайта. Содержимое курса не отправляется во внешние сервисы перевода.';settingsFooter.append(hint);
  const footerActions=document.createElement('div');footerActions.style.cssText='display:flex;flex-wrap:wrap;gap:8px;justify-content:flex-end;';const clear=btn('Очистить кеш','danger'), closeSettings=btn('Закрыть','secondary');footerActions.append(clear,closeSettings);settingsFooter.append(footerActions);
  clear.addEventListener('click',async()=>{clear.disabled=true;await clearCache();clear.disabled=false;message(cacheError?'Кеш: '+cacheError:'Кеш очищен');});
  closeSettings.onclick=()=>{settingsPanel.style.display='none';applyPosition();};
  settingsButton.onclick=()=>{if(reader&&reader.box.style.display!=='none'){reader.close();}settingsPanel.style.display=settingsPanel.style.display==='none'?'block':'none';applyPosition();};
  function applyCollapse(){status.style.display=settings.collapsed||!status.textContent?'none':'block';controls.style.display=settings.collapsed?'none':'flex';settingsPanel.style.display='none';if(settings.collapsed&&reader){reader.close();}expand.style.display=settings.collapsed?'block':'none';}
  const expand=btn('☰','secondary');expand.title='Развернуть панель';expand.style.padding='10px 12px';expand.onclick=()=>{settings.collapsed=false;saveSettings();applyCollapse();};
  collapse.onclick=()=>{settings.collapsed=true;saveSettings();applyCollapse();};
  const handle=document.createElement('div');handle.textContent='⠿ Linux Foundation Translator';handle.style.cssText='cursor:grab;touch-action:none;user-select:none;background:rgba(255,255,255,.94);color:#334155;border:1px solid #e2e8f0;border-radius:999px;padding:6px 11px;font:600 11px/1 system-ui,sans-serif;box-shadow:0 6px 18px rgba(15,23,42,.10)';handle.title='Перетащите панель; двойной клик — сброс позиции';
  function applyPosition(){if(!custom.position){panel.style.left=panel.style.top='';panel.style.right=panel.style.bottom='18px';return;}const x=Math.max(0,Math.min(custom.position.x,innerWidth-panel.offsetWidth)),y=Math.max(0,Math.min(custom.position.y,innerHeight-panel.offsetHeight));panel.style.left=x+'px';panel.style.top=y+'px';panel.style.right=panel.style.bottom='auto';}
  let drag=null;handle.onpointerdown=e=>{if(e.button!==0){ return; }const rect=panel.getBoundingClientRect();drag={dx:e.clientX-rect.left,dy:e.clientY-rect.top};handle.setPointerCapture(e.pointerId);};handle.onpointermove=e=>{if(!drag){ return; }custom.position={x:e.clientX-drag.dx,y:e.clientY-drag.dy};applyPosition();};handle.onpointerup=handle.onpointercancel=()=>{if(drag){drag=null;saveCustom();}};handle.ondblclick=()=>{custom.position=null;applyPosition();saveCustom();};window.addEventListener('resize',applyPosition);
  panel.append(handle,status,button,moreButton,controls,settingsPanel,expand);if(topLevel){document.body.append(panel);applyCollapse();applyPosition();}
  document.addEventListener('click',e=>{if(!active||!e.altKey||e.button!==0){ return; }const el=e.composedPath().find(n=>n?.nodeType===1);if(!el||excluded(el)){ return; }const node=[...el.childNodes].find(n=>originals.has(n));const rec=originals.get(node);if(!rec||node.data!==rec.output){ return; }e.preventDefault();e.stopImmediatePropagation();if(topLevel){ editCorrection(rec.raw.trim(),rec.translation??rec.output.trim()); }else { toTop({type:'edit',raw:rec.raw.trim(),output:rec.translation??rec.output.trim()}); }},true);
  let noticeTimer;
  function message(s, duration=5000) {
    clearTimeout(noticeTimer);
    status.textContent=s;
    status.style.display=s&&!settings.collapsed?'block':'none';
    if(s&&duration>0) { noticeTimer=setTimeout(()=>message(''),duration); }
  }
  function excluded(el) {
    while (el) {
      if (el.closest(skip)) { return true; }
      if (el.closest('svg') && (!settings.svg || !el.closest('text,tspan'))) { return true; }
      el = el.getRootNode()?.host || null;
    }
    return false;
  }
  function hiddenContent(el){
    for(let p=el;p;p=p.parentElement||p.getRootNode()?.host){
      if(p.hidden||p.getAttribute('aria-hidden')==='true'){return true;}
      if(p.tagName==='DETAILS'&&!p.open&&!p.querySelector('summary')?.contains(el)){return true;}
      const css=p.ownerDocument.defaultView?.getComputedStyle(p);
      if(css&&(css.display==='none'||css.visibility==='hidden'||css.visibility==='collapse'||css.contentVisibility==='hidden')){return true;}
    }
    return false;
  }
  function eligible(n) {
    if (!n.parentElement || !n.isConnected || excluded(n.parentElement)||hiddenContent(n.parentElement)) { return false; }
    const s=n.data.trim();
    if (s.length>30000 || !/[a-zA-Z]{2}/.test(s) || /^[A-Z0-9_./+-]{2,8}$/.test(s) || /^[\w.+-]+:\/\//.test(s)) { return false; }
    if (/^(?:kubectl|sudo|docker|helm|chmod|chown|systemctl|apt-get|git|curl|wget|grep|ssh|export)\s/.test(s) && !/[.!?]$/.test(s)) { return false; }
    return true;
  }
  function live(n){
    if(!n.isConnected){return false;}
    const root=n.getRootNode();
    if(!observers.has(root)){return false;}
    return root.nodeType!==9||!!root.body?.contains(n);
  }
  function enqueue(n){
    const old=originals.get(n);
    if(old&&n.data===old.output){return;}
    if(old){originals.delete(n);}
    if(live(n)&&eligible(n)){dirty.add(n);}
  }
  function visitFrame(el){
    if(settings.dynamic&&!frameListeners.has(el)){
      const onLoad=()=>{if(active){pruneDetached();visitFrame(el);schedule();}};
      el.addEventListener('load',onLoad);frameListeners.set(el,onLoad);
    }
    let doc;try{doc=el.contentDocument;}catch(_){}
    if(!doc?.body){return;}
    let matched=false;
    try{const u=new URL(doc.URL);matched=isLF(u.hostname)||/\/scormcontent\//i.test(u.pathname);}catch(_){}
    // Matched documents run their own worker; unmatched same-origin documents use this observer.
    if(!matched){watchRoot(doc,el);}
  }
  function collect(root){
    if(!root){return;}
    if(root.nodeType===3){enqueue(root);return;}
    if(![1,9,11].includes(root.nodeType)){return;}
    if(root.nodeType===1&&excluded(root)){return;}
    const doc=root.ownerDocument||root;
    const walker=doc.createTreeWalker(root,4);
    for(let n=walker.nextNode();n;n=walker.nextNode()){enqueue(n);}
    const inspect=el=>{
      if(excluded(el)){return;}
      if(el.shadowRoot){watchRoot(el.shadowRoot,el);}
      if(el.matches('iframe,frame')){visitFrame(el);}
    };
    if(root.nodeType===1){inspect(root);}
    for(const el of root.querySelectorAll('*')){inspect(el);}
  }
  function rootAttached(root){
    const owner=rootOwners.get(root);
    if(!owner){return root===document;}
    if(!owner.isConnected||!observers.has(owner.getRootNode())){return false;}
    if(root.nodeType===9){try{return owner.contentDocument===root;}catch(_){return false;}}
    return owner.shadowRoot===root;
  }
  function pruneDetached(){
    // Only on removals or frame navigation, never on a timer.
    let changed;
    do{changed=false;for(const [root,obs] of observers){if(!rootAttached(root)){obs?.disconnect();observers.delete(root);rootOwners.delete(root);changed=true;}}}while(changed);
    for(const [el,fn] of frameListeners){if(!el.isConnected||!observers.has(el.getRootNode())){el.removeEventListener('load',fn);frameListeners.delete(el);}}
    for(const [n,r] of originals){if(!live(n)){if(n.data===r.output){n.data=r.raw;}originals.delete(n);}}
    for(const n of dirty){if(!live(n)){dirty.delete(n);}}
    if(topLevel){pruneWorkers();}
  }
  function watchRoot(root,owner=null){
    if(observers.has(root)){return;}
    const obs=settings.dynamic?new MutationObserver(records=>{
      if(!active||!settings.dynamic){return;}
      let removed=false;
      for(const r of records){
        if(r.type==='characterData'&&originals.get(r.target)?.output===r.target.data){continue;}
        const el=r.target.nodeType===1?r.target:r.target.parentElement;
        if(el&&excluded(el)){continue;}
        if(r.type==='characterData'){enqueue(r.target);continue;}
        if(r.type==='attributes'){collect(r.target);continue;}
        if(r.removedNodes.length){removed=true;}
        for(const n of r.addedNodes){collect(n);}
      }
      if(removed){pruneDetached();if(root===document&&document.body){if(topLevel&&!panel.isConnected){document.body.append(panel);}}}
      schedule();
    }):null;
    observers.set(root,obs);rootOwners.set(root,owner);
    obs?.observe(root,{childList:true,subtree:true,characterData:true,attributes:true,attributeFilter:['hidden','open','aria-hidden']});
    collect(root.nodeType===9?root.body:root);
  }
  function viewPriority(n){try{let el=n.parentElement;let win=el.ownerDocument.defaultView;let r=el.getBoundingClientRect();let visible=r.bottom>0&&r.right>0&&r.top<win.innerHeight&&r.left<win.innerWidth&&r.width>0&&r.height>0;while(visible&&win!==window){el=win.frameElement;if(!el){ break; }win=el.ownerDocument.defaultView;r=el.getBoundingClientRect();visible=r.bottom>0&&r.right>0&&r.top<win.innerHeight&&r.left<win.innerWidth;}return visible?0:1;}catch(_){return 1;}}
  function groupNodes(nodes){
    const available=new Set(nodes),assigned=new Set(),groups=[];
    const selector='p,li,h1,h2,h3,h4,h5,h6,blockquote,dt,dd,figcaption';
    for(const n of nodes){if(assigned.has(n)){ continue; }let group=[n];
      if(settings.context){const block=n.parentElement.closest(selector);if(block&&!block.querySelector('p,li,h1,h2,h3,h4,h5,h6,blockquote,dt,dd,figcaption,pre,code,kbd,samp,button,input,textarea,select,svg,math,br,[contenteditable]')){
        const walker=block.ownerDocument.createTreeWalker(block,4),list=[];let safe=true;
        for(let x=walker.nextNode();x;x=walker.nextNode()){if(!x.data.trim()){ continue; }if(!available.has(x)||assigned.has(x)||excluded(x.parentElement)){safe=false;break;}list.push(x);}
        if(safe&&list.length>1&&list.length<=12&&list.reduce((a,x)=>a+x.data.length,0)<=4500&&list.every(x=>!x.data.includes(GROUP_MARK))){ group=list; }
      }}
      for(const x of group){ assigned.add(x); }groups.push(group);
    }
    if(settings.priority){const ranks=new Map(groups.map(g=>[g,viewPriority(g[0])]));groups.sort((a,b)=>ranks.get(a)-ranks.get(b));}return groups;
  }
  function schedule(){
    if(!active||running||paused()||!dirty.size||timer){return;}
    if(!localPass){localPass=true;if(!topLevel){toTop({type:'busy',epoch:remoteEpoch});}}
    timer=setTimeout(()=>{timer=null;void scan();},150);
  }
  function detachRoots(){
    for(const obs of observers.values()){obs?.disconnect();}observers.clear();rootOwners.clear();
    for(const [el,fn] of frameListeners){el.removeEventListener('load',fn);}frameListeners.clear();
  }
  function finishPass(){
    if(!localPass||running||dirty.size||timer){return;}
    localPass=false;
    if(!settings.dynamic){detachRoots();}
    if(topLevel){armModelIdle();}else{toTop({type:'done',epoch:remoteEpoch});}
  }
  function begin(){localPass=true;watchRoot(document);schedule();finishPass();}
  function applyTranslation(n,raw,core,translated){if(typeof translated!=='string'||!translated.trim()){ return; }const start=raw.indexOf(core),display=settings.bilingual&&translated!==core?core+' — '+translated:translated,output=raw.slice(0,start)+display+raw.slice(start+core.length);originals.set(n,{raw,output,translation:translated});if(output!==raw){ n.data=output; }}
  async function scan(){
    if(!active||running||paused()||!dirty.size){return;}
    running=true;const version=epoch;
    const nodes=[...dirty];dirty.clear();
    try{
      const groups=groupNodes(nodes.filter(n=>live(n)&&eligible(n)&&!originals.has(n)));
      for(let i=0;i<groups.length;i++){
        if(!active||version!==epoch){break;}
        if(paused()){for(const group of groups.slice(i)){for(const n of group){enqueue(n);}}break;}
        const group=groups[i];
        if(group.length>1&&group.every(n=>eligible(n)&&live(n)&&!originals.has(n))){
          const raws=group.map(n=>n.data),cores=raws.map(t=>t.trim());let translated=null;
          try{translated=splitGroup(await cachedTranslate(joinGroup(cores)),group.length);}catch(e){if(version!==epoch||!active){break;}}
          if(!active||version!==epoch){break;}
          if(translated&&group.every((n,j)=>live(n)&&n.data===raws[j]&&eligible(n))){
            stats.groups++;for(let j=0;j<group.length;j++){applyTranslation(group[j],raws[j],cores[j],translated[j]);}continue;
          }
          stats.fallbacks++;
        }
        for(const n of group){
          if(!active||version!==epoch){break;}
          if(paused()){enqueue(n);continue;}
          if(!eligible(n)||!live(n)||originals.has(n)){continue;}
          const raw=n.data,core=raw.trim();const translated=await cachedTranslate(core);
          if(!active||version!==epoch){break;}
          if(live(n)&&n.data===raw&&eligible(n)){applyTranslation(n,raw,core,translated);}
        }
      }
    }catch(e){
      if(active&&version===epoch){console.error('[LF Translator]',e);stop();message(`Ошибка перевода: ${e.message||e}`);if(!topLevel){remoteEpoch=-1;toTop({type:'error',error:String(e.message||e)});}}
    }finally{running=false;schedule();finishPass();if(topLevel){armModelIdle();}}
  }
  function cancelPass(){
    clearTimeout(frameIdleTimer);frameIdleTimer=null;epoch++;localPass=false;passOpen=false;for(const w of waiting.values()){clearTimeout(w.timeout);w.reject(new Error('Перевод остановлен'));}waiting.clear();clearTimeout(timer);timer=null;dirty.clear();detachRoots();
  }
  function stop(){
    if(topLevel&&reader){reader.finish('Перевод изменён. Подготовьте текст заново.');}
    active=false;restoreVersion++;cancelPass();
    for(const [n,r] of originals){if(n.isConnected&&n.data===r.output){n.data=r.raw;}}originals.clear();
    button.textContent='Перевести на русский';moreButton.style.display='none';message('');if(topLevel){broadcast();armModelIdle();}
  }
  function stateFor(id){const w=workers.get(id);return {type:'state',frameId:id,active,epoch,restoreVersion,run:active&&(settings.dynamic||w?.pending===epoch),paused:document.hidden,settings:{dynamic:settings.dynamic,bilingual:settings.bilingual,svg:settings.svg,context:settings.context,priority:settings.priority}};}
  function pruneWorkers(){for(const [id,w] of workers){if(!descendant(w.source)){workers.delete(id);}}}
  function broadcast(){if(topLevel){pruneWorkers();for(const [id,w] of workers){send(w.source,w.origin,stateFor(id));}}}
  function launchPass(){
    if(reader){reader.finish('Перевод изменён. Подготовьте текст заново.');}
    cancelPass();active=true;passOpen=true;button.textContent='Показать оригинал';moreButton.style.display='block';
    for(const [n,r] of originals){if(!n.isConnected||n.data!==r.output){if(!n.isConnected&&n.data===r.output){n.data=r.raw;}originals.delete(n);}}
    pruneWorkers();for(const w of workers.values()){w.pending=epoch;}
    broadcast();begin();
  }
  function restart(){stop();void start(true);}
  document.addEventListener('visibilitychange',()=>{if(topLevel&&active){broadcast();}if(!paused()){schedule();finishPass();}});
  // Read-aloud is independent of the translation queue. No observer or polling.
  const speechLimit=180000, speechBlocks=800;
  let speechSnapshot=null, speechRequest=null;
  function splitSpeech(text){
    const parts=[];let rest=text.trim();
    while(rest.length>240){
      const head=rest.slice(0,240);let cut=Math.max(head.lastIndexOf('. '),head.lastIndexOf('! '),head.lastIndexOf('? '));
      if(cut>=80){cut++;}else{cut=head.lastIndexOf(' ');if(cut<1){cut=240;}}
      // Do not split a surrogate pair.
      if(/[\uD800-\uDBFF]$/.test(rest.slice(0,cut))){cut--;}
      parts.push(rest.slice(0,cut).trim());rest=rest.slice(cut).trim();
    }
    if(rest){parts.push(rest);}return parts;
  }
  function localVoices(voices,lang){return voices.filter(v=>v.localService===true&&String(v.lang).toLowerCase().split(/[-_]/)[0]===lang);}
  function speechHash(text){let h=2166136261;for(let i=0;i<text.length;i++){h=Math.imul(h^text.charCodeAt(i),16777619);}return (h>>>0).toString(16);}
  function clearSpeechMark(){
    const mark=speechSnapshot?.mark;if(mark){mark.el.style.outline=mark.outline;mark.el.style.outlineOffset=mark.offset;speechSnapshot.mark=null;}
  }
  function dropSpeechSnapshot(){clearSpeechMark();speechSnapshot=null;}
  function markSpeech(token,key,highlight,scroll){
    if(speechSnapshot?.token!==token){return;}
    clearSpeechMark();const el=speechSnapshot.elements.get(key);if(!el?.isConnected){return;}
    if(highlight){speechSnapshot.mark={el,outline:el.style.outline,offset:el.style.outlineOffset};el.style.outline='2px solid #1758aa';el.style.outlineOffset='4px';}
    if(scroll){el.scrollIntoView({block:'center',behavior:'instant'});}
  }
  function collectSpeech(token,lang){
    dropSpeechSnapshot();const elements=new Map();speechSnapshot={token,elements,mark:null};
    const blocks=[];let size=0,clipped=false;const seenDocs=new Set();
    const ignore='nav,header,footer,aside,[role="navigation"],[role="banner"],[role="contentinfo"],button,[role="button"],label,svg';
    const blockSelector='p,h1,h2,h3,h4,h5,h6,li,blockquote,dt,dd,figcaption,td,th,[role="heading"]';
    function readRoot(root){
      let current=null,buffer='';
      const flush=()=>{const text=buffer.replace(/\s+/g,' ').trim();buffer='';if(!text||!current){return;}if(lang==='ru'&&!/[А-Яа-яЁё]/.test(text)){return;}if(lang==='en'&&!/[A-Za-z]/.test(text)){return;}if(blocks.length>=speechBlocks||size+text.length>speechLimit){clipped=true;return;}const key=String(blocks.length);elements.set(key,current);blocks.push({key,text});size+=text.length;};
      function visit(n){
        if(clipped){return;}
        if(n.nodeType===3){
          const el=n.parentElement;if(!el){return;}
          let value=n.data;const rec=originals.get(n);const valid=rec&&n.data===rec.output;
          if(valid){value=lang==='en'?rec.raw:rec.translation;}
          const block=el.closest(blockSelector)||el.closest('div,section,article')||el;
          if(block!==current){flush();current=block;}buffer+=value||'';return;
        }
        if(n.nodeType===1){
          if(excluded(n)||n.matches(ignore)||hiddenContent(n)){return;}
          if(n.matches('iframe,frame')){flush();current=null;try{const child=n.contentDocument;if(child?.body&&!child.defaultView?.[initialized]){readDoc(child);}}catch(_){}return;}
          if(n.matches('br')){buffer+=' ';return;}
          if(n.shadowRoot){flush();current=null;readRoot(n.shadowRoot);return;}
        }
        for(const child of n.childNodes){visit(child);}
      }
      visit(root);flush();
    }
    function readDoc(doc){
      if(seenDocs.has(doc)||!doc.body){return;}seenDocs.add(doc);
      const root=doc.querySelector('main,[role="main"],article')||doc.body;readRoot(root);
    }
    readDoc(document);return {blocks,clipped,course:/\/scormcontent\//i.test(location.pathname)};
  }
  function validSpeechBlocks(value){
    if(!Array.isArray(value)||value.length>speechBlocks){return null;}let size=0;const out=[];
    for(const b of value){if(typeof b?.key!=='string'||!/^\d{1,4}$/.test(b.key)||typeof b.text!=='string'||!b.text.trim()){return null;}size+=b.text.length;if(size>speechLimit){return null;}out.push({key:b.key,text:b.text});}return out;
  }
  function requestSpeech(lang){
    if(speechRequest){speechRequest.finish();}
    const token=crypto.randomUUID(),local=collectSpeech(token,lang);pruneWorkers();
    const expected=new Map([...workers].slice(0,32)),received=new Map();
    return new Promise(resolve=>{
      const finish=()=>{if(speechRequest?.token!==token){return;}clearTimeout(speechRequest.timer);speechRequest=null;const remote=[...expected.keys()].filter(id=>received.has(id)).map(id=>({id,...received.get(id)}));resolve({token,local,remote,requested:[...expected.keys()],missing:expected.size-received.size});};
      speechRequest={token,expected,received,finish,timer:null};
      if(!expected.size){finish();return;}
      speechRequest.timer=setTimeout(finish,1800);
      for(const [id,w] of expected){send(w.source,w.origin,{type:'speech-collect',frameId:id,token,lang});}
    });
  }
  function createReader(){
    const synth=window.speechSynthesis,Utterance=window.SpeechSynthesisUtterance;
    const open=btn('🔊 Озвучить','secondary'),box=document.createElement('div');
    box.style.cssText='display:none;box-sizing:border-box;width:min(380px,calc(100vw - 36px));padding:12px;max-height:min(calc(100vh - 36px),640px);overflow:auto;background:#fff;color:#0f172a;border:1px solid #e2e8f0;border-radius:14px;box-shadow:0 8px 26px #0f172a26;font:13px/1.4 system-ui,sans-serif;';
    box.setAttribute('data-lf-reader','');
    const uiStyle=document.createElement('style');uiStyle.textContent=`
      #lf-local-translator[data-lf-reader-open] > :not([data-lf-reader]) {display:none!important}
      #lf-local-translator [data-lf-reader][data-lf-mini] {width:min(300px,calc(100vw - 36px))!important;padding:10px!important;}
      #lf-local-translator [data-lf-reader][data-lf-mini] [data-lf-reader-detail] {display:none!important}
      #lf-local-translator [data-lf-reader] label {text-align:left!important;width:auto!important;max-width:none!important;margin:6px 0!important;}
      #lf-local-translator [data-lf-reader] input[type=checkbox] {appearance:auto!important;position:static!important;display:inline-block!important;width:16px!important;height:16px!important;min-width:16px!important;max-width:16px!important;margin:0!important;padding:0!important;flex:0 0 16px!important;opacity:1!important;}
      #lf-local-translator [data-lf-reader] input[type=range] {appearance:auto!important;box-sizing:border-box!important;width:100%!important;min-width:0!important;margin:4px 0!important;padding:0!important;}
      #lf-local-translator [data-lf-reader] button {width:auto!important;min-width:0!important;max-width:100%!important;margin:0!important;white-space:normal!important;letter-spacing:normal!important;text-transform:none!important;}
      #lf-local-translator [data-lf-reader] [data-lf-transport] {display:grid!important;grid-template-columns:32px minmax(0,1fr) auto 32px;gap:5px!important;margin:6px 0 0!important;}
      #lf-local-translator [data-lf-reader] [data-lf-transport] button {padding:8px 5px!important;box-shadow:none!important;font-size:12px!important;}
    `;panel.append(uiStyle);
    box.setAttribute('aria-label','Озвучивание урока');
    const head=document.createElement('div');head.style.cssText='display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:10px';
    const title=document.createElement('strong');title.textContent='Озвучивание';title.style.cssText='font:600 14px/1.3 system-ui;min-width:0';
    const mini=btn('Свернуть','ghost'),close=btn('×','ghost');close.title='Закрыть и остановить озвучивание';close.setAttribute('aria-label',close.title);mini.style.padding=close.style.padding='5px 8px';head.append(title,mini,close);box.append(head);
    function detail(el){el.setAttribute('data-lf-reader-detail','');return el;}
    function setCompact(value){box.toggleAttribute('data-lf-mini',value);mini.textContent=value?'Развернуть':'Свернуть';mini.setAttribute('aria-expanded',String(!value));if(!value){preview.textContent=queue[idx]?.text||'';}else{preview.textContent='';}applyPosition();}
    mini.onclick=()=>setCompact(!box.hasAttribute('data-lf-mini'));
    function field(label,values){const l=document.createElement('label');l.style.cssText='display:grid;gap:4px;margin:8px 0;color:#475569';l.append(document.createTextNode(label));const s=document.createElement('select');s.style.cssText='width:100%;min-width:0;border:1px solid #cbd5e1;border-radius:8px;padding:8px;color:#0f172a;background:white;font:13px system-ui';for(const [v,t] of values){s.add(new Option(t,v));}l.append(s);box.append(detail(l));return s;}
    const lang=field('Язык',[['ru','Русский (перевод)'],['en','English (оригинал)']]);
    const voice=field('Локальный голос',[]),rate=field('Скорость',[['0.75','0,75×'],['1','1×'],['1.25','1,25×'],['1.5','1,5×'],['1.75','1,75×'],['2','2×']]);rate.value='1';
    function check(label){const l=document.createElement('label'),c=document.createElement('input');c.type='checkbox';l.style.cssText='display:flex;align-items:center;justify-content:flex-start;gap:8px;margin:6px 0';l.append(c,document.createTextNode(label));box.append(detail(l));return c;}
    const highlight=check('Подсвечивать абзац'),scroll=check('Прокручивать к абзацу');
    const info=document.createElement('div');info.setAttribute('role','status');info.style.cssText='color:#475569;margin:10px 0;overflow-wrap:anywhere';box.append(info);
    const preview=document.createElement('div');preview.style.cssText='display:none;max-height:85px;overflow:auto;background:#f1f5f9;border-radius:9px;padding:9px;margin:8px 0;white-space:pre-wrap;overflow-wrap:anywhere';box.append(detail(preview));
    const progress=document.createElement('input');progress.type='range';progress.min='0';progress.max='0';progress.value='0';progress.disabled=true;progress.setAttribute('aria-label','Позиция чтения');progress.style.cssText='width:100%;margin:8px 0';box.append(progress);
    function actions(){const row=document.createElement('div');row.style.cssText='display:flex;flex-wrap:wrap;gap:7px;margin:8px 0';box.append(row);return row;}
    const prepare=btn('Подготовить урок','secondary'),refresh=btn('Обновить голоса','ghost');detail(actions()).append(prepare,refresh);
    const prev=btn('⏮','secondary'),play=btn('Читать'),stopBtn=btn('Стоп','secondary'),next=btn('⏭','secondary');prev.title='Предыдущий фрагмент';next.title='Следующий фрагмент';prev.setAttribute('aria-label',prev.title);next.setAttribute('aria-label',next.title);const transport=actions();transport.setAttribute('data-lf-transport','');transport.append(prev,play,stopBtn,next);
    let queue=[],idx=0,token=null,remoteIds=[],serial=0,utterance=null,mode='idle',fingerprint='',voiceList=[],collecting=false,marked=false;
    const voiceKey='lf-translator-speech-preferences',positionKey='lf-translator-speech-position';
    let prefs={};try{prefs=JSON.parse(localStorage.getItem(voiceKey)||'{}')||{};}catch(_){}
    if(['ru','en'].includes(prefs.lang)){lang.value=prefs.lang;}if([...rate.options].some(o=>o.value===prefs.rate)){rate.value=prefs.rate;}highlight.checked=prefs.highlight===true;scroll.checked=prefs.scroll===true;
    function savePrefs(){try{localStorage.setItem(voiceKey,JSON.stringify({lang:lang.value,rate:rate.value,voice:voice.value,highlight:highlight.checked,scroll:scroll.checked}));}catch(_){}}
    function refreshVoices(){const old=voice.value||prefs.voice;voiceList=localVoices(synth?.getVoices()||[],lang.value);voice.replaceChildren();for(const v of voiceList){voice.add(new Option(v.name+' · '+v.lang,v.voiceURI));}if(voiceList.some(v=>v.voiceURI===old)){voice.value=old;}if(!voiceList.length){voice.add(new Option('Нет локального голоса',''));}return voiceList.length;}
    function savePosition(){if(!fingerprint||!queue.length){return;}try{localStorage.setItem(positionKey,JSON.stringify({fingerprint,index:idx}));}catch(_){}}
    function mark(entry){if(!token){return;}if(!marked&&(!entry||!highlight.checked&&!scroll.checked)){return;}marked=!!entry&&(highlight.checked||scroll.checked);clearSpeechMark();for(const id of remoteIds){const w=workers.get(id);if(w){send(w.source,w.origin,{type:'speech-mark',frameId:id,token,key:entry?.frame===id?entry.key:null,highlight:highlight.checked,scroll:scroll.checked});}}if(entry?.frame===null){markSpeech(token,entry.key,highlight.checked,scroll.checked);}}
    function render(note){progress.max=String(Math.max(0,queue.length-1));progress.value=String(idx);progress.disabled=!queue.length||collecting;preview.style.display=queue.length?'block':'none';if(!box.hasAttribute('data-lf-mini')){preview.textContent=queue[idx]?.text||'';}play.textContent=mode==='playing'?'Пауза':mode==='paused'?'Продолжить':'Читать';play.disabled=collecting||!queue.length||!voiceList.length;prev.disabled=next.disabled=!queue.length||collecting;stopBtn.disabled=!queue.length&&!collecting;prepare.disabled=collecting;info.textContent=note||(collecting?'Подготовка текста…':queue.length?`Фрагмент ${idx+1} / ${queue.length}`:'Нажмите «Подготовить урок».');}
    function cancelAudio(){serial++;if(utterance){synth.cancel();}utterance=null;mode='idle';mark(null);}
    function release(){savePosition();cancelAudio();if(speechRequest){const req=speechRequest;for(const [id,w] of req.expected){send(w.source,w.origin,{type:'speech-drop',frameId:id,token:req.token});}req.finish();}for(const id of remoteIds){const w=workers.get(id);if(w){send(w.source,w.origin,{type:'speech-drop',frameId:id,token});}}dropSpeechSnapshot();queue=[];remoteIds=[];token=null;idx=0;fingerprint='';collecting=false;}
    function finish(note){release();render(note);}
    function speak(){
      if(!queue.length||!voiceList.length){return;}cancelAudio();const v=voiceList.find(x=>x.voiceURI===voice.value);if(!v||v.localService!==true){render('Выберите локальный голос.');return;}
      const current=++serial,u=new Utterance(queue[idx].text);utterance=u;u.voice=v;u.lang=v.lang;u.rate=Number(rate.value);mode='playing';mark(queue[idx]);savePosition();render();
      u.onend=()=>{if(serial!==current){return;}utterance=null;if(idx+1<queue.length){idx++;speak();}else{idx=0;finish('Озвучивание завершено.');}};
      u.onerror=e=>{if(serial!==current){return;}utterance=null;mode='idle';mark(null);render('Ошибка озвучивания: '+String(e.error||'неизвестно')+'. Нажмите «Читать» для повтора.');};
      try{synth.speak(u);}catch(e){cancelAudio();render('Не удалось запустить озвучивание: '+e.message);}
    }
    async function prepareText(){
      release();if(!refreshVoices()){render('Нет локального голоса для этого языка. Установите системный голос и обновите список.');return;}
      collecting=true;const generation=serial;render();
      let data;try{data=await requestSpeech(lang.value);}catch(e){if(serial===generation){finish('Не удалось собрать текст: '+e.message);}return;}
      if(serial!==generation){return;}collecting=false;token=data.token;remoteIds=data.requested;
      const courses=data.remote.filter(x=>x.course);const sources=courses.length?courses:data.remote.some(x=>x.blocks.length)?data.remote:[{id:null,...data.local}];
      let size=0;let clipped=sources.some(x=>x.clipped);for(const source of sources){for(const b of source.blocks){if(size+b.text.length>speechLimit){clipped=true;break;}size+=b.text.length;for(const text of splitSpeech(b.text)){queue.push({text,key:b.key,frame:source.id});}}}
      if(!queue.length){finish(lang.value==='ru'?'Нет русского текста. Сначала переведите урок или выберите English.':'Не найден текст для чтения.');return;}
      fingerprint=speechHash(location.pathname+'|'+location.hash+'|'+lang.value+'|'+queue.map(x=>x.text).join('\n'));
      try{const p=JSON.parse(localStorage.getItem(positionKey)||'null');if(p?.fingerprint===fingerprint&&Number.isInteger(p.index)){idx=Math.max(0,Math.min(queue.length-1,p.index));}}catch(_){}
      render(`Готово: ${queue.length} фрагм. Нажмите «Читать».${data.missing?' Не все фреймы ответили.':''}${clipped?' Достигнут лимит текста.':''}`);
    }
    open.onclick=()=>{if(box.style.display!=='none'){close.click();return;}if(!synth||!Utterance){message('Web Speech API недоступен.');return;}box.style.display='block';settingsPanel.style.display='none';panel.setAttribute('data-lf-reader-open','');setCompact(false);refreshVoices();render(voiceList.length?'Нажмите «Подготовить урок».':'Нет локального голоса. Установите системный голос и обновите список.');applyPosition();};
    close.onclick=()=>{finish();box.style.display='none';panel.removeAttribute('data-lf-reader-open');setCompact(false);};
    prepare.onclick=()=>{void prepareText();};refresh.onclick=()=>{refreshVoices();render(voiceList.length?undefined:'Нет локального голоса для этого языка.');};
    play.onclick=()=>{if(mode==='playing'){synth.pause();mode='paused';render();}else if(mode==='paused'){synth.resume();mode='playing';render();}else{speak();if(mode==='playing'){setCompact(true);}}};
    stopBtn.onclick=()=>finish('Озвучивание остановлено.');
    function seek(i){const was=mode==='playing';cancelAudio();idx=Math.max(0,Math.min(queue.length-1,i));savePosition();render();if(was){speak();}}
    prev.onclick=()=>seek(idx-1);next.onclick=()=>seek(idx+1);progress.onchange=()=>seek(Number(progress.value));
    lang.onchange=()=>{finish();refreshVoices();savePrefs();render();};voice.onchange=rate.onchange=()=>{const was=mode==='playing';cancelAudio();savePrefs();render();if(was){speak();}};highlight.onchange=scroll.onchange=()=>{savePrefs();if(mode==='playing'||mode==='paused'){mark(queue[idx]);}};
    return {open,box,finish,close:()=>close.click(),frameGone:id=>{if(remoteIds.includes(id)||speechRequest?.expected.has(id)){finish('Урок изменился. Подготовьте текст заново.');}}};
  }
  window.addEventListener('message',async event=>{
    const m=event.data;
    if(!m || m.channel!==channel) { return; }
    if(topLevel){
      if(!descendant(event.source) || !/^https:\/\//.test(event.origin) || typeof m.frameId!=='string') { return; }
      if(m.type==='hello'){
        const old=workers.get(m.frameId);
        if(old&&(old.source!==event.source||old.origin!==event.origin)){ return; }
        pruneWorkers();for(const [id,w] of workers){if(id!==m.frameId&&w.source===event.source){workers.delete(id);reader?.frameGone(id);}}
        workers.set(m.frameId,{source:event.source,origin:event.origin,pending:old?.pending??(active&&(passOpen||settings.dynamic)?epoch:-1)});
        send(event.source,event.origin,stateFor(m.frameId));
      } else if(m.type==='bye'){
        const w=workers.get(m.frameId);if(w?.source===event.source&&w.origin===event.origin){workers.delete(m.frameId);reader?.frameGone(m.frameId);armModelIdle();}
      } else if(m.type==='speech-data'){
        const req=speechRequest,w=req?.expected.get(m.frameId),liveWorker=workers.get(m.frameId);
        if(!req||m.token!==req.token||!w||w.source!==event.source||w.origin!==event.origin||liveWorker?.source!==event.source||liveWorker?.origin!==event.origin||req.received.has(m.frameId)){return;}
        const blocks=validSpeechBlocks(m.blocks);if(!blocks){return;}
        req.received.set(m.frameId,{blocks,course:m.course===true,clipped:m.clipped===true});if(req.received.size===req.expected.size){req.finish();}
      } else if(m.type==='speech-navigation'){
        const w=workers.get(m.frameId);if(w?.source===event.source&&w.origin===event.origin){reader?.frameGone(m.frameId);}
      } else if(m.type==='busy'||m.type==='done'){
        const w=workers.get(m.frameId);if(w?.source===event.source&&w.origin===event.origin&&m.epoch===epoch){if(m.type==='done'){w.pending=-1;armModelIdle();}else if(active&&settings.dynamic){w.pending=epoch;}}
      } else if(m.type==='edit'){
        const w=workers.get(m.frameId);if(w?.source===event.source&&w.origin===event.origin&&typeof m.raw==='string'&&typeof m.output==='string'&&m.raw.length<=6000&&m.output.length<=12000){ editCorrection(m.raw,m.output); }
      } else if(m.type==='error'){
        const w=workers.get(m.frameId); if(w?.source===event.source && w.origin===event.origin) {w.error=String(m.error||'').slice(0,200);w.pending=-1;armModelIdle();console.warn('[LF Translator] Ошибка фрейма:',w.error);}
      } else if(m.type==='translate'){
        const w=workers.get(m.frameId);
        if(!w || w.source!==event.source || w.origin!==event.origin || typeof m.text!=='string' || m.text.length>30000 || typeof m.id!=='string') { return; }
        const reply=data=>send(event.source,event.origin,{type:'result',frameId:m.frameId,id:m.id,...data});
        if(!active||m.epoch!==epoch||(!settings.dynamic&&w.pending!==epoch)){reply({error:'Перевод остановлен'});return;}
        if(queued>=30){reply({error:'Очередь занята'});return;}
        queued++;
        try {
          const output=await cachedTranslate(m.text);
          if(active && m.epoch===epoch) { reply({output}); } else { reply({error:'Перевод остановлен'}); }
        } catch(e){reply({error:String(e.message||e)});} finally{queued--;armModelIdle();}
      }
    } else {
      if(event.source!==window.top || event.origin!==topOrigin || m.frameId!==frameId) { return; }
      if(m.type==='speech-collect'){
        if(typeof m.token!=='string'||m.token.length>64||!['ru','en'].includes(m.lang)){return;}
        try{toTop({type:'speech-data',token:m.token,...collectSpeech(m.token,m.lang)});}catch(_){toTop({type:'speech-data',token:m.token,blocks:[],course:false,clipped:false});}
      }else if(m.type==='speech-mark'){
        if(speechSnapshot?.token===m.token){markSpeech(m.token,m.key,m.highlight===true,m.scroll===true);}
      }else if(m.type==='speech-drop'){
        if(speechSnapshot?.token===m.token){dropSpeechSnapshot();}
      }else if(m.type==='state'){
        acknowledged=true;clearTimeout(helloTimer);brokerPaused=!!m.paused;
        for(const k of ['dynamic','bilingual','svg','context','priority']){if(typeof m.settings?.[k]==='boolean'){settings[k]=m.settings[k];}}
        if(!m.active){if(active){stop();}remoteEpoch=m.epoch;remoteRestore=m.restoreVersion;return;}
        const changed=remoteEpoch!==m.epoch;
        if(remoteRestore!==m.restoreVersion){if(active){stop();}remoteRestore=m.restoreVersion;}
        if(changed){cancelPass();remoteEpoch=m.epoch;}
        active=true;
        if(m.run&&lastRunEpoch!==m.epoch){
          lastRunEpoch=m.epoch;
          for(const [n,r] of originals){if(!n.isConnected||n.data!==r.output){if(!n.isConnected&&n.data===r.output){n.data=r.raw;}originals.delete(n);}}
          begin();
        }
        schedule();finishPass();
        if(m.run&&!localPass&&!running){toTop({type:'done',epoch:remoteEpoch});}
      }else if(m.type==='result'){
        const w=waiting.get(m.id);if(!w){ return; }waiting.delete(m.id);clearTimeout(w.timeout);
        if(typeof m.output==='string'){ w.resolve(m.output); }else { w.reject(new Error(m.error||'Ошибка перевода')); }
      }
    }
  });
  if(!topLevel){
    hello();
    window.addEventListener('pagehide',()=>{dropSpeechSnapshot();clearTimeout(helloTimer);toTop({type:'bye'});});
    for(const event of ['hashchange','popstate']){window.addEventListener(event,()=>{if(speechSnapshot){dropSpeechSnapshot();toTop({type:'speech-navigation'});}});}
    window.addEventListener('pageshow',e=>{if(e.persisted){reconnect();}});
  }else{
    window.addEventListener('pageshow',e=>{if(e.persisted){broadcast();schedule();}});
    window.addEventListener('pagehide',()=>{void flushCache();releaseModel();});
  }
  async function start(manual=false,recheck=false){
    if(starting||active&&!recheck){return;}starting=true;button.disabled=true;
    try{
      const api=window.Translator;
      if(!api){throw new Error('Translator API недоступен. Нужен совместимый настольный Chrome.');}
      const availability=await api.availability(options);
      if(availability==='unavailable'){throw new Error('Модель EN → RU недоступна на устройстве.');}
      if(!manual&&availability!=='available'){message('Нажмите «Перевести на русский» для подготовки модели',0);return;}
      if(availability!=='available'){await acquireModel(true);}
      message('');launchPass();
    }catch(e){console.error('[LF Translator]',e);message(`Ошибка: ${e.message||e}`);}
    finally{button.disabled=false;starting=false;armModelIdle();}
  }
  button.addEventListener('click',()=>{if(active){stop();return;}void start(true);});
  if(topLevel){reader=createReader();controls.prepend(reader.open);panel.insertBefore(reader.box,settingsPanel);window.addEventListener('pagehide',()=>reader.finish());window.addEventListener('hashchange',()=>reader.finish('Урок изменился. Подготовьте текст заново.'));window.addEventListener('popstate',()=>reader.finish('Урок изменился. Подготовьте текст заново.'));}
  if(topLevel&&settings.auto){ void start(false); }

})();
