// Teste visual/funcional opcional contra build local. Não acessa serviços reais.
const {chromium}=require('playwright-core');const assert=require('node:assert/strict');
const executablePath=process.env.MOVA_BROWSER_EXECUTABLE;
if(!executablePath)throw Error('Configure MOVA_BROWSER_EXECUTABLE para Chromium local.');
const launch=()=>chromium.launch({executablePath,headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--single-process','--no-zygote','--disable-gpu']});
(async()=>{for(const [mode,width,height] of [['desktop',1440,1000],['mobile',390,844]]){
const b=await launch();try{const p=await b.newPage({viewport:{width,height},hasTouch:mode==='mobile',isMobile:mode==='mobile'});let errs=[];p.on('pageerror',e=>errs.push(e.message));await p.route('https://**/*',r=>r.abort());
await p.goto(process.env.MOVA_PREVIEW_URL||'http://127.0.0.1:5178/');await p.getByRole('heading',{name:'Ideias ganham forma.'}).waitFor();assert.equal(await p.title(),'MOVA Flow Studio');assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
const home=()=>p.locator(mode==='mobile'?'.mobile-nav':'.sidebar').getByRole('button',{name:'Estúdio'});
const choices=[['Editor de fotos','Foto'],['Composição livre','Camadas'],['Carrosséis','Carrossel'],['Vídeos & reels','Vídeo'],['Antes e depois','Antes/depois'],['Legendas','Legenda']];
for(const [label,expected] of choices){await p.locator('.studio-tool-card').filter({hasText:label}).click();await p.locator('.studio-tools button.active').waitFor();assert.equal(await p.locator('.studio-tools button.active').innerText(),expected);
if(label==='Editor de fotos'){await p.waitForFunction(()=>localStorage.getItem('mova-flow-photo-studio-dev-v1'));}await home().click();await p.getByRole('heading',{name:'Ideias ganham forma.'}).waitFor();}
const before=await p.evaluate(()=>{let v=JSON.parse(localStorage.getItem('mova-flow-photo-studio-dev-v1'));v.project.layers.find(x=>x.id==='titulo').text='OBRA FICTÍCIA TESTE';localStorage.setItem('mova-flow-photo-studio-dev-v1',JSON.stringify(v));return v.project.layers.find(x=>x.id==='titulo').text});
await p.getByRole('button',{name:'Abrir estúdio'}).click();await p.locator('.studio-tools button.active').waitFor();assert.equal(await p.evaluate(()=>JSON.parse(localStorage.getItem('mova-flow-photo-studio-dev-v1')).project.layers.find(x=>x.id==='titulo').text),before);
await home().click();await p.getByRole('button',{name:'Abrir automação'}).click();await p.locator('.automation-hub').waitFor();assert.deepEqual(errs,[]);console.log('PASS',mode,'seis rotas e dados locais preservados, automação abre, sem overflow ou erros JS');
}finally{await b.close()}}})().catch(e=>{console.error(e);process.exit(1)})
