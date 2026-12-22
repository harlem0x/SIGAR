/* SIGAR – Inicialização */
const savedTheme=getTheme();
if(savedTheme)document.documentElement.setAttribute('data-theme',savedTheme);

getSectors();
icons();
refreshAuthOrgSelects();

if(getSess())showApp();
