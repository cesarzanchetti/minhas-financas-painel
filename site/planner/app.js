'use strict';
const $=s=>document.querySelector(s);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');
const pad=n=>String(n).padStart(2,'0');
const iso=d=>d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate());
const toD=s=>{const[y,m,d]=s.split('-').map(Number);return new Date(y,m-1,d)};
const addDays=(s,n)=>{const d=toD(s);d.setDate(d.getDate()+n);return iso(d)};
const today=()=>iso(new Date());
const money=v=>v.toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
const short=s=>s.slice(8)+'/'+s.slice(5,7);
const uid=()=>Date.now().toString(16)+Math.random().toString(16).slice(2,10);
const r2=v=>Math.round(v*100)/100;

/* ---------- contas do Minhas finanças (somente leitura) ---------- */
const ym=d=>d.slice(0,7);
const addM=(m,n)=>{const[y,mo]=m.split('-').map(Number);const d=new Date(y,mo-1+n,1);return d.getFullYear()+'-'+pad(d.getMonth()+1)};
const mkDate=(m,day)=>{const[y,mo]=m.split('-').map(Number);return m+'-'+pad(Math.min(day,new Date(y,mo,0).getDate()))};
const invoiceFor=(c,date)=>{let m=ym(date);if(+date.slice(8)>=c.close)m=addM(m,1);return c.due>c.close?m:addM(m,1)};
function billsFrom(tx,cards,t){
 const lim=addDays(t,30),out=[];
 for(const x of tx)if(x.kind==='exp'&&!x.cardId&&!x.paid&&x.date<=lim&&x.date>=addDays(t,-30))out.push({id:x.id,date:x.date,name:x.desc||'Despesa',value:x.amount});
 for(const c of cards){const base=invoiceFor(c,t);for(const i of[addM(base,-1),base,addM(base,1)]){
  const sum=k=>tx.filter(x=>x.cardId===c.id&&x.invoice===i&&x.kind===k).reduce((s,x)=>s+x.amount,0);
  const v=r2(sum('exp')-sum('pay')),due=mkDate(i,c.due);if(v>0.005&&due<=lim)out.push({id:c.id+i,date:due,name:'Fatura '+c.name,value:v})}}
 return out.sort((a,b)=>a.date.localeCompare(b.date))}

/* ---------- dados do Planner ---------- */
const CAP=!!window.Capacitor?.isNativePlatform?.();
const plug=n=>{try{return CAP?window.Capacitor.registerPlugin(n):null}catch(e){return null}};
const LN=plug('LocalNotifications'),GA=plug('Agenda'),FA=plug('FirebaseAuthentication'),APP=plug('App');
const KEY='planner.v1',OWN='planner.owner';
let items={},fin={tx:[],cards:[]},finOk={},user=null,db=null,view='inicio',sel=today(),cal=[],calToken=null,msg='',filter='',wmode='semana',skip={},undoFn=null;
const ses=v=>{try{if(v===undefined){const j=JSON.parse(sessionStorage.getItem('planner.cal'));return j&&j.until>Date.now()?j.t:null}if(v)sessionStorage.setItem('planner.cal',JSON.stringify({t:v,until:Date.now()+55*6e4}));else sessionStorage.removeItem('planner.cal')}catch(e){return null}};
const store=(k,v)=>{try{if(v===undefined)return localStorage.getItem(k);localStorage.setItem(k,v)}catch(e){return null}};
try{items=JSON.parse(store(KEY))||{};cal=JSON.parse(store('planner.agenda'))||[]}catch(e){}
const local=()=>store(KEY,JSON.stringify(items));
const col=n=>db.collection('users').doc(user.uid).collection(n);
const fail=e=>{msg=/permission/i.test(e?.message||'')?'O banco recusou o acesso. Falta liberar o Planner nas regras do Firebase.':'Falha ao sincronizar: '+e.message;render()};
function put(x,quiet){items[x.id]=x;if(!user&&store(OWN)===null)store(OWN,'');local();if(user)col('planner').doc(x.id).set(x).catch(fail);pushCal(x);if(!quiet)render()}
function del(id){const x=items[id];if(!x)return;delete items[id];local();if(user)col('planner').doc(id).delete().catch(fail);if(calToken&&x.type==='task')api('/'+calId(x.id),{method:'DELETE'}).catch(()=>{});render();toast((x.title||'Item')+' excluído.',()=>put(x))}
const of=type=>Object.values(items).filter(x=>x.type===type);
const AREAS=[['saude','Saúde'],['trabalho','Trabalho'],['financas','Finanças'],['invest','Investimentos'],['familia','Família'],['casa','Casa'],['estudos','Estudos'],['lazer','Lazer'],['fe','Fé']];
const conf=()=>({id:'config',type:'config',water:2500,kcal:2000,name:'',names:{},...(items.config||{})});
const areaName=k=>conf().names?.[k]||AREAS.find(a=>a[0]===k)?.[1]||'';
const water=d=>items['water-'+d]?.ml||0;
const energy=d=>items['energy-'+d]?.v;
const meals=d=>of('meal').filter(m=>m.date===d);
/* refeições vêm do Diário do prato; 'meal' são anotações antigas do próprio Planner */
const food=d=>items['food-'+d];
const kcal=d=>food(d)?food(d).kcal:meals(d).reduce((s,m)=>s+m.kcal,0);
function readFood(e){const m=String(e.summary||'').match(/^Diário do prato: ([\d.]+) kcal \((\d+)/);if(!m||!e.start?.date)return false;
 const txt=String(e.description||'').replace(/<br\s*\/?>/gi,'\n').replace(/<[^>]*>/g,''),list=[];let goal=0;
 for(const l of txt.split('\n')){const a=l.match(/^(\d\d:\d\d) (.+): (\d+) kcal$/),g=l.match(/^Meta: (\d+) kcal$/);if(a)list.push({time:a[1],title:a[2],kcal:+a[3]});if(g)goal=+g[1]}
 const x={id:'food-'+e.start.date,type:'food',date:e.start.date,kcal:+m[1].replace(/\./g,''),n:+m[2],list,goal};
 if(JSON.stringify(items[x.id])!==JSON.stringify(x)){const o=items[x.id];if(!o||['kcal','n','goal'].some(k=>o[k]!==x[k])||o.list.length!==list.length||o.list.some((y,i)=>['time','title','kcal'].some(k=>y[k]!==list[i][k])))put(x,true)}
 return true}
const okArea=x=>!filter||x.area===filter;
const tasks=d=>of('task').filter(x=>x.date===d||(d===today()&&x.date<d&&!x.done)).sort((a,b)=>(a.time||'99').localeCompare(b.time||'99'));
const bills=()=>billsFrom(fin.tx,fin.cards,today());
const habitsOn=d=>of('habit').filter(h=>h.days?.[d]);
const monday=d=>addDays(d,-((toD(d).getDay()+6)%7));
const range=(d,n)=>Array.from({length:n},(_,i)=>addDays(d,i));
const last7=()=>range(addDays(today(),-6),7);
const doneDate=x=>x.doneAt||x.date;
const steps=()=>of('goal').flatMap(g=>(g.steps||[]).map(s=>({...s,g})));
/* áreas cuidadas: tarefa feita, hábito marcado, passo de meta ou toque manual */
function areasIn(days){const D=new Set(days),A=new Set();
 for(const x of Object.values(items)){
  if(x.type==='task'&&x.done&&x.area&&D.has(doneDate(x)))A.add(x.area);
  if(x.type==='habit'&&x.area&&days.some(d=>x.days?.[d]))A.add(x.area);
  if(x.type==='goal'&&x.area&&(x.steps||[]).some(s=>s.done&&D.has(s.doneAt)))A.add(x.area);
  if(x.type==='care'&&D.has(x.date))for(const k in x.areas)if(x.areas[k])A.add(k)}
 return A}

/* ---------- cópia exportada pelo app Diário do prato ---------- */
const same=(a,b)=>{const k=o=>JSON.stringify(o,(_,v)=>v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.entries(v).sort(([x],[y])=>x<y?-1:1)):v);return k(a)===k(b)};
function diaryItems(j){if(j?.app!=='diario-do-prato'||!j.docs)throw new Error('formato');
 const day=/^\d{4}-\d\d-\d\d$/,D=Object.values(j.docs).filter(d=>d&&typeof d==='object'),g=D.find(d=>d.type==='config')?.goal,ex={},by={},out=[];
 const num=v=>isFinite(+v)?+v:0;
 for(const d of D){if(!day.test(d.date))continue;
  if(d.type==='ex')ex[d.date]=(ex[d.date]||0)+num(d.kcal);
  if(d.type==='meal'&&Array.isArray(d.items))(by[d.date]??=[]).push({time:/^\d\d:\d\d$/.test(d.time)?d.time:'12:00',title:String(d.title||'Refeição').slice(0,80),raw:d.items.reduce((s,i)=>s+num(i.g)*num(i.k)/100,0)});
  if(d.type==='water'){const o=items['water-'+d.date],ml=Math.max(0,Math.round(num(d.ml)));if(!o||j.from||o.src==='diario'||ml>o.ml)out.push({id:'water-'+d.date,type:'water',date:d.date,ml,src:'diario'})}}
 for(const date in by){const L=by[date].sort((a,b)=>a.time<b.time?-1:1);out.push({id:'food-'+date,type:'food',date,kcal:Math.round(L.reduce((s,m)=>s+m.raw,0)),n:L.length,list:L.map(m=>({time:m.time,title:m.title,kcal:Math.round(m.raw)})),goal:g?.k?Math.round(num(g.k)+(g.add===true?ex[date]||0:0)):0})}
 if(g?.w>=250&&g.w<=8000)out.push({...conf(),water:Math.round(g.w)});
 const gone=j.from?of('food').filter(f=>f.date>=j.from&&!by[f.date]):[];
 return{gone,out:out.filter(x=>!same(x,items[x.id])),days:Object.keys(by).length,meals:Object.values(by).reduce((s,L)=>s+L.length,0)}}
const linked=()=>!!items.diary?.at;
let dCode='',dStop=null;
function watchDiary(){const c=items.diary?.code||'';if(!user||!db||c===dCode)return;dStop?.();dStop=null;dCode=c;if(!c)return;
 dStop=db.collection('diario').doc(c).onSnapshot(s=>{const d=s.data();if(!d?.data||s.metadata.hasPendingWrites)return;
  try{const r=diaryItems(JSON.parse(d.data));r.gone.forEach(x=>{delete items[x.id];local();col('planner').doc(x.id).delete().catch(fail)});r.out.forEach(x=>put(x,true));if(items.diary&&items.diary.at!==d.at)put({...items.diary,at:d.at},true);later()}catch(e){msg='Recebi dados do Diário do prato que não consegui ler.';render()}},e=>{dCode='';fail(e)})}
async function pairDiary(){const c=[...crypto.getRandomValues(new Uint8Array(20))].map(b=>b.toString(16).padStart(2,'0')).join('');
 try{await db.collection('diario').doc(c).set({data:'',at:0});put({id:'diary',type:'link',code:c,at:0});watchDiary()}catch(e){msg=/permission/i.test(e.message)?'Falta colar a regra do Diário no Firebase. Depois disso, toque em Gerar código de novo.':'Não consegui gerar o código: '+e.message;render();scrollTo(0,0)}}
const diaryCard=()=>{const d=items.diary;return fold('di','Diário do prato',!user?'':d?.at?'Último envio: '+new Date(d.at).toLocaleString('pt-BR',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'}):d?'Aguardando o primeiro envio do app':'Receba refeições e água sozinho',!user?empty('Entre com o Google para ligar o app.'):d?`<label>Código para colar no app, em Ajustes › Planner<input readonly value="${esc(d.code)}"></label><button class="pri" data-a="dcopy">Copiar código</button><button data-a="dpair">Gerar outro código</button>`:'<button class="pri" data-a="dpair">Gerar código</button>')};
async function importDiary(f){try{const r=diaryItems(JSON.parse(await f.text()));r.out.forEach(x=>put(x,true));render();toast(`Diário do prato: ${pl(r.meals,'refeição','refeições')} em ${pl(r.days,'dia','dias')}. ${r.out.length?'Planner atualizado.':'Já estava tudo em dia.'}`)}
 catch(e){toast('Esse arquivo não é uma cópia do Diário do prato. No app, use Ajustes › Exportar.')}}

/* ---------- Google Agenda (ponte com o Claude Duet) ---------- */
const API='https://www.googleapis.com/calendar/v3/calendars/primary/events';
/* no Android o acesso à Agenda é renovado sem perguntar de novo */
async function calAccess(ask){if(!GA||!user)return false;try{const r=await GA.token({ask:!!ask,email:user.email||''});calToken=r.token;return true}catch(e){if(ask)throw new Error(/canceled|cancelado/i.test(e.message)?'conexão cancelada.':e.message);return false}}
async function api(path,opt={},again){const r=await fetch(API+path,{...opt,headers:{Authorization:'Bearer '+calToken,'Content-Type':'application/json'}});
 if(r.status===401){if(GA&&!again){const old=calToken;await GA.clear({token:old}).catch(()=>{});if(await calAccess())return api(path,opt,true)}calToken=null;ses('');throw new Error('a conexão expirou. Conecte de novo.')}
 if(!r.ok&&![404,409,410].includes(r.status)){const j=await r.json().catch(()=>({}));const m=j.error?.message||'erro '+r.status;throw new Error(/has not been used|disabled/.test(m)?'falta ativar a API da Agenda no projeto do Google. Se você acabou de ativar, espere alguns minutos.':m)}
 return r.status===204?{}:{...await r.json().catch(()=>({})),http:r.status}}
/* id fixo evita evento duplicado: a Agenda aceita apenas 0-9 e a-v */
const calId=s=>'pl'+[...s].map(c=>c.charCodeAt(0).toString(16)).join('');
async function upsert(id,ev){const body=JSON.stringify({id:calId(id),status:'confirmed',...ev});
 const r=await api('/'+calId(id),{method:'PUT',body});if(r.http===404)await api('',{method:'POST',body})}
const when=(date,time,dur)=>{if(!time)return{start:{date},end:{date:addDays(date,1)}};const a=new Date(date+'T'+time+':00'),b=new Date(a.getTime()+(dur||60)*60000);return{start:{dateTime:a.toISOString()},end:{dateTime:b.toISOString()}}};
const evOf=x=>({summary:(x.done?'Feito: ':'Tarefa: ')+x.title,...when(x.date,x.time,x.dur)});
const pushCal=x=>{if(calToken&&x.type==='task')upsert(x.id,evOf(x)).catch(calFail)};
const calFail=e=>{msg='Google Agenda: '+e.message;render()};
async function syncCal(){if(!calToken)return;try{
 const B=bills();
 for(const b of B)await upsert('bill'+b.id,{summary:'Vence: '+b.name+' ('+money(b.value)+')',...when(b.date)});
 for(const x of of('task').filter(x=>x.date>=today()))await upsert(x.id,evOf(x));
 const q=new URLSearchParams({timeMin:toD(addDays(today(),-31)).toISOString(),timeMax:toD(addDays(today(),60)).toISOString(),singleEvents:'true',orderBy:'startTime',maxResults:'1000'});
 const L=(await api('?'+q)).items||[];
 /* conta já paga sai da Agenda */
 if(finOk.tx&&finOk.cards){const keep=new Set(B.map(b=>calId('bill'+b.id))),pre=calId('bill');for(const e of L)if(String(e.id).startsWith(pre)&&!keep.has(e.id))await api('/'+e.id,{method:'DELETE'})}
 cal=L.filter(e=>!String(e.id).startsWith('pl')&&e.start&&!readFood(e)).map(e=>{const s=e.start.dateTime?new Date(e.start.dateTime):null,f=e.end?.dateTime?new Date(e.end.dateTime):null;return{date:s?iso(s):e.start.date,time:s?pad(s.getHours())+':'+pad(s.getMinutes()):'',dur:s&&f?(f-s)/60000:60,title:e.summary||'Compromisso'}});
 store('planner.agenda',JSON.stringify(cal));msg='';later()}catch(e){calFail(e)}}
async function connectCal(){if(GA){try{await calAccess(true);store('planner.cal.on','1');await syncCal()}catch(e){calFail(e)}return}
 const p=new firebase.auth.GoogleAuthProvider();p.addScope('https://www.googleapis.com/auth/calendar.events');
 try{const r=await firebase.auth().signInWithPopup(p);calToken=r.credential.accessToken;ses(calToken);await syncCal()}catch(e){calFail(e)}}

/* ---------- peças ---------- */
const IC={inicio:'<path d="M4 11l8-7 8 7v9h-5v-6H9v6H4z"/>',hoje:'<circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6L7 7M17 17l1.4 1.4M18.4 5.6L17 7M7 17l-1.4 1.4"/>',semana:'<rect x="4" y="5" width="16" height="15" rx="3"/><path d="M4 10h16M9 3v4M15 3v4"/>',metas:'<path d="M6 21V4h12l-3 4 3 4H6"/>',tudo:'<path d="M4 7h16M4 12h16M4 17h16"/>',
 mais:'<path d="M12 5v14M5 12h14"/>',seta:'<path d="M9 5l7 7-7 7"/>',volta:'<path d="M15 5l-7 7 7 7"/>',lapis:'<path d="M4 20l1-4L16 5l3 3L8 19zM14 7l3 3"/>',girar:'<path d="M20 11a8 8 0 1 0-2.300 6M20 5v6h-6"/>',spark:'<path d="M11 4l2 5 5 2-5 2-2 5-2-5-5-2 5-2zM19 16v4M17 18h4"/>',carta:'<rect x="3" y="6" width="18" height="13" rx="2"/><path d="M3 8l9 6 9-6"/>',ano:'<path d="M4 20h16M7 16v-5M12 16V6M17 16v-8"/>',
 saude:'<path d="M3 12h4l3-7 4 14 3-7h4"/>',trabalho:'<rect x="3" y="8" width="18" height="12" rx="2"/><path d="M9 8V5h6v3"/>',financas:'<rect x="3" y="6" width="18" height="13" rx="3"/><path d="M15 12.5h3"/>',invest:'<path d="M3 17l6-6 4 4 8-9M15 6h6v6"/>',familia:'<path d="M12 20S4 15 4 9.500A4 4 0 0 1 12 8a4 4 0 0 1 8 1.500C20 15 12 20 12 20z"/>',casa:'<path d="M4 11l8-7 8 7v9H4z"/>',estudos:'<path d="M12 6c-2-2-5-2-8-1v13c3-1 6-1 8 1 2-2 5-2 8-1V5c-3-1-6-1-8 1zM12 6v13"/>',lazer:'<path d="M21 4L3 11l7 3 3 7z"/>',fe:'<path d="M12 3v18M7 9h10"/>'};
const ic=k=>`<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${IC[k]||''}</svg>`;
const tag=k=>k?`<span class="area">${ic(k)}${esc(areaName(k))}</span>`:'';
const bar=(v,max)=>`<div class="bar"><i style="width:${Math.min(100,max?v/max*100:0)}%"></i></div>`;
const card=(title,sub,body,right='',cls='')=>`<section class="card ${cls}"><div class="hd"><div><h2>${title}</h2>${sub?`<p class="mut">${sub}</p>`:''}</div>${right}</div>${body}</section>`;
const empty=t=>`<p class="mut">${t}</p>`;
const label=(d,o)=>{const s=toD(d).toLocaleDateString('pt-BR',o).replace('.','');return s[0].toUpperCase()+s.slice(1)};
const nf=(n,k=0)=>n.toLocaleString('pt-BR',{maximumFractionDigits:k});
const pl=(n,a,b)=>n+' '+(n===1?a:b);
const areaSel=v=>`<label>Área<select name="area"><option value="">Sem área</option>${AREAS.map(([k])=>`<option value="${k}" ${k===v?'selected':''}>${esc(areaName(k))}</option>`).join('')}</select></label>`;
const ring=(v,max,c,s=64)=>{const p=Math.min(1,max?v/max:0),r=27;return`<svg class="ring" width="${s}" height="${s}" viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="32" r="${r}" fill="none" stroke="var(--bg)" stroke-width="7"/>${p?`<circle cx="32" cy="32" r="${r}" fill="none" stroke="${c}" stroke-width="7" stroke-linecap="round" stroke-dasharray="${p*169.6} 170" transform="rotate(-90 32 32)"/>`:''}</svg>`};
function toast(t,u){undoFn=u||null;const e=$('#toast');e.hidden=false;e.children[0].textContent=t;e.children[1].hidden=!u;clearTimeout(toast.t);toast.t=setTimeout(()=>e.hidden=true,7000)}

/* ---------- blocos ---------- */
const PHR=['Comece pelo que destrava o resto.','Feito hoje vale mais que perfeito amanhã.','Escolha três coisas e proteja o tempo delas.','Uma pausa também faz parte do plano.','O que pode sair da lista hoje?','Constância ganha de intensidade.','Termine uma coisa antes de abrir outra.'];
const phrase=d=>PHR[toD(d).getDay()];
const capture=()=>`<form class="cap" data-f="cap">${ic('spark')}<input name="t" placeholder="${innerWidth<600?'Ex.: dentista terça 15h':'Escreva do seu jeito, ex.: dentista terça 15h ou caminhar 3x por semana'}" aria-label="Escreva uma tarefa, hábito ou meta" autocomplete="off" enterkeyhint="done" required><button class="pri">Anotar</button></form>`;
const head2=(t,sub,right='')=>`<header class="top"><div class="ttl"><h1>${t}</h1>${sub?`<p class="mut">${sub}</p>`:''}</div>${right}</header>${msg?`<div class="card warn" role="alert">${esc(msg)}</div>`:''}${user||!db?'':'<div class="card"><div class="row"><span class="t">Entre com o mesmo Google do Minhas finanças para ver as contas e sincronizar.</span><button class="pri" data-a="in">Entrar</button></div></div>'}`;
const eText=v=>v<25?'Bateria baixa. Faça só o essencial.':v<50?'Devagar. Duas tarefas já está bom.':v<75?'Ritmo normal. Priorize três tarefas.':'Dia forte. Encare a tarefa mais difícil.';
function energyCard(){const v=energy(sel),x=v??50;return card('Energia','',`<input type="range" min="0" max="100" step="5" value="${x}" style="--v:${x}%" data-energy aria-label="Energia do dia"><p id="et" class="mut">${v===undefined?'Arraste para registrar como você está.':eText(x)}</p>`,`<span class="num" id="ev">${v===undefined?'–':x+'%'}</span>`)}
function habitsCard(d){const L=of('habit'),n=L.filter(h=>h.days?.[d]).length,W=range(addDays(d,-6),7);
 return card('Hábitos',L.length?`${n} de ${pl(L.length,'feito','feitos')}`:'',L.map(h=>{const w=W.filter(x=>h.days?.[x]).length;return`<div class="row hb"><input type="checkbox" data-habit="${h.id}" ${h.days?.[d]?'checked':''} aria-label="${esc(h.title)}"><button class="t" data-hab="${h.id}">${esc(h.title)}</button><span class="wkd" data-tip="${w} de ${h.goal} nos últimos 7 dias">${W.map(x=>`<i class="${h.days?.[x]?'y':''}"></i>`).join('')}</span><span class="mut fr ${w>=h.goal?'ok':''}">${w}/${h.goal}</span></div>`}).join('')||empty('Comece com um: beber água ao acordar, caminhar, ler.'),plus('data-a="hnew"','Novo hábito'))}
function billsCard(){if(!user)return'';const t=today(),L=bills(),S=allBills?L:L.slice(0,4),rel=b=>{const n=Math.round((toD(b.date)-toD(t))/864e5);return n<0?'venceu há '+pl(-n,'dia','dias'):n===0?'vence hoje':n===1?'vence amanhã':'em '+n+' dias'};
 return card('Contas a vencer',L.length?`${money(r2(L.reduce((s,b)=>s+b.value,0)))} nos próximos 30 dias`:'',S.map(b=>{const u=b.date<=addDays(t,3);return`<div class="row bl ${u?'u':''}"><span class="dt"><b>${+b.date.slice(8)}</b>${label(b.date,{month:'short'}).toLowerCase()}</span><span class="t">${esc(b.name)}<span class="nt">${rel(b)}</span></span><b>${money(b.value)}</b></div>`}).join('')+(L.length>4?`<button class="lk" data-a="bills">${allBills?'Mostrar menos':'Ver todas as '+L.length}</button>`:'')||empty('Nenhuma conta pendente nos próximos 30 dias.'))}
function agendaCard(d){const D=range(addDays(d,1),6),t=today(),by=D.map(x=>[x,cal.filter(e=>e.date===x).sort((a,b)=>a.time.localeCompare(b.time))]).filter(x=>x[1].length);
 return card('Próximos compromissos','',by.map(([x,L])=>`<div class="dayg"><span class="dt"><b>${+x.slice(8)}</b>${label(x,{weekday:'short'}).toLowerCase()}</span><div>${L.map(e=>`<div><time>${e.time||'dia todo'}</time>${esc(e.title)}</div>`).join('')}</div></div>`).join('')+(by.length?'':calToken?empty('Nada nos próximos 6 dias.'):'')+(calToken?'':user?'<button data-a="cal">Conectar Google Agenda</button>':empty('Entre para conectar a Google Agenda.')),calToken?`<button class="ico" data-a="sync" aria-label="Atualizar a Agenda" title="Atualizar">${ic('girar')}</button>`:'')}
function foodCards(d){const c=conf(),f=food(d),L=f?f.list:meals(d),max=f?.goal||c.kcal,m=(t,v,u,b)=>`<div class="mt"><div class="hd"><span>${t}</span><span><b class="num">${v}</b> <span class="mut">${u}</span></span></div>${b}</div>`;
 return card('Comida e água',linked()?'Do Diário do prato':'',m('Água',nf(water(d)/1000,2),`de ${nf(c.water/1000,2)} L`,bar(water(d),c.water))+(linked()?'':'<div class="two"><button data-a="w-">− 250 ml</button><button data-a="w+">+ 250 ml</button></div>')+m('Calorias',nf(kcal(d)),`de ${nf(max)}`,bar(kcal(d),max))+`<div class="ls">${L.map(x=>`<div><time>${x.time||''}</time><span>${esc(x.title)}</span><span class="mut">${nf(x.kcal)} kcal</span>${x.id?`<button class="x" data-del="${x.id}" aria-label="Excluir ${esc(x.title)}">✕</button>`:''}</div>`).join('')||empty('Nenhuma refeição neste dia.')}</div>`+(linked()?'':'<label class="btn">Atualizar pelo Diário do prato<input type="file" data-diary accept=".json,application/json" hidden></label>'))}
/* ---------- início ---------- */
function numbers(){const y=today().slice(0,4),T=of('task').filter(x=>x.done&&doneDate(x).startsWith(y)).length,H=of('habit').reduce((s,h)=>s+Object.entries(h.days||{}).filter(([d,v])=>v&&d.startsWith(y)).length,0),W=of('water').filter(x=>x.date.startsWith(y)).reduce((s,x)=>s+x.ml,0)/1000,M=of('food').filter(x=>x.date.startsWith(y)).reduce((s,x)=>s+x.n,0)+of('meal').filter(x=>x.date.startsWith(y)&&!food(x.date)).length,S=steps().filter(s=>s.done&&(s.doneAt||'').startsWith(y)).length,A=areasIn(range(monday(today()),7)).size;
 const t=(n,l)=>`<div class="tile"><span class="num">${n}</span>${l}</div>`;
 return card(y+' em números','',`<div class="tiles">${t(T,'tarefas feitas')}${t(H,'hábitos marcados')}${t(nf(W,1),'litros de água')}${t(M,'refeições')}${t(S,'passos de metas')}${t(A+'/9','áreas na semana')}</div><div class="two"><button data-a="year">Mês a mês</button><button data-a="letter">Carta da semana</button></div>`)}
function suggestions(){const seed=Math.floor(toD(today())/864e5);
 const L=of('goal').map(g=>{const P=(g.steps||[]).filter(s=>!s.done&&!of('task').some(t=>t.stepId===s.id&&!t.done));return P.length?{g,s:P[(skip[g.id]||0)%P.length],more:P.length>1}:null}).filter(Boolean);
 const R=L.length?[0,1,2].slice(0,L.length).map(i=>L[(seed+i)%L.length]):[];
 return card('Próximos passos','Um de cada meta',R.map(({g,s,more})=>`<div class="sug"><div><b>${esc(s.t)}</b><span class="nt">${esc(g.title)}</span></div><div><button data-sg="do" data-g="${g.id}" data-s="${s.id}">Fazer hoje</button><button class="lk" data-sg="ok" data-g="${g.id}" data-s="${s.id}">Já fiz</button>${more?`<button class="lk" data-sg="next" data-g="${g.id}">Trocar</button>`:''}</div></div>`).join('')||empty('Crie uma meta com alguns passos e o próximo aparece aqui.')+'<button data-a="gnew">Criar meta</button>','','sgc')}
function habitBars(){const D=range(monday(today()),7),H=of('habit'),v=D.map(d=>H.length?Math.round(H.filter(h=>h.days?.[d]).length/H.length*100):0),n=D.reduce((s,d)=>s+habitsOn(d).length,0);
 return card('Hábitos da semana',H.length?pl(n,'marcado','marcados')+' desde segunda':'',H.length?`<div class="bars">${D.map((d,i)=>`<div data-tip="${label(d,{weekday:'long'})}: ${habitsOn(d).length} de ${H.length}"><div>${v[i]?v[i]+'%':''}</div><div class="c"><i class="${d===today()?'hj':''}" style="height:${v[i]}%"></i></div><div class="mut">${label(d,{weekday:'short'})}</div></div>`).join('')}</div>`:empty('Adicione hábitos na tela Hoje.'))}
const SER=[['Energia','#FFD166',d=>energy(d)??null,''],['Hábitos','#5CC8F2',d=>of('habit').length?habitsOn(d).length/of('habit').length*100:null,'7 4'],['Água','#F28CB8',d=>items['water-'+d]?Math.min(100,water(d)/conf().water*100):null,'2 4']];
function curves(){const D=last7(),x=i=>12+i*46,y=v=>112-v;const any=D.some(d=>SER.some(s=>s[2](d)!==null));
 const lines=SER.map(([n,c,f,dash])=>{let p='',pen=false,dots='';D.forEach((d,i)=>{const v=f(d);if(v===null){pen=false;return}p+=(pen?'L':'M')+x(i)+' '+y(v);pen=true;dots+=`<circle cx="${x(i)}" cy="${y(v)}" r="4" fill="${c}" stroke="var(--card)" stroke-width="2"/>`});return`<path d="${p}" fill="none" stroke="${c}" stroke-width="2" stroke-dasharray="${dash}"/>${dots}`}).join('');
 const hit=D.map((d,i)=>`<rect x="${x(i)-23}" y="0" width="46" height="132" fill="transparent" data-tip="${label(d,{weekday:'long'})}: ${SER.map(s=>s[0].toLowerCase()+' '+(s[2](d)===null?'–':Math.round(s[2](d))+'%')).join(', ')}"/>`).join('');
 return card('Últimos 7 dias','Em % da meta do dia',any?`<svg viewBox="0 0 300 134" role="img" aria-label="Energia, hábitos e água nos últimos 7 dias"><path d="M12 12H288M12 62H288M12 112H288" stroke="var(--line)"/>${lines}${D.map((d,i)=>`<text x="${x(i)}" y="130" text-anchor="middle">${label(d,{weekday:'short'})[0]}</text>`).join('')}${hit}</svg><div class="legend">${SER.map(s=>`<span><i style="background:${s[1]}"></i>${s[0]}</span>`).join('')}</div>`:empty('As linhas aparecem quando você registrar energia, hábitos ou água.'))}
function yearDots(){const y=today().slice(0,4),first=monday(y+'-01-01'),W=Array.from({length:53},(_,i)=>addDays(first,i*7)).filter(d=>d<=y+'-12-31'),now=monday(today());
 const left=Math.round((toD(y+'-12-31')-toD(today()))/864e5);
 return card('Semanas de '+y,`Faltam ${left} dias para o fim do ano`,`<div class="dots">${W.map((w,i)=>{const n=w<=now?areasIn(range(w,7)).size:0;return`<i data-tip="Semana ${i+1}, ${short(w)}: ${w>now?'ainda não chegou':n+' de 9 áreas'}" style="background:${w===now?'var(--sun)':n?`color-mix(in srgb,var(--sky) ${25+n*8}%,var(--card))`:'transparent'}"></i>`}).join('')}</div><p class="mut">Mais claro, mais áreas cuidadas. Em amarelo, a semana atual.</p>`)}
function areasCard(){const W=range(monday(today()),7),c=items['care-'+today()]?.areas||{};
 return card('As nove áreas','Dias cuidados nesta semana. Toque para marcar hoje.',`<div class="areas">${AREAS.map(([k])=>{const n=W.filter(d=>areasIn([d]).has(k)).length;return`<button data-care="${k}" class="${n?'some':''}" aria-pressed="${!!c[k]}">${ic(k)}<span>${esc(areaName(k))}</span><small>${n?pl(n,'dia','dias'):'–'}</small></button>`}).join('')}</div>`)}
function letter(){const D=last7(),T=of('task').filter(x=>x.done&&D.includes(doneDate(x))),late=of('task').filter(x=>!x.done&&x.date<today()),E=D.map(energy).filter(v=>v!==undefined),W=D.filter(d=>water(d)>=conf().water).length,A=areasIn(D),miss=AREAS.filter(([k])=>!A.has(k)).map(([k])=>areaName(k)),B=bills().filter(b=>b.date<=addDays(today(),7)),H=of('habit').map(h=>[h,D.filter(d=>h.days?.[d]).length]).sort((a,b)=>b[1]/b[0].goal-a[1]/a[0].goal);
 const P=[`Nos últimos 7 dias você concluiu ${pl(T.length,'tarefa','tarefas')}${late.length?` e ${late.length===1?'ficou 1 atrasada':'ficaram '+late.length+' atrasadas'}`:''}.`];
 if(H.length&&H[0][1])P.push(`Seu hábito mais firme foi ${esc(H[0][0].title)}: ${H[0][1]} de ${H[0][0].goal}.`);
 if(E.length)P.push(`Sua energia média ficou em ${Math.round(E.reduce((a,b)=>a+b)/E.length)}%, em ${pl(E.length,'dia registrado','dias registrados')}.`);
 P.push(W?`Você bateu a meta de água em ${pl(W,'dia','dias')}.`:'A meta de água ainda não foi batida nesta semana.');
 P.push(A.size===9?'Todas as nove áreas receberam atenção.':`${A.size} de 9 áreas receberam atenção. Sem registro: ${esc(miss.join(', '))}.`);
 if(user)P.push(B.length?`Nos próximos 7 dias ${B.length===1?'vence':'vencem'} ${pl(B.length,'conta','contas')}, somando ${money(r2(B.reduce((s,b)=>s+b.value,0)))}.`:'Nenhuma conta vence nos próximos 7 dias.');
 showDlg(`<div class="letter"><h2>Carta da semana</h2><p class="mut">${short(D[0])} a ${short(D[6])}</p>${P.map(p=>`<p>${p}</p>`).join('')}<button class="pri" data-a="close">Fechar</button></div>`)}
function year(){const y=today().slice(0,4),M=Array.from({length:12},(_,i)=>y+'-'+pad(i+1)),c=m=>[of('task').filter(x=>x.done&&doneDate(x).startsWith(m)).length,of('habit').reduce((s,h)=>s+Object.entries(h.days||{}).filter(([d,v])=>v&&d.startsWith(m)).length,0),steps().filter(s=>s.done&&(s.doneAt||'').startsWith(m)).length,nf(of('water').filter(x=>x.date.startsWith(m)).reduce((s,x)=>s+x.ml,0)/1000,1)];
 showDlg(`<div class="letter"><h2>Ano ${y}</h2><div style="overflow-x:auto"><table><tr><th>Mês</th><th>Tarefas</th><th>Hábitos</th><th>Passos</th><th>Água (L)</th></tr>${M.map(m=>`<tr><td>${label(m+'-01',{month:'short'})}</td>${m<=ym(today())?c(m).map(v=>`<td>${v}</td>`).join(''):'<td>–</td>'.repeat(4)}</tr>`).join('')}</table></div><button class="pri" data-a="close">Fechar</button></div>`)}

/* ---------- semana e mês ---------- */
const H0=6,H1=23,HP=48,mins=t=>+t.slice(0,2)*60+ +t.slice(3);
function weekGrid(){const D=range(monday(sel),7),B=bills(),st=of('task').filter(okArea),now=today();
 const evs=d=>{const E=[...st.filter(x=>x.date===d&&x.time).map(x=>({s:mins(x.time),l:x.dur||60,t:x.title,id:x.id,done:x.done})),...(filter?[]:cal.filter(e=>e.date===d&&e.time).map(e=>({s:mins(e.time),l:e.dur,t:e.title,cal:1})))].sort((a,b)=>a.s-b.s);
  let end=-1,grp=[];const flush=()=>{const n=Math.max(1,...grp.map(e=>e.c+1));grp.forEach(e=>e.n=n);grp=[]};
  for(const e of E){const l=Math.max(e.l,30);if(e.s>=end)flush();const used=grp.filter(g=>g.s+Math.max(g.l,30)>e.s).map(g=>g.c);e.c=0;while(used.includes(e.c))e.c++;grp.push(e);end=Math.max(end,e.s+l)}flush();
  return E.map(e=>{const top=Math.max(0,Math.min((e.s-H0*60)/60*HP,(H1-H0)*HP-24)),h=Math.max(24,Math.min(e.l/60*HP,(H1-H0)*HP-top)-2),p=`style="top:${top}px;height:${h}px;left:${e.c/e.n*100}%;width:${100/e.n}%"`;return e.cal?`<span class="ev cal" ${p}>${esc(e.t)}</span>`:`<div role="button" tabindex="0" class="ev ${e.done?'done':''}" draggable="true" data-edit="${e.id}" ${p}>${esc(e.t)}</div>`}).join('')};
 return`<div class="card" style="padding:10px"><div class="wk" data-scroll><div class="wkin"><span class="corner"></span>${D.map(d=>`<button class="wkh ${d===now?'on':''}" data-day="${d}" aria-label="${label(d,{weekday:'long',day:'numeric',month:'long'})}">${label(d,{weekday:'short'})}<span class="num">${+d.slice(8)}</span></button>`).join('')}
 <span class="hr ad">dia todo</span>${D.map(d=>`<div class="allday" data-drop="${d}">${filter&&filter!=='financas'?'':B.filter(b=>b.date===d).map(b=>`<span class="ev bill" title="${esc(money(b.value))}">${esc(b.name)}</span>`).join('')}${filter?'':cal.filter(e=>e.date===d&&!e.time).map(e=>`<span class="ev cal">${esc(e.title)}</span>`).join('')}${st.filter(x=>x.date===d&&!x.time).map(x=>`<div role="button" tabindex="0" class="ev ${x.done?'done':''}" draggable="true" data-edit="${x.id}">${esc(x.title)}</div>`).join('')}</div>`).join('')}
 <div class="hrs">${Array.from({length:H1-H0},(_,i)=>`<div class="hr" style="height:${HP}px">${H0+i}h</div>`).join('')}</div>${D.map(d=>`<div class="dcol">${Array.from({length:H1-H0},(_,i)=>{const t=pad(H0+i)+':00';return`<button class="slot" tabindex="-1" data-new="${d}" data-t="${t}" data-drop="${d}" aria-label="Marcar ${short(d)} às ${H0+i}h"></button>`}).join('')}${evs(d)}${d===now?nowLine():''}</div>`).join('')}</div></div><p class="mut key"><span><i></i>Tarefa</span><span><i class="cal"></i>Compromisso</span><span><i class="bill"></i>Conta</span><span>Toque em um horário para marcar ou arraste uma tarefa</span></p></div>`}
const nowLine=()=>{const m=mins(clock());return m<H0*60||m>H1*60?'':`<i class="nl" style="top:${(m-H0*60)/60*HP}px"></i>`}
function monthGrid(){const m=ym(sel),f=m+'-01',off=(toD(f).getDay()+6)%7,n=+mkDate(m,31).slice(8),B=bills();
 return`<section class="card"><div class="month">${['Seg','Ter','Qua','Qui','Sex','Sáb','Dom'].map(x=>`<small class="mut">${x}</small>`).join('')}${'<span></span>'.repeat(off)}${range(f,n).map(d=>{const c=of('task').filter(x=>x.date===d&&!x.done&&okArea(x)).length+(filter?0:cal.filter(e=>e.date===d).length+B.filter(b=>b.date===d).length);return`<button data-day="${d}" class="${d===sel?'on':''} ${d===today()?'now':''}" aria-label="${label(d,{day:'numeric',month:'long'})}, ${pl(c,'item','itens')}"><b>${+d.slice(8)}</b><small>${c?'• '+c:''}</small></button>`}).join('')}</div></section>`}
function weekView(){const wk=wmode==='semana',a=monday(sel),b=addDays(a,6),ma=label(a,{month:'long'}).toLowerCase(),mb=label(b,{month:'long'}).toLowerCase();
 return`<div class="wbar"><h2>${wk?`${+a.slice(8)}${ma===mb?'':' de '+ma} a ${+b.slice(8)} de ${mb}`:label(sel,{month:'long',year:'numeric'})}</h2><span class="seg"><button class="${wk?'on':''}" data-wm="semana">Semana</button><button class="${wk?'':'on'}" data-wm="mes">Mês</button></span><span class="pg"><button class="ico" data-go="${wk?-7:'-m'}" aria-label="Anterior">${ic('volta')}</button><button data-a="now">Hoje</button><button class="ico" data-go="${wk?7:'+m'}" aria-label="Próximo">${ic('seta')}</button></span></div>
 <div class="scrollx"><button data-fl="" class="${filter?'':'on'}">Todas</button>${AREAS.map(([k])=>`<button data-fl="${k}" class="${filter===k?'on':''}" aria-pressed="${filter===k}">${ic(k)}${esc(areaName(k))}</button>`).join('')}</div>${wk?(wide.matches?weekGrid():weekList()):`<div class="split">${monthGrid()}${sheet(sel,label(sel,{weekday:'long',day:'numeric',month:'long'}))}</div>`}${calToken||!user?'':'<button data-a="cal">Conectar Google Agenda</button>'}`}

/* ---------- metas e tudo ---------- */
function goalsView(){const G=of('goal');return G.length?`<div class="cols">${G.map(g=>{const S=g.steps||[],n=S.filter(s=>s.done).length,nx=S.find(s=>!s.done)?.id;return card(esc(g.title),`${g.area?esc(areaName(g.area))+', ':''}${S.length?`${n} de ${pl(S.length,'passo','passos')}`:'sem passos ainda'}`,`${S.length?bar(n,S.length):''}<div>${S.map(s=>`<div class="row st ${s.id===nx?'nx':''}"><input type="checkbox" data-step="${s.id}" data-g="${g.id}" ${s.done?'checked':''} aria-label="${esc(s.t)}"><span class="t ${s.done?'done':''}">${esc(s.t)}</span><button class="x" data-sg="rm" data-g="${g.id}" data-s="${s.id}" aria-label="Excluir passo">✕</button></div>`).join('')}</div><form class="add" data-f="step" data-g="${g.id}"><input name="t" placeholder="Adicionar passo" aria-label="Adicionar passo" required><button class="ico" aria-label="Adicionar">${ic('mais')}</button></form>`,`<button class="ico" data-goal="${g.id}" aria-label="Editar meta" title="Editar">${ic('lapis')}</button>`)}).join('')}</div>`:`<section class="card">${empty('Uma meta é algo maior, como trocar de carro ou organizar a cobrança. Divida em passos pequenos e o Planner sugere um por dia.')}<button class="pri" data-a="gnew">Criar a primeira meta</button></section>`}
function allView(){const c=conf(),lk=(a,i,t,s)=>`<button class="lkr" data-a="${a}">${ic(i)}<span>${t}<span class="nt">${s}</span></span>${ic('seta')}</button>`;
 return`<div class="cols"><div><section class="card lst">${lk('plan','semana','Organizar a semana','Ver os próximos dias e distribuir as tarefas')}${lk('letter','carta','Carta da semana','Um resumo dos últimos 7 dias')}${lk('year','ano','Ano mês a mês','Tarefas, hábitos, passos e água')}${lk('late','girar','Trazer atrasadas para hoje','Move as tarefas que ficaram para trás')}</section></div><div>${alertCard()}${diaryCard()}
 ${fold('aj','Nome e metas do dia',`${nf(c.water/1000,1)} L de água, ${nf(c.kcal)} kcal`,cfgForm('dia',`<label>Como quer ser chamado<input name="name" maxlength="30" value="${esc(myName())}"></label><div class="two"><label>Água por dia (ml)<input name="w" type="number" min="250" max="8000" value="${c.water}" required></label><label>Calorias por dia<input name="k" type="number" min="800" max="8000" value="${c.kcal}" required></label></div>${linked()?empty('A meta do Diário do prato vale mais que esta.'):''}`))}
 ${fold('ar','Nomes das áreas',AREAS.map(([k])=>esc(areaName(k))).slice(0,3).join(', ')+'…',cfgForm('areas',`<div class="two">${AREAS.map(([k,n])=>`<label>${n}<input name="a_${k}" maxlength="18" value="${esc(areaName(k))}"></label>`).join('')}</div>`))}
 ${user?fold('ct','Conta',esc(user.email||'Conectado'),`${calToken?'<button data-a="sync">Atualizar Google Agenda</button>':'<button data-a="cal">Conectar Google Agenda</button>'}<button data-a="out">Sair</button>`):card('Conta','','<button class="pri" data-a="in">Entrar com Google</button>')}</div></div>`}

/* ---------- desenho ---------- */
const myName=()=>conf().name||(user?.displayName||'').split(' ')[0]||'';
const hello=()=>{const h=new Date().getHours();return(h<5?'Boa noite':h<12?'Bom dia':h<18?'Boa tarde':'Boa noite')+(myName()?', '+esc(myName()):'')};
const plus=(attr,l)=>`<button class="ico" ${attr} aria-label="${l}" title="${l}">${ic('mais')}</button>`;
const opened={};
const fold=(k,title,sub,body)=>`<details class="card fold" data-fold="${k}" ${opened[k]?'open':''}><summary><span><span class="h">${title}</span>${sub?`<span class="mut">${sub}</span>`:''}</span>${ic('seta')}</summary><div>${body}</div></details>`;
function dayItems(d){const now=today();
 return[...(filter&&filter!=='financas'?[]:bills().filter(b=>b.date===d||(d===now&&b.date<d)).map(b=>({k:'bill',time:'',title:b.name,note:b.date<d?'venceu '+short(b.date):'',value:money(b.value)}))),
  ...tasks(d).filter(okArea).map(x=>({k:'task',time:x.date<d?'':x.time||'',title:x.title,x,late:x.date<d,note:x.date<d?'de '+short(x.date):''})),
  ...(filter?[]:cal.filter(e=>e.date===d).map(e=>({k:'cal',time:e.time,title:e.title,note:e.time&&e.dur!==60?durTxt(e.dur):''})))]}
const durTxt=m=>m<60?m+' min':nf(m/60,1)+' h';
const itemRow=i=>{const t=`<span class="tt ${i.x?.done?'done':''}">${esc(i.title)}</span>${i.note?`<span class="nt ${i.late?'late':''}">${i.note}</span>`:''}`;
 return`<div class="it ${i.k}"><time>${i.time}</time>${i.k==='task'?`<input type="checkbox" data-done="${i.x.id}" ${i.x.done?'checked':''} aria-label="Concluir ${esc(i.title)}"><button class="tx" data-edit="${i.x.id}">${t}</button>`:`<span class="mk">${ic(i.k==='bill'?'financas':'semana')}</span><span class="tx">${t}</span>`}${i.value?`<b>${i.value}</b>`:i.x?.area?`<span class="ar" title="${esc(areaName(i.x.area))}">${ic(i.x.area)}</span>`:'<span></span>'}</div>`};
function sheet(d,title){const L=dayItems(d),T=L.filter(i=>i.k==='task'),n=T.filter(i=>i.x.done).length,timed=L.filter(i=>i.time).sort((a,b)=>a.time<b.time?-1:1),free=L.filter(i=>!i.time),c=clock();
 const first=free.filter(i=>i.k!=='task'||i.late),rest=free.filter(i=>i.k==='task'&&!i.late);
 let now=d===today()&&timed.length?`<div class="nowl"><time>${c}</time><i></i></div>`:'',body='';
 for(const i of timed){if(now&&i.time>c){body+=now;now=''}body+=itemRow(i)}body+=now;
 return`<section class="sheet"><div class="hd"><div><h2>${title}</h2><p class="sm">${T.length?`${n} de ${pl(T.length,'tarefa feita','tarefas feitas')}`:L.length?pl(L.length,'item','itens'):'Dia livre'}</p></div>${plus(`data-new="${d}"`,'Nova tarefa')}</div>${T.length?`<div class="prog"><i style="width:${n/T.length*100}%"></i></div>`:''}
 ${first.map(itemRow).join('')}${body}${rest.length?`${first.length||timed.length?'<h3 class="sep">Sem horário</h3>':''}${rest.map(itemRow).join('')}`:''}${L.length?'':`<p class="sm free">Nada marcado. Anote no campo acima ou toque em +.<br>${phrase(d)}</p>`}</section>`}
const clock=()=>{const d=new Date();return pad(d.getHours())+':'+pad(d.getMinutes())};
function strip(){const a=monday(sel);return`<div class="strip"><button class="ico sm" data-go="-7" aria-label="Semana anterior">${ic('volta')}</button>${range(a,7).map(d=>{const n=count(d);return`<button data-day="${d}" class="${d===sel?'on':''} ${d===today()?'now':''}" aria-label="${label(d,{weekday:'long',day:'numeric',month:'long'})}, ${pl(n,'item','itens')}" ${d===sel?'aria-current="date"':''}><small>${label(d,{weekday:'short'})}</small><b>${+d.slice(8)}</b><i class="${n?'has':''}"></i></button>`}).join('')}<button class="ico sm" data-go="7" aria-label="Próxima semana">${ic('seta')}</button></div>`}
const count=d=>of('task').filter(x=>x.date===d&&!x.done&&okArea(x)).length+(filter?0:cal.filter(e=>e.date===d).length+bills().filter(b=>b.date===d).length);
let allBills=false;
function metrics(){const d=today(),c=conf(),H=of('habit'),n=H.filter(h=>h.days?.[d]).length,max=food(d)?.goal||c.kcal,e=energy(d),m=(r,v,l,s)=>`<button data-view="hoje" aria-label="${l}: ${v} ${s}"><span class="rg">${r}<b class="num">${v}</b></span><span>${l}</span><small>${s}</small></button>`;
 return`<section class="card mts">${m(ring(water(d),c.water,'var(--sky)',76),nf(water(d)/1000,1),'Água',`de ${nf(c.water/1000,1)} L`)}${m(ring(kcal(d),max,'var(--sky)',76),nf(kcal(d)),'Calorias','de '+nf(max))}${m(ring(n,H.length,'var(--sky)',76),n+'/'+H.length,'Hábitos','hoje')}${m(ring(e||0,100,'var(--sky)',76),e===undefined?'–':e+'%','Energia',e===undefined?'registrar':'hoje')}</section>`}
function weekList(){const D=range(monday(sel),7),t=today();return`<div class="wl">${D.map(d=>{const L=dayItems(d).sort((a,b)=>a.time<b.time?-1:1);return`<section class="${d===t?'hj':''} ${d<t?'past':''}"><button class="dt" data-day="${d}" data-open="1" aria-label="Abrir ${label(d,{weekday:'long',day:'numeric',month:'long'})}"><small>${label(d,{weekday:'short'})}</small><b class="num">${+d.slice(8)}</b></button><div>${L.map(itemRow).join('')||'<p class="mut free">Livre</p>'}</div>${plus(`data-new="${d}"`,'Nova tarefa em '+short(d))}</section>`}).join('')}</div>`}
const wide=matchMedia('(min-width:760px)');
const cfgForm=(p,b)=>`<form data-f="config" data-p="${p}" class="fm">${b}<button class="pri">Salvar</button></form>`;
function goalForm(g){showDlg(`<form data-f="goal" data-id="${g?.id||''}"><h2>${g?'Editar meta':'Nova meta'}</h2><label>O que você quer alcançar?<input name="t" value="${esc(g?.title||'')}" required ${g?'':'autofocus'}></label>${areaSel(g?.area||'')}${g?'':'<label>Primeiro passo<input name="s" placeholder="Algo que caiba em um dia"></label>'}<button class="pri">${g?'Salvar':'Criar meta'}</button><div class="two"><button type="button" data-a="close">Cancelar</button>${g?`<button type="button" data-del="${g.id}">Excluir</button>`:''}</div></form>`)}
function habitForm(h){showDlg(`<form data-f="habit" data-id="${h?.id||''}"><h2>${h?'Editar hábito':'Novo hábito'}</h2><label>Hábito<input name="t" value="${esc(h?.title||'')}" required ${h?'':'autofocus'}></label><label>Quantas vezes por semana<select name="g">${[7,6,5,4,3,2,1].map(i=>`<option value="${i}" ${i===(h?.goal||7)?'selected':''}>${i===7?'Todos os dias':pl(i,'vez','vezes')}</option>`).join('')}</select></label>${areaSel(h?.area||'')}<button class="pri">${h?'Salvar':'Criar hábito'}</button><div class="two"><button type="button" data-a="close">Cancelar</button>${h?`<button type="button" data-del="${h.id}">Excluir</button>`:''}</div></form>`)}
const V={
 inicio:()=>head2(hello(),label(today(),{weekday:'long',day:'numeric',month:'long'}))+capture()+`<div class="lead"><div>${sheet(today(),'Hoje')}${suggestions()}</div><div>${metrics()}${billsCard()}</div></div><h2 class="sec">Seu ritmo</h2><div class="cols">${habitBars()}${curves()}${areasCard()}${yearDots()}${numbers()}</div>`,
 hoje:()=>head2(sel===today()?'Hoje':label(sel,{weekday:'long'}),label(sel,sel===today()?{weekday:'long',day:'numeric',month:'long'}:{day:'numeric',month:'long',year:'numeric'}),sel===today()?'':'<button data-a="now">Ir para hoje</button>')+strip()+capture()+`<div class="lead"><div>${sheet(sel,sel===today()?'Seu dia':'O que tem no dia')}${agendaCard(sel)}</div><div>${energyCard()}${habitsCard(sel)}${foodCards(sel)}</div></div>`,
 semana:()=>head2('Semana')+capture()+weekView(),
 metas:()=>head2('Metas','Grandes planos em passos pequenos',of('goal').length?`<button class="pri" data-a="gnew">Nova meta</button>`:'')+goalsView(),
 tudo:()=>head2('Tudo')+allView()};
function render(){
 if(CAP)queueMicrotask(alerts);
 const f=document.activeElement?.closest?.('#app form');if(f&&render.bg&&[...f.querySelectorAll('input')].some(i=>i.value!==i.defaultValue))return;
 const o=$('[data-scroll]'),pos=o&&[o.scrollLeft,o.scrollTop];
 const all=filter;if(view!=='semana')filter='';$('#app').innerHTML=V[view]();filter=all;
 const n=$('[data-scroll]');if(n){if(pos)[n.scrollLeft,n.scrollTop]=pos;else{n.scrollTop=Math.max(0,(Math.min(8,new Date().getHours()-1)-H0)*HP);n.scrollLeft=n.scrollWidth>n.clientWidth?((toD(sel).getDay()+6)%7)*88:0}}
 $('#nav').innerHTML=[['inicio','Início'],['hoje','Hoje'],['semana','Semana'],['metas','Metas'],['tudo','Tudo']].map(([k,t])=>`<button data-view="${k}" class="${view===k?'cur':''}"  ${view===k?'aria-current="page"':''}><span>${ic(k)}</span>${t}</button>`).join('')}
const later=()=>{if(CAP)alerts();render.bg=true;render();render.bg=false};
function showDlg(h){const d=$('#dlg');d.innerHTML=h;if(!d.open)d.showModal()}
function taskForm(x){showDlg(`<form data-f="task" data-id="${x.id||''}"><h2>${x.id?'Editar tarefa':'Nova tarefa'}</h2><label>O quê<input name="t" value="${esc(x.title||'')}" required ${x.id?'':'autofocus'}></label><label>Dia<input name="d" type="date" value="${x.date}" required></label><div class="two"><label>Horário<input name="h" type="time" value="${x.time||''}"></label><label>Duração<select name="u">${[...new Set([15,30,45,60,90,120,180,240,x.dur||60])].sort((a,b)=>a-b).map(m=>`<option value="${m}" ${m===(x.dur||60)?'selected':''}>${m<60?m+' min':nf(m/60,1)+' h'}</option>`).join('')}</select></label></div>${areaSel(x.area||'')}<button class="pri">Salvar</button><div class="two"><button type="button" data-a="close">Cancelar</button>${x.id?`<button type="button" data-del="${x.id}">Excluir</button>`:''}</div></form>`)}
const setStep=(gid,sid,done)=>{const g=items[gid];if(!g)return;put({...g,steps:(g.steps||[]).map(s=>s.id===sid?{...s,done,doneAt:done?today():''}:s)})};
function setDone(id,done){const x=items[id];put({...x,done,doneAt:done?today():''});if(x.stepId)setStep(x.goalId,x.stepId,done)}
const newHabit=(t,g,area)=>({id:uid(),type:'habit',title:t,goal:g,days:{},area:area||''});
function organize(text){const r=parseNote(text);const say=(x,t)=>{put(x);toast(t,()=>{del(x.id);$('#toast').hidden=true})};
 if(r.type==='water'){if(linked())return toast('A água vem do Diário do prato. Marque por lá.');const d=view==='hoje'?sel:today(),o=water(d),x={id:'water-'+d,type:'water',date:d,ml:o+r.ml};put(x);return toast(`Água: + ${nf(r.ml)} ml`,()=>put({...x,ml:o}))}
 if(!r.title)return toast('Escreva também o que é para fazer.');
 if(r.type==='meal')return toast('As refeições vêm do Diário do prato.');
 if(r.type==='habit')return say(newHabit(r.title,r.goal,r.area),`Hábito: ${r.title}, ${r.goal}x por semana`);
 if(r.type==='goal')return say({id:uid(),type:'goal',title:r.title,area:r.area,steps:[]},`Meta criada: ${r.title}`);
 const date=r.noDate&&view!=='inicio'?sel:r.date;
 say({id:uid(),type:'task',date,time:r.time,dur:r.dur,title:r.title,area:r.area,done:false},`${r.title}: ${label(date,{weekday:'long'}).toLowerCase()}, ${short(date)}${r.time?' às '+r.time:''}${r.area?' · '+areaName(r.area):''}`)}

document.addEventListener('click',e=>{const b=e.target.closest('button,[role=button]');if(!b)return;const d=b.dataset;
 if(d.view){view=d.view;if(view==='hoje')sel=today();render();scrollTo(0,0)}
 else if(d.day){sel=d.day;if(d.open){view='hoje';scrollTo(0,0)}render()}
 else if(d.go){sel=d.go==='-m'||d.go==='+m'?addM(ym(sel),d.go==='-m'?-1:1)+'-01':addDays(sel,+d.go);render()}
 else if(d.wm){wmode=d.wm;render()}
 else if(d.fl!==undefined){filter=filter===d.fl?'':d.fl;render()}
 else if(d.edit)taskForm(items[d.edit]);
 else if(d.hab)habitForm(items[d.hab]);
 else if(d.goal)goalForm(items[d.goal]);
 else if(d.new)taskForm({date:d.new,time:d.t||'',area:view==='semana'?filter:''});
 else if(d.del){$('#dlg').close();del(d.del)}
 else if(d.care){const id='care-'+today(),x=items[id]||{id,type:'care',date:today(),areas:{}};put({...x,areas:{...x.areas,[d.care]:!x.areas[d.care]}})}
 else if(d.sg){const g=items[d.g];if(!g)return;const s=(g.steps||[]).find(x=>x.id===d.s);
  if(d.sg==='next'){skip[g.id]=(skip[g.id]||0)+1;render()}
  if(d.sg==='ok')setStep(g.id,s.id,true);
  if(d.sg==='rm')put({...g,steps:g.steps.filter(x=>x.id!==s.id)});
  if(d.sg==='do'){put({id:uid(),type:'task',date:today(),time:'',dur:60,title:s.t,area:g.area||'',done:false,goalId:g.id,stepId:s.id});toast('Entrou nas tarefas de hoje.')}}
 else switch(d.a){
  case'now':sel=today();render();break;
  case'plan':view='semana';wmode='semana';if(toD(today()).getDay()===0)sel=addDays(today(),1);else sel=today();render();scrollTo(0,0);break;
  case'w+':case'w-':put({id:'water-'+sel,type:'water',date:sel,ml:Math.max(0,water(sel)+(d.a==='w+'?250:-250))});break;
  case'undo':{const u=undoFn;undoFn=null;$('#toast').hidden=true;u&&u();break}
  case'close':$('#dlg').close();break;
  case'letter':letter();break;case'gnew':goalForm();break;case'hnew':habitForm();break;case'bills':allBills=!allBills;render();break;case'year':year();break;
  case'late':{const L=of('task').filter(x=>!x.done&&x.date<today());L.forEach(x=>put({...x,date:today()},true));render();toast(L.length?pl(L.length,'tarefa veio','tarefas vieram')+' para hoje.':'Nenhuma tarefa atrasada.',L.length?()=>{L.forEach(x=>put(x,true));render()}:null);break}
  case'in':signIn().catch(x=>{msg='Não foi possível entrar: '+x.message;render()});break;
  case'out':calToken=null;ses('');cal=[];store('planner.agenda','[]');store('planner.cal.on','');FA?.signOut().catch(()=>{});firebase.auth().signOut();break;
  case'cal':connectCal();break;case'dpair':pairDiary();break;case'dcopy':navigator.clipboard.writeText(items.diary.code).then(()=>toast('Código copiado.')).catch(()=>toast('Não consegui copiar. Selecione o código e copie.'));break;case'sync':syncCal();break;case'aperm':askAlerts()}});
document.addEventListener('keydown',e=>{if((e.key==='Enter'||e.key===' ')&&e.target.matches?.('[role=button]')){e.preventDefault();e.target.click()}});
document.addEventListener('input',e=>{if('energy'in e.target.dataset){const v=e.target.value;e.target.style.setProperty('--v',v+'%');$('#ev').textContent=v+'%';$('#et').textContent=eText(+v)}});
document.addEventListener('change',e=>{const d=e.target.dataset,on=e.target.checked;
 if('diary'in d&&e.target.files[0]){importDiary(e.target.files[0]);return}
 if('energy'in d)put({id:'energy-'+sel,type:'energy',date:sel,v:+e.target.value});
 if(d.done)setDone(d.done,on);
 if(d.step)setStep(d.g,d.step,on);
 if(d.habit){const h=items[d.habit];put({...h,days:{...h.days,[sel]:on}})}});
document.addEventListener('submit',e=>{e.preventDefault();const f=e.target.dataset.f,v=Object.fromEntries(new FormData(e.target)),t=(v.t||'').trim();document.activeElement.blur();
 if(f==='cap'&&t)organize(t);
 if(f==='task'&&t){const o=items[e.target.dataset.id];$('#dlg').close();put({...(o||{id:uid(),type:'task',done:false}),title:t,date:v.d,time:v.h||'',dur:+v.u,area:v.area})}
 if(f==='habit'&&t){const h=items[e.target.dataset.id];$('#dlg').close();put(h?{...h,title:t,goal:+v.g,area:v.area}:newHabit(t,+v.g,v.area||guessArea(t)))}
 if(f==='goal'&&t){const g=items[e.target.dataset.id];$('#dlg').close();if(g)put({...g,title:t,area:v.area});else put({id:uid(),type:'goal',title:t,area:v.area,steps:(v.s||'').trim()?[{id:uid(),t:v.s.trim(),done:false,doneAt:''}]:[]})}
 if(f==='step'&&t){const g=items[e.target.dataset.g];put({...g,steps:[...(g.steps||[]),{id:uid(),t,done:false,doneAt:''}]})}
 if(f==='avisos'){AV={on:!!v.on,dias:+v.dias,hora:v.hora||'08:00',resumo:v.resumo||'',antes:+v.antes};store('planner.avisos',JSON.stringify(AV));alSig='';toast('Avisos atualizados.');if(AV.on&&perm!=='granted')askAlerts();else alerts()}
 if(f==='config'){const c={...conf(),names:{...conf().names}};if(e.target.dataset.p==='dia'){c.water=+v.w;c.kcal=+v.k;c.name=(v.name||'').trim()}else for(const[k,n]of AREAS)c.names[k]=(v['a_'+k]||'').trim()||n;put(c);toast('Ajustes salvos.')}});
/* arrastar tarefas na semana */
document.addEventListener('dragstart',e=>{const b=e.target.closest?.('[data-edit]');if(b)e.dataTransfer.setData('text/plain',b.dataset.edit)});
const drop=e=>document.elementsFromPoint(e.clientX,e.clientY).find(n=>n.dataset?.drop);
document.addEventListener('dragover',e=>{const z=drop(e);document.querySelectorAll('.over').forEach(n=>n!==z&&n.classList.remove('over'));if(z){e.preventDefault();z.classList.add('over')}});
document.addEventListener('drop',e=>{const z=drop(e),x=items[e.dataTransfer.getData('text/plain')];if(!z||!x)return;e.preventDefault();put({...x,date:z.dataset.drop,time:z.dataset.t||''});toast('Tarefa movida.',()=>put(x))});
/* dica ao passar ou tocar nos gráficos */
const tip=e=>{const t=e.target.closest?.('[data-tip]'),p=$('#tip');p.hidden=!t;if(t){p.textContent=t.dataset.tip;p.style.left=Math.min(e.clientX+10,innerWidth-225)+'px';p.style.top=Math.max(8,e.clientY-46)+'px'}};
document.addEventListener('pointermove',tip);document.addEventListener('pointerdown',tip);
document.addEventListener('toggle',e=>{const k=e.target.dataset?.fold;if(k)opened[k]=e.target.open},true);wide.addEventListener('change',()=>later());setInterval(()=>{if(!document.hidden&&!$('#dlg').open&&(view==='inicio'||view==='hoje'))later()},6e4);
let lastDay=today(),lastSync=0;const auto=()=>{if(calToken&&!document.hidden&&Date.now()-lastSync>6e4){lastSync=Date.now();syncCal()}};setInterval(auto,3e5);document.addEventListener('visibilitychange',()=>{auto();if(!document.hidden&&today()!==lastDay){if(sel===lastDay)sel=today();lastDay=today();later()}});

async function signIn(){if(!FA)return firebase.auth().signInWithPopup(new firebase.auth.GoogleAuthProvider());
 const t=(await FA.signInWithGoogle({skipNativeAuth:true}))?.credential?.idToken;if(!t)throw new Error('login cancelado');return firebase.auth().signInWithCredential(firebase.auth.GoogleAuthProvider.credential(t))}

/* ---------- avisos no celular ---------- */
let AV={on:true,dias:1,hora:'08:00',resumo:'07:30',antes:15};try{AV={...AV,...JSON.parse(store('planner.avisos'))}}catch(e){}
let ready={},alT,alBusy=false,alSig='',perm='';
function alertList(now=new Date()){if(!AV.on)return[];const at=(d,t)=>new Date(d+'T'+t+':00'),L=[],t0=today(),B=bills();
 const push=(w,title,body)=>{if(w>now)L.push({at:w,title,body})};
 for(const b of B){if(b.date<t0)continue;if(AV.dias)push(at(addDays(b.date,-AV.dias),AV.hora),`${b.name} vence ${AV.dias===1?'amanhã':'em '+AV.dias+' dias'}`,`${money(b.value)}, no dia ${short(b.date)}`);push(at(b.date,AV.hora),b.name+' vence hoje',money(b.value))}
 for(const x of of('task'))if(!x.done&&x.time)push(new Date(at(x.date,x.time)-AV.antes*6e4),x.title,AV.antes?`Às ${x.time}`:'Agora');
 if(AV.resumo)for(const d of range(t0,14)){const b=B.filter(x=>x.date===d),t=of('task').filter(x=>!x.done&&(x.date===d||(d===t0&&x.date<d))),c=cal.filter(e=>e.date===d).sort((a,b)=>a.time<b.time?-1:1);if(!b.length&&!t.length&&!c.length)continue;
  const P=[];if(b.length)P.push(`${pl(b.length,'conta','contas')} (${money(r2(b.reduce((s,x)=>s+x.value,0)))})`);if(t.length)P.push(pl(t.length,'tarefa','tarefas'));if(c.length)P.push(pl(c.length,'compromisso','compromissos'));
  push(at(d,AV.resumo),'Seu dia',P.join(', ')+'. '+[...c.map(x=>(x.time?x.time+' ':'')+x.title),...t.map(x=>x.title)].slice(0,3).join('; '))}
 return L.sort((a,b)=>a.at-b.at).slice(0,60)}
function alerts(){if(!LN||!(ready.out||(ready.items&&ready.tx&&ready.cards)))return;clearTimeout(alT);alT=setTimeout(async()=>{if(alBusy)return alerts();alBusy=true;try{
 const L=alertList(),sig=JSON.stringify(L);if(sig===alSig)return;
 const p=await LN.checkPermissions();perm=p.display;if(perm!=='granted')return;
 const old=(await LN.getPending()).notifications||[];if(old.length)await LN.cancel({notifications:old.map(n=>({id:n.id}))});
 await LN.createChannel({id:'planner',name:'Avisos do Planner',importance:4,visibility:0});
 if(L.length)await LN.schedule({notifications:L.map((n,i)=>({id:i+1,title:n.title,body:n.body,channelId:'planner',schedule:{at:n.at,allowWhileIdle:true}}))});
 alSig=sig}catch(e){console.error(e)}finally{alBusy=false}},1500)}
async function askAlerts(){if(!LN)return;perm=(await LN.requestPermissions()).display;alSig='';alerts();render()}
const alertCard=()=>{if(!LN)return'';const op=(v,L)=>L.map(([k,n])=>`<option value="${k}" ${String(k)===String(v)?'selected':''}>${n}</option>`).join('');return fold('av','Avisos no celular',AV.on?(perm&&perm!=='granted'?'Bloqueados no Android':`Resumo às ${AV.resumo||'–'}, contas às ${AV.hora}`):'Desligados',`${AV.on&&perm&&perm!=='granted'?'<p>Os avisos estão bloqueados.</p><button class="pri" data-a="aperm">Permitir avisos</button>':''}<form data-f="avisos" style="display:grid;gap:12px"><div class="row"><input type="checkbox" name="on" id="avon" ${AV.on?'checked':''}><label for="avon" class="t" style="font-size:16px;color:var(--ink)">Receber avisos</label></div><div class="two"><label>Resumo da manhã<input type="time" name="resumo" value="${AV.resumo}"></label><label>Hora das contas<input type="time" name="hora" value="${AV.hora}" required></label><label>Avisar contas<select name="dias">${op(AV.dias,[[0,'Só no dia'],[1,'1 dia antes'],[2,'2 dias antes'],[3,'3 dias antes'],[5,'5 dias antes']])}</select></label><label>Avisar tarefas<select name="antes">${op(AV.antes,[[0,'Na hora'],[5,'5 min antes'],[15,'15 min antes'],[30,'30 min antes'],[60,'1 h antes']])}</select></label></div><button class="pri">Salvar avisos</button></form>`)};
if(LN){LN.checkPermissions().then(p=>{perm=p.display;if(perm.startsWith('prompt')&&!store('planner.asked')){store('planner.asked','1');askAlerts()}else if(view==='tudo')later()}).catch(()=>{});LN.addListener('localNotificationActionPerformed',()=>{view='hoje';sel=today();render();scrollTo(0,0)})}
APP?.addListener('backButton',()=>{const d=$('#dlg');if(d.open)d.close();else if(view!=='inicio'){view='inicio';render();scrollTo(0,0)}else APP.exitApp()});

let stop=[],GA_busy=false;
if(window.firebase&&window.FIREBASE_CONFIG){firebase.initializeApp(window.FIREBASE_CONFIG);db=firebase.firestore();db.enablePersistence({synchronizeTabs:true}).catch(()=>{});
 firebase.auth().onAuthStateChanged(u=>{stop.forEach(f=>f());stop=[];dStop?.();dStop=null;dCode='';user=u;finOk={};ready={out:!u};
  if(u){/* o que foi anotado antes de entrar sobe para a conta */
   let mine=store(OWN)===''?{...items}:null;
   stop.push(col('planner').onSnapshot(s=>{items={};s.forEach(d=>items[d.id]=d.data());if(!s.metadata.fromCache||s.size)ready.items=true;
    if(mine&&!s.metadata.fromCache){const m=mine;mine=null;for(const id in m)if(!items[id])put(m[id],true)}
    if(mine)items={...mine,...items};else store(OWN,u.uid);local();watchDiary();later()},fail));
   for(const c of['tx','cards'])stop.push(col(c).onSnapshot(s=>{fin[c]=s.docs.map(d=>d.data());if(!s.metadata.fromCache||s.size)ready[c]=true;if(!s.metadata.fromCache)finOk[c]=true;later();if(!calToken&&finOk.tx&&finOk.cards){if(GA){if(store('planner.cal.on')&&!GA_busy){GA_busy=true;calAccess().then(ok=>ok&&syncCal()).finally(()=>GA_busy=false)}}else if(ses()){calToken=ses();syncCal()}}},fail))}
  else{calToken=null;fin={tx:[],cards:[]};if(store(OWN)){items={};local();try{localStorage.removeItem(OWN)}catch(e){}}}
  render()})}
render();
