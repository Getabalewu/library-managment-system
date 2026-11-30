import { api, downloadFile, getToken, setToken, setUnauthorizedHandler } from './api.js';
import { $, confirmAction, escapeHtml, showToast } from './ui.js';

let currentLoanFilter = '';

// ---------- Health & Auth (FR-01, FR-02, FR-03, FR-21) ----------
async function checkDbHealth() {
  const badge = $('db-status');
  try {
    await api('/health');
    badge.textContent = 'Database: Connected';
    badge.className = 'badge badge-ok';
  } catch {
    badge.textContent = 'Database: Offline';
    badge.className = 'badge badge-err';
  }
}

function enterApp(user) {
  $('user-badge').textContent = `${user.fullName} (${user.role})`;

  const isAdmin = user.role === 'Administrator';
  document.querySelectorAll('.admin-only').forEach((el) => {
    el.classList.toggle('hidden', !isAdmin);
  });

  $('login-view').classList.add('hidden');
  $('app-view').classList.remove('hidden');
  checkDbHealth();
  switchSection('books');
}

function handleSignOut(silent = false) {
  setToken('');
  $('app-view').classList.add('hidden');
  $('login-view').classList.remove('hidden');
  $('login-password').value = '';
  if (!silent) showToast('Signed out.');
}

setUnauthorizedHandler(() => handleSignOut(true));

$('login-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  $('login-error').classList.add('hidden');
  try {
    const data = await api('/auth/login', {
      method: 'POST',
      body: JSON.stringify({
        username: $('login-username').value.trim(),
        password: $('login-password').value
      })
    });
    setToken(data.token);
    enterApp(data.user);
  } catch (err) {
    $('login-error').textContent = err.message;
    $('login-error').classList.remove('hidden');
  }
});

$('logout-btn').addEventListener('click', async () => {
  try { await api('/auth/logout', { method: 'POST' }); } catch {}
  handleSignOut();
});

if (getToken()) {
  api('/auth/me')
    .then((data) => enterApp(data.user))
    .catch(() => handleSignOut(true));
}

// ---------- Navigation ----------
function switchSection(sec) {
  document.querySelectorAll('.nav-btn').forEach((b) => {
    b.classList.toggle('active', b.dataset.section === sec);
  });
  document.querySelectorAll('.panel').forEach((p) => p.classList.add('hidden'));
  $(`section-${sec}`).classList.remove('hidden');
  loadSection(sec);
}

document.querySelectorAll('.nav-btn').forEach((btn) => {
  btn.addEventListener('click', () => switchSection(btn.dataset.section));
});

function loadSection(section) {
  const loaders = {
    books: loadBooks,
    members: loadMembers,
    loans: loadLoans,
    reports: loadReports,
    users: loadUsers,
    backups: loadBackups
  };
  if (loaders[section]) {
    loaders[section]().catch((err) => showToast(err.message, true));
  }
}

// ---------- Books Catalog (FR-04 to FR-08) ----------
async function loadBooks() {
  const q = encodeURIComponent($('book-search').value.trim());
  const rows = await api(`/books${q ? `?q=${q}` : ''}`);
  const tbody = $('tbody-books');
  tbody.innerHTML = '';

  rows.forEach((b) => {
    const availBadge =
      b.status !== 'Active'
        ? '<span class="badge badge-err">Deactivated</span>'
        : b.available_copies > 0
          ? '<span class="badge badge-ok">Available</span>'
          : '<span class="badge badge-warn">On Loan</span>';

    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td>${escapeHtml(b.book_code)}</td>
      <td>${escapeHtml(b.title)}</td>
      <td>${escapeHtml(b.author)}</td>
      <td>${escapeHtml(b.category)}</td>
      <td>${b.available_copies} / ${b.total_copies}</td>
      <td>${availBadge}</td>
      <td>${escapeHtml(b.status)}</td>
    `;
    tr.onclick = () => {
      $('book-id').value = b.id;
      $('book-code').value = b.book_code;
      $('book-isbn').value = b.isbn || '';
      $('book-title').value = b.title;
      $('book-author').value = b.author;
      $('book-publisher').value = b.publisher;
      $('book-category').value = b.category;
      $('book-year').value = b.publication_year || '';
      $('book-copies').value = b.total_copies;
    };
    tbody.appendChild(tr);
  });
}

$('book-search').addEventListener('input', () => loadBooks().catch((e) => showToast(e.message, true)));

function getBookPayload() {
  return {
    book_code: $('book-code').value.trim(),
    isbn: $('book-isbn').value.trim(),
    title: $('book-title').value.trim(),
    author: $('book-author').value.trim(),
    publisher: $('book-publisher').value.trim(),
    publication_year: $('book-year').value ? Number($('book-year').value) : null,
    category: $('book-category').value.trim(),
    total_copies: Number($('book-copies').value)
  };
}

$('form-books').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    const res = await api('/books', { method: 'POST', body: JSON.stringify(getBookPayload()) });
    showToast(res.message);
    $('book-clear').click();
    loadBooks();
  } catch (err) { showToast(err.message, true); }
});

$('book-update').onclick = async () => {
  const id = $('book-id').value;
  if (!id) return showToast('Select a book row first.', true);
  try {
    const res = await api(`/books/${id}`, { method: 'PUT', body: JSON.stringify(getBookPayload()) });
    showToast(res.message);
    $('book-clear').click();
    loadBooks();
  } catch (err) { showToast(err.message, true); }
};

$('book-deactivate').onclick = async () => {
  const id = $('book-id').value;
  if (!id) return showToast('Select a book row first.', true);
  if (!(await confirmAction('Deactivate this book? Historical loan records will be preserved.'))) return;
  try {
    const res = await api(`/books/${id}/deactivate`, { method: 'PATCH' });
    showToast(res.message);
    $('book-clear').click();
    loadBooks();
  } catch (err) { showToast(err.message, true); }
};

$('book-delete').onclick = async () => {
  const id = $('book-id').value;
  if (!id) return showToast('Select a book row first.', true);
  if (!(await confirmAction('Permanently delete this book record? Only allowed if it has no loan history.'))) return;
  try {
    const res = await api(`/books/${id}`, { method: 'DELETE' });
    showToast(res.message);
    $('book-clear').click();
    loadBooks();
  } catch (err) { showToast(err.message, true); }
};

$('book-clear').onclick = () => { $('form-books').reset(); $('book-id').value = ''; };

// ---------- Members (FR-09 to FR-11) ----------
async function loadMembers() {
  const q = encodeURIComponent($('member-search').value.trim());
  const rows = await api(`/members${q ? `?q=${q}` : ''}`);
  const tbody = $('tbody-members');
  tbody.innerHTML = '';

  rows.forEach((m) => {
    const badge = m.status === 'Active'
      ? '<span class="badge badge-ok">Active</span>'
      : '<span class="badge badge-err">Inactive</span>';
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td>${escapeHtml(m.member_code)}</td>
      <td>${escapeHtml(m.full_name)}</td>
      <td>${escapeHtml(m.phone)}</td>
      <td>${escapeHtml(m.email || '-')}</td>
      <td>${escapeHtml(m.registration_date)}</td>
      <td>${badge}</td>
    `;
    tr.onclick = () => {
      $('member-id').value = m.id;
      $('member-code').value = m.member_code;
      $('member-name').value = m.full_name;
      $('member-phone').value = m.phone;
      $('member-email').value = m.email || '';
      $('member-address').value = m.address || '';
      $('member-reg-date').value = m.registration_date;
      $('member-status').value = m.status;
    };
    tbody.appendChild(tr);
  });

  if (!$('member-reg-date').value) {
    $('member-reg-date').value = new Date().toISOString().slice(0, 10);
  }
}

$('member-search').addEventListener('input', () => loadMembers().catch((e) => showToast(e.message, true)));

function getMemberPayload() {
  return {
    member_code: $('member-code').value.trim(),
    full_name: $('member-name').value.trim(),
    phone: $('member-phone').value.trim(),
    email: $('member-email').value.trim(),
    address: $('member-address').value.trim(),
    registration_date: $('member-reg-date').value,
    status: $('member-status').value
  };
}

$('form-members').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    const res = await api('/members', { method: 'POST', body: JSON.stringify(getMemberPayload()) });
    showToast(res.message);
    $('member-clear').click();
    loadMembers();
  } catch (err) { showToast(err.message, true); }
});

$('member-update').onclick = async () => {
  const id = $('member-id').value;
  if (!id) return showToast('Select a member row first.', true);
  try {
    const res = await api(`/members/${id}`, { method: 'PUT', body: JSON.stringify(getMemberPayload()) });
    showToast(res.message);
    $('member-clear').click();
    loadMembers();
  } catch (err) { showToast(err.message, true); }
};

$('member-deactivate').onclick = async () => {
  const id = $('member-id').value;
  if (!id) return showToast('Select a member row first.', true);
  if (!(await confirmAction('Deactivate this member? Historical loan records will remain intact.'))) return;
  try {
    const res = await api(`/members/${id}/deactivate`, { method: 'PATCH' });
    showToast(res.message);
    $('member-clear').click();
    loadMembers();
  } catch (err) { showToast(err.message, true); }
};

$('member-clear').onclick = () => {
  $('form-members').reset();
  $('member-id').value = '';
  $('member-reg-date').value = new Date().toISOString().slice(0, 10);
};

// ---------- Borrow & Return (FR-12 to FR-16) ----------
async function loadLoans() {
  const [loans, members, books] = await Promise.all([
    api(`/loans${currentLoanFilter ? `?status=${currentLoanFilter}` : ''}`),
    api('/members'),
    api('/books')
  ]);

  const activeMembers = members.filter((m) => m.status === 'Active');
  $('loan-member').innerHTML = activeMembers.length
    ? activeMembers.map((m) => `<option value="${m.id}">${escapeHtml(m.member_code)} - ${escapeHtml(m.full_name)}</option>`).join('')
    : '<option value="">No active members</option>';

  const availBooks = books.filter((b) => b.status === 'Active' && b.available_copies > 0);
  $('loan-book').innerHTML = availBooks.length
    ? availBooks.map((b) => `<option value="${b.id}">${escapeHtml(b.book_code)} - ${escapeHtml(b.title)} (${b.available_copies} avail)</option>`).join('')
    : '<option value="">No available books</option>';

  const today = new Date().toISOString().slice(0, 10);
  if (!$('loan-issue-date').value) $('loan-issue-date').value = today;

  const tbody = $('tbody-loans');
  tbody.innerHTML = '';
  loans.forEach((l) => {
    const statusBadge =
      l.status === 'Returned'
        ? '<span class="badge badge-ok">Returned</span>'
        : l.days_overdue > 0
          ? `<span class="badge badge-err">Overdue (${l.days_overdue}d)</span>`
          : '<span class="badge badge-warn">Active</span>';

    const actionHtml =
      l.status === 'Active'
        ? `<button class="btn btn-accent btn-sm" data-return-id="${l.id}">Return</button>`
        : '-';

    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td>#${l.id}</td>
      <td>${escapeHtml(l.member_code)} (${escapeHtml(l.member_name)})</td>
      <td>${escapeHtml(l.book_code)} (${escapeHtml(l.book_title)})</td>
      <td>${escapeHtml(l.issue_date)}</td>
      <td>${escapeHtml(l.due_date)}</td>
      <td>${escapeHtml(l.return_date || '-')}</td>
      <td>${statusBadge}</td>
      <td>${actionHtml}</td>
    `;
    tbody.appendChild(tr);
  });

  tbody.querySelectorAll('[data-return-id]').forEach((btn) => {
    btn.onclick = async () => {
      try {
        const res = await api(`/loans/${btn.dataset.returnId}/return`, { method: 'POST' });
        showToast(res.message);
        loadLoans();
      } catch (err) { showToast(err.message, true); }
    };
  });
}

document.querySelectorAll('[data-loan-filter]').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('[data-loan-filter]').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    currentLoanFilter = btn.dataset.loanFilter;
    loadLoans().catch((e) => showToast(e.message, true));
  });
});

$('form-loans').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    const res = await api('/loans', {
      method: 'POST',
      body: JSON.stringify({
        member_id: Number($('loan-member').value),
        book_id: Number($('loan-book').value),
        issue_date: $('loan-issue-date').value,
        due_date: $('loan-due-date').value
      })
    });
    showToast(res.message);
    loadLoans();
  } catch (err) { showToast(err.message, true); }
});

// ---------- Reports (FR-17, FR-18) ----------
async function loadReports() {
  const data = await api('/reports/summary');
  const cards = [
    { label: 'Active Book Titles', value: data.books.total_titles },
    { label: 'Total Book Copies', value: data.books.total_copies },
    { label: 'Available Copies', value: data.books.available_copies },
    { label: 'Copies On Loan', value: data.books.copies_on_loan },
    { label: 'Registered Members', value: data.members.total_members },
    { label: 'Active Members', value: data.members.active_members },
    { label: 'Active Loans', value: data.loans.active_loans },
    { label: 'Overdue Loans', value: data.loans.overdue_loans },
    { label: 'Returned Books', value: data.loans.returned_loans }
  ];

  $('report-cards').innerHTML = cards
    .map((c) => `<div class="stat-card"><div class="stat-label">${escapeHtml(c.label)}</div><div class="stat-value">${c.value}</div></div>`)
    .join('');

  const tbody = $('tbody-overdue');
  tbody.innerHTML = data.overdueList.length
    ? data.overdueList
        .map(
          (o) => `<tr>
            <td>#${o.id}</td><td>${escapeHtml(o.member_code)}</td><td>${escapeHtml(o.member_name)}</td>
            <td>${escapeHtml(o.book_code)}</td><td>${escapeHtml(o.book_title)}</td><td>${escapeHtml(o.due_date)}</td>
            <td><span class="badge badge-err">${o.days_overdue} days</span></td>
          </tr>`
        )
        .join('')
    : '<tr><td colspan="7" style="color: var(--muted);">No overdue loans.</td></tr>';
}

$('print-report').onclick = () => window.print();

// ---------- Accounts & Roles (FR-21) ----------
async function loadUsers() {
  const rows = await api('/users');
  const tbody = $('tbody-users');
  tbody.innerHTML = '';

  rows.forEach((u) => {
    const nextRole = u.role === 'Administrator' ? 'Librarian' : 'Administrator';
    const nextStatus = u.status === 'Active' ? 'Inactive' : 'Active';
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td>${u.id}</td>
      <td>${escapeHtml(u.username)}</td>
      <td>${escapeHtml(u.full_name)}</td>
      <td>${escapeHtml(u.role)}</td>
      <td>${escapeHtml(u.status)}</td>
      <td>
        <button class="btn btn-accent btn-sm" data-role-id="${u.id}" data-next-role="${nextRole}">Make ${nextRole}</button>
        <button class="btn btn-secondary btn-sm" data-status-id="${u.id}" data-next-status="${nextStatus}">${nextStatus === 'Inactive' ? 'Deactivate' : 'Activate'}</button>
      </td>
    `;
    tbody.appendChild(tr);
  });

  tbody.querySelectorAll('[data-role-id]').forEach((btn) => {
    btn.onclick = async () => {
      try {
        await api(`/users/${btn.dataset.roleId}`, {
          method: 'PATCH',
          body: JSON.stringify({ role: btn.dataset.nextRole })
        });
        showToast('User role updated.');
        loadUsers();
      } catch (err) { showToast(err.message, true); }
    };
  });

  tbody.querySelectorAll('[data-status-id]').forEach((btn) => {
    btn.onclick = async () => {
      if (btn.dataset.nextStatus === 'Inactive' && !(await confirmAction('Deactivate this staff account?'))) return;
      try {
        await api(`/users/${btn.dataset.statusId}`, {
          method: 'PATCH',
          body: JSON.stringify({ status: btn.dataset.nextStatus })
        });
        showToast('User status updated.');
        loadUsers();
      } catch (err) { showToast(err.message, true); }
    };
  });
}

$('form-users').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    const res = await api('/users', {
      method: 'POST',
      body: JSON.stringify({
        username: $('user-username').value.trim(),
        full_name: $('user-fullname').value.trim(),
        password: $('user-password').value,
        role: $('user-role').value
      })
    });
    showToast(res.message);
    $('form-users').reset();
    loadUsers();
  } catch (err) { showToast(err.message, true); }
});

// ---------- Backup & Restore (FR-22) ----------
async function loadBackups() {
  const rows = await api('/backups');
  const tbody = $('tbody-backups');
  tbody.innerHTML = '';

  rows.forEach((b) => {
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td>${b.id}</td>
      <td>${escapeHtml(b.filename)}</td>
      <td>${escapeHtml(b.created_by)}</td>
      <td>${escapeHtml(b.result)}</td>
      <td>${escapeHtml(b.created_at)}</td>
      <td>
        <button class="btn btn-accent btn-sm" data-dl-id="${b.id}">Download</button>
        <button class="btn btn-warn btn-sm" data-restore-id="${b.id}">Restore</button>
      </td>
    `;
    tbody.appendChild(tr);
  });

  tbody.querySelectorAll('[data-dl-id]').forEach((btn) => {
    btn.onclick = async () => {
      try {
        await downloadFile(`/backups/${btn.dataset.dlId}/download`, `lms-backup-${btn.dataset.dlId}.json`);
      } catch (err) { showToast(err.message, true); }
    };
  });

  tbody.querySelectorAll('[data-restore-id]').forEach((btn) => {
    btn.onclick = async () => {
      if (!(await confirmAction('Restore from this backup? Current books, members, and loans will be replaced.'))) return;
      try {
        const res = await api(`/backups/${btn.dataset.restoreId}/restore`, { method: 'POST' });
        showToast(res.message);
      } catch (err) { showToast(err.message, true); }
    };
  });
}

$('create-backup-btn').onclick = async () => {
  try {
    const res = await api('/backups', { method: 'POST' });
    showToast(res.message);
    loadBackups();
  } catch (err) { showToast(err.message, true); }
};
