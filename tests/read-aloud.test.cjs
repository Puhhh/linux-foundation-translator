const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'..','linux-foundation-translator.user.js'),'utf8');
const ctx=vm.createContext({});
const from=source.indexOf('  const speechLimit='),to=source.indexOf('  function requestSpeech(',from);
vm.runInContext(source.slice(from,to),ctx);
const run=s=>vm.runInContext(s,ctx);
test('speech chunks preserve words and Unicode and are bounded',()=>{
 const text=('Проверка длинного абзаца. '+ 'a'.repeat(250)+'😀').repeat(4);
 ctx.text=text;const parts=Array.from(run('splitSpeech(text)'));
 assert.ok(parts.length>4);assert.ok(parts.every(s=>s.length<=240&&s.length>0));assert.equal(parts.join('').replace(/\s/g,''),text.replace(/\s/g,''));assert.ok(parts.every(s=>!/[\uD800-\uDBFF]$/.test(s)));
});
test('only explicitly local voices for requested language are eligible',()=>{
 ctx.voices=[{lang:'ru-RU',localService:true,name:'local'},{lang:'ru-RU',localService:false},{lang:'en-US',localService:true},{lang:'ru'}];
 assert.deepEqual(Array.from(run("localVoices(voices,'ru').map(v=>v.name)")),['local']);
});
test('remote speech data is bounded and validated',()=>{
 assert.equal(run("validSpeechBlocks([{key:'0',text:'Hi'}]).length"),1);
 assert.equal(run("validSpeechBlocks([{key:'bad',text:'Hi'}])"),null);
 assert.equal(run("validSpeechBlocks([{key:'0',text:'a'.repeat(180001)}])"),null);
 assert.equal(run("validSpeechBlocks(Array(801).fill({key:'0',text:'Hi'}))"),null);
});
test('reading fingerprint is stable and varies with text',()=>{
 assert.equal(run("speechHash('abc')"),run("speechHash('abc')"));assert.notEqual(run("speechHash('abc')"),run("speechHash('abd')"));
});
test('speech module contains no observer, model calls, or recurrent timers',()=>{
 const mod=source.slice(from,source.indexOf("  window.addEventListener('message',async event=>{",from));assert.doesNotMatch(mod,/new MutationObserver|setInterval\(|cachedTranslate\(|acquireModel\(/);
 assert.match(mod,/v\.localService!==true/);
});
test('compact reader hides details without changing the speech queue',()=>{
 const ui=source.slice(source.indexOf('  function createReader(){'),source.indexOf("  window.addEventListener('message',async event=>{"));
 assert.match(ui,/function setCompact\(value\)\{box\.toggleAttribute\('data-lf-mini',value\)/);
 const toggle=ui.slice(ui.indexOf('function setCompact(value)'),ui.indexOf('function field('));
 assert.doesNotMatch(toggle,/cancelAudio\(|finish\(|release\(|synth\.(cancel|pause|speak)\(/);
 assert.match(ui,/speak\(\);if\(mode==='playing'\)\{setCompact\(true\);\}/);
 assert.match(ui,/data-lf-mini\] \[data-lf-reader-detail\] \{display:none!important\}/);
 assert.match(ui,/panel\.removeAttribute\('data-lf-reader-open'\)/);
});
test('lesson collector ignores selection and preserves both paragraphs',()=>{
 const element=(tag,children=[])=>({nodeType:1,childNodes:children,matches:()=>false,closest:()=>null,tag});
 const paragraph=text=>{const el=element('p');el.childNodes=[{nodeType:3,data:text,parentElement:el}];el.closest=()=>el;return el;};
 const a=paragraph('First lesson paragraph.'),b=paragraph('Second lesson paragraph.');
 const main=element('main',[a,b]);
 ctx.document={body:element('body',[main]),querySelector:()=>main,getSelection:()=>{throw new Error('Selection must not be accessed');}};
 ctx.location={pathname:'/scormcontent/index.html'};ctx.originals=new Map();ctx.excluded=()=>false;ctx.hiddenContent=()=>false;
 const result=run("collectSpeech('lesson-token','en')");
 assert.equal(result.course,true);assert.deepEqual(Array.from(result.blocks,b=>b.text),['First lesson paragraph.','Second lesson paragraph.']);
});
test('selection-only mode is removed from UI and frame protocol',()=>{
 assert.doesNotMatch(source,/selectionOnly|getSelection\(|intersectsNode\(|Выделенный текст/);
 assert.match(source,/btn\('Подготовить урок','secondary'\)/);
 assert.match(source,/type:'speech-collect',frameId:id,token,lang\}/);
 assert.match(source,/collectSpeech\(m.token,m.lang\)/);
});
