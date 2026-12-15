/* SIGAR – Armazenamento local de usuários e sessão */
/* armazenamento (por navegador) */
let mem=null;
const getUsers=()=>{try{return JSON.parse(localStorage.getItem('sigar_users')||'[]')}catch{return []}};
const saveUsers=u=>{try{localStorage.setItem('sigar_users',JSON.stringify(u));return true}catch{return false}};
const getSess=()=>{try{return sessionStorage.getItem('sigar_session')}catch{return mem}};
const setSess=v=>{mem=v;try{v?sessionStorage.setItem('sigar_session',v):sessionStorage.removeItem('sigar_session')}catch{}};
