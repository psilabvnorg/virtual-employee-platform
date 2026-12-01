'use strict';
const path = require('node:path');
const fs = require('node:fs');
const { DatabaseSync } = require('node:sqlite');
const seedTemplates = require('./seed');

const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(__dirname, '..', 'data'));
const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const db = new DatabaseSync(path.join(DATA_DIR, 'app.db'));
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  name TEXT NOT NULL DEFAULT '',
  company_name TEXT NOT NULL DEFAULT '',
  company_address TEXT NOT NULL DEFAULT '',
  tax_code TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  rep_name TEXT NOT NULL DEFAULT '',
  rep_title TEXT NOT NULL DEFAULT '',
  departments TEXT NOT NULL,
  categories TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS signatures (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('signature','seal')),
  name TEXT NOT NULL,
  image TEXT NOT NULL,
  is_default INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS templates (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT '',
  department TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  content TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS partners (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  address TEXT NOT NULL DEFAULT '',
  tax_code TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  rep_name TEXT NOT NULL DEFAULT '',
  rep_title TEXT NOT NULL DEFAULT '',
  UNIQUE (user_id, name)
);
CREATE TABLE IF NOT EXISTS contracts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('electronic','scan')),
  number TEXT NOT NULL DEFAULT '',
  title TEXT NOT NULL,
  content TEXT NOT NULL DEFAULT '',
  file_path TEXT,
  file_name TEXT,
  partner_name TEXT NOT NULL DEFAULT '',
  partner_email TEXT NOT NULL DEFAULT '',
  owner_side TEXT NOT NULL DEFAULT 'A' CHECK (owner_side IN ('A','B')),
  year INTEGER NOT NULL,
  department TEXT NOT NULL,
  category TEXT NOT NULL,
  value REAL,
  sign_date TEXT,
  expiry_date TEXT,
  status TEXT NOT NULL,
  share_token TEXT UNIQUE,
  sent_at TEXT,
  notes TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_contracts_folder ON contracts (user_id, year, department, category);
CREATE INDEX IF NOT EXISTS idx_contracts_partner_email ON contracts (partner_email);
CREATE TABLE IF NOT EXISTS contract_signatures (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  contract_id INTEGER NOT NULL REFERENCES contracts(id) ON DELETE CASCADE,
  side TEXT NOT NULL CHECK (side IN ('A','B')),
  signer_name TEXT NOT NULL,
  signer_title TEXT NOT NULL DEFAULT '',
  signature_img TEXT,
  seal_img TEXT,
  signed_at TEXT NOT NULL,
  ip TEXT NOT NULL DEFAULT '',
  user_id INTEGER,
  content_hash TEXT NOT NULL,
  UNIQUE (contract_id, side)
);
CREATE TABLE IF NOT EXISTS events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  contract_id INTEGER NOT NULL REFERENCES contracts(id) ON DELETE CASCADE,
  action TEXT NOT NULL,
  actor TEXT NOT NULL DEFAULT '',
  ip TEXT NOT NULL DEFAULT '',
  at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS invoices (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  contract_id INTEGER REFERENCES contracts(id) ON DELETE SET NULL,
  number TEXT NOT NULL,
  issue_date TEXT,
  amount REAL NOT NULL DEFAULT 0,
  direction TEXT NOT NULL DEFAULT 'out' CHECK (direction IN ('out','in')),
  partner_name TEXT NOT NULL DEFAULT '',
  paid INTEGER NOT NULL DEFAULT 0,
  file_path TEXT,
  file_name TEXT,
  notes TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_invoices_contract ON invoices (contract_id);
`);

db.exec(`
CREATE TABLE IF NOT EXISTS ai_chats (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL DEFAULT '',
  template_name TEXT NOT NULL DEFAULT '',
  template_content TEXT NOT NULL DEFAULT '',
  messages TEXT NOT NULL DEFAULT '[]',
  draft TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_ai_chats_user ON ai_chats (user_id, updated_at);
`);

// Nâng cấp CSDL cũ: thêm cột còn thiếu.
function addColumn(table, column, definition) {
  const exists = db.prepare(`PRAGMA table_info(${table})`).all().some((c) => c.name === column);
  if (!exists) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
}
addColumn('users', 'ai_key', 'TEXT'); // API key Claude của người dùng, đã mã hoá (xem secret.js)
// Quy tắc lưu trữ chung với app Doc Vault (docvault-core): loại giấy tờ, type tag, tên gợi nhớ.
addColumn('contracts', 'doc_type', "TEXT NOT NULL DEFAULT 'hop_dong'"); // hop_dong | phu_luc_hop_dong
addColumn('contracts', 'type_tag', "TEXT NOT NULL DEFAULT ''"); // slug, vd. lao_dong, thue_tai_san
addColumn('contracts', 'doc_name', "TEXT NOT NULL DEFAULT ''"); // tên gợi nhớ trong tên file; trống = tên đối tác
addColumn('contracts', 'parent_id', 'INTEGER'); // phụ lục: hợp đồng gốc
addColumn('templates', 'type_tag', "TEXT NOT NULL DEFAULT ''");
addColumn('invoices', 'type_tag', "TEXT NOT NULL DEFAULT ''");
addColumn('invoices', 'doc_name', "TEXT NOT NULL DEFAULT ''");
db.exec('CREATE INDEX IF NOT EXISTS idx_contracts_parent ON contracts (parent_id)');

const cache = new Map();
function stmt(sql) {
  let s = cache.get(sql);
  if (!s) {
    s = db.prepare(sql);
    cache.set(sql, s);
  }
  return s;
}
const get = (sql, ...p) => stmt(sql).get(...p);
const all = (sql, ...p) => stmt(sql).all(...p);
const run = (sql, ...p) => stmt(sql).run(...p);

function transaction(fn) {
  db.exec('BEGIN');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

// Mẫu hệ thống (user_id NULL): nạp những mẫu còn thiếu theo tên, nên mẫu mới thêm vào seed.js
// cũng xuất hiện với CSDL đã có sẵn. Mỗi mẫu có type tag mặc định theo loại hợp đồng.
{
  const { defaultTagFor } = require('./taxonomy');
  const now = new Date().toISOString();
  for (const t of seedTemplates) {
    const tag = t.type_tag ?? defaultTagFor(t.category);
    const existing = get('SELECT id, type_tag FROM templates WHERE user_id IS NULL AND name = ?', t.name);
    if (existing) {
      if (!existing.type_tag && tag) run('UPDATE templates SET type_tag = ? WHERE id = ?', tag, existing.id);
      continue;
    }
    run(
      'INSERT INTO templates (user_id, name, category, department, description, content, type_tag, created_at) VALUES (NULL, ?, ?, ?, ?, ?, ?, ?)',
      t.name, t.category, t.department, t.description, t.content, tag, now
    );
  }
}

const DEFAULT_DEPARTMENTS = ['Ban Giám đốc', 'Kinh doanh', 'Nhân sự', 'Kế toán', 'Hành chính', 'Pháp chế', 'Kỹ thuật - Xưởng'];
const DEFAULT_CATEGORIES = [
  'Lao động', 'Mua bán', 'Dịch vụ', 'Cho thuê xe', 'Thuê xe', 'Mua bán xe', 'Sửa chữa - bảo dưỡng xe',
  'Vận chuyển hàng hoá', 'Thuê tài sản', 'Bảo mật', 'Khác',
];

// Tài khoản còn dùng nguyên danh sách mặc định cũ (chưa tự sửa) được nâng lên danh sách mới.
// Danh sách người dùng đã tự chỉnh thì giữ nguyên.
const OLD_CATEGORIES = JSON.stringify(['Lao động', 'Mua bán', 'Dịch vụ', 'Thuê tài sản', 'Bảo mật', 'Khác']);
const OLD_DEPARTMENTS = JSON.stringify(['Ban Giám đốc', 'Kinh doanh', 'Nhân sự', 'Kế toán', 'Hành chính', 'Pháp chế']);
run('UPDATE users SET categories = ? WHERE categories = ?', JSON.stringify(DEFAULT_CATEGORIES), OLD_CATEGORIES);
run('UPDATE users SET departments = ? WHERE departments = ?', JSON.stringify(DEFAULT_DEPARTMENTS), OLD_DEPARTMENTS);

module.exports = { db, get, all, run, transaction, DATA_DIR, UPLOAD_DIR, DEFAULT_DEPARTMENTS, DEFAULT_CATEGORIES };
