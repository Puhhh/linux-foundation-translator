const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { webcrypto } = require('node:crypto');
const vm = require('node:vm');

// White-box unit tests: run actual initialization and helpers, stopping
// before DOM / messaging setup. No real Translator API or IndexedDB needed.
const source = readFileSync(join(__dirname, '..', 'linux-foundation-translator.user.js'), 'utf8');
function helpers(model = async text => text, stored = {}, legacy = false) {
  const boundary = source.indexOf('  function descendant(');
  assert.ok(boundary > 0, 'helper boundary missing');
  const window = {};
  window.top = window;
  const ctx = vm.createContext({
    window, location: { origin: 'https://training.linuxfoundation.org', hostname: 'training.linuxfoundation.org' },
    URL, crypto: webcrypto, TextEncoder, performance, clearTimeout, setTimeout,
    localStorage: { getItem: key => legacy && key==='lf-auto-translator-v7-settings' ? null : JSON.stringify(stored), setItem: () => {} },
    model, console,
  });
  vm.runInContext(source.slice(0, boundary) + `
    let translator = { translate: model };
    let active = true, epoch=1, modelUsers = 0, frameIdleTimer;
    const acquireModel = async () => translator;
    const armModelIdle = () => {};
    const cache = new Map();
    settings.persistent = false;
    window.helpers = {
      isLF, validPairs, validCustom, joinGroup, splitGroup, protect,
      settings,
      glossaryTranslate, cachedTranslate, cacheKey,
      setGlossary: entries => { custom.glossary = validPairs(entries, true); },
      setCorrections: entries => { custom.corrections = validPairs(entries); }
    };
  })();`, ctx, { filename: 'userscript-helpers.vm.js' });
  return window.helpers;
}

test('userscript metadata version, update URLs and scope', () => {
  const pkg = JSON.parse(readFileSync(join(__dirname, '..', 'package.json'), 'utf8'));
  const header = source.slice(0, source.indexOf('// ==/UserScript=='));
  const updateSource = 'https://raw.githubusercontent.com/Puhhh/linux-foundation-translator/main/linux-foundation-translator.user.js';
  assert.equal(header.match(/^\/\/ @version[ \t]+(\S+)$/m)?.[1], pkg.version);
  assert.equal(header.match(/^\/\/ @updateURL[ \t]+(\S+)$/m)?.[1], updateSource);
  assert.equal(header.match(/^\/\/ @downloadURL[ \t]+(\S+)$/m)?.[1], updateSource);
  assert.match(header, /\/\/ @grant\s+none/);
  const h = helpers();
  assert.equal(h.isLF('training.linuxfoundation.org'), true);
  assert.equal(h.isLF('linuxfoundation.org.example.com'), false);
});

test('group markers round trip and reject damaged markers', () => {
  const h = helpers();
  const group = h.joinGroup(['Hello', 'world', 'again']);
  assert.deepEqual(Array.from(h.splitGroup(group, 3)), ['Hello', 'world', 'again']);
  assert.equal(h.splitGroup(group.replace('LFXS001Z', 'broken'), 3), null);
});

test('glossary protects tool names and custom replacements', async () => {
  const h = helpers();
  assert.equal(await h.glossaryTranslate('Scrutineer'), 'Scrutineer');
  assert.equal(await h.glossaryTranslate('OSS-CRS'), 'OSS-CRS');
  h.setGlossary([['AI agent', 'ИИ-агент']]);
  assert.equal(await h.glossaryTranslate('AI agent'), 'ИИ-агент');
  assert.equal(await h.glossaryTranslate('Use Kubernetes'), 'Use Kubernetes');
});

test('glossary fallback preserves terms when model damages tokens', async () => {
  const h = helpers(async text => text.replace(/ZXQ[A-F0-9]{8}T\d+QXZ/g, 'BROKEN'));
  assert.equal(await h.glossaryTranslate('Use Kubernetes'), 'Use Kubernetes');
});

test('validates custom data and rejects invalid entries', () => {
  const h = helpers();
  assert.throws(() => h.validPairs([['', 'value']]), /Недопустимая/);
  assert.throws(() => h.validPairs([['word', 123]]), /Некорректная/);
  assert.equal(h.validCustom({ position: { x: -5, y: 7 } }).position.x, 0);
});

test('manual correction overrides model and cached result', async () => {
  let calls = 0;
  const h = helpers(async text => { calls++; return `RU: ${text}`; });
  assert.equal(await h.cachedTranslate('Hello there'), 'RU: Hello there');
  assert.equal(await h.cachedTranslate('Hello there'), 'RU: Hello there');
  assert.equal(calls, 1);
  h.setCorrections([['Hello there', 'Привет']]);
  assert.equal(await h.cachedTranslate('Hello there'), 'Привет');
  assert.equal(calls, 1);
});

test('cache key is deterministic and includes glossary configuration', async () => {
  const h = helpers();
  const key = await h.cacheKey('Hello', true);
  assert.match(key, /^[a-f0-9]{64}$/);
  assert.equal(await h.cacheKey('Hello', true), key);
  assert.notEqual(await h.cacheKey('Hello', false), key);
  assert.notEqual(await h.cacheKey('Hello', true, 'custom'), key);
});

test('legacy hover setting is ignored while other settings remain',()=>{
  const h=helpers(async text=>text,{hover:true,auto:false,bilingual:true});
  assert.equal(Object.hasOwn(h.settings,'hover'),false);
  assert.equal(h.settings.auto,false);
  assert.equal(h.settings.bilingual,true);
});


test('manual mode is default and legacy automatic settings migrate safely',()=>{
  const h=helpers();assert.equal(h.settings.auto,false);assert.equal(h.settings.dynamic,false);
  const migrated=helpers(async t=>t,{auto:true,dynamic:true,bilingual:true,persistent:false},true);
  assert.equal(migrated.settings.auto,false);assert.equal(migrated.settings.dynamic,false);
  assert.equal(migrated.settings.bilingual,true);assert.equal(migrated.settings.persistent,false);
  const selected=helpers(async t=>t,{auto:true,dynamic:true});assert.equal(selected.settings.auto,true);assert.equal(selected.settings.dynamic,true);
});
test('parallel requests are serialized at the model',async()=>{
  let busy=0,peak=0;const h=helpers(async t=>{busy++;peak=Math.max(peak,busy);await new Promise(r=>setTimeout(r,5));busy--;return 'RU '+t;});
  await Promise.all(['One phrase','Another phrase','Third phrase'].map(t=>h.cachedTranslate(t)));
  assert.equal(peak,1);
});
