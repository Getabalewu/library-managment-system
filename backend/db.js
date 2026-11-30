const crypto = require('crypto');
const { Pool, types } = require('pg');
require('dotenv').config();

// Return DATE columns (OID 1082) as plain YYYY-MM-DD strings without timezone shift
types.setTypeParser(1082, (val) => val);

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_URL?.includes('localhost') ? false : { rejectUnauthorized: false }
});

/**
 * Hash a plaintext password with a random 16-byte salt using scrypt (NFR-02).
 */
function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

/**
 * Verify a plaintext password against a stored salt:hash string.
 */
function verifyPassword(password, stored) {
  const [salt, key] = String(stored || '').split(':');
  if (!salt || !key) return false;
  const keyBuf = Buffer.from(key, 'hex');
  const derived = crypto.scryptSync(password, salt, 64);
  if (keyBuf.length !== derived.length) return false;
  return crypto.timingSafeEqual(keyBuf, derived);
}

/**
 * Ensure dedicated `lms` schema and SRS PostgreSQL tables exist, and seed default accounts.
 */
async function initDatabase() {
  await pool.query('CREATE SCHEMA IF NOT EXISTS lms');

  await pool.query(`
    CREATE TABLE IF NOT EXISTS lms.users (
      id SERIAL PRIMARY KEY,
      username VARCHAR(60) NOT NULL UNIQUE,
      password_hash VARCHAR(255) NOT NULL,
      full_name VARCHAR(120) NOT NULL,
      role VARCHAR(20) NOT NULL DEFAULT 'Librarian' CHECK (role IN ('Administrator', 'Librarian')),
      status VARCHAR(20) NOT NULL DEFAULT 'Active' CHECK (status IN ('Active', 'Inactive')),
      created_at TIMESTAMPTZ DEFAULT NOW()
    )
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS lms.books (
      id SERIAL PRIMARY KEY,
      book_code VARCHAR(50) NOT NULL UNIQUE,
      isbn VARCHAR(30) DEFAULT '',
      title VARCHAR(200) NOT NULL,
      author VARCHAR(150) NOT NULL,
      publisher VARCHAR(150) NOT NULL,
      publication_year INT DEFAULT NULL,
      category VARCHAR(100) NOT NULL,
      total_copies INT NOT NULL DEFAULT 1,
      available_copies INT NOT NULL DEFAULT 1,
      status VARCHAR(20) NOT NULL DEFAULT 'Active' CHECK (status IN ('Active', 'Deactivated')),
      created_at TIMESTAMPTZ DEFAULT NOW()
    )
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS lms.members (
      id SERIAL PRIMARY KEY,
      member_code VARCHAR(50) NOT NULL UNIQUE,
      full_name VARCHAR(150) NOT NULL,
      email VARCHAR(150) DEFAULT '',
      phone VARCHAR(40) NOT NULL,
      address VARCHAR(200) DEFAULT '',
      registration_date DATE NOT NULL,
      status VARCHAR(20) NOT NULL DEFAULT 'Active' CHECK (status IN ('Active', 'Inactive')),
      created_at TIMESTAMPTZ DEFAULT NOW()
    )
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS lms.loans (
      id SERIAL PRIMARY KEY,
      member_id INT NOT NULL REFERENCES lms.members(id),
      book_id INT NOT NULL REFERENCES lms.books(id),
      issue_date DATE NOT NULL,
      due_date DATE NOT NULL,
      return_date DATE DEFAULT NULL,
      status VARCHAR(20) NOT NULL DEFAULT 'Active' CHECK (status IN ('Active', 'Returned')),
      processed_by INT DEFAULT NULL REFERENCES lms.users(id),
      created_at TIMESTAMPTZ DEFAULT NOW()
    )
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS lms.backups (
      id SERIAL PRIMARY KEY,
      filename VARCHAR(255) NOT NULL,
      created_by VARCHAR(60) NOT NULL,
      result VARCHAR(100) NOT NULL,
      backup_data TEXT,
      created_at TIMESTAMPTZ DEFAULT NOW()
    )
  `);
  await pool.query('ALTER TABLE lms.backups ADD COLUMN IF NOT EXISTS backup_data TEXT');

  const { rows } = await pool.query('SELECT COUNT(*)::int AS cnt FROM lms.users');
  if (rows[0].cnt === 0) {
    await pool.query(
      `INSERT INTO lms.users (username, password_hash, full_name, role, status)
       VALUES ($1, $2, $3, $4, $5), ($6, $7, $8, $9, $10)`,
      [
        'admin',
        hashPassword('admin123'),
        'System Administrator',
        'Administrator',
        'Active',
        'librarian',
        hashPassword('lib123'),
        'DBU Librarian',
        'Librarian',
        'Active'
      ]
    );
  }
}

module.exports = { pool, initDatabase, hashPassword, verifyPassword };
