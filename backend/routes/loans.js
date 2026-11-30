const express = require('express');
const { pool } = require('../db');
const { requireAuth, asyncHandler } = require('../middleware/auth');

const router = express.Router();
router.use(requireAuth);

// FR-16: List loans (supports ?status=Active|Returned|Overdue)
router.get('/', asyncHandler(async (req, res) => {
  const statusFilter = req.query.status || '';
  let where = '';
  if (statusFilter === 'Active') {
    where = "WHERE l.status = 'Active'";
  } else if (statusFilter === 'Returned') {
    where = "WHERE l.status = 'Returned'";
  } else if (statusFilter === 'Overdue') {
    where = "WHERE l.status = 'Active' AND l.due_date < CURRENT_DATE";
  }

  const { rows } = await pool.query(`
    SELECT
      l.id,
      l.member_id,
      m.member_code,
      m.full_name AS member_name,
      l.book_id,
      b.book_code,
      b.title AS book_title,
      l.issue_date,
      l.due_date,
      l.return_date,
      l.status,
      CASE
        WHEN l.status = 'Active' AND l.due_date < CURRENT_DATE THEN (CURRENT_DATE - l.due_date)::int
        ELSE 0
      END AS days_overdue,
      u.username AS processed_by_user
    FROM lms.loans l
    JOIN lms.members m ON l.member_id = m.id
    JOIN lms.books b ON l.book_id = b.id
    LEFT JOIN lms.users u ON l.processed_by = u.id
    ${where}
    ORDER BY l.id DESC
  `);
  res.json(rows);
}));

// FR-12, FR-13, FR-14, NFR-09: Issue a book loan atomically
router.post('/', asyncHandler(async (req, res) => {
  const { member_id, book_id, issue_date, due_date } = req.body || {};
  const memberId = Number(member_id);
  const bookId = Number(book_id);

  if (!memberId || !bookId || !issue_date || !due_date) {
    return res.status(400).json({ error: 'Member, book, issue date, and due date are required.' });
  }
  if (due_date < issue_date) {
    return res.status(400).json({ error: 'Due date cannot be earlier than issue date.' });
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // FR-14: Check member exists and is Active
    const { rows: members } = await client.query(
      'SELECT id, status FROM lms.members WHERE id = $1 FOR UPDATE',
      [memberId]
    );
    if (!members.length) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Selected member does not exist.' });
    }
    if (members[0].status !== 'Active') {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'Member is inactive and cannot borrow books.' });
    }

    // FR-13: Check book exists, is Active, and has available copies
    const { rows: books } = await client.query(
      'SELECT id, available_copies, status FROM lms.books WHERE id = $1 FOR UPDATE',
      [bookId]
    );
    if (!books.length) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Selected book does not exist.' });
    }
    if (books[0].status !== 'Active') {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'Book is deactivated and cannot be loaned.' });
    }
    if (books[0].available_copies < 1) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'No available copies left for this book.' });
    }

    // Prevent duplicate active loan of the same book by the same member
    const { rows: dup } = await client.query(
      "SELECT id FROM lms.loans WHERE member_id = $1 AND book_id = $2 AND status = 'Active'",
      [memberId, bookId]
    );
    if (dup.length) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'This member already has an active loan for this book.' });
    }

    const { rows: inserted } = await client.query(
      `INSERT INTO lms.loans (member_id, book_id, issue_date, due_date, status, processed_by)
       VALUES ($1, $2, $3, $4, 'Active', $5)
       RETURNING id`,
      [memberId, bookId, issue_date, due_date, req.user.id]
    );

    await client.query('UPDATE lms.books SET available_copies = available_copies - 1 WHERE id = $1', [bookId]);
    await client.query('COMMIT');

    res.status(201).json({ id: inserted[0].id, message: 'Book loan recorded successfully.' });
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}));

// FR-15, NFR-09: Return a borrowed book atomically
router.post('/:id/return', asyncHandler(async (req, res) => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const { rows: loans } = await client.query(
      'SELECT id, book_id, status FROM lms.loans WHERE id = $1 FOR UPDATE',
      [req.params.id]
    );
    if (!loans.length) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Loan record not found.' });
    }
    if (loans[0].status === 'Returned') {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'This loan has already been returned.' });
    }

    await client.query(
      "UPDATE lms.loans SET status = 'Returned', return_date = CURRENT_DATE WHERE id = $1",
      [req.params.id]
    );
    await client.query(
      'UPDATE lms.books SET available_copies = LEAST(total_copies, available_copies + 1) WHERE id = $1',
      [loans[0].book_id]
    );

    await client.query('COMMIT');
    res.json({ message: 'Book returned and availability updated.' });
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}));

module.exports = router;
