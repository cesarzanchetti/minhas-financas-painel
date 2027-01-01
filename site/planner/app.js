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
const KEY='planner.v1';
let items={},fin={tx:[],cards:[]},user=null,db=null,view='hoje',sel=today(),cal=[],calToken=null,msg='';
try{items=JSON.parse(localStorage.getItem(KEY))||{}}catch(e){}
const local=()=>{try{localStorage.setItem(KEY,JSON.stringify(items))}catch(e){}};
const col=n=>db.collection('users').doc(user.uid).collection(n);
const fail=e=>{msg=/permission/i.test(e?.message||'')?'O banco recusou o acesso. Falta liberar o Planner nas regras do Firebase.':'Falha ao sincronizar: '+e.message;render()};
function put(x){items[x.id]=x;local();if(user)col('planner').doc(x.id).set(x).catch(fail);pushCal(x);render()}
function del(id){const x=items[id];delete items[id];local();if(user)col('planner').doc(id).delete().catch(fail);if(x&&calToken&&x.type==='task')api('/'+calId(x.id),{method:'DELETE'}).catch(()=>{});render()}
const of=type=>Object.values(items).filter(x=>x.type===type);
const conf=()=>items.config||{id:'config',type:'config',water:2500,kcal:2000};
const water=d=>items['water-'+d]?.ml||0;
const meals=d=>of('meal').filter(m=>m.date===d);
const kcal=d=>meals(d).reduce((s,m)=>s+m.kcal,0);
const tasks=d=>of('task').filter(x=>x.date===d||(d===today()&&x.date<d&&!x.done)).sort((a,b)=>(a.time||'99').localeCompare(b.time||'99'));

/* ---------- Google Agenda (ponte com o Claude Duet) ---------- */
const API='https://www.googleapis.com/calendar/v3/calendars/primary/events';
async function api(path,opt={}){const r=await fetch(API+path,{...opt,headers:{Authorization:'Bearer '+calToken,'Content-Type':'application/json'}});
 if(r.status===401){calToken=null;throw new Error('Conexão com a Agenda expirou. Conecte de novo.')}
 if(!r.ok&&![404,409,410].includes(r.status)){const j=await r.json().catch(()=>({}));throw new Error(j.error?.message||'erro '+r.status)}
 return r.status===204?{}:{status:r.status,...await r.json().catch(()=>({}))}}
/* id fixo evita evento duplicado: a Agenda aceita apenas 0-9 e a-v */
const calId=s=>'pl'+[...s].map(c=>c.charCodeAt(0).toString(16)).join('');
async function upsert(id,ev){const body=JSON.stringify({id:calId(id),status:'confirmed',...ev});
 const r=await api('/'+calId(id),{method:'PUT',body});if(r.status===404)await api('',{method:'POST',body})}
const when=(date,time)=>{if(!time)return{start:{date},end:{date:addDays(date,1)}};const a=new Date(date+'T'+time+':00'),b=new Date(a.getTime()+30*60000);return{start:{dateTime:a.toISOString()},end:{dateTime:b.toISOString()}}};
const pushCal=x=>{if(calToken&&x.type==='task')upsert(x.id,{summary:(x.done?'Feito: ':'Tarefa: ')+x.title,...when(x.date,x.time)}).catch(calFail)};
const calFail=e=>{msg='Google Agenda: '+e.message;render()};
async function syncCal(){if(!calToken)return;try{
 for(const b of billsFrom(fin.tx,fin.cards,today()))await upsert('bill'+b.id,{summary:'Vence: '+b.name+' ('+money(b.value)+')',...when(b.date)});
 for(const x of of('task').filter(x=>x.date>=today()))await upsert(x.id,{summary:(x.done?'Feito: ':'Tarefa: ')+x.title,...when(x.date,x.time)});
 const q=new URLSearchParams({timeMin:toD(addDays(today(),-7)).toISOString(),timeMax:toD(addDays(today(),45)).toISOString(),singleEvents:'true',orderBy:'startTime',maxResults:'500'});
 const r=await api('?'+q);
 cal=(r.items||[]).filter(e=>!String(e.id).startsWith('pl')).map(e=>{const s=e.start.dateTime?new Date(e.start.dateTime):null;return{date:s?iso(s):e.start.date,time:s?pad(s.getHours())+':'+pad(s.getMinutes()):'',title:e.summary||'Compromisso'}});
 msg='';render()}catch(e){calFail(e)}}
async function connectCal(){const p=new firebase.auth.GoogleAuthProvider();p.addScope('https://www.googleapis.com/auth/calendar.events');
 try{const r=await firebase.auth().signInWithPopup(p);calToken=r.credential.accessToken;await syncCal()}catch(e){calFail(e)}}

/* ---------- telas ---------- */
const bar=(v,max)=>`<div class="bar"><i style="width:${Math.min(100,max?v/max*100:0)}%"></i></div>`;
const card=(title,body,cls='')=>`<section class="card ${cls}"><h2>${title}</h2>${body}</section>`;
const empty=t=>`<div class="mut">${t}</div>`;
const add=(f,ph,extra='',type='text')=>`<form class="add" data-f="${f}"><input name="t" type="${type}" placeholder="${ph}" aria-label="${ph}" required>${extra}<button class="pri" aria-label="Adicionar">+</button></form>`;
function billsCard(){if(!user)return card('Contas a vencer',empty('Entre com o mesmo Google do Minhas finanças para ver as contas.'),'warn');
 const t=today(),L=billsFrom(fin.tx,fin.cards,t).filter(b=>b.date<=addDays(t,7));
 return card('Contas a vencer',L.map(b=>`<div class="row"><span>${esc(b.name)} · ${b.date<t?'venceu '+short(b.date):b.date===t?'hoje':short(b.date)}</span><b>${money(b.value)}</b></div>`).join('')||empty('Nada vencendo nos próximos 7 dias.'),'warn')}
const tasksCard=d=>card('Tarefas do dia',tasks(d).map(x=>`<div class="row"><input type="checkbox" data-done="${x.id}" ${x.done?'checked':''} aria-label="Concluir"><span class="${x.done?'done':''}">${x.time?x.time+' · ':''}${esc(x.title)}${x.date<d?' (atrasada)':''}</span><button class="x" data-del="${x.id}" aria-label="Excluir">✕</button></div>`).join('')+add('task','Nova tarefa','<input name="h" type="time" aria-label="Horário">'));
const agendaCard=d=>card('Agenda',cal.filter(e=>e.date===d).map(e=>`<div class="row"><span><b>${e.time||'Dia todo'}</b> · ${esc(e.title)}</span></div>`).join('')+(calToken?(cal.some(e=>e.date===d)?'':empty('Sem compromissos.'))+'<button data-a="sync">Atualizar</button>':user?'<button data-a="cal">Conectar Google Agenda</button>':empty('Entre para conectar a Google Agenda.')));
function foodCards(d){const c=conf();return`<div class="two">
 <section class="card"><span class="mut">Água</span><div class="big">${(water(d)/1000).toLocaleString('pt-BR')} <small>de ${(c.water/1000).toLocaleString('pt-BR')} L</small></div>${bar(water(d),c.water)}<button class="pri" data-a="w+">+ 250 ml</button><button data-a="w-" aria-label="Tirar 250 ml">− 250 ml</button></section>
 <section class="card"><span class="mut">Calorias</span><div class="big">${kcal(d).toLocaleString('pt-BR')} <small>de ${c.kcal}</small></div>${bar(kcal(d),c.kcal)}<form data-f="meal" style="display:grid;gap:8px"><input name="t" placeholder="Refeição" aria-label="Refeição" required><input name="k" type="number" min="1" max="5000" placeholder="kcal" aria-label="Calorias" required><button>+ Refeição</button></form></section></div>
 ${meals(d).length?card('Refeições',meals(d).map(m=>`<div class="row"><span>${esc(m.title)}</span><span style="flex:none">${m.kcal} kcal</span><button class="x" data-del="${m.id}" aria-label="Excluir">✕</button></div>`).join('')):''}`}
function habitsCard(d){const L=of('habit');return card('Metas e hábitos',L.map(h=>{const n=[0,1,2,3,4,5,6].filter(i=>h.days[addDays(d,-i)]).length;return`<div class="row"><input type="checkbox" data-habit="${h.id}" ${h.days[d]?'checked':''} aria-label="Feito no dia"><span>${esc(h.title)}</span><span style="flex:none" class="mut">${n} de ${h.goal} na semana</span><button class="x" data-del="${h.id}" aria-label="Excluir">✕</button></div>${bar(n,h.goal)}`}).join('')+add('habit','Novo hábito','<input name="g" type="number" min="1" max="7" value="7" style="width:70px;flex:none" aria-label="Vezes por semana">'))}
const label=(d,o)=>{const s=toD(d).toLocaleDateString('pt-BR',o);return s[0].toUpperCase()+s.slice(1)};
const count=d=>of('task').filter(x=>x.date===d&&!x.done).length+cal.filter(e=>e.date===d).length+billsFrom(fin.tx,fin.cards,today()).filter(b=>b.date===d).length;
function dayBtn(d,extra){const n=count(d);return`<button data-day="${d}" class="${d===sel?'on':''}" aria-label="${label(d,{day:'numeric',month:'long'})}, ${n} itens">${extra}<b>${+d.slice(8)}</b><small>${n?'• '+n:''}</small></button>`}
const dayView=d=>`<div class="cols"><div>${billsCard()}${foodCards(d)}</div><div>${tasksCard(d)}${agendaCard(d)}</div><div>${habitsCard(d)}</div></div>`;
const V={
 hoje:()=>dayView(sel),
 semana:()=>`<div class="days">${[0,1,2,3,4,5,6].map(i=>{const d=addDays(sel,i-((toD(sel).getDay()+6)%7));return dayBtn(d,'<small>'+label(d,{weekday:'short'}).replace('.','')+'</small>')}).join('')}</div>${dayView(sel)}`,
 mes:()=>{const m=ym(sel),first=m+'-01',off=toD(first).getDay(),n=+mkDate(m,31).slice(8);
  return`<div class="add" style="justify-content:space-between;margin-bottom:10px"><button data-month="-1" aria-label="Mês anterior">‹</button><b>${label(first,{month:'long',year:'numeric'})}</b><button data-month="1" aria-label="Próximo mês">›</button></div><div class="days">${['D','S','T','Q','Q','S','S'].map(x=>`<small class="mut" style="text-align:center">${x}</small>`).join('')}${'<span></span>'.repeat(off)}${Array.from({length:n},(_,i)=>dayBtn(mkDate(m,i+1),'')).join('')}</div>${dayView(sel)}`},
 metas:()=>{const c=conf();return`<div class="cols"><div>${habitsCard(today())}</div><div>${card('Metas diárias',`<form data-f="config" style="display:grid;gap:8px"><label>Água (ml)<input name="w" type="number" min="250" max="8000" value="${c.water}" required></label><label>Calorias (kcal)<input name="k" type="number" min="800" max="8000" value="${c.kcal}" required></label><button class="pri">Salvar</button></form>`)}</div></div>`}};
function render(){
 const keep=document.activeElement?.closest?.('form');if(keep&&document.activeElement.value&&render.bg)return;
 $('#app').innerHTML=`<header><div><div class="mut">${label(sel,{weekday:'long',day:'numeric',month:'long'})}</div><h1>${sel===today()?'Hoje':'Planner'}</h1></div>${sel!==today()?'<button data-a="now">Voltar para hoje</button>':''}<button data-a="${user?'out':'in'}">${user?'Sair':'Entrar com Google'}</button></header>${msg?`<div class="card warn" role="alert">${esc(msg)}</div>`:''}${V[view]()}`;
 $('#nav').innerHTML=[['hoje','Hoje'],['semana','Semana'],['mes','Mês'],['metas','Metas']].map(([k,n])=>`<button data-view="${k}" class="${view===k?'on':''}">${n}</button>`).join('')}
const later=()=>{render.bg=true;render();render.bg=false};

document.addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;const d=b.dataset;
 if(d.view){view=d.view;if(view==='hoje')sel=today();render()}
 else if(d.day){sel=d.day;render()}
 else if(d.month){sel=addM(ym(sel),+d.month)+'-01';render()}
 else if(d.del)del(d.del);
 else if(d.a==='now'){sel=today();render()}
 else if(d.a==='w+'||d.a==='w-')put({id:'water-'+sel,type:'water',date:sel,ml:Math.max(0,water(sel)+(d.a==='w+'?250:-250))});
 else if(d.a==='in')firebase.auth().signInWithPopup(new firebase.auth.GoogleAuthProvider()).catch(x=>{msg='Não foi possível entrar: '+x.message;render()});
 else if(d.a==='out'){calToken=null;cal=[];firebase.auth().signOut()}
 else if(d.a==='cal')connectCal();
 else if(d.a==='sync')syncCal()});
document.addEventListener('change',e=>{const d=e.target.dataset;
 if(d.done)put({...items[d.done],done:e.target.checked});
 if(d.habit){const h=items[d.habit],day=view==='metas'?today():sel;put({...h,days:{...h.days,[day]:e.target.checked}})}});
document.addEventListener('submit',e=>{e.preventDefault();const f=e.target.dataset.f,v=Object.fromEntries(new FormData(e.target)),t=(v.t||'').trim();document.activeElement.blur();
 if(f==='task'&&t)put({id:uid(),type:'task',date:sel,time:v.h||'',title:t,done:false});
 if(f==='meal'&&t)put({id:uid(),type:'meal',date:sel,title:t,kcal:+v.k});
 if(f==='habit'&&t)put({id:uid(),type:'habit',title:t,goal:+v.g,days:{}});
 if(f==='config')put({id:'config',type:'config',water:+v.w,kcal:+v.k})});

let stop=[];
if(window.firebase&&window.FIREBASE_CONFIG){firebase.initializeApp(window.FIREBASE_CONFIG);db=firebase.firestore();
 firebase.auth().onAuthStateChanged(u=>{stop.forEach(f=>f());stop=[];user=u;
  if(u){items={};
   stop.push(col('planner').onSnapshot(s=>{items={};s.forEach(d=>items[d.id]=d.data());local();later()},fail));
   for(const c of['tx','cards'])stop.push(col(c).onSnapshot(s=>{fin[c]=s.docs.map(d=>d.data());later()},fail))}
  else{fin={tx:[],cards:[]}}
  render()})}
render();
