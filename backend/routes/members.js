const express = require('express');
const { pool } = require('../db');
const { requireAuth, asyncHandler } = require('../middleware/auth');

const router = express.Router();
router.use(requireAuth);

// FR-10: View and search members
router.get('/', asyncHandler(async (req, res) => {
  const q = String(req.query.q || '').trim();
  let sql = 'SELECT id, member_code, full_name, email, phone, address, registration_date, status FROM lms.members';
  const params = [];

  if (q) {
    sql += ' WHERE member_code ILIKE $1 OR full_name ILIKE $1 OR phone ILIKE $1 OR email ILIKE $1';
    params.push(`%${q}%`);
  }

  sql += ' ORDER BY id DESC';
  const { rows } = await pool.query(sql, params);
  res.json(rows);
}));

// FR-09, FR-19: Register member with unique member_code
router.post('/', asyncHandler(async (req, res) => {
  const { member_code, full_name, email, phone, address, registration_date } = req.body || {};
  const code = String(member_code || '').trim();
  const name = String(full_name || '').trim();
  const phoneStr = String(phone || '').trim();
  const regDate = registration_date || new Date().toISOString().slice(0, 10);

  if (!code || !name || !phoneStr) {
    return res.status(400).json({ error: 'Member ID, full name, and phone are required.' });
  }

  try {
    const { rows } = await pool.query(
      `INSERT INTO lms.members (member_code, full_name, email, phone, address, registration_date, status)
       VALUES ($1, $2, $3, $4, $5, $6, 'Active')
       RETURNING id`,
      [code, name, String(email || '').trim(), phoneStr, String(address || '').trim(), regDate]
    );
    res.status(201).json({ id: rows[0].id, message: 'Member registered successfully.' });
  } catch (err) {
    if (err.code === '23505') {
      return res.status(409).json({ error: `Member ID "${code}" already exists.` });
    }
    throw err;
  }
}));

// FR-10, FR-19: Update member record
router.put('/:id', asyncHandler(async (req, res) => {
  const { member_code, full_name, email, phone, address, status } = req.body || {};
  const code = String(member_code || '').trim();
  const name = String(full_name || '').trim();
  const phoneStr = String(phone || '').trim();

  if (!code || !name || !phoneStr) {
    return res.status(400).json({ error: 'Member ID, full name, and phone are required.' });
  }

  try {
    await pool.query(
      `UPDATE lms.members
       SET member_code = $1, full_name = $2, email = $3, phone = $4, address = $5, status = $6
       WHERE id = $7`,
      [code, name, String(email || '').trim(), phoneStr, String(address || '').trim(), status || 'Active', req.params.id]
    );
    res.json({ message: 'Member updated successfully.' });
  } catch (err) {
    if (err.code === '23505') {
      return res.status(409).json({ error: `Member ID "${code}" already exists.` });
    }
    throw err;
  }
}));

// FR-11: Deactivate member without deleting historical loan records
router.patch('/:id/deactivate', asyncHandler(async (req, res) => {
  const { rows: activeLoans } = await pool.query(
    "SELECT COUNT(*)::int AS cnt FROM lms.loans WHERE member_id = $1 AND status = 'Active'",
    [req.params.id]
  );
  if (activeLoans[0].cnt > 0) {
    return res.status(400).json({ error: 'Cannot deactivate a member who has unreturned active loans.' });
  }
  await pool.query("UPDATE lms.members SET status = 'Inactive' WHERE id = $1", [req.params.id]);
  res.json({ message: 'Member deactivated successfully.' });
}));

module.exports = router;
