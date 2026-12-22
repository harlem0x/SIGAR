/* SIGAR – Convocações, RSVP, Lembretes e Notificações via API */

function getUnreadCount() {
  return (appState.notifications || []).filter(n => !n.isRead).length;
}

function updateBellBadge() {
  const cnt = getUnreadCount();
  const badge = $('#bell-cnt');
  if (badge) {
    badge.textContent = cnt > 99 ? '99+' : String(cnt);
    badge.hidden = cnt === 0;
  }
  const navBadge = $('.nav button[data-k="convocacoes"] .nav-badge');
  if (navBadge) {
    navBadge.textContent = cnt > 99 ? '99+' : String(cnt);
    navBadge.hidden = cnt === 0;
  }
}

async function respondMeetingInvite(meetingId, status) {
  try {
    await apiRequest(`/api/meetings/${meetingId}/rsvp`, {
      method: 'PATCH',
      body: { status }
    });
    toast(status === 'CONFIRMADO' ? 'Presença prévia confirmada!' : 'Convite recusado.');
    await refreshMeetingsData();
    go(view);
  } catch (ex) {
    toast(ex.message);
  }
}

function openQuickReminderModal(meetingId) {
  const m = (appState.meetings || []).find(x => x.id === meetingId);
  if (!m) return toast('Reunião não encontrada.');
  const parts = m.participants || [];

  const html = `
    <form id="f-quick-rem">
      <div class="form-grid">
        <div class="fgroup full">
          <div class="recipient-preview" style="margin-top:0">
            <b>${esc(m.title)}</b><br>
            <span>${fmtDateShort(m.meetingDate).full} às ${esc(m.meetingTime)} • ${parts.length} convocado(s)</span>
          </div>
        </div>
        <div class="fgroup full">
          <label for="rem-scope">Destinatários</label>
          <select id="rem-scope" class="sel">
            <option value="todos">Todos os convocados (${parts.length})</option>
            <option value="pendentes">Apenas quem não confirmou RSVP (${parts.filter(p => p.rsvpStatus === 'PENDENTE').length})</option>
          </select>
        </div>
        <div class="fgroup full">
          <label for="rem-msg">Mensagem do lembrete (opcional)</label>
          <textarea id="rem-msg" class="txa" placeholder="Ex.: Favor revisar a pauta antes da sessão."></textarea>
        </div>
      </div>
      <div class="modal-foot">
        <button type="button" class="btn-s" id="m-cancel">Fechar</button>
        <button type="submit" class="btn-p">${ic('send', 15)}Disparar Lembrete (Sistema + E-mail)</button>
      </div>
    </form>`;

  openModal('Disparar Lembrete da Reunião', html);
  $('#m-cancel').onclick = closeModal;
  $('#f-quick-rem').onsubmit = async e => {
    e.preventDefault();
    try {
      const res = await apiRequest(`/api/meetings/${m.id}/reminders`, {
        method: 'POST',
        body: { scope: $('#rem-scope').value, customMessage: $('#rem-msg').value.trim(), sendEmail: true }
      });
      toast(`Lembrete disparado para ${res.notifiedCount} participante(s)!`);
      closeModal();
      await refreshNotificationsData();
      updateBellBadge();
    } catch (ex) { toast(ex.message); }
  };
}

function renderRemindersView() {
  const scheduled = (appState.meetings || []).filter(m => m.status === 'AGENDADA');
  const myInvites = scheduled.filter(m => appState.user && (m.participants || []).some(p => p.userId === appState.user.id));
  const notifs = appState.notifications || [];
  const unread = getUnreadCount();

  return `
    <div class="sec-head">
      <div>
        <h2>${ic('send', 22)}Convocações e Notificações</h2>
        <p>Acompanhe convocações, retificações (RN011), solicitações de assinatura e lembretes automáticos do servidor.</p>
      </div>
      <div class="btn-row">
        ${unread ? `<button type="button" class="btn-s" id="btn-read-all">${ic('check', 16)}Marcar todas como lidas (${unread})</button>` : ''}
      </div>
    </div>

    <div class="two">
      <section class="panel">
        <h3>${ic('cal', 18)}Minhas Próximas Convocações (${myInvites.length})</h3>
        ${myInvites.length ? `<div class="cards-stack">
          ${myInvites.map(m => {
            const dt = fmtDateShort(m.meetingDate);
            const me = m.participants.find(p => p.userId === appState.user.id);
            const stTag = me?.rsvpStatus === 'CONFIRMADO' ? '<span class="tag">Confirmado</span>'
              : me?.rsvpStatus === 'RECUSADO' ? '<span class="tag tag-err">Recusado</span>'
              : '<span class="tag tag-warn">Aguardando RSVP</span>';
            return `
              <div class="notif-item">
                <div style="flex:1;min-width:200px">
                  <div class="btn-row" style="justify-content:space-between;margin-bottom:4px">
                    <b>${esc(m.title)}</b>${stTag}
                  </div>
                  <div class="meeting-meta">
                    <span>${ic('clock', 13)}${dt.full} às ${esc(m.meetingTime)}</span>
                    <span>${ic('building', 13)}${esc(m.colegiadoCode)} • ${esc(m.modality)}</span>
                  </div>
                  <div class="btn-row" style="margin-top:10px">
                    <button type="button" class="btn-p btn-sm" data-rsvp="${esc(m.id)}::CONFIRMADO">${ic('check', 14)}Confirmar</button>
                    <button type="button" class="btn-s btn-sm" data-rsvp="${esc(m.id)}::RECUSADO">${ic('x', 14)}Recusar</button>
                    <button type="button" class="btn-s btn-sm" data-open-s="${esc(m.id)}">Abrir Sessão</button>
                  </div>
                </div>
              </div>`;
          }).join('')}
        </div>` : '<div class="empty"><p>Você não possui convocações futuras.</p></div>'}
      </section>

      <section class="panel">
        <h3>${ic('bell', 18)}Notificações Recebidas (${notifs.length})</h3>
        ${notifs.length ? `<div class="cards-stack">
          ${notifs.slice(0, 25).map(n => `
            <div class="notif-item ${n.isRead ? '' : 'notif-unread'}">
              <div style="flex:1;min-width:200px">
                <div class="btn-row" style="justify-content:space-between">
                  <span class="tag ${n.type === 'cancelamento' || n.type === 'contestacao' ? 'tag-err' : ''}">${esc(n.title)}</span>
                  <small style="color:var(--mut)">${fmtRelTime(n.createdAt)}</small>
                </div>
                <p>${esc(n.message)}</p>
                <small style="color:var(--mut);display:block;margin-top:6px">Enviado por ${esc(n.sentByName)}</small>
              </div>
              <div class="btn-row">
                ${n.meetingId ? `<button type="button" class="btn-s btn-sm" data-open-s="${esc(n.meetingId)}">Abrir</button>` : ''}
                ${!n.isRead ? `<button type="button" class="btn-s btn-sm" data-read-one="${esc(n.id)}">Lida</button>` : ''}
              </div>
            </div>`).join('')}
        </div>` : '<div class="empty"><p>Nenhuma notificação recebida ainda.</p></div>'}
      </section>
    </div>`;
}

function bindRemindersView(root) {
  const bReadAll = $('#btn-read-all', root);
  if (bReadAll) bReadAll.onclick = async () => {
    await apiRequest('/api/notifications/read-all', { method: 'POST' });
    await refreshNotificationsData();
    updateBellBadge();
    toast('Todas as notificações marcadas como lidas.');
    go('convocacoes');
  };

  $$('[data-read-one]', root).forEach(b => b.onclick = async () => {
    await apiRequest(`/api/notifications/${b.dataset.readOne}/read`, { method: 'PATCH' });
    await refreshNotificationsData();
    updateBellBadge();
    go('convocacoes');
  });

  $$('[data-rsvp]', root).forEach(b => b.onclick = () => {
    const [mid, st] = b.dataset.rsvp.split('::');
    respondMeetingInvite(mid, st);
  });

  $$('[data-open-s]', root).forEach(b => b.onclick = () => openMeetingWorkspace(b.dataset.openS, 'ata'));
}
