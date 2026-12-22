/* SIGAR – Reuniões (por setor, cargo ou pessoas), calendário .ics e Atas */

const meetFilter={q:'',status:'todas',setor:'todos'};

function meetingStatusTag(st){
  if(st==='Realizada')return '<span class="tag">Realizada</span>';
  if(st==='Cancelada')return '<span class="tag tag-err">Cancelada</span>';
  return '<span class="tag tag-info">Agendada</span>';
}

function rsvpDot(st){
  if(st==='Confirmado')return '<span class="dot dot-ok" title="Confirmado"></span>';
  if(st==='Recusado')return '<span class="dot dot-no" title="Recusado"></span>';
  return '<span class="dot dot-wait" title="Pendente"></span>';
}

function resolveRecipients(selectedSectors,selectedRoles,selectedUsers,existingParticipants=[]){
  const allUsers=getUsers();
  const prevMap=new Map((existingParticipants||[]).map(p=>[p.user,p]));
  const picked=new Map();

  allUsers.forEach(u=>{
    const bySector=selectedSectors.includes(u.setorId);
    const byRole=selectedRoles.includes(`${u.setorId}::${u.cargoId}`);
    const byPerson=selectedUsers.includes(u.user);
    if(bySector||byRole||byPerson){
      const prev=prevMap.get(u.user);
      picked.set(u.user,{
        user:u.user,
        nome:u.nome,
        email:u.email,
        telefone:u.telefone||'',
        setorId:u.setorId||'',
        setor:u.setor||'Geral',
        cargoId:u.cargoId||'',
        cargo:u.cargo||u.perfil||'Membro',
        status:prev?prev.status:(cur&&u.user===cur.user?'Confirmado':'Pendente'),
        respondidoEm:prev?prev.respondidoEm:(cur&&u.user===cur.user?new Date().toISOString():null)
      });
    }
  });
  return [...picked.values()];
}

function describeMeetingTargets(m){
  const sectors=getSectors();
  const parts=[];
  if((m.setoresAlvo||[]).length){
    const names=m.setoresAlvo.map(id=>sectors.find(s=>s.id===id)?.nome).filter(Boolean);
    if(names.length)parts.push(`Setor(es): ${names.join(', ')}`);
  }
  if((m.cargosAlvo||[]).length){
    const names=m.cargosAlvo.map(k=>{
      const [sid,cid]=k.split('::');
      const s=sectors.find(x=>x.id===sid);
      const c=s&&(s.cargos||[]).find(x=>x.id===cid);
      return c?`${c.nome} (${s.nome})`:null;
    }).filter(Boolean);
    if(names.length)parts.push(`Cargo(s): ${names.join(', ')}`);
  }
  if((m.pessoasAlvo||[]).length){
    parts.push(`${m.pessoasAlvo.length} pessoa(s) selecionada(s)`);
  }
  return parts.join(' • ')||'Participantes personalizados';
}

function renderMeetingsView(){
  const sectors=getSectors();
  const meetings=getMeetings().slice().sort((a,b)=>{
    const da=parseMeetingDate(a.data,a.hora)?.getTime()||0;
    const db=parseMeetingDate(b.data,b.hora)?.getTime()||0;
    return da-db;
  });

  const q=meetFilter.q.trim().toLowerCase();
  const filtered=meetings.filter(m=>{
    if(meetFilter.status!=='todas'&&m.status!==meetFilter.status)return false;
    if(meetFilter.setor!=='todos'){
      const inTarget=(m.setoresAlvo||[]).includes(meetFilter.setor);
      const inRole=(m.cargosAlvo||[]).some(k=>k.startsWith(meetFilter.setor+'::'));
      const inPart=(m.participantes||[]).some(p=>p.setorId===meetFilter.setor);
      if(!inTarget&&!inRole&&!inPart)return false;
    }
    if(q){
      const hay=`${m.titulo} ${m.descricao||''} ${m.local||''} ${(m.participantes||[]).map(p=>`${p.nome} ${p.setor} ${p.cargo}`).join(' ')}`.toLowerCase();
      if(!hay.includes(q))return false;
    }
    return true;
  });

  return `
    <div class="sec-head">
      <div>
        <h2>${ic('cal',22)}Reuniões</h2>
        <p>Agende reuniões direcionadas por setor, por cargo ou por pessoas específicas.</p>
      </div>
      <div class="btn-row">
        <button type="button" class="btn-p" id="btn-new-meeting">${ic('plus',18)}Agendar Reunião</button>
      </div>
    </div>

    <div class="toolbar">
      <div class="search-box">
        ${ic('search',17)}
        <input id="m-search" class="inp" type="search" value="${esc(meetFilter.q)}" placeholder="Buscar por título, pauta, sala ou participante...">
      </div>
      <select id="m-f-status" class="sel" aria-label="Filtrar por status">
        <option value="todas" ${meetFilter.status==='todas'?'selected':''}>Todos os status</option>
        <option value="Agendada" ${meetFilter.status==='Agendada'?'selected':''}>Agendadas</option>
        <option value="Realizada" ${meetFilter.status==='Realizada'?'selected':''}>Realizadas</option>
        <option value="Cancelada" ${meetFilter.status==='Cancelada'?'selected':''}>Canceladas</option>
      </select>
      <select id="m-f-setor" class="sel" aria-label="Filtrar por setor">
        <option value="todos">Todos os setores</option>
        ${sectors.map(s=>`<option value="${esc(s.id)}" ${meetFilter.setor===s.id?'selected':''}>${esc(s.nome)}</option>`).join('')}
      </select>
    </div>

    ${filtered.length?`<div class="cards-stack">${filtered.map(renderMeetingCard).join('')}</div>`:`
      <div class="empty">
        ${ic('cal',36)}
        <p>${meetings.length?'Nenhuma reunião encontrada para os filtros aplicados.':'Nenhuma reunião agendada ainda.'}</p>
        <button type="button" class="btn-p" id="btn-empty-meet">${ic('plus',16)}Agendar primeira reunião</button>
      </div>
    `}
  `;
}

function renderMeetingCard(m){
  const dt=fmtDateShort(m.data);
  const parts=m.participantes||[];
  const confirmed=parts.filter(p=>p.status==='Confirmado').length;
  const mePart=cur?parts.find(p=>p.user===cur.user):null;
  const targetDesc=describeMeetingTargets(m);
  const hasMinute=getMinutes().some(a=>a.reuniaoId===m.id);

  return `
    <article class="meeting-card">
      <div class="meeting-top">
        <div class="meeting-head">
          <div class="date">${dt.dia}<small>${dt.mes}</small></div>
          <div>
            <h3>${esc(m.titulo)}</h3>
            <div class="meeting-meta">
              <span>${ic('clock',14)}${dt.full} às ${esc(m.hora)} (${m.duracao||60} min)</span>
              <span>${ic('building',14)}${esc(m.modalidade||'Presencial')}${m.local?' • '+esc(m.local):''}</span>
              <span>${ic('bell',14)}Lembrete: ${formatLeadTime(m.lembreteAntecedencia)}</span>
            </div>
            <div class="meeting-meta" style="margin-top:4px">
              <span>${ic('users',14)}${esc(targetDesc)}</span>
            </div>
          </div>
        </div>
        <div class="btn-row">
          ${meetingStatusTag(m.status)}
          <span class="tag tag-mut">${confirmed}/${parts.length} confirmado(s)</span>
        </div>
      </div>

      ${m.descricao?`<p class="meeting-desc"><b>Pauta:</b> ${esc(m.descricao)}</p>`:''}

      <div>
        <div class="part-chips">
          ${parts.length?parts.map(p=>`
            <span class="chip" title="${esc(p.setor)} • ${esc(p.cargo)} (${esc(p.status)})">
              ${rsvpDot(p.status)}
              <span>${esc(p.nome)}</span>
              <small>${esc(p.cargo)}</small>
            </span>`).join(''):'<span class="tag tag-warn">Nenhuma pessoa cadastrada ainda para o setor/cargo selecionado</span>'}
        </div>
      </div>

      <div class="btn-row" style="padding-top:8px;border-top:1px solid var(--line)">
        ${mePart&&m.status==='Agendada'?`
          <button type="button" class="btn-p btn-sm" data-rsvp="${esc(m.id)}::Confirmado">${ic('check',14)}${mePart.status==='Confirmado'?'Confirmado':'Confirmar presença'}</button>
          <button type="button" class="btn-s btn-sm" data-rsvp="${esc(m.id)}::Recusado">${ic('x',14)}Recusar</button>
        `:''}
        ${m.status==='Agendada'?`<button type="button" class="btn-s btn-sm" data-send-rem="${esc(m.id)}">${ic('send',14)}Enviar Lembrete</button>`:''}
        <button type="button" class="btn-s btn-sm" data-ics="${esc(m.id)}">${ic('download',14)}Calendário (.ics)</button>
        <button type="button" class="btn-s btn-sm" data-ata="${esc(m.id)}">${ic('doc',14)}${hasMinute?'Ver/Editar Ata':'Registrar Ata'}</button>
        <button type="button" class="btn-s btn-sm" data-edit-meet="${esc(m.id)}">${ic('edit',14)}Editar</button>
        ${m.status==='Agendada'?`
          <button type="button" class="btn-s btn-sm" data-finish-meet="${esc(m.id)}">${ic('check',14)}Concluir</button>
          <button type="button" class="btn-d btn-sm" data-cancel-meet="${esc(m.id)}">${ic('x',14)}Cancelar</button>
        `:''}
        ${m.status==='Cancelada'?`<button type="button" class="btn-mail btn-sm" data-send-cancel="${esc(m.id)}">${ic('mail',14)}Avisar cancelamento por e-mail</button>`:''}
        <button type="button" class="btn-d btn-sm" data-del-meet="${esc(m.id)}">${ic('trash',14)}Excluir</button>
      </div>
    </article>
  `;
}

function formatLeadTime(mins){
  const m=+mins||30;
  if(m>=1440)return `${Math.round(m/1440)} dia(s) antes`;
  if(m>=60)return `${Math.round(m/60)}h antes`;
  return `${m} min antes`;
}

function bindMeetingsView(root){
  const btnNew=$('#btn-new-meeting',root);
  if(btnNew)btnNew.onclick=()=>openMeetingModal();
  const btnEmpty=$('#btn-empty-meet',root);
  if(btnEmpty)btnEmpty.onclick=()=>openMeetingModal();

  const search=$('#m-search',root);
  if(search)search.oninput=e=>{meetFilter.q=e.target.value;renderCurrentViewKeepFocus('#m-search')};
  const fSt=$('#m-f-status',root);
  if(fSt)fSt.onchange=e=>{meetFilter.status=e.target.value;go('reunioes')};
  const fSec=$('#m-f-setor',root);
  if(fSec)fSec.onchange=e=>{meetFilter.setor=e.target.value;go('reunioes')};

  $$('[data-rsvp]',root).forEach(b=>b.onclick=()=>{
    const [mid,st]=b.dataset.rsvp.split('::');
    respondMeetingInvite(mid,st);
  });
  $$('[data-send-rem]',root).forEach(b=>b.onclick=()=>openQuickReminderModal(b.dataset.sendRem));
  $$('[data-ics]',root).forEach(b=>b.onclick=()=>{
    const m=getMeetings().find(x=>x.id===b.dataset.ics);
    if(m){downloadICS(m);toast('Arquivo .ics baixado para seu calendário!');}
  });
  $$('[data-ata]',root).forEach(b=>b.onclick=()=>openMinuteModal(b.dataset.ata));
  $$('[data-edit-meet]',root).forEach(b=>b.onclick=()=>openMeetingModal({meetingId:b.dataset.editMeet}));
  $$('[data-finish-meet]',root).forEach(b=>b.onclick=()=>updateMeetingStatus(b.dataset.finishMeet,'Realizada'));
  $$('[data-cancel-meet]',root).forEach(b=>b.onclick=()=>openCancelMeetingModal(b.dataset.cancelMeet));
  $$('[data-send-cancel]',root).forEach(b=>b.onclick=()=>{
    const m=getMeetings().find(x=>x.id===b.dataset.sendCancel);
    if(m)sendRealMeetingEmail({type:'cancelamento',meeting:m,recipients:m.participantes,customMessage:m.motivoCancelamento||''});
  });
  $$('[data-del-meet]',root).forEach(b=>b.onclick=()=>deleteMeeting(b.dataset.delMeet));
}

function updateMeetingStatus(id,status){
  const list=getMeetings();
  const m=list.find(x=>x.id===id);
  if(!m)return;
  m.status=status;
  saveMeetings(list);
  logActivity(`Reunião "${m.titulo}" marcada como ${status}`);
  toast(`Reunião marcada como ${status}.`);
  updateBellBadge();
  go(view);
}

function openCancelMeetingModal(id){
  const m=getMeetings().find(x=>x.id===id);
  if(!m)return;
  const parts=m.participantes||[];
  const html=`
    <form id="f-cancel-meet">
      <div class="form-grid">
        <div class="fgroup full">
          <div class="recipient-preview" style="margin-top:0">
            <b>${esc(m.titulo)}</b><br>
            <span>${fmtDateShort(m.data).full} às ${esc(m.hora)} • ${parts.length} participante(s)</span>
          </div>
        </div>
        <div class="fgroup full">
          <label for="cancel-reason">Motivo do cancelamento (opcional)</label>
          <textarea id="cancel-reason" class="txa" placeholder="Ex.: Conflito de agenda. Nova data será informada em breve."></textarea>
        </div>
        <div class="fgroup full">
          <label class="check-row" style="padding:4px 0">
            <input type="checkbox" id="cancel-send-email" ${emailState.online?'checked':''}>
            <span>Enviar e-mail real de cancelamento para os participantes (${parts.filter(p=>p.email).length})</span>
          </label>
          ${!emailState.online?'<small class="hint">Servidor local de e-mail offline: o aviso será salvo no sistema. Para enviar por e-mail real, rode <code>npm start</code> na pasta <code>sigar</code>.</small>':''}
        </div>
      </div>
      <div class="modal-foot">
        <button type="button" class="btn-s" id="m-cancel-back">Voltar</button>
        <button type="submit" class="btn-d">${ic('x',15)}Confirmar cancelamento</button>
      </div>
    </form>
  `;
  openModal('Cancelar Reunião',html);
  $('#m-cancel-back').onclick=closeModal;
  $('#f-cancel-meet').onsubmit=async e=>{
    e.preventDefault();
    const reason=$('#cancel-reason').value.trim();
    const sendEmail=$('#cancel-send-email').checked;

    const list=getMeetings();
    const target=list.find(x=>x.id===id);
    if(!target)return;
    target.status='Cancelada';
    target.motivoCancelamento=reason;
    saveMeetings(list);

    dispatchSystemReminders(target,'cancelamento',reason||`A reunião "${target.titulo}" foi cancelada.`);
    logActivity(`Reunião "${target.titulo}" foi cancelada`);
    closeModal();
    updateBellBadge();
    go(view);

    if(sendEmail&&target.participantes?.length){
      await sendRealMeetingEmail({
        type:'cancelamento',
        meeting:target,
        recipients:target.participantes,
        customMessage:reason
      });
    }else{
      toast('Reunião cancelada e participantes avisados no sistema.');
    }
  };
}

function deleteMeeting(id){
  const list=getMeetings();
  const m=list.find(x=>x.id===id);
  if(!m)return;
  if(!confirm(`Excluir permanentemente a reunião "${m.titulo}"?`))return;
  saveMeetings(list.filter(x=>x.id!==id));
  logActivity(`Reunião "${m.titulo}" excluída`);
  toast('Reunião excluída.');
  go(view);
}

function openMeetingModal(opts={}){
  const existing=opts.meetingId?getMeetings().find(x=>x.id===opts.meetingId):null;
  const sectors=getSectors();
  const users=getUsers();

  const selSectors=new Set(existing?(existing.setoresAlvo||[]):(opts.presetSectorId?[opts.presetSectorId]:[]));
  const selRoles=new Set(existing?(existing.cargosAlvo||[]):[]);
  const selUsers=new Set(existing?(existing.pessoasAlvo||[]):[]);
  let activeTab=opts.presetSectorId?'setor':(existing&&existing.cargosAlvo?.length&&!existing.setoresAlvo?.length?'cargo':'setor');

  const nextHour=()=>{
    const d=new Date();
    const h=String((d.getHours()+1)%24).padStart(2,'0');
    return `${h}:00`;
  };

  const html=`
    <form id="f-meeting">
      <div class="form-grid">
        <div class="fgroup full">
          <label for="mt-titulo">Título da Reunião *</label>
          <input id="mt-titulo" class="inp" value="${esc(existing?existing.titulo:'')}" placeholder="Ex.: Alinhamento Semanal de Coordenação" required>
        </div>
        <div class="fgroup">
          <label for="mt-data">Data *</label>
          <input id="mt-data" class="inp" type="date" value="${esc(existing?existing.data:todayISO())}" required>
        </div>
        <div class="fgroup">
          <label for="mt-hora">Horário *</label>
          <input id="mt-hora" class="inp" type="time" value="${esc(existing?existing.hora:nextHour())}" required>
        </div>
        <div class="fgroup">
          <label for="mt-dur">Duração</label>
          <select id="mt-dur" class="sel">
            ${[30,45,60,90,120].map(v=>`<option value="${v}" ${(existing?.duracao||60)==v?'selected':''}>${v} minutos</option>`).join('')}
          </select>
        </div>
        <div class="fgroup">
          <label for="mt-mod">Modalidade</label>
          <select id="mt-mod" class="sel">
            ${['Presencial','Online','Híbrida'].map(v=>`<option value="${v}" ${(existing?.modalidade||'Presencial')===v?'selected':''}>${v}</option>`).join('')}
          </select>
        </div>
        <div class="fgroup">
          <label for="mt-local">Sala ou Link da Reunião</label>
          <input id="mt-local" class="inp" value="${esc(existing?existing.local:'')}" placeholder="Ex.: Sala 101 ou https://meet.google.com/...">
        </div>
        <div class="fgroup">
          <label for="mt-lemb">Antecedência do Lembrete</label>
          <select id="mt-lemb" class="sel">
            ${[[15,'15 minutos antes'],[30,'30 minutos antes'],[60,'1 hora antes'],[120,'2 horas antes'],[1440,'1 dia antes']].map(([v,t])=>`<option value="${v}" ${(existing?.lembreteAntecedencia||30)==v?'selected':''}>${t}</option>`).join('')}
          </select>
        </div>
        <div class="fgroup full">
          <label for="mt-desc">Pauta / Descrição</label>
          <textarea id="mt-desc" class="txa" placeholder="Principais tópicos que serão discutidos na reunião">${esc(existing?existing.descricao:'')}</textarea>
        </div>

        <div class="fgroup full">
          <label>Quem será convocado? (Você pode combinar Setores, Cargos e Pessoas)</label>
          <div class="picker-tabs" id="mt-tabs">
            <button type="button" data-ptab="setor" class="${activeTab==='setor'?'active':''}">Por Setor</button>
            <button type="button" data-ptab="cargo" class="${activeTab==='cargo'?'active':''}">Por Cargo</button>
            <button type="button" data-ptab="pessoas" class="${activeTab==='pessoas'?'active':''}">Por Pessoas (${users.length})</button>
          </div>
          <div id="mt-picker-wrap"></div>
          <div id="rec-preview" class="recipient-preview"></div>
        </div>

        <div class="fgroup full">
          <label class="check-row" style="padding:4px 0">
            <input type="checkbox" id="mt-auto-send" ${existing?'':'checked'}>
            <span>Enviar convocação e lembrete no sistema imediatamente ao salvar</span>
          </label>
          <label class="check-row" style="padding:4px 0">
            <input type="checkbox" id="mt-auto-email" ${!existing&&emailState.online?'checked':''}>
            <span>Enviar convite por <b>e-mail real</b> (com anexo .ics)${emailState.online?(emailState.configured?' — SMTP ativo':' — Modo teste Ethereal'):' (requer npm start)'}</span>
          </label>
        </div>
      </div>

      <div class="modal-foot">
        <button type="button" class="btn-s" id="m-cancel">Cancelar</button>
        <button type="submit" class="btn-p">${ic('check',16)}${existing?'Salvar alterações':'Agendar reunião'}</button>
      </div>
    </form>
  `;

  openModal(existing?'Editar Reunião':'Agendar Nova Reunião',html);
  $('#m-cancel').onclick=closeModal;

  let personQuery='';

  function updatePreview(){
    const recs=resolveRecipients([...selSectors],[...selRoles],[...selUsers],existing?.participantes||[]);
    const prev=$('#rec-preview');
    if(!prev)return;
    const targetsCount=selSectors.size+selRoles.size+selUsers.size;
    if(!targetsCount){
      prev.innerHTML='<b>Nenhum público selecionado ainda.</b> Marque ao menos um setor, cargo ou pessoa acima.';
      return;
    }
    if(!recs.length){
      prev.innerHTML=`<b>Alvo selecionado (${targetsCount}), mas 0 pessoas cadastradas</b> correspondem a esse setor/cargo ainda. Você pode salvar a reunião ou cadastrar pessoas na aba <b>Usuários</b>.`;
      return;
    }
    prev.innerHTML=`
      <b>${recs.length} pessoa(s) serão convocadas e receberão lembretes:</b>
      <div class="part-chips" style="margin-top:8px">
        ${recs.map(r=>`<span class="chip">${esc(r.nome)} <small>${esc(r.setor)} • ${esc(r.cargo)}</small></span>`).join('')}
      </div>
    `;
  }

  function renderPicker(){
    const wrap=$('#mt-picker-wrap');
    if(!wrap)return;
    if(activeTab==='setor'){
      wrap.innerHTML=`
        <div class="picker-box">
          ${sectors.map(s=>{
            const cnt=users.filter(u=>u.setorId===s.id).length;
            return `
              <label class="check-row">
                <input type="checkbox" data-pick-sec="${esc(s.id)}" ${selSectors.has(s.id)?'checked':''}>
                <span><b>${esc(s.nome)}</b></span>
                <span class="meta">${cnt} pessoa(s)</span>
              </label>`;
          }).join('')}
        </div>`;
      $$('[data-pick-sec]',wrap).forEach(cb=>cb.onchange=()=>{
        if(cb.checked)selSectors.add(cb.dataset.pickSec);
        else selSectors.delete(cb.dataset.pickSec);
        updatePreview();
      });
    }else if(activeTab==='cargo'){
      wrap.innerHTML=`
        <div class="picker-box">
          ${sectors.map(s=>`
            <div class="picker-group-title">${esc(s.nome)}</div>
            ${(s.cargos||[]).map(c=>{
              const key=`${s.id}::${c.id}`;
              const cnt=users.filter(u=>u.setorId===s.id&&u.cargoId===c.id).length;
              return `
                <label class="check-row">
                  <input type="checkbox" data-pick-role="${esc(key)}" ${selRoles.has(key)?'checked':''}>
                  <span>${esc(c.nome)}</span>
                  <span class="meta">${cnt} pessoa(s)</span>
                </label>`;
            }).join('')}
          `).join('')}
        </div>`;
      $$('[data-pick-role]',wrap).forEach(cb=>cb.onchange=()=>{
        if(cb.checked)selRoles.add(cb.dataset.pickRole);
        else selRoles.delete(cb.dataset.pickRole);
        updatePreview();
      });
    }else{
      const q=personQuery.trim().toLowerCase();
      const filteredUsers=users.filter(u=>!q||`${u.nome} ${u.user} ${u.setor} ${u.cargo} ${u.email}`.toLowerCase().includes(q));
      wrap.innerHTML=`
        <input id="pick-user-q" class="inp" style="margin-bottom:8px" value="${esc(personQuery)}" placeholder="Filtrar pessoa por nome, setor ou cargo...">
        <div class="picker-box">
          ${filteredUsers.length?filteredUsers.map(u=>`
            <label class="check-row">
              <input type="checkbox" data-pick-user="${esc(u.user)}" ${selUsers.has(u.user)?'checked':''}>
              <span><b>${esc(u.nome)}</b> <small style="color:var(--mut)">(${esc(u.email)})</small></span>
              <span class="meta">${esc(u.setor)} • ${esc(u.cargo)}</span>
            </label>`).join(''):'<p class="sector-desc">Nenhuma pessoa encontrada.</p>'}
        </div>`;
      const qInp=$('#pick-user-q',wrap);
      if(qInp){
        qInp.oninput=e=>{
          personQuery=e.target.value;
          const pos=qInp.selectionStart;
          renderPicker();
          const next=$('#pick-user-q');
          if(next){next.focus();next.setSelectionRange(pos,pos);}
        };
      }
      $$('[data-pick-user]',wrap).forEach(cb=>cb.onchange=()=>{
        if(cb.checked)selUsers.add(cb.dataset.pickUser);
        else selUsers.delete(cb.dataset.pickUser);
        updatePreview();
      });
    }
  }

  $$('[data-ptab]',$('#mt-tabs')).forEach(b=>b.onclick=()=>{
    activeTab=b.dataset.ptab;
    $$('[data-ptab]',$('#mt-tabs')).forEach(x=>x.classList.toggle('active',x.dataset.ptab===activeTab));
    renderPicker();
  });

  renderPicker();
  updatePreview();

  $('#f-meeting').onsubmit=e=>{
    e.preventDefault();
    const titulo=$('#mt-titulo').value.trim();
    const data=$('#mt-data').value;
    const hora=$('#mt-hora').value;
    const duracao=+$('#mt-dur').value||60;
    const modalidade=$('#mt-mod').value;
    const local=$('#mt-local').value.trim();
    const lembreteAntecedencia=+$('#mt-lemb').value||30;
    const descricao=$('#mt-desc').value.trim();
    const autoSend=$('#mt-auto-send').checked;
    const autoEmail=$('#mt-auto-email').checked;

    if(!titulo||!data||!hora)return toast('Preencha título, data e horário da reunião.');
    if(selSectors.size+selRoles.size+selUsers.size===0){
      return toast('Selecione pelo menos um setor, cargo ou pessoa para a reunião.');
    }

    const setoresAlvo=[...selSectors];
    const cargosAlvo=[...selRoles];
    const pessoasAlvo=[...selUsers];
    const participantes=resolveRecipients(setoresAlvo,cargosAlvo,pessoasAlvo,existing?.participantes||[]);

    const meetings=getMeetings();
    let savedMeeting=null;

    if(existing){
      const idx=meetings.findIndex(x=>x.id===existing.id);
      savedMeeting={
        ...meetings[idx],
        titulo,data,hora,duracao,modalidade,local,lembreteAntecedencia,descricao,
        setoresAlvo,cargosAlvo,pessoasAlvo,participantes
      };
      meetings[idx]=savedMeeting;
      saveMeetings(meetings);
      logActivity(`Reunião "${titulo}" atualizada (${participantes.length} participante(s))`);
    }else{
      savedMeeting={
        id:uid('meet'),
        titulo,data,hora,duracao,modalidade,local,lembreteAntecedencia,descricao,
        status:'Agendada',
        criadoPor:cur?cur.user:'sistema',
        criadoPorNome:cur?cur.nome:'Sistema',
        criadoEm:new Date().toISOString(),
        setoresAlvo,cargosAlvo,pessoasAlvo,participantes,
        autoLembreteDisparado:false
      };
      meetings.push(savedMeeting);
      saveMeetings(meetings);
      logActivity(`Reunião "${titulo}" agendada para ${fmtDateShort(data).full} às ${hora} (${participantes.length} convocado(s))`);
    }

    if(autoSend&&participantes.length){
      dispatchSystemReminders(savedMeeting,existing?'alteracao':'convocacao');
    }

    closeModal();
    updateBellBadge();
    toast(existing?'Reunião atualizada!':'Reunião agendada com sucesso!');
    go('reunioes');

    if(autoEmail&&participantes.length){
      sendRealMeetingEmail({
        type:existing?'alteracao':'convocacao',
        meeting:savedMeeting,
        recipients:participantes
      });
    }
  };
}

/* ================= DOCUMENTOS E ATAS ================= */
function renderDocsView(){
  const meetings=getMeetings().slice().sort((a,b)=>(parseMeetingDate(b.data,b.hora)?.getTime()||0)-(parseMeetingDate(a.data,a.hora)?.getTime()||0));
  const minutes=getMinutes().slice().sort((a,b)=>new Date(b.atualizadoEm)-new Date(a.atualizadoEm));

  return `
    <div class="sec-head">
      <div>
        <h2>${ic('folder',22)}Documentos e Histórico</h2>
        <p>Atas registradas e histórico de reuniões realizadas por setor.</p>
      </div>
      <div class="btn-row">
        ${meetings.length?`<button type="button" class="btn-p" id="btn-new-ata">${ic('plus',18)}Nova Ata</button>`:''}
      </div>
    </div>

    <div class="panel">
      <h3>${ic('doc',18)}Atas Registradas (${minutes.length})</h3>
      ${minutes.length?`<div class="cards-stack">
        ${minutes.map(a=>`
          <div class="notif-item">
            <div style="flex:1;min-width:240px">
              <b>${esc(a.titulo)}</b>
              <div class="meeting-meta" style="margin-top:4px">
                <span>${ic('cal',13)}${esc(a.dataReuniao||'')}</span>
                <span>${ic('user',13)}Registrada por ${esc(a.autorNome||'')} • ${fmtRelTime(a.atualizadoEm)}</span>
              </div>
              <p>${esc(a.conteudo)}</p>
              ${a.encaminhamentos?`<p><b>Encaminhamentos:</b> ${esc(a.encaminhamentos)}</p>`:''}
            </div>
            <div class="btn-row">
              <button type="button" class="btn-s btn-sm" data-edit-ata="${esc(a.reuniaoId)}">${ic('edit',14)}Editar</button>
              <button type="button" class="btn-s btn-sm" data-dl-ata="${esc(a.id)}">${ic('download',14)}Baixar .txt</button>
              <button type="button" class="btn-d btn-sm" data-del-ata="${esc(a.id)}">${ic('trash',14)}</button>
            </div>
          </div>`).join('')}
      </div>`:`<div class="empty"><p>Nenhuma ata registrada ainda.</p>${meetings.length?'<button type="button" class="btn-p" id="btn-empty-ata">Registrar primeira ata</button>':'<p>Agende uma reunião primeiro para vincular uma ata.</p>'}</div>`}
    </div>
  `;
}

function bindDocsView(root){
  const pickMeetingForMinute=()=>{
    const ms=getMeetings();
    if(!ms.length)return toast('Agende uma reunião primeiro.');
    openMinuteModal(ms[0].id);
  };
  const b1=$('#btn-new-ata',root);if(b1)b1.onclick=pickMeetingForMinute;
  const b2=$('#btn-empty-ata',root);if(b2)b2.onclick=pickMeetingForMinute;

  $$('[data-edit-ata]',root).forEach(b=>b.onclick=()=>openMinuteModal(b.dataset.editAta));
  $$('[data-dl-ata]',root).forEach(b=>b.onclick=()=>{
    const a=getMinutes().find(x=>x.id===b.dataset.dlAta);
    if(!a)return;
    const text=`ATA DE REUNIÃO - SIGAR (UNI-CET)\nReunião: ${a.titulo}\nData: ${a.dataReuniao}\nRegistrada por: ${a.autorNome}\n\n--- RESUMO / DELIBERAÇÕES ---\n${a.conteudo}\n\n--- ENCAMINHAMENTOS ---\n${a.encaminhamentos||'Nenhum informado'}\n`;
    const blob=new Blob([text],{type:'text/plain;charset=utf-8'});
    const url=URL.createObjectURL(blob);
    const link=document.createElement('a');
    link.href=url;
    link.download=`ata-${a.titulo.toLowerCase().replace(/[^a-z0-9]+/g,'-').slice(0,36)}.txt`;
    document.body.appendChild(link);link.click();link.remove();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
  });
  $$('[data-del-ata]',root).forEach(b=>b.onclick=()=>{
    if(!confirm('Excluir esta ata?'))return;
    saveMinutes(getMinutes().filter(x=>x.id!==b.dataset.delAta));
    toast('Ata removida.');
    go('docs');
  });
}

function openMinuteModal(reuniaoId){
  const meetings=getMeetings();
  const meeting=meetings.find(m=>m.id===reuniaoId)||meetings[0];
  if(!meeting)return toast('Nenhuma reunião encontrada.');
  const existing=getMinutes().find(a=>a.reuniaoId===meeting.id);

  const html=`
    <form id="f-ata">
      <div class="form-grid">
        <div class="fgroup full">
          <label for="ata-meet">Reunião vinculada</label>
          <select id="ata-meet" class="sel">
            ${meetings.map(m=>`<option value="${esc(m.id)}" ${m.id===meeting.id?'selected':''}>${esc(m.titulo)} (${fmtDateShort(m.data).full} ${esc(m.hora)})</option>`).join('')}
          </select>
        </div>
        <div class="fgroup full">
          <label for="ata-txt">Deliberações e Resumo da Reunião *</label>
          <textarea id="ata-txt" class="txa" style="min-height:130px" placeholder="Descreva os principais pontos discutidos e decisões tomadas..." required>${esc(existing?existing.conteudo:'')}</textarea>
        </div>
        <div class="fgroup full">
          <label for="ata-enc">Encaminhamentos e Responsáveis</label>
          <textarea id="ata-enc" class="txa" placeholder="Ações definidas, prazos e setores responsáveis...">${esc(existing?existing.encaminhamentos:'')}</textarea>
        </div>
      </div>
      <div class="modal-foot">
        <button type="button" class="btn-s" id="m-cancel">Cancelar</button>
        <button type="submit" class="btn-p">${ic('check',16)}Salvar Ata</button>
      </div>
    </form>
  `;
  openModal(existing?'Editar Ata da Reunião':'Registrar Ata da Reunião',html);
  $('#m-cancel').onclick=closeModal;
  $('#ata-meet').onchange=e=>{
    const m=meetings.find(x=>x.id===e.target.value);
    const ex=m&&getMinutes().find(a=>a.reuniaoId===m.id);
    $('#ata-txt').value=ex?ex.conteudo:'';
    $('#ata-enc').value=ex?ex.encaminhamentos:'';
  };
  $('#f-ata').onsubmit=e=>{
    e.preventDefault();
    const mid=$('#ata-meet').value;
    const m=meetings.find(x=>x.id===mid);
    const conteudo=$('#ata-txt').value.trim();
    const encaminhamentos=$('#ata-enc').value.trim();
    if(!m||!conteudo)return toast('Preencha o conteúdo da ata.');

    const list=getMinutes();
    const idx=list.findIndex(a=>a.reuniaoId===m.id);
    const rec={
      id:idx>=0?list[idx].id:uid('ata'),
      reuniaoId:m.id,
      titulo:m.titulo,
      dataReuniao:`${fmtDateShort(m.data).full} às ${m.hora}`,
      conteudo,
      encaminhamentos,
      autorUser:cur?cur.user:'',
      autorNome:cur?cur.nome:'Sistema',
      atualizadoEm:new Date().toISOString()
    };
    if(idx>=0)list[idx]=rec;
    else list.push(rec);
    saveMinutes(list);
    logActivity(`Ata da reunião "${m.titulo}" foi salva`);
    closeModal();
    toast('Ata salva com sucesso!');
    go('docs');
  };
}
