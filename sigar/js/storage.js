/* SIGAR – Armazenamento local (setores, cargos, usuários, reuniões, lembretes e atas) */
let mem=null;

const DEFAULT_SECTORS=[
  {
    id:'sec_direcao',
    nome:'Direção e Gestão',
    descricao:'Diretoria executiva e planejamento institucional da UNI-CET.',
    cargos:[
      {id:'car_dir_geral',nome:'Diretor(a) Geral'},
      {id:'car_vice_dir',nome:'Vice-Diretor(a)'},
      {id:'car_assessor',nome:'Assessor(a) de Direção'}
    ]
  },
  {
    id:'sec_academico',
    nome:'Coordenação Acadêmica',
    descricao:'Coordenação de cursos, corpo docente e representação estudantil.',
    cargos:[
      {id:'car_coord',nome:'Coordenador(a) de Curso'},
      {id:'car_docente',nome:'Docente / Professor(a)'},
      {id:'car_pedagogico',nome:'Orientador(a) Pedagógico(a)'},
      {id:'car_aluno',nome:'Aluno / Representante Discente'}
    ]
  },
  {
    id:'sec_ti',
    nome:'Tecnologia da Informação (TI)',
    descricao:'Infraestrutura, sistemas acadêmicos, suporte e inovação tecnológica.',
    cargos:[
      {id:'car_ger_ti',nome:'Gerente de TI'},
      {id:'car_analista_ti',nome:'Analista de Sistemas'},
      {id:'car_dev',nome:'Desenvolvedor(a)'},
      {id:'car_suporte',nome:'Suporte Técnico'}
    ]
  },
  {
    id:'sec_secretaria',
    nome:'Secretaria Acadêmica',
    descricao:'Matrículas, registros escolares, atas oficiais e atendimento.',
    cargos:[
      {id:'car_sec_geral',nome:'Secretário(a) Geral'},
      {id:'car_aux_sec',nome:'Auxiliar de Secretaria'},
      {id:'car_atendente',nome:'Atendente Acadêmico(a)'}
    ]
  },
  {
    id:'sec_admin',
    nome:'Administrativo e Financeiro',
    descricao:'Gestão financeira, compras, contratos e infraestrutura predial.',
    cargos:[
      {id:'car_ger_adm',nome:'Gerente Administrativo'},
      {id:'car_fin',nome:'Analista Financeiro'},
      {id:'car_aux_adm',nome:'Auxiliar Administrativo'}
    ]
  },
  {
    id:'sec_rh',
    nome:'Recursos Humanos (RH)',
    descricao:'Gestão de pessoas, recrutamento, treinamento e departamento pessoal.',
    cargos:[
      {id:'car_gestor_rh',nome:'Gestor(a) de RH'},
      {id:'car_analista_rh',nome:'Analista de RH'},
      {id:'car_dp',nome:'Departamento Pessoal'}
    ]
  }
];

function readJSON(key,fallback){
  try{
    const raw=localStorage.getItem(key);
    return raw?JSON.parse(raw):fallback;
  }catch{
    return fallback;
  }
}

function writeJSON(key,val){
  try{
    localStorage.setItem(key,JSON.stringify(val));
    return true;
  }catch{
    return false;
  }
}

/* Setores e Cargos */
function getSectors(){
  const existing=readJSON('sigar_sectors',null);
  if(Array.isArray(existing)&&existing.length>0)return existing;
  const seeded=JSON.parse(JSON.stringify(DEFAULT_SECTORS));
  writeJSON('sigar_sectors',seeded);
  return seeded;
}
const saveSectors=s=>writeJSON('sigar_sectors',s);

function findSector(sectorId){
  return getSectors().find(s=>s.id===sectorId)||null;
}

function findRole(sectorId,roleId){
  const s=findSector(sectorId);
  if(!s)return null;
  return (s.cargos||[]).find(c=>c.id===roleId)||null;
}

function resolveUserOrg(u){
  const sectors=getSectors();
  if(u.setorId){
    const s=sectors.find(x=>x.id===u.setorId);
    if(s){
      const c=(s.cargos||[]).find(x=>x.id===u.cargoId);
      return {
        setorId:s.id,
        setor:s.nome,
        cargoId:c?c.id:(u.cargoId||''),
        cargo:c?c.nome:(u.cargo||u.perfil||'Sem cargo')
      };
    }
  }
  /* Compatibilidade com usuários antigos que só tinham campo "perfil" */
  const legacyMap={
    'TI':{setorId:'sec_ti',cargoId:'car_analista_ti'},
    'Coordenação':{setorId:'sec_academico',cargoId:'car_coord'},
    'Docente':{setorId:'sec_academico',cargoId:'car_docente'},
    'Aluno':{setorId:'sec_academico',cargoId:'car_aluno'}
  };
  const m=legacyMap[u.perfil];
  if(m){
    const s=sectors.find(x=>x.id===m.setorId);
    const c=s&&(s.cargos||[]).find(x=>x.id===m.cargoId);
    if(s&&c)return {setorId:s.id,setor:s.nome,cargoId:c.id,cargo:c.nome};
  }
  return {
    setorId:u.setorId||'',
    setor:u.setor||'Geral',
    cargoId:u.cargoId||'',
    cargo:u.cargo||u.perfil||'Membro'
  };
}

/* Usuários e Sessão */
function getUsers(){
  const list=readJSON('sigar_users',[]);
  if(!Array.isArray(list))return [];
  let changed=false;
  const normalized=list.map(u=>{
    const org=resolveUserOrg(u);
    if(u.setorId!==org.setorId||u.setor!==org.setor||u.cargoId!==org.cargoId||u.cargo!==org.cargo){
      changed=true;
      return {...u,...org,perfil:org.cargo};
    }
    return u;
  });
  if(changed)writeJSON('sigar_users',normalized);
  return normalized;
}
const saveUsers=u=>writeJSON('sigar_users',u);

const getSess=()=>{try{return sessionStorage.getItem('sigar_session')}catch{return mem}};
const setSess=v=>{mem=v;try{v?sessionStorage.setItem('sigar_session',v):sessionStorage.removeItem('sigar_session')}catch{}};

/* Reuniões */
const getMeetings=()=>{const m=readJSON('sigar_meetings',[]);return Array.isArray(m)?m:[]};
const saveMeetings=m=>writeJSON('sigar_meetings',m);

/* Lembretes e Convocações */
const getReminders=()=>{const r=readJSON('sigar_reminders',[]);return Array.isArray(r)?r:[]};
const saveReminders=r=>writeJSON('sigar_reminders',r);

/* Atas / Documentos */
const getMinutes=()=>{const d=readJSON('sigar_minutes',[]);return Array.isArray(d)?d:[]};
const saveMinutes=d=>writeJSON('sigar_minutes',d);

/* Log de Atividades */
const getActivities=()=>{const a=readJSON('sigar_activities',[]);return Array.isArray(a)?a:[]};
function logActivity(texto){
  const list=getActivities();
  list.unshift({id:uid('act'),texto,criadoEm:new Date().toISOString()});
  writeJSON('sigar_activities',list.slice(0,50));
}

/* Tema claro/escuro */
const getTheme=()=>{try{return localStorage.getItem('sigar_theme')||''}catch{return ''}};
function setTheme(t){
  try{t?localStorage.setItem('sigar_theme',t):localStorage.removeItem('sigar_theme')}catch{}
  if(t)document.documentElement.setAttribute('data-theme',t);
  else document.documentElement.removeAttribute('data-theme');
}
