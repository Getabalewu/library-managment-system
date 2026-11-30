export const $ = (id) => document.getElementById(id);

export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function showToast(message, isError = false) {
  const toast = $('toast');
  toast.textContent = message;
  toast.className = `toast ${isError ? 'err' : 'ok'}`;
  setTimeout(() => toast.classList.add('hidden'), 3400);
}

export function confirmAction(message) {
  return new Promise((resolve) => {
    $('confirm-message').textContent = message;
    $('confirm-modal').classList.remove('hidden');

    const cleanup = (result) => {
      $('confirm-modal').classList.add('hidden');
      $('confirm-ok').onclick = null;
      $('confirm-cancel').onclick = null;
      resolve(result);
    };

    $('confirm-ok').onclick = () => cleanup(true);
    $('confirm-cancel').onclick = () => cleanup(false);
  });
}
