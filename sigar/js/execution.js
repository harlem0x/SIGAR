/* SIGAR – Workspace da Sessão (MOD-02: Frequência/Áudio/Galeria • MOD-03: IA/Revisão/Homologação • MOD-04: Assinatura SHA-256) */

let sessionTab = 'freq';
let mediaRecorder = null;
let recordedChunks = [];
let recordStartTs = 0;
let recordTick = null;

async function openMeetingWorkspace(meetingId, initialTab = 'freq') {
  sessionTab = initialTab;
  appState.activeMeetingId = meetingId;
  await reloadActiveMeeting();
  go('sessao');
}

async function reloadActiveMeeting() {
  if (!appState.activeMeetingId) return;
  const [mRes, minRes] = await Promise.all([
    apiRequest(`/api/meetings/${appState.activeMeetingId}`),
    apiRequest(`/api/meetings/${appState.activeMeetingId}/minute`)
  ]);
  appState.activeMeetingDetail = mRes.meeting;
  appState.activeMinuteBundle = minRes;
}

function minuteStatusBadge(st) {
  const map = {
    RASCUNHO_IA: ['tag-warn', 'Rascunho IA (Requer Revisão Humana — RN005)'],
    EM_REVISAO: ['tag-info', 'Em Revisão Humana'],
    HOMOLOGADA: ['tag', 'Homologada'],
    EM_ASSINATURA: ['tag-info', 'Em Assinatura Eletrônica'],
    ASSINADA_BLOQUEADA: ['tag', 'Assinada e Bloqueada (RN007)']
  };
  const [cls, label] = map[st] || ['tag-mut', st || 'Não iniciada'];
  return `<span class="tag ${cls}">${label}</span>`;
}

function renderSessionView() {
  const m = appState.activeMeetingDetail;
  const mb = appState.activeMinuteBundle;
  if (!m) {
    return `<div class="empty"><p>Selecione uma reunião para abrir a sala de execução.</p><button type="button" class="btn-p" id="btn-back-meets">Ir para Reuniões</button></div>`;
  }

  const min = mb?.minute || null;
  const acc = m.access || {};
  const dt = fmtDateShort(m.meetingDate);

  return `
    <div class="sec-head">
      <div>
        <div class="btn-row" style="margin-bottom:6px">
          <button type="button" class="btn-s btn-sm" id="btn-back-meets">← Voltar para Reuniões</button>
          <span class="tag">${esc(m.colegiadoCode)}</span>
          <span class="tag ${m.confidentialityLevel === 'CONFIDENCIAL' ? 'tag-err' : 'tag-mut'}">${esc(m.confidentialityLevel)}</span>
          ${min ? minuteStatusBadge(min.status) : '<span class="tag tag-mut">Sem ata</span>'}
        </div>
        <h2>${esc(m.title)}</h2>
        <p>${dt.full} às ${esc(m.meetingTime)} • ${esc(m.modality)}${m.locationOrLink ? ' • ' + esc(m.locationOrLink) : ''}</p>
      </div>
    </div>

    <div class="picker-tabs" id="sess-tabs">
      <button type="button" data-stab="freq" class="${sessionTab === 'freq' ? 'active' : ''}">1. Frequência e Quórum (MOD-02)</button>
      <button type="button" data-stab="media" class="${sessionTab === 'media' ? 'active' : ''}">2. Áudio Imutável e Galeria (${(m.audios || []).length} / ${(m.attachments || []).length})</button>
      <button type="button" data-stab="ata" class="${sessionTab === 'ata' ? 'active' : ''}">3. IA, Revisão e Homologação (MOD-03)</button>
      <button type="button" data-stab="sign" class="${sessionTab === 'sign' ? 'active' : ''}">4. Assinatura SHA-256 e Bloqueio (MOD-04)</button>
    </div>

    ${sessionTab === 'freq' ? renderAttendanceTab(m, acc) : ''}
    ${sessionTab === 'media' ? renderMediaTab(m, acc) : ''}
    ${sessionTab === 'ata' ? renderMinuteTab(m, mb, acc) : ''}
    ${sessionTab === 'sign' ? renderSignatureTab(m, mb, acc) : ''}
  `;
}

function renderAttendanceTab(m, acc) {
  const qBadge = m.quorumMet
    ? `<span class="tag">Quórum Atingido (${m.quorumPresent}/${m.quorumRequired} mínimo)</span>`
    : `<span class="tag tag-warn">Quórum Insuficiente (${m.quorumPresent}/${m.quorumRequired} mínimo)</span>`;

  return `
    <div class="panel">
      <div class="btn-row" style="justify-content:space-between;margin-bottom:12px">
        <h3 style="margin:0">${ic('users', 18)}Controle de Frequência e Apuração de Quórum (RF003 / RN003)</h3>
        <div class="btn-row">${qBadge} <span class="tag tag-info">Modo: ${esc(m.sessionMode)}</span></div>
      </div>

      <form id="f-attendance">
        <div class="wrap">
          <table>
            <tr><th>Participante</th><th>Setor / Cargo</th><th>RSVP Prévio</th><th>Frequência na Sessão</th><th>Observação</th></tr>
            ${m.participants.map(p => `
              <tr>
                <td><b>${esc(p.fullName)}</b></td>
                <td>${esc(p.sectorName)} • ${esc(p.jobRoleName)}</td>
                <td><span class="tag tag-mut">${esc(p.rsvpStatus)}</span></td>
                <td>
                  <select class="sel" data-att-user="${esc(p.userId)}" ${acc.canRecordAttendance ? '' : 'disabled'} style="min-width:155px">
                    ${['NAO_REGISTRADO', 'PRESENTE', 'AUSENTE', 'JUSTIFICADO'].map(st => `<option value="${st}" ${p.attendanceStatus === st ? 'selected' : ''}>${st}</option>`).join('')}
                  </select>
                </td>
                <td>
                  <input class="inp" data-att-note="${esc(p.userId)}" value="${esc(p.attendanceNote || p.rsvpJustification || '')}" placeholder="Opcional" ${acc.canRecordAttendance ? '' : 'disabled'}>
                </td>
              </tr>`).join('')}
          </table>
        </div>

        ${acc.canRecordAttendance ? `
          <div class="form-grid" style="margin-top:14px">
            <div class="fgroup">
              <label for="att-mode">Modo da Sessão (regra de quórum)</label>
              <select id="att-mode" class="sel">
                <option value="DELIBERATIVA" ${m.sessionMode === 'DELIBERATIVA' ? 'selected' : ''}>Deliberativa (com quórum regimental)</option>
                <option value="INFORMATIVA" ${m.sessionMode === 'INFORMATIVA' ? 'selected' : ''}>Informativa (permite gravar sem quórum deliberativo)</option>
                <option value="SEM_QUORUM" ${m.sessionMode === 'SEM_QUORUM' ? 'selected' : ''}>Sem Quórum (bloqueia gravação deliberativa)</option>
              </select>
            </div>
            <div class="fgroup">
              <label for="att-qnote">Registro de ocorrência de quórum (opcional)</label>
              <input id="att-qnote" class="inp" value="${esc(m.quorumNote || '')}" placeholder="Ex.: Aguardado 15 min regimentais">
            </div>
          </div>
          <div class="btn-row" style="margin-top:14px">
            <button type="submit" class="btn-p">${ic('check', 16)}Salvar Frequência e Recalcular Quórum</button>
          </div>
        ` : '<p class="note">Somente o Secretário ou Presidente/Responsável pode alterar o registro de frequência.</p>'}
      </form>
    </div>`;
}

function renderMediaTab(m, acc) {
  const audios = m.audios || [];
  const attachments = m.attachments || [];
  const locked = Boolean(m.minute && ['HOMOLOGADA', 'EM_ASSINATURA', 'ASSINADA_BLOQUEADA'].includes(m.minute.status));

  return `
    <div class="two">
      <section class="panel">
        <h3>${ic('mic', 18)}Gravação de Áudio Bruto Imutável (RF004 / RF005 / RN004)</h3>
        ${acc.canUploadAudio ? `
          <div class="recipient-preview" style="margin-top:0;margin-bottom:14px">
            <b>Gravador Web Direto no Navegador</b><br>
            <span>O arquivo gravado é armazenado como somente-leitura com hash SHA-256 (nunca sobrescrito).</span>
            <div class="btn-row" style="margin-top:10px">
              <button type="button" class="btn-p btn-sm" id="btn-rec-start">${ic('mic', 15)}Iniciar Gravação</button>
              <button type="button" class="btn-d btn-sm" id="btn-rec-stop" disabled>Parar e Salvar Áudio Bruto</button>
              <span id="rec-timer" class="tag tag-mut">00:00</span>
            </div>
          </div>

          <form id="f-audio-upload" style="margin-bottom:16px">
            <label style="font-size:13px;font-weight:600;display:block;margin-bottom:6px">Contingência: Upload manual de áudio (WebM, OGG, WAV, MP3, M4A — até 200 MB)</label>
            <div class="btn-row">
              <input type="file" id="inp-audio-file" accept="audio/*" class="inp" style="flex:1">
              <button type="submit" class="btn-s btn-sm">Enviar Áudio</button>
            </div>
          </form>
        ` : ''}

        ${audios.length ? `<div class="cards-stack">
          ${audios.map(a => `
            <div class="notif-item" style="flex-direction:column;align-items:stretch">
              <div class="btn-row" style="justify-content:space-between">
                <b>${esc(a.originalName)}</b>
                <span class="tag">IMUTÁVEL • ${(a.sizeBytes / 1024).toFixed(1)} KB</span>
              </div>
              <small style="color:var(--mut)">SHA-256: <code>${esc(a.sha256Hash.slice(0, 28))}...</code> • Origem: ${esc(a.captureSource)}</small>
              <audio controls preload="none" src="${esc(a.streamUrl)}" style="width:100%;margin-top:8px"></audio>
            </div>`).join('')}
        </div>` : '<div class="empty"><p>Nenhum áudio bruto gravado ou enviado para esta reunião.</p></div>'}
      </section>

      <section class="panel">
        <h3>${ic('folder', 18)}Galeria de Fotos e Anexos (RF015 / RN010)</h3>
        ${acc.canUploadAttachments && !locked ? `
          <form id="f-att-upload" style="margin-bottom:16px">
            <div class="form-grid">
              <div class="fgroup full">
                <label for="inp-att-file">Anexar foto ou documento (JPG, PNG ou PDF — até 10 MB)</label>
                <input type="file" id="inp-att-file" accept=".jpg,.jpeg,.png,.pdf,image/jpeg,image/png,application/pdf" class="inp" required>
              </div>
              <div class="fgroup full">
                <label for="inp-att-caption">Legenda (opcional)</label>
                <input id="inp-att-caption" class="inp" placeholder="Ex.: Registro fotográfico da lista assinada / slides">
              </div>
            </div>
            <div class="btn-row" style="margin-top:10px">
              <button type="submit" class="btn-p btn-sm">${ic('plus', 15)}Enviar Anexo</button>
            </div>
          </form>
        ` : ''}

        ${attachments.length ? `
          <div class="sector-grid" style="grid-template-columns:repeat(auto-fill,minmax(170px,1fr))">
            ${attachments.map(a => `
              <div class="sector-card" style="padding:10px;gap:8px">
                ${a.mimeType.startsWith('image/')
                  ? `<a href="${esc(a.downloadUrl)}" target="_blank" rel="noopener noreferrer"><img src="${esc(a.downloadUrl)}" alt="${esc(a.originalName)}" style="width:100%;height:110px;object-fit:cover;border-radius:8px;border:1px solid var(--line)"></a>`
                  : `<div style="height:110px;display:flex;align-items:center;justify-content:center;background:var(--mint);border-radius:8px;color:var(--brand);font-weight:700">PDF</div>`}
                <div style="font-size:12px"><b>${esc(a.originalName)}</b>${a.caption ? `<br><span style="color:var(--mut)">${esc(a.caption)}</span>` : ''}</div>
                <div class="btn-row" style="justify-content:space-between">
                  <a class="btn-s btn-sm" href="${esc(a.downloadUrl)}" target="_blank" rel="noopener noreferrer">${ic('download', 13)}Abrir</a>
                  ${acc.canDeleteAttachments && !locked ? `<button type="button" class="btn-d btn-sm" data-del-att="${esc(a.id)}">${ic('trash', 13)}</button>` : ''}
                </div>
              </div>`).join('')}
          </div>` : '<div class="empty"><p>Nenhuma fotografia ou documento anexado.</p></div>'}
      </section>
    </div>`;
}

function renderMinuteTab(m, mb, acc) {
  const min = mb?.minute || null;
  const ver = min?.currentVersion || null;
  const transcripts = mb?.transcripts || [];
  const locked = Boolean(min && ['HOMOLOGADA', 'EM_ASSINATURA', 'ASSINADA_BLOQUEADA'].includes(min.status));

  return `
    <div class="panel">
      <div class="btn-row" style="justify-content:space-between;margin-bottom:14px">
        <div>
          <h3 style="margin:0">${ic('doc', 18)}Transcrição IA, Revisão Humana e Homologação (MOD-03 — RF006/007/008)</h3>
          <small style="color:var(--mut)">RN005: Nenhuma ata de IA é publicada ou liberada para assinatura sem revisão e homologação humana.</small>
        </div>
        <div class="btn-row">
          ${min ? minuteStatusBadge(min.status) : ''}
          ${acc.canEditMinute && !locked ? `<button type="button" class="btn-mail btn-sm" id="btn-run-ai">${ic('mic', 15)}Gerar Transcrição e Minuta (IA)</button>` : ''}
        </div>
      </div>

      ${transcripts.length ? `
        <details style="margin-bottom:14px;border:1px solid var(--line);border-radius:10px;padding:10px 12px">
          <summary style="cursor:pointer;font-weight:600;color:var(--brand)">Ver Transcrição Bruta da IA (${esc(transcripts[0].provider)} • ${fmtRelTime(transcripts[0].createdAt)})</summary>
          <pre style="white-space:pre-wrap;font:inherit;font-size:13px;color:var(--mut);margin:10px 0 0">${esc(transcripts[0].rawText)}</pre>
        </details>` : ''}

      <form id="f-minute-edit">
        <div class="form-grid">
          <div class="fgroup full">
            <label for="min-body">Texto Formal da Ata (Padrão UNI-CET — RN012) *</label>
            <textarea id="min-body" class="txa" style="min-height:240px" ${locked || !acc.canEditMinute ? 'readonly' : ''} placeholder="Clique em 'Gerar Transcrição e Minuta (IA)' ou redija a ata formal da sessão...">${esc(ver ? ver.bodyContent : '')}</textarea>
          </div>
          <div class="fgroup full">
            <label for="min-ref">Encaminhamentos, Responsáveis e Prazos</label>
            <textarea id="min-ref" class="txa" ${locked || !acc.canEditMinute ? 'readonly' : ''}>${esc(ver ? ver.referrals : '')}</textarea>
          </div>
        </div>

        <div class="btn-row" style="margin-top:14px;justify-content:space-between">
          <div class="btn-row">
            ${acc.canEditMinute && !locked ? `<button type="submit" class="btn-p">${ic('check', 16)}Salvar Revisão Humana</button>` : ''}
            ${min && min.status === 'EM_REVISAO' && acc.canApproveMinute
              ? `<button type="button" class="btn-wa" id="btn-approve-min">${ic('check', 16)}Homologar Ata e Liberar Assinaturas (RN005)</button>`
              : ''}
          </div>
          ${min && min.status === 'RASCUNHO_IA'
            ? '<small style="color:#b45309;font-weight:600">Salve a Revisão Humana antes de liberar para homologação.</small>'
            : ''}
        </div>
      </form>
    </div>`;
}

function renderSignatureTab(m, mb, acc) {
  const min = mb?.minute || null;
  if (!min || !['EM_ASSINATURA', 'ASSINADA_BLOQUEADA'].includes(min.status)) {
    return `
      <div class="panel">
        <div class="empty">
          <p>A ata ainda não foi homologada para assinatura eletrônica.</p>
          <p style="font-size:13px">Conclua a revisão humana e a homologação na aba <b>3. IA, Revisão e Homologação</b>.</p>
        </div>
      </div>`;
  }

  const meSigned = min.signatures.some(s => s.userId === appState.user?.id && s.isValid);
  const locked = min.status === 'ASSINADA_BLOQUEADA';
  const verifyHref = `/verificar?code=${encodeURIComponent(min.verificationCode || '')}`;

  return `
    <div class="cards-stack">
      <div class="panel" style="border-left:5px solid ${locked ? '#16a34a' : '#2563eb'}">
        <div class="btn-row" style="justify-content:space-between;margin-bottom:8px">
          <h3 style="margin:0">${ic('lock', 18)}Integridade Criptográfica e Validação Pública (RF012 / RF013 / RF014)</h3>
          ${minuteStatusBadge(min.status)}
        </div>
        <p style="margin:0 0 8px;font-size:13px;color:var(--mut)">
          <b>Código de Verificação:</b> <code>${esc(min.verificationCode)}</code> • <b>Versão:</b> v${min.currentVersionNum} • <b>Homologada por:</b> ${esc(min.approvedByName || '')}
        </p>
        <p style="margin:0 0 12px;font-size:12px;word-break:break-all;background:var(--bg);padding:8px 10px;border-radius:8px;border:1px solid var(--line)">
          <b>SHA-256:</b> <code>${esc(min.finalSha256)}</code>
        </p>
        <div class="btn-row">
          <a class="btn-s btn-sm" href="${verifyHref}" target="_blank" rel="noopener noreferrer">${ic('check', 15)}Abrir Portal Público de Verificação</a>
        </div>
      </div>

      <div class="two">
        <section class="panel">
          <h3>${ic('users', 18)}Quadro de Signatários (${min.signatures.filter(s => s.isValid).length}/${min.requiredSigners.length})</h3>
          <div class="wrap">
            <table>
              <tr><th>Signatário</th><th>Status</th><th>Método / Horário</th></tr>
              ${min.requiredSigners.map(s => `
                <tr>
                  <td><b>${esc(s.fullName)}</b><br><small style="color:var(--mut)">${esc(s.jobRoleName)}</small></td>
                  <td>${s.signed ? '<span class="tag">Assinado</span>' : '<span class="tag tag-warn">Pendente</span>'}</td>
                  <td>${s.signed ? `${esc(s.authMethod)} • ${fmtRelTime(s.signedAt)}` : '—'}</td>
                </tr>`).join('')}
            </table>
          </div>
        </section>

        <section class="panel">
          <h3>${ic('lock', 18)}Assinar ou Contestar Ata (RF011 / RN006)</h3>
          ${locked ? `
            <div class="recipient-preview" style="margin-top:0">
              <b>Documento congelado definitivamente (RN007).</b><br>
              <span>Todas as assinaturas foram coletadas em ${fmtRelTime(min.lockedAt)}. Edições e exclusões estão bloqueadas no sistema e no banco de dados.</span>
            </div>
          ` : meSigned ? `
            <div class="recipient-preview" style="margin-top:0">
              <b>Sua assinatura eletrônica já foi registrada!</b><br>
              <span>Aguardando os demais signatários concluírem para o bloqueio definitivo.</span>
            </div>
          ` : acc.canSignMinute ? `
            <form id="f-sign-min">
              <div class="form-grid">
                <div class="fgroup full">
                  <label for="sig-method">Confirmação de Identidade</label>
                  <select id="sig-method" class="sel">
                    <option value="PASSWORD">Confirmar com minha Senha do SIGAR</option>
                    <option value="EMAIL_OTP">Confirmar com Código OTP enviado ao meu E-mail</option>
                  </select>
                </div>
                <div class="fgroup full" id="sig-pw-wrap">
                  <label for="sig-pw">Digite sua senha atual *</label>
                  <input id="sig-pw" class="inp" type="password" placeholder="Sua senha de acesso">
                </div>
                <div class="fgroup full" id="sig-otp-wrap" hidden>
                  <div class="btn-row" style="margin-bottom:8px">
                    <button type="button" class="btn-mail btn-sm" id="btn-req-otp">${ic('mail', 14)}Enviar código OTP por e-mail</button>
                    <span id="otp-hint" style="font-size:12px;color:var(--mut)"></span>
                  </div>
                  <label for="sig-otp">Código OTP de 6 dígitos *</label>
                  <input id="sig-otp" class="inp" placeholder="000000" maxlength="6">
                </div>
              </div>
              <div class="btn-row" style="margin-top:12px">
                <button type="submit" class="btn-p">${ic('check', 16)}Assinar Ata Eletronicamente</button>
              </div>
            </form>

            <div style="margin-top:18px;padding-top:14px;border-top:1px solid var(--line)">
              <details>
                <summary style="cursor:pointer;color:#dc2626;font-weight:600;font-size:13px">Discorda do texto? Contestar Ata (reabre revisão)</summary>
                <form id="f-contest-min" style="margin-top:10px">
                  <textarea id="contest-reason" class="txa" placeholder="Descreva objetivamente o ponto a corrigir (mínimo 10 caracteres)..." required></textarea>
                  <button type="submit" class="btn-d btn-sm" style="margin-top:8px">Registrar Contestação e Reabrir v${min.currentVersionNum + 1}</button>
                </form>
              </details>
            </div>
          ` : '<p class="note">Você tem acesso de leitura, mas não consta na lista de signatários obrigatórios desta ata.</p>'}

          ${min.contestations.length ? `
            <div style="margin-top:14px;padding-top:12px;border-top:1px solid var(--line)">
              <b style="font-size:13px">Histórico de Contestações:</b>
              ${min.contestations.map(c => `<div class="act"><b>${esc(c.userName)}:</b> ${esc(c.reason)}<small>${fmtRelTime(c.createdAt)}</small></div>`).join('')}
            </div>` : ''}
        </section>
      </div>
    </div>`;
}

function bindSessionView(root) {
  const bBack = $('#btn-back-meets', root);
  if (bBack) bBack.onclick = () => go('reunioes');

  $$('[data-stab]', root).forEach(b => b.onclick = () => {
    sessionTab = b.dataset.stab;
    go('sessao');
  });

  const m = appState.activeMeetingDetail;
  const min = appState.activeMinuteBundle?.minute;
  if (!m) return;

  /* Tab 1: Frequência */
  const fAtt = $('#f-attendance', root);
  if (fAtt) {
    fAtt.onsubmit = async e => {
      e.preventDefault();
      const records = [];
      $$('[data-att-user]', fAtt).forEach(sel => {
        const uid = sel.dataset.attUser;
        const noteEl = $(`[data-att-note="${uid}"]`, fAtt);
        records.push({ userId: uid, status: sel.value, note: noteEl ? noteEl.value : '' });
      });
      try {
        const res = await apiRequest(`/api/meetings/${m.id}/attendance`, {
          method: 'PATCH',
          body: { records, sessionMode: $('#att-mode')?.value, quorumNote: $('#att-qnote')?.value || '' }
        });
        toast(res.quorum.met ? 'Frequência salva! Quórum atingido.' : `Frequência salva (${res.quorum.sessionMode}).`);
        await reloadActiveMeeting();
        go('sessao');
      } catch (ex) { toast(ex.message); }
    };
  }

  /* Tab 2: Áudio WebRecorder + Upload + Galeria */
  const bRecStart = $('#btn-rec-start', root);
  const bRecStop = $('#btn-rec-stop', root);
  const timerEl = $('#rec-timer', root);
  if (bRecStart && bRecStop) {
    bRecStart.onclick = async () => {
      if (!navigator.mediaDevices || !window.MediaRecorder) {
        return toast('Navegador sem suporte a MediaRecorder. Use o upload manual de contingência.');
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        recordedChunks = [];
        const mime = MediaRecorder.isTypeSupported('audio/webm') ? 'audio/webm' : '';
        mediaRecorder = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream);
        mediaRecorder.ondataavailable = ev => { if (ev.data.size > 0) recordedChunks.push(ev.data); };
        mediaRecorder.onstop = async () => {
          stream.getTracks().forEach(t => t.stop());
          clearInterval(recordTick);
          const durationSeconds = Math.max(1, Math.round((Date.now() - recordStartTs) / 1000));
          const blob = new Blob(recordedChunks, { type: mediaRecorder.mimeType || 'audio/webm' });
          const fd = new FormData();
          fd.append('audio', blob, `gravacao-${m.id}.webm`);
          fd.append('captureSource', 'WEB_RECORDER');
          fd.append('durationSeconds', String(durationSeconds));
          toast('Enviando áudio bruto imutável...');
          try {
            await apiRequest(`/api/meetings/${m.id}/audios`, { method: 'POST', body: fd, isFormData: true });
            toast('Áudio bruto salvo com hash SHA-256!');
            await reloadActiveMeeting();
            go('sessao');
          } catch (ex) { toast(ex.message); }
        };
        recordStartTs = Date.now();
        mediaRecorder.start(1000);
        bRecStart.disabled = true;
        bRecStop.disabled = false;
        recordTick = setInterval(() => {
          const sec = Math.floor((Date.now() - recordStartTs) / 1000);
          if (timerEl) timerEl.textContent = `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`;
        }, 500);
      } catch (ex) {
        toast('Permissão de microfone negada ou indisponível: ' + ex.message);
      }
    };
    bRecStop.onclick = () => {
      if (mediaRecorder && mediaRecorder.state !== 'inactive') {
        bRecStop.disabled = true;
        mediaRecorder.stop();
      }
    };
  }

  const fAudio = $('#f-audio-upload', root);
  if (fAudio) {
    fAudio.onsubmit = async e => {
      e.preventDefault();
      const file = $('#inp-audio-file')?.files?.[0];
      if (!file) return toast('Selecione um arquivo de áudio.');
      const fd = new FormData();
      fd.append('audio', file, file.name);
      fd.append('captureSource', 'MANUAL_UPLOAD');
      try {
        toast('Enviando áudio bruto...');
        await apiRequest(`/api/meetings/${m.id}/audios`, { method: 'POST', body: fd, isFormData: true });
        toast('Áudio bruto salvo com integridade SHA-256!');
        await reloadActiveMeeting();
        go('sessao');
      } catch (ex) { toast(ex.message); }
    };
  }

  const fAttUp = $('#f-att-upload', root);
  if (fAttUp) {
    fAttUp.onsubmit = async e => {
      e.preventDefault();
      const file = $('#inp-att-file')?.files?.[0];
      if (!file) return toast('Selecione um arquivo JPG, PNG ou PDF.');
      const fd = new FormData();
      fd.append('file', file, file.name);
      fd.append('caption', $('#inp-att-caption')?.value || '');
      try {
        await apiRequest(`/api/meetings/${m.id}/attachments`, { method: 'POST', body: fd, isFormData: true });
        toast('Anexo salvo na galeria!');
        await reloadActiveMeeting();
        go('sessao');
      } catch (ex) { toast(ex.message); }
    };
  }

  $$('[data-del-att]', root).forEach(b => b.onclick = async () => {
    if (!confirm('Remover este anexo da reunião?')) return;
    try {
      await apiRequest(`/api/meetings/${m.id}/attachments/${b.dataset.delAtt}`, { method: 'DELETE' });
      toast('Anexo removido.');
      await reloadActiveMeeting();
      go('sessao');
    } catch (ex) { toast(ex.message); }
  });

  /* Tab 3: IA, Revisão e Homologação */
  const bAi = $('#btn-run-ai', root);
  if (bAi) {
    bAi.onclick = async () => {
      bAi.disabled = true;
      toast('Processando transcrição e minuta com IA...');
      try {
        await apiRequest(`/api/meetings/${m.id}/ai/process`, { method: 'POST', body: {} });
        toast('Rascunho gerado pela IA! Faça a revisão humana antes de homologar.');
        await reloadActiveMeeting();
        go('sessao');
      } catch (ex) {
        toast(ex.message);
        bAi.disabled = false;
      }
    };
  }

  const fMin = $('#f-minute-edit', root);
  if (fMin) {
    fMin.onsubmit = async e => {
      e.preventDefault();
      try {
        await apiRequest(`/api/meetings/${m.id}/minute`, {
          method: 'POST',
          body: { bodyContent: $('#min-body').value, referrals: $('#min-ref').value }
        });
        toast('Revisão humana da ata salva!');
        await reloadActiveMeeting();
        go('sessao');
      } catch (ex) { toast(ex.message); }
    };
  }

  const bApp = $('#btn-approve-min', root);
  if (bApp && min) {
    bApp.onclick = async () => {
      if (!confirm('Confirmar homologação formal desta ata e liberar para assinatura eletrônica com hash SHA-256?')) return;
      try {
        await apiRequest(`/api/minutes/${min.id}/approve`, { method: 'POST', body: {} });
        toast('Ata homologada e liberada para assinaturas!');
        await reloadActiveMeeting();
        sessionTab = 'sign';
        go('sessao');
      } catch (ex) { toast(ex.message); }
    };
  }

  /* Tab 4: Assinatura Eletrônica e Contestação */
  const selMethod = $('#sig-method', root);
  if (selMethod) {
    selMethod.onchange = () => {
      const isOtp = selMethod.value === 'EMAIL_OTP';
      $('#sig-pw-wrap').hidden = isOtp;
      $('#sig-otp-wrap').hidden = !isOtp;
    };
  }

  const bOtp = $('#btn-req-otp', root);
  if (bOtp && min) {
    bOtp.onclick = async () => {
      bOtp.disabled = true;
      try {
        const res = await apiRequest(`/api/minutes/${min.id}/signatures/challenge`, { method: 'POST', body: {} });
        const hint = $('#otp-hint');
        if (hint) {
          hint.innerHTML = 'Código enviado (válido por 10 min).' +
            (res.previewUrl ? ` <a href="${esc(res.previewUrl)}" target="_blank" rel="noopener noreferrer">Abrir prévia</a>` : '');
        }
        toast('Código OTP enviado para seu e-mail!');
      } catch (ex) {
        toast(ex.message);
      } finally {
        bOtp.disabled = false;
      }
    };
  }

  const fSign = $('#f-sign-min', root);
  if (fSign && min) {
    fSign.onsubmit = async e => {
      e.preventDefault();
      const method = $('#sig-method').value;
      try {
        const res = await apiRequest(`/api/minutes/${min.id}/signatures`, {
          method: 'POST',
          body: {
            method,
            password: $('#sig-pw')?.value || '',
            otpCode: $('#sig-otp')?.value || ''
          }
        });
        toast(res.lockedNow
          ? 'Última assinatura registrada! Ata bloqueada definitivamente (SHA-256).'
          : 'Assinatura eletrônica registrada com sucesso!');
        await reloadActiveMeeting();
        go('sessao');
      } catch (ex) { toast(ex.message); }
    };
  }

  const fContest = $('#f-contest-min', root);
  if (fContest && min) {
    fContest.onsubmit = async e => {
      e.preventDefault();
      const reason = $('#contest-reason').value.trim();
      if (!confirm('Contestar esta ata invalidará assinaturas já colhidas e reabrirá revisão. Continuar?')) return;
      try {
        await apiRequest(`/api/minutes/${min.id}/contest`, { method: 'POST', body: { reason } });
        toast('Contestação registrada! Nova versão aberta para revisão.');
        await reloadActiveMeeting();
        sessionTab = 'ata';
        go('sessao');
      } catch (ex) { toast(ex.message); }
    };
  }
}
