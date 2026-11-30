const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
const path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'..','linux-foundation-translator.user.js'),'utf8');
function section(from,to){const a=source.indexOf(from),b=source.indexOf(to,a);assert.ok(a>=0&&b>a);return source.slice(a,b);}
test('no recurring timers or full inventory loop',()=>{
  assert.doesNotMatch(source,/\bsetInterval\s*\(/);
  assert.doesNotMatch(source,/\bfunction inventory\s*\(/);
});
test('scheduler only queues work once, never for empty or hidden page',()=>{
  const ctx=vm.createContext({});
  vm.runInContext(`let active=true,running=false,timer=null,hidden=false,calls=0,scans=0,localPass=false;const topLevel=true; const dirty=new Set(); const paused=()=>hidden; const setTimeout=fn=>{calls++;return {fn}}; const scan=()=>{scans++}; ${section('  function schedule(){','  function detachRoots(){')}`,ctx);
  const run=s=>vm.runInContext(s,ctx);
  assert.equal(run('schedule(); calls'),0);
  assert.equal(run('dirty.add(1);hidden=true;schedule();calls'),0);
  assert.equal(run('hidden=false;schedule();schedule();calls'),1);
  assert.equal(run('timer.fn();scans'),1);
});
test('own changes and already-processed nodes are not queued again',()=>{
  const ctx=vm.createContext({});
  vm.runInContext(`const originals=new Map(),dirty=new Set();const live=()=>true,eligible=()=>true;const n={data:'Перевод'};originals.set(n,{raw:'English',output:'Перевод'});${section('  function enqueue(n){','  function visitFrame(el){')}`,ctx);
  const run=s=>vm.runInContext(s,ctx);
  assert.equal(run('enqueue(n);dirty.size'),0);
  assert.equal(run("n.data='New text';enqueue(n);enqueue(n);dirty.size"),1);
  assert.equal(run('originals.has(n)'),false);
});
test('model released after local and remote queues complete, not while busy',()=>{
  const ctx=vm.createContext({console});
  vm.runInContext(`let translator={destroy(){destroyed++}},modelPromise=null,modelUsers=0,frameIdleTimer=null,active=true,destroyed=0,lastDelay=0,queued=0,running=false,starting=false,localPass=true,epoch=4,passOpen=true;const inFlight=new Map(),workers=new Map(),topLevel=true;const pruneWorkers=()=>{},flushCache=()=>{};const clearTimeout=()=>{};const setTimeout=(fn,ms)=>{lastDelay=ms;return {fn}};${section('  function releaseModel(){','  async function acquireModel(')}`,ctx);
  const run=s=>vm.runInContext(s,ctx);
  assert.equal(run('armModelIdle();destroyed'),0);
  assert.equal(run('localPass=false;workers.set(1,{pending:epoch});armModelIdle();destroyed'),0);
  assert.equal(run('lastDelay'),30000);
  assert.equal(run('workers.get(1).pending=-1;queued=1;armModelIdle();destroyed'),0);
  assert.equal(run('queued=0;armModelIdle();destroyed'),1);
  assert.equal(run('translator'),null);
});
test('SCORM handshake retry is bounded and acknowledgement stops retries',()=>{
  const ctx=vm.createContext({});
  vm.runInContext(`let acknowledged=false,helloAttempts=0,helloTimer,posted=0;const topLevel=false;const toTop=()=>{posted++};const setTimeout=fn=>({fn});const clearTimeout=()=>{};${section('  function hello(){','  const initialized')}`,ctx);
  const run=s=>vm.runInContext(s,ctx);
  assert.equal(run('hello();for(let i=0;i<6;i++){helloTimer.fn()}posted'),7);
  assert.equal(run('acknowledged=true;hello();posted'),7);
});

test('original-text hover is fully removed, explicit controls remain',()=>{
  assert.doesNotMatch(source,/tooltip|settings\.hover|['"]hover['"]|hover\s*:/);
  assert.doesNotMatch(source,/document\.addEventListener\(['"]pointer(?:move|leave)['"]/);
  assert.match(source,/handle\.onpointermove/);
  assert.match(source,/Показать оригинал/);
  assert.match(source,/e\.altKey/);
  assert.match(source,/settings\.bilingual/);
});


test('manual completion removes root tracking without restoring translations',()=>{
  const ctx=vm.createContext({});
  vm.runInContext(`let localPass=true,running=false,timer=null,detaches=0,settles=0;const dirty=new Set(),settings={dynamic:false},topLevel=true;const detachRoots=()=>{detaches++},armModelIdle=()=>{settles++};${section('  function finishPass(){','  function begin(){')}`,ctx);
  const run=s=>vm.runInContext(s,ctx);
  assert.equal(run('finishPass();detaches'),1);assert.equal(run('localPass'),false);assert.equal(run('settles'),1);
  assert.equal(run('localPass=true;settings.dynamic=true;finishPass();detaches'),1);
});
test('remote worker only receives manual work for an explicit pass',()=>{
  const ctx=vm.createContext({});
  vm.runInContext(`let active=true,epoch=4,restoreVersion=0;const workers=new Map([['w',{pending:4}]]),settings={dynamic:false},document={hidden:false};${section('  function stateFor(id){','  function pruneWorkers(){')}`,ctx);
  const run=s=>vm.runInContext(s,ctx);
  assert.equal(run("stateFor('w').run"),true);assert.equal(run("workers.get('w').pending=-1;stateFor('w').run"),false);
  assert.equal(run("settings.dynamic=true;stateFor('w').run"),true);assert.equal(run("active=false;stateFor('w').run"),false);
});
