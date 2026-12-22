/* SIGAR – Reuniões (MOD-01) e Acervo de Atas via API com RBAC/ABAC */

const meetFilter = { q: '', status: 'todas', colegiado: 'todos' };

function meetingStatusTag(st) {
  if (st === 'REALIZADA') return '<span class="tag">Realizada</span>';
  if (st === 'CANCELADA') return '<span class="tag tag-err">Cancelada</span>';
  if (st === 'EM_ANDAMENTO') return '<span class="tag tag-warn">Em andamento</span>';
  return '<span class="tag tag-info">Agendada</span>';
}

function rsvpDot(st) {
  if (st === 'CONFIRMADO') return '<span class="dot dot-ok" title="Confirmado"></span>';
  if (st === 'RECUSADO') return '<span class="dot dot-no" title="Recusado"></span>';
  return '<span class="dot dot-wait" title="Pendente/Justificado"></span>';
}

function formatLeadTime(mins) {
  const m = +mins || 30;
  if (m >= 1440) return `${Math.round(m / 1440)} dia(s) antes`;
  if (m >= 60) return `${Math.round(m / 60)}h antes`;
  return `${m} min antes`;
}

function renderMeetingsView() {
  const colegiados = appState.colegiados || [];
  const meetings = appState.meetings || [];
  const q = meetFilter.q.trim().toLowerCase();

  const filtered = meetings.filter(m => {
    if (meetFilter.status !== 'todas' && m.status !== meetFilter.status) return false;
    if (meetFilter.colegiado !== 'todos' && m.colegiadoId !== meetFilter.colegiado) return false;
    if (q) {
      const hay = `${m.title} ${m.agenda} ${m.locationOrLink} ${m.colegiadoName} ${m.colegiadoCode} ${m.participants.map(p => p.fullName).join(' ')}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  return `
    <div class="sec-head">
      <div>
        <h2>${ic('cal', 22)}Reuniões</h2>
        <p>Exibindo apenas reuniões permitidas ao seu perfil e colegiados (RBAC / RN009).</p>
      </div>
      ${can('meetings:create') ? `<div class="btn-row"><button type="button" class="btn-p" id="btn-new-meeting">${ic('plus', 18)}Agendar Reunião</button></div>` : ''}
    </div>

    <div class="toolbar">
      <div class="search-box">
        ${ic('search', 17)}
        <input id="m-search" class="inp" type="search" value="${esc(meetFilter.q)}" placeholder="Buscar por título, pauta, colegiado ou participante...">
      </div>
      <select id="m-f-status" class="sel" aria-label="Filtrar por status">
        <option value="todas" ${meetFilter.status === 'todas' ? 'selected' : ''}>Todos os status</option>
        <option value="AGENDADA" ${meetFilter.status === 'AGENDADA' ? 'selected' : ''}>Agendadas</option>
        <option value="EM_ANDAMENTO" ${meetFilter.status === 'EM_ANDAMENTO' ? 'selected' : ''}>Em andamento</option>
        <option value="REALIZADA" ${meetFilter.status === 'REALIZADA' ? 'selected' : ''}>Realizadas</option>
        <option value="CANCELADA" ${meetFilter.status === 'CANCELADA' ? 'selected' : ''}>Canceladas</option>
      </select>
      <select id="m-f-col" class="sel" aria-label="Filtrar por colegiado">
        <option value="todos">Todos os colegiados</option>
        ${colegiados.map(c => `<option value="${esc(c.id)}" ${meetFilter.colegiado === c.id ? 'selected' : ''}>${esc(c.code)} — ${esc(c.name)}</option>`).join('')}
      </select>
    </div>

    ${filtered.length
      ? `<div class="cards-stack">${filtered.map(renderMeetingCard).join('')}</div>`
      : `<div class="empty">${ic('cal', 36)}<p>Nenhuma reunião encontrada.</p>${can('meetings:create') ? `<button type="button" class="btn-p" id="btn-empty-meet">${ic('plus', 16)}Agendar primeira reunião</button>` : ''}</div>`}
  `;
}

function renderMeetingCard(m) {
  const dt = fmtDateShort(m.meetingDate);
  const parts = m.participants || [];
  const confirmed = parts.filter(p => p.rsvpStatus === 'CONFIRMADO').length;
  const mePart = appState.user ? parts.find(p => p.userId === appState.user.id) : null;
  const acc = m.access || {};

  return `
    <article class="meeting-card">
      <div class="meeting-top">
        <div class="meeting-head">
          <div class="date">${dt.dia}<small>${dt.mes}</small></div>
          <div>
            <div class="btn-row" style="margin-bottom:4px">
              <span class="tag">${esc(m.colegiadoCode)}</span>
              <span class="tag ${m.confidentialityLevel === 'CONFIDENCIAL' ? 'tag-err' : 'tag-mut'}">${esc(m.confidentialityLevel)}</span>
              ${m.minute ? minuteStatusBadge(m.minute.status) : ''}
            </div>
            <h3>${esc(m.title)}</h3>
            <div class="meeting-meta">
              <span>${ic('clock', 14)}${dt.full} às ${esc(m.meetingTime)} (${m.durationMinutes} min)</span>
              <span>${ic('building', 14)}${esc(m.modality)}${m.locationOrLink ? ' • ' + esc(m.locationOrLink) : ''}</span>
              <span>${ic('bell', 14)}Lembrete: ${formatLeadTime(m.reminderLeadMinutes)}</span>
            </div>
          </div>
        </div>
        <div class="btn-row">
          ${meetingStatusTag(m.status)}
          <span class="tag tag-mut">${confirmed}/${parts.length} RSVP • ${m.audioCount} áudio(s) • ${m.attachmentCount} anexo(s)</span>
        </div>
      </div>

      <p class="meeting-desc"><b>Pauta:</b> ${esc(m.agenda)}</p>

      <div class="part-chips">
        ${parts.map(p => `
          <span class="chip" title="${esc(p.sectorName)} • ${esc(p.jobRoleName)} (RSVP: ${esc(p.rsvpStatus)} | Presença: ${esc(p.attendanceStatus)})">
            ${rsvpDot(p.rsvpStatus)}
            <span>${esc(p.fullName)}</span>
            <small>${esc(p.jobRoleName)}</small>
          </span>`).join('')}
      </div>

      <div class="btn-row" style="padding-top:8px;border-top:1px solid var(--line)">
        <button type="button" class="btn-p btn-sm" data-open-session="${esc(m.id)}">${ic('mic', 14)}Abrir Sessão / Mídias / Ata</button>
        ${mePart && m.status === 'AGENDADA' ? `
          <button type="button" class="btn-s btn-sm" data-rsvp="${esc(m.id)}::CONFIRMADO">${ic('check', 14)}${mePart.rsvpStatus === 'CONFIRMADO' ? 'Confirmado' : 'Confirmar RSVP'}</button>
          <button type="button" class="btn-s btn-sm" data-rsvp="${esc(m.id)}::RECUSADO">${ic('x', 14)}Recusar</button>
        ` : ''}
        ${acc.canEdit && m.status === 'AGENDADA' ? `<button type="button" class="btn-s btn-sm" data-send-rem="${esc(m.id)}">${ic('send', 14)}Lembrete</button>` : ''}
        <button type="button" class="btn-s btn-sm" data-ics="${esc(m.id)}">${ic('download', 14)}.ics</button>
        ${acc.canEdit && m.status !== 'CANCELADA' ? `<button type="button" class="btn-s btn-sm" data-edit-meet="${esc(m.id)}">${ic('edit', 14)}Editar</button>` : ''}
        ${acc.canCancel && m.status === 'AGENDADA' ? `<button type="button" class="btn-d btn-sm" data-cancel-meet="${esc(m.id)}">${ic('x', 14)}Cancelar</button>` : ''}
        ${acc.canDelete && m.audioCount === 0 && (!m.minute || !['HOMOLOGADA', 'EM_ASSINATURA', 'ASSINADA_BLOQUEADA'].includes(m.minute.status))
          ? `<button type="button" class="btn-d btn-sm" data-del-meet="${esc(m.id)}">${ic('trash', 14)}Excluir</button>` : ''}
      </div>
    </article>`;
}

function bindMeetingsView(root) {
  const bNew = $('#btn-new-meeting', root);
  if (bNew) bNew.onclick = () => openMeetingModal();
  const bEmpty = $('#btn-empty-meet', root);
  if (bEmpty) bEmpty.onclick = () => openMeetingModal();

  const search = $('#m-search', root);
  if (search) search.oninput = e => { meetFilter.q = e.target.value; renderCurrentViewKeepFocus('#m-search'); };
  const fSt = $('#m-f-status', root);
  if (fSt) fSt.onchange = e => { meetFilter.status = e.target.value; go('reunioes'); };
  const fCol = $('#m-f-col', root);
  if (fCol) fCol.onchange = e => { meetFilter.colegiado = e.target.value; go('reunioes'); };

  $$('[data-open-session]', root).forEach(b => b.onclick = () => openMeetingWorkspace(b.dataset.openSession, 'freq'));
  $$('[data-rsvp]', root).forEach(b => b.onclick = () => {
    const [mid, st] = b.dataset.rsvp.split('::');
    respondMeetingInvite(mid, st);
  });
  $$('[data-send-rem]', root).forEach(b => b.onclick = () => openQuickReminderModal(b.dataset.sendRem));
  $$('[data-ics]', root).forEach(b => b.onclick = () => {
    const m = appState.meetings.find(x => x.id === b.dataset.ics);
    if (m) {
      downloadICS({
        id: m.id, titulo: m.title, data: m.meetingDate, hora: m.meetingTime,
        duracao: m.durationMinutes, modalidade: m.modality, local: m.locationOrLink,
        descricao: m.agenda, lembreteAntecedencia: m.reminderLeadMinutes
      });
      toast('Arquivo .ics baixado!');
    }
  });
  $$('[data-edit-meet]', root).forEach(b => b.onclick = () => openMeetingModal({ meetingId: b.dataset.editMeet }));
  $$('[data-cancel-meet]', root).forEach(b => b.onclick = () => openCancelMeetingModal(b.dataset.cancelMeet));
  $$('[data-del-meet]', root).forEach(b => b.onclick = async () => {
    if (!confirm('Remover esta reunião agendada (soft-delete)?')) return;
    try {
      await apiRequest(`/api/meetings/${b.dataset.delMeet}`, { method: 'DELETE' });
      toast('Reunião removida.');
      await refreshMeetingsData();
      go('reunioes');
    } catch (ex) { toast(ex.message); }
  });
}

function openCancelMeetingModal(id) {
  const m = appState.meetings.find(x => x.id === id);
  if (!m) return;
  const html = `
    <form id="f-cancel-meet">
      <div class="form-grid">
        <div class="fgroup full">
          <div class="recipient-preview" style="margin-top:0">
            <b>${esc(m.title)}</b><br>
            <span>RN011: O cancelamento enviará notificação e e-mail (.ics cancelamento) automaticamente a todos os convocados.</span>
          </div>
        </div>
        <div class="fgroup full">
          <label for="cancel-reason">Motivo do cancelamento</label>
          <textarea id="cancel-reason" class="txa" placeholder="Informe o motivo para registro em auditoria e ciência dos convocados..."></textarea>
        </div>
      </div>
      <div class="modal-foot">
        <button type="button" class="btn-s" id="m-cancel-back">Voltar</button>
        <button type="submit" class="btn-d">${ic('x', 15)}Confirmar cancelamento</button>
      </div>
    </form>`;
  openModal('Cancelar Reunião', html);
  $('#m-cancel-back').onclick = closeModal;
  $('#f-cancel-meet').onsubmit = async e => {
    e.preventDefault();
    try {
      await apiRequest(`/api/meetings/${id}/cancel`, {
        method: 'POST',
        body: { reason: $('#cancel-reason').value.trim() }
      });
      toast('Reunião cancelada e convocados notificados (RN011).');
      closeModal();
      await Promise.all([refreshMeetingsData(), refreshNotificationsData()]);
      go('reunioes');
    } catch (ex) { toast(ex.message); }
  };
}

function openMeetingModal(opts = {}) {
  const existing = opts.meetingId ? appState.meetings.find(x => x.id === opts.meetingId) : null;
  const colegiados = appState.colegiados || [];
  const sectors = appState.sectors || [];
  const users = (appState.users || []).filter(u => u.isActive);

  const selSectors = new Set(existing?.targetSectors || []);
  const selUsers = new Set(existing?.targetUsers || (existing ? existing.participants.map(p => p.userId) : []));
  const nextHour = () => `${String((new Date().getHours() + 1) % 24).padStart(2, '0')}:00`;

  const html = `
    <form id="f-meeting">
      <div class="form-grid">
        <div class="fgroup full">
          <label for="mt-titulo">Título da Reunião *</label>
          <input id="mt-titulo" class="inp" value="${esc(existing ? existing.title : '')}" placeholder="Ex.: 3ª Sessão Ordinária do CONSU" required>
        </div>
        <div class="fgroup">
          <label for="mt-col">Colegiado *</label>
          <select id="mt-col" class="sel" ${existing ? 'disabled' : ''}>
            ${colegiados.map(c => `<option value="${esc(c.id)}" ${(existing?.colegiadoId || 'col_geral') === c.id ? 'selected' : ''}>${esc(c.code)} — ${esc(c.name)}</option>`).join('')}
          </select>
        </div>
        <div class="fgroup">
          <label for="mt-conf">Nível de Sigilo (RN009)</label>
          <select id="mt-conf" class="sel">
            ${[['PUBLICA', 'Pública (Institucional)'], ['RESTRITA_COLEGIADO', 'Restrita ao Colegiado'], ['CONFIDENCIAL', 'Confidencial (Apenas convocados/sigilo)']].map(([v, l]) =>
              `<option value="${v}" ${(existing?.confidentialityLevel || 'RESTRITA_COLEGIADO') === v ? 'selected' : ''}>${l}</option>`).join('')}
          </select>
        </div>
        <div class="fgroup">
          <label for="mt-data">Data *</label>
          <input id="mt-data" class="inp" type="date" value="${esc(existing ? existing.meetingDate : todayISO())}" required>
        </div>
        <div class="fgroup">
          <label for="mt-hora">Horário *</label>
          <input id="mt-hora" class="inp" type="time" value="${esc(existing ? existing.meetingTime : nextHour())}" required>
        </div>
        <div class="fgroup">
          <label for="mt-dur">Duração</label>
          <select id="mt-dur" class="sel">
            ${[30, 45, 60, 90, 120, 180].map(v => `<option value="${v}" ${(existing?.durationMinutes || 60) == v ? 'selected' : ''}>${v} minutos</option>`).join('')}
          </select>
        </div>
        <div class="fgroup">
          <label for="mt-mod">Modalidade</label>
          <select id="mt-mod" class="sel">
            ${['Presencial', 'Online', 'Híbrida'].map(v => `<option value="${v}" ${(existing?.modality || 'Presencial') === v ? 'selected' : ''}>${v}</option>`).join('')}
          </select>
        </div>
        <div class="fgroup">
          <label for="mt-local">Sala ou Link</label>
          <input id="mt-local" class="inp" value="${esc(existing ? existing.locationOrLink : '')}" placeholder="Ex.: Sala 101 ou https://meet.google.com/...">
        </div>
        <div class="fgroup">
          <label for="mt-lemb">Lembrete Automático</label>
          <select id="mt-lemb" class="sel">
            ${[[15, '15 min antes'], [30, '30 min antes'], [60, '1h antes'], [120, '2h antes'], [1440, '1 dia antes']].map(([v, t]) =>
              `<option value="${v}" ${(existing?.reminderLeadMinutes || 30) == v ? 'selected' : ''}>${t}</option>`).join('')}
          </select>
        </div>
        <div class="fgroup full">
          <label for="mt-desc">Pauta da Reunião * (obrigatória — RN001)</label>
          <textarea id="mt-desc" class="txa" placeholder="Liste os tópicos de deliberação..." required>${esc(existing ? existing.agenda : '')}</textarea>
        </div>
        <div class="fgroup full">
          <label>Convocar por Setores (opcional)</label>
          <div class="picker-box" style="max-height:110px">
            ${sectors.map(s => `
              <label class="check-row">
                <input type="checkbox" data-ms-sec="${esc(s.id)}" ${selSectors.has(s.id) ? 'checked' : ''}>
                <span>${esc(s.name)}</span>
                <span class="meta">${s.userCount} pessoa(s)</span>
              </label>`).join('')}
          </div>
        </div>
        <div class="fgroup full">
          <label>Convocar Pessoas Específicas (se vazio, convoca membros do colegiado)</label>
          <div class="picker-box" style="max-height:140px">
            ${users.map(u => `
              <label class="check-row">
                <input type="checkbox" data-ms-usr="${esc(u.id)}" ${selUsers.has(u.id) ? 'checked' : ''}>
                <span><b>${esc(u.fullName)}</b> <small class="sector-meta">(${esc(u.sectorName)} • ${esc(u.profileName)})</small></span>
              </label>`).join('')}
          </div>
        </div>
      </div>
      <div class="modal-foot">
        <button type="button" class="btn-s" id="m-cancel">Cancelar</button>
        <button type="submit" class="btn-p">${ic('check', 16)}${existing ? 'Salvar e Retificar (RN011)' : 'Agendar e Disparar Convocações (RF002)'}</button>
      </div>
    </form>`;

  openModal(existing ? 'Editar Reunião' : 'Agendar Nova Reunião', html);
  $('#m-cancel').onclick = closeModal;

  const colSel = $('#mt-col');
  if (colSel && !existing) {
    colSel.onchange = () => {
      const col = colegiados.find(c => c.id === colSel.value);
      if (col) $('#mt-conf').value = col.defaultConfidentiality;
    };
  }

  $('#f-meeting').onsubmit = async e => {
    e.preventDefault();
    const targetSectors = $$('[data-ms-sec]:checked').map(c => c.dataset.msSec);
    const targetUsers = $$('[data-ms-usr]:checked').map(c => c.dataset.msUsr);
    const payload = {
      title: $('#mt-titulo').value.trim(),
      colegiadoId: $('#mt-col').value,
      confidentialityLevel: $('#mt-conf').value,
      meetingDate: $('#mt-data').value,
      meetingTime: $('#mt-hora').value,
      durationMinutes: Number($('#mt-dur').value) || 60,
      modality: $('#mt-mod').value,
      locationOrLink: $('#mt-local').value.trim(),
      reminderLeadMinutes: Number($('#mt-lemb').value) || 30,
      agenda: $('#mt-desc').value.trim(),
      targetSectors,
      targetUsers
    };
    try {
      if (existing) {
        await apiRequest(`/api/meetings/${existing.id}`, { method: 'PUT', body: payload });
        toast('Reunião atualizada e retificação disparada!');
      } else {
        await apiRequest('/api/meetings', { method: 'POST', body: payload });
        toast('Reunião agendada e convocações enviadas!');
      }
      closeModal();
      await Promise.all([refreshMeetingsData(), refreshNotificationsData()]);
      go('reunioes');
    } catch (ex) { toast(ex.message); }
  };
}

/* ================= ACERVO DE ATAS E DOCUMENTOS (RF009) ================= */
function renderDocsView() {
  const minutes = appState.minutes || [];
  return `
    <div class="sec-head">
      <div>
        <h2>${ic('folder', 22)}Acervo de Atas e Documentos</h2>
        <p>Atas visíveis conforme seu perfil RBAC e vínculo de colegiado (RN009).</p>
      </div>
      <div class="btn-row">
        <a href="/verificar" target="_blank" rel="noopener noreferrer" class="btn-s">${ic('check', 16)}Portal Público de Validação</a>
      </div>
    </div>

    <div class="panel">
      <h3>${ic('doc', 18)}Atas Registradas (${minutes.length})</h3>
      ${minutes.length ? `<div class="cards-stack">
        ${minutes.map(a => `
          <div class="notif-item">
            <div style="flex:1;min-width:240px">
              <div class="btn-row" style="margin-bottom:4px">
                <span class="tag">${esc(a.colegiadoCode)}</span>
                ${minuteStatusBadge(a.status)}
                <span class="tag tag-mut">v${a.version}</span>
              </div>
              <b>${esc(a.meetingTitle)}</b>
              <div class="meeting-meta" style="margin-top:4px">
                <span>${ic('cal', 13)}${fmtDateShort(a.meetingDate).full} às ${esc(a.meetingTime)}</span>
                <span>${ic('user', 13)}Última edição: ${esc(a.authorName)} • ${fmtRelTime(a.updatedAt)}</span>
              </div>
              <p>${esc(a.preview)}${a.preview.length >= 260 ? '...' : ''}</p>
              ${a.verificationCode ? `<small style="color:var(--brand)"><b>Código de Verificação:</b> <code>${esc(a.verificationCode)}</code></small>` : ''}
            </div>
            <div class="btn-row">
              <button type="button" class="btn-p btn-sm" data-open-min="${esc(a.meetingId)}">${ic('doc', 14)}Abrir Ata</button>
              ${a.verificationCode ? `<a class="btn-s btn-sm" href="/verificar?code=${encodeURIComponent(a.verificationCode)}" target="_blank" rel="noopener noreferrer">Validar</a>` : ''}
            </div>
          </div>`).join('')}
      </div>` : '<div class="empty"><p>Nenhuma ata registrada ainda. Abra uma reunião e inicie a sessão para gerar ou redigir a ata.</p></div>'}
    </div>`;
}

function bindDocsView(root) {
  $$('[data-open-min]', root).forEach(b => b.onclick = () => openMeetingWorkspace(b.dataset.openMin, 'ata'));
}
