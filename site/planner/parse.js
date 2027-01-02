'use strict';
/* Entende frases soltas em português: "cinema quarta 19h", "treino 3x por semana", "água 500 ml", "almoço 700 kcal", "meta ler 12 livros" */
function parseNote(raw,now=new Date()){
 let s=String(raw).normalize('NFC').replace(/\s+/g,' ').trim();
 const p2=n=>String(n).padStart(2,'0'),iso=d=>d.getFullYear()+'-'+p2(d.getMonth()+1)+'-'+p2(d.getDate());
 const plain=t=>t.split('').map(c=>c.normalize('NFD')[0]).join('').toLowerCase();
 const plus=n=>iso(new Date(now.getFullYear(),now.getMonth(),now.getDate()+n));
 const take=re=>{const m=plain(s).match(re);if(!m)return null;s=(s.slice(0,m.index)+' '+s.slice(m.index+m[0].length)).replace(/\s+/g,' ').trim();return m};
 const num=t=>parseFloat(t.replace(/\.(?=\d{3})/g,'').replace(',','.'));
 const title=()=>{let t=s.replace(/^[\s,.;:–-]+|[\s,.;:–-]+$/g,'');t=t.replace(/\s+(às|as|para|pra|no|na|em|de|do|da|dia)$/i,'').replace(/^(me lembr[ea] de|lembrar de|preciso|tenho que)\s+/i,'');return t.charAt(0).toUpperCase()+t.slice(1)};
 let m;
 if(plain(s).match(/\b(agua|bebi)\b/)&&(m=plain(s).match(/(\d+(?:[.,]\d+)?)\s*(ml|litros?|l)\b/)))return{type:'water',ml:Math.round(m[2]==='ml'?num(m[1]):num(m[1])*1000)};
 if(m=take(/(\d[\d.]*)\s*(kcal|calorias?|cal)\b/))return{type:'meal',kcal:Math.round(num(m[1])),title:title().replace(/\s+(com|de)$/i,'')||'Refeição'};
 if(take(/^meta\b\s*:?/))return{type:'goal',title:title(),area:guessArea(s)};
 if(m=take(/\b([1-7])\s*(?:x|vezes)\s*(?:por|na|\/)\s*semana\b/))return{type:'habit',goal:+m[1],title:title(),area:guessArea(s)};
 if(take(/\b(todos? os dias|todo dia|diariamente)\b/))return{type:'habit',goal:7,title:title(),area:guessArea(s)};
 const out={type:'task',date:'',time:'',dur:60};
 /* data */
 const MES=['jan','fev','mar','abr','mai','jun','jul','ago','set','out','nov','dez'];
 const make=(d,mo,y)=>{let Y=y||now.getFullYear();let x=new Date(Y,mo,d);if(x.getMonth()!==mo)return'';if(!y&&iso(x)<iso(now))x=new Date(Y+1,mo,d);return iso(x)};
 if(take(/\bdepois de amanha\b/))out.date=plus(2);
 else if(take(/\bamanha\b/))out.date=plus(1);
 else if(take(/\bhoje\b/))out.date=plus(0);
 else if(m=take(/\b(?:daqui a|em) (\d{1,3}) dias?\b/))out.date=plus(+m[1]);
 else if(m=take(/\b(?:dia )?(\d{1,2})\/(\d{1,2})(?:\/(\d{4}|\d{2}))?\b/))out.date=make(+m[1],m[2]-1,m[3]?(m[3].length===2?2000+ +m[3]:+m[3]):0);
 else if(m=take(/\b(?:dia )?(\d{1,2}) de (jan|fev|mar|abr|mai|jun|jul|ago|set|out|nov|dez)[a-z]*(?: de (\d{4}))?\b/))out.date=make(+m[1],MES.indexOf(m[2]),+m[3]||0);
 else if(m=take(/\bdia (\d{1,2})\b/)){let d=make(+m[1],now.getMonth(),now.getFullYear());if(!d||d<iso(now)){const n=new Date(now.getFullYear(),now.getMonth()+1,1);d=make(+m[1],n.getMonth(),n.getFullYear())}out.date=d}
 else if(m=take(/\b(?:(?:na|no|proxim[ao]|nesta|neste|essa|esse) )*(domingo|segunda|terca|quarta|quinta|sexta|sabado)(?:[- ]feira)?(?: que vem)?\b(?! (?:via|parcela|vez|prestacao))/)){
  const w=['domingo','segunda','terca','quarta','quinta','sexta','sabado'].indexOf(m[1]);out.date=plus(((w-now.getDay()+7)%7)||7)}
 /* horário */
 const T='(\\d{1,2})(?::(\\d{2})|\\s*h(?:s|(\\d{2})(?:min)?)?)(?![a-z0-9])';
 let h=null,mi=0;
 if(m=take(new RegExp('\\b(?:das |de |as )?'+T+'\\s*(?:as|a|ate|-)\\s*'+T))){h=+m[1];mi=+(m[2]||m[3]||0);const e=+m[4]*60+ +(m[5]||m[6]||0),d=e-h*60-mi;if(d>0)out.dur=d}
 else if(m=take(new RegExp('\\b(?:as |a partir das )?'+T))){h=+m[1];mi=+(m[2]||m[3]||0)}
 else if(m=take(/\bas (\d{1,2})(?: horas)?\b/))h=+m[1];
 else if(take(/\b(?:ao |as )?meio[- ]dia\b/))h=12;
 if(m=take(/\b(?:da|de|a|pela) (manha|tarde|noite)\b/))if(h!==null&&h<12&&m[1]!=='manha')h+=12;
 if(h!==null&&h<24&&mi<60)out.time=p2(h)+':'+p2(mi);
 if(!out.date){out.date=plus(0);out.noDate=true}
 out.title=title();out.area=guessArea(s);return out}

function guessArea(t){const s=t.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
 const K=[['saude',/trein|academia|caminh|corr(er|ida)|medic|dentista|consulta|exame|remedio|dormir|natacao|pilates|yoga|futebol/],
 ['invest',/opco(es)?\b|opcao|acoes|bolsa|profit|swing|trade|dividendo|corretora|b3\b/],
 ['trabalho',/reuniao|cliente|loja|cobran|fornecedor|protest|renegoci|relatorio|estoque|juridic|advogad/],
 ['financas',/pagar|boleto|fatura|banco|imposto|conta\b|contas\b|pix|cartao/],
 ['familia',/esposa|mae\b|pai\b|familia|aniversario|namor|jantar a dois|filh|irma/],
 ['casa',/mercado|limpar|lavar|conserto|cachorr|veterinari|petshop|pet\b|casa\b|jardim|arrumar/],
 ['estudos',/estud|curso|aula|prova|livro|ler\b|leitura/],
 ['fe',/igreja|missa|culto|orar|oracao|biblia/],
 ['lazer',/cinema|filme|viagem|praia|show\b|jogo|churrasco|bar\b|restaurante|passeio|jantar/]];
 for(const[k,r]of K)if(r.test(s))return k;return''}
if(typeof module!=='undefined')module.exports={parseNote,guessArea};
