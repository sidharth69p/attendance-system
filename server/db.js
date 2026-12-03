'use strict';
const { DatabaseSync } = require('node:sqlite');
const fs = require('fs'), path = require('path'), crypto = require('crypto'), bcrypt = require('bcryptjs');
const dir = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
fs.mkdirSync(dir, { recursive: true });
const db = new DatabaseSync(path.join(dir, 'attendance.db'));
db.exec(`PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL;
CREATE TABLE IF NOT EXISTS students(id TEXT PRIMARY KEY, roll TEXT UNIQUE NOT NULL, name TEXT NOT NULL, email TEXT NOT NULL, course TEXT NOT NULL, phone TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY, username TEXT UNIQUE NOT NULL, hash TEXT NOT NULL, role TEXT NOT NULL, student_id TEXT REFERENCES students(id) ON DELETE CASCADE);
CREATE TABLE IF NOT EXISTS subjects(id TEXT PRIMARY KEY, code TEXT UNIQUE NOT NULL, name TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS attendance(id TEXT PRIMARY KEY, studentId TEXT NOT NULL REFERENCES students(id) ON DELETE CASCADE, subjectId TEXT NOT NULL REFERENCES subjects(id) ON DELETE CASCADE, date TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('Present','Absent')), UNIQUE(studentId, subjectId, date));
CREATE TABLE IF NOT EXISTS leaves(id TEXT PRIMARY KEY, studentId TEXT NOT NULL REFERENCES students(id) ON DELETE CASCADE, "from" TEXT NOT NULL, "to" TEXT NOT NULL, reason TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'Pending', remarks TEXT NOT NULL DEFAULT '', applied TEXT NOT NULL);`);

const uid = (p) => p + crypto.randomUUID().slice(0, 12);
function tx(fn) { db.exec('BEGIN'); try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; } }

function secret() {
  if (process.env.JWT_SECRET) return process.env.JWT_SECRET;
  const f = path.join(dir, 'secret.txt');
  if (!fs.existsSync(f)) fs.writeFileSync(f, crypto.randomBytes(48).toString('hex'));
  return fs.readFileSync(f, 'utf8').trim();
}

function seedIfEmpty() {
  if (db.prepare('SELECT COUNT(*) c FROM users').get().c > 0) return;
  const ago = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return d.toISOString().slice(0, 10); };
  const names = ['Aarav Sharma', 'Diya Patel', 'Rohan Verma', 'Ananya Singh', 'Kabir Mehta', 'Isha Gupta', 'Vihaan Rao', 'Meera Nair', 'Arjun Reddy', 'Sara Khan'];
  const subs = [['MAT101', 'Mathematics'], ['PHY101', 'Physics'], ['CSE101', 'Programming'], ['ENG101', 'English'], ['DBM101', 'Databases']];
  const sh = bcrypt.hashSync('student123', 10);
  tx(() => {
    db.prepare('INSERT INTO users VALUES(?,?,?,?,?)').run(uid('u'), 'admin', bcrypt.hashSync('admin123', 10), 'admin', null);
    names.forEach((n, i) => {
      const id = 's' + (i + 1), roll = 'CS' + (101 + i);
      db.prepare('INSERT INTO students VALUES(?,?,?,?,?,?)').run(id, roll, n, n.split(' ')[0].toLowerCase() + '@college.edu', 'B.Tech CSE', '98765432' + (10 + i));
      db.prepare('INSERT INTO users VALUES(?,?,?,?,?)').run(uid('u'), roll.toLowerCase(), sh, 'student', id);
      if (i === 0) db.prepare('INSERT INTO users VALUES(?,?,?,?,?)').run(uid('u'), 'student', sh, 'student', id);
    });
    subs.forEach((x, k) => db.prepare('INSERT INTO subjects VALUES(?,?,?)').run('j' + (k + 1), x[0], x[1]));
    const ins = db.prepare('INSERT INTO attendance VALUES(?,?,?,?,?)');
    names.forEach((n, i) => subs.forEach((x, k) => { for (let d = 1; d <= 10; d++) ins.run(uid('a'), 's' + (i + 1), 'j' + (k + 1), ago(d), ((i * 7 + k * 3 + d * 5) % 10) < (i % 3 === 2 ? 6 : 9) ? 'Present' : 'Absent'); }));
    const L = db.prepare('INSERT INTO leaves VALUES(?,?,?,?,?,?,?,?)');
    [['s1', 3, 2, 'Medical appointment and recovery', 'Pending', '', 4], ['s1', 20, 19, 'Family wedding in another city', 'Approved', 'Approved. Submit notes.', 22],
     ['s2', 9, 8, 'Attending a hackathon', 'Rejected', 'Mid-term week, not allowed', 10], ['s3', 5, 4, 'High fever, doctor advised rest', 'Pending', '', 6],
     ['s4', 15, 14, 'Sibling graduation ceremony', 'Approved', 'Enjoy', 16]].forEach((l) => L.run(uid('l'), l[0], ago(l[1]), ago(l[2]), l[3], l[4], l[5], ago(l[6])));
  });
  console.log('Database created with sample data.');
}
module.exports = { db, uid, tx, secret, seedIfEmpty };
