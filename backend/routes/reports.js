const express = require('express');
const { pool } = require('../db');
const { requireAuth, asyncHandler } = require('../middleware/auth');

const router = express.Router();
router.use(requireAuth);

// FR-17 & FR-18: Generate summary reports & totals from stored records
router.get('/summary', asyncHandler(async (_req, res) => {
  const { rows: [bookStats] } = await pool.query(`
    SELECT
      COUNT(*)::int AS total_titles,
      COALESCE(SUM(total_copies), 0)::int AS total_copies,
      COALESCE(SUM(available_copies), 0)::int AS available_copies,
      COALESCE(SUM(total_copies - available_copies), 0)::int AS copies_on_loan
    FROM lms.books
    WHERE status = 'Active'
  `);

  const { rows: [memberStats] } = await pool.query(`
    SELECT
      COUNT(*)::int AS total_members,
      COUNT(*) FILTER (WHERE status = 'Active')::int AS active_members,
      COUNT(*) FILTER (WHERE status = 'Inactive')::int AS inactive_members
    FROM lms.members
  `);

  const { rows: [loanStats] } = await pool.query(`
    SELECT
      COUNT(*) FILTER (WHERE status = 'Active')::int AS active_loans,
      COUNT(*) FILTER (WHERE status = 'Active' AND due_date < CURRENT_DATE)::int AS overdue_loans,
      COUNT(*) FILTER (WHERE status = 'Returned')::int AS returned_loans
    FROM lms.loans
  `);

  const { rows: overdueList } = await pool.query(`
    SELECT l.id, m.member_code, m.full_name AS member_name, b.book_code, b.title AS book_title,
           l.issue_date, l.due_date, (CURRENT_DATE - l.due_date)::int AS days_overdue
    FROM lms.loans l
    JOIN lms.members m ON l.member_id = m.id
    JOIN lms.books b ON l.book_id = b.id
    WHERE l.status = 'Active' AND l.due_date < CURRENT_DATE
    ORDER BY l.due_date ASC
  `);

  res.json({
    books: bookStats,
    members: memberStats,
    loans: loanStats,
    overdueList
  });
}));

module.exports = router;
