/* SIGAR – Seed idempotente (8 perfis RBAC, permissões, setores, colegiados e Admin TI) */
const { hashPassword } = require('../utils/crypto');
const { loadEnv } = require('../config/env');

const PERMISSIONS = [
  ['perm_users_manage', 'users:manage', 'Cadastrar, editar e desativar usuários e atribuir perfis RBAC'],
  ['perm_sectors_manage', 'sectors:manage', 'Gerenciar setores e cargos institucionais'],
  ['perm_colegiados_manage', 'colegiados:manage', 'Gerenciar colegiados, quórum e membros'],
  ['perm_smtp_manage', 'smtp:manage', 'Configurar e testar credenciais SMTP e provedor de IA'],
  ['perm_audit_read', 'audit:read', 'Visualizar trilha cronológica de auditoria'],
  ['perm_meetings_create', 'meetings:create', 'Agendar novas reuniões e definir pautas'],
  ['perm_meetings_edit', 'meetings:edit', 'Editar dados e pauta de reuniões agendadas'],
  ['perm_meetings_cancel', 'meetings:cancel', 'Cancelar reuniões agendadas com retificação'],
  ['perm_meetings_delete', 'meetings:delete', 'Soft-delete de reuniões sem áudio/ata'],
  ['perm_attendance_record', 'attendance:record', 'Registrar frequência e validar quórum'],
  ['perm_audio_upload', 'audio:upload', 'Gravar e armazenar áudio bruto imutável'],
  ['perm_attachments_upload', 'attachments:upload', 'Anexar fotos e documentos à reunião'],
  ['perm_attachments_delete', 'attachments:delete', 'Remover anexos antes do bloqueio da ata'],
  ['perm_minutes_edit', 'minutes:edit', 'Disparar IA e editar rascunho de ata em revisão'],
  ['perm_minutes_approve', 'minutes:approve', 'Homologar/aprovar ata para liberar assinaturas'],
  ['perm_minutes_sign', 'minutes:sign', 'Assinar ou contestar ata como signatário']
];

const PROFILES = [
  {
    id: 'prof_ti_admin',
    code: 'TI_ADMIN',
    name: 'TI (Administrador de Sistema)',
    description: 'Administração de usuários, perfis, setores, colegiados, SMTP e auditoria.',
    perms: [
      'users:manage', 'sectors:manage', 'colegiados:manage', 'smtp:manage', 'audit:read',
      'meetings:create', 'meetings:edit', 'meetings:cancel', 'meetings:delete', 'minutes:sign'
    ]
  },
  {
    id: 'prof_reitoria',
    code: 'REITORIA',
    name: 'Reitoria (Reitor / Vice-Reitor)',
    description: 'Autoridade executiva superior com poder de homologação institucional.',
    perms: [
      'meetings:create', 'meetings:edit', 'meetings:cancel', 'meetings:delete',
      'attendance:record', 'audio:upload', 'attachments:upload', 'attachments:delete',
      'minutes:edit', 'minutes:approve', 'minutes:sign', 'audit:read'
    ]
  },
  {
    id: 'prof_pro_reitor',
    code: 'PRO_REITOR',
    name: 'Pró-Reitor',
    description: 'Gestão e homologação de atas nos colegiados de sua Pró-Reitoria.',
    perms: [
      'meetings:create', 'meetings:edit', 'meetings:cancel', 'meetings:delete',
      'attendance:record', 'audio:upload', 'attachments:upload', 'attachments:delete',
      'minutes:edit', 'minutes:approve', 'minutes:sign'
    ]
  },
  {
    id: 'prof_gerente',
    code: 'GERENTE',
    name: 'Gerente (GEPG, GEPEC, etc.)',
    description: 'Coordenação de reuniões gerenciais e homologação quando presidente do colegiado.',
    perms: [
      'meetings:create', 'meetings:edit', 'meetings:cancel', 'meetings:delete',
      'attendance:record', 'audio:upload', 'attachments:upload', 'attachments:delete',
      'minutes:edit', 'minutes:approve', 'minutes:sign'
    ]
  },
  {
    id: 'prof_supervisor',
    code: 'SUPERVISOR',
    name: 'Supervisor / Chefia de Setor',
    description: 'Organização de reuniões setoriais e homologação quando presidente do colegiado.',
    perms: [
      'meetings:create', 'meetings:edit', 'meetings:cancel', 'meetings:delete',
      'attendance:record', 'audio:upload', 'attachments:upload', 'attachments:delete',
      'minutes:edit', 'minutes:approve', 'minutes:sign'
    ]
  },
  {
    id: 'prof_secretario',
    code: 'SECRETARIO',
    name: 'Auxiliar Administrativo / Secretário',
    description: 'Agendamento, convocação, registro de frequência, gravação, anexos e revisão de atas.',
    perms: [
      'meetings:create', 'meetings:edit', 'meetings:cancel',
      'attendance:record', 'audio:upload', 'attachments:upload', 'attachments:delete',
      'minutes:edit', 'minutes:sign'
    ]
  },
  {
    id: 'prof_assessor',
    code: 'ASSESSOR',
    name: 'Assessor / Apoio Técnico',
    description: 'Apoio documental, anexos e apoio à revisão de rascunhos quando designado.',
    perms: [
      'attachments:upload', 'minutes:edit', 'minutes:sign'
    ]
  },
  {
    id: 'prof_participante',
    code: 'PARTICIPANTE',
    name: 'Participante Convocado (Membro/Docente)',
    description: 'Visualiza suas reuniões, confirma presença e assina/contesta atas.',
    perms: [
      'minutes:sign'
    ]
  }
];

const DEFAULT_SECTORS = [
  {
    id: 'sec_reitoria',
    name: 'Reitoria e Pró-Reitorias',
    description: 'Direção executiva, Reitoria, Vice-Reitoria e Pró-Reitorias da UNI-CET.',
    roles: [
      ['car_reitor', 'Reitor(a)'],
      ['car_vice_reitor', 'Vice-Reitor(a)'],
      ['car_pro_reitor', 'Pró-Reitor(a)'],
      ['car_assessor_dir', 'Assessor(a) de Reitoria']
    ]
  },
  {
    id: 'sec_academico',
    name: 'Coordenação Acadêmica',
    description: 'Coordenação de cursos, corpo docente e representação estudantil.',
    roles: [
      ['car_coord', 'Coordenador(a) de Curso'],
      ['car_docente', 'Docente / Professor(a)'],
      ['car_pedagogico', 'Orientador(a) Pedagógico(a)'],
      ['car_aluno', 'Representante Discente']
    ]
  },
  {
    id: 'sec_ti',
    name: 'Tecnologia da Informação (TI)',
    description: 'Infraestrutura, sistemas acadêmicos, segurança e suporte.',
    roles: [
      ['car_ger_ti', 'Gerente de TI'],
      ['car_analista_ti', 'Analista de Sistemas'],
      ['car_dev', 'Desenvolvedor(a)'],
      ['car_suporte', 'Suporte Técnico']
    ]
  },
  {
    id: 'sec_secretaria',
    name: 'Secretaria Geral e Acadêmica',
    description: 'Secretaria executiva de colegiados, registros e atas oficiais.',
    roles: [
      ['car_sec_geral', 'Secretário(a) Geral'],
      ['car_aux_sec', 'Auxiliar Administrativo / Secretário(a)'],
      ['car_atendente', 'Atendente Acadêmico(a)']
    ]
  },
  {
    id: 'sec_admin',
    name: 'Administrativo e Financeiro',
    description: 'Gestão administrativa, gerências setoriais (GEPG, GEPEC) e contratos.',
    roles: [
      ['car_ger_adm', 'Gerente (GEPG/GEPEC/Adm)'],
      ['car_sup_setor', 'Supervisor(a) / Chefia de Setor'],
      ['car_aux_adm', 'Auxiliar Administrativo']
    ]
  },
  {
    id: 'sec_rh',
    name: 'Recursos Humanos (RH)',
    description: 'Gestão de pessoas, recrutamento e departamento pessoal.',
    roles: [
      ['car_gestor_rh', 'Gestor(a) de RH'],
      ['car_analista_rh', 'Analista de RH']
    ]
  }
];

const DEFAULT_COLEGIADOS = [
  ['col_consu', 'CONSU', 'Conselho Superior Universitário (CONSU)', 'Órgão máximo deliberativo da UNI-CET.', 'RESTRITA_COLEGIADO', 51],
  ['col_proen', 'PROEN', 'Pró-Reitoria de Ensino (PROEN)', 'Colegiado de ensino de graduação e políticas acadêmicas.', 'RESTRITA_COLEGIADO', 51],
  ['col_proppec', 'PROPPEC', 'Pró-Reitoria de Pesquisa, Pós-Graduação e Extensão (PROPPEC)', 'Colegiado de pesquisa, extensão e pós-graduação.', 'RESTRITA_COLEGIADO', 51],
  ['col_reitoria', 'REITORIA', 'Comitê Executivo da Reitoria', 'Reuniões estratégicas e sigilosas da alta gestão.', 'CONFIDENCIAL', 51],
  ['col_geral', 'GERAL', 'Reuniões Setoriais / Institucionais', 'Reuniões operacionais entre setores e equipes.', 'PUBLICA', 51]
];

function runSeed(db) {
  const now = new Date().toISOString();
  const cfg = loadEnv();

  const insPerm = db.prepare('INSERT OR IGNORE INTO permissions (id, code, description) VALUES (?, ?, ?)');
  const permIdByCode = new Map();
  for (const [id, code, desc] of PERMISSIONS) {
    insPerm.run(id, code, desc);
    permIdByCode.set(code, id);
  }

  const insProfile = db.prepare('INSERT OR IGNORE INTO access_profiles (id, code, name, description) VALUES (?, ?, ?, ?)');
  const insProfPerm = db.prepare('INSERT OR IGNORE INTO profile_permissions (profile_id, permission_id) VALUES (?, ?)');
  for (const p of PROFILES) {
    insProfile.run(p.id, p.code, p.name, p.description);
    for (const permCode of p.perms) {
      const pid = permIdByCode.get(permCode);
      if (pid) insProfPerm.run(p.id, pid);
    }
  }

  const insSec = db.prepare('INSERT OR IGNORE INTO sectors (id, name, description, is_active, created_at) VALUES (?, ?, ?, 1, ?)');
  const insRole = db.prepare('INSERT OR IGNORE INTO job_roles (id, sector_id, name, is_active, created_at) VALUES (?, ?, ?, 1, ?)');
  for (const s of DEFAULT_SECTORS) {
    insSec.run(s.id, s.name, s.description, now);
    for (const [rid, rname] of s.roles) {
      insRole.run(rid, s.id, rname, now);
    }
  }

  const insCol = db.prepare(`
    INSERT OR IGNORE INTO colegiados (id, code, name, description, default_confidentiality, quorum_percent, approval_required, is_active, created_at)
    VALUES (?, ?, ?, ?, ?, ?, 0, 1, ?)
  `);
  for (const [id, code, name, desc, conf, quorum] of DEFAULT_COLEGIADOS) {
    insCol.run(id, code, name, desc, conf, quorum, now);
  }

  const userCount = db.prepare('SELECT COUNT(*) AS cnt FROM users').get().cnt;
  let seededAdminCredentials = null;
  if (userCount === 0) {
    const adminPassword = cfg.SEED_ADMIN_PASSWORD || 'Admin@2026!';
    const adminUser = (cfg.SEED_ADMIN_USER || 'admin').toLowerCase();
    const adminEmail = (cfg.SEED_ADMIN_EMAIL || 'admin@unicet.edu.br').toLowerCase();

    db.prepare(`
      INSERT INTO users (
        id, username, email, full_name, phone, password_hash,
        sector_id, job_role_id, access_profile_id, is_active, must_change_password, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 0, ?, ?)
    `).run(
      'usr_admin_ti',
      adminUser,
      adminEmail,
      'Administrador de TI (SIGAR)',
      '',
      hashPassword(adminPassword),
      'sec_ti',
      'car_ger_ti',
      'prof_ti_admin',
      now,
      now
    );

    // Vincula Admin TI ao colegiado geral para facilitar primeiros testes
    db.prepare(`
      INSERT OR IGNORE INTO colegiado_members (colegiado_id, user_id, member_role, can_view_confidential, created_at)
      VALUES ('col_geral', 'usr_admin_ti', 'MEMBRO', 0, ?)
    `).run(now);

    seededAdminCredentials = { username: adminUser, email: adminEmail, password: adminPassword };
  }

  return { seededAdminCredentials };
}

module.exports = { runSeed, PERMISSIONS, PROFILES };
