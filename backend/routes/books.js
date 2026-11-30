const express = require('express');
const { pool } = require('../db');
const { requireAuth, asyncHandler } = require('../middleware/auth');

const router = express.Router();
router.use(requireAuth);

// FR-05, FR-07, FR-08: View & search books with availability status
router.get('/', asyncHandler(async (req, res) => {
  const q = String(req.query.q || '').trim();
  let sql = `
    SELECT id, book_code, isbn, title, author, publisher, publication_year,
           category, total_copies, available_copies, status
    FROM lms.books
  `;
  const params = [];

  if (q) {
    sql += `
      WHERE book_code ILIKE $1
         OR title ILIKE $1
         OR author ILIKE $1
         OR isbn ILIKE $1
         OR category ILIKE $1
    `;
    params.push(`%${q}%`);
  }

  sql += ' ORDER BY id DESC';
  const { rows } = await pool.query(sql, params);
  res.json(rows);
}));

// FR-04, FR-19: Add book with unique book_code and required bibliographic fields
router.post('/', asyncHandler(async (req, res) => {
  const {
    book_code, isbn, title, author, publisher,
    publication_year, category, total_copies
  } = req.body || {};

  const code = String(book_code || '').trim();
  const bookTitle = String(title || '').trim();
  const bookAuthor = String(author || '').trim();
  const bookPublisher = String(publisher || '').trim();
  const bookCategory = String(category || '').trim();
  const copies = Number(total_copies);

  if (!code || !bookTitle || !bookAuthor || !bookPublisher || !bookCategory) {
    return res.status(400).json({ error: 'Book ID, title, author, publisher, and category are required.' });
  }
  if (!Number.isInteger(copies) || copies < 1) {
    return res.status(400).json({ error: 'Total copies must be a positive whole number.' });
  }

  try {
    const { rows } = await pool.query(
      `INSERT INTO lms.books
        (book_code, isbn, title, author, publisher, publication_year, category, total_copies, available_copies, status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $8, 'Active')
       RETURNING id`,
      [
        code,
        String(isbn || '').trim(),
        bookTitle,
        bookAuthor,
        bookPublisher,
        publication_year ? Number(publication_year) : null,
        bookCategory,
        copies
      ]
    );
    res.status(201).json({ id: rows[0].id, message: 'Book added successfully.' });
  } catch (err) {
    if (err.code === '23505') {
      return res.status(409).json({ error: `Book ID "${code}" already exists.` });
    }
    throw err;
  }
}));

// FR-05, FR-19, NFR-09: Update book record without letting available_copies go negative
router.put('/:id', asyncHandler(async (req, res) => {
  const {
    book_code, isbn, title, author, publisher,
    publication_year, category, total_copies
  } = req.body || {};

  const code = String(book_code || '').trim();
  const bookTitle = String(title || '').trim();
  const bookAuthor = String(author || '').trim();
  const bookPublisher = String(publisher || '').trim();
  const bookCategory = String(category || '').trim();
  const newTotal = Number(total_copies);

  if (!code || !bookTitle || !bookAuthor || !bookPublisher || !bookCategory) {
    return res.status(400).json({ error: 'Book ID, title, author, publisher, and category are required.' });
  }
  if (!Number.isInteger(newTotal) || newTotal < 1) {
    return res.status(400).json({ error: 'Total copies must be a positive whole number.' });
  }

  const { rows: existingRows } = await pool.query(
    'SELECT total_copies, available_copies FROM lms.books WHERE id = $1',
    [req.params.id]
  );
  if (!existingRows.length) {
    return res.status(404).json({ error: 'Book not found.' });
  }

  const onLoan = existingRows[0].total_copies - existingRows[0].available_copies;
  if (newTotal < onLoan) {
    return res.status(400).json({ error: `Cannot set total copies below ${onLoan} (currently on loan).` });
  }
  const newAvailable = newTotal - onLoan;

  try {
    await pool.query(
      `UPDATE lms.books
       SET book_code = $1, isbn = $2, title = $3, author = $4, publisher = $5,
           publication_year = $6, category = $7, total_copies = $8, available_copies = $9
       WHERE id = $10`,
      [
        code,
        String(isbn || '').trim(),
        bookTitle,
        bookAuthor,
        bookPublisher,
        publication_year ? Number(publication_year) : null,
        bookCategory,
        newTotal,
        newAvailable,
        req.params.id
      ]
    );
    res.json({ message: 'Book updated successfully.' });
  } catch (err) {
    if (err.code === '23505') {
      return res.status(409).json({ error: `Book ID "${code}" already exists.` });
    }
    throw err;
  }
}));

// FR-06: Deactivate book record while preserving transaction history
router.patch('/:id/deactivate', asyncHandler(async (req, res) => {
  const { rows: activeLoans } = await pool.query(
    "SELECT COUNT(*)::int AS cnt FROM lms.loans WHERE book_id = $1 AND status = 'Active'",
    [req.params.id]
  );
  if (activeLoans[0].cnt > 0) {
    return res.status(400).json({ error: 'Cannot deactivate a book that currently has active loans.' });
  }
  await pool.query("UPDATE lms.books SET status = 'Deactivated' WHERE id = $1", [req.params.id]);
  res.json({ message: 'Book deactivated successfully.' });
}));

// FR-06: Delete book only if it has zero historical loan records
router.delete('/:id', asyncHandler(async (req, res) => {
  const { rows: history } = await pool.query(
    'SELECT COUNT(*)::int AS cnt FROM lms.loans WHERE book_id = $1',
    [req.params.id]
  );
  if (history[0].cnt > 0) {
    return res.status(400).json({
      error: 'Book has loan history and cannot be deleted. Use Deactivate instead to preserve history.'
    });
  }
  await pool.query('DELETE FROM lms.books WHERE id = $1', [req.params.id]);
  res.json({ message: 'Book deleted successfully.' });
}));

module.exports = router;
