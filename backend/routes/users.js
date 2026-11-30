const express = require('express');
const { pool, hashPassword } = require('../db');
const { requireAuth, requireAdmin, asyncHandler } = require('../middleware/auth');

const router = express.Router();
router.use(requireAuth, requireAdmin); // FR-21: Restrict account and role management to Administrators

// List staff accounts (never return password_hash)
router.get('/', asyncHandler(async (_req, res) => {
  const { rows } = await pool.query(
    'SELECT id, username, full_name, role, status, created_at FROM lms.users ORDER BY id ASC'
  );
  res.json(rows);
}));

// Create a new staff account
router.post('/', asyncHandler(async (req, res) => {
  const { username, password, full_name, role } = req.body || {};
  const uname = String(username || '').trim();
  const fname = String(full_name || '').trim();
  const pwd = String(password || '');
  const userRole = role === 'Administrator' ? 'Administrator' : 'Librarian';

  if (!uname || !fname || pwd.length < 4) {
    return res.status(400).json({ error: 'Username, full name, and password (min 4 chars) are required.' });
  }

  try {
    const { rows } = await pool.query(
      `INSERT INTO lms.users (username, password_hash, full_name, role, status)
       VALUES ($1, $2, $3, $4, 'Active') RETURNING id`,
      [uname, hashPassword(pwd), fname, userRole]
    );
    res.status(201).json({ id: rows[0].id, message: 'User account created.' });
  } catch (err) {
    if (err.code === '23505') {
      return res.status(409).json({ error: `Username "${uname}" already exists.` });
    }
    throw err;
  }
}));

// Update role or status
router.patch('/:id', asyncHandler(async (req, res) => {
  const { role, status } = req.body || {};
  const targetId = Number(req.params.id);

  if (targetId === req.user.id && status === 'Inactive') {
    return res.status(400).json({ error: 'You cannot deactivate your own active administrator account.' });
  }

  const updates = [];
  const params = [];
  if (role === 'Administrator' || role === 'Librarian') {
    params.push(role);
    updates.push(`role = $${params.length}`);
  }
  if (status === 'Active' || status === 'Inactive') {
    params.push(status);
    updates.push(`status = $${params.length}`);
  }
  if (!updates.length) {
    return res.status(400).json({ error: 'Provide a valid role or status.' });
  }

  params.push(targetId);
  await pool.query(`UPDATE lms.users SET ${updates.join(', ')} WHERE id = $${params.length}`, params);
  res.json({ message: 'User account updated.' });
}));

module.exports = router;
