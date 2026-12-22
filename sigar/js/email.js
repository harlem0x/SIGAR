/* SIGAR – Configurações Administrativas de E-mail (SMTP) e Provedor de IA (Exclusivo TI_ADMIN) */

const emailState = {
  online: true,
  configured: false,
  mode: 'ethereal',
  canManage: false,
  host: 'smtp.gmail.com',
  port: 465,
  secure: true,
  user: '',
  from: ''
};

async function refreshEmailStatus() {
  try {
    const data = await apiRequest('/api/admin/email/status');
    Object.assign(emailState, data, { online: true });
  } catch {
    emailState.online = false;
  }
  updateEmailStatusButton();
  return emailState;
}

function updateEmailStatusButton() {
  const btn = $('#email-cfg-btn');
  const dot = $('#email-dot');
  if (!btn || !dot) return;
  btn.hidden = !can('smtp:manage');
  if (!emailState.online) {
    dot.className = 'status-dot dot-off';
    btn.title = 'Servidor offline';
  } else if (emailState.configured) {
    dot.className = 'status-dot dot-ok';
    btn.title = `SMTP real ativo (${emailState.user}) + Config IA`;
  } else {
    dot.className = 'status-dot dot-wait';
    btn.title = 'Modo teste Ethereal — clique para configurar SMTP e IA (TI)';
  }
}

async function openEmailConfigModal() {
  if (!can('smtp:manage')) return toast('Acesso exclusivo do perfil TI (Administrador).');
  await refreshEmailStatus();
  let aiCfg = { provider: 'mock', geminiConfigured: false, openaiConfigured: false, geminiModel: 'gemini-2.0-flash', openaiChatModel: 'gpt-4o-mini' };
  try { aiCfg = await apiRequest('/api/admin/ai/config'); } catch {}

  const statusBanner = emailState.configured
    ? `<div class="recipient-preview" style="margin-top:0"><b>SMTP Real configurado!</b><br><span>Conta: <b>${esc(emailState.user)}</b> (${esc(emailState.host)}:${emailState.port})</span></div>`
    : `<div class="recipient-preview" style="margin-top:0"><b>Modo Teste Ethereal ativo.</b><br><span>Configure Gmail/SMTP abaixo para envios reais de convocações e códigos OTP de assinatura.</span></div>`;

  const html = `
    <div class="cards-stack">
      ${statusBanner}
      <form id="f-smtp">
        <div class="form-grid">
          <div class="fgroup full">
            <label>Provedor rápido</label>
            <div class="btn-row">
              <button type="button" class="btn-s btn-sm" id="preset-gmail">Gmail</button>
              <button type="button" class="btn-s btn-sm" id="preset-outlook">Outlook / Hotmail</button>
            </div>
          </div>
          <div class="fgroup">
            <label for="smtp-host">Servidor SMTP</label>
            <input id="smtp-host" class="inp" value="${esc(emailState.host || 'smtp.gmail.com')}" required>
          </div>
          <div class="fgroup">
            <label for="smtp-port">Porta</label>
            <input id="smtp-port" class="inp" type="number" value="${esc(emailState.port || 465)}" required>
          </div>
          <div class="fgroup">
            <label for="smtp-user">E-mail remetente *</label>
            <input id="smtp-user" class="inp" type="email" value="${esc(emailState.user || '')}" required>
          </div>
          <div class="fgroup">
            <label for="smtp-pass">Senha de App ${emailState.configured ? '(vazio p/ manter)' : '*'}</label>
            <input id="smtp-pass" class="inp" type="password" placeholder="xxxx xxxx xxxx xxxx">
          </div>
        </div>
        <div class="btn-row" style="margin-top:12px">
          <button type="submit" class="btn-p">${ic('check', 16)}Salvar e verificar SMTP</button>
          ${emailState.configured ? '<button type="button" class="btn-d btn-sm" id="btn-clear-smtp">Limpar SMTP</button>' : ''}
        </div>
      </form>

      <div style="border-top:1px solid var(--line);padding-top:14px">
        <h4 style="margin:0 0 10px;color:var(--brand);font-size:15px">Testar envio SMTP</h4>
        <form id="f-email-test" class="form-grid">
          <div class="fgroup">
            <label for="test-to">E-mail de destino</label>
            <input id="test-to" class="inp" type="email" value="${esc(appState.user?.email || '')}" required>
          </div>
          <div class="fgroup">
            <label for="test-type">Modelo</label>
            <select id="test-type" class="sel">
              <option value="convocacao">Convocação</option>
              <option value="cancelamento">Cancelamento</option>
            </select>
          </div>
          <div class="fgroup full">
            <button type="submit" class="btn-mail" id="btn-send-test">${ic('send', 15)}Enviar E-mail de Teste</button>
            <div id="test-result" style="margin-top:8px;font-size:13px"></div>
          </div>
        </form>
      </div>

      <div style="border-top:1px solid var(--line);padding-top:14px">
        <h4 style="margin:0 0 10px;color:var(--brand);font-size:15px">Provedor de IA (MOD-03: Transcrição e Minuta)</h4>
        <form id="f-ai-cfg" class="form-grid">
          <div class="fgroup full">
            <label for="ai-provider">Provedor Ativo</label>
            <select id="ai-provider" class="sel">
              <option value="mock" ${aiCfg.provider === 'mock' ? 'selected' : ''}>Mock Local (desenvolvimento / testes sem custo)</option>
              <option value="gemini" ${aiCfg.provider === 'gemini' ? 'selected' : ''}>Google Gemini API ${aiCfg.geminiConfigured ? '(chave salva)' : ''}</option>
              <option value="openai" ${aiCfg.provider === 'openai' ? 'selected' : ''}>OpenAI (Whisper + GPT) ${aiCfg.openaiConfigured ? '(chave salva)' : ''}</option>
            </select>
          </div>
          <div class="fgroup">
            <label for="ai-gemini-key">Gemini API Key (opcional)</label>
            <input id="ai-gemini-key" class="inp" type="password" placeholder="${aiCfg.geminiConfigured ? '•••••••• (salva)' : 'AIza...'}">
          </div>
          <div class="fgroup">
            <label for="ai-openai-key">OpenAI API Key (opcional)</label>
            <input id="ai-openai-key" class="inp" type="password" placeholder="${aiCfg.openaiConfigured ? '•••••••• (salva)' : 'sk-...'}">
          </div>
          <div class="fgroup full">
            <button type="submit" class="btn-p btn-sm">${ic('check', 15)}Salvar configuração de IA</button>
          </div>
        </form>
      </div>
    </div>
    <div class="modal-foot"><button type="button" class="btn-s" id="m-close-smtp">Fechar</button></div>
  `;

  openModal('Configurações de E-mail (SMTP) e IA', html);
  $('#m-close-smtp').onclick = closeModal;
  $('#preset-gmail').onclick = () => { $('#smtp-host').value = 'smtp.gmail.com'; $('#smtp-port').value = '465'; };
  $('#preset-outlook').onclick = () => { $('#smtp-host').value = 'smtp-mail.outlook.com'; $('#smtp-port').value = '587'; };

  const bClear = $('#btn-clear-smtp');
  if (bClear) bClear.onclick = async () => {
    await apiRequest('/api/admin/email/config', { method: 'POST', body: { clear: true } });
    toast('Credenciais SMTP removidas.');
    openEmailConfigModal();
  };

  $('#f-smtp').onsubmit = async e => {
    e.preventDefault();
    const host = $('#smtp-host').value.trim();
    const port = Number($('#smtp-port').value) || 465;
    const user = $('#smtp-user').value.trim();
    const pass = $('#smtp-pass').value.trim();
    try {
      await apiRequest('/api/admin/email/config', {
        method: 'POST',
        body: { host, port, secure: port === 465, user, pass, from: `SIGAR UNI-CET <${user}>`, verify: true }
      });
      toast('SMTP salvo e verificado!');
      openEmailConfigModal();
    } catch (ex) {
      toast('Erro SMTP: ' + ex.message);
    }
  };

  $('#f-email-test').onsubmit = async e => {
    e.preventDefault();
    const out = $('#test-result');
    out.textContent = 'Enviando teste...';
    try {
      const data = await apiRequest('/api/admin/email/test', {
        method: 'POST',
        body: { to: $('#test-to').value.trim(), type: $('#test-type').value }
      });
      out.innerHTML = data.mode === 'smtp'
        ? '<span class="tag">E-mail real enviado!</span>'
        : `<span class="tag tag-warn">Enviado em Ethereal.</span> ${data.previewUrl ? `<a href="${esc(data.previewUrl)}" target="_blank" rel="noopener noreferrer">Abrir prévia</a>` : ''}`;
    } catch (ex) {
      out.innerHTML = `<span class="tag tag-err">${esc(ex.message)}</span>`;
    }
  };

  $('#f-ai-cfg').onsubmit = async e => {
    e.preventDefault();
    try {
      await apiRequest('/api/admin/ai/config', {
        method: 'POST',
        body: {
          provider: $('#ai-provider').value,
          geminiApiKey: $('#ai-gemini-key').value.trim(),
          openaiApiKey: $('#ai-openai-key').value.trim()
        }
      });
      toast('Configuração de IA salva!');
    } catch (ex) {
      toast('Erro ao salvar IA: ' + ex.message);
    }
  };
}
