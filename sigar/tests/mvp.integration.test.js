/* SIGAR – Testes Automatizados de Integração do MVP (Fase 1: RBAC, ABAC, MOD-01 a MOD-04 e Triggers SQL) */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sigar-test-'));
process.env.DB_PATH = path.join(tmpDir, 'sigar-test.db');
process.env.STORAGE_DIR = path.join(tmpDir, 'storage');
process.env.AI_PROVIDER = 'mock';
process.env.SIGAR_DISABLE_OUTBOUND_EMAIL = '1';
process.env.SIGAR_EXPOSE_TEST_OTP = '1';
process.env.SEED_ADMIN_PASSWORD = 'AdminTest@2026!';

const { initDatabase, closeDb } = require('../backend/db/database');
const { runSeed } = require('../backend/db/seed');
const { createAppServer } = require('../server');

let db;
let server;
let baseUrl;

async function api(route, { method = 'GET', body = null, cookie = '', isFormData = false, headers = {} } = {}) {
  const reqHeaders = { ...headers };
  if (cookie) reqHeaders.Cookie = cookie;
  let payload;
  if (body !== null && body !== undefined) {
    if (isFormData) {
      payload = body;
    } else {
      reqHeaders['Content-Type'] = 'application/json';
      payload = JSON.stringify(body);
    }
  }
  const res = await fetch(`${baseUrl}${route}`, { method, headers: reqHeaders, body: payload });
  const ctype = res.headers.get('content-type') || '';
  const data = ctype.includes('application/json') ? await res.json() : await res.text();
  const setCookie = res.headers.get('set-cookie') || '';
  const cookiePair = setCookie ? setCookie.split(';')[0] : '';
  return { status: res.status, data, cookie: cookiePair, headers: res.headers };
}

async function login(identifier, password) {
  const res = await api('/api/auth/login', { method: 'POST', body: { identifier, password } });
  assert.equal(res.status, 200, `Login falhou para ${identifier}: ${JSON.stringify(res.data)}`);
  assert.ok(res.cookie.startsWith('sigar_sid='), 'Cookie HttpOnly sigar_sid não retornado');
  return { cookie: res.cookie, user: res.data.user };
}

test.before(async () => {
  db = initDatabase(process.env.DB_PATH);
  runSeed(db);
  server = createAppServer(db);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  baseUrl = `http://127.0.0.1:${addr.port}`;
});

test.after(async () => {
  await new Promise(resolve => server.close(resolve));
  closeDb();
  const makeWritable = dir => {
    if (!fs.existsSync(dir)) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, entry.name);
      if (entry.isDirectory()) makeWritable(p);
      else try { fs.chmodSync(p, 0o666); } catch {}
    }
  };
  makeWritable(tmpDir);
  try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {}
});

test('Segurança de arquivos estáticos e bloqueio de rotas sem sessão', async () => {
  const envRes = await fetch(`${baseUrl}/.env`);
  assert.equal(envRes.status, 403);
  const srvRes = await fetch(`${baseUrl}/server.js`);
  assert.equal(srvRes.status, 403);
  const schemaRes = await fetch(`${baseUrl}/backend/db/schema.sql`);
  assert.equal(schemaRes.status, 403);

  const unauthMeetings = await api('/api/meetings');
  assert.equal(unauthMeetings.status, 401);
  const unauthSmtp = await api('/api/admin/email/config', { method: 'POST', body: { host: 'evil.com' } });
  assert.equal(unauthSmtp.status, 401);
});

test('Fluxo completo MVP Fase 1: RBAC, Sigilo RN009, MOD-01, MOD-02, MOD-03, Contestação, MOD-04 e Portal Público', async () => {
  // 1. Login como TI_ADMIN e criação de usuários de perfis distintos
  const admin = await login('admin', 'AdminTest@2026!');
  assert.equal(admin.user.profileCode, 'TI_ADMIN');

  const mkUser = async (payload) => {
    const r = await api('/api/users', { method: 'POST', cookie: admin.cookie, body: payload });
    assert.equal(r.status, 201, `Erro criando ${payload.username}: ${JSON.stringify(r.data)}`);
    return r.data.id;
  };

  const reitorId = await mkUser({
    fullName: 'Prof. Dr. Carlos Reitor',
    username: 'reitor',
    email: 'reitor@unicet.edu.br',
    sectorId: 'sec_reitoria',
    jobRoleId: 'car_reitor',
    profileCode: 'REITORIA',
    password: 'Password@123'
  });
  const secId = await mkUser({
    fullName: 'Ana Secretária',
    username: 'sec_ana',
    email: 'ana.sec@unicet.edu.br',
    sectorId: 'sec_secretaria',
    jobRoleId: 'car_sec_geral',
    profileCode: 'SECRETARIO',
    password: 'Password@123'
  });
  const partId = await mkUser({
    fullName: 'Prof. João Docente',
    username: 'prof_joao',
    email: 'joao@unicet.edu.br',
    sectorId: 'sec_academico',
    jobRoleId: 'car_docente',
    profileCode: 'PARTICIPANTE',
    password: 'Password@123'
  });
  await mkUser({
    fullName: 'Lucas Auxiliar Externo',
    username: 'aux_externo',
    email: 'lucas@unicet.edu.br',
    sectorId: 'sec_secretaria',
    jobRoleId: 'car_aux_sec',
    profileCode: 'SECRETARIO',
    password: 'Password@123'
  });

  // Vincula Reitor (PRESIDENTE + Sigilo) e Ana (SECRETARIO + Sigilo) ao colegiado REITORIA
  const colRes = await api('/api/colegiados/col_reitoria/members', {
    method: 'PUT',
    cookie: admin.cookie,
    body: {
      members: [
        { userId: reitorId, memberRole: 'PRESIDENTE', canViewConfidential: true },
        { userId: secId, memberRole: 'SECRETARIO', canViewConfidential: true }
      ]
    }
  });
  assert.equal(colRes.status, 200);

  const reitor = await login('reitor', 'Password@123');
  const secAna = await login('sec_ana', 'Password@123');
  const profJoao = await login('prof_joao', 'Password@123');
  const auxExterno = await login('aux_externo', 'Password@123');

  // 2. RBAC negativo: Participante NÃO cria reunião, NÃO cria usuário, NÃO mexe no SMTP
  assert.equal((await api('/api/users', { method: 'POST', cookie: profJoao.cookie, body: {} })).status, 403);
  assert.equal((await api('/api/admin/email/config', { method: 'POST', cookie: profJoao.cookie, body: {} })).status, 403);
  assert.equal((await api('/api/meetings', {
    method: 'POST',
    cookie: profJoao.cookie,
    body: { title: 'Tentativa', meetingDate: '2026-12-30', meetingTime: '10:00', agenda: 'Teste' }
  })).status, 403);

  // 3. MOD-01: RN001 exige pauta; criação de reunião CONFIDENCIAL
  const noAgenda = await api('/api/meetings', {
    method: 'POST',
    cookie: secAna.cookie,
    body: { title: 'Sem Pauta', colegiadoId: 'col_reitoria', meetingDate: '2026-12-30', meetingTime: '10:00', agenda: '' }
  });
  assert.equal(noAgenda.status, 400);

  const createMeet = await api('/api/meetings', {
    method: 'POST',
    cookie: secAna.cookie,
    body: {
      title: 'Sessão Estratégica Confidencial',
      colegiadoId: 'col_reitoria',
      confidentialityLevel: 'CONFIDENCIAL',
      meetingDate: '2026-12-30',
      meetingTime: '14:00',
      durationMinutes: 60,
      modality: 'Presencial',
      locationOrLink: 'Sala da Reitoria',
      agenda: '1. Orçamento 2027; 2. Expansão de cursos.',
      targetUsers: [reitorId, secId, partId]
    }
  });
  assert.equal(createMeet.status, 201);
  const meetingId = createMeet.data.meeting.id;

  // RN009 + 08-pendencias §2.2: Auxiliar externo e até TI_ADMIN (não vinculado) NÃO veem reunião CONFIDENCIAL
  assert.equal((await api(`/api/meetings/${meetingId}`, { cookie: auxExterno.cookie })).status, 403);
  assert.equal((await api(`/api/meetings/${meetingId}`, { cookie: admin.cookie })).status, 403);
  const adminList = await api('/api/meetings', { cookie: admin.cookie });
  assert.equal(adminList.data.meetings.some(m => m.id === meetingId), false);
  assert.equal((await api(`/api/meetings/${meetingId}`, { cookie: profJoao.cookie })).status, 200);

  // Retificação (RN011)
  const retif = await api(`/api/meetings/${meetingId}`, {
    method: 'PUT',
    cookie: secAna.cookie,
    body: { meetingTime: '15:00' }
  });
  assert.equal(retif.status, 200);
  const joaoNotifs = await api('/api/notifications', { cookie: profJoao.cookie });
  assert.ok(joaoNotifs.data.notifications.some(n => n.type === 'alteracao'));

  // 4. MOD-02: Frequência, Quórum, Validação RN010 e Áudio Bruto Imutável RN004
  const attRes = await api(`/api/meetings/${meetingId}/attendance`, {
    method: 'PATCH',
    cookie: secAna.cookie,
    body: {
      records: [
        { userId: reitorId, status: 'PRESENTE' },
        { userId: secId, status: 'PRESENTE' },
        { userId: partId, status: 'PRESENTE' }
      ]
    }
  });
  assert.equal(attRes.status, 200);
  assert.equal(attRes.data.quorum.met, true);

  // RN010: arquivo falso (texto disfarçado de .jpg) deve ser rejeitado por magic bytes
  const fakeForm = new FormData();
  fakeForm.append('file', new Blob([Buffer.from('isso nao e imagem')], { type: 'image/jpeg' }), 'falso.jpg');
  const fakeAtt = await api(`/api/meetings/${meetingId}/attachments`, { method: 'POST', cookie: secAna.cookie, body: fakeForm, isFormData: true });
  assert.equal(fakeAtt.status, 400);

  // PNG válido deve passar
  const pngHeader = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);
  const okAttForm = new FormData();
  okAttForm.append('file', new Blob([pngHeader], { type: 'image/png' }), 'foto-reuniao.png');
  okAttForm.append('caption', 'Quadro de metas');
  const okAtt = await api(`/api/meetings/${meetingId}/attachments`, { method: 'POST', cookie: secAna.cookie, body: okAttForm, isFormData: true });
  assert.equal(okAtt.status, 201);

  // Áudio WebM válido -> imutável + stream Range 206 + auditoria
  const webmBytes = Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.alloc(64, 0x11)]);
  const audForm = new FormData();
  audForm.append('audio', new Blob([webmBytes], { type: 'audio/webm' }), 'sessao.webm');
  audForm.append('captureSource', 'WEB_RECORDER');
  audForm.append('durationSeconds', '42');
  const audUp = await api(`/api/meetings/${meetingId}/audios`, { method: 'POST', cookie: secAna.cookie, body: audForm, isFormData: true });
  assert.equal(audUp.status, 201);
  const audioId = audUp.data.audio.id;
  assert.equal(audUp.data.audio.sha256Hash.length, 64);

  // Stream com Range 206
  const streamRes = await fetch(`${baseUrl}/api/meetings/${meetingId}/audios/${audioId}/stream`, {
    headers: { Cookie: reitor.cookie, Range: 'bytes=0-15' }
  });
  assert.equal(streamRes.status, 206);
  const streamBuf = Buffer.from(await streamRes.arrayBuffer());
  assert.equal(streamBuf.length, 16);

  // RN004: Bloqueio de exclusão de áudio e da reunião com áudio (API e Trigger SQL)
  assert.equal((await api(`/api/meetings/${meetingId}/audios/${audioId}`, { method: 'DELETE', cookie: secAna.cookie })).status, 423);
  assert.equal((await api(`/api/meetings/${meetingId}`, { method: 'DELETE', cookie: reitor.cookie })).status, 423);
  assert.throws(() => db.prepare('DELETE FROM meeting_audios WHERE id = ?').run(audioId), /RN004/);

  // 5. MOD-03: IA gera rascunho -> RN005 bloqueia homologação direta sem revisão humana
  const aiRes = await api(`/api/meetings/${meetingId}/ai/process`, { method: 'POST', cookie: secAna.cookie, body: {} });
  assert.equal(aiRes.status, 200);
  const minuteId = aiRes.data.minute.id;
  assert.equal(aiRes.data.minute.status, 'RASCUNHO_IA');

  // Reitor tentando homologar RASCUNHO_IA direto -> bloqueado pela RN005 (409)
  const prematureApprove = await api(`/api/minutes/${minuteId}/approve`, { method: 'POST', cookie: reitor.cookie, body: {} });
  assert.equal(prematureApprove.status, 409);

  // Secretária salva revisão humana -> EM_REVISAO
  const rev1 = await api(`/api/meetings/${meetingId}/minute`, {
    method: 'POST',
    cookie: secAna.cookie,
    body: {
      bodyContent: 'Ata revisada formalmente pela secretaria da UNI-CET com todas as deliberações conferidas.',
      referrals: '1. Publicar resolução até 10/01/2027.'
    }
  });
  assert.equal(rev1.status, 200);
  assert.equal(rev1.data.minute.status, 'EM_REVISAO');

  // Secretária NÃO tem autoridade para homologar (403)
  assert.equal((await api(`/api/minutes/${minuteId}/approve`, { method: 'POST', cookie: secAna.cookie, body: {} })).status, 403);

  // Reitor homologa -> EM_ASSINATURA + SHA-256 + código de verificação
  const app1 = await api(`/api/minutes/${minuteId}/approve`, { method: 'POST', cookie: reitor.cookie, body: {} });
  assert.equal(app1.status, 200);
  assert.equal(app1.data.minute.status, 'EM_ASSINATURA');
  assert.ok(app1.data.minute.verificationCode.startsWith('SIGAR-'));

  // 6. MOD-04: Contestação invalida assinatura anterior e reabre versão v+1
  const sigAna1 = await api(`/api/minutes/${minuteId}/signatures`, {
    method: 'POST',
    cookie: secAna.cookie,
    body: { method: 'PASSWORD', password: 'Password@123' }
  });
  assert.equal(sigAna1.status, 200);

  const contest = await api(`/api/minutes/${minuteId}/contest`, {
    method: 'POST',
    cookie: profJoao.cookie,
    body: { reason: 'Solicito corrigir o prazo do item 2 para 20/01/2027.' }
  });
  assert.equal(contest.status, 200);
  assert.equal(contest.data.minute.status, 'EM_REVISAO');
  assert.equal(contest.data.minute.currentVersionNum, 3);

  // Nova revisão, re-homologação e assinatura completa (PASSWORD + EMAIL_OTP)
  await api(`/api/meetings/${meetingId}/minute`, {
    method: 'POST',
    cookie: secAna.cookie,
    body: {
      bodyContent: 'Ata final corrigida conforme contestação: prazo do item 2 ajustado para 20/01/2027.',
      referrals: '1. Publicar resolução até 20/01/2027.'
    }
  });
  const app2 = await api(`/api/minutes/${minuteId}/approve`, { method: 'POST', cookie: reitor.cookie, body: {} });
  assert.equal(app2.status, 200);
  const verCode = app2.data.minute.verificationCode;
  const finalSha = app2.data.minute.finalSha256;

  // Assinatura 1: Reitor via PASSWORD
  const s1 = await api(`/api/minutes/${minuteId}/signatures`, {
    method: 'POST', cookie: reitor.cookie, body: { method: 'PASSWORD', password: 'Password@123' }
  });
  assert.equal(s1.status, 200);
  assert.equal(s1.data.lockedNow, false);

  // Assinatura 2: Secretária via EMAIL_OTP
  const chal = await api(`/api/minutes/${minuteId}/signatures/challenge`, { method: 'POST', cookie: secAna.cookie, body: {} });
  assert.equal(chal.status, 200);
  assert.equal(chal.data.testOtpCode.length, 6);
  const s2 = await api(`/api/minutes/${minuteId}/signatures`, {
    method: 'POST', cookie: secAna.cookie, body: { method: 'EMAIL_OTP', otpCode: chal.data.testOtpCode }
  });
  assert.equal(s2.status, 200);

  // Assinatura 3 (última): Prof. João via PASSWORD -> BLOQUEIO DEFINITIVO (RF013 / RN007)
  const s3 = await api(`/api/minutes/${minuteId}/signatures`, {
    method: 'POST', cookie: profJoao.cookie, body: { method: 'PASSWORD', password: 'Password@123' }
  });
  assert.equal(s3.status, 200);
  assert.equal(s3.data.lockedNow, true);
  assert.equal(s3.data.minute.status, 'ASSINADA_BLOQUEADA');

  // RN007: Tentativa de edição pós-assinatura bloqueada na API (423) e por Trigger SQL
  assert.equal((await api(`/api/minutes/${minuteId}`, {
    method: 'PUT', cookie: secAna.cookie, body: { bodyContent: 'Tentativa de adulteração' }
  })).status, 423);
  assert.throws(() => db.prepare("UPDATE minutes SET final_sha256 = 'adulterado' WHERE id = ?").run(minuteId), /RN007/);

  // 7. RF014 / RN008 / LGPD: Portal Público de Verificação sem login
  const pubVerify = await api(`/api/public/verify/${encodeURIComponent(verCode)}`);
  assert.equal(pubVerify.status, 200);
  assert.equal(pubVerify.data.valid, true);
  assert.equal(pubVerify.data.integrityMatch, true);
  assert.equal(pubVerify.data.document.sha256, finalSha);
  assert.equal(pubVerify.data.document.signatures.length, 3);
  // LGPD: título sigiloso mascarado e nenhum e-mail/IP vazado
  assert.match(pubVerify.data.document.meetingTitle, /Sessão Confidencial/);
  const serializedPub = JSON.stringify(pubVerify.data);
  assert.equal(serializedPub.includes('reitor@unicet.edu.br'), false);
  assert.equal(serializedPub.includes('127.0.0.1'), false);

  // 8. RNF002: Auditoria append-only e trigger SQL de proteção
  const auditRes = await api('/api/admin/audit-logs?limit=50', { cookie: admin.cookie });
  assert.equal(auditRes.status, 200);
  const actions = new Set(auditRes.data.logs.map(l => l.action));
  assert.ok(actions.has('AUDIO_ACCESSED'));
  assert.ok(actions.has('MINUTE_APPROVED_FOR_SIGNATURE'));
  assert.ok(actions.has('MINUTE_SIGNED'));
  assert.ok(actions.has('MINUTE_LOCKED_PERMANENTLY'));
  assert.throws(() => db.prepare('DELETE FROM audit_logs').run(), /RNF002/);
});
