/* SIGAR – Painel Principal, Navegação RBAC, Usuários (Exclusivo TI) e Trilha de Auditoria (RNF002) */

const toast = t => {
  const el = $('#toast');
  el.textContent = t;
  el.classList.add('on');
  clearTimeout(toast.t);
  toast.t = setTimeout(() => el.classList.remove('on'), 3200);
};

let view = 'painel';
const userFilter = { q: '', setor: 'todos' };

function openModal(title, bodyHtml) {
  $('#modal-title').textContent = title;
  $('#modal-body').innerHTML = bodyHtml;
  $('#modal-close').innerHTML = ic('x', 18);
  $('#modal-bg').hidden = false;
  const firstInput = $('#modal-body input, #modal-body select, #modal-body textarea');
  if (firstInput) setTimeout(() => firstInput.focus(), 30);
}
function closeModal() {
  $('#modal-bg').hidden = true;
  $('#modal-body').innerHTML = '';
}
$('#modal-close').onclick = closeModal;
$('#modal-bg').onclick = e => { if (e.target === $('#modal-bg')) closeModal(); };
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('#modal-bg').hidden) closeModal(); });

function updateThemeButton() {
  const btn = $('#theme-btn');
  if (!btn) return;
  const isDark = document.documentElement.getAttribute('data-theme') === 'dark' ||
    (!document.documentElement.getAttribute('data-theme') && window.matchMedia('(prefers-color-scheme:dark)').matches);
  btn.innerHTML = ic(isDark ? 'sun' : 'moon', 18);
  btn.title = isDark ? 'Mudar para tema claro' : 'Mudar para tema escuro';
}
$('#theme-btn').onclick = () => {
  const curAttr = document.documentElement.getAttribute('data-theme');
  const isDark = curAttr === 'dark' || (!curAttr && window.matchMedia('(prefers-color-scheme:dark)').matches);
  setTheme(isDark ? 'light' : 'dark');
  updateThemeButton();
};

$('#bell-btn').onclick = () => go('convocacoes');
$('#email-cfg-btn').onclick = () => openEmailConfigModal();

function updateSidebarUser() {
  const u = appState.user;
  if (!u) return;
  $('#hello').textContent = 'Olá, ' + u.fullName;
  $('#hello-sub').textContent = `${u.profileName} • ${u.sectorName} • ${u.jobRoleName}`;
  $('#me-n').textContent = u.fullName.split(' ')[0];
  $('#me-p').textContent = u.profileName;
  $('#me-s').textContent = u.sectorName;
}

async function showApp() {
  try {
    await refreshCoreData();
    await Promise.all([refreshDashboardData(), refreshMeetingsData(), refreshMinutesData(), refreshEmailStatus()]);
  } catch (ex) {
    toast(ex.message);
    return showAuth();
  }
  document.body.classList.remove('auth');
  $('#auth').hidden = true;
  $('#app').hidden = false;
  updateSidebarUser();
  updateThemeButton();
  updateEmailStatusButton();
  $('#exit').innerHTML = ic('out') + 'Sair';
  go('painel');
  updateBellBadge();
  window.scrollTo(0, 0);
}

function showAuth() {
  document.body.classList.add('auth');
  $('#app').hidden = true;
  $('#auth').hidden = false;
  authTab(false);
}

$('#exit').onclick = async () => {
  try { await apiRequest('/api/auth/logout', { method: 'POST', silentAuthRedirect: true }); } catch {}
  appState.user = null;
  showAuth();
};

function renderCurrentViewKeepFocus(selector) {
  const prev = $(selector);
  const pos = prev ? prev.selectionStart : null;
  renderViewOnly(view);
  const next = $(selector);
  if (next) {
    next.focus();
    if (pos !== null) try { next.setSelectionRange(pos, pos); } catch {}
  }
}

function getNavItems() {
  const items = [
    ['painel', 'home', 'Painel'],
    ['reunioes', 'cal', 'Reuniões'],
    ['convocacoes', 'send', 'Convocações'],
    ['docs', 'folder', 'Acervo de Atas'],
    ['setores', 'building', 'Colegiados e Setores'],
    ['usuarios', 'users', 'Usuários']
  ];
  if (can('audit:read')) {
    items.push(['auditoria', 'lock', 'Auditoria (RNF002)']);
  }
  return items;
}

async function go(v) {
  view = v;
  try {
    if (v === 'painel') await Promise.all([refreshDashboardData(), refreshNotificationsData()]);
    else if (v === 'reunioes') await refreshMeetingsData();
    else if (v === 'docs') await refreshMinutesData();
    else if (v === 'convocacoes') await Promise.all([refreshMeetingsData(), refreshNotificationsData()]);
    else if (v === 'auditoria') await refreshAuditLogsData();
  } catch (ex) {
    toast(ex.message);
  }
  renderViewOnly(v);
}

function renderViewOnly(v) {
  const unread = getUnreadCount();
  const navItems = getNavItems();
  $('#nav').innerHTML = navItems.map(([k, i, t]) => `
    <button data-k="${k}" ${k === v || (v === 'sessao' && k === 'reunioes') ? 'aria-current="page"' : ''}>
      ${ic(i)}<span>${t}</span>
      ${k === 'convocacoes' ? `<span class="nav-badge" ${unread ? '' : 'hidden'}>${unread > 99 ? '99+' : unread}</span>` : ''}
    </button>`).join('');
  $('#nav').querySelectorAll('button').forEach(b => b.onclick = () => go(b.dataset.k));

  const el = $('#view');
  if (v === 'painel') {
    el.innerHTML = renderPainelView();
    bindPainelView(el);
  } else if (v === 'reunioes') {
    el.innerHTML = renderMeetingsView();
    bindMeetingsView(el);
  } else if (v === 'sessao') {
    el.innerHTML = renderSessionView();
    bindSessionView(el);
  } else if (v === 'convocacoes') {
    el.innerHTML = renderRemindersView();
    bindRemindersView(el);
  } else if (v === 'setores') {
    el.innerHTML = renderSectorsView();
    bindSectorsView(el);
  } else if (v === 'docs') {
    el.innerHTML = renderDocsView();
    bindDocsView(el);
  } else if (v === 'usuarios') {
    el.innerHTML = renderUsersView();
    bindUsersView(el);
  } else if (v === 'auditoria') {
    el.innerHTML = renderAuditView();
  }
  updateBellBadge();
}

/* ================= PAINEL ================= */
function renderPainelView() {
  const d = appState.dashboard || { stats: {}, upcoming: [], recentActivities: [] };
  const s = d.stats || {};
  const st = [
    ['cal', 'Reuniões Visíveis', s.totalMeetings || 0],
    ['clock', 'Próximas / Ativas', s.upcomingMeetings || 0],
    ['lock', 'Atas Pendentes de Assinatura', s.pendingSignatures || 0],
    ['bell', 'Notificações Não Lidas', s.unreadNotifications || 0]
  ];

  return `
    <div class="stats">
      ${st.map(x => `<div class="stat">${ic(x[0], 38)}<div><span>${x[1]}</span><b>${x[2]}</b></div></div>`).join('')}
    </div>

    <div class="two">
      <div class="panel">
        <div class="btn-row" style="justify-content:space-between;margin-bottom:8px">
          <h3 style="margin:0">${ic('cal')}Próximas Reuniões</h3>
          ${can('meetings:create') ? `<button type="button" class="btn-s btn-sm" data-dash-act="new-meet">${ic('plus', 14)}Agendar</button>` : ''}
        </div>
        ${(d.upcoming || []).length ? d.upcoming.map(m => {
          const dt = fmtDateShort(m.meetingDate);
          return `
            <div class="meet">
              <div class="date">${dt.dia}<small>${dt.mes}</small></div>
              <div class="meet-info">
                <b>${esc(m.title)}</b>
                <small>${esc(m.colegiadoCode)} • ${esc(m.meetingTime)} • ${esc(m.modality)} • ${m.participants.length} convocado(s)</small>
              </div>
              <button type="button" class="btn-s btn-sm" data-dash-open="${esc(m.id)}">Abrir</button>
            </div>`;
        }).join('') : '<div class="empty"><p>Nenhuma reunião próxima agendada.</p></div>'}
      </div>

      <div class="panel">
        <h3>${ic('lock')}Últimos Eventos de Auditoria</h3>
        ${(d.recentActivities || []).length ? d.recentActivities.map(a => `
          <div class="act"><b>${esc(a.action)}</b> (${esc(a.entity_type)}) — @${esc(a.actor_username)}<small>${fmtRelTime(a.created_at)}</small></div>`).join('')
          : '<div class="empty"><p>Nenhuma atividade registrada ainda.</p></div>'}
      </div>
    </div>
    <p class="note">Persistência ativa em banco relacional SQLite via API autenticada com controle RBAC/ABAC e logs imutáveis.</p>`;
}

function bindPainelView(root) {
  $$('[data-dash-act]', root).forEach(b => b.onclick = () => {
    if (b.dataset.dashAct === 'new-meet') openMeetingModal();
    else go(b.dataset.dashAct);
  });
  $$('[data-dash-open]', root).forEach(b => b.onclick = () => openMeetingWorkspace(b.dataset.dashOpen, 'freq'));
}

/* ================= USUÁRIOS (GESTÃO EXCLUSIVA TI_ADMIN) ================= */
function renderUsersView() {
  const us = appState.users || [];
  const sectors = appState.sectors || [];
  const canManage = can('users:manage');
  const q = userFilter.q.trim().toLowerCase();

  const filtered = us.filter(u => {
    if (userFilter.setor !== 'todos' && u.sectorId !== userFilter.setor) return false;
    if (q) {
      const hay = `${u.fullName} ${u.username} ${u.email} ${u.sectorName} ${u.jobRoleName} ${u.profileName}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  return `
    <div class="sec-head">
      <div>
        <h2>${ic('users', 22)}Usuários e Perfis RBAC (${filtered.length})</h2>
        <p>${canManage ? 'Como TI / Administrador, você gerencia contas e atribui os 8 perfis RBAC.' : 'Visualização do diretório institucional (edição exclusiva da TI).'}</p>
      </div>
      ${canManage ? `<div class="btn-row"><button type="button" class="btn-p" id="btn-add-user">${ic('plus', 18)}Cadastrar Usuário</button></div>` : ''}
    </div>

    <div class="toolbar">
      <div class="search-box">
        ${ic('search', 17)}
        <input id="u-search" class="inp" type="search" value="${esc(userFilter.q)}" placeholder="Buscar por nome, usuário, e-mail ou perfil RBAC...">
      </div>
      <select id="u-f-setor" class="sel">
        <option value="todos">Todos os setores</option>
        ${sectors.map(s => `<option value="${esc(s.id)}" ${userFilter.setor === s.id ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}
      </select>
    </div>

    <div class="panel">
      <div class="wrap">
        <table>
          <tr><th>Nome / Usuário</th><th>Perfil RBAC</th><th>Setor / Cargo</th><th>E-mail</th><th>Status</th>${canManage ? '<th>Ações</th>' : ''}</tr>
          ${filtered.map(u => `
            <tr>
              <td><b>${esc(u.fullName)}</b><br><small style="color:var(--mut)">@${esc(u.username)}${u.id === appState.user?.id ? ' (você)' : ''}</small></td>
              <td><span class="tag tag-info">${esc(u.profileName)}</span></td>
              <td>${esc(u.sectorName)}<br><small style="color:var(--mut)">${esc(u.jobRoleName)}</small></td>
              <td>${esc(u.email)}</td>
              <td>${u.isActive ? '<span class="tag">Ativo</span>' : '<span class="tag tag-err">Inativo</span>'}</td>
              ${canManage ? `
                <td>
                  <div class="btn-row">
                    <button type="button" class="btn-s btn-sm" data-edit-user="${esc(u.id)}">${ic('edit', 14)}Editar</button>
                    ${u.id !== appState.user?.id && u.isActive ? `<button type="button" class="btn-d btn-sm" data-del-user="${esc(u.id)}">${ic('trash', 14)}</button>` : ''}
                  </div>
                </td>` : ''}
            </tr>`).join('')}
        </table>
      </div>
    </div>`;
}

function bindUsersView(root) {
  const bAdd = $('#btn-add-user', root);
  if (bAdd) bAdd.onclick = () => openUserModal();
  const sInp = $('#u-search', root);
  if (sInp) sInp.oninput = e => { userFilter.q = e.target.value; renderCurrentViewKeepFocus('#u-search'); };
  const fSec = $('#u-f-setor', root);
  if (fSec) fSec.onchange = e => { userFilter.setor = e.target.value; go('usuarios'); };

  $$('[data-edit-user]', root).forEach(b => b.onclick = () => openUserModal(b.dataset.editUser));
  $$('[data-del-user]', root).forEach(b => b.onclick = async () => {
    if (!confirm('Desativar este usuário?')) return;
    try {
      await apiRequest(`/api/users/${b.dataset.delUser}`, { method: 'DELETE' });
      toast('Usuário desativado.');
      await refreshCoreData();
      go('usuarios');
    } catch (ex) { toast(ex.message); }
  });
}

function openUserModal(userId = null) {
  const existing = userId ? appState.users.find(u => u.id === userId) : null;
  const sectors = appState.sectors || [];
  const profiles = appState.profiles || [];
  const initSectorId = existing?.sectorId || sectors[0]?.id || '';

  const html = `
    <form id="f-user-modal">
      <div class="form-grid">
        <div class="fgroup full">
          <label for="um-nome">Nome completo *</label>
          <input id="um-nome" class="inp" value="${esc(existing ? existing.fullName : '')}" required>
        </div>
        <div class="fgroup">
          <label for="um-user">Usuário *</label>
          <input id="um-user" class="inp" value="${esc(existing ? existing.username : '')}" ${existing ? 'disabled' : ''} required>
        </div>
        <div class="fgroup">
          <label for="um-email">E-mail institucional *</label>
          <input id="um-email" class="inp" type="email" value="${esc(existing ? existing.email : '')}" required>
        </div>
        <div class="fgroup">
          <label for="um-tel">WhatsApp / Telefone</label>
          <input id="um-tel" class="inp" value="${esc(existing ? existing.phone : '')}">
        </div>
        <div class="fgroup">
          <label for="um-prof">Perfil RBAC *</label>
          <select id="um-prof" class="sel">
            ${profiles.map(p => `<option value="${esc(p.code)}" ${(existing?.profileCode || 'PARTICIPANTE') === p.code ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}
          </select>
        </div>
        <div class="fgroup">
          <label for="um-setor">Setor *</label>
          <select id="um-setor" class="sel">
            ${sectors.map(s => `<option value="${esc(s.id)}" ${s.id === initSectorId ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}
          </select>
        </div>
        <div class="fgroup">
          <label for="um-cargo">Cargo organizacional *</label>
          <select id="um-cargo" class="sel"></select>
        </div>
        <div class="fgroup full">
          <label for="um-pw">${existing ? 'Redefinir senha (opcional — mín. 8 caracteres)' : 'Senha inicial (mín. 8 caracteres) *'}</label>
          <input id="um-pw" class="inp" type="password" ${existing ? '' : 'required'}>
        </div>
      </div>
      <div class="modal-foot">
        <button type="button" class="btn-s" id="m-cancel">Cancelar</button>
        <button type="submit" class="btn-p">${ic('check', 16)}${existing ? 'Salvar alterações' : 'Cadastrar usuário'}</button>
      </div>
    </form>`;

  openModal(existing ? 'Editar Usuário e Perfil RBAC' : 'Cadastrar Novo Usuário (TI)', html);
  $('#m-cancel').onclick = closeModal;

  const sEl = $('#um-setor');
  const cEl = $('#um-cargo');
  const fillRoles = (selRoleId = '') => {
    const sec = sectors.find(x => x.id === sEl.value);
    const roles = sec?.roles || [];
    cEl.innerHTML = roles.map(r => `<option value="${esc(r.id)}" ${r.id === selRoleId ? 'selected' : ''}>${esc(r.name)}</option>`).join('');
  };
  fillRoles(existing?.jobRoleId || '');
  sEl.onchange = () => fillRoles();

  $('#f-user-modal').onsubmit = async e => {
    e.preventDefault();
    const payload = {
      fullName: $('#um-nome').value.trim(),
      username: existing ? existing.username : $('#um-user').value.trim().toLowerCase(),
      email: $('#um-email').value.trim().toLowerCase(),
      phone: $('#um-tel').value.trim(),
      profileCode: $('#um-prof').value,
      sectorId: sEl.value,
      jobRoleId: cEl.value
    };
    const pw = $('#um-pw').value;
    if (existing) {
      if (pw) payload.newPassword = pw;
    } else {
      payload.password = pw;
    }
    try {
      if (existing) {
        await apiRequest(`/api/users/${existing.id}`, { method: 'PUT', body: payload });
        toast('Usuário atualizado!');
      } else {
        await apiRequest('/api/users', { method: 'POST', body: payload });
        toast('Usuário cadastrado com sucesso!');
      }
      closeModal();
      await refreshCoreData();
      go('usuarios');
    } catch (ex) { toast(ex.message); }
  };
}

/* ================= AUDITORIA (RNF002) ================= */
function renderAuditView() {
  const logs = appState.auditLogs || [];
  return `
    <div class="sec-head">
      <div>
        <h2>${ic('lock', 22)}Trilha de Auditoria Imutável (RNF002)</h2>
        <p>Registro cronológico protegido por trigger SQL (acesso a áudios, alterações, homologações e assinaturas).</p>
      </div>
    </div>
    <div class="panel">
      <div class="wrap">
        <table>
          <tr><th>Data / Hora</th><th>Usuário</th><th>Ação</th><th>Entidade</th><th>IP</th><th>Detalhes</th></tr>
          ${logs.map(l => `
            <tr>
              <td>${fmtRelTime(l.createdAt)}</td>
              <td><b>@${esc(l.actorUsername)}</b></td>
              <td><span class="tag tag-info">${esc(l.action)}</span></td>
              <td>${esc(l.entityType)} <small style="color:var(--mut)">${esc(l.entityId.slice(0, 14))}</small></td>
              <td><code>${esc(l.ipAddress)}</code></td>
              <td><small style="color:var(--mut)">${esc(JSON.stringify(l.metadata || {})).slice(0, 110)}</small></td>
            </tr>`).join('')}
        </table>
      </div>
    </div>`;
}
