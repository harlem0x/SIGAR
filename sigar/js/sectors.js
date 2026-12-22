/* SIGAR – Gestão simplificada de Setores e Cargos */

function renderSectorsView(){
  const sectors=getSectors();
  const users=getUsers();

  return `
    <div class="sec-head">
      <div>
        <h2>${ic('building',22)}Setores e Cargos</h2>
        <p>${sectors.length} setor(es) cadastrado(s). Clique em <b>Gerenciar</b> para editar cargos.</p>
      </div>
      <div class="btn-row">
        <button type="button" class="btn-p" id="btn-new-sector">${ic('plus',18)}Novo Setor</button>
      </div>
    </div>

    <div class="sector-grid">
      ${sectors.map(s=>{
        const secUsers=users.filter(u=>u.setorId===s.id);
        const cargos=s.cargos||[];
        return `
          <article class="sector-card" data-sector-id="${esc(s.id)}">
            <div class="sector-head">
              <div>
                <h3>${esc(s.nome)}</h3>
                <small class="sector-meta">${cargos.length} cargo(s) • ${secUsers.length} pessoa(s)</small>
              </div>
              <button type="button" class="btn-s btn-sm" data-manage-sector="${esc(s.id)}">${ic('edit',14)}Gerenciar</button>
            </div>

            <div class="part-chips">
              ${cargos.length
                ?cargos.map(c=>`<span class="chip">${esc(c.nome)}</span>`).join('')
                :'<small class="sector-meta">Nenhum cargo</small>'}
            </div>
          </article>`;
      }).join('')}
    </div>
  `;
}

function bindSectorsView(root){
  const btnNew=$('#btn-new-sector',root);
  if(btnNew)btnNew.onclick=()=>openNewSectorModal();

  $$('[data-manage-sector]',root).forEach(b=>b.onclick=()=>openManageSectorModal(b.dataset.manageSector));
}

function syncUsersOrgNames(){
  const sectors=getSectors();
  const users=getUsers().map(u=>{
    const s=sectors.find(x=>x.id===u.setorId);
    const c=s&&(s.cargos||[]).find(x=>x.id===u.cargoId);
    if(s){
      return {
        ...u,
        setor:s.nome,
        cargo:c?c.nome:u.cargo,
        perfil:c?c.nome:u.cargo
      };
    }
    return u;
  });
  saveUsers(users);
  if(cur){
    cur=users.find(u=>u.user===cur.user)||cur;
    updateSidebarUser();
  }
  refreshAuthOrgSelects();
}

function openNewSectorModal(){
  const html=`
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
        <button type="submit" class="btn-p">${ic('check',16)}Criar setor</button>
      </div>
    </form>
  `;
  openModal('Novo Setor',html);
  $('#m-cancel').onclick=closeModal;
  $('#f-sector').onsubmit=e=>{
    e.preventDefault();
    const nome=$('#sec-nome').value.trim();
    if(!nome)return toast('Informe o nome do setor.');

    const sectors=getSectors();
    if(sectors.some(s=>s.nome.toLowerCase()===nome.toLowerCase())){
      return toast('Já existe um setor com esse nome.');
    }

    const rawCargos=($('#sec-cargos').value||'').split(',').map(x=>x.trim()).filter(Boolean);
    const cargos=(rawCargos.length?rawCargos:['Membro']).map(c=>({id:uid('car'),nome:c}));
    sectors.push({id:uid('sec'),nome,descricao:'',cargos});
    saveSectors(sectors);
    refreshAuthOrgSelects();
    logActivity(`Novo setor criado: ${nome}`);
    toast('Setor criado!');
    closeModal();
    go('setores');
  };
}

function openManageSectorModal(sectorId){
  const sec=findSector(sectorId);
  if(!sec)return;
  const secUsers=getUsers().filter(u=>u.setorId===sec.id);
  const cargos=sec.cargos||[];

  const html=`
    <form id="f-sec-name" style="margin-bottom:16px">
      <div class="fgroup">
        <label for="sec-nome">Nome do Setor</label>
        <div class="role-add" style="padding-top:0">
          <input id="sec-nome" class="inp" value="${esc(sec.nome)}" required>
          <button type="submit" class="btn-p btn-sm">${ic('check',15)}Salvar</button>
        </div>
      </div>
    </form>

    <div class="fgroup" style="margin-bottom:14px">
      <label>Cargos deste setor (${cargos.length})</label>
      <div class="role-list">
        ${cargos.map(c=>{
          const cnt=secUsers.filter(u=>u.cargoId===c.id).length;
          return `
            <div class="role-item">
              <span class="role-item-name">${esc(c.nome)} <small class="sector-meta">(${cnt})</small></span>
              <div class="btn-row" style="gap:4px">
                <button type="button" class="icon-btn" style="width:28px;height:28px" data-m-edit-role="${esc(c.id)}" title="Renomear">${ic('edit',13)}</button>
                <button type="button" class="icon-btn" style="width:28px;height:28px" data-m-del-role="${esc(c.id)}" title="Remover">${ic('trash',13)}</button>
              </div>
            </div>`;
        }).join('')}
      </div>
      <form id="f-add-role" class="role-add">
        <input id="new-role-inp" class="inp" type="text" placeholder="Nome do novo cargo...">
        <button type="submit" class="btn-s btn-sm">${ic('plus',15)}Adicionar</button>
      </form>
    </div>

    <div class="modal-foot" style="justify-content:space-between">
      <button type="button" class="btn-d btn-sm" id="m-del-sec">${ic('trash',15)}Excluir setor</button>
      <div class="btn-row">
        <button type="button" class="btn-s btn-sm" id="m-meet-sec">${ic('cal',15)}Agendar reunião</button>
        <button type="button" class="btn-s btn-sm" id="m-close">Fechar</button>
      </div>
    </div>
  `;

  openModal(`Gerenciar: ${sec.nome}`,html);

  $('#m-close').onclick=closeModal;
  $('#m-meet-sec').onclick=()=>{closeModal();openMeetingModal({presetSectorId:sec.id})};
  $('#m-del-sec').onclick=()=>deleteSector(sec.id);

  $('#f-sec-name').onsubmit=e=>{
    e.preventDefault();
    const nome=$('#sec-nome').value.trim();
    if(!nome)return toast('Informe o nome do setor.');
    const sectors=getSectors();
    if(sectors.some(s=>s.nome.toLowerCase()===nome.toLowerCase()&&s.id!==sec.id)){
      return toast('Já existe um setor com esse nome.');
    }
    const idx=sectors.findIndex(s=>s.id===sec.id);
    sectors[idx]={...sectors[idx],nome};
    saveSectors(sectors);
    syncUsersOrgNames();
    logActivity(`Setor atualizado para "${nome}"`);
    toast('Nome do setor salvo!');
    go('setores');
    openManageSectorModal(sec.id);
  };

  $('#f-add-role').onsubmit=e=>{
    e.preventDefault();
    const nome=$('#new-role-inp').value.trim();
    if(!nome)return toast('Informe o nome do cargo.');
    if(addRoleToSector(sec.id,nome)){
      go('setores');
      openManageSectorModal(sec.id);
    }
  };

  $$('[data-m-edit-role]').forEach(b=>b.onclick=()=>{
    const role=findRole(sec.id,b.dataset.mEditRole);
    if(!role)return;
    const novo=prompt('Novo nome do cargo:',role.nome);
    if(!novo||!novo.trim()||novo.trim()===role.nome)return;
    const sectors=getSectors();
    const s=sectors.find(x=>x.id===sec.id);
    if(!s)return;
    if(s.cargos.some(x=>x.nome.toLowerCase()===novo.trim().toLowerCase()&&x.id!==role.id)){
      return toast('Já existe um cargo com esse nome neste setor.');
    }
    const target=s.cargos.find(x=>x.id===role.id);
    if(target)target.nome=novo.trim();
    saveSectors(sectors);
    syncUsersOrgNames();
    toast('Cargo renomeado!');
    go('setores');
    openManageSectorModal(sec.id);
  });

  $$('[data-m-del-role]').forEach(b=>b.onclick=()=>{
    if(deleteRoleFromSector(sec.id,b.dataset.mDelRole)){
      go('setores');
      openManageSectorModal(sec.id);
    }
  });
}

function addRoleToSector(sectorId,roleName){
  const sectors=getSectors();
  const s=sectors.find(x=>x.id===sectorId);
  if(!s)return false;
  s.cargos=s.cargos||[];
  if(s.cargos.some(c=>c.nome.toLowerCase()===roleName.toLowerCase())){
    toast('Esse cargo já existe neste setor.');
    return false;
  }
  s.cargos.push({id:uid('car'),nome:roleName});
  saveSectors(sectors);
  refreshAuthOrgSelects();
  logActivity(`Cargo "${roleName}" adicionado ao setor ${s.nome}`);
  toast(`Cargo "${roleName}" adicionado!`);
  return true;
}

function deleteRoleFromSector(sectorId,roleId){
  const sectors=getSectors();
  const sec=sectors.find(x=>x.id===sectorId);
  if(!sec)return false;
  if((sec.cargos||[]).length<=1){
    toast('Cada setor precisa ter pelo menos 1 cargo.');
    return false;
  }
  const role=sec.cargos.find(c=>c.id===roleId);
  if(!role)return false;
  if(!confirm(`Remover o cargo "${role.nome}" do setor "${sec.nome}"?`))return false;
  sec.cargos=sec.cargos.filter(c=>c.id!==roleId);
  saveSectors(sectors);
  refreshAuthOrgSelects();
  logActivity(`Cargo "${role.nome}" removido do setor ${sec.nome}`);
  toast('Cargo removido.');
  return true;
}

function deleteSector(sectorId){
  const sectors=getSectors();
  if(sectors.length<=1)return toast('O sistema precisa manter pelo menos 1 setor.');
  const sec=sectors.find(x=>x.id===sectorId);
  if(!sec)return;
  if(!confirm(`Excluir o setor "${sec.nome}" e seus cargos?`))return;
  saveSectors(sectors.filter(s=>s.id!==sectorId));
  refreshAuthOrgSelects();
  logActivity(`Setor "${sec.nome}" excluído`);
  toast('Setor excluído.');
  closeModal();
  go('setores');
}
