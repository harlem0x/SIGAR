/* SIGAR – Inicialização (verifica sessão HttpOnly no servidor via /api/auth/me) */
const savedTheme = getTheme();
if (savedTheme) document.documentElement.setAttribute('data-theme', savedTheme);

icons();

(async function bootstrap() {
  try {
    const res = await apiRequest('/api/auth/me', { silentAuthRedirect: true });
    if (res && res.user) {
      appState.user = res.user;
      await showApp();
      return;
    }
  } catch {}
  showAuth();
})();
