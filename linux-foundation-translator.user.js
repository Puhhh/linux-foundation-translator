// ==UserScript==
// @name         Linux Foundation Auto Translator
// @namespace    local.lf.translator
// @version      0.5.4
// @description  Local EN -> RU, SCORM, contextual translation, custom glossary and backup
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
  let remoteEpoch = -1, brokerSeen = 0, queued = 0;
  const defaults = {auto:true, bilingual:false, hover:true, glossary:true, persistent:true, svg:false, collapsed:false, context:true, priority:true};
  const settingsKey='lf-auto-translator-v5-settings';
  let settings={...defaults};
  if(topLevel) { try { const saved=JSON.parse(localStorage.getItem(settingsKey)||localStorage.getItem('lf-auto-translator-v4-settings')||'{}'); for(const k of Object.keys(defaults)) { if(typeof saved[k]==='boolean') { settings[k]=saved[k]; } } } catch (_) {} }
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
  async function modelTranslate(text){const t=performance.now();stats.modelCalls++;try{return await translator.translate(text);}catch(e){stats.modelErrors++;throw e;}finally{stats.modelMs+=performance.now()-t;}}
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
  let writes=0;
  async function cachedTranslate(text){
    if(!topLevel) { return remoteTranslate(text); }
    const correctionMap=new Map(custom.corrections);
    if(correctionMap.has(text)){stats.correctionHits++;return correctionMap.get(text);}
    const separators=[...text.matchAll(/LFXS\d{3}Z/g)];
    const parts=separators.length?splitGroup(text,separators.length+1):null;
    if(parts&&parts.some(p=>correctionMap.has(p))){ return joinGroup(await Promise.all(parts.map(p=>cachedTranslate(p)))); }
    const glossary=settings.glossary,gen=cacheGeneration,signature=glossary&&custom.glossary.length?JSON.stringify(custom.glossary):'',key=JSON.stringify([glossary,signature,text]);
    if(cache.has(key)){hits++;return cache.get(key);}
    if(inFlight.has(key)){hits++;return inFlight.get(key);}
    const task=(async()=>{
      let hash, stored;
      if(settings.persistent) {try{hash=await cacheKey(text,glossary,signature);stored=await dbOp('readonly',s=>s.get(hash));}catch(e){cacheError=String(e);}}
      
      let output;
      if(stored&&typeof stored.output==='string'&&(!parts||splitGroup(stored.output,parts.length))){output=stored.output;hits++;}else {stored=null;output=await glossaryTranslate(text,glossary);}
      if(parts&&!splitGroup(output,parts.length)){ return ''; }
      if(gen===cacheGeneration&&output){if(cache.size>=3000){ cache.delete(cache.keys().next().value); }cache.set(key,output);
        if(hash&&settings.persistent&&!stored&&text.length<=6000&&output.length<=12000){await dbOp('readwrite',s=>s.put({key:hash,output,time:Date.now()}));if(++writes%30===0){ void pruneDB(); }}}
      return output;
    })();
    inFlight.set(key,task);try{return await task;}finally{if(inFlight.get(key)===task){ inFlight.delete(key); }}
  }
  async function clearCache(){cacheError='';cacheGeneration++;cache.clear();inFlight.clear();hits=0;await dbOp('readwrite',s=>s.clear());}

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
  function workerStatus() {
    if (topLevel) { return; }
    toTop({type:'hello',changed:[...originals].filter(([n,r])=>n.isConnected && n.data===r.output && r.raw!==r.output).length,progress:progressText,groups:stats.groups,fallbacks:stats.fallbacks});
  }
  if (!document.body || document.getElementById('lf-local-translator-tooltip')) { return; }
  const options = {sourceLanguage:'en', targetLanguage:'ru'};
  const skip = 'script,style,noscript,template,code,pre,kbd,samp,textarea,input,select,option,math,canvas,[contenteditable]:not([contenteditable="false"]),[role="textbox"],.monaco-editor,.ace_editor,.cm-editor,.CodeMirror,#lf-local-translator';
  const originals = new Map(), cache = new Map(), observers = new Map();
  let translator, active = false, running = false, timer, interval, epoch = 0, pending = false, progressText="", starting=false;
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
    b.style.cssText='border-radius:12px;padding:10px 14px;cursor:pointer;font:600 13px/1.2 system-ui,sans-serif;box-shadow:0 4px 14px rgba(15,23,42,.08);transition:transform .15s ease, box-shadow .15s ease, background .15s ease;'+(styles[variant]||styles.primary);
    b.onpointerenter=()=>{b.style.transform='translateY(-1px)';b.style.boxShadow='0 8px 18px rgba(15,23,42,.12)';};
    b.onpointerleave=()=>{b.style.transform='';b.style.boxShadow='0 4px 14px rgba(15,23,42,.08)';};
    return b;
  }
  const button = btn('Перевести на русский');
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
  function addToggle(section,key,title,desc){const row=document.createElement('label');row.style.cssText='display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;gap:14px;padding:12px 14px;border-radius:14px;background:#fff;border:1px solid #e6edf5;cursor:pointer;';const textWrap=document.createElement('div');const t=document.createElement('div');t.textContent=title;t.style.cssText='font:600 14px/1.35 system-ui,sans-serif;color:#1e293b;';const d=document.createElement('div');d.textContent=desc;d.style.cssText='margin-top:3px;font:12px/1.45 system-ui,sans-serif;color:#64748b;';textWrap.append(t,d);const input=document.createElement('input');input.type='checkbox';input.checked=settings[key];input.style.cssText='position:absolute;opacity:0;pointer-events:none;';inputs[key]=input;const switchWrap=document.createElement('span');switchWrap.style.cssText='position:relative;display:inline-block;width:44px;height:26px;';const track=document.createElement('span');track.style.cssText='position:absolute;inset:0;border-radius:999px;border:1px solid #cbd5e1;transition:.18s ease;';const thumb=document.createElement('span');thumb.style.cssText='position:absolute;top:3px;left:3px;width:18px;height:18px;border-radius:50%;background:#fff;box-shadow:0 1px 3px rgba(0,0,0,.24);transition:.18s ease;';updateSwitch(input,track,thumb);switchWrap.append(track,thumb);row.append(textWrap,switchWrap,input);section.append(row);input.addEventListener('change',()=>{updateSwitch(input,track,thumb);settings[key]=input.checked;saveSettings();if(['glossary','bilingual','svg','context','priority'].includes(key)&&active){ restart(); }else { broadcast(); }});return row;}
  const secGeneral=createSection('Основное','Основные параметры отображения и автоматического запуска.');
  addToggle(secGeneral,'auto','Автоперевод при открытии курса','Автоматически запускать перевод после загрузки страницы.');
  addToggle(secGeneral,'bilingual','Двуязычный режим (EN / RU)','Показывать оригинал и перевод одновременно.');
  addToggle(secGeneral,'hover','Оригинал при наведении','Показывать английский текст во всплывающей подсказке.');
  const secQuality=createSection('Качество перевода','Настройки, влияющие на терминологию и качество формулировок.');
  addToggle(secQuality,'glossary','Словарь AI / Security / DevOps','Сохранять названия инструментов и специальные переводы.');
  addToggle(secQuality,'context','Контекстный перевод абзацев','Улучшать качество перевода длинных фрагментов.');
  addToggle(secQuality,'svg','Перевод текста SVG','Экспериментальная функция для текста внутри SVG-графики.');
  const secPerf=createSection('Производительность','Ускорение повторных переводов и приоритет видимой области.');
  addToggle(secPerf,'persistent','Постоянный кеш (IndexedDB)','Сохранять переводы между сессиями браузера.');
  addToggle(secPerf,'priority','Сначала видимая область','Сначала переводить текст, который находится на экране.');
  const toolsBox=createSection('Дополнительно','Словарь, ручные исправления и резервное копирование.');
  function details(title){const d=document.createElement('details');d.style.cssText='border:1px solid #e6edf5;border-radius:14px;background:#fff;padding:12px 14px;';const sum=document.createElement('summary');sum.textContent=title;sum.style.cssText='cursor:pointer;list-style:none;font:600 14px/1.35 system-ui,sans-serif;color:#1e293b;';sum.addEventListener('click',()=>setTimeout(()=>applyPosition(),0));d.append(sum);toolsBox.append(d);return d;}
  function area(placeholder){const el=document.createElement('textarea');el.placeholder=placeholder;el.rows=4;el.style.cssText='box-sizing:border-box;width:100%;margin:10px 0 0;color:#0f172a;background:#fff;border:1px solid #cbd5e1;border-radius:12px;padding:10px 12px;font:13px/1.4 system-ui,sans-serif;resize:vertical;min-height:96px;';return el;}
  const glossaryBox=details('Мой словарь'), glossaryInput=area('Scrutineer\nAI agent = ИИ-агент'), glossarySave=btn('Сохранить словарь','primary');
  const glossaryHint=document.createElement('div');glossaryHint.textContent='Одна запись на строку. Термин без = сохраняется как есть. Регистр учитывается.';glossaryHint.style.cssText='margin-top:10px;font:12px/1.45 system-ui,sans-serif;color:#64748b;';
  glossaryBox.append(glossaryHint,glossaryInput,glossarySave);
  function refreshGlossary(){glossaryInput.value=custom.glossary.map(([a,b])=>a===b?a:a+' = '+b).join('\n');}
  refreshGlossary();
  function invalidate(){cacheGeneration++;cache.clear();inFlight.clear();}
  function changedCustom(){const ok=saveCustom();invalidate();if(active){ restart(); }message(ok?'Изменения сохранены':'Изменения действуют до перезагрузки: хранилище недоступно');}
  glossarySave.onclick=()=>{try{custom.glossary=validPairs(glossaryInput.value.split(/\r?\n/).map(x=>x.trim()).filter(Boolean).map(x=>{const i=x.indexOf('=');return i<0?[x,x]:[x.slice(0,i),x.slice(i+1)];}),true);refreshGlossary();changedCustom();}catch(e){message(e.message);}};
  const correctionBox=details('Ручные исправления'), correctionSource=area('Точный английский оригинал'),correctionOutput=area('Исправленный перевод'),correctionList=document.createElement('select');
  correctionList.style.cssText='width:100%;margin:10px 0 0;color:#0f172a;background:#fff;border:1px solid #cbd5e1;border-radius:12px;padding:10px 12px;font:13px/1.4 system-ui,sans-serif';
  const correctionSave=btn('Сохранить исправление','primary'),correctionDelete=btn('Удалить выбранное','danger');const correctionHint=document.createElement('div');correctionHint.textContent='Alt + клик по переведённому тексту заполняет поля. Исправление применяется к точному фрагменту.';correctionHint.style.cssText='margin-top:10px;font:12px/1.45 system-ui,sans-serif;color:#64748b;';const correctionActions=document.createElement('div');correctionActions.style.cssText='display:flex;flex-wrap:wrap;gap:8px;margin-top:10px;';correctionActions.append(correctionSave,correctionDelete);correctionBox.append(correctionHint,correctionSource,correctionOutput,correctionActions,correctionList);
  function refreshCorrections(){correctionList.replaceChildren(new Option('Выбрать исправление…',''));custom.corrections.forEach(([a],i)=>correctionList.add(new Option(a.slice(0,100),String(i))));}
  refreshCorrections();correctionList.onchange=()=>{const pair=correctionList.value===''?null:custom.corrections[Number(correctionList.value)];if(pair){ [correctionSource.value,correctionOutput.value]=pair; }};
  correctionSave.onclick=()=>{try{const map=new Map(custom.corrections);map.set(correctionSource.value.trim(),correctionOutput.value.trim());custom.corrections=validPairs([...map]);refreshCorrections();changedCustom();}catch(e){message(e.message);}};
  correctionDelete.onclick=()=>{if(correctionList.value===''){ return; }custom.corrections.splice(Number(correctionList.value),1);refreshCorrections();correctionSource.value=correctionOutput.value='';changedCustom();};
  function editCorrection(raw,output){settings.collapsed=false;applyCollapse();saveSettings();settingsPanel.style.display='block';correctionBox.open=true;correctionSource.value=raw;correctionOutput.value=output;correctionOutput.focus();}
  const backupBox=details('Импорт / экспорт'),exportBtn=btn('Экспорт JSON','secondary'),importBtn=btn('Импорт JSON','secondary'),cacheExport=document.createElement('input');cacheExport.type='checkbox';
  const cacheLabel=document.createElement('label');cacheLabel.style.cssText='display:flex;align-items:center;gap:8px;margin-top:10px;font:12px/1.45 system-ui,sans-serif;color:#475569;';cacheLabel.append(cacheExport,document.createTextNode('Включить кеш (содержит переводы курса)'));const backupActions=document.createElement('div');backupActions.style.cssText='display:flex;flex-wrap:wrap;gap:8px;margin-top:12px;';backupActions.append(exportBtn,importBtn);backupBox.append(cacheLabel,backupActions);
  const fileInput=document.createElement('input');fileInput.type='file';fileInput.accept='.json,application/json';fileInput.hidden=true;backupBox.append(fileInput);
  exportBtn.onclick=async()=>{exportBtn.disabled=true;try{const data={format:'lf-translator-backup',version:1,settings,custom};if(cacheExport.checked){data.cache=await dbOp('readonly',s=>s.getAll());if(!Array.isArray(data.cache)){ throw new Error('Кеш недоступен'); }}const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'})),a=document.createElement('a');a.href=url;a.download='lf-translator-backup.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),2000);message('Резервная копия подготовлена');}catch(e){message(e.message);}finally{exportBtn.disabled=false;}};
  importBtn.onclick=()=>fileInput.click();
  fileInput.onchange=async()=>{const file=fileInput.files[0];fileInput.value='';if(!file){ return; }try{if(file.size>32*1024*1024){ throw new Error('Файл превышает 32 МБ'); }const data=validateBackup(JSON.parse(await file.text()));if(!confirm('Заменить настройки и пользовательский словарь? Кеш из файла будет объединён с текущим.')){ return; }
    if(data.cache.length){const db=await dbOpen();if(!db){ throw new Error('Кеш недоступен'); }await new Promise((resolve,reject)=>{const tx=db.transaction('translations','readwrite'),store=tx.objectStore('translations');for(const entry of data.cache){ store.put(entry); }tx.oncomplete=resolve;tx.onabort=tx.onerror=()=>reject(tx.error);});void pruneDB();}
    settings=data.settings;custom=data.custom;saveSettings();for(const k of Object.keys(inputs)){ inputs[k].checked=settings[k]; }refreshGlossary();refreshCorrections();applyCollapse();applyPosition();changedCustom();message('Импорт выполнен');
  }catch(e){message('Ошибка импорта: '+e.message);}};
  function validateBackup(data){if(data?.format!=='lf-translator-backup'||data.version!==1){ throw new Error('Неизвестный формат'); }const next={...defaults};for(const k of Object.keys(defaults)){ if(typeof data.settings?.[k]==='boolean'){ next[k]=data.settings[k]; } }const entries=data.cache??[];if(!Array.isArray(entries)||entries.length>5000){ throw new Error('Слишком большой кеш'); }const cache=entries.map(e=>{if(typeof e?.key!=='string'||!/^[a-f0-9]{64}$/.test(e.key)||typeof e.output!=='string'||e.output.length>12000||!Number.isFinite(e.time)){ throw new Error('Некорректная запись кеша'); }return {key:e.key,output:e.output,time:e.time};});return {settings:next,custom:validCustom(data.custom),cache};}
  const hint=document.createElement('div');hint.style.cssText='font:12px/1.5 system-ui,sans-serif;color:#64748b;';hint.textContent='Кеш хранится только в браузере для этого сайта. Содержимое курса не отправляется во внешние сервисы перевода.';settingsFooter.append(hint);
  const footerActions=document.createElement('div');footerActions.style.cssText='display:flex;flex-wrap:wrap;gap:8px;justify-content:flex-end;';const clear=btn('Очистить кеш','danger'), closeSettings=btn('Закрыть','secondary');footerActions.append(clear,closeSettings);settingsFooter.append(footerActions);
  clear.addEventListener('click',async()=>{clear.disabled=true;await clearCache();clear.disabled=false;message(cacheError?'Кеш: '+cacheError:'Кеш очищен');});
  closeSettings.onclick=()=>{settingsPanel.style.display='none';applyPosition();};
  settingsButton.onclick=()=>{settingsPanel.style.display=settingsPanel.style.display==='none'?'block':'none';applyPosition();};
  function applyCollapse(){status.style.display=settings.collapsed||!status.textContent?'none':'block';controls.style.display=settings.collapsed?'none':'flex';settingsPanel.style.display='none';expand.style.display=settings.collapsed?'block':'none';}
  const expand=btn('☰','secondary');expand.title='Развернуть панель';expand.style.padding='10px 12px';expand.onclick=()=>{settings.collapsed=false;saveSettings();applyCollapse();};
  collapse.onclick=()=>{settings.collapsed=true;saveSettings();applyCollapse();};
  const handle=document.createElement('div');handle.textContent='⠿ Linux Foundation Translator';handle.style.cssText='cursor:grab;touch-action:none;user-select:none;background:rgba(255,255,255,.94);backdrop-filter:blur(6px);color:#334155;border:1px solid #e2e8f0;border-radius:999px;padding:6px 11px;font:600 11px/1 system-ui,sans-serif;box-shadow:0 6px 18px rgba(15,23,42,.10)';handle.title='Перетащите панель; двойной клик — сброс позиции';
  function applyPosition(){if(!custom.position){panel.style.left=panel.style.top='';panel.style.right=panel.style.bottom='18px';return;}const x=Math.max(0,Math.min(custom.position.x,innerWidth-panel.offsetWidth)),y=Math.max(0,Math.min(custom.position.y,innerHeight-panel.offsetHeight));panel.style.left=x+'px';panel.style.top=y+'px';panel.style.right=panel.style.bottom='auto';}
  let drag=null;handle.onpointerdown=e=>{if(e.button!==0){ return; }const rect=panel.getBoundingClientRect();drag={dx:e.clientX-rect.left,dy:e.clientY-rect.top};handle.setPointerCapture(e.pointerId);};handle.onpointermove=e=>{if(!drag){ return; }custom.position={x:e.clientX-drag.dx,y:e.clientY-drag.dy};applyPosition();};handle.onpointerup=handle.onpointercancel=()=>{if(drag){drag=null;saveCustom();}};handle.ondblclick=()=>{custom.position=null;applyPosition();saveCustom();};window.addEventListener('resize',applyPosition);
  panel.append(handle,status,button,controls,settingsPanel,expand);if(topLevel){document.body.append(panel);applyCollapse();applyPosition();}
  const tooltip=document.createElement('div');tooltip.id='lf-local-translator-tooltip';tooltip.setAttribute('translate','no');tooltip.style.cssText='display:none;position:fixed;z-index:2147483647;pointer-events:none;max-width:min(460px,90vw);max-height:35vh;overflow:hidden;background:#182335;color:white;padding:9px 12px;border-radius:8px;font:13px/1.45 system-ui,sans-serif;white-space:pre-wrap;box-shadow:0 2px 9px #0004;';
  document.body.append(tooltip);
  document.addEventListener('pointermove',e=>{
    tooltip.style.display='none';if(!active||!settings.hover||settings.bilingual){ return; }
    const el=e.composedPath().find(n=>n?.nodeType===1);if(!el||excluded(el)){ return; }
    const parts=[];for(const n of el.childNodes){const r=originals.get(n);if(r&&n.data===r.output&&r.raw!==r.output){ parts.push(r.raw.trim()); }}
    if(!parts.length){ return; }tooltip.textContent=parts.join(' ');tooltip.style.display='block';tooltip.style.left=Math.max(4,Math.min(e.clientX+14,innerWidth-tooltip.offsetWidth-8))+'px';tooltip.style.top=Math.max(4,Math.min(e.clientY+18,innerHeight-tooltip.offsetHeight-8))+'px';
  },{passive:true});document.addEventListener('pointerleave',()=>{ tooltip.style.display='none'; });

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
      if (el.closest(skip+',#lf-local-translator-tooltip')) { return true; }
      if (el.closest('svg') && (!settings.svg || !el.closest('text,tspan'))) { return true; }
      el = el.getRootNode()?.host || null;
    }
    return false;
  }
  function eligible(n) {
    if (!n.parentElement || !n.isConnected || excluded(n.parentElement)) { return false; }
    const s=n.data.trim();
    if (s.length>30000 || !/[a-zA-Z]{2}/.test(s) || /^[A-Z0-9_./+-]{2,8}$/.test(s) || /^[\w.+-]+:\/\//.test(s)) { return false; }
    if (/^(?:kubectl|sudo|docker|helm|chmod|chown|systemctl|apt-get|git|curl|wget|grep|ssh|export)\s/.test(s) && !/[.!?]$/.test(s)) { return false; }
    return true;
  }
  function inventory() {
    const roots=new Set(), frames=[], nodes=[]; let shadows=0;
    function visit(root) {
      if (!root || roots.has(root)) { return; }
      roots.add(root);
      const doc=root.ownerDocument || root;
      const walker=doc.createTreeWalker(root, 4); // SHOW_TEXT
      for (let n=walker.nextNode();n;n=walker.nextNode()) {
        if (eligible(n)) { nodes.push(n); }
      }
      for (const el of root.querySelectorAll('*')) {
        if (excluded(el)) { continue; }
        if (el.shadowRoot) { shadows++; visit(el.shadowRoot); }
        if (!el.matches('iframe,frame')) { continue; }
        let inner=null;
        try { inner=el.contentDocument; } catch (_) {}
        let origin='(unknown)';
        try { origin=new URL(el.getAttribute('src') || 'about:blank',doc.baseURI).origin; } catch (_) {}
        frames.push({origin,access:inner?.body ? 'accessible' : 'blocked or not loaded'});
        if (inner?.body) {
          let matched=false;
          try { const u=new URL(inner.URL); matched=isLF(u.hostname)||/\/scormcontent\//i.test(u.pathname); } catch (_) {}
          if (!matched) { visit(inner.body); }
        }
      }
    }
    visit(document.body);
    return {roots,frames,nodes,shadows,blocked:frames.filter(f=>f.access!=='accessible').length};
  }
  function live(n, roots) { return n.isConnected && roots.has(n.getRootNode().nodeType===9 ? n.ownerDocument.body : n.getRootNode()); }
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
    if(settings.priority){ groups.sort((a,b)=>viewPriority(a[0])-viewPriority(b[0])); }return groups;
  }
  function schedule() {
    if (!active) { return; }
    if (running) { pending=true; return; }
    if (timer) { return; }
    timer=setTimeout(()=>{timer=null;scan();},250);
  }
  function watch(roots) {
    for (const [root,obs] of observers) { if (!roots.has(root)) {obs.disconnect();observers.delete(root);} }
    for (const root of roots) {
      if (observers.has(root)) { continue; }
      const obs=new MutationObserver(records=>{
        if (records.some(r=>{
          const el=r.target.nodeType===1?r.target:r.target.parentElement;
          if (el && excluded(el)) { return false; }
          return !(r.type==='characterData' && originals.get(r.target)?.output===r.target.data);
        })) { schedule(); }
      });
      obs.observe(root,{childList:true,subtree:true,characterData:true}); observers.set(root,obs);
    }
  }
  function applyTranslation(n,raw,core,translated){if(typeof translated!=='string'||!translated.trim()){ return; }const start=raw.indexOf(core),display=settings.bilingual&&translated!==core?core+' — '+translated:translated,output=raw.slice(0,start)+display+raw.slice(start+core.length);originals.set(n,{raw,output,translation:translated});if(output!==raw){ n.data=output; }}
  async function scan() {
    if (!active || running || !translator) { return; }
    running=true;pending=false; const version=epoch;
    try {
      const inv=inventory(); watch(inv.roots);
      for (const [n,r] of originals) { if (!live(n,inv.roots) || n.data!==r.output) { originals.delete(n); } }
      const nodes=inv.nodes.filter(n=>!originals.has(n));
      let i=0;
      progressText=nodes.length?`0 / ${nodes.length}`:''; if(nodes.length) {workerStatus();}
      for (const group of groupNodes(nodes)) {
        if (!active || version!==epoch) { break; }
        if(group.length>1&&group.every(n=>eligible(n)&&live(n,inv.roots))){
          const raws=group.map(n=>n.data),cores=raws.map(t=>t.trim());let translated=null;
          try{translated=splitGroup(await cachedTranslate(joinGroup(cores)),group.length);}catch(e){if(version!==epoch||!active){ break; }}
          if(!active||version!==epoch){ break; }
          if(translated&&group.every((n,j)=>live(n,inv.roots)&&n.data===raws[j]&&eligible(n))){stats.groups++;for(let j=0;j<group.length;j++){ applyTranslation(group[j],raws[j],cores[j],translated[j]); }i+=group.length;progressText=`${i} / ${nodes.length}`;workerStatus();continue;}
          stats.fallbacks++;
        }
        for(const n of group){
        if (!active || version!==epoch) { break; }
        if (!eligible(n) || !live(n,inv.roots)) { continue; }
        const raw=n.data,core=raw.trim();
        let translated;
        try {translated=await cachedTranslate(core);} catch(e) {if(version!==epoch||!active){ break; }throw e;}
        if (!active || version!==epoch) { break; }
        if (live(n,inv.roots) && n.data===raw && eligible(n)) {
          applyTranslation(n,raw,core,translated);
        }
        if (++i%5===0) {progressText=`${i} / ${nodes.length}`;workerStatus();}
      }
      }
      if (active && version===epoch) {progressText="";workerStatus();}
    } catch (e) {
      console.error('[LF Translator]',e); stop(); message(`Ошибка перевода: ${e.message || e}`);
      if(!topLevel) {remoteEpoch=-1; toTop({type:'error',error:String(e.message||e)});}
    } finally { running=false; if (active && (pending || version!==epoch)) { schedule(); } }
  }
  function stop() {
    active=false;epoch++;for(const [id,w] of waiting){clearTimeout(w.timeout);w.reject(new Error("Перевод остановлен"));}waiting.clear();progressText="";tooltip.style.display="none";clearTimeout(timer);timer=null;clearInterval(interval);pending=false;
    for (const obs of observers.values()) { obs.disconnect(); }observers.clear();
    for (const [n,r] of originals) { if(n.isConnected && n.data===r.output) { n.data=r.raw; } }
    originals.clear();button.textContent='Перевести на русский';message(''); if(!topLevel) { workerStatus(); }else { broadcast(); }
  }
  function stateFor(id){return {type:'state',frameId:id,active,epoch,settings:{bilingual:settings.bilingual,hover:settings.hover,svg:settings.svg,context:settings.context,priority:settings.priority}};}
  function broadcast(){if(topLevel){ for(const [id,w] of workers){ send(w.source,w.origin,stateFor(id)); } }}
  function restart(){stop();active=true;epoch++;button.textContent='Показать оригинал';interval=setInterval(schedule,3000);broadcast();schedule();}
  window.addEventListener('message',async event=>{
    const m=event.data;
    if(!m || m.channel!==channel) { return; }
    if(topLevel){
      if(!descendant(event.source) || !/^https:\/\//.test(event.origin) || typeof m.frameId!=='string') { return; }
      if(m.type==='hello'){
        const old=workers.get(m.frameId);
        if(old&&(old.source!==event.source||old.origin!==event.origin)){ return; }
        workers.set(m.frameId,{source:event.source,origin:event.origin,seen:Date.now(),changed:Number.isFinite(m.changed)?Math.max(0,m.changed):0,error:m.changed>0?'':old?.error||'',progress:typeof m.progress==='string'?m.progress.slice(0,40):'',groups:Number.isFinite(m.groups)?Math.max(0,m.groups):0,fallbacks:Number.isFinite(m.fallbacks)?Math.max(0,m.fallbacks):0});
        send(event.source,event.origin,stateFor(m.frameId));
      } else if(m.type==='edit'){
        const w=workers.get(m.frameId);if(w?.source===event.source&&w.origin===event.origin&&typeof m.raw==='string'&&typeof m.output==='string'&&m.raw.length<=6000&&m.output.length<=12000){ editCorrection(m.raw,m.output); }
      } else if(m.type==='error'){
        const w=workers.get(m.frameId); if(w?.source===event.source && w.origin===event.origin) {w.error=String(m.error||'').slice(0,200);console.warn('[LF Translator] Ошибка фрейма:',w.error);}
      } else if(m.type==='translate'){
        const w=workers.get(m.frameId);
        if(!w || w.source!==event.source || w.origin!==event.origin || typeof m.text!=='string' || m.text.length>30000 || typeof m.id!=='string') { return; }
        const reply=data=>send(event.source,event.origin,{type:'result',frameId:m.frameId,id:m.id,...data});
        if(!active||!translator||m.epoch!==epoch){reply({error:'Перевод остановлен'});return;}
        if(queued>=30){reply({error:'Очередь занята'});return;}
        queued++;
        try {
          const output=await cachedTranslate(m.text);
          if(active && m.epoch===epoch) { reply({output}); } else { reply({error:'Перевод остановлен'}); }
        } catch(e){reply({error:String(e.message||e)});} finally{queued--;}
      }
    } else {
      if(event.source!==window.top || event.origin!==topOrigin || m.frameId!==frameId) { return; }
      if(m.type==='state'){
        brokerSeen=Date.now();
        for(const k of ['bilingual','hover','svg','context','priority']){ if(typeof m.settings?.[k]==='boolean'){ settings[k]=m.settings[k]; } }
        if(!m.active){if(active){ stop(); }remoteEpoch=m.epoch;return;}
        if(!active || remoteEpoch!==m.epoch){
          if(active){ stop(); } remoteEpoch=m.epoch; translator={translate:remoteTranslate}; active=true;epoch++;interval=setInterval(schedule,3000);schedule();
        }
      }else if(m.type==='result'){
        const w=waiting.get(m.id);if(!w){ return; }waiting.delete(m.id);clearTimeout(w.timeout);
        if(typeof m.output==='string'){ w.resolve(m.output); }else { w.reject(new Error(m.error||'Ошибка перевода')); }
      }
    }
  });
  if(!topLevel){
    workerStatus();setInterval(()=>{if(active && Date.now()-brokerSeen>15000){ stop(); }workerStatus();},2000);
  }else{
    setInterval(()=>{for(const [id,w] of workers){ if(Date.now()-w.seen>15000){ workers.delete(id); } }},5000);
  }
  async function start(manual=false){
    if(starting||active){ return; }starting=true;button.disabled=true;
    try {
      const translatorAPI = window.Translator;
      if(!translatorAPI) { throw new Error('Translator API недоступен. Нужен совместимый настольный Chrome.'); }
      if(!translator){
        const availability=await translatorAPI.availability(options);
        if(!manual && availability!=='available'){message('Нажмите «Перевести на русский» для подготовки модели',0);return;}
        if(availability==='unavailable') { throw new Error('Модель EN → RU недоступна на устройстве или в этом фрейме.'); }
        message('Подготовка локальной модели…',0);
        translator=await translatorAPI.create({...options,monitor(m){m.addEventListener('downloadprogress',e=>message(`Загрузка модели: ${Math.round(e.loaded*100)}%`,0));}});
      }
      message('');active=true;epoch++;button.textContent='Показать оригинал';
      // Periodic discovery also catches iframe navigation and newly attached shadow roots.
      interval=setInterval(schedule,3000);broadcast();schedule();
    }catch(e){console.error('[LF Translator]',e);message(`Ошибка: ${e.message || e}`);}
    finally{button.disabled=false;starting=false;}
  }
  button.addEventListener('click',()=>{if(active){stop();return;}void start(true);});
  if(topLevel&&settings.auto){ void start(false); }

})();
