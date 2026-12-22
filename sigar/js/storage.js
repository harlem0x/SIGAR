/* SIGAR – Preferência local de UI (apenas tema claro/escuro). Todos os dados institucionais residem no banco via API. */
const getTheme = () => {
  try { return localStorage.getItem('sigar_theme') || ''; } catch { return ''; }
};

function setTheme(t) {
  try {
    if (t) localStorage.setItem('sigar_theme', t);
    else localStorage.removeItem('sigar_theme');
  } catch {}
  if (t) document.documentElement.setAttribute('data-theme', t);
  else document.documentElement.removeAttribute('data-theme');
}
