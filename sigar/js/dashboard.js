/* SIGAR – Painel principal, navegação, gestão de usuários, tema e modal */
const NAV=[
  ['painel','home','Painel'],
  ['reunioes','cal','Reuniões'],
  ['convocacoes','send','Convocações'],
  ['setores','building','Setores e Cargos'],
  ['docs','folder','Documentos e Histórico'],
  ['usuarios','users','Usuários']
];

const toast=t=>{
  const el=$('#toast');
  el.textContent=t;
  el.classList.add('on');
  clearTimeout(toast.t);
  toast.t=setTimeout(()=>el.classList.remove('on'),2800);
};

let cur=null,view='painel';
const userFilter={q:'',setor:'todos',cargo:'todos'};

/* Modal global */
function openModal(title,bodyHtml){
  $('#modal-title').textContent=title;
  $('#modal-body').innerHTML=bodyHtml;
  $('#modal-close').innerHTML=ic('x',18);
  $('#modal-bg').hidden=false;
  const firstInput=$('#modal-body input, #modal-body select, #modal-body textarea');
  if(firstInput)setTimeout(()=>firstInput.focus(),30);
}
function closeModal(){
  $('#modal-bg').hidden=true;
  $('#modal-body').innerHTML='';
}
$('#modal-close').onclick=closeModal;
$('#modal-bg').onclick=e=>{if(e.target===$('#modal-bg'))closeModal()};
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!$('#modal-bg').hidden)closeModal()});

/* Tema claro/escuro */
function updateThemeButton(){
  const btn=$('#theme-btn');
  if(!btn)return;
  const isDark=document.documentElement.getAttribute('data-theme')==='dark'||(!document.documentElement.getAttribute('data-theme')&&window.matchMedia('(prefers-color-scheme:dark)').matches);
  btn.innerHTML=ic(isDark?'sun':'moon',18);
  btn.title=isDark?'Mudar para tema claro':'Mudar para tema escuro';
}
$('#theme-btn').onclick=()=>{
  const curAttr=document.documentElement.getAttribute('data-theme');
  const isDark=curAttr==='dark'||(!curAttr&&window.matchMedia('(prefers-color-scheme:dark)').matches);
  setTheme(isDark?'light':'dark');
  updateThemeButton();
};

/* Sino de notificações e configuração de e-mail */
$('#bell-btn').onclick=()=>go('convocacoes');
$('#email-cfg-btn').onclick=()=>openEmailConfigModal();

function updateSidebarUser(){
  if(!cur)return;
  $('#hello').textContent='Olá, '+cur.nome;
  $('#hello-sub').textContent=`${cur.setor||'Geral'} • ${cur.cargo||cur.perfil||'Membro'}`;
  $('#me-n').textContent=cur.nome.split(' ')[0];
  $('#me-p').textContent=cur.cargo||cur.perfil||'';
  $('#me-s').textContent=cur.setor||'';
}

function showApp(){
  cur=getUsers().find(u=>u.user===getSess());
  if(!cur){setSess(null);return showAuth()}
  document.body.classList.remove('auth');
  $('#auth').hidden=true;
  $('#app').hidden=false;
  updateSidebarUser();
  updateThemeButton();
  $('#exit').innerHTML=ic('out')+'Sair';
  startReminderWatcher();
  refreshEmailStatus();
  go('painel');
  updateBellBadge();
  window.scrollTo(0,0);
}

function showAuth(){
  if(reminderTimer){clearInterval(reminderTimer);reminderTimer=null;}
  document.body.classList.add('auth');
  $('#app').hidden=true;
  $('#auth').hidden=false;
  refreshAuthOrgSelects();
  tab(false);
}

$('#exit').onclick=()=>{setSess(null);cur=null;showAuth()};

function renderCurrentViewKeepFocus(selector){
  const prev=$(selector);
  const pos=prev?prev.selectionStart:null;
  go(view);
  const next=$(selector);
  if(next){
    next.focus();
    if(pos!==null)try{next.setSelectionRange(pos,pos)}catch{}
  }
}

function go(v){
  view=v;
  const unread=getUnreadCount();
  $('#nav').innerHTML=NAV.map(([k,i,t])=>`
    <button data-k="${k}" ${k===v?'aria-current="page"':''}>
      ${ic(i)}<span>${t}</span>
      ${k==='convocacoes'?`<span class="nav-badge" ${unread?'':'hidden'}>${unread>99?'99+':unread}</span>`:''}
    </button>`).join('');
  $('#nav').querySelectorAll('button').forEach(b=>b.onclick=()=>go(b.dataset.k));

  const el=$('#view');
  if(v==='painel'){
    el.innerHTML=painel();
    bindPainel(el);
  }else if(v==='reunioes'){
    el.innerHTML=renderMeetingsView();
    bindMeetingsView(el);
  }else if(v==='convocacoes'){
    el.innerHTML=renderRemindersView();
    bindRemindersView(el);
  }else if(v==='setores'){
    el.innerHTML=renderSectorsView();
    bindSectorsView(el);
  }else if(v==='docs'){
    el.innerHTML=renderDocsView();
    bindDocsView(el);
  }else if(v==='usuarios'){
    if(window._usersSectorFilter){
      userFilter.setor=window._usersSectorFilter;
      userFilter.cargo='todos';
      window._usersSectorFilter=null;
    }
    el.innerHTML=usuarios();
    bindUsuarios(el);
  }
  updateBellBadge();
}

/* ================= PAINEL DINÂMICO ================= */
function painel(){
  const meetings=getMeetings();
  const sectors=getSectors();
  const users=getUsers();
  const activities=getActivities();
  const now=Date.now();

  const upcoming=meetings
    .filter(m=>m.status==='Agendada')
    .sort((a,b)=>(parseMeetingDate(a.data,a.hora)?.getTime()||0)-(parseMeetingDate(b.data,b.hora)?.getTime()||0));
  const doneCount=meetings.filter(m=>m.status==='Realizada').length;
  const pendingInvites=upcoming.filter(m=>cur&&(m.participantes||[]).some(p=>p.user===cur.user&&p.status==='Pendente')).length;
  const unreadRems=getUnreadCount();

  const st=[
    ['cal','Total de Reuniões',meetings.length],
    ['clock','Próximas Reuniões',upcoming.length],
    ['check','Reuniões Realizadas',doneCount],
    ['bell','Lembretes / Pendências',unreadRems+pendingInvites]
  ];

  const bt=[
    ['cal','Agendar Reunião','new-meet'],
    ['send','Enviar Lembretes','convocacoes'],
    ['building','Setores e Cargos','setores'],
    ['users','Gerenciar Usuários','usuarios'],
    ['folder','Atas e Documentos','docs']
  ];

  return `
    <div class="stats">
      ${st.map(s=>`<div class="stat">${ic(s[0],38)}<div><span>${s[1]}</span><b>${s[2]}</b></div></div>`).join('')}
    </div>

    <div class="two">
      <div class="panel">
        <div class="btn-row" style="justify-content:space-between;margin-bottom:8px">
          <h3 style="margin:0">${ic('cal')}Próximas Reuniões</h3>
          <button type="button" class="btn-s btn-sm" data-dash-act="new-meet">${ic('plus',14)}Agendar</button>
        </div>
        ${upcoming.length?upcoming.slice(0,4).map(m=>{
          const dt=fmtDateShort(m.data);
          const cnt=(m.participantes||[]).length;
          const isSoon=(parseMeetingDate(m.data,m.hora)?.getTime()||Infinity)-now<=86400000;
          return `
            <div class="meet">
              <div class="date">${dt.dia}<small>${dt.mes}</small></div>
              <div class="meet-info">
                <b>${esc(m.titulo)}</b>
                <small>${esc(m.hora)} • ${esc(m.modalidade||'Presencial')}${m.local?' • '+esc(m.local):''} • ${cnt} convocado(s)</small>
              </div>
              <div class="btn-row">
                <span class="tag ${isSoon?'tag-warn':''}">${isSoon?'Em breve':'Agendada'}</span>
                <button type="button" class="icon-btn" style="width:32px;height:32px" data-dash-rem="${esc(m.id)}" title="Enviar lembrete">${ic('send',14)}</button>
              </div>
            </div>`;
        }).join(''):`
          <div class="empty">
            <p>Nenhuma reunião agendada ainda.</p>
            <button type="button" class="btn-p btn-sm" data-dash-act="new-meet">${ic('plus',15)}Marcar primeira reunião</button>
          </div>`}
      </div>

      <div class="panel">
        <h3>${ic('doc')}Atividade Recente</h3>
        ${activities.length?activities.slice(0,6).map(a=>`
          <div class="act">${esc(a.texto)}<small>${fmtRelTime(a.criadoEm)}</small></div>`).join(''):`
          <div class="empty"><p>As ações de cadastro, setores, reuniões e lembretes aparecerão aqui.</p></div>`}
      </div>
    </div>

    <div class="panel panel-top">
      <div class="btn-row" style="justify-content:space-between;margin-bottom:10px">
        <h3 style="margin:0">${ic('building')}Pessoas Cadastradas por Setor (${users.length})</h3>
        <button type="button" class="btn-s btn-sm" data-dash-act="setores">Configurar setores</button>
      </div>
      <div class="part-chips">
        ${sectors.map(s=>{
          const cnt=users.filter(u=>u.setorId===s.id).length;
          return `<button type="button" class="chip" data-dash-sec="${esc(s.id)}" style="cursor:pointer"><b>${esc(s.nome)}</b> <small>${cnt} pessoa(s) • ${(s.cargos||[]).length} cargo(s)</small></button>`;
        }).join('')}
      </div>
    </div>

    <div class="actions">
      ${bt.map(b=>`<button type="button" data-dash-act="${b[2]}">${ic(b[0],22)}${b[1]}</button>`).join('')}
    </div>
    <p class="note">Todos os setores, cargos, pessoas, reuniões, lembretes e atas ficam salvos localmente neste navegador.</p>
  `;
}

function bindPainel(root){
  $$('[data-dash-act]',root).forEach(b=>b.onclick=()=>{
    const a=b.dataset.dashAct;
    if(a==='new-meet')openMeetingModal();
    else go(a);
  });
  $$('[data-dash-rem]',root).forEach(b=>b.onclick=()=>openQuickReminderModal(b.dataset.dashRem));
  $$('[data-dash-sec]',root).forEach(b=>b.onclick=()=>{
    window._usersSectorFilter=b.dataset.dashSec;
    go('usuarios');
  });
}

/* ================= GESTÃO DE USUÁRIOS (POR SETOR E CARGO) ================= */
function usuarios(){
  const us=getUsers();
  const sectors=getSectors();
  const selSectorObj=userFilter.setor!=='todos'?findSector(userFilter.setor):null;
  const cargosOpts=selSectorObj?(selSectorObj.cargos||[]):[];

  const q=userFilter.q.trim().toLowerCase();
  const filtered=us.filter(u=>{
    if(userFilter.setor!=='todos'&&u.setorId!==userFilter.setor)return false;
    if(userFilter.cargo!=='todos'&&u.cargoId!==userFilter.cargo)return false;
    if(q){
      const hay=`${u.nome} ${u.user} ${u.email} ${u.telefone||''} ${u.setor} ${u.cargo}`.toLowerCase();
      if(!hay.includes(q))return false;
    }
    return true;
  });

  return `
    <div class="sec-head">
      <div>
        <h2>${ic('users',22)}Usuários Cadastrados (${filtered.length}${filtered.length!==us.length?' de '+us.length:''})</h2>
        <p>Pessoas vinculadas a cada setor e cargo para marcação de reuniões e envio de lembretes.</p>
      </div>
      <div class="btn-row">
        <button type="button" class="btn-p" id="btn-add-user">${ic('plus',18)}Cadastrar Pessoa</button>
      </div>
    </div>

    <div class="toolbar">
      <div class="search-box">
        ${ic('search',17)}
        <input id="u-search" class="inp" type="search" value="${esc(userFilter.q)}" placeholder="Buscar por nome, usuário, e-mail, setor ou cargo...">
      </div>
      <select id="u-f-setor" class="sel" aria-label="Filtrar por setor">
        <option value="todos">Todos os setores</option>
        ${sectors.map(s=>`<option value="${esc(s.id)}" ${userFilter.setor===s.id?'selected':''}>${esc(s.nome)}</option>`).join('')}
      </select>
      <select id="u-f-cargo" class="sel" aria-label="Filtrar por cargo" ${selSectorObj?'':'disabled'}>
        <option value="todos">${selSectorObj?'Todos os cargos do setor':'Selecione um setor p/ cargo'}</option>
        ${cargosOpts.map(c=>`<option value="${esc(c.id)}" ${userFilter.cargo===c.id?'selected':''}>${esc(c.nome)}</option>`).join('')}
      </select>
    </div>

    <div class="panel">
      ${filtered.length?`
      <div class="wrap">
        <table>
          <tr><th>Nome</th><th>Setor</th><th>Cargo</th><th>E-mail</th><th>WhatsApp</th><th>Ações</th></tr>
          ${filtered.map(u=>`
            <tr>
              <td><b>${esc(u.nome)}</b><br><small style="color:var(--mut)">@${esc(u.user)}${cur&&u.user===cur.user?' (você)':''}</small></td>
              <td><span class="tag">${esc(u.setor||'Geral')}</span></td>
              <td>${esc(u.cargo||u.perfil||'Membro')}</td>
              <td>${esc(u.email)}</td>
              <td>${u.telefone?esc(u.telefone):'<small style="color:var(--mut)">Não informado</small>'}</td>
              <td>
                <div class="btn-row">
                  <button type="button" class="btn-s btn-sm" data-edit-user="${esc(u.user)}">${ic('edit',14)}Editar</button>
                  ${cur&&u.user!==cur.user?`<button type="button" class="btn-d btn-sm" data-del-user="${esc(u.user)}">${ic('trash',14)}</button>`:''}
                </div>
              </td>
            </tr>`).join('')}
        </table>
      </div>`:'<div class="empty"><p>Nenhuma pessoa encontrada para os filtros selecionados.</p></div>'}
    </div>
  `;
}

function bindUsuarios(root){
  const bAdd=$('#btn-add-user',root);
  if(bAdd)bAdd.onclick=()=>openUserModal();

  const sInp=$('#u-search',root);
  if(sInp)sInp.oninput=e=>{userFilter.q=e.target.value;renderCurrentViewKeepFocus('#u-search')};

  const fSec=$('#u-f-setor',root);
  if(fSec)fSec.onchange=e=>{userFilter.setor=e.target.value;userFilter.cargo='todos';go('usuarios')};

  const fCar=$('#u-f-cargo',root);
  if(fCar)fCar.onchange=e=>{userFilter.cargo=e.target.value;go('usuarios')};

  $$('[data-edit-user]',root).forEach(b=>b.onclick=()=>openUserModal(b.dataset.editUser));
  $$('[data-del-user]',root).forEach(b=>b.onclick=()=>{
    const uname=b.dataset.delUser;
    const u=getUsers().find(x=>x.user===uname);
    if(!u)return;
    if(!confirm(`Remover "${u.nome}" do cadastro?`))return;
    saveUsers(getUsers().filter(x=>x.user!==uname));
    logActivity(`Cadastro de ${u.nome} foi removido`);
    toast('Usuário removido.');
    go('usuarios');
  });
}

function openUserModal(username=null){
  const existing=username?getUsers().find(u=>u.user===username):null;
  const html=`
    <form id="f-user-modal">
      <div class="form-grid">
        <div class="fgroup full">
          <label for="um-nome">Nome completo *</label>
          <input id="um-nome" class="inp" value="${esc(existing?existing.nome:'')}" required>
        </div>
        <div class="fgroup">
          <label for="um-user">Usuário *</label>
          <input id="um-user" class="inp" value="${esc(existing?existing.user:'')}" ${existing?'disabled':''} placeholder="sem espaços (ex.: maria.silva)" required>
        </div>
        <div class="fgroup">
          <label for="um-email">E-mail *</label>
          <input id="um-email" class="inp" type="email" value="${esc(existing?existing.email:'')}" required>
        </div>
        <div class="fgroup">
          <label for="um-tel">WhatsApp / Telefone</label>
          <input id="um-tel" class="inp" type="tel" value="${esc(existing?existing.telefone||'':'')}" placeholder="(86) 99999-0000">
        </div>
        <div class="fgroup">
          <label for="um-setor">Setor / Área *</label>
          <select id="um-setor" class="sel"></select>
        </div>
        <div class="fgroup full">
          <label for="um-cargo">Cargo na Área *</label>
          <select id="um-cargo" class="sel"></select>
        </div>
        ${!existing?`
        <div class="fgroup full">
          <label for="um-pw">Senha inicial (mínimo 8 caracteres) *</label>
          <input id="um-pw" class="inp" type="password" placeholder="Defina uma senha para acesso da pessoa" required>
        </div>`:''}
      </div>
      <div class="modal-foot">
        <button type="button" class="btn-s" id="m-cancel">Cancelar</button>
        <button type="submit" class="btn-p">${ic('check',16)}${existing?'Salvar alterações':'Cadastrar pessoa'}</button>
      </div>
    </form>
  `;
  openModal(existing?'Editar Cadastro da Pessoa':'Cadastrar Pessoa por Setor e Cargo',html);
  $('#m-cancel').onclick=closeModal;

  const sEl=$('#um-setor'),cEl=$('#um-cargo');
  populateSectorAndRoleSelects(sEl,cEl,existing?.setorId||'',existing?.cargoId||'');
  sEl.onchange=()=>populateRoleSelect(sEl,cEl);

  $('#f-user-modal').onsubmit=async e=>{
    e.preventDefault();
    const nome=$('#um-nome').value.trim();
    const user=existing?existing.user:$('#um-user').value.trim().toLowerCase();
    const email=$('#um-email').value.trim().toLowerCase();
    const telefone=$('#um-tel').value.trim();
    const setorObj=findSector(sEl.value);
    const cargoObj=findRole(sEl.value,cEl.value);

    if(!nome||!user||!email)return toast('Preencha nome, usuário e e-mail.');
    if(!/^[a-z0-9._-]{3,}$/.test(user))return toast('Usuário inválido (mín. 3 caracteres, sem espaços).');
    if(!/^\S+@\S+\.\S+$/.test(email))return toast('Digite um e-mail válido.');
    if(!setorObj||!cargoObj)return toast('Selecione um setor e um cargo válidos.');

    const users=getUsers();
    if(!existing&&users.some(u=>u.user===user))return toast('Esse usuário já existe.');
    if(users.some(u=>u.email===email&&u.user!==user))return toast('Esse e-mail já está em uso.');

    if(existing){
      const idx=users.findIndex(u=>u.user===existing.user);
      users[idx]={
        ...users[idx],
        nome,email,telefone,
        setorId:setorObj.id,setor:setorObj.nome,
        cargoId:cargoObj.id,cargo:cargoObj.nome,
        perfil:cargoObj.nome
      };
      saveUsers(users);
      if(cur&&cur.user===existing.user){
        cur=users[idx];
        updateSidebarUser();
      }
      logActivity(`Cadastro de ${nome} atualizado (${setorObj.nome} • ${cargoObj.nome})`);
      toast('Cadastro atualizado!');
    }else{
      const pw=$('#um-pw').value;
      if(pw.length<8)return toast('A senha precisa ter pelo menos 8 caracteres.');
      if(!window.crypto||!crypto.subtle)return toast('Navegador sem suporte a crypto.subtle neste contexto.');
      const salt=crypto.getRandomValues(new Uint8Array(16));
      users.push({
        nome,user,email,telefone,
        setorId:setorObj.id,setor:setorObj.nome,
        cargoId:cargoObj.id,cargo:cargoObj.nome,
        perfil:cargoObj.nome,
        salt:b64(salt),
        hash:await hash(pw,salt),
        criado:new Date().toISOString()
      });
      saveUsers(users);
      logActivity(`${nome} cadastrado(a) em ${setorObj.nome} (${cargoObj.nome})`);
      toast('Pessoa cadastrada com sucesso!');
    }
    closeModal();
    go('usuarios');
  };
}
