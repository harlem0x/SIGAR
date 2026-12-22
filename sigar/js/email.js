/* SIGAR – Cliente do servidor local de envio real de e-mails */

const EMAIL_API=(location.protocol==='http:'||location.protocol==='https:')&&location.port==='3000'
  ?''
  :'http://localhost:3000';

const emailState={
  online:false,
  configured:false,
  mode:'offline',
  host:'smtp.gmail.com',
  port:465,
  secure:true,
  user:'',
  from:''
};

async function refreshEmailStatus(){
  try{
    const res=await fetch(`${EMAIL_API}/api/email/status`,{cache:'no-store'});
    if(!res.ok)throw new Error('HTTP '+res.status);
    const data=await res.json();
    Object.assign(emailState,data,{online:true});
  }catch{
    emailState.online=false;
    emailState.configured=false;
    emailState.mode='offline';
  }
  updateEmailStatusButton();
  return emailState;
}

function updateEmailStatusButton(){
  const btn=$('#email-cfg-btn');
  const dot=$('#email-dot');
  if(!btn||!dot)return;
  if(!emailState.online){
    dot.className='status-dot dot-off';
    btn.title='Servidor de e-mail offline (clique para instruções)';
  }else if(emailState.configured){
    dot.className='status-dot dot-ok';
    btn.title=`E-mail real ativo (${emailState.user})`;
  }else{
    dot.className='status-dot dot-wait';
    btn.title='Servidor online (Modo teste Ethereal — clique para configurar Gmail/SMTP)';
  }
}

async function sendRealMeetingEmail({type='lembrete',meeting,recipients,customMessage='',silentResultModal=false}){
  const list=(recipients||meeting?.participantes||[])
    .map(r=>typeof r==='string'?r:r?.email)
    .filter(e=>e&&/^\S+@\S+\.\S+$/.test(e));

  if(!list.length){
    toast('Nenhum participante com e-mail válido para enviar.');
    return {ok:false};
  }

  try{
    const res=await fetch(`${EMAIL_API}/api/email/send`,{
      method:'POST',
      headers:{'Content-Type':'application/json'},
      body:JSON.stringify({
        type,
        meeting,
        recipients:list,
        customMessage,
        senderName:cur?`${cur.nome} (${cur.setor})`:'SIGAR UNI-CET'
      })
    });
    const data=await res.json();
    if(!res.ok||!data.ok)throw new Error(data.error||'Falha ao enviar e-mail.');

    const label=type==='cancelamento'?'E-mail de cancelamento':type==='convocacao'?'Convite por e-mail':'Lembrete por e-mail';
    if(data.mode==='smtp'){
      logActivity(`${label} enviado para ${data.sentTo.length} destinatário(s) — "${meeting.titulo}"`);
      toast(`${label} enviado para ${data.sentTo.length} e-mail(s)!`);
    }else{
      logActivity(`${label} enviado (modo teste Ethereal) — "${meeting.titulo}"`);
      toast(`${label} enviado no modo teste!`);
      if(!silentResultModal&&data.previewUrl){
        showEmailPreviewModal(data.previewUrl,data.sentTo,type);
      }
    }
    return data;
  }catch(err){
    const offline=/Failed to fetch|NetworkError|Load failed/i.test(String(err.message||err));
    if(offline){
      toast('Servidor local offline. Rode "npm start" na pasta sigar para enviar e-mail real.');
    }else{
      toast('Erro ao enviar e-mail: '+err.message);
    }
    return {ok:false,error:err.message};
  }
}

function showEmailPreviewModal(previewUrl,sentTo,type){
  const html=`
    <div class="fgroup">
      <p style="margin:0 0 10px;font-size:14px">
        O e-mail de <b>${type==='cancelamento'?'cancelamento':'aviso/convite'}</b> para <b>${esc((sentTo||[]).join(', '))}</b> foi gerado no <b>Modo Teste (Ethereal)</b> porque o Gmail/SMTP real ainda não foi configurado.
      </p>
      <div class="btn-row" style="margin:12px 0">
        <a class="btn-p" href="${esc(previewUrl)}" target="_blank" rel="noopener noreferrer">${ic('mail',16)}Visualizar e-mail enviado</a>
        <button type="button" class="btn-s" id="btn-go-smtp">Configurar meu Gmail agora</button>
      </div>
      <small class="hint">Depois de salvar seu Gmail + Senha de app, os e-mails chegarão direto na caixa de entrada real.</small>
    </div>
    <div class="modal-foot">
      <button type="button" class="btn-s" id="m-close-prev">Fechar</button>
    </div>
  `;
  openModal('E-mail de Teste Gerado',html);
  $('#m-close-prev').onclick=closeModal;
  $('#btn-go-smtp').onclick=()=>openEmailConfigModal();
}

async function openEmailConfigModal(){
  await refreshEmailStatus();

  const statusBanner=!emailState.online
    ?`<div class="recipient-preview" style="margin-top:0;border-color:rgba(220,38,38,.4)">
        <b style="color:#dc2626">Servidor local de e-mail está offline.</b><br>
        <span>Abra o terminal na pasta <code>sigar</code>, execute <code>npm start</code> e acesse <code>http://localhost:3000</code>.</span>
      </div>`
    :emailState.configured
      ?`<div class="recipient-preview" style="margin-top:0">
          <b>SMTP Real configurado e pronto!</b><br>
          <span>Conta ativa: <b>${esc(emailState.user)}</b> (${esc(emailState.host)}:${emailState.port})</span>
        </div>`
      :`<div class="recipient-preview" style="margin-top:0">
          <b>Servidor online (Modo Teste Ethereal).</b><br>
          <span>Configure seu Gmail abaixo para enviar e-mails reais direto para sua caixa de entrada, ou faça um teste imediato sem senha.</span>
        </div>`;

  const html=`
    <div class="cards-stack">
      ${statusBanner}

      <form id="f-smtp">
        <div class="form-grid">
          <div class="fgroup full">
            <label>Provedor rápido</label>
            <div class="btn-row">
              <button type="button" class="btn-s btn-sm" id="preset-gmail">Gmail (recomendado)</button>
              <button type="button" class="btn-s btn-sm" id="preset-outlook">Outlook / Hotmail</button>
            </div>
          </div>
          <div class="fgroup">
            <label for="smtp-host">Servidor SMTP</label>
            <input id="smtp-host" class="inp" value="${esc(emailState.host||'smtp.gmail.com')}" required>
          </div>
          <div class="fgroup">
            <label for="smtp-port">Porta</label>
            <input id="smtp-port" class="inp" type="number" value="${esc(emailState.port||465)}" required>
          </div>
          <div class="fgroup">
            <label for="smtp-user">Seu E-mail remetente *</label>
            <input id="smtp-user" class="inp" type="email" value="${esc(emailState.user||'')}" placeholder="seu.email@gmail.com" required>
          </div>
          <div class="fgroup">
            <label for="smtp-pass">Senha de App (16 caracteres) ${emailState.configured?'(deixe vazio p/ manter)':'*'}</label>
            <input id="smtp-pass" class="inp" type="password" placeholder="xxxx xxxx xxxx xxxx">
          </div>
          <div class="fgroup full">
            <small class="hint">No Gmail: ative a <b>Verificação em duas etapas</b> na Conta Google → pesquise por <b>Senhas de app</b> → crie uma senha para "SIGAR" e cole aqui. As credenciais ficam salvas apenas em <code>sigar/.env</code> na sua máquina.</small>
          </div>
        </div>
        <div class="btn-row" style="margin-top:12px">
          <button type="submit" class="btn-p" ${emailState.online?'':'disabled'}>${ic('check',16)}Salvar e verificar conexão</button>
          ${emailState.configured?`<button type="button" class="btn-d btn-sm" id="btn-clear-smtp">Limpar credenciais</button>`:''}
        </div>
      </form>

      <div style="border-top:1px solid var(--line);padding-top:14px">
        <h4 style="margin:0 0 10px;color:var(--brand);font-size:15px">Testar envio para o meu e-mail</h4>
        <form id="f-email-test" class="form-grid">
          <div class="fgroup">
            <label for="test-to">E-mail de destino</label>
            <input id="test-to" class="inp" type="email" value="${esc(cur?.email||emailState.user||'')}" placeholder="seu.email@gmail.com" required>
          </div>
          <div class="fgroup">
            <label for="test-type">Modelo do teste</label>
            <select id="test-type" class="sel">
              <option value="convocacao">Convite / Aviso de Reunião</option>
              <option value="cancelamento">Aviso de Cancelamento</option>
            </select>
          </div>
          <div class="fgroup full">
            <div class="btn-row">
              <button type="submit" class="btn-mail" id="btn-send-test" ${emailState.online?'':'disabled'}>${ic('send',15)}Enviar E-mail de Teste agora</button>
            </div>
            <div id="test-result" style="margin-top:8px;font-size:13px"></div>
          </div>
        </form>
      </div>
    </div>

    <div class="modal-foot">
      <button type="button" class="btn-s" id="m-close-smtp">Fechar</button>
    </div>
  `;

  openModal('Configurar e Testar E-mail Real',html);
  $('#m-close-smtp').onclick=closeModal;

  $('#preset-gmail').onclick=()=>{
    $('#smtp-host').value='smtp.gmail.com';
    $('#smtp-port').value='465';
  };
  $('#preset-outlook').onclick=()=>{
    $('#smtp-host').value='smtp-mail.outlook.com';
    $('#smtp-port').value='587';
  };

  const bClear=$('#btn-clear-smtp');
  if(bClear)bClear.onclick=async()=>{
    await fetch(`${EMAIL_API}/api/email/config`,{
      method:'POST',
      headers:{'Content-Type':'application/json'},
      body:JSON.stringify({clear:true})
    });
    toast('Credenciais SMTP removidas.');
    openEmailConfigModal();
  };

  $('#f-smtp').onsubmit=async e=>{
    e.preventDefault();
    const host=$('#smtp-host').value.trim();
    const port=Number($('#smtp-port').value)||465;
    const user=$('#smtp-user').value.trim();
    const pass=$('#smtp-pass').value.trim();
    if(!user)return toast('Informe o e-mail remetente.');
    if(!emailState.configured&&!pass)return toast('Informe a Senha de app.');

    toast('Verificando conexão SMTP...');
    try{
      const res=await fetch(`${EMAIL_API}/api/email/config`,{
        method:'POST',
        headers:{'Content-Type':'application/json'},
        body:JSON.stringify({
          host,port,secure:port===465,user,pass,
          from:`SIGAR UNI-CET <${user}>`,
          verify:true
        })
      });
      const data=await res.json();
      if(!res.ok||!data.ok)throw new Error(data.error||'Não foi possível validar o SMTP.');
      toast('SMTP salvo e conexão verificada com sucesso!');
      openEmailConfigModal();
    }catch(err){
      toast('Erro SMTP: '+err.message);
    }
  };

  $('#f-email-test').onsubmit=async e=>{
    e.preventDefault();
    const to=$('#test-to').value.trim();
    const type=$('#test-type').value;
    const out=$('#test-result');
    const btn=$('#btn-send-test');
    btn.disabled=true;
    out.textContent='Enviando e-mail de teste...';
    try{
      const res=await fetch(`${EMAIL_API}/api/email/test`,{
        method:'POST',
        headers:{'Content-Type':'application/json'},
        body:JSON.stringify({to,type,senderName:cur?cur.nome:'SIGAR UNI-CET'})
      });
      const data=await res.json();
      if(!res.ok||!data.ok)throw new Error(data.error||'Falha no envio.');
      if(data.mode==='smtp'){
        out.innerHTML=`<span class="tag">E-mail real enviado para ${esc(to)}! Verifique sua caixa de entrada (ou spam).</span>`;
        toast('E-mail real de teste enviado!');
      }else{
        out.innerHTML=`<span class="tag tag-warn">Enviado em modo teste (Ethereal).</span> <a href="${esc(data.previewUrl)}" target="_blank" rel="noopener noreferrer" style="color:var(--brand);font-weight:700;margin-left:6px">Abrir prévia do e-mail</a>`;
        toast('Prévia de teste gerada!');
      }
    }catch(err){
      out.innerHTML=`<span class="tag tag-err">${esc(err.message)}</span>`;
    }finally{
      btn.disabled=false;
    }
  };
}
