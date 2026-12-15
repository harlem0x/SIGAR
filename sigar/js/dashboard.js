/* SIGAR – Painel, navegação e lista de usuários */
/* painel */
const NAV=[['painel','home','Painel'],['reunioes','cal','Reuniões'],['convocacoes','send','Convocações'],['docs','folder','Documentos e Histórico'],['usuarios','users','Usuários']];
const toast=t=>{const el=$('#toast');el.textContent=t;el.classList.add('on');clearTimeout(toast.t);toast.t=setTimeout(()=>el.classList.remove('on'),2400)};
let cur=null,view='painel';

function showApp(){
  cur=getUsers().find(u=>u.user===getSess());
  if(!cur){setSess(null);return showAuth()}
  document.body.classList.remove('auth');$('#auth').hidden=true;$('#app').hidden=false;
  $('#hello').textContent='Olá, '+cur.nome;$('#me-n').textContent=cur.nome.split(' ')[0];$('#me-p').textContent=cur.perfil;
  $('#exit').innerHTML=ic('out')+'Sair';
  go('painel');window.scrollTo(0,0);
}
function showAuth(){document.body.classList.add('auth');$('#app').hidden=true;$('#auth').hidden=false;tab(false)}
$('#exit').onclick=()=>{setSess(null);cur=null;showAuth()};

function go(v){
  view=v;
  $('#nav').innerHTML=NAV.map(([k,i,t])=>`<button data-k="${k}" ${k===v?'aria-current="page"':''}>${ic(i)}${t}</button>`).join('');
  $('#nav').querySelectorAll('button').forEach(b=>b.onclick=()=>go(b.dataset.k));
  const el=$('#view');
  if(v==='painel')el.innerHTML=painel();
  else if(v==='usuarios')el.innerHTML=usuarios();
  else el.innerHTML=`<div class="panel" style="margin-top:24px"><h3>${NAV.find(n=>n[0]===v)[2]}</h3><p>Esta área ainda está em desenvolvimento.</p></div>`;
  el.querySelectorAll('[data-act]').forEach(b=>b.onclick=()=>b.dataset.act==='usuarios'?go('usuarios'):toast(b.dataset.act+': em desenvolvimento'));
}
function painel(){
  const st=[['cal','Total de Reuniões',22],['clock','Próximas Reuniões',5],['check','Reuniões Realizadas',17],['mail','Convocações Pendentes',3]];
  const ms=[['17','DEZ','Reunião do Projeto SIGAR','14h00 • Sala 101'],['18','DEZ','Reunião Geral da Equipe','15h30 • Online'],['21','DEZ','Planejamento Acadêmico','10h00 • Sala 102']];
  const ac=[['Ata da reunião do Projeto SIGAR foi gerada','Hoje, 16:20'],['Convocação enviada para 12 participantes','Hoje, 15:45'],['Transcrição da reunião importada','Ontem, 17:30']];
  const bt=[['cal','Agendar Reunião'],['folder','Ver Documentos'],['mic','Consultar Transcrições'],['users','Gerenciar Usuários']];
  return `<div class="stats">${st.map(s=>`<div class="stat">${ic(s[0],40)}<div><span>${s[1]}</span><b>${s[2]}</b></div></div>`).join('')}</div>
  <div class="two">
    <div class="panel"><h3>${ic('cal')}Próximas Reuniões</h3>${ms.map(m=>`<div class="meet"><div class="date">${m[0]}<small>${m[1]}</small></div><div><b>${esc(m[2])}</b><br><small>${esc(m[3])}</small></div><span class="tag">Confirmada</span></div>`).join('')}</div>
    <div class="panel"><h3>${ic('doc')}Atividade Recente</h3>${ac.map(a=>`<div class="act">${esc(a[0])}<small>${a[1]}</small></div>`).join('')}</div>
  </div>
  <div class="actions">${bt.map(b=>`<button data-act="${b[1]==='Gerenciar Usuários'?'usuarios':b[1]}">${ic(b[0],24)}${b[1]}</button>`).join('')}</div>
  <p class="note">Reuniões e atividades são dados de demonstração. Os usuários são reais e ficam salvos neste navegador.</p>`;
}
function usuarios(){
  const us=getUsers();
  return `<div class="panel" style="margin-top:24px"><h3>${ic('users')}Usuários cadastrados (${us.length})</h3><div class="wrap"><table><tr><th>Nome</th><th>Usuário</th><th>E-mail</th><th>Perfil</th></tr>${us.map(u=>`<tr><td>${esc(u.nome)}</td><td>${esc(u.user)}</td><td>${esc(u.email)}</td><td>${esc(u.perfil)}</td></tr>`).join('')}</table></div></div>`;
}
