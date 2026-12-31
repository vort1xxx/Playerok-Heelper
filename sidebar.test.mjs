import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
const html=await fs.readFile(new URL('./sidebar.html',import.meta.url),'utf8');
const nodes=new Map();
class N {
 constructor(attrs={}){this.value=attrs.value||'';this.checked=attrs.checked||false;this.textContent='';this.hidden=false;this.dataset=attrs.dataset||{};this.handlers={};this.children=[];const s=new Set(attrs.classes||[]);this.classList={toggle:(c,v)=>v?s.add(c):s.delete(c),contains:c=>s.has(c),add:c=>s.add(c),remove:c=>s.delete(c)}}
 querySelector(s){assert.ok(s.startsWith('#'),s);return nodes.get(s.slice(1))||null}
 querySelectorAll(s){if(s==='.sidenav__item')return nav;if(s==='input[name="feePercent"]')return radios;if(s==='.currency-results__item')return rows;if(s==='[data-currency]')return buttons;throw Error('Unknown selector '+s)}
 addEventListener(e,fn){this.handlers[e]=fn}
 dispatchEvent(e){return this.handlers[e.type]?.(e)}
 setAttribute(){}
 closest(){return this}
}
const ids=[...html.matchAll(/\bid="([^"]+)"/g)].map(m=>m[1]);assert.equal(ids.length,new Set(ids).size);
for(const id of ids)nodes.set(id,new N());
assert.equal(ids.some(id=>id.startsWith('calcRow')||id==='calcPercentValue'),false);
assert.equal((html.match(/class="breakdown__row"/g)||[]).length,1);
assert.match(html,/Доходность закупки<\/span>/);
const nav=[...html.matchAll(/data-tab="([^"]+)"/g)].map(m=>new N({dataset:{tab:m[1]}}));
const radios=[10,20].map(v=>new N({value:String(v),checked:v===10}));
const rows=['RUB','USD','KZT'].map(currency=>new N({dataset:{currency}}));
const buttons=['RUB','USD','KZT'].map(currency=>new N({dataset:{currency}}));
const root=new N();const banners=[];
globalThis.document=Object.assign(root,{documentElement:{style:{setProperty(){}},dataset:{}},body:{prepend:n=>banners.push(n)},createElement:()=>new N()});
const data={templates:[{id:'old',name:'old',text:'saved'}],products:[{id:'product',name:'saved item',price:99}],settings:{lastTab:'templates',calculator:{amount:'845',feePercent:10,extraDeduct:'500'}},rates:{RUB:1,USD:95,KZT:0.19}};
const listeners=[];
globalThis.browser={storage:{local:{get:async k=>Object.fromEntries((Array.isArray(k)?k:[k]).map(x=>[x,structuredClone(data[x])])),set:async o=>Object.assign(data,structuredClone(o))}},runtime:{onMessage:{addListener:f=>listeners.push(f)}},sidebarAction:{toggle:async()=>{}}};
await import('./sidebar.js');
await new Promise(r=>setImmediate(r));
assert.equal(data.settings.lastTab,'calculator');assert.deepEqual(nav.map(n=>n.dataset.tab),['calculator','currency','settings']);assert.ok(nodes.get('view-calculator').classList.contains('is-active'));
assert.match(nodes.get('calcFinal').textContent,/211,08/);assert.match(nodes.get('calcRoi').textContent,/42,22%/);
assert.equal(banners.length,0);
for(const tab of ['currency','settings','products','templates','calculator']){
 await listeners[0]({type:'heelper:switch-tab',tab});
 const expected=['currency','settings'].includes(tab)?tab:'calculator';
 assert.equal(data.settings.lastTab,expected);assert.ok(nodes.get('view-'+expected).classList.contains('is-active'));assert.equal(banners.length,0)
}
const {store}=await import('./storage.js');assert.equal(data.templates[0].text,'saved');assert.equal(data.products[0].name,'saved item');
const backup=await store.exportAll();assert.equal(backup.data.templates[0].text,'saved');assert.equal(backup.data.products[0].name,'saved item');
const m=JSON.parse(await fs.readFile(new URL('./manifest.json',import.meta.url),'utf8'));
assert.equal(m.browser_specific_settings.gecko.id,'playerok-heelper@example.com');assert.equal(m.version,'1.0.8');assert.deepEqual(Object.keys(m.commands),['_execute_sidebar_action','open-calculator']);
assert.equal((await fs.readdir(new URL('.',import.meta.url))).some(x=>['products.js','templates.js'].includes(x)),false);
console.log('Sidebar, legacy migration, commands, data backups, manifest: PASS');
