const path = require('path');
const express = require('express');
const cors = require('cors');
require('dotenv').config();

const { pool, initDatabase } = require('./db');
const authRoutes = require('./routes/auth');
const booksRoutes = require('./routes/books');
const membersRoutes = require('./routes/members');
const loansRoutes = require('./routes/loans');
const reportsRoutes = require('./routes/reports');
const usersRoutes = require('./routes/users');
const backupsRoutes = require('./routes/backups');

const app = express();
const PORT = Number(process.env.PORT) || 5000;

app.set('trust proxy', 1);
app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, '..', 'frontend')));

// Health check
app.get('/api/health', async (_req, res) => {
  try {
    await pool.query('SELECT 1');
    res.json({ ok: true, database: 'connected' });
  } catch (err) {
    res.status(503).json({ ok: false, database: 'disconnected', error: err.message });
  }
});

// SRS API Routes
app.use('/api/auth', authRoutes);
app.use('/api/books', booksRoutes);
app.use('/api/members', membersRoutes);
app.use('/api/loans', loansRoutes);
app.use('/api/reports', reportsRoutes);
app.use('/api/users', usersRoutes);
app.use('/api/backups', backupsRoutes);

// Serve frontend index.html for non-API routes
app.get(/^(?!\/api).*/, (_req, res) => {
  res.sendFile(path.join(__dirname, '..', 'frontend', 'index.html'));
});

// Global error handler
app.use((err, _req, res, _next) => {
  console.error(err);
  res.status(500).json({ error: err.message || 'Internal server error' });
});

async function start() {
  try {
    await initDatabase();
    console.log('MySQL schema verified/initialized.');
  } catch (err) {
    console.warn('Warning: Could not initialize MySQL on startup:', err.message);
  }

  app.listen(PORT, () => {
    console.log(`DBU Library Management System running at http://localhost:${PORT}`);
  });
}

start();
