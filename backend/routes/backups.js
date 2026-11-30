const fs = require('fs');
const path = require('path');
const express = require('express');
const { pool } = require('../db');
const { requireAuth, requireAdmin, asyncHandler } = require('../middleware/auth');

const router = express.Router();
router.use(requireAuth, requireAdmin); // FR-22: Authorized Administrator backup & restore

const BACKUP_DIR = path.join(__dirname, '..', 'backups');
if (!fs.existsSync(BACKUP_DIR)) {
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
}

// List backup history
router.get('/', asyncHandler(async (_req, res) => {
  const { rows } = await pool.query(
    'SELECT id, filename, created_by, result, created_at FROM lms.backups ORDER BY id DESC'
  );
  res.json(rows);
}));

// Create a JSON snapshot backup of books, members, and loans
router.post('/', asyncHandler(async (req, res) => {
  const [{ rows: books }, { rows: members }, { rows: loans }] = await Promise.all([
    pool.query('SELECT * FROM lms.books ORDER BY id ASC'),
    pool.query('SELECT * FROM lms.members ORDER BY id ASC'),
    pool.query('SELECT * FROM lms.loans ORDER BY id ASC')
  ]);

  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const filename = `lms-backup-${stamp}.json`;
  const filePath = path.join(BACKUP_DIR, filename);

  const payload = {
    version: '2.0',
    createdAt: new Date().toISOString(),
    createdBy: req.user.username,
    data: { books, members, loans }
  };

  fs.writeFileSync(filePath, JSON.stringify(payload, null, 2), 'utf8');

  const { rows: inserted } = await pool.query(
    'INSERT INTO lms.backups (filename, created_by, result) VALUES ($1, $2, $3) RETURNING id',
    [filename, req.user.username, `Saved (${books.length} books, ${members.length} members, ${loans.length} loans)`]
  );

  res.status(201).json({
    id: inserted[0].id,
    filename,
    message: 'Backup created successfully.'
  });
}));

// Download a backup file
router.get('/:id/download', asyncHandler(async (req, res) => {
  const { rows } = await pool.query('SELECT filename FROM lms.backups WHERE id = $1', [req.params.id]);
  if (!rows.length) {
    return res.status(404).json({ error: 'Backup record not found.' });
  }
  const safeName = path.basename(rows[0].filename);
  const filePath = path.join(BACKUP_DIR, safeName);
  if (!fs.existsSync(filePath)) {
    return res.status(404).json({ error: 'Backup file not found on disk.' });
  }
  res.download(filePath, safeName);
}));

// Restore from a saved backup file inside a transaction
router.post('/:id/restore', asyncHandler(async (req, res) => {
  const { rows } = await pool.query('SELECT filename FROM lms.backups WHERE id = $1', [req.params.id]);
  if (!rows.length) {
    return res.status(404).json({ error: 'Backup record not found.' });
  }
  const safeName = path.basename(rows[0].filename);
  const filePath = path.join(BACKUP_DIR, safeName);
  if (!fs.existsSync(filePath)) {
    return res.status(404).json({ error: 'Backup file not found on disk.' });
  }

  const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  const { books = [], members = [], loans = [] } = parsed.data || {};

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('DELETE FROM lms.loans');
    await client.query('DELETE FROM lms.books');
    await client.query('DELETE FROM lms.members');

    for (const b of books) {
      await client.query(
        `INSERT INTO lms.books (id, book_code, isbn, title, author, publisher, publication_year, category, total_copies, available_copies, status)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
        [b.id, b.book_code, b.isbn || '', b.title, b.author, b.publisher, b.publication_year || null, b.category, b.total_copies, b.available_copies, b.status]
      );
    }
    for (const m of members) {
      await client.query(
        `INSERT INTO lms.members (id, member_code, full_name, email, phone, address, registration_date, status)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [m.id, m.member_code, m.full_name, m.email || '', m.phone, m.address || '', m.registration_date, m.status]
      );
    }
    for (const l of loans) {
      await client.query(
        `INSERT INTO lms.loans (id, member_id, book_id, issue_date, due_date, return_date, status, processed_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [l.id, l.member_id, l.book_id, l.issue_date, l.due_date, l.return_date || null, l.status, l.processed_by || null]
      );
    }

    // Reset PostgreSQL serial sequences to match restored max IDs
    await client.query("SELECT setval(pg_get_serial_sequence('lms.books', 'id'), COALESCE((SELECT MAX(id) FROM lms.books), 1), (SELECT COUNT(*) > 0 FROM lms.books))");
    await client.query("SELECT setval(pg_get_serial_sequence('lms.members', 'id'), COALESCE((SELECT MAX(id) FROM lms.members), 1), (SELECT COUNT(*) > 0 FROM lms.members))");
    await client.query("SELECT setval(pg_get_serial_sequence('lms.loans', 'id'), COALESCE((SELECT MAX(id) FROM lms.loans), 1), (SELECT COUNT(*) > 0 FROM lms.loans))");

    await client.query('COMMIT');
    res.json({ message: `Restored ${books.length} books, ${members.length} members, and ${loans.length} loans.` });
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}));

module.exports = router;
