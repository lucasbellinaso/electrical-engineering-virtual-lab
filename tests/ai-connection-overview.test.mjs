import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const read = p => readFile(new URL('../experiments/ai-connection/'+p,import.meta.url),'utf8');
test('AI Connection overview is localized and preserves runner controls',async()=>{
 const html=await read('index.html'),locales=JSON.parse(await read('locales.json'));
 for(const lang of ['en','pt-BR','es']) for(const [,key] of html.matchAll(/data-local="([^"]+)"/g)) assert.ok(locales[lang][key],lang+': '+key);
 for(const id of ['tool','defaults','request','run','stop','status','result','copy-result','result-files','copy-instructions']) assert.ok(html.includes('id="'+id+'"'),id);
 assert.equal((html.match(/<li data-local="compact/g)||[]).length,4);
 assert.ok(html.indexOf('compatibility-title')<html.indexOf('connect-title'));
 assert.ok(html.indexOf('overview-title')<html.indexOf('connect-title'));
});

test('connection and test prompts are independently copyable',async()=>{
 const html=await read('index.html'),js=await read('app.js'),locales=JSON.parse(await read('locales.json'));
 for(const id of ['copy-instructions','copy-example','connect-status','test-status']) assert.ok(html.includes('id="'+id+'"'),id);
 assert.ok(js.includes("copy(skillText,'connect-status')"));
 assert.ok(js.includes("copy(msg('testPrompt')+'\\n\\n```csv\\n'+csv.trimEnd()+'\\n```','test-status')"));
 assert.ok(!html.includes('id="connect-prompt"'));
 assert.ok(!html.includes('id="test-prompt"'));
 for(const lang of ['en','pt-BR','es']){assert.ok(!Object.hasOwn(locales[lang],'connectPrompt'));assert.ok(locales[lang].skillLoadError);assert.match(locales[lang].testPrompt,/Butterworth/);assert.match(locales[lang].testPrompt,/eevl-files\/1/);assert.match(locales[lang].testPrompt,/SVG/);assert.match(locales[lang].testPrompt,/t_s, x_clean, x_noisy/);assert.match(locales[lang].testPrompt,/ieee-single/);assert.ok(locales[lang].downloadCsv);}
 const csv=(await read('examples/sine-2hz-noise-200hz.csv')).trim().split(/\r?\n/);assert.equal(csv[0],'t_s,x_clean,x_noisy');assert.equal(csv.length,401);assert.ok(html.includes('id="example-csv"'));
});

test('connection field loads the complete canonical Skill without translation or truncation',async()=>{
 const html=await read('index.html'),js=await read('app.js'),skill=await read('skills/eevl/SKILL.md');
 assert.match(skill,/tools\.json/);
 assert.ok(js.includes("fetch('skills/eevl/SKILL.md')"));
 assert.ok(js.includes("skillText=skill"));
 assert.ok(js.includes("el('copy-instructions').disabled=false"));
 assert.ok(html.includes('id="copy-instructions" type="button" disabled'));
 assert.ok(!html.includes('data-local="connectPrompt"'));
});

test('Skill checks actual execution capabilities before catalog discovery',async()=>{
 const skill=await read('skills/eevl/SKILL.md');
 assert.ok(skill.indexOf('## Check execution capabilities first')>=0);
 assert.ok(skill.indexOf('## Check execution capabilities first')<skill.indexOf('Read the current public catalog'));
 assert.match(skill,/Static web search or HTTP GET alone is not sufficient/);
 assert.match(skill,/only if the user chooses that route/);
 assert.match(skill,/only if the user accepts/);
});

test('tool examples load on selection and initially without a load button',async()=>{
 const html=await read('index.html'),js=await read('app.js');
 assert.ok(!html.includes('id="load"'));
 assert.ok(js.includes("el('tool').addEventListener('change',example)"));
 assert.ok(js.includes('example();translate();'));
 assert.ok(js.includes('JSON.stringify(tool.example,null,2)'));
 assert.ok(js.includes("el('tool').disabled=true"));
 assert.ok(js.includes("el('tool').disabled=false"));
});

test('Script Studio prompts encourage targeted MATLAB/Octave knowledge reuse',async()=>{
 const locales=JSON.parse(await read('locales.json')),skill=await read('skills/eevl/SKILL.md');
 for(const lang of ['en','pt-BR','es'])assert.match(locales[lang].testPrompt,/MATLAB\/Octave/);
 assert.match(skill,/not full MATLAB\/Octave compatibility/);
 assert.match(skill,/Do not read the entire help by default/);
});
