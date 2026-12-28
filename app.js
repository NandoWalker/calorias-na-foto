'use strict';
const VERSAO='2.0';
const $=s=>document.querySelector(s),$$=s=>[...document.querySelectorAll(s)];
const esc=t=>String(t??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const store={get(k,d){try{const v=localStorage.getItem(k);return v?JSON.parse(v):d}catch{return d}},set(k,v){try{localStorage.setItem(k,JSON.stringify(v));return true}catch{return false}}};
const fmt=n=>Math.round(n).toLocaleString('pt-BR');

/* ---------- dados ---------- */
let log=store.get('cf_log',[]),goal=+store.get('cf_goal',2000),perfil=store.get('cf_perfil',{}),th=store.get('cf_theme',null),bkp=store.get('cf_bkp',0);
// Sem espaço no aparelho: descarta as fotos mais antigas, nunca as refeições.
function saveLog(){
  while(!store.set('cf_log',log)){const e=log.find(x=>x.img);if(!e){toast('Sem espaço no aparelho. Faça um backup.');return false}delete e.img}
  return true}

/* ---------- serviço de IA ---------- */
const PROVIDERS={
 anthropic:{n:'Claude (Anthropic)',model:'claude-haiku-5-5',models:['claude-haiku-5-5','claude-sonnet-5-6','claude-opus-5-6'],help:'Crie a chave em <a href="https://console.anthropic.com/settings/keys" target="_blank" rel="noopener">console.anthropic.com</a>. Começa com sk-ant-'},
 openai:{n:'ChatGPT (OpenAI)',model:'gpt-4o-mini',models:['gpt-4o-mini','gpt-4.1-mini','gpt-4o'],help:'Crie a chave em <a href="https://platform.openai.com/api-keys" target="_blank" rel="noopener">platform.openai.com</a>. A assinatura do ChatGPT não serve como chave.'},
 gemini:{n:'Gemini (Google)',model:'gemini-flash-latest',models:['gemini-flash-latest','gemini-3.1-flash-lite','gemini-2.5-flash'],help:'Crie a chave em <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener">aistudio.google.com</a>. Começa com AIza.'},
 openrouter:{n:'OpenRouter',model:'openai/gpt-4o-mini',models:['openai/gpt-4o-mini','google/gemini-2.5-flash','anthropic/claude-haiku-4.5'],help:'Uma chave, vários modelos: <a href="https://openrouter.ai/keys" target="_blank" rel="noopener">openrouter.ai/keys</a>. Começa com sk-or-'},
 custom:{n:'Outro',model:'',models:[],help:'Qualquer serviço no padrão OpenAI que aceite imagens. Informe o endereço e o modelo.'}};
let ai=store.get('cf_ai',null);
if(!ai){ai={p:'anthropic',c:{}};const old=store.get('cf_key2','');if(old)ai.c.anthropic={key:old}}
const cc=()=>({p:ai.p,model:PROVIDERS[ai.p].model,...(ai.c[ai.p]||{})});

const PROMPT=(n,qa,prev)=>`Você estima calorias de refeições consumidas no Brasil. Responda em português do Brasil.
Identifique cada alimento${n?' (a pessoa informou: "'+n+'")':''}, estime a porção em gramas usando prato, talheres ou embalagem como referência de tamanho, e some calorias e macronutrientes da porção inteira.
${qa?`Estimativa anterior: ${prev}. A pessoa respondeu: ${qa}. Refaça a estimativa com essas respostas e devolva "questions" vazio.`:'Em "questions", faça de 0 a 2 perguntas curtas, só sobre o que mais mudaria o total e não dá para ver (tamanho, recheio, açúcar, óleo, molho), cada uma com 2 a 4 opções curtas.'}
Se não houver alimento, devolva "dish" vazio e calories 0.
Responda somente com JSON, sem markdown: {"dish":string,"serving":string,"calories":number,"protein_g":number,"carbs_g":number,"fat_g":number,"confidence":number de 0 a 100,"items":[{"name":string,"calories":number}],"questions":[{"q":string,"options":[string]}],"advice":string (uma dica curta)}`;
// Sobrecarga do serviço: repete com espera e, no Gemini, passa para modelos reserva.
const RESERVA={gemini:['gemini-flash-lite-latest','gemini-2.5-flash']};
const espera=ms=>new Promise(ok=>setTimeout(ok,ms));
async function callAI(c,prompt,b64){
  let first;
  for(const model of [c.model,...(RESERVA[c.p]||[]).filter(m=>m!==c.model)]){
    for(let i=0;i<(first?1:3);i++){
      if(i)await espera(1500*i);
      try{const t=await callOnce({...c,model},prompt,b64);if(first)toast('Modelo principal ocupado. Usei '+model);return t}
      catch(x){if(!first&&!x.busy&&x.status!==429)throw x;if(x.status===401||x.status===403)throw x;if(!x.busy||i===2||first){first=first||x;break}}
    }
  }
  throw first;
}
const httpErr=(m,status)=>Object.assign(new Error(m),{status,busy:status>=500});
async function callOnce(c,prompt,b64){
  let url,headers={'content-type':'application/json'},body,pick;
  if(c.p==='anthropic'){
    url='https://api.anthropic.com/v1/messages';
    headers={...headers,'x-api-key':c.key,'anthropic-version':'2023-06-01','anthropic-dangerous-direct-browser-access':'true'};
    const content=[];if(b64)content.push({type:'image',source:{type:'base64',media_type:'image/jpeg',data:b64}});content.push({type:'text',text:prompt});
    body={model:c.model,max_tokens:8000,messages:[{role:'user',content}]};
    pick=d=>d?.stop_reason==='refusal'?null:d?.content?.find(x=>x.type==='text')?.text;
  }else if(c.p==='gemini'){
    url='https://generativelanguage.googleapis.com/v1beta/models/'+encodeURIComponent(c.model)+':generateContent';
    headers={...headers,'x-goog-api-key':c.key};
    const parts=[{text:prompt}];if(b64)parts.push({inline_data:{mime_type:'image/jpeg',data:b64}});
    body={contents:[{parts}],generationConfig:{responseMimeType:'application/json',maxOutputTokens:8192}};
    pick=d=>d?.candidates?.[0]?.content?.parts?.map(x=>x.text||'').join('');
  }else{
    const base=c.p==='openai'?'https://api.openai.com/v1':c.p==='openrouter'?'https://openrouter.ai/api/v1':(c.base||'');
    if(!base)throw new Error('Informe o endereço base em Perfil.');
    url=base+'/chat/completions';headers={...headers,authorization:'Bearer '+c.key};
    const content=[{type:'text',text:prompt}];if(b64)content.push({type:'image_url',image_url:{url:'data:image/jpeg;base64,'+b64}});
    body={model:c.model,messages:[{role:'user',content}]};
    if(c.p==='openai'){body.max_completion_tokens=1500;body.response_format={type:'json_object'}}else body.max_tokens=1500;
    pick=d=>{const m=d?.choices?.[0]?.message?.content;return Array.isArray(m)?m.map(x=>x.text||'').join(''):m};
  }
  if(!c.model)throw new Error('Informe o modelo em Perfil.');
  let r,d;
  try{r=await fetch(url,{method:'POST',headers,body:JSON.stringify(body)});d=await r.json()}
  catch{throw new Error('Falha de conexão. Verifique a internet e a chave.')}
  if(r.status===401||r.status===403)throw httpErr('Chave de API recusada. Confira em Perfil.',r.status);
  if(r.status===429)throw httpErr('Limite de uso da IA atingido. Aguarde um pouco ou confira seus créditos.',429);
  if(r.status>=500)throw httpErr('O serviço de IA está sobrecarregado. Tente de novo em alguns minutos ou troque o modelo em Perfil.',r.status);
  if(!r.ok)throw new Error(d?.error?.message||d?.message||'Falha na requisição ('+r.status+')');
  const t=pick(d);if(!t)throw new Error('A IA não devolveu resposta. Tente de novo.');
  return t;
}
function parseJ(t){const m=String(t).match(/\{[\s\S]*\}/);if(!m)throw new Error('Resposta inesperada da IA. Tente de novo.');try{return JSON.parse(m[0])}catch{throw new Error('Não consegui ler a resposta da IA. Tente de novo.')}}


const num=x=>{const n=parseFloat(x);return isFinite(n)&&n>0?n:0};
const arr=x=>Array.isArray(x)?x:[];
function clean(d){
  const o={dish:String(d.dish||'').trim(),serving:String(d.serving||''),advice:String(d.advice||''),confidence:Math.min(100,num(d.confidence)),
    calories:num(d.calories),protein_g:num(d.protein_g),carbs_g:num(d.carbs_g),fat_g:num(d.fat_g),
    items:arr(d.items).map(i=>({name:String(i?.name||''),calories:num(i?.calories)})),
    questions:arr(d.questions).slice(0,2).map(q=>({q:String(q?.q||''),options:arr(q?.options).slice(0,4).map(String)})).filter(q=>q.q&&q.options.length>1)};
  if(!o.dish)throw new Error('Não identifiquei alimento. Tente outra foto ou descreva o que comeu.');
  return o}


/* ---------- aparência ---------- */
const THEMES=[
 {n:'Noite',bg:'#0D1524',sf:'#172238',sf2:'#24324F',ink:'#F1F5FC',mute:'#9DADC9',acc:'#FFB627'},
 {n:'Oceano',bg:'#071C24',sf:'#0E2D3A',sf2:'#184454',ink:'#E6F4F7',mute:'#8FB6C0',acc:'#2EC4B6'},
 {n:'Floresta',bg:'#0C1812',sf:'#15281E',sf2:'#213C2E',ink:'#E8F3EC',mute:'#93B09F',acc:'#7ED9A0'},
 {n:'Frutas',bg:'#1F0F1C',sf:'#31192D',sf2:'#482745',ink:'#F8E9F5',mute:'#C3A3C0',acc:'#FF7E99'},
 {n:'Claro',bg:'#F4F5F8',sf:'#FFFFFF',sf2:'#E4E8F0',ink:'#16203A',mute:'#5A6884',acc:'#C2410C'}];
const claro=matchMedia('(prefers-color-scheme: light)');
const lum=h=>{const n=parseInt(h.slice(1),16);return(.299*(n>>16)+.587*((n>>8)&255)+.114*(n&255))/255};
function applyTheme(){
  const auto=!th||th.p==null,p=auto?(claro.matches?4:0):th.p,t=THEMES[p]||THEMES[0],acc=/^#[0-9a-f]{6}$/i.test(th?.acc||'')?th.acc:t.acc,s=document.documentElement.style;
  for(const k of['bg','sf','sf2','ink','mute'])s.setProperty('--'+k,t[k]);
  s.setProperty('--acc',acc);s.setProperty('--onacc',lum(acc)>.55?'#1a1300':'#fff');s.colorScheme=lum(t.bg)>.5?'light':'dark';
  $('#tc').content=t.bg;$('#accin').value=acc;
  $('#sw').innerHTML=`<button data-i="" aria-pressed="${auto}"><i style="background:linear-gradient(135deg,${THEMES[4].bg} 50%,${THEMES[0].bg} 50%)"></i>Automático</button>`+
    THEMES.map((x,i)=>`<button data-i="${i}" aria-pressed="${!auto&&i===p}"><i style="background:linear-gradient(135deg,${x.bg} 50%,${x.acc} 50%)"></i>${x.n}</button>`).join('');
  $$('#sw button').forEach(b=>b.onclick=()=>{th=b.dataset.i===''?null:{p:+b.dataset.i,acc:null};store.set('cf_theme',th);applyTheme()});
}
claro.addEventListener('change',applyTheme);
$('#accin').oninput=e=>{th={p:th?.p??(claro.matches?4:0),acc:e.target.value};store.set('cf_theme',th);applyTheme()};

/* ---------- navegação (o botão Voltar do Android fecha as telas) ---------- */
let open=null,volta=null,undo=null;
function toast(m,acao){const t=$('#toast');clearTimeout(t._t);t.innerHTML=`<span>${esc(m)}</span>`+(acao?'<button>Desfazer</button>':'');if(acao)t.querySelector('button').onclick=()=>{acao();t.classList.remove('show')};t.classList.add('show');t._t=setTimeout(()=>t.classList.remove('show'),acao?5000:2600)}
function openS(id){
  if(open)$('#'+open).classList.remove('on');else{volta=document.activeElement;history.pushState({s:id},'')}
  open=id;const el=$('#'+id);el.classList.add('on');el.scrollTop=0;$('main').inert=$('nav').inert=true;(el.querySelector('.bk')||el).focus({preventScroll:true})}
function closeS(){if(open)history.back()}
addEventListener('popstate',()=>{if(!open)return;if(open==='res')cur=null;$('#'+open).classList.remove('on');open=null;$('main').inert=$('nav').inert=false;volta?.focus?.({preventScroll:true})});
$$('.bk').forEach(b=>b.onclick=closeS);
function go(v){$$('.view').forEach(s=>s.classList.toggle('on',s.id===v));$$('nav button').forEach(b=>{const a=b.dataset.v===v;b.classList.toggle('on',a);a?b.setAttribute('aria-current','page'):b.removeAttribute('aria-current')});
  if(v==='today')renderToday();if(v==='hist')renderHist();if(v==='me')renderMe();if(v==='scan')updUsing()}
$$('nav button').forEach(b=>b.onclick=()=>{if(b.dataset.v==='today')off=0;go(b.dataset.v)});
$$('[data-open]').forEach(b=>b.onclick=()=>{PREP[b.dataset.open]?.();openS(b.dataset.open)});

/* ---------- hoje ---------- */
let off=0;
const dk=d=>new Date(d).toLocaleDateString('en-CA');
const diaMenos=n=>{const d=new Date();d.setHours(12,0,0,0);d.setDate(d.getDate()-n);return d};
const doDia=k=>log.filter(e=>dk(e.ts)===k),soma=(l,k)=>l.reduce((a,e)=>a+(e[k]||0),0);
const targets=()=>[goal*.25/4,goal*.5/4,goal*.25/9];
function countUp(el,to,ms=600){const id=el._c=(el._c||0)+1,de=parseInt(el.dataset.v)||0,t0=performance.now();el.dataset.v=to;if(matchMedia('(prefers-reduced-motion:reduce)').matches){el.textContent=fmt(to);return}
  (function f(t){if(el._c!==id)return;const p=Math.max(0,Math.min(1,(t-t0)/ms));el.textContent=fmt(de+(to-de)*(1-Math.pow(1-p,3)));if(p<1)requestAnimationFrame(f)})(t0)}
function macros(el,v,tg){el.innerHTML=[['Proteína','var(--teal)'],['Carboidrato','var(--acc)'],['Gordura','var(--rose)']].map(([n,c],i)=>`<div><span>${n}</span><b>${fmt(v[i])} g</b><div class="bar"><i style="background:${c};width:${Math.min(100,v[i]/tg[i]*100)}%"></i></div><small>de ${fmt(tg[i])} g</small></div>`).join('')}
const ORDEM=['Café da manhã','Almoço','Lanche','Jantar'];
const PRATO='<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.5"/></svg>';
const thumb=e=>e.img?`<img src="${esc(e.img)}" alt="">`:PRATO;
function renderToday(){
  const d=diaMenos(off),td=doDia(dk(d)),cal=soma(td,'cal'),resta=goal-cal,h=new Date().getHours();
  $('#hello').textContent=(h<5?'Boa noite':h<12?'Bom dia':h<18?'Boa tarde':'Boa noite')+(perfil.nome?', '+perfil.nome:'');
  $('#date').textContent=d.toLocaleDateString('pt-BR',{weekday:'long',day:'numeric',month:'long'});
  $('#dlabel').textContent=off===0?'Hoje':off===1?'Ontem':d.toLocaleDateString('pt-BR',{day:'numeric',month:'short'});$('#dn').disabled=off===0;
  countUp($('#rem'),Math.abs(resta));$('#reml').textContent=resta<0?'kcal acima da meta':'kcal restantes';
  $('#tot').textContent=fmt(cal);$('#of').textContent=fmt(goal);
  $('#fg').style.strokeDashoffset=414.7*(1-Math.min(1,cal/goal));$('#fg').style.stroke=resta<0?'var(--rose)':'var(--acc)';
  macros($('#macros'),[soma(td,'p'),soma(td,'c'),soma(td,'f')],targets());
  const tipos=[...ORDEM,...new Set(td.map(e=>e.meal).filter(m=>!ORDEM.includes(m)))];
  $('#meals').innerHTML=td.length?tipos.map(m=>{const l=td.filter(e=>e.meal===m).sort((a,b)=>a.ts-b.ts);return l.length?`<div class="grp"><h3>${esc(m)}<span>${fmt(soma(l,'cal'))} kcal</span></h3>${l.map(e=>`<button class="meal" data-id="${esc(e.id)}"><span class="th">${thumb(e)}</span><span class="t"><b>${esc(e.dish)}</b><small>${new Date(e.ts).toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit'})}</small></span><b class="k">${fmt(e.cal)}</b></button>`).join('')}</div>`:''}).join('')
    :`<div class="empty">${PRATO}<b>${off?'Nada registrado nesse dia':'Nada registrado hoje'}</b>${off?'':'<p>Fotografe sua próxima refeição para começar.</p><button class="btn" id="first">Registrar refeição</button>'}</div>`;
  $$('#meals .meal').forEach(b=>b.onclick=()=>showMeal(b.dataset.id));if($('#first'))$('#first').onclick=()=>go('scan');
  $('#ban').hidden=instalado()||store.get('cf_noinst',false)||!log.length;
}
$('#dp').onclick=()=>{off++;renderToday()};$('#dn').onclick=()=>{if(off)off--;renderToday()};
function showMeal(id){
  const e=log.find(x=>String(x.id)===String(id));if(!e)return;
  $('#mph').hidden=!e.img;if(e.img)$('#mph').src=e.img;$('#mn2').textContent=e.dish;$('#mi').textContent=e.meal+' · '+new Date(e.ts).toLocaleString('pt-BR',{day:'numeric',month:'long',hour:'2-digit',minute:'2-digit'})+(e.serving?' · '+e.serving:'');
  $('#mk').textContent=fmt(e.cal);macros($('#mm'),[e.p||0,e.c||0,e.f||0],targets());
  $('#mrep').onclick=()=>{log.push({...e,id:Date.now(),ts:Date.now(),meal:refAgora()});saveLog();off=0;closeS();go('today');toast('Registrado hoje de novo')};
  $('#mdel').onclick=()=>{log=log.filter(x=>x!==e);saveLog();closeS();renderToday();toast('Refeição excluída',()=>{log.push(e);log.sort((a,b)=>a.ts-b.ts);saveLog();renderToday()})};
  openS('meal')}

/* ---------- histórico ---------- */
function renderHist(){
  const dias=[6,5,4,3,2,1,0].map(n=>{const d=diaMenos(n);return{n,d,t:soma(doDia(dk(d)),'cal')}}),com=dias.filter(x=>x.t),max=Math.max(goal,...dias.map(x=>x.t))*1.1;
  $('#avg').textContent=com.length?fmt(com.reduce((a,x)=>a+x.t,0)/com.length):'0';$('#avgn').textContent=com.length===1?'1 dia com registro':com.length+' dias com registro';
  $('#week').innerHTML=`<div class="gl" style="bottom:${goal/max*100}%"><span>meta</span></div>`+dias.map(x=>`<button data-n="${x.n}" aria-label="${x.d.toLocaleDateString('pt-BR',{weekday:'long'})}: ${fmt(x.t)} kcal"><i class="${x.t>goal?'ov':''}" style="height:${x.t/max*100}%"></i></button>`).join('');
  $('#wl').innerHTML=dias.map(x=>`<span class="${x.n?'':'t'}">${x.d.toLocaleDateString('pt-BR',{weekday:'short'}).slice(0,3)}</span>`).join('');
  const hoje=diaMenos(0),ks=[...new Set(log.map(e=>dk(e.ts)))].sort().reverse().slice(0,60);
  $('#days').innerHTML=ks.length?ks.map(k=>{const l=doDia(k),d=new Date(k+'T12:00:00'),n=Math.round((hoje-d)/864e5);return`<button class="day" data-n="${n}"><span class="t"><b>${n===0?'Hoje':n===1?'Ontem':d.toLocaleDateString('pt-BR',{weekday:'long',day:'numeric',month:'short'})}</b><small>${l.length} ${l.length===1?'registro':'registros'}</small></span><b class="k">${fmt(soma(l,'cal'))}</b></button>`}).join(''):'<p class="note">Seus dias aparecem aqui depois do primeiro registro.</p>';
  $$('#week button,#days button').forEach(b=>b.onclick=()=>{off=Math.max(0,+b.dataset.n);go('today')});
}

/* ---------- registrar ---------- */
let img=null,mini=null,cur=null,mult=1,asked='',ref='Lanche';
const refAgora=()=>{const h=new Date().getHours();return h<4?'Jantar':h<11?'Café da manhã':h<15?'Almoço':h<18?'Lanche':'Jantar'};
function updUsing(){const c=cc();$('#using').textContent=c.key?'Analisado por '+PROVIDERS[ai.p].n.split(' (')[0]:'Falta configurar a inteligência artificial em Perfil.'}
function shrink(f){return new Promise((ok,no)=>{const im=new Image(),u=URL.createObjectURL(f);
  const red=(max,q)=>{const k=Math.min(1,max/Math.max(im.width,im.height)),c=document.createElement('canvas');c.width=Math.max(1,im.width*k);c.height=Math.max(1,im.height*k);c.getContext('2d').drawImage(im,0,0,c.width,c.height);return c.toDataURL('image/jpeg',q)};
  im.onload=()=>{const r=[red(1024,.82),red(240,.6)];URL.revokeObjectURL(u);ok(r)};im.onerror=()=>{URL.revokeObjectURL(u);no(new Error('Não consegui abrir essa imagem.'))};im.src=u})}
$('#cam').onclick=()=>$('#file').click();$('#gal').onclick=()=>$('#file2').click();$('#drop').onclick=()=>$('#file').click();
$('#file').onchange=$('#file2').onchange=async e=>{const f=e.target.files[0];e.target.value='';if(!f)return;$('#err').textContent='';try{const[d,m]=await shrink(f);$('#pv').src=d;$('#drop').classList.add('has');img=d.split(',')[1];mini=m}catch(x){$('#err').textContent=x.message}};
function limpa(){img=mini=null;$('#drop').classList.remove('has');$('#pv').removeAttribute('src');$('#note').value=''}
$('#go').onclick=async()=>{
  const note=$('#note').value.trim();$('#err').textContent='';const c=cc();
  if(!c.key){PREP.ai();openS('ai');toast('Primeiro, adicione sua chave de API');return}
  if(!img&&!note){$('#err').textContent='Tire uma foto ou descreva o alimento.';return}
  const ctl=['#go','#cam','#gal','#drop','#note'];ctl.forEach(x=>$(x).disabled=true);$('#go').textContent='Analisando...';$('#drop').classList.add('busy');
  try{const r=clean(parseJ(await callAI(c,PROMPT(note),img)));cur=r;asked=note;mult=1;ref=refAgora();renderRef();showRes(true);renderQs();openS('res')}
  catch(x){$('#err').textContent=x.message}
  finally{ctl.forEach(x=>$(x).disabled=false);$('#go').textContent='Calcular calorias';$('#drop').classList.remove('busy')}
};
function renderRef(){$('#ref').innerHTML=ORDEM.map(m=>`<button aria-pressed="${m===ref}">${m}</button>`).join('');$$('#ref button').forEach((b,i)=>b.onclick=()=>{ref=ORDEM[i];renderRef()})}
function renderQs(){
  const qs=cur.questions,ans=qs.map(()=>null);$('#qs').hidden=!qs.length;$('#qerr').textContent='';$('#rq').disabled=true;$('#rq').textContent='Recalcular';
  $('#ql').innerHTML=qs.map((q,i)=>`<div class="q">${esc(q.q)}<div class="opts">${q.options.map((o,k)=>`<button data-i="${i}" data-k="${k}" aria-pressed="false">${esc(o)}</button>`).join('')}</div></div>`).join('');
  $$('#ql button').forEach(b=>b.onclick=()=>{const i=+b.dataset.i;ans[i]=qs[i].options[+b.dataset.k];b.parentNode.querySelectorAll('button').forEach(x=>x.setAttribute('aria-pressed',x===b));$('#rq').disabled=false});
  $('#rq').onclick=async()=>{
    const qa=qs.map((q,i)=>ans[i]?`${q.q} ${ans[i]}`:'').filter(Boolean).join('; '),before=cur;
    $('#rq').disabled=true;$('#rq').textContent='Recalculando...';$('#qerr').textContent='';$('#save').disabled=true;
    try{const novo=clean(parseJ(await callAI(cc(),PROMPT(asked,qa,`${before.dish}, ${before.serving}, ${before.calories} kcal`),img)));
      if(cur!==before)return;novo.questions=[];cur=novo;mult=1;showRes(true);renderQs();$('#res').scrollTo({top:0,behavior:'smooth'})}
    catch(x){if(cur===before){$('#qerr').textContent=x.message;$('#rq').disabled=false;$('#rq').textContent='Recalcular'}}
    finally{$('#save').disabled=false}};
}
const vals=()=>({cal:Math.round(cur.calories*mult),p:cur.protein_g*mult,c:cur.carbs_g*mult,f:cur.fat_g*mult});
function showRes(first){
  const v=vals();$('#rph').hidden=!mini;if(mini)$('#rph').src=mini;
  $('#dish').textContent=cur.dish;$('#srv').textContent=cur.serving;$('#conf').textContent=Math.round(cur.confidence)+'% de certeza';$('#mx').textContent=String(mult).replace('.',',')+'×';
  if(first)countUp($('#rc'),v.cal);else{$('#rc')._c=($('#rc')._c||0)+1;$('#rc').dataset.v=v.cal;$('#rc').textContent=fmt(v.cal)}
  macros($('#rm'),[v.p,v.c,v.f],targets());
  $('#items').innerHTML=cur.items.map(i=>`<li>${esc(i.name)}<b>${fmt(i.calories*mult)}</b></li>`).join('');$('#items').hidden=!cur.items.length;$('#adv').textContent=cur.advice;
}
$('#pl').onclick=()=>{if(cur&&mult<4){mult+=.25;showRes(false)}};$('#mn').onclick=()=>{if(cur&&mult>.25){mult-=.25;showRes(false)}};
$('#save').onclick=()=>{if(!cur)return;const v=vals(),e={id:Date.now(),ts:Date.now(),meal:ref,dish:cur.dish,serving:mult===1?cur.serving:'',...v};if(mini)e.img=mini;log.push(e);const ok=saveLog();
  cur=null;limpa();off=0;closeS();go('today');try{navigator.vibrate?.(20);navigator.storage?.persist?.()}catch{}if(ok)toast('Refeição registrada')};

/* ---------- perfil ---------- */
const dataBkp=()=>bkp?'Último em '+new Date(bkp).toLocaleDateString('pt-BR'):'Nenhum backup feito';
function renderMe(){
  $('#pn').textContent=perfil.nome||'Seu perfil';$('#pi').textContent=(perfil.nome||'?')[0].toUpperCase();$('#pg').textContent='Meta de '+fmt(goal)+' kcal por dia';
  $('#sai').textContent=cc().key?PROVIDERS[ai.p].n:'Não configurada';$('#sbk').textContent=dataBkp();$('#rinst').hidden=instalado();$('#ver').textContent='Versão '+VERSAO}
function fillProv(){const P=PROVIDERS[ai.p],c=ai.c[ai.p]||{};$('#prov').value=ai.p;$('#key').value=c.key||'';$('#model').value=c.model||P.model;$('#fbase').hidden=ai.p!=='custom';$('#base').value=c.base||'';$('#models').innerHTML=P.models.map(m=>`<option value="${m}">`).join('');$('#phelp').innerHTML=P.help}
function stash(){ai.c[ai.p]={key:$('#key').value.trim(),model:$('#model').value.trim()||PROVIDERS[ai.p].model,base:$('#base').value.trim().replace(/\/+$/,'')}}
const PREP={ai:fillProv,
  dados(){$('#fn').value=perfil.nome||'';$('#fs').value=perfil.sexo||'';$('#fi').value=perfil.idade||'';$('#fa').value=perfil.altura||'';$('#fp').value=perfil.peso||'';$('#fat').value=perfil.ativ||'1.375';$('#fo').value=perfil.obj||'0';$('#goal').value=goal;$('#calcm').textContent=''},
  backup(){$('#bst').textContent=dataBkp()+' · '+log.length+(log.length===1?' refeição':' refeições')+' no aparelho';$('#bsh').hidden=!podeEnviar()},
  priv(){$('#pvai').textContent=PROVIDERS[ai.p].n}};
$('#calc').onclick=()=>{
  const s=$('#fs').value,i=+$('#fi').value,a=+$('#fa').value,p=+$('#fp').value;
  if(!s||!i||!a||!p){$('#calcm').textContent='Preencha sexo, idade, altura e peso.';return}
  if(i<18){$('#calcm').textContent='O cálculo vale só para adultos. Antes dos 18 anos, procure um profissional de saúde.';return}
  if(i>100||a<120||a>230||p<35||p>300){$('#calcm').textContent='Confira os valores: altura em centímetros e peso em quilos.';return}
  const g=Math.max(1200,Math.round((10*p+6.25*a-5*i+(s==='m'?5:-161))*+$('#fat').value*(1+ +$('#fo').value)/10)*10);
  $('#goal').value=g;$('#calcm').textContent='Sugestão: '+fmt(g)+' kcal por dia. Toque em Salvar para usar.'};
$('#sdados').onclick=()=>{const g=+$('#goal').value;if(!(g>=1200&&g<=6000)){$('#calcm').textContent='A meta precisa ficar entre 1.200 e 6.000 kcal.';return}
  goal=Math.round(g);perfil={nome:$('#fn').value.trim().slice(0,30),sexo:$('#fs').value,idade:$('#fi').value,altura:$('#fa').value,peso:$('#fp').value,ativ:$('#fat').value,obj:$('#fo').value};
  store.set('cf_goal',goal);store.set('cf_perfil',perfil);closeS();renderMe();toast('Perfil salvo')};
$('#prov').onchange=()=>{const v=$('#prov').value;stash();ai.p=v;fillProv()};
$('#key').oninput=()=>{const k=$('#key').value.trim();if(ai.p==='custom')return;const d=k.startsWith('sk-ant-')?'anthropic':k.startsWith('sk-or-')?'openrouter':k.startsWith('AIza')?'gemini':k.startsWith('sk-')?'openai':null;if(d&&d!==ai.p){ai.p=d;ai.c[d]={...(ai.c[d]||{}),key:k};fillProv();toast('Detectado: '+PROVIDERS[d].n.split(' (')[0])}};
$('#sai2').onclick=()=>{stash();if(ai.p==='custom'&&!ai.c.custom.base){toast('Informe o endereço base');return}store.set('cf_ai',ai);updUsing();renderMe();closeS();toast('Salvo')};

/* ---------- instalar ---------- */
let pedido=null;
const instalado=()=>matchMedia('(display-mode: standalone)').matches||navigator.standalone===true;
addEventListener('beforeinstallprompt',e=>{e.preventDefault();pedido=e});
addEventListener('appinstalled',()=>{pedido=null;$('#ban').hidden=true;$('#rinst').hidden=true;toast('App instalado')});
async function instalar(){if(pedido){const p=pedido;pedido=null;p.prompt();await p.userChoice;return}
  const ios=/iPhone|iPad|iPod/.test(navigator.userAgent);$('#ios').hidden=!ios;$('#andr').hidden=ios;openS('inst')}
$('#rinst').onclick=$('#bani').onclick=instalar;$('#banx').onclick=()=>{store.set('cf_noinst',true);$('#ban').hidden=true};

/* ---------- backup ---------- */
const conteudo=()=>JSON.stringify({app:'calorias-na-foto',v:1,criado:new Date().toISOString(),meta:goal,perfil,refeicoes:log});
const nomeArq=x=>'calorias-backup-'+dk(Date.now())+x;
const arqTxt=t=>new File([t],nomeArq('.txt'),{type:'text/plain'});
function podeEnviar(){try{return !!navigator.canShare?.({files:[arqTxt('x')]})}catch{return false}}
function feito(){bkp=Date.now();store.set('cf_bkp',bkp);PREP.backup();renderMe()}
$('#bdl').onclick=()=>{const u=URL.createObjectURL(new Blob([conteudo()],{type:'application/json'})),a=document.createElement('a');a.href=u;a.download=nomeArq('.json');document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),10000);feito();toast('Arquivo de backup gerado')};
$('#bsh').onclick=async()=>{try{await navigator.share({files:[arqTxt(conteudo())],title:'Backup Calorias na Foto'});feito()}catch(x){if(x.name!=='AbortError')toast('Não foi possível enviar. Use Baixar arquivo.')}};
$('#brs').onclick=()=>$('#bfile').click();
function lerBackup(t){
  let d;try{d=JSON.parse(t)}catch{throw new Error('Esse arquivo não é um backup do app.')}
  if(d?.app!=='calorias-na-foto'||!Array.isArray(d.refeicoes))throw new Error('Esse arquivo não é um backup do app.');
  const tx=(v,n)=>String(v??'').slice(0,n),P=d.perfil||{};
  const l=d.refeicoes.filter(e=>e&&num(e.id)&&num(e.ts)&&num(e.ts)<8.64e15).map(e=>{const o={id:num(e.id),ts:num(e.ts),meal:tx(e.meal,40)||'Lanche',dish:tx(e.dish,200)||'Alimento',serving:tx(e.serving,200),cal:Math.round(num(e.cal)),p:num(e.p),c:num(e.c),f:num(e.f)};
    if(typeof e.img==='string'&&/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(e.img))o.img=e.img;return o});
  const g=num(d.meta);return{l,meta:g>=800&&g<=6000?Math.round(g):null,perfil:{nome:tx(P.nome,30),sexo:tx(P.sexo,1),idade:tx(P.idade,3),altura:tx(P.altura,3),peso:tx(P.peso,6),ativ:tx(P.ativ,6),obj:tx(P.obj,6)}}}
$('#bfile').onchange=async e=>{const f=e.target.files[0];e.target.value='';if(!f)return;$('#berr').textContent='';
  try{const b=lerBackup(await f.text()),tem=new Set(log.map(x=>x.id)),novas=b.l.filter(x=>!tem.has(x.id));
    if(!confirm(`O backup tem ${b.l.length} refeições, ${novas.length} que não estão neste aparelho. Restaurar? A meta e o perfil passam a ser os do backup. Nenhuma refeição atual é apagada.`))return;
    log=[...log,...novas].sort((x,y)=>x.ts-y.ts);if(!saveLog())return;if(b.meta)goal=b.meta;perfil=b.perfil;store.set('cf_goal',goal);store.set('cf_perfil',perfil);PREP.backup();renderMe();renderToday();toast('Backup restaurado')}
  catch(x){$('#berr').textContent=x.message}};

/* ---------- privacidade ---------- */
$('#wipe').onclick=()=>{if(!confirm('Apagar deste aparelho todas as refeições, fotos, perfil e a chave de API? Não dá para desfazer sem um backup.'))return;
  Object.keys(localStorage).filter(k=>k.startsWith('cf_')).forEach(k=>localStorage.removeItem(k));location.replace(location.pathname)};

applyTheme();updUsing();renderMe();go(new URLSearchParams(location.search).has('registrar')?'scan':'today');
if('serviceWorker' in navigator&&location.protocol.startsWith('http'))navigator.serviceWorker.register('sw.js').catch(()=>{});
