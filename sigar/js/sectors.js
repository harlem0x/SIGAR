/* SIGAR – Gestão de Setores, Cargos e Colegiados via API (RBAC: TI_ADMIN) */

function renderSectorsView() {
  const sectors = appState.sectors || [];
  const colegiados = appState.colegiados || [];
  const canSec = can('sectors:manage');
  const canCol = can('colegiados:manage');

  return `
    <div class="sec-head">
      <div>
        <h2>${ic('building', 22)}Colegiados Institucionais</h2>
        <p>${colegiados.length} colegiado(s) cadastrado(s) com regras de quórum, sigilo e homologadores.</p>
      </div>
      ${canCol ? `<div class="btn-row"><button type="button" class="btn-p" id="btn-new-col">${ic('plus', 18)}Novo Colegiado</button></div>` : ''}
    </div>

    <div class="sector-grid" style="margin-bottom:24px">
      ${colegiados.map(c => `
        <article class="sector-card">
          <div class="sector-head">
            <div>
              <h3>${esc(c.code)} — ${esc(c.name)}</h3>
              <small class="sector-meta">Quórum: ${c.quorumPercent}% • Sigilo padrão: ${esc(c.defaultConfidentiality)} • ${c.members.length} membro(s)</small>
            </div>
            ${canCol ? `<button type="button" class="btn-s btn-sm" data-manage-col="${esc(c.id)}">${ic('users', 14)}Membros</button>` : ''}
          </div>
          <div class="part-chips">
            ${c.members.length
              ? c.members.map(m => `<span class="chip">${esc(m.fullName)} <small>${esc(m.memberRole)}${m.canViewConfidential ? ' • Sigilo' : ''}</small></span>`).join('')
              : '<small class="sector-meta">Nenhum membro fixo vinculado ainda.</small>'}
          </div>
        </article>`).join('')}
    </div>

    <div class="sec-head">
      <div>
        <h2>${ic('building', 22)}Setores e Cargos</h2>
        <p>${sectors.length} setor(es) organizacional(is) cadastrado(s).</p>
      </div>
      ${canSec ? `<div class="btn-row"><button type="button" class="btn-p" id="btn-new-sector">${ic('plus', 18)}Novo Setor</button></div>` : ''}
    </div>

    <div class="sector-grid">
      ${sectors.map(s => `
        <article class="sector-card">
          <div class="sector-head">
            <div>
              <h3>${esc(s.name)}</h3>
              <small class="sector-meta">${s.roles.length} cargo(s) • ${s.userCount} pessoa(s)</small>
            </div>
            ${canSec ? `<button type="button" class="btn-s btn-sm" data-manage-sector="${esc(s.id)}">${ic('edit', 14)}Gerenciar</button>` : ''}
          </div>
          <div class="part-chips">
            ${s.roles.length
              ? s.roles.map(r => `<span class="chip">${esc(r.name)}</span>`).join('')
              : '<small class="sector-meta">Nenhum cargo</small>'}
          </div>
        </article>`).join('')}
    </div>
  `;
}

function bindSectorsView(root) {
  const bNewSec = $('#btn-new-sector', root);
  if (bNewSec) bNewSec.onclick = () => openNewSectorModal();
  const bNewCol = $('#btn-new-col', root);
  if (bNewCol) bNewCol.onclick = () => openNewColegiadoModal();
  $$('[data-manage-sector]', root).forEach(b => b.onclick = () => openManageSectorModal(b.dataset.manageSector));
  $$('[data-manage-col]', root).forEach(b => b.onclick = () => openManageColegiadoModal(b.dataset.manageCol));
}

function openNewSectorModal() {
  const html = `
    <form id="f-sector">
      <div class="form-grid">
        <div class="fgroup full">
          <label for="sec-nome">Nome do Setor *</label>
          <input id="sec-nome" class="inp" placeholder="Ex.: Coordenação de Pós-Graduação" required>
        </div>
        <div class="fgroup full">
          <label for="sec-cargos">Cargos (separados por vírgula)</label>
          <input id="sec-cargos" class="inp" placeholder="Ex.: Coordenador, Analista, Assistente">
        </div>
      </div>
      <div class="modal-foot">
        <button type="button" class="btn-s" id="m-cancel">Cancelar</button>
        <button type="submit" class="btn-p">${ic('check', 16)}Criar setor</button>
      </div>
    </form>`;
  openModal('Novo Setor', html);
  $('#m-cancel').onclick = closeModal;
  $('#f-sector').onsubmit = async e => {
    e.preventDefault();
    try {
      const res = await apiRequest('/api/sectors', {
        method: 'POST',
        body: { name: $('#sec-nome').value.trim(), roles: $('#sec-cargos').value }
      });
      appState.sectors = res.sectors;
      toast('Setor criado!');
      closeModal();
      go('setores');
    } catch (ex) {
      toast(ex.message);
    }
  };
}

function openManageSectorModal(sectorId) {
  const sec = (appState.sectors || []).find(s => s.id === sectorId);
  if (!sec) return;

  const html = `
    <form id="f-sec-name" style="margin-bottom:16px">
      <div class="fgroup">
        <label for="sec-nome">Nome do Setor</label>
        <div class="role-add" style="padding-top:0">
          <input id="sec-nome" class="inp" value="${esc(sec.name)}" required>
          <button type="submit" class="btn-p btn-sm">${ic('check', 15)}Salvar</button>
        </div>
      </div>
    </form>
    <div class="fgroup" style="margin-bottom:14px">
      <label>Cargos deste setor (${sec.roles.length})</label>
      <div class="role-list">
        ${sec.roles.map(r => `
          <div class="role-item">
            <span class="role-item-name">${esc(r.name)} <small class="sector-meta">(${r.userCount})</small></span>
            <div class="btn-row" style="gap:4px">
              <button type="button" class="icon-btn" style="width:28px;height:28px" data-m-edit-role="${esc(r.id)}" title="Renomear">${ic('edit', 13)}</button>
              <button type="button" class="icon-btn" style="width:28px;height:28px" data-m-del-role="${esc(r.id)}" title="Remover">${ic('trash', 13)}</button>
            </div>
          </div>`).join('')}
      </div>
      <form id="f-add-role" class="role-add">
        <input id="new-role-inp" class="inp" type="text" placeholder="Nome do novo cargo...">
        <button type="submit" class="btn-s btn-sm">${ic('plus', 15)}Adicionar</button>
      </form>
    </div>
    <div class="modal-foot" style="justify-content:space-between">
      <button type="button" class="btn-d btn-sm" id="m-del-sec">${ic('trash', 15)}Desativar setor</button>
      <button type="button" class="btn-s btn-sm" id="m-close">Fechar</button>
    </div>`;

  openModal(`Gerenciar Setor: ${sec.name}`, html);
  $('#m-close').onclick = closeModal;

  $('#f-sec-name').onsubmit = async e => {
    e.preventDefault();
    try {
      const res = await apiRequest(`/api/sectors/${sec.id}`, { method: 'PUT', body: { name: $('#sec-nome').value.trim() } });
      appState.sectors = res.sectors;
      toast('Setor atualizado!');
      go('setores');
      openManageSectorModal(sec.id);
    } catch (ex) { toast(ex.message); }
  };

  $('#f-add-role').onsubmit = async e => {
    e.preventDefault();
    const name = $('#new-role-inp').value.trim();
    if (!name) return;
    try {
      const res = await apiRequest(`/api/sectors/${sec.id}/roles`, { method: 'POST', body: { name } });
      appState.sectors = res.sectors;
      toast('Cargo adicionado!');
      go('setores');
      openManageSectorModal(sec.id);
    } catch (ex) { toast(ex.message); }
  };

  $$('[data-m-edit-role]').forEach(b => b.onclick = async () => {
    const role = sec.roles.find(r => r.id === b.dataset.mEditRole);
    if (!role) return;
    const novo = prompt('Novo nome do cargo:', role.name);
    if (!novo || !novo.trim()) return;
    try {
      const res = await apiRequest(`/api/sectors/${sec.id}/roles/${role.id}`, { method: 'PUT', body: { name: novo.trim() } });
      appState.sectors = res.sectors;
      toast('Cargo renomeado!');
      go('setores');
      openManageSectorModal(sec.id);
    } catch (ex) { toast(ex.message); }
  });

  $$('[data-m-del-role]').forEach(b => b.onclick = async () => {
    if (!confirm('Desativar este cargo?')) return;
    try {
      const res = await apiRequest(`/api/sectors/${sec.id}/roles/${b.dataset.mDelRole}`, { method: 'DELETE' });
      appState.sectors = res.sectors;
      toast('Cargo removido.');
      go('setores');
      openManageSectorModal(sec.id);
    } catch (ex) { toast(ex.message); }
  });

  $('#m-del-sec').onclick = async () => {
    if (!confirm(`Desativar o setor "${sec.name}"?`)) return;
    try {
      const res = await apiRequest(`/api/sectors/${sec.id}`, { method: 'DELETE' });
      appState.sectors = res.sectors;
      toast('Setor desativado.');
      closeModal();
      go('setores');
    } catch (ex) { toast(ex.message); }
  };
}

function openNewColegiadoModal() {
  const html = `
    <form id="f-col">
      <div class="form-grid">
        <div class="fgroup">
          <label for="col-code">Sigla / Código *</label>
          <input id="col-code" class="inp" placeholder="Ex.: NDE_CC" required>
        </div>
        <div class="fgroup">
          <label for="col-quorum">Quórum mínimo (%)</label>
          <input id="col-quorum" class="inp" type="number" min="1" max="100" value="51" required>
        </div>
        <div class="fgroup full">
          <label for="col-name">Nome do Colegiado *</label>
          <input id="col-name" class="inp" placeholder="Ex.: Núcleo Docente Estruturante" required>
        </div>
        <div class="fgroup full">
          <label for="col-conf">Sigilo Padrão (RN009)</label>
          <select id="col-conf" class="sel">
            <option value="RESTRITA_COLEGIADO">Restrita ao Colegiado</option>
            <option value="PUBLICA">Pública (Institucional)</option>
            <option value="CONFIDENCIAL">Confidencial (Somente membros explícitos)</option>
          </select>
        </div>
      </div>
      <div class="modal-foot">
        <button type="button" class="btn-s" id="m-cancel">Cancelar</button>
        <button type="submit" class="btn-p">${ic('check', 16)}Criar Colegiado</button>
      </div>
    </form>`;
  openModal('Novo Colegiado', html);
  $('#m-cancel').onclick = closeModal;
  $('#f-col').onsubmit = async e => {
    e.preventDefault();
    try {
      const res = await apiRequest('/api/colegiados', {
        method: 'POST',
        body: {
          code: $('#col-code').value.trim(),
          name: $('#col-name').value.trim(),
          quorumPercent: Number($('#col-quorum').value) || 51,
          defaultConfidentiality: $('#col-conf').value
        }
      });
      appState.colegiados = res.colegiados;
      toast('Colegiado criado!');
      closeModal();
      go('setores');
    } catch (ex) { toast(ex.message); }
  };
}

function openManageColegiadoModal(colId) {
  const col = (appState.colegiados || []).find(c => c.id === colId);
  if (!col) return;
  const users = (appState.users || []).filter(u => u.isActive);
  const existingMap = new Map(col.members.map(m => [m.userId, m]));

  const html = `
    <form id="f-col-members">
      <p style="margin:0 0 12px;font-size:13px;color:var(--mut)">
        Defina os membros de <b>${esc(col.name)}</b>, quem pode homologar atas (<b>PRESIDENTE / HOMOLOGADOR</b>) e quem pode acessar sessões confidenciais.
      </p>
      <div class="picker-box" style="max-height:320px">
        ${users.map(u => {
          const ex = existingMap.get(u.id);
          return `
            <div class="role-item" style="flex-wrap:wrap">
              <label class="check-row" style="padding:0;flex:1;min-width:180px">
                <input type="checkbox" data-cm-user="${esc(u.id)}" ${ex ? 'checked' : ''}>
                <span><b>${esc(u.fullName)}</b> <small class="sector-meta">(${esc(u.profileName)})</small></span>
              </label>
              <select class="sel" style="width:auto;padding:4px 8px;font-size:12px" data-cm-role="${esc(u.id)}">
                ${['MEMBRO', 'SECRETARIO', 'HOMOLOGADOR', 'PRESIDENTE'].map(r => `<option value="${r}" ${(ex?.memberRole || 'MEMBRO') === r ? 'selected' : ''}>${r}</option>`).join('')}
              </select>
              <label style="font-size:12px;display:inline-flex;align-items:center;gap:4px">
                <input type="checkbox" data-cm-conf="${esc(u.id)}" ${ex?.canViewConfidential ? 'checked' : ''}> Sigilo
              </label>
            </div>`;
        }).join('')}
      </div>
      <div class="modal-foot">
        <button type="button" class="btn-s" id="m-cancel">Cancelar</button>
        <button type="submit" class="btn-p">${ic('check', 16)}Salvar Membros</button>
      </div>
    </form>`;

  openModal(`Membros do Colegiado: ${col.code}`, html);
  $('#m-cancel').onclick = closeModal;
  $('#f-col-members').onsubmit = async e => {
    e.preventDefault();
    const members = [];
    $$('[data-cm-user]').forEach(cb => {
      if (!cb.checked) return;
      const uid = cb.dataset.cmUser;
      const roleEl = $(`[data-cm-role="${uid}"]`);
      const confEl = $(`[data-cm-conf="${uid}"]`);
      members.push({
        userId: uid,
        memberRole: roleEl ? roleEl.value : 'MEMBRO',
        canViewConfidential: confEl ? confEl.checked : false
      });
    });
    try {
      const res = await apiRequest(`/api/colegiados/${col.id}/members`, { method: 'PUT', body: { members } });
      appState.colegiados = res.colegiados;
      toast('Membros do colegiado atualizados!');
      closeModal();
      go('setores');
    } catch (ex) { toast(ex.message); }
  };
}
