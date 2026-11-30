const express = require('express');
const { pool, verifyPassword } = require('../db');
const { createSession, requireAuth, asyncHandler } = require('../middleware/auth');

const router = express.Router();

// FR-01 & FR-03: Sign in with valid credentials; reject invalid with non-revealing message
router.post('/login', asyncHandler(async (req, res) => {
  const username = String(req.body?.username || '').trim();
  const password = String(req.body?.password || '');

  if (!username || !password) {
    return res.status(400).json({ error: 'Username and password are required.' });
  }

  const { rows } = await pool.query(
    'SELECT id, username, password_hash, full_name, role, status FROM lms.users WHERE username = $1',
    [username]
  );

  const user = rows[0];
  if (!user || user.status !== 'Active' || !verifyPassword(password, user.password_hash)) {
    return res.status(401).json({ error: 'Invalid username or password.' });
  }

  const token = createSession(user);
  res.json({
    token,
    user: {
      id: user.id,
      username: user.username,
      fullName: user.full_name,
      role: user.role
    }
  });
}));

// FR-02: Log out (client discards JWT)
router.post('/logout', requireAuth, (_req, res) => {
  res.json({ message: 'Signed out successfully.' });
});

// Current authenticated user profile
router.get('/me', requireAuth, (req, res) => {
  res.json({ user: req.user });
});

module.exports = router;
