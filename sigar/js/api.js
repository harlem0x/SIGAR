/* SIGAR – Cliente HTTP autenticado (substitui completamente localStorage) e estado em memória */

const appState = {
  user: null,
  profiles: [],
  sectors: [],
  colegiados: [],
  users: [],
  meetings: [],
  minutes: [],
  notifications: [],
  dashboard: null,
  auditLogs: [],
  activeMeetingId: null,
  activeMeetingDetail: null,
  activeMinuteBundle: null
};

function can(permCode) {
  return Boolean(appState.user && Array.isArray(appState.user.permissions) && appState.user.permissions.includes(permCode));
}

async function apiRequest(path, { method = 'GET', body = null, isFormData = false, silentAuthRedirect = false } = {}) {
  const opts = {
    method,
    credentials: 'include',
    headers: {}
  };
  if (body !== null && body !== undefined) {
    if (isFormData) {
      opts.body = body;
    } else {
      opts.headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(body);
    }
  }

  const res = await fetch(path, opts);
  let data = {};
  const ctype = res.headers.get('content-type') || '';
  if (ctype.includes('application/json')) {
    data = await res.json();
  }

  if (res.status === 401 && !silentAuthRedirect) {
    appState.user = null;
    if (typeof showAuth === 'function') showAuth();
    throw new Error(data.error || 'Sessão expirada. Faça login novamente.');
  }

  if (!res.ok || data.ok === false) {
    throw new Error(data.error || `Erro HTTP ${res.status}`);
  }
  return data;
}

async function refreshCoreData() {
  const [meRes, secRes, colRes, profRes, usrRes, notifRes] = await Promise.all([
    apiRequest('/api/auth/me'),
    apiRequest('/api/sectors'),
    apiRequest('/api/colegiados'),
    apiRequest('/api/profiles'),
    apiRequest('/api/users' + (can('users:manage') ? '?includeInactive=1' : '')),
    apiRequest('/api/notifications')
  ]);
  appState.user = meRes.user;
  appState.sectors = secRes.sectors || [];
  appState.colegiados = colRes.colegiados || [];
  appState.profiles = profRes.profiles || [];
  appState.users = usrRes.users || [];
  appState.notifications = notifRes.notifications || [];
  return appState;
}

async function refreshDashboardData() {
  const res = await apiRequest('/api/dashboard');
  appState.dashboard = res;
  return res;
}

async function refreshMeetingsData() {
  const res = await apiRequest('/api/meetings');
  appState.meetings = res.meetings || [];
  return appState.meetings;
}

async function refreshMinutesData() {
  const res = await apiRequest('/api/minutes');
  appState.minutes = res.minutes || [];
  return appState.minutes;
}

async function refreshNotificationsData() {
  const res = await apiRequest('/api/notifications');
  appState.notifications = res.notifications || [];
  return appState.notifications;
}

async function refreshAuditLogsData() {
  if (!can('audit:read')) return [];
  const res = await apiRequest('/api/admin/audit-logs?limit=120');
  appState.auditLogs = res.logs || [];
  return appState.auditLogs;
}
