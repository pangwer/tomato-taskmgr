/**
 * Database Module using sql.js (Pure JavaScript SQLite)
 * No native compilation required!
 */
import initSqlJs from 'sql.js';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import { mkdirSync, existsSync, readFileSync, writeFileSync } from 'fs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// Ensure data directory exists
const dataDir = join(__dirname, '..', 'data');
if (!existsSync(dataDir)) {
  mkdirSync(dataDir, { recursive: true });
}

const DB_PATH = join(dataDir, 'tomato.sqlite');
let db = null;
let SQL = null;

// Save database to disk periodically and on shutdown
function saveDatabase() {
  if (db) {
    const data = db.export();
    const buffer = Buffer.from(data);
    writeFileSync(DB_PATH, buffer);
  }
}

// Auto-save every 30 seconds
let saveInterval = null;

export async function initDatabase() {
  // Initialize SQL.js
  SQL = await initSqlJs();

  // Load existing database or create new one
  if (existsSync(DB_PATH)) {
    try {
      const fileBuffer = readFileSync(DB_PATH);
      db = new SQL.Database(fileBuffer);
      console.log('Database loaded from file');
    } catch (e) {
      console.log('Error loading database, creating new one:', e.message);
      db = new SQL.Database();
    }
  } else {
    db = new SQL.Database();
    console.log('New database created');
  }

  // Create tables
  db.run(`
    CREATE TABLE IF NOT EXISTS tasks (
      id TEXT PRIMARY KEY,
      device_id TEXT NOT NULL,
      name TEXT NOT NULL,
      priority INTEGER DEFAULT 3,
      type TEXT DEFAULT '其他',
      plan_date TEXT NOT NULL,
      estimate INTEGER DEFAULT 0,
      start_time TEXT,
      end_time TEXT,
      abandoned INTEGER DEFAULT 0,
      note TEXT DEFAULT '',
      recurring INTEGER DEFAULT 0,
      repeat_frequency TEXT DEFAULT '',
      repeat_days TEXT DEFAULT '[]',
      cycle_end_date TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )
  `);

  db.run(`
    CREATE TABLE IF NOT EXISTS tomato_records (
      id INTEGER PRIMARY KEY,
      device_id TEXT NOT NULL,
      date TEXT NOT NULL,
      type TEXT NOT NULL,
      count INTEGER NOT NULL,
      reason TEXT DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )
  `);

  db.run(`
    CREATE TABLE IF NOT EXISTS app_settings (
      device_id TEXT PRIMARY KEY,
      data TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )
  `);

  db.run(`
    CREATE TABLE IF NOT EXISTS pomodoro_settings (
      device_id TEXT PRIMARY KEY,
      work_duration INTEGER DEFAULT 25,
      short_break INTEGER DEFAULT 5,
      pomodoro_count INTEGER DEFAULT 4,
      long_break INTEGER DEFAULT 15,
      auto_break INTEGER DEFAULT 0,
      updated_at TEXT NOT NULL
    )
  `);

  db.run(`
    CREATE TABLE IF NOT EXISTS achievements (
      id TEXT PRIMARY KEY,
      device_id TEXT NOT NULL,
      date TEXT NOT NULL,
      items TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )
  `);

  db.run(`
    CREATE TABLE IF NOT EXISTS weekly_reviews (
      id TEXT PRIMARY KEY,
      device_id TEXT NOT NULL,
      week_key TEXT NOT NULL,
      highlights TEXT DEFAULT '',
      next_week TEXT DEFAULT '',
      updated_at TEXT NOT NULL
    )
  `);

  // Create indexes
  try {
    db.run('CREATE INDEX IF NOT EXISTS idx_tasks_device_id ON tasks(device_id)');
    db.run('CREATE INDEX IF NOT EXISTS idx_tasks_plan_date ON tasks(plan_date)');
    db.run('CREATE INDEX IF NOT EXISTS idx_tomato_device_id ON tomato_records(device_id)');
    db.run('CREATE INDEX IF NOT EXISTS idx_tomato_date ON tomato_records(date)');
  } catch (e) {
    // Indexes might already exist
  }

  // Initial save
  saveDatabase();

  // Auto-save every 30 seconds
  saveInterval = setInterval(saveDatabase, 30000);

  // Graceful shutdown
  process.on('SIGINT', () => {
    saveDatabase();
    process.exit(0);
  });
  process.on('SIGTERM', () => {
    saveDatabase();
    process.exit(0);
  });

  console.log('Database initialized successfully');
  return db;
}

export function getDb() {
  if (!db) {
    throw new Error('Database not initialized. Call initDatabase() first.');
  }
  return db;
}

// Helper to run queries and get results as objects
export function queryAll(sql, params = []) {
  const stmt = db.prepare(sql);
  stmt.bind(params);
  const results = [];
  while (stmt.step()) {
    results.push(stmt.getAsObject());
  }
  stmt.free();
  return results;
}

// Helper to run query and get single result
export function queryOne(sql, params = []) {
  const results = queryAll(sql, params);
  return results.length > 0 ? results[0] : null;
}

// Helper to run insert/update/delete
export function run(sql, params = []) {
  db.run(sql, params);
  saveDatabase(); // Save after write operations
  return { changes: db.getRowsModified() };
}

export function closeDatabase() {
  if (saveInterval) {
    clearInterval(saveInterval);
  }
  if (db) {
    saveDatabase();
    db.close();
    db = null;
  }
}
