/* SIGAR – Convocações, Lembretes no Sistema, E-mail, WhatsApp e Alerta Automático */

let reminderTimer=null;

function getMyReminders(){
  if(!cur)return [];
  return getReminders().filter(r=>r.destinatarioUser===cur.user);
}

function getUnreadCount(){
  return getMyReminders().filter(r=>!r.lido).length;
}

function updateBellBadge(){
  const cnt=getUnreadCount();
  const badge=$('#bell-cnt');
  if(badge){
    badge.textContent=cnt>99?'99+':String(cnt);
    badge.hidden=cnt===0;
  }
  const navBadge=$('.nav button[data-k="convocacoes"] .nav-badge');
  if(navBadge){
    navBadge.textContent=cnt>99?'99+':String(cnt);
    navBadge.hidden=cnt===0;
  }
}

function dispatchSystemReminders(meeting,tipo='lembrete',customMsg='',recipientsOverride=null){
  const targets=recipientsOverride||meeting.participantes||[];
  if(!targets.length)return 0;

  const list=getReminders();
  const baseText=buildReminderText(meeting,customMsg);
  const now=new Date().toISOString();

  targets.forEach(p=>{
    list.unshift({
      id:uid('rem'),
      reuniaoId:meeting.id,
      reuniaoTitulo:meeting.titulo,
      tipo,
      mensagem:baseText,
      destinatarioUser:p.user,
      destinatarioNome:p.nome,
      destinatarioEmail:p.email||'',
      destinatarioTelefone:p.telefone||'',
      setor:p.setor||'',
      cargo:p.cargo||'',
      canal:'sistema',
      enviadoPor:cur?cur.user:'sistema',
      enviadoPorNome:cur?cur.nome:'SIGAR Automático',
      enviadoEm:now,
      lido:false
    });
  });

  saveReminders(list.slice(0,300));
  const label=tipo==='convocacao'?'Convocação enviada':tipo==='cancelamento'?'Aviso de cancelamento enviado':'Lembrete enviado';
  logActivity(`${label} para ${targets.length} participante(s) — "${meeting.titulo}"`);
  updateBellBadge();
  return targets.length;
}

function respondMeetingInvite(meetingId,status){
  if(!cur)return;
  const meetings=getMeetings();
  const m=meetings.find(x=>x.id===meetingId);
  if(!m)return;
  const p=(m.participantes||[]).find(x=>x.user===cur.user);
  if(!p)return;
  p.status=status;
  p.respondidoEm=new Date().toISOString();
  saveMeetings(meetings);
  logActivity(`${cur.nome} marcou presença como "${status}" em "${m.titulo}"`);
  toast(status==='Confirmado'?'Presença confirmada!':'Convite recusado.');
  go(view);
}

function openQuickReminderModal(meetingId){
  const meeting=getMeetings().find(m=>m.id===meetingId);
  if(!meeting)return toast('Reunião não encontrada.');
  const parts=meeting.participantes||[];
  const sectorsInMeeting=[...new Map(parts.map(p=>[p.setorId||p.setor,{id:p.setorId||p.setor,nome:p.setor}])).values()];

  const html=`
    <div class="form-grid">
      <div class="fgroup full">
        <div class="recipient-preview" style="margin-top:0">
          <b>${esc(meeting.titulo)}</b><br>
          <span>${fmtDateShort(meeting.data).full} às ${esc(meeting.hora)} • ${esc(meeting.modalidade||'Presencial')}${meeting.local?' • '+esc(meeting.local):''}</span>
        </div>
      </div>

      <div class="fgroup">
        <label for="rem-scope">Filtrar destinatários</label>
        <select id="rem-scope" class="sel">
          <option value="todos">Todos os convocados (${parts.length})</option>
          <option value="pendentes">Apenas quem não confirmou (${parts.filter(p=>p.status==='Pendente').length})</option>
          ${sectorsInMeeting.map(s=>`<option value="sec::${esc(s.id)}">Somente setor: ${esc(s.nome)}</option>`).join('')}
        </select>
      </div>

      <div class="fgroup">
        <label>Resumo dos destinatários</label>
        <div id="rem-cnt" class="inp" style="background:var(--mint);color:var(--brand);font-weight:600"></div>
      </div>

      <div class="fgroup full">
        <label for="rem-msg">Mensagem adicional do lembrete (opcional)</label>
        <textarea id="rem-msg" class="txa" placeholder="Ex.: Favor confirmar presença e trazer o relatório do setor."></textarea>
      </div>

      <div class="fgroup full">
        <label>Prévia do texto do lembrete</label>
        <pre id="rem-preview" style="margin:0;padding:12px;border-radius:10px;background:var(--bg);border:1px solid var(--line);font:inherit;font-size:13px;white-space:pre-wrap;color:var(--mut)"></pre>
      </div>

      <div class="fgroup full">
        <label>Canais de envio</label>
        <div class="btn-row">
          <button type="button" class="btn-mail" id="rem-send-real-email">${ic('mail',16)}Enviar E-mail Real</button>
          <button type="button" class="btn-p" id="rem-send-sys">${ic('bell',16)}Enviar no Sistema</button>
          <a id="rem-mail-link" class="btn-s" href="#">${ic('mail',16)}App de E-mail (mailto)</a>
          <a id="rem-wa-all" class="btn-wa" target="_blank" rel="noopener noreferrer" href="#">${ic('msg',16)}WhatsApp</a>
          <button type="button" class="btn-s" id="rem-ics">${ic('download',16)}Baixar .ics</button>
        </div>
        <small class="hint" style="margin-top:4px">
          Status do e-mail real: <b>${emailState.online?(emailState.configured?`SMTP ativo (${esc(emailState.user)})`:'Modo teste Ethereal'):'Servidor offline (rode npm start na pasta sigar)'}</b> —
          <button type="button" class="link" id="rem-cfg-email" style="font-size:12px">Configurar / Testar SMTP</button>
        </small>
      </div>

      <div class="fgroup full" id="rem-wa-list"></div>
    </div>

    <div class="modal-foot">
      <button type="button" class="btn-s" id="m-cancel">Fechar</button>
    </div>
  `;

  openModal('Enviar Lembrete da Reunião',html);
  $('#m-cancel').onclick=closeModal;

  function getFilteredRecipients(){
    const scope=$('#rem-scope').value;
    if(scope==='pendentes')return parts.filter(p=>p.status==='Pendente');
    if(scope.startsWith('sec::')){
      const sid=scope.slice(5);
      return parts.filter(p=>(p.setorId||p.setor)===sid);
    }
    return parts;
  }

  function refreshChannels(){
    const recs=getFilteredRecipients();
    const customMsg=$('#rem-msg').value;
    const text=buildReminderText(meeting,customMsg);
    $('#rem-cnt').textContent=`${recs.length} destinatário(s)`;
    $('#rem-preview').textContent=text;

    const emails=recs.map(r=>r.email).filter(Boolean);
    $('#rem-mail-link').href=buildMailtoUrl(emails,`Lembrete de Reunião: ${meeting.titulo}`,text);
    $('#rem-wa-all').href=buildWhatsAppUrl('',text);

    const withPhone=recs.filter(r=>cleanPhone(r.telefone));
    const waList=$('#rem-wa-list');
    if(withPhone.length){
      waList.innerHTML=`
        <label style="margin-bottom:4px;display:block">Envio direto via WhatsApp (pessoas com telefone cadastrado)</label>
        <div class="part-chips">
          ${withPhone.map(r=>`<a class="btn-s btn-sm" target="_blank" rel="noopener noreferrer" href="${esc(buildWhatsAppUrl(r.telefone,text))}">${ic('msg',14)}${esc(r.nome)} <small style="color:var(--mut)">(${esc(r.cargo)})</small></a>`).join('')}
        </div>`;
    }else{
      waList.innerHTML='<small class="hint">Cadastre o número de WhatsApp nos usuários para habilitar botões de envio direto por pessoa.</small>';
    }
  }

  $('#rem-scope').onchange=refreshChannels;
  $('#rem-msg').oninput=refreshChannels;
  refreshChannels();

  $('#rem-cfg-email').onclick=()=>openEmailConfigModal();

  $('#rem-send-real-email').onclick=async()=>{
    const recs=getFilteredRecipients();
    if(!recs.length)return toast('Nenhum destinatário selecionado para este filtro.');
    const btn=$('#rem-send-real-email');
    btn.disabled=true;
    const msg=$('#rem-msg').value;
    const res=await sendRealMeetingEmail({type:'lembrete',meeting,recipients:recs,customMessage:msg});
    btn.disabled=false;
    if(res.ok&&res.mode==='smtp'){
      dispatchSystemReminders(meeting,'lembrete',msg,recs);
      closeModal();
      go(view);
    }
  };

  $('#rem-send-sys').onclick=()=>{
    const recs=getFilteredRecipients();
    if(!recs.length)return toast('Nenhum destinatário selecionado para este filtro.');
    const n=dispatchSystemReminders(meeting,'lembrete',$('#rem-msg').value,recs);
    toast(`Lembrete enviado no sistema para ${n} participante(s)!`);
    closeModal();
    go(view);
  };

  $('#rem-ics').onclick=()=>{
    downloadICS(meeting);
    toast('Arquivo .ics baixado!');
  };
}

function renderRemindersView(){
  const meetings=getMeetings();
  const scheduled=meetings.filter(m=>m.status==='Agendada').sort((a,b)=>(parseMeetingDate(a.data,a.hora)?.getTime()||0)-(parseMeetingDate(b.data,b.hora)?.getTime()||0));
  const myInvites=scheduled.filter(m=>cur&&(m.participantes||[]).some(p=>p.user===cur.user));
  const myNotifs=getMyReminders();
  const unread=myNotifs.filter(n=>!n.lido).length;
  const sentByMe=cur?getReminders().filter(r=>r.enviadoPor===cur.user).slice(0,15):[];

  const tipoLabel=t=>({
    convocacao:'Convocação',
    lembrete:'Lembrete',
    lembrete_auto:'Lembrete Automático',
    alteracao:'Reunião Atualizada',
    cancelamento:'Cancelamento'
  }[t]||'Aviso');

  return `
    <div class="sec-head">
      <div>
        <h2>${ic('send',22)}Convocações e Lembretes</h2>
        <p>Confirme presença nas suas reuniões, acompanhe alertas e envie lembretes por sistema, e-mail ou WhatsApp.</p>
      </div>
      <div class="btn-row">
        ${unread?`<button type="button" class="btn-s" id="btn-read-all">${ic('check',16)}Marcar todas como lidas (${unread})</button>`:''}
        ${scheduled.length?`<button type="button" class="btn-p" id="btn-dispatch-any">${ic('send',16)}Disparar Lembrete</button>`:''}
      </div>
    </div>

    <div class="two">
      <section class="panel">
        <h3>${ic('cal',18)}Minhas Convocações (${myInvites.length})</h3>
        ${myInvites.length?`<div class="cards-stack">
          ${myInvites.map(m=>{
            const dt=fmtDateShort(m.data);
            const me=(m.participantes||[]).find(p=>p.user===cur.user);
            const stTag=me?.status==='Confirmado'?'<span class="tag">Confirmado</span>':me?.status==='Recusado'?'<span class="tag tag-err">Recusado</span>':'<span class="tag tag-warn">Aguardando resposta</span>';
            return `
              <div class="notif-item">
                <div style="flex:1;min-width:200px">
                  <div class="btn-row" style="justify-content:space-between;margin-bottom:4px">
                    <b>${esc(m.titulo)}</b>
                    ${stTag}
                  </div>
                  <div class="meeting-meta">
                    <span>${ic('clock',13)}${dt.full} às ${esc(m.hora)}</span>
                    <span>${ic('building',13)}${esc(m.modalidade||'Presencial')}${m.local?' • '+esc(m.local):''}</span>
                  </div>
                  <div class="btn-row" style="margin-top:10px">
                    <button type="button" class="btn-p btn-sm" data-rsvp="${esc(m.id)}::Confirmado">${ic('check',14)}Confirmar</button>
                    <button type="button" class="btn-s btn-sm" data-rsvp="${esc(m.id)}::Recusado">${ic('x',14)}Recusar</button>
                    <button type="button" class="btn-s btn-sm" data-ics="${esc(m.id)}">${ic('download',14)}.ics</button>
                  </div>
                </div>
              </div>`;
          }).join('')}
        </div>`:'<div class="empty"><p>Você não possui convocações futuras no momento.</p></div>'}
      </section>

      <section class="panel">
        <h3>${ic('bell',18)}Meus Lembretes Recebidos (${myNotifs.length})</h3>
        ${myNotifs.length?`<div class="cards-stack">
          ${myNotifs.slice(0,20).map(n=>`
            <div class="notif-item ${n.lido?'':'notif-unread'}">
              <div style="flex:1;min-width:200px">
                <div class="btn-row" style="justify-content:space-between">
                  <span class="tag ${n.tipo==='cancelamento'?'tag-err':n.tipo==='lembrete_auto'?'tag-warn':''}">${tipoLabel(n.tipo)}</span>
                  <small style="color:var(--mut)">${fmtRelTime(n.enviadoEm)}</small>
                </div>
                <p>${esc(n.mensagem)}</p>
                <small style="color:var(--mut);display:block;margin-top:6px">Enviado por ${esc(n.enviadoPorNome||'Sistema')}</small>
              </div>
              ${!n.lido?`<button type="button" class="btn-s btn-sm" data-read-one="${esc(n.id)}">Marcar lido</button>`:''}
            </div>`).join('')}
        </div>`:'<div class="empty"><p>Nenhum lembrete recebido ainda.</p></div>'}
      </section>
    </div>

    <section class="panel panel-top">
      <h3>${ic('send',18)}Central de Disparo de Lembretes por Reunião</h3>
      ${scheduled.length?`
        <div class="wrap">
          <table>
            <tr><th>Reunião</th><th>Data / Horário</th><th>Público-alvo</th><th>Confirmados</th><th>Ações</th></tr>
            ${scheduled.map(m=>{
              const parts=m.participantes||[];
              const conf=parts.filter(p=>p.status==='Confirmado').length;
              return `
                <tr>
                  <td><b>${esc(m.titulo)}</b></td>
                  <td>${fmtDateShort(m.data).full} às ${esc(m.hora)}</td>
                  <td>${esc(describeMeetingTargets(m))}</td>
                  <td><span class="tag">${conf}/${parts.length}</span></td>
                  <td>
                    <div class="btn-row">
                      <button type="button" class="btn-p btn-sm" data-send-rem="${esc(m.id)}">${ic('send',14)}Enviar Lembrete</button>
                      <button type="button" class="btn-s btn-sm" data-ics="${esc(m.id)}">${ic('download',14)}.ics</button>
                    </div>
                  </td>
                </tr>`;
            }).join('')}
          </table>
        </div>
      `:'<div class="empty"><p>Agende uma reunião para enviar convocações e lembretes para os setores e cargos.</p><button type="button" class="btn-p" id="btn-rem-new-meet">Agendar Reunião</button></div>'}
    </section>

    ${sentByMe.length?`
      <section class="panel panel-top">
        <h3>${ic('clock',18)}Últimos Lembretes Enviados por Você</h3>
        <div class="wrap">
          <table>
            <tr><th>Destinatário</th><th>Setor / Cargo</th><th>Reunião</th><th>Tipo</th><th>Data</th></tr>
            ${sentByMe.map(r=>`
              <tr>
                <td>${esc(r.destinatarioNome)}</td>
                <td>${esc(r.setor)} • ${esc(r.cargo)}</td>
                <td>${esc(r.reuniaoTitulo)}</td>
                <td><span class="tag tag-mut">${tipoLabel(r.tipo)}</span></td>
                <td>${fmtRelTime(r.enviadoEm)}</td>
              </tr>`).join('')}
          </table>
        </div>
      </section>`:''}
  `;
}

function bindRemindersView(root){
  const bReadAll=$('#btn-read-all',root);
  if(bReadAll)bReadAll.onclick=()=>{
    const list=getReminders().map(r=>cur&&r.destinatarioUser===cur.user?{...r,lido:true}:r);
    saveReminders(list);
    updateBellBadge();
    toast('Todos os lembretes foram marcados como lidos.');
    go('convocacoes');
  };

  const bDisp=$('#btn-dispatch-any',root);
  if(bDisp)bDisp.onclick=()=>{
    const sched=getMeetings().filter(m=>m.status==='Agendada');
    if(sched.length)openQuickReminderModal(sched[0].id);
  };

  const bNewMeet=$('#btn-rem-new-meet',root);
  if(bNewMeet)bNewMeet.onclick=()=>openMeetingModal();

  $$('[data-read-one]',root).forEach(b=>b.onclick=()=>{
    const id=b.dataset.readOne;
    saveReminders(getReminders().map(r=>r.id===id?{...r,lido:true}:r));
    updateBellBadge();
    go('convocacoes');
  });

  $$('[data-rsvp]',root).forEach(b=>b.onclick=()=>{
    const [mid,st]=b.dataset.rsvp.split('::');
    respondMeetingInvite(mid,st);
  });

  $$('[data-send-rem]',root).forEach(b=>b.onclick=()=>openQuickReminderModal(b.dataset.sendRem));

  $$('[data-ics]',root).forEach(b=>b.onclick=()=>{
    const m=getMeetings().find(x=>x.id===b.dataset.ics);
    if(m){downloadICS(m);toast('Arquivo .ics baixado!');}
  });
}

/* Motor automático de lembretes por proximidade da reunião */
function checkUpcomingAutoReminders(){
  if(!cur)return;
  const now=Date.now();
  const meetings=getMeetings();
  const existingRems=getReminders();
  let triggered=false;

  meetings.forEach(m=>{
    if(m.status!=='Agendada')return;
    const mePart=(m.participantes||[]).find(p=>p.user===cur.user);
    if(!mePart||mePart.status==='Recusado')return;
    const dt=parseMeetingDate(m.data,m.hora);
    if(!dt)return;
    const diffMin=(dt.getTime()-now)/60000;
    const lead=+m.lembreteAntecedencia||30;
    if(diffMin>=0&&diffMin<=lead){
      const already=existingRems.some(r=>r.reuniaoId===m.id&&r.destinatarioUser===cur.user&&r.tipo==='lembrete_auto');
      if(!already){
        dispatchSystemReminders(
          m,
          'lembrete_auto',
          `Sua reunião começa em aproximadamente ${Math.max(1,Math.round(diffMin))} minuto(s)!`,
          [mePart]
        );
        toast(`Lembrete: "${m.titulo}" começa em ${Math.max(1,Math.round(diffMin))} min!`);
        triggered=true;
      }
    }
  });

  if(triggered)updateBellBadge();
}

function startReminderWatcher(){
  if(reminderTimer)clearInterval(reminderTimer);
  checkUpcomingAutoReminders();
  reminderTimer=setInterval(checkUpcomingAutoReminders,30000);
}
