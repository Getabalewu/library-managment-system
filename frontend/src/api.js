const API_BASE =
  window.location.port === '5000' || !['localhost', '127.0.0.1'].includes(window.location.hostname)
    ? '/api'
    : 'http://localhost:5000/api';

let authToken = localStorage.getItem('lms_token') || '';
let onUnauthorized = null;

export function setToken(token) {
  authToken = token || '';
  if (authToken) {
    localStorage.setItem('lms_token', authToken);
  } else {
    localStorage.removeItem('lms_token');
  }
}

export function getToken() {
  return authToken;
}

export function setUnauthorizedHandler(fn) {
  onUnauthorized = fn;
}

export async function api(path, options = {}) {
  const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) };
  if (authToken) {
    headers.Authorization = `Bearer ${authToken}`;
  }

  const res = await fetch(`${API_BASE}${path}`, { ...options, headers });
  const data = await res.json().catch(() => ({}));

  if (res.status === 401 && path !== '/auth/login') {
    if (onUnauthorized) onUnauthorized();
    throw new Error(data.error || 'Session expired. Please sign in again.');
  }
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}

export async function downloadFile(path, filename) {
  const res = await fetch(`${API_BASE}${path}`, {
    headers: { Authorization: `Bearer ${authToken}` }
  });
  if (!res.ok) throw new Error('Download failed.');
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
