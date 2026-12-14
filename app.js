// Dados da Supabase ficam em config.js

const cloud = !!(SUPABASE_URL && SUPABASE_KEY);
const sb = cloud && window.supabase ? window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY) : null;
let db = {metas:[], aportes:[], perfil:{ganho:0, percentual:20}};
let user = null, tab = "inicio", canal = null, pronto = false, authPronto = !sb, sessaoOk = false;

const $ = s => document.querySelector(s);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const brl = n => Number(n||0).toLocaleString(lang,{style:"currency",currency:"BRL"});
const hoje = () => new Date(Date.now() - new Date().getTimezoneOffset()*6e4).toISOString().slice(0,10);
const num = v => { v = String(v).replace(/[^\d.,]/g,""); if (v.includes(",")) v = v.replace(/\./g,"").replace(",","."); else if (!/^\d+\.\d{1,2}$/.test(v)) v = v.replace(/\./g,""); return Number(v)||0; };
const uid = () => crypto.randomUUID ? crypto.randomUUID() : "10000000-1000-4000-8000-100000000000".replace(/[018]/g, c => (c ^ crypto.getRandomValues(new Uint8Array(1))[0] & 15 >> c/4).toString(16));
function toast(m, desfazer){
  const t=$("#toast"); t.textContent=m;
  if (desfazer){ const b=document.createElement("button"); b.className="desf"; b.textContent=L3("Desfazer","Undo","Deshacer"); b.onclick=()=>{ clearTimeout(t.h); t.style.display="none"; desfazer(); }; t.append(b); }
  t.style.display="block"; clearTimeout(t.h); t.h=setTimeout(()=>t.style.display="none", desfazer?7000:3500);
}

// ---------- dados ----------
function salvarLocal(){ try{ localStorage.setItem("rumo", JSON.stringify(db)); }catch(e){} }
// cópia da última sincronização: a tela abre com ela e a rede só atualiza depois
const CACHE_CHAVE = "north_cache";
function salvarCache(){
  if (!cloud || !user) return;
  try{ const {id,email,user_metadata} = user; localStorage.setItem(CACHE_CHAVE, JSON.stringify({user:{id,email,user_metadata}, db})); }catch(e){}
}
const limparCache = () => { try{ localStorage.removeItem(CACHE_CHAVE); }catch(e){} };
function lerCache(){
  try{ const c = JSON.parse(localStorage.getItem(CACHE_CHAVE)); return c && c.user && c.user.id && c.db && Array.isArray(c.db.metas) && Array.isArray(c.db.aportes) && c.db.perfil ? c : null; }catch(e){ return null; }
}
let carregando = null, recarregar = false;
function carregar(){
  if (carregando){ recarregar = true; return carregando; }
  carregando = carregarAgora().finally(() => { carregando = null; if (recarregar){ recarregar = false; carregar(); } });
  return carregando;
}
async function carregarAgora(){
  if (!cloud){ try{ db = JSON.parse(localStorage.getItem("rumo")) || db; }catch(e){} pronto = true; aplicar(); return render(); }
  const [m,a,p] = await Promise.all([
    sb.from("metas").select("*").order("created_at"),
    sb.from("aportes").select("*").order("data",{ascending:false}),
    sb.from("perfil").select("*").maybeSingle()]);
  if (m.error || a.error || p.error) return toast(T("erro")+" (SQL / internet)");
  db = {metas:m.data, aportes:a.data, perfil:p.data || {ganho:0, percentual:20}};
  pronto = true; salvarCache(); aplicar(); render();
}
async function gravar(tabela, row){
  if (cloud){
    const ctl = new AbortController(), limite = setTimeout(() => ctl.abort(), 60000);
    let error;
    try{ ({error} = await sb.from(tabela).upsert(row).abortSignal(ctl.signal)); }
    catch(e){ error = e; }
    clearTimeout(limite);
    if (error){ toast(ctl.signal.aborted ? T("demorou") : T("erro")+": "+(error.message||"")); return false; }
    if (tabela === "perfil"){ db.perfil = row; render(); carregar(); } // mostra na hora; a sincronização segue em segundo plano
    else await carregar();
  } else {
    if (tabela === "perfil") db.perfil = row;
    else { const i = db[tabela].findIndex(x=>x.id===row.id); i<0 ? db[tabela].push(row) : db[tabela][i]=row; }
    salvarLocal(); render();
  }
  return true;
}
async function apagar(tabela, id){
  if (cloud){ const {error} = await sb.from(tabela).delete().eq("id",id); if (error){ toast(T("erro")+": "+error.message); return false; } await carregar(); }
  else { db[tabela] = db[tabela].filter(x=>x.id!==id); if (tabela==="metas") db.aportes = db.aportes.filter(a=>a.meta_id!==id); salvarLocal(); render(); }
  return true;
}
async function restaurar(meta, aps){
  if (cloud){
    let r = await sb.from("metas").upsert(meta); if (r.error) return toast(T("erro")+": "+r.error.message);
    if (aps.length){ r = await sb.from("aportes").upsert(aps); if (r.error) return toast(T("erro")+": "+r.error.message); }
    await carregar();
  } else { db.metas.push(meta); db.aportes.push(...aps); salvarLocal(); render(); }
  toast(L3("Meta restaurada","Goal restored","Meta restaurada"));
}
function confirmarApagar(id){
  const m = db.metas.find(x=>x.id===id); if (!m) return;
  const n = db.aportes.filter(x=>x.meta_id===id).length;
  mostrar(`<div class="aviso-apagar">${ic(LIXO)}<h2>${L3("Apagar","Delete","Borrar")} “${esc(m.nome)}”?</h2>
    <p>${L3(`A meta${n?` e ${n>1?"os "+n+" depósitos":"o depósito"} dela serão apagados`:" será apagada"}. Você poderá desfazer logo depois.`,
      `The goal${n?` and its ${n} deposit${n>1?"s":""} will be deleted`:" will be deleted"}. You can undo it right after.`,
      `La meta${n?` y ${n>1?"sus "+n+" depósitos":"su depósito"} se borrarán`:" se borrará"}. Podrás deshacerlo justo después.`)}</p></div>
    <button class="btn perigo" data-del="metas" data-id="${esc(id)}">${L3("Apagar meta","Delete goal","Borrar meta")}</button>
    <button class="alt" data-acao="detalhe" data-id="${esc(id)}">${L3("Cancelar","Cancel","Cancelar")}</button>`, true);
}
async function apagarMeta(id, b){
  const meta = db.metas.find(x=>x.id===id), aps = db.aportes.filter(x=>x.meta_id===id); if (!meta) return fechar();
  const rotulo = b.textContent; b.disabled = true; b.textContent = L3("Apagando…","Deleting…","Borrando…");
  let ok = false;
  try{ ok = await apagar("metas", id); } catch(e){ toast(T("erro")); }
  if (!ok){ b.disabled = false; b.textContent = rotulo; return; }
  fechar(); toast(L3("Meta apagada","Goal deleted","Meta borrada"), () => restaurar(meta, aps));
}

// ---------- cálculos ----------
function plano(){
  const mes = hoje().slice(0,7), agora = new Date();
  const reserva = db.perfil.ganho * db.perfil.percentual / 100;
  const metas = db.metas.map(m => {
    const ap = db.aportes.filter(a=>a.meta_id===m.id);
    const tem = ap.reduce((s,a)=>s+Number(a.valor),0);
    const noMes = ap.filter(a=>a.data.startsWith(mes)).reduce((s,a)=>s+Number(a.valor),0);
    const base = Math.max(0, m.alvo - (tem - noMes)); // quanto faltava no começo do mês
    let meses = 0;
    if (m.prazo){ const [y,mm] = m.prazo.split("-").map(Number); meses = Math.max(1,(y-agora.getFullYear())*12 + mm-1-agora.getMonth()); }
    return {...m, tem, noMes, base, meses, falta:Math.max(0,m.alvo-tem), pct:Math.min(100, tem/m.alvo*100), separar: meses ? base/meses : 0};
  });
  const abertas = metas.filter(m=>m.base>0);
  const comPrazo = abertas.reduce((s,m)=>s+m.separar,0);
  const livres = abertas.filter(m=>!m.meses);
  const sobra = Math.max(0, reserva - comPrazo);
  livres.forEach(m => m.separar = Math.min(m.base, sobra/livres.length));
  // se o prazo pede mais do que a reserva, divide a reserva na mesma proporção
  const fator = comPrazo > reserva && comPrazo ? reserva/comPrazo : 1;
  abertas.forEach(m => m.sugerido = m.meses ? m.separar*fator : m.separar);
  return {metas, reserva, comPrazo, total: abertas.reduce((s,m)=>s+m.sugerido,0)};
}

function aplicar(){ if (LANGS.includes(db.perfil.idioma)) lang = db.perfil.idioma; }

// ---------- idiomas ----------
const LANGS = ["pt","en","es"];
const D = {
ola:["Olá,","Hello,","Hola,"],falta:["Falta para suas metas","Left to reach your goals","Falta para tus metas"],
guardado:["Guardado este mês","Saved this month","Ahorrado este mes"],separar:["Separar este mês","To set aside this month","Apartar este mes"],
add:["Adicionar","Add","Agregar"],dep:["Depósito","Deposit","Depósito"],meta:["Meta","Goal","Meta"],nova:["Nova meta","New goal","Nueva meta"],
ver:["Ver","View","Ver"],plano:["Plano","Plan","Plan"],rel:["Seu progresso","Your progress","Tu progreso"],minhas:["Minhas metas","My goals","Mis metas"],
lista:["Lista de metas","Goal list","Lista de metas"],mais:["Mais detalhes","More details","Más detalles"],prog:["Progresso","Progress","Progreso"],
tem:["Guardado","Saved","Ahorrado"],prazo:["Data limite","Deadline","Fecha límite"],vazio:["Crie sua primeira meta.","Create your first goal.","Crea tu primera meta."],
inicio:["Início","Home","Inicio"],conta:["Conta","Account","Cuenta"],menu:["Menu","Menu","Menú"],buscar:["Buscar meta","Search goals","Buscar meta"],
ganho:["Quanto você ganha por mês (R$)","Monthly income (R$)","Cuánto ganas al mes (R$)"],pct:["Percentual para as metas","Share for goals (%)","Porcentaje para las metas"],
meuganho:["Meu ganho","My income","Mi ingreso"],aviso:["Os prazos pedem mais que sua reserva. Aumente o percentual ou estique um prazo.","Deadlines need more than your budget. Raise the share or extend a deadline.","Los plazos piden más que tu reserva. Sube el porcentaje o amplía un plazo."],
nome:["Nome","Name","Nombre"],email:["E-mail","Email","Correo"],senha:["Senha (mínimo 6)","Password (min. 6)","Contraseña (mín. 6)"],novasenha:["Nova senha","New password","Nueva contraseña"],
entrar:["Entrar","Sign in","Entrar"],criar:["Criar conta","Create account","Crear cuenta"],esqueci:["Esqueci a senha","Forgot password","Olvidé la contraseña"],
teste:["Testar sem conta","Try without account","Probar sin cuenta"],lema:["Seu próximo objetivo começa aqui.","Your next goal starts here.","Tu próxima meta empieza aquí."],
foto:["Trocar foto","Change photo","Cambiar foto"],idioma:["Idioma","Language","Idioma"],sair:["Sair","Sign out","Salir"],salvar:["Salvar","Save","Guardar"],fechar:["Fechar","Close","Cerrar"],salvando:["Salvando…","Saving…","Guardando…"],demorou:["A internet está lenta. Tente de novo.","The connection is slow. Try again.","La conexión está lenta. Inténtalo de nuevo."],
editar:["Editar","Edit","Editar"],apagar:["Apagar","Delete","Borrar"],confirmar:["Confirmar?","Confirm?","¿Confirmar?"],quanto:["Valor (R$)","Amount (R$)","Importe (R$)"],data:["Data","Date","Fecha"],
oque:["O que você quer alcançar?","What do you want to reach?","¿Qué quieres lograr?"],preencha:["Preencha os campos.","Fill in the fields.","Completa los campos."],
erro:["Algo deu errado","Something went wrong","Algo salió mal"],ajustar:["Ajustar foto","Adjust photo","Ajustar foto"],zoom:["Zoom","Zoom","Zoom"],arraste:["Arraste para posicionar. Use o controle ou dois dedos para aproximar.","Drag to position. Use the slider or two fingers to zoom.","Arrastra para posicionar. Usa el control o dos dedos para acercar."],
metas:["Metas","Goals","Metas"],rec:["Recomendação","Recommendation","Recomendación"],semganho:["Informe quanto você ganha e eu calculo quanto investir por mês.","Add your income and I will work out how much to invest each month.","Indica cuánto ganas y calculo cuánto invertir al mes."],
semrend:["Cálculo simples, sem contar rendimentos.","Simple estimate, investment returns not included.","Cálculo simple, sin contar rendimientos."],reserva:["Reserva mensal","Monthly budget","Reserva mensual"],entendi:["Entendi","Got it","Entendido"],
mail:["Confira seu e-mail.","Check your email.","Revisa tu correo."]};
const guardar = (k,v) => { try{ localStorage.setItem(k,v); }catch(e){} };
let lang; try{ lang = localStorage.getItem("rumo_lang"); }catch(e){}
lang = lang || (LANGS.includes(navigator.language.slice(0,2)) ? navigator.language.slice(0,2) : "pt");
const T = k => D[k][LANGS.indexOf(lang)];
const seletor = () => `<label for="idioma">${T("idioma")}</label><select id="idioma">${[["pt","Português"],["en","English"],["es","Español"]].map(([k,n])=>`<option value="${k}" ${k===lang?"selected":""}>${n}</option>`).join("")}</select>`;

// ---------- telas ----------
let modo = "entrar", teste = false, busca = "", aoSalvar;
const COR = ["#eccde1","#d3dfd2","#f3f1a6","#cfd3f0","#ffffff"];
const ic = d => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;
const LIXO = "M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13M10 11v6M14 11v6", MAIS = "M12 3a9 9 0 100 18 9 9 0 000-18M12 8v8M8 12h8", OK = "M12 3a9 9 0 100 18 9 9 0 000-18M8 12l3 3 5-6", CAL = "M5 6h14v14H5zM5 10h14M9 3v4M15 3v4";
const nome = () => db.perfil.nome || user?.user_metadata?.nome || "";
const avatar = () => db.perfil.foto?.startsWith("data:image/") ? `<img src="${esc(db.perfil.foto)}" alt="" width="1024" height="1024" decoding="sync">` : esc((nome()||"?")[0].toUpperCase());
const dia = d => d ? new Date(d+"T12:00").toLocaleDateString(lang) : "—";
const topo = () => `<div class="row"><strong class="marca">North</strong><button class="pill" data-tab="conta" aria-label="${T("conta")}" data-avatar>${avatar()}</button></div>`;
const cartao = m => `<button class="card goal" data-meta="${esc(m.id)}" data-nome="${esc(m.nome.toLowerCase())}"><div class="row line"><strong>${esc(m.nome)}</strong><small>${T("mais")}</small></div>
  <div class="row" style="margin-top:8px"><small>${T("prog")}</small><small>${Math.floor(m.pct)}%</small></div><div class="bar"><i style="width:${m.pct}%"></i></div>
  <div class="three"><div><small>${T("meta")}</small><br>${brl(m.alvo)}</div><div><small>${T("tem")}</small><br>${brl(m.tem)}</div><div><small>${T("prazo")}</small><br>${dia(m.prazo)}</div></div></button>`;

// ---------- recomendação ----------
const mesesAte = d => { const [y,m] = d.split("-").map(Number), a = new Date(); return Math.max(1,(y-a.getFullYear())*12 + m-1-a.getMonth()); };
const mesAno = n => { const a = new Date(); return new Date(a.getFullYear(), a.getMonth()+n, 1).toLocaleDateString(lang,{month:"long",year:"numeric"}); };
const L3 = (pt,en,es) => [pt,en,es][LANGS.indexOf(lang)];
const duracao = n => { const y = Math.floor(n/12), r = n%12;
  const mes = k => L3(k>1?"meses":"mês", k>1?"months":"month", k>1?"meses":"mes"), ano = k => L3(k>1?"anos":"ano", k>1?"years":"year", k>1?"años":"año");
  return n<12 ? `${n} ${mes(n)}` : `${y} ${ano(y)}` + (r ? L3(` e ${r} ${mes(r)}`,` and ${r} ${mes(r)}`,` y ${r} ${mes(r)}`) : ""); };
// conselho que muda conforme o tempo que falta
function conselho(n, valor, falta, semPrazo){
  n = Math.max(1, n); const sem = valor*12/52, meio = Math.ceil(n/2);
  if (semPrazo) return {rot:L3("Sem prazo","No deadline","Sin plazo"),
    curta:L3(`Conclui em ${duracao(n)}. Defina uma data para ganhar foco.`,`Done in ${duracao(n)}. Set a date to stay focused.`,`Terminas en ${duracao(n)}. Define una fecha para tener foco.`),
    txt:L3(`Com ${brl(valor)} por mês você conclui em ${duracao(n)}. Uma data ajuda a manter o ritmo: em 12 meses seriam ${brl(falta/12)} por mês, em 24 meses ${brl(falta/24)}.`,
      `At ${brl(valor)} a month you finish in ${duracao(n)}. A date keeps you on track: 12 months would be ${brl(falta/12)} a month, 24 months ${brl(falta/24)}.`,
      `Con ${brl(valor)} al mes terminas en ${duracao(n)}. Una fecha ayuda a mantener el ritmo: en 12 meses serían ${brl(falta/12)} al mes, en 24 meses ${brl(falta/24)}.`)};
  if (n<=1) return {rot:L3("Reta final","Final stretch","Recta final"),
    curta:L3(`Reta final: cerca de ${brl(sem)} por semana.`,`Final stretch: about ${brl(sem)} a week.`,`Recta final: cerca de ${brl(sem)} por semana.`),
    txt:L3(`O prazo é este mês. Separe ${brl(valor)} assim que o dinheiro entrar, ou cerca de ${brl(sem)} por semana, e evite gastos extras até concluir.`,
      `The deadline is this month. Set aside ${brl(valor)} as soon as money comes in, or about ${brl(sem)} a week, and skip extra spending until you're done.`,
      `El plazo es este mes. Aparta ${brl(valor)} en cuanto entre el dinero, o cerca de ${brl(sem)} por semana, y evita gastos extra hasta terminar.`)};
  if (n<=3) return {rot:L3("Curto prazo","Short term","Corto plazo"),
    curta:L3(`Curto prazo: ${brl(sem)} por semana por ${duracao(n)}.`,`Short term: ${brl(sem)} a week for ${duracao(n)}.`,`Corto plazo: ${brl(sem)} por semana durante ${duracao(n)}.`),
    txt:L3(`São só ${duracao(n)}: dá cerca de ${brl(sem)} por semana. Pause compras não essenciais e use qualquer renda extra para chegar antes.`,
      `Only ${duracao(n)} to go: about ${brl(sem)} a week. Pause non-essential purchases and put any extra income toward it to finish early.`,
      `Solo ${duracao(n)}: unos ${brl(sem)} por semana. Pausa compras no esenciales y usa cualquier ingreso extra para terminar antes.`)};
  if (n<=12) return {rot:L3("Médio prazo","Mid term","Mediano plazo"),
    curta:L3(`Médio prazo: ${brl(valor)} por mês, metade do caminho em ${mesAno(meio)}.`,`Mid term: ${brl(valor)} a month, halfway in ${mesAno(meio)}.`,`Mediano plazo: ${brl(valor)} al mes, mitad del camino en ${mesAno(meio)}.`),
    txt:L3(`Programe a transferência para o dia em que você recebe. Marco: em ${mesAno(meio)} você já terá guardado mais ${brl(valor*meio)}, metade do caminho.`,
      `Schedule the transfer for the day you get paid. Milestone: by ${mesAno(meio)} you'll have saved another ${brl(valor*meio)}, halfway there.`,
      `Programa la transferencia para el día que cobras. Hito: en ${mesAno(meio)} habrás ahorrado ${brl(valor*meio)} más, la mitad del camino.`)};
  return {rot:L3("Longo prazo","Long term","Largo plazo"),
    curta:L3(`Longo prazo (${duracao(n)}): ${brl(valor)} por mês, com constância.`,`Long term (${duracao(n)}): ${brl(valor)} a month, steadily.`,`Largo plazo (${duracao(n)}): ${brl(valor)} al mes, con constancia.`),
    txt:L3(`São ${duracao(n)}: a constância pesa mais que o valor. Deixe a transferência automática e revise o plano a cada 6 meses (até lá, ${brl(valor*6)} guardados). Se seu ganho subir, aumente a reserva e chegue antes.`,
      `${duracao(n)} to go: consistency beats amount. Automate the transfer and review every 6 months (${brl(valor*6)} saved by then). If your income rises, raise the budget and finish sooner.`,
      `Son ${duracao(n)}: la constancia pesa más que el monto. Automatiza la transferencia y revisa el plan cada 6 meses (para entonces, ${brl(valor*6)} ahorrados). Si tu ingreso sube, aumenta la reserva y llega antes.`)};
}
function analisar(m){
  const g = Number(db.perfil.ganho)||0, P = plano();
  const outras = P.metas.filter(x => x.id!==m.id && x.falta);
  const falta = Math.max(0, m.alvo - (P.metas.find(x=>x.id===m.id)?.tem || 0));
  const usado = outras.reduce((s,x)=>s+(x.meses?x.separar:0),0), livre = Math.max(0, P.reserva-usado);
  const pc = v => Math.ceil(v/g*100 - 1e-9), atual = db.perfil.percentual;
  if (!falta) return {cor:"ok", selo:L3("Meta concluída","Goal reached","Meta cumplida"), frase:L3("Parabéns, você chegou lá!","Congratulations, you made it!","¡Felicidades, lo lograste!"), falta};
  if (m.prazo && m.prazo < hoje()) return {cor:"alerta", selo:L3("Prazo vencido","Deadline passed","Plazo vencido"), frase:L3("Escolha uma nova data para essa meta.","Pick a new date for this goal.","Elige una nueva fecha para esta meta."), falta};
  const meses = m.prazo ? mesesAte(m.prazo) : 0, preciso = meses ? falta/meses : 0;
  if (!g) return {cor:"atencao", selo:L3("Falta o seu ganho","Income missing","Falta tu ingreso"), valor:preciso, n:meses, falta, c:meses?conselho(meses,preciso,falta):null, frase:L3("Informe quanto você ganha para saber se cabe no seu mês.","Add your income to see if it fits your month.","Indica cuánto ganas para saber si cabe en tu mes.")};
  if (meses && preciso <= livre+.01) return {cor:"ok", selo:L3("Cabe no seu mês","Fits your month","Cabe en tu mes"), valor:preciso, n:meses, falta, c:conselho(meses,preciso,falta), frase:L3(`É ${pc(preciso)}% do seu ganho. Guardando esse valor, você chega no prazo.`,`That is ${pc(preciso)}% of your income. Save it and you meet the deadline.`,`Es el ${pc(preciso)}% de tu ingreso. Ahorrándolo llegas a tiempo.`)};
  if (meses && pc(preciso+usado) <= 30) return {cor:"atencao", selo:L3("Precisa de um ajuste","Needs a tweak","Necesita un ajuste"), valor:preciso, n:meses, falta, c:conselho(meses,preciso,falta), frase:L3(`Aumente sua reserva de ${atual}% para ${pc(preciso+usado)}% do ganho.`,`Raise your budget from ${atual}% to ${pc(preciso+usado)}% of income.`,`Sube tu reserva del ${atual}% al ${pc(preciso+usado)}% del ingreso.`)};
  const parte = meses ? livre : livre/(outras.filter(x=>!x.meses).length+1);
  const valor = Math.min(falta, parte >= g*.05 ? parte : g*.1), n = Math.ceil(falta/valor);
  const ajuste = valor > livre+.01 ? L3(` Ajuste sua reserva para ${pc(valor+usado)}%.`,` Set your budget to ${pc(valor+usado)}%.`,` Ajusta tu reserva al ${pc(valor+usado)}%.`) : "";
  if (meses) return {cor:"alerta", selo:L3("Prazo apertado","Tight deadline","Plazo ajustado"), valor, n, falta, c:conselho(n,valor,falta), frase:L3(`Mude o prazo para ${mesAno(n)}. Na data atual seriam ${brl(preciso)} por mês.`,`Move the deadline to ${mesAno(n)}. The current date would need ${brl(preciso)} a month.`,`Mueve el plazo a ${mesAno(n)}. Con la fecha actual serían ${brl(preciso)} al mes.`) + ajuste};
  return {cor:"ok", selo:L3("Plano sugerido","Suggested plan","Plan sugerido"), valor, n, falta, c:conselho(n,valor,falta,true), frase:L3("Guardando esse valor todo mês, você alcança a meta.","Save this every month and you reach the goal.","Ahorrando esto cada mes alcanzas la meta.") + ajuste};
}
const porMes = () => L3("por mês","a month","al mes");
const dica = (m, titulo) => {
  const a = analisar(m), dado = (r,v) => `<span><small>${r}</small><b>${v}</b></span>`;
  const fim = a.n ? new Date(new Date().getFullYear(), new Date().getMonth()+a.n, 1) : null;
  return `<div class="rec ${a.cor}"><div class="row"><strong>${esc(titulo||T("rec"))}</strong><em>${a.selo}</em></div>
    ${a.valor ? `<div class="quanto">${brl(a.valor)} <span>${porMes()}</span></div>` : ""}<p>${a.frase}</p>${a.c ? `<p class="tempo"><b>${a.c.rot}.</b> ${a.c.txt}</p>` : ""}
    ${a.falta ? `<div class="dados">${dado(L3("Faltam","Left","Faltan"), brl(a.falta))}${a.n ? dado(L3("Durante","For","Durante"), `${a.n} ${a.n>1?L3("meses","months","meses"):L3("mês","month","mes")}`) + dado(L3("Até","Until","Hasta"), fim.toLocaleDateString(lang,{month:"short",year:"numeric"})) : ""}</div>` : ""}</div>`;
};

// ---------- notificação ----------
const fecharAviso = () => { const n = $("#aviso"); clearTimeout(n.t); n.classList.remove("on"); };
function notificar(id){
  const m = db.metas.find(x=>x.id===id); if (!m) return;
  const a = analisar(m), n = $("#aviso");
  n.innerHTML = `<button class="abrir" data-abrir="${esc(id)}"><img src="icon-192.png?v=6" alt=""><span><small>North · ${L3("agora","now","ahora")}</small>
    <strong>${a.valor ? `${L3("Guarde","Save","Ahorra")} ${brl(a.valor)} ${porMes()}` : a.selo}</strong><span>${esc(m.nome)}: ${a.c ? a.c.curta : (a.valor ? a.selo.toLowerCase() : a.frase)}</span><u>${L3("Toque para ver","Tap to view","Toca para ver")}</u></span></button>
    <button class="x" aria-label="${T("fechar")}">×</button>`;
  n.className = a.cor; void n.offsetWidth; n.classList.add("on");
  clearTimeout(n.t); n.t = setTimeout(fecharAviso, 9000);
}
let puxao = null;
$("#aviso").addEventListener("pointerdown", e => puxao = e.clientY);
$("#aviso").addEventListener("pointerup", e => { if (puxao!==null && puxao-e.clientY > 24) fecharAviso(); puxao = null; });
$("#aviso").addEventListener("click", e => {
  const alvo = e.target.closest("button"); if (!alvo) return;
  e.stopPropagation(); fecharAviso();
  if (alvo.dataset.abrir) recomendar(alvo.dataset.abrir);
});

const telaGrande = matchMedia("(min-width:900px)");
telaGrande.addEventListener("change", () => { if (tab==="inicio") render(); });

// ---------- abas ----------
const ABAS = ["inicio","metas","plano","conta"];
function marcar(i = ABAS.indexOf(tab)){
  const n = $("#abas"); n.style.setProperty("--i", i);
  n.querySelectorAll("button").forEach((b,k) => { b.classList.toggle("ativa", k===Math.round(i)); b.setAttribute("aria-current", k===Math.round(i) ? "page" : "false"); b.querySelector("small").textContent = T(ABAS[k]); });
}
function ir(t){
  if (t===tab && !$("#abas").hidden){ marcar(); return; }
  const de = ABAS.indexOf(tab), para = ABAS.indexOf(t); tab = t; fechar(); fecharAviso();
  if (de !== para) scrollTo(0,0);
  render();
  if (de !== para) entrar(para>de ? 1 : -1);
}

function render(){
  document.documentElement.lang = lang; $("#abas").hidden = true;
  if (cloud ? !user : !teste){ if (authPronto) return telaLogin(); $("#app").innerHTML = ""; return; }
  if (!pronto){ $("#app").innerHTML = ""; return; }
  $("#abas").hidden = false; marcar();
  const P = plano(), falta = P.metas.reduce((s,m)=>s+m.falta,0), mes = P.metas.reduce((s,m)=>s+m.noMes,0);
  const lista = P.metas.length ? P.metas.map(cartao).join("") : `<div class="card">${T("vazio")}</div>`;
  const destaque = P => {
    if (!db.perfil.ganho) return `<button class="card" data-acao="ganho"><strong>${T("meuganho")}</strong><br><small>${T("semganho")}</small></button>`;
    const m = P.metas.filter(m=>m.falta).sort((a,b)=>(a.prazo||"9999").localeCompare(b.prazo||"9999"))[0];
    return m ? dica(m, m.nome) : "";
  };
  const tile = (acao,d,a,b,c) => `<button ${acao} style="color:${c}">${ic(d)}<span><small>${a}</small><br>${b}</span></button>`;
  const telas = {
    inicio: () => `<div class="two"><section><div class="hero grad">${topo()}<h1 style="margin:22px 0 18px">${T("ola")}<b>${esc(nome())}</b></h1><div class="card" style="color:#fff"><small style="color:var(--mut)">${T("falta")}</small><div class="value">${brl(falta)}</div></div></div>
      <div class="card"><div class="row line"><span>${T("guardado")}</span><strong>${brl(mes)}</strong></div><div class="row line"><span>${T("separar")}</span><strong>${brl(P.total)}</strong></div></div>${telaGrande.matches ? "" : destaque(P)}</section>
      <section><div class="tiles">${tile('data-acao="guardar"',MAIS,T("add"),T("dep"),"#f3f1a6")}${tile('data-acao="nova"',OK,T("add"),T("meta"),"#d3dfd2")}${tile('data-tab="plano"',CAL,T("ver"),T("plano"),"#cfd3f0")}</div>
      <div class="card"><h2 style="margin:0">${T("rel")}</h2><div class="cols">${P.metas.slice(0,5).map((m,i)=>`<div>${Math.floor(m.pct)}%<i style="height:${m.pct*.7}px;background:${COR[i]}"></i></div>`).join("")}</div>
      <div class="legend">${P.metas.slice(0,5).map((m,i)=>`<span><i style="background:${COR[i]}"></i>${esc(m.nome)}</span>`).join("") || T("vazio")}</div></div>${telaGrande.matches ? destaque(P) : ""}</section></div>`,
    metas: () => `<div style="padding-top:calc(18px + env(safe-area-inset-top))">${topo()}</div><h1 style="margin-top:20px">${T("minhas")}</h1><button class="new grad" data-acao="nova">${ic(MAIS)}<small>${T("add")}</small><br><strong style="font-size:19px">${T("nova")}</strong></button><h2>${T("lista")}</h2><input id="busca" placeholder="${T("buscar")}" value="${esc(busca)}"><div class="two">${lista}</div>`,
    plano: () => `<div style="padding-top:calc(18px + env(safe-area-inset-top))">${topo()}</div><h1 style="margin-top:20px">${T("plano")}</h1>
      <button class="new grad" data-acao="ganho"><span class="row"><span><small>${T("meuganho")}</small><br><strong class="grande">${brl(db.perfil.ganho)}</strong></span><span class="chip">${T("editar")}</span></span>
      <span class="row resumo"><span><small>${T("reserva")} (${db.perfil.percentual}%)</small><br><b>${brl(P.reserva)}</b></span><span><small>${T("separar")}</small><br><b>${brl(P.total)}</b></span></span></button>
      <div class="grade">${P.metas.filter(m=>m.falta).map(m=>dica(m, m.nome)).join("") || `<div class="card">${T("vazio")}</div>`}</div><small class="nota">${T("semrend")}</small>`,
    conta: () => `<div style="padding-top:calc(18px + env(safe-area-inset-top))">${topo()}</div><div class="login conta"><div class="new grad" style="text-align:center"><div class="avatar-grande">${avatar()}</div><div class="fotos"><label class="alt">${T("foto")}<input id="foto" type="file" accept="image/*" hidden></label>${db.perfil.foto?.startsWith("data:image/") ? `<button class="alt" data-acao="ajustar">${T("ajustar")}</button>` : ""}</div></div>
      <div class="card"><label for="nome">${T("nome")}</label><input id="nome" value="${esc(nome())}">${seletor()}<small>${esc(user?.email||"")}</small><button class="btn" data-acao="perfil">${T("salvar")}</button><button class="alt" data-acao="ganho">${T("meuganho")}</button><button class="alt" data-acao="sair">${T("sair")}</button></div></div>`
  };
  $("#app").innerHTML = telas[tab](); filtrar();
}
const filtrar = () => document.querySelectorAll("[data-nome]").forEach(c => c.hidden = !c.dataset.nome.includes(busca.toLowerCase()));

function telaLogin(){
  const antes = $("#email")?.value || "", novo = modo==="criar";
  $("#app").innerHTML = `<div class="login entrada"><div class="hero grad"><strong style="font-size:20px">North</strong><h1>${T("lema")}</h1></div>
  ${novo?`<label for="nome">${T("nome")}</label><input id="nome" autocomplete="name">`:""}<label for="email">${T("email")}</label><input id="email" type="email" autocomplete="email" value="${esc(antes)}">
  <label for="senha">${T("senha")}</label><input id="senha" type="password" autocomplete="${novo?"new":"current"}-password">
  <button class="btn" data-acao="auth">${T(modo)}</button><button class="alt" data-acao="trocar">${T(novo?"entrar":"criar")}</button>
  ${cloud?`<button class="alt" data-acao="esqueci">${T("esqueci")}</button>`:`<button class="alt" data-acao="teste">${T("teste")}</button>`}<div style="margin-top:16px">${seletor()}</div></div>`;
}

// ---------- formulários ----------
let saindo;
const fechar = () => { const f=$("#sheet"); if (!f.classList.contains("on")) return; f.classList.add("out"); clearTimeout(saindo); saindo=setTimeout(()=>f.classList.remove("on","out"),220); };
const mostrar = (html, sem) => { clearTimeout(saindo); $("#sheet").classList.remove("out"); $("#form").innerHTML = html + (sem ? "" : `<button class="alt" data-acao="fechar">${T("fechar")}</button>`); $("#sheet").classList.add("on"); };
const abrir = (titulo, campos, fn) => { aoSalvar = fn; mostrar(`<h2 style="margin-top:0">${titulo}</h2>${campos}<button class="btn" data-acao="salvar">${T("salvar")}</button>`); };
const campoData = (id,r,v="") => `<label for="${id}-btn">${r}</label><input id="${id}" type="hidden" value="${esc(v||"")}">
  <button type="button" class="datacampo" id="${id}-btn" aria-haspopup="dialog" aria-expanded="false"><span class="v"></span>${ic(CAL)}</button><div class="cal" id="${id}-cal" role="dialog" hidden></div>`;
// calendário em vidro líquido: no lugar do seletor nativo, para ficar igual em qualquer aparelho
function ligarData(id){
  const campo = $("#"+id), btn = $("#"+id+"-btn"), cal = $("#"+id+"-cal");
  const iso = (y,m,d) => `${y}-${String(m+1).padStart(2,"0")}-${String(d).padStart(2,"0")}`;
  const pv = campo.value ? campo.value.split("-").map(Number) : null, hj0 = new Date();
  let ano = pv ? pv[0] : hj0.getFullYear(), mes = pv ? pv[1]-1 : hj0.getMonth(), anim = "";
  const pintaBtn = () => { btn.querySelector(".v").textContent = campo.value ? new Date(campo.value+"T12:00").toLocaleDateString(lang,{day:"numeric",month:"short",year:"numeric"}) : L3("Escolher data","Choose date","Elegir fecha"); btn.classList.toggle("vazio", !campo.value); };
  const escolher = v => { campo.value = v || ""; pintaBtn(); if (campo.oninput) campo.oninput(); };
  const mais = n => { const d = new Date(), dia = d.getDate(); d.setDate(1); d.setMonth(d.getMonth()+n); d.setDate(Math.min(dia, new Date(d.getFullYear(),d.getMonth()+1,0).getDate())); return iso(d.getFullYear(),d.getMonth(),d.getDate()); };
  const desenhar = () => {
    const hj = hoje(), ini = new Date(ano,mes,1).getDay(), dias = new Date(ano,mes+1,0).getDate(), atual = campo.value;
    const sem = [...Array(7)].map((_,i) => new Date(2023,11,3+i).toLocaleDateString(lang,{weekday:"narrow"}));
    const nomeMes = new Date(ano,mes,1).toLocaleDateString(lang,{month:"long"}), podeVoltar = ano*12+mes > hj0.getFullYear()*12+hj0.getMonth();
    let g = "".padStart(ini,"-").split("").map(() => "<i></i>").join("");
    for (let d=1; d<=dias; d++){ const v = iso(ano,mes,d);
      g += `<button type="button" class="dia${v===hj?" hoje":""}${v===atual?" sel":""}" data-d="${v}" ${v<hj?"disabled":""} aria-label="${new Date(v+"T12:00").toLocaleDateString(lang,{dateStyle:"full"})}" ${v===atual?'aria-pressed="true"':""}>${d}</button>`; }
    cal.innerHTML = `<div class="cab"><button type="button" class="nav" data-nav="-1" aria-label="${L3("Mês anterior","Previous month","Mes anterior")}" ${podeVoltar?"":"disabled"}>${ic("M15 6l-6 6 6 6")}</button>
      <strong><span>${nomeMes}</span> <em>${ano}</em></strong><button type="button" class="nav" data-nav="1" aria-label="${L3("Próximo mês","Next month","Mes siguiente")}">${ic("M9 6l6 6-6 6")}</button></div>
      <div class="sem">${sem.map(s=>`<span>${s}</span>`).join("")}</div><div class="dias ${anim}">${g}</div>
      <div class="rap">${[[1,"1 mês","1 month","1 mes"],[3,"3 meses","3 months","3 meses"],[6,"6 meses","6 months","6 meses"],[12,"1 ano","1 year","1 año"]].map(([n,p,e,s]) => `<button type="button" data-rap="${n}">${L3(p,e,s)}</button>`).join("")}${atual?`<button type="button" class="limpar" data-limpar="1">${L3("Limpar","Clear","Borrar")}</button>`:""}</div>`;
    anim = "";
  };
  const abrirCal = abre => { cal.hidden = !abre; btn.setAttribute("aria-expanded", abre); if (abre){ desenhar(); setTimeout(() => cal.scrollIntoView({block:"nearest",behavior:"smooth"}), 60); } };
  const ir_ = n => { mes += n; if (mes>11){ mes=0; ano++; } if (mes<0){ mes=11; ano--; } anim = n>0 ? "vem-d" : "vem-e"; desenhar(); };
  btn.onclick = () => abrirCal(cal.hidden);
  cal.onclick = e => {
    const b = e.target.closest("button"); if (!b || b.disabled) return;
    if (b.dataset.nav) return ir_(Number(b.dataset.nav));
    if (b.dataset.d || b.dataset.rap || b.dataset.limpar){
      const v = b.dataset.d || (b.dataset.rap ? mais(Number(b.dataset.rap)) : "");
      if (v){ const [y,m] = v.split("-").map(Number); ano = y; mes = m-1; }
      escolher(v); desenhar(); setTimeout(() => abrirCal(false), v ? 220 : 0);
    }
  };
  let x0 = null;
  cal.onpointerdown = e => { x0 = e.target.closest(".dias") ? e.clientX : null; };
  cal.onpointerup = e => { if (x0===null) return; const dx = e.clientX-x0; x0 = null; if (Math.abs(dx) > 50) ir_(dx<0 ? 1 : -1); };
  cal.onpointercancel = () => x0 = null;
  pintaBtn();
}
const campo = (id,r,v="",tipo="text") => `<label for="${id}">${r}</label><input id="${id}" type="${tipo}" value="${esc(v)}">`;
const perfil = mud => gravar("perfil",{...db.perfil, ...(cloud?{user_id:user.id}:{}), ...mud});
function formMeta(m={}){
  const id = m.id || uid();
  abrir(T(m.id?"editar":"nova"), campo("mnome",T("oque"),m.nome)+campo("alvo",T("quanto"),m.alvo)+campoData("prazo",T("prazo")+" · "+L3("opcional","optional","opcional"),m.prazo)+`<div id="previa" aria-live="polite"></div>`, async () => {
    const n=$("#mnome").value.trim(), alvo=num($("#alvo").value);
    if (!n || !alvo) return toast(T("preencha"));
    const ok = await gravar("metas",{id, nome:n, alvo, prazo:$("#prazo").value||null});
    if (ok) notificar(id);
    return ok; });
  $("#alvo").inputMode = "decimal"; ligarData("prazo");
  const ver = () => { const alvo = num($("#alvo").value); $("#previa").innerHTML = alvo ? dica({id, alvo, prazo:$("#prazo").value}) : ""; };
  $("#alvo").oninput = $("#prazo").oninput = ver; ver();
}
function recomendar(id){
  const m = db.metas.find(x=>x.id===id); if (!m) return fechar();
  mostrar(`<h2 style="margin-top:0">${esc(m.nome)}</h2>${dica(m)}<small class="nota">${T("semrend")}</small>${db.perfil.ganho ? "" : `<button class="btn" data-acao="ganho">${T("meuganho")}</button>`}`);
}
function formDep(id){
  if (!db.metas.length) return formMeta();
  abrir(T("dep"), `<label for="qual">${T("meta")}</label><select id="qual">${db.metas.map(m=>`<option value="${esc(m.id)}" ${m.id===id?"selected":""}>${esc(m.nome)}</option>`).join("")}</select>`+campo("valor",T("quanto"))+campo("data",T("data"),hoje(),"date"), () => {
    const v=num($("#valor").value);
    return v ? gravar("aportes",{id:uid(), meta_id:$("#qual").value, valor:v, data:$("#data").value||hoje()}) : toast(T("preencha")); });
}
function formGanho(){
  abrir(T("meuganho"), campo("ganho",T("ganho"),db.perfil.ganho||"")+`<label for="pct">${T("pct")}: <b id="pv"></b></label><input id="pct" type="range" min="0" max="100" step="1" value="${Number(db.perfil.percentual)}">
    <div class="atalhos">${[10,20,30].map(v=>`<button class="alt" data-pct="${v}">${v}%</button>`).join("")}</div><div id="previa" aria-live="polite"></div>`, async () => {
    const ok = await perfil({ganho:num($("#ganho").value), percentual:Number($("#pct").value)});
    if (ok) ir("plano");
    return ok; });
  $("#ganho").inputMode = "decimal"; $("#ganho").placeholder = "3.000,00";
  const ver = () => {
    const p = Number($("#pct").value); $("#pv").textContent = p+"%";
    const antes = db.perfil; db.perfil = {...antes, ganho:num($("#ganho").value), percentual:p};
    const P = plano();
    $("#previa").innerHTML = db.perfil.ganho ? `<div class="card row resumo"><span>${T("reserva")}</span><strong class="grande">${brl(P.reserva)}</strong></div>` + P.metas.filter(m=>m.falta).map(m=>dica(m,m.nome)).join("") : "";
    db.perfil = antes;
  };
  $("#ganho").oninput = $("#pct").oninput = ver;
  document.querySelectorAll("[data-pct]").forEach(b => b.onclick = () => { $("#pct").value = b.dataset.pct; ver(); });
  ver();
}
function detalhe(id){
  const m = plano().metas.find(x=>x.id===id);
  mostrar(`<h2 style="margin-top:0">${esc(m.nome)}</h2><div class="value">${brl(m.falta)}</div><div class="bar"><i style="width:${m.pct}%"></i></div>${dica(m)}<button class="btn" data-acao="guardar" data-id="${esc(id)}">${T("add")}</button>
  ${db.aportes.filter(a=>a.meta_id===id).map(a=>`<div class="row line"><span>${dia(a.data)} · ${brl(a.valor)}</span><button data-del="aportes" data-id="${esc(a.id)}"><small>${T("apagar")}</small></button></div>`).join("")}
  <button class="alt" data-acao="editar" data-id="${esc(id)}">${T("editar")}</button><button class="alt perigo" data-acao="apagarmeta" data-id="${esc(id)}">${ic(LIXO)}${T("apagar")}</button>`);
}

// ---------- ajuste da foto ----------
// a imagem original fica só neste aparelho, para poder reajustar sem perder qualidade
const chaveFoto = () => "north_foto_" + (user?.id || "local");
function fotoOriginal(){
  try{ const f = JSON.parse(localStorage.getItem(chaveFoto())); if (f && f.corte === db.perfil.foto) return f; }catch(e){}
  return {src:db.perfil.foto, z:1, x:0, y:0};
}
async function ajustarFoto(src, inicio={z:1,x:0,y:0}){
  const img = new Image(); img.src = src; await img.decode();
  const L = 640; let {z,x,y} = inicio;
  abrir(T("ajustar"), `<canvas id="corte" width="${L}" height="${L}" aria-label="${T("arraste")}"></canvas><small class="dica">${T("arraste")}</small><label for="zoom">${T("zoom")}</label><input id="zoom" type="range" min="1" max="4" step="0.01" value="${z}">`, async () => {
    // o corte final é refeito a partir da imagem original (não da prévia), em 1024px, para sair nítido em qualquer tela
    const S = 1024, k = S/L, e = Math.max(S/img.width, S/img.height)*z, w = img.width*e, h = img.height*e;
    const s = document.createElement("canvas"); s.width = s.height = S;
    const sc = s.getContext("2d"); sc.imageSmoothingEnabled = true; sc.imageSmoothingQuality = "high";
    sc.fillStyle = "#111"; sc.fillRect(0,0,S,S); sc.drawImage(img,(S-w)/2+x*k,(S-h)/2+y*k,w,h);
    let q = .93, corte = s.toDataURL("image/jpeg",q);
    while (corte.length > 450*1024 && q > .6){ q -= .07; corte = s.toDataURL("image/jpeg",q); } // evita envio pesado em rede lenta
    const ok = await perfil({foto:corte});
    if (ok) guardar(chaveFoto(), JSON.stringify({src,z,x,y,corte}));
    return ok;
  });
  const tela = $("#corte"), ctx = tela.getContext("2d"), barra = $("#zoom"), dedos = new Map();
  const desenhar = () => {
    const e = Math.max(L/img.width, L/img.height)*z, w = img.width*e, h = img.height*e;
    x = Math.max((L-w)/2, Math.min((w-L)/2, x)); y = Math.max((L-h)/2, Math.min((h-L)/2, y));
    ctx.imageSmoothingQuality = "high"; ctx.fillStyle = "#111"; ctx.fillRect(0,0,L,L); ctx.drawImage(img,(L-w)/2+x,(L-h)/2+y,w,h);
  };
  const aproximar = novo => { novo = Math.max(1,Math.min(4,novo)); x *= novo/z; y *= novo/z; z = novo; barra.value = z; desenhar(); };
  const distancia = () => { const [a,b] = [...dedos.values()]; return Math.hypot(a.x-b.x,a.y-b.y); };
  barra.oninput = () => aproximar(Number(barra.value));
  tela.onpointerdown = e => { tela.setPointerCapture(e.pointerId); dedos.set(e.pointerId,{x:e.clientX,y:e.clientY}); };
  tela.onpointermove = e => {
    const antes = dedos.get(e.pointerId); if (!antes) return;
    const d = dedos.size===2 ? distancia() : 0, k = L/tela.clientWidth;
    dedos.set(e.pointerId,{x:e.clientX,y:e.clientY});
    if (d) aproximar(z*distancia()/d);
    else { x += (e.clientX-antes.x)*k; y += (e.clientY-antes.y)*k; desenhar(); }
  };
  tela.onpointerup = tela.onpointercancel = e => dedos.delete(e.pointerId);
  tela.onwheel = e => { e.preventDefault(); aproximar(z*(e.deltaY<0?1.08:.92)); };
  desenhar();
}

// ---------- animações ----------
document.addEventListener("pointerdown", e => {
  const b = e.target.closest("button, label.alt"); if (!b || b.disabled || b.closest("#abas, .cal")) return;
  const r = b.getBoundingClientRect(), o = document.createElement("span"), t = Math.max(r.width,r.height)*2.2;
  o.className = "onda"; o.style.cssText = `width:${t}px;height:${t}px;left:${e.clientX-r.left-t/2}px;top:${e.clientY-r.top-t/2}px`;
  b.append(o); setTimeout(() => o.remove(), 650);
});
function entrar(dir){ const a=$("#app"); a.style.setProperty("--dx", dir*14+"px"); a.classList.remove("entra"); void a.offsetWidth; a.classList.add("entra"); clearTimeout(a.t); a.t=setTimeout(()=>a.classList.remove("entra"),500); }

// ---------- eventos ----------
document.addEventListener("input", e => { if (e.target.id==="busca"){ busca=e.target.value; filtrar(); } });
document.addEventListener("change", async e => {
  const el = e.target;
  if (el.id==="idioma"){ lang=el.value; guardar("rumo_lang",lang); if (user||teste) await perfil({idioma:lang}); render(); }
  if (el.id==="foto" && el.files[0]){
    try{
      const img = await createImageBitmap(el.files[0], {imageOrientation:"from-image"}), c = document.createElement("canvas");
      const r = Math.min(1, 2400/Math.max(img.width,img.height)); // mantém até 2400px: não perde resolução
      c.width = Math.round(img.width*r); c.height = Math.round(img.height*r);
      const cx = c.getContext("2d"); cx.imageSmoothingQuality = "high"; cx.drawImage(img,0,0,c.width,c.height);
      await ajustarFoto(c.toDataURL("image/jpeg",.95));
    }catch(err){ toast(T("erro")); }
    el.value = "";
  }
});
document.addEventListener("click", async e => {
  if (e.target.id==="sheet") return fechar();
  const b = e.target.closest("button"); if (!b) return;
  if (b.closest(".cal") || b.classList.contains("datacampo")) return; // o calendário cuida dos próprios botões
  if (b.closest("#abas") && e.detail>0) return; // toque/mouse: a barra trata sozinha (pointerup); teclado passa
  const {tab:t, meta, acao, del, id} = b.dataset;
  if (t) ir(t);
  else if (meta) detalhe(meta);
  else if (del==="metas") apagarMeta(id, b);
  else if (del){ if (!b.dataset.ok){ b.dataset.ok=1; b.textContent=T("confirmar"); b.classList.add("pede"); return; } fechar(); apagar(del,id); }
  else if (acao==="apagarmeta") confirmarApagar(id);
  else if (acao==="detalhe") detalhe(id);
  else if (acao==="nova") formMeta();
  else if (acao==="editar") formMeta(db.metas.find(m=>m.id===id));
  else if (acao==="guardar") formDep(id);
  else if (acao==="ganho") formGanho();
  else if (acao==="fechar") fechar();
  else if (acao==="ajustar"){ const f = fotoOriginal(); ajustarFoto(f.src, f).catch(()=>toast(T("erro"))); }
  else if (acao==="salvar"){
    if (b.disabled) return;
    const rotulo = b.textContent; b.disabled = true; b.textContent = T("salvando");
    try{ if (await aoSalvar()) fechar(); }
    catch(err){ console.error(err); toast(T("erro")+(err?.message ? ": "+err.message : "")); }
    finally{ b.disabled = false; b.textContent = rotulo; }
  }
  else if (acao==="perfil") { if (await perfil({nome:$("#nome").value.trim(), idioma:lang})) toast("OK"); }
  else if (acao==="trocar"){ modo = modo==="entrar"?"criar":"entrar"; telaLogin(); }
  else if (acao==="teste"){ teste=true; carregar(); }
  else if (acao==="sair"){ if (cloud){ limparCache(); sb.auth.signOut(); } else { teste=false; tab="inicio"; render(); } }
  else if (!cloud) toast(T("teste"));
  else if (acao==="esqueci"){
    const {error} = await sb.auth.resetPasswordForEmail($("#email").value.trim(), {redirectTo: location.origin+location.pathname});
    toast(error ? error.message : T("mail"));
  }
  else if (acao==="auth"){
    const cred = {email:$("#email").value.trim(), password:$("#senha").value};
    const {data,error} = modo==="criar" ? await sb.auth.signUp({...cred, options:{data:{nome:$("#nome").value.trim()}}}) : await sb.auth.signInWithPassword(cred);
    if (error) toast(error.message); else if (!data.session) toast(T("mail"));
  }
});

// ---------- arrastar a barra de abas ----------
const barraAbas = $("#abas");
const posicao = e => {
  const r = barraAbas.getBoundingClientRect(), l = $("#lente"), lado = telaGrande.matches;
  const i = lado ? (e.clientY-r.top-l.offsetTop)/l.offsetHeight : (e.clientX-r.left-l.offsetLeft)/l.offsetWidth;
  return Math.max(0, Math.min(3, i-.5));
};
let arrastoFim = 0, arrastando = null, inicio = null, moveu = false;
const fimArrasto = ir_ => {
  if (!arrastando) return;
  const id = arrastando; arrastando = null;
  try { barraAbas.releasePointerCapture(id); } catch {}
  barraAbas.classList.remove("arrasta");
  arrastoFim = Date.now();
  if (ir_ !== undefined) ir(ABAS[ir_]); else marcar();
};
barraAbas.addEventListener("pointerdown", e => {
  if (arrastando !== null || (e.pointerType==="mouse" && e.button!==0)) return;
  e.preventDefault(); arrastando = e.pointerId; inicio = {x:e.clientX, y:e.clientY}; moveu = false;
  barraAbas.setPointerCapture(e.pointerId);
});
barraAbas.addEventListener("pointermove", e => {
  if (e.pointerId!==arrastando) return; e.preventDefault();
  if (!moveu){ if (Math.hypot(e.clientX-inicio.x, e.clientY-inicio.y) < 6) return; moveu = true; barraAbas.classList.add("arrasta"); } // toque simples não "estica" a lente
  marcar(posicao(e));
});
barraAbas.addEventListener("pointerup", e => { if (e.pointerId===arrastando) fimArrasto(Math.round(posicao(e))); });
barraAbas.addEventListener("pointercancel", e => { if (e.pointerId===arrastando) fimArrasto(); });
barraAbas.addEventListener("lostpointercapture", e => { if (e.pointerId===arrastando) fimArrasto(); });
barraAbas.addEventListener("contextmenu", e => e.preventDefault());
barraAbas.addEventListener("dragstart", e => e.preventDefault());

// ---------- deslizar a tela para trocar de aba ----------
const tela = $("#app"); let toque = null, deslizou = 0;
const soltar = () => { toque = null; tela.style.transform = tela.style.opacity = ""; };
tela.addEventListener("pointerdown", e => { toque = e.pointerType!=="mouse" && e.isPrimary && !barraAbas.hidden && !e.target.closest("input,select") ? {x:e.clientX, y:e.clientY, dx:0, on:false} : null; });
tela.addEventListener("pointermove", e => {
  if (!toque || !e.isPrimary) return;
  const x = e.clientX-toque.x, y = e.clientY-toque.y;
  if (!toque.on){ if (Math.abs(x)<14 || Math.abs(x)<Math.abs(y)*1.4) return; toque.on = true; }
  const i = ABAS.indexOf(tab), borda = (i===0 && x>0) || (i===3 && x<0);
  toque.dx = borda ? 0 : x;
  tela.style.transform = `translateX(${x*(borda?.12:.6)}px)`; tela.style.opacity = 1 - Math.min(.4, Math.abs(toque.dx)/600);
});
tela.addEventListener("pointerup", () => {
  if (!toque) return;
  const {dx, on} = toque; soltar(); if (on) deslizou = Date.now();
  if (Math.abs(dx) > 70) ir(ABAS[ABAS.indexOf(tab) + (dx<0 ? 1 : -1)]);
});
tela.addEventListener("pointercancel", soltar);
tela.addEventListener("click", e => { if (Date.now()-deslizou < 100){ e.preventDefault(); e.stopPropagation(); } }, true);

// ---------- início e sincronização ----------
const salvo = sb ? lerCache() : null;
if (salvo){ user = salvo.user; db = salvo.db; pronto = true; aplicar(); }
render();
if (sb){
  const sincronizar = () => { carregar().then(() => { if (user && !canal) canal = sb.channel("rumo").on("postgres_changes",{event:"*",schema:"public"},carregar).subscribe(); }); };
  sb.auth.onAuthStateChange((ev, s) => setTimeout(() => {
    authPronto = true;
    if (ev==="PASSWORD_RECOVERY") setTimeout(() => abrir(T("novasenha"), campo("ns",T("senha"),"","password"), async () => { const {error} = await sb.auth.updateUser({password:$("#ns").value}); if (error) return toast(error.message); return true; }), 600);
    const novo = s?.user || null;
    if (novo && novo.id === user?.id){ // mesma conta do cache: troca pelo usuário completo e sincroniza uma vez
      user = novo;
      if (!sessaoOk){ sessaoOk = true; sincronizar(); }
      return;
    }
    sessaoOk = !!novo;
    if (!novo) limparCache();
    user = novo; pronto = false; tab = "inicio"; db = {metas:[],aportes:[],perfil:{ganho:0,percentual:20}}; fechar();
    if (canal){ sb.removeChannel(canal); canal=null; }
    render();
    if (user) sincronizar();
  }));
  document.addEventListener("visibilitychange", () => { if (!document.hidden && user && sessaoOk) carregar(); });
} else if (cloud) toast(T("erro"));

// instalação como aplicativo
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(()=>{});
