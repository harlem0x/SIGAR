/* SIGAR – Ícones SVG e funções auxiliares */
const P={
  cal:'<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M8 3v4M16 3v4M3 10h18M8 14h3M8 17h3M14 14h3"/>',
  clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  check:'<circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/>',
  mail:'<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>',
  home:'<path d="M3 11 12 3l9 8v10h-6v-6H9v6H3z"/>',
  send:'<path d="m21 3-9 18-2-8-8-2z"/>',
  folder:'<path d="M3 6h6l2 2h10v13H3z"/>',
  users:'<circle cx="9" cy="8" r="3.5"/><path d="M2 20c0-4 3-6 7-6s7 2 7 6"/><circle cx="17" cy="9" r="2.5"/>',
  mic:'<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>',
  bell:'<path d="M6 16v-5a6 6 0 0 1 12 0v5l2 2H4zM10 21h4"/>',
  lock:'<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  eye:'<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  out:'<path d="M9 4H4v16h5M16 8l4 4-4 4M20 12H9"/>',
  user:'<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 4-6 8-6s8 2 8 6"/>',
  doc:'<path d="M6 3h8l4 4v14H6zM14 3v4h4"/>',
  building:'<path d="M4 21V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v16"/><path d="M16 11h4v10"/><path d="M2 21h20M8 7h2M12 7h2M8 11h2M12 11h2M8 15h2M12 15h2"/>',
  briefcase:'<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M3 13h18"/>',
  phone:'<path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.127.96.361 1.903.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.907.339 1.85.573 2.81.7A2 2 0 0 1 22 16.92z"/>',
  plus:'<path d="M12 5v14M5 12h14"/>',
  edit:'<path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/>',
  trash:'<path d="M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2m3 0v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6h14z"/>',
  x:'<path d="M18 6 6 18M6 6l12 12"/>',
  download:'<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3"/>',
  msg:'<path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/>',
  search:'<circle cx="11" cy="11" r="7"/><path d="m21 21-4.35-4.35"/>',
  sun:'<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41"/>',
  moon:'<path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/>'
};

const ic=(n,s=20)=>`<svg class="ic" width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[n]||P.doc}</svg>`;
const $=(s,r=document)=>r.querySelector(s);
const $$=(s,r=document)=>[...r.querySelectorAll(s)];
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const uid=(p='id')=>`${p}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2,7)}`;

function icons(root=document){
  root.querySelectorAll('[data-ic]').forEach(e=>{
    if(!e.firstChild)e.insertAdjacentHTML('afterbegin',ic(e.dataset.ic,+e.dataset.s||20));
  });
}

const MESES=['JAN','FEV','MAR','ABR','MAI','JUN','JUL','AGO','SET','OUT','NOV','DEZ'];

function parseMeetingDate(data,hora='00:00'){
  if(!data)return null;
  const [y,m,d]=data.split('-').map(Number);
  const [hh,mm]=(hora||'00:00').split(':').map(Number);
  return new Date(y,(m||1)-1,d||1,hh||0,mm||0,0);
}

function fmtDateShort(data){
  if(!data)return {dia:'--',mes:'---',full:'--/--/----'};
  const [y,m,d]=data.split('-');
  return {dia:d||'--',mes:MESES[(+m||1)-1]||'---',full:`${d}/${m}/${y}`};
}

function fmtRelTime(iso){
  if(!iso)return '';
  const dt=new Date(iso);
  if(Number.isNaN(dt.getTime()))return '';
  const now=new Date();
  const sameDay=dt.toDateString()===now.toDateString();
  const yest=new Date(now);yest.setDate(now.getDate()-1);
  const hh=String(dt.getHours()).padStart(2,'0');
  const mm=String(dt.getMinutes()).padStart(2,'0');
  if(sameDay)return `Hoje, ${hh}:${mm}`;
  if(dt.toDateString()===yest.toDateString())return `Ontem, ${hh}:${mm}`;
  return `${String(dt.getDate()).padStart(2,'0')}/${String(dt.getMonth()+1).padStart(2,'0')}/${dt.getFullYear()}, ${hh}:${mm}`;
}

function todayISO(){
  const d=new Date();
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
}

function cleanPhone(tel){
  const digits=String(tel||'').replace(/\D/g,'');
  if(!digits)return '';
  if(digits.length<=11)return '55'+digits;
  return digits;
}

function buildReminderText(meeting,customMsg=''){
  const {full}=fmtDateShort(meeting.data);
  const lines=[
    `Lembrete SIGAR (UNI-CET): ${meeting.titulo}`,
    `Data: ${full} às ${meeting.hora} (${meeting.duracao||60} min)`,
    `Formato: ${meeting.modalidade||'Presencial'}${meeting.local?' • '+meeting.local:''}`
  ];
  if(meeting.descricao)lines.push(`Pauta: ${meeting.descricao}`);
  if(customMsg&&customMsg.trim())lines.push(`Mensagem: ${customMsg.trim()}`);
  return lines.join('\n');
}

function buildMailtoUrl(emails,subject,body){
  const to=(emails||[]).filter(Boolean).join(',');
  return `mailto:${encodeURIComponent(to)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

function buildWhatsAppUrl(phone,text){
  const p=cleanPhone(phone);
  return p?`https://wa.me/${p}?text=${encodeURIComponent(text)}`:`https://wa.me/?text=${encodeURIComponent(text)}`;
}

function downloadICS(meeting){
  const start=parseMeetingDate(meeting.data,meeting.hora)||new Date();
  const end=new Date(start.getTime()+((+meeting.duracao||60)*60000));
  const fmtICS=d=>{
    const pad=n=>String(n).padStart(2,'0');
    return `${d.getFullYear()}${pad(d.getMonth()+1)}${pad(d.getDate())}T${pad(d.getHours())}${pad(d.getMinutes())}00`;
  };
  const escICS=s=>String(s||'').replace(/\\/g,'\\\\').replace(/;/g,'\\;').replace(/,/g,'\\,').replace(/\n/g,'\\n');
  const lines=[
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//SIGAR//UNI-CET//PT',
    'CALSCALE:GREGORIAN',
    'BEGIN:VEVENT',
    `UID:${meeting.id}@sigar.unicet`,
    `DTSTAMP:${fmtICS(new Date())}`,
    `DTSTART:${fmtICS(start)}`,
    `DTEND:${fmtICS(end)}`,
    `SUMMARY:${escICS(meeting.titulo)}`,
    `DESCRIPTION:${escICS(meeting.descricao||'Reunião agendada via SIGAR - UNI-CET')}`,
    `LOCATION:${escICS(meeting.local||meeting.modalidade||'UNI-CET')}`,
    'BEGIN:VALARM',
    `TRIGGER:-PT${+meeting.lembreteAntecedencia||30}M`,
    'ACTION:DISPLAY',
    `DESCRIPTION:Lembrete: ${escICS(meeting.titulo)}`,
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR'
  ];
  const blob=new Blob([lines.join('\r\n')],{type:'text/calendar;charset=utf-8'});
  const url=URL.createObjectURL(blob);
  const a=document.createElement('a');
  a.href=url;
  a.download=`sigar-${(meeting.titulo||'reuniao').toLowerCase().replace(/[^a-z0-9]+/g,'-').slice(0,36)}.ics`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}
