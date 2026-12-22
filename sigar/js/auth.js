/* SIGAR – Tela de Login e Recuperação de Senha via API (sem auto-cadastro aberto) */

function authTab(recovery) {
  $('#f-in').hidden = recovery;
  $('#f-rec').hidden = !recovery;
  $('#t-in').setAttribute('aria-selected', String(!recovery));
  $('#t-rec').setAttribute('aria-selected', String(recovery));
  $('#ttl').textContent = recovery ? 'Recuperar senha' : 'Bem-vindo(a)!';
  $('#sub').textContent = recovery
    ? 'Solicite um código no seu e-mail institucional para redefinir a senha'
    : 'Acesse sua conta institucional para continuar';
  $('#e-in').textContent = '';
  $('#e-rec').textContent = '';
}

$('#t-in').onclick = () => authTab(false);
$('#t-rec').onclick = () => authTab(true);

document.querySelectorAll('[data-eye]').forEach(b => {
  b.onclick = () => {
    const i = $('#' + b.dataset.eye);
    if (i) i.type = i.type === 'password' ? 'text' : 'password';
  };
});

$('#f-in').onsubmit = async e => {
  e.preventDefault();
  const err = $('#e-in');
  err.textContent = '';
  const identifier = $('#li-id').value.trim();
  const password = $('#li-pw').value;
  if (!identifier || !password) {
    err.textContent = 'Informe e-mail ou usuário e a senha.';
    return;
  }

  const btn = $('#btn-login');
  btn.disabled = true;
  try {
    const data = await apiRequest('/api/auth/login', {
      method: 'POST',
      body: { identifier, password },
      silentAuthRedirect: true
    });
    appState.user = data.user;
    e.target.reset();
    await showApp();
  } catch (ex) {
    err.textContent = ex.message || 'Não foi possível entrar.';
  } finally {
    btn.disabled = false;
  }
};

$('#btn-send-reset').onclick = async () => {
  const err = $('#e-rec');
  err.style.color = '';
  err.textContent = '';
  const email = $('#rec-mail').value.trim();
  if (!/^\S+@\S+\.\S+$/.test(email)) {
    err.textContent = 'Digite um e-mail válido.';
    return;
  }
  try {
    const res = await apiRequest('/api/auth/forgot-password', {
      method: 'POST',
      body: { email },
      silentAuthRedirect: true
    });
    err.style.color = '#0c5c3a';
    err.innerHTML = esc(res.message) + (res.previewUrl ? ` <a href="${esc(res.previewUrl)}" target="_blank" rel="noopener noreferrer">Abrir prévia (Ethereal)</a>` : '');
  } catch (ex) {
    err.textContent = ex.message;
  }
};

$('#f-rec').onsubmit = async e => {
  e.preventDefault();
  const err = $('#e-rec');
  err.style.color = '';
  err.textContent = '';
  const token = $('#rec-token').value.trim();
  const newPassword = $('#rec-pw').value;
  if (!token || newPassword.length < 8) {
    err.textContent = 'Informe o código recebido e uma nova senha (mínimo 8 caracteres).';
    return;
  }
  try {
    const res = await apiRequest('/api/auth/reset-password', {
      method: 'POST',
      body: { token, newPassword },
      silentAuthRedirect: true
    });
    toast(res.message);
    e.target.reset();
    authTab(false);
  } catch (ex) {
    err.textContent = ex.message;
  }
};
