// Real-browser check of the page of papers to simulate (papers.html): the card, the search, the filters, the languages, the phone width and the link that
// opens the model protected in FastSim. Usage: CHROME=... EEVL_CHROME_NO_SANDBOX=1 node scripts/check-papers-browser.mjs [--shots=<dir>]
import assert from 'node:assert/strict';
import {launchPage} from './lib/browser-page.mjs';

const shots = process.argv.find((a) => a.startsWith('--shots='))?.slice(8);
const page = await launchPage({shots});
const {ev, wait, size, shot, runtimeErrors} = page;
const cards = () => ev("document.querySelectorAll('.paper-card').length");
const type = (text) => ev(`(()=>{const s=document.querySelector('#search');s.value=${JSON.stringify(text)};s.dispatchEvent(new Event('input'));return true})()`);
const pick = (id, value) => ev(`(()=>{const s=document.querySelector('${id}');s.value='${value}';s.dispatchEvent(new Event('change'));return true})()`);
const fits = () => ev('document.documentElement.scrollWidth<=innerWidth');
try {
  await size(1200, 900);
  await page.navigate('/papers.html');
  await wait(cards, 'the list');
  await pick('#language', 'pt-BR'); await wait(() => ev("document.querySelector('h1').textContent==='Artigos para simular'"), 'Portuguese');
  const total = await cards(), text = await ev("document.querySelector('[data-paper=pv-boost-mrac]').textContent");
  for (const part of [/Direct Adaptive Control/, /Rodrigo V\. Tambara/, /vol\. 7, pp\. 547-562, 2026/, /Acesso aberto · CC BY 4\.0/, /Reproduz em parte/, /Fig\. 6/, /O que difere do artigo/]) assert.match(text, part);
  assert.equal(await ev("document.querySelector('nav .active').textContent"), 'Artigos'); assert.ok(await fits());
  await shot('artigos-computador');
  await type('tambara fotovoltáico'); assert.equal(await cards(), 1);
  await type('zzz'); assert.equal(await cards(), 0); assert.equal(await ev("document.querySelector('#empty').hidden"), false); assert.match(await ev("document.querySelector('#results-count').textContent"), new RegExp(`^Artigos: 0 de ${total}$`));
  await ev("(document.querySelector('#clear').click(),true)"); assert.equal(await cards(), total); assert.equal(await ev("document.querySelector('#empty').hidden"), true);
  await pick('#topic', 'renewable-energy'); assert.ok(await cards() >= 1);
  await pick('#language', 'es'); await wait(() => ev("document.querySelector('h1').textContent==='Artículos para simular'"), 'Spanish');
  assert.equal(await ev("document.querySelector('#topic').selectedOptions[0].textContent"), 'Energías Renovables y Almacenamiento', 'the choice stays when the language changes');
  const cite = () => ev("(()=>{document.querySelector('[data-cite]').click();return true})()"), said = () => ev("document.querySelector('.paper-actions [role=status]').textContent");
  await ev("(()=>{Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async(x)=>{window.copied=x}}});return true})()");
  await cite(); await wait(async () => await said() === 'Cita copiada.', 'copied'); assert.match(await ev('window.copied'), /Lima.*10\.1109\/OJIA\.2026\.3687471/);
  await ev("(()=>{navigator.clipboard.writeText=async()=>{throw Error('no permission')};return true})()");
  await cite(); await wait(async () => /10\.1109\/OJIA/.test(await said()), 'without permission, the citation is shown');
  console.log('PASS  card, search, filters, languages and citation');
  await size(390, 800, true); await page.navigate('/papers.html?q=mrac'); await wait(cards, 'the search in the address');
  await pick('#language', 'pt-BR'); await wait(() => ev("document.querySelector('h1').textContent==='Artigos para simular'"), 'Portuguese');
  assert.equal(await ev("document.querySelector('#search').value"), 'mrac'); assert.ok(await fits(), 'no sideways scroll on a phone'); await shot('artigos-celular');
  await ev("(document.querySelector('.paper-card').scrollIntoView({behavior:'instant'}),true)"); await shot('artigos-celular-cartao');
  const href = await ev("document.querySelector('[data-paper=pv-boost-mrac] .button.primary').getAttribute('href')");
  await page.navigate(new URL(href).pathname + new URL(href).search);
  await wait(() => ev("document.documentElement.dataset.ready==='1' && /MRAC/.test(document.body.textContent)"), 'the model in FastSim', 40000);
  await wait(() => ev("/[Pp]rotegido/.test(document.body.innerText)"), 'protected');
  await shot('artigos-fastsim');
  console.log('PASS  phone width, search in the address, and the model opens protected in FastSim');
  assert.deepEqual(runtimeErrors, []); console.log('PASS  no console errors');
} catch (e) { console.error('FAIL ', e); process.exitCode = 1; } finally { await page.close(); }
