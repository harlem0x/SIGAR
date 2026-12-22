/* SIGAR – Abas, cadastro (por setor e cargo) e login */

function populateRoleSelect(sectorSelect,roleSelect,selectedRoleId=''){
  const sector=findSector(sectorSelect.value);
  const cargos=sector&&Array.isArray(sector.cargos)?sector.cargos:[];
  if(!cargos.length){
    roleSelect.innerHTML='<option value="">Nenhum cargo cadastrado neste setor</option>';
    roleSelect.disabled=true;
    return;
  }
  roleSelect.disabled=false;
  roleSelect.innerHTML=cargos.map(c=>`<option value="${esc(c.id)}" ${c.id===selectedRoleId?'selected':''}>${esc(c.nome)}</option>`).join('');
}

function populateSectorAndRoleSelects(sectorSelect,roleSelect,selectedSectorId='',selectedRoleId=''){
  const sectors=getSectors();
  if(!sectors.length){
    sectorSelect.innerHTML='<option value="">Nenhum setor cadastrado</option>';
    roleSelect.innerHTML='<option value="">Sem cargos</option>';
    return;
  }
  const activeSectorId=sectors.some(s=>s.id===selectedSectorId)?selectedSectorId:sectors[0].id;
  sectorSelect.innerHTML=sectors.map(s=>`<option value="${esc(s.id)}" ${s.id===activeSectorId?'selected':''}>${esc(s.nome)}</option>`).join('');
  populateRoleSelect(sectorSelect,roleSelect,selectedRoleId);
}

function refreshAuthOrgSelects(){
  const sEl=$('#su-setor'),cEl=$('#su-cargo');
  if(!sEl||!cEl)return;
  populateSectorAndRoleSelects(sEl,cEl,sEl.value,cEl.value);
}

$('#su-setor').onchange=()=>populateRoleSelect($('#su-setor'),$('#su-cargo'));

/* abas */
function tab(up){
  $('#f-in').hidden=up;$('#f-up').hidden=!up;
  $('#t-in').setAttribute('aria-selected',!up);$('#t-up').setAttribute('aria-selected',up);
  $('#ttl').textContent=up?'Criar conta':'Bem-vindo(a)!';
  $('#sub').textContent=up?'Informe seu setor e cargo para receber convocações e lembretes':'Acesse sua conta para continuar';
  $('#e-in').textContent=$('#e-up').textContent='';
  if(up)refreshAuthOrgSelects();
}
$('#t-in').onclick=()=>tab(false);
$('#t-up').onclick=()=>tab(true);
document.querySelectorAll('[data-eye]').forEach(b=>b.onclick=()=>{const i=$('#'+b.dataset.eye);i.type=i.type==='password'?'text':'password'});
$('#forgot').onclick=()=>{$('#e-in').style.color='#3f4f47';$('#e-in').textContent='A recuperação por e-mail depende de um servidor e fica para a versão com back-end.'};

/* cadastro */
$('#f-up').onsubmit=async e=>{
  e.preventDefault();const err=$('#e-up');err.style.color='';
  const nome=$('#su-nome').value.trim();
  const user=$('#su-user').value.trim().toLowerCase();
  const email=$('#su-mail').value.trim().toLowerCase();
  const telefone=$('#su-tel').value.trim();
  const setorId=$('#su-setor').value;
  const cargoId=$('#su-cargo').value;
  const pw=$('#su-pw').value;

  if(!nome||!user||!email||!pw)return err.textContent='Preencha todos os campos obrigatórios.';
  if(!/^[a-z0-9._-]{3,}$/.test(user))return err.textContent='Usuário: mínimo 3 caracteres, só letras, números, ponto, hífen ou sublinhado.';
  if(!/^\S+@\S+\.\S+$/.test(email))return err.textContent='Digite um e-mail válido.';
  const setorObj=findSector(setorId);
  const cargoObj=findRole(setorId,cargoId);
  if(!setorObj||!cargoObj)return err.textContent='Selecione um setor e um cargo válidos.';
  if(pw.length<8)return err.textContent='A senha precisa ter pelo menos 8 caracteres.';
  if(pw!==$('#su-pw2').value)return err.textContent='As senhas não coincidem.';
  if(!window.crypto||!crypto.subtle)return err.textContent='Este navegador não permite criptografar a senha. Abra em localhost ou https.';

  const users=getUsers();
  if(users.some(u=>u.user===user))return err.textContent='Esse usuário já existe. Escolha outro.';
  if(users.some(u=>u.email===email))return err.textContent='Esse e-mail já está cadastrado. Use a aba Entrar.';

  const salt=crypto.getRandomValues(new Uint8Array(16));
  const record={
    nome,
    user,
    email,
    telefone,
    setorId:setorObj.id,
    setor:setorObj.nome,
    cargoId:cargoObj.id,
    cargo:cargoObj.nome,
    perfil:cargoObj.nome,
    salt:b64(salt),
    hash:await hash(pw,salt),
    criado:new Date().toISOString()
  };
  users.push(record);
  if(!saveUsers(users))return err.textContent='Não foi possível salvar a conta neste navegador.';

  logActivity(`${nome} cadastrou-se em ${setorObj.nome} (${cargoObj.nome})`);
  setSess(user);
  e.target.reset();
  refreshAuthOrgSelects();
  showApp();
};

/* login */
$('#f-in').onsubmit=async e=>{
  e.preventDefault();const err=$('#e-in');err.style.color='';
  const id=$('#li-id').value.trim().toLowerCase(),pw=$('#li-pw').value;
  if(!id||!pw)return err.textContent='Informe e-mail ou usuário e a senha.';
  if(!window.crypto||!crypto.subtle)return err.textContent='Este navegador não permite verificar a senha. Abra em localhost ou https.';
  const u=getUsers().find(x=>x.user===id||x.email===id);
  const ok=u&&await hash(pw,unb64(u.salt))===u.hash;
  if(!ok)return err.textContent='E-mail/usuário ou senha incorretos. Se ainda não tem conta, use Criar conta.';
  setSess(u.user);
  e.target.reset();
  showApp();
};
