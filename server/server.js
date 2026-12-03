'use strict';
const express = require('express'), jwt = require('jsonwebtoken'), bcrypt = require('bcryptjs'), path = require('path'), os = require('os');
const { db, uid, tx, secret, seedIfEmpty } = require('./db');
seedIfEmpty();
const SECRET = secret();
const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '100kb' }));
app.use((req, res, next) => { res.setHeader('X-Content-Type-Options', 'nosniff'); res.setHeader('X-Frame-Options', 'DENY'); next(); });
let version = Date.now(); // bumps on every successful change, clients poll it
app.use((req, res, next) => { if (req.method !== 'GET') res.on('finish', () => { if (res.statusCode < 400) version++; }); next(); });
const wrap = (fn) => (req, res, next) => { try { fn(req, res, next); } catch (e) { next(e); } };
const bad = (res, msg, code = 400) => res.status(code).json({ error: msg });
const all = (sql, ...p) => db.prepare(sql).all(...p);
const one = (sql, ...p) => db.prepare(sql).get(...p);
const today = () => new Date().toISOString().slice(0, 10);

/* login rate limit: 10 attempts / minute / IP */
const tries = new Map();
const limited = (ip) => { const now = Date.now(), a = (tries.get(ip) || []).filter((t) => now - t < 60000); a.push(now); tries.set(ip, a); return a.length > 10; };

app.post('/api/login', wrap((req, res) => {
  if (limited(req.ip)) return bad(res, 'Too many attempts. Try again in a minute.', 429);
  const { username, password } = req.body || {};
  if (typeof username !== 'string' || typeof password !== 'string' || !username.trim() || !password) return bad(res, 'Enter username and password.');
  const u = one('SELECT * FROM users WHERE username=?', username.trim().toLowerCase());
  if (!u || !bcrypt.compareSync(password, u.hash)) return bad(res, 'Invalid username or password.', 401);
  const user = { id: u.id, username: u.username, role: u.role, studentId: u.student_id };
  res.json({ token: jwt.sign(user, SECRET, { expiresIn: '8h' }), user });
}));

app.get('/api/config', (req, res) => res.json({ codeRequired: !!process.env.SIGNUP_CODE }));
app.post('/api/signup', wrap((req, res) => {
  if (limited(req.ip)) return bad(res, 'Too many attempts. Try again in a minute.', 429);
  if (process.env.SIGNUP_CODE && String((req.body || {}).code || '') !== process.env.SIGNUP_CODE) return bad(res, 'Invalid sign-up code. Ask your faculty for it.', 403);
  const [err, d, pw] = checkStudent(req.body || {}, true); if (err) return bad(res, err);
  if (one('SELECT 1 x FROM students WHERE lower(roll)=lower(?)', d.roll) || one('SELECT 1 x FROM users WHERE username=?', d.roll.toLowerCase())) return bad(res, 'That roll number is already registered. Try signing in.', 409);
  const sid = uid('s'), id = uid('u');
  tx(() => {
    db.prepare('INSERT INTO students VALUES(?,?,?,?,?,?)').run(sid, d.roll, d.name, d.email, d.course, d.phone);
    db.prepare('INSERT INTO users VALUES(?,?,?,?,?)').run(id, d.roll.toLowerCase(), bcrypt.hashSync(pw, 10), 'student', sid);
  });
  const user = { id, username: d.roll.toLowerCase(), role: 'student', studentId: sid };
  res.json({ token: jwt.sign(user, SECRET, { expiresIn: '8h' }), user });
}));

app.use('/api', (req, res, next) => {
  try {
    const p = jwt.verify((req.headers.authorization || '').replace('Bearer ', ''), SECRET);
    if (!one('SELECT id FROM users WHERE id=?', p.id)) return bad(res, 'Session expired.', 401);
    req.user = { id: p.id, username: p.username, role: p.role, studentId: p.studentId };
    next();
  } catch (e) { bad(res, 'Please log in again.', 401); }
});
const admin = (req, res, next) => (req.user.role === 'admin' ? next() : bad(res, 'Admin access required.', 403));
const student = (req, res, next) => (req.user.role === 'student' && req.user.studentId ? next() : bad(res, 'Student access required.', 403));

app.get('/api/me', (req, res) => res.json(req.user));
app.get('/api/version', (req, res) => res.json({ v: version }));
app.get('/api/data', wrap((req, res) => {
  if (req.user.role === 'admin') return res.json({ students: all('SELECT * FROM students ORDER BY roll'), subjects: all('SELECT * FROM subjects ORDER BY code'), attendance: all('SELECT * FROM attendance'), leaves: all('SELECT * FROM leaves') });
  const sid = req.user.studentId;
  res.json({ students: all('SELECT * FROM students WHERE id=?', sid), subjects: all('SELECT * FROM subjects ORDER BY code'), attendance: all('SELECT * FROM attendance WHERE studentId=?', sid), leaves: all('SELECT * FROM leaves WHERE studentId=?', sid) });
}));

/* students */
function checkStudent(b, needPw) {
  const d = {};
  for (const k of ['roll', 'name', 'email', 'course', 'phone']) d[k] = String(b[k] ?? '').trim();
  if (Object.values(d).some((v) => !v)) return ['All fields are required.'];
  if (!/^[A-Za-z .'-]{2,}$/.test(d.name)) return ['Name must contain letters only.'];
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(d.email)) return ['Enter a valid email address.'];
  if (!/^\d{10}$/.test(d.phone)) return ['Phone must be exactly 10 digits.'];
  const pw = String(b.password || '');
  if ((needPw || pw) && pw.length < 6) return ['Password must be at least 6 characters.'];
  return [null, d, pw];
}
app.post('/api/students', admin, wrap((req, res) => {
  const [err, d, pw] = checkStudent(req.body || {}, true); if (err) return bad(res, err);
  if (one('SELECT 1 x FROM students WHERE lower(roll)=lower(?)', d.roll) || one('SELECT 1 x FROM users WHERE username=?', d.roll.toLowerCase())) return bad(res, 'Roll number already exists.', 409);
  const id = uid('s');
  tx(() => {
    db.prepare('INSERT INTO students VALUES(?,?,?,?,?,?)').run(id, d.roll, d.name, d.email, d.course, d.phone);
    db.prepare('INSERT INTO users VALUES(?,?,?,?,?)').run(uid('u'), d.roll.toLowerCase(), bcrypt.hashSync(pw, 10), 'student', id);
  });
  res.json({ id });
}));
app.put('/api/students/:id', admin, wrap((req, res) => {
  const s = one('SELECT * FROM students WHERE id=?', req.params.id); if (!s) return bad(res, 'Student not found.', 404);
  const [err, d, pw] = checkStudent(req.body || {}, false); if (err) return bad(res, err);
  if (one('SELECT 1 x FROM students WHERE lower(roll)=lower(?) AND id<>?', d.roll, s.id)) return bad(res, 'Roll number already exists.', 409);
  tx(() => {
    db.prepare('UPDATE students SET roll=?,name=?,email=?,course=?,phone=? WHERE id=?').run(d.roll, d.name, d.email, d.course, d.phone, s.id);
    if (d.roll.toLowerCase() !== s.roll.toLowerCase()) db.prepare('UPDATE users SET username=? WHERE username=? AND student_id=?').run(d.roll.toLowerCase(), s.roll.toLowerCase(), s.id);
    if (pw) db.prepare('UPDATE users SET hash=? WHERE student_id=?').run(bcrypt.hashSync(pw, 10), s.id);
  });
  res.json({ ok: true });
}));
app.delete('/api/students/:id', admin, wrap((req, res) => {
  if (!one('SELECT 1 x FROM students WHERE id=?', req.params.id)) return bad(res, 'Student not found.', 404);
  db.prepare('DELETE FROM students WHERE id=?').run(req.params.id); res.json({ ok: true });
}));

/* subjects */
function checkSubject(b) { const code = String(b.code || '').trim(), name = String(b.name || '').trim(); return code && name ? [null, code, name] : ['Code and name are required.']; }
app.post('/api/subjects', admin, wrap((req, res) => {
  const [err, code, name] = checkSubject(req.body || {}); if (err) return bad(res, err);
  if (one('SELECT 1 x FROM subjects WHERE lower(code)=lower(?)', code)) return bad(res, 'Subject code already exists.', 409);
  const id = uid('j'); db.prepare('INSERT INTO subjects VALUES(?,?,?)').run(id, code, name); res.json({ id });
}));
app.put('/api/subjects/:id', admin, wrap((req, res) => {
  const [err, code, name] = checkSubject(req.body || {}); if (err) return bad(res, err);
  if (!one('SELECT 1 x FROM subjects WHERE id=?', req.params.id)) return bad(res, 'Subject not found.', 404);
  if (one('SELECT 1 x FROM subjects WHERE lower(code)=lower(?) AND id<>?', code, req.params.id)) return bad(res, 'Subject code already exists.', 409);
  db.prepare('UPDATE subjects SET code=?,name=? WHERE id=?').run(code, name, req.params.id); res.json({ ok: true });
}));
app.delete('/api/subjects/:id', admin, wrap((req, res) => { db.prepare('DELETE FROM subjects WHERE id=?').run(req.params.id); res.json({ ok: true }); }));

/* attendance */
app.post('/api/attendance/bulk', admin, wrap((req, res) => {
  const { subjectId, date, records } = req.body || {};
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date || '')) return bad(res, 'Invalid date.');
  if (date > today()) return bad(res, 'Date cannot be in the future.');
  if (!one('SELECT 1 x FROM subjects WHERE id=?', subjectId)) return bad(res, 'Subject not found.', 404);
  if (!Array.isArray(records) || !records.length) return bad(res, 'No records to save.');
  for (const r of records) if (!['Present', 'Absent'].includes(r.status) || !one('SELECT 1 x FROM students WHERE id=?', r.studentId)) return bad(res, 'Invalid attendance record.');
  const ins = db.prepare('INSERT INTO attendance VALUES(?,?,?,?,?) ON CONFLICT(studentId,subjectId,date) DO UPDATE SET status=excluded.status');
  tx(() => records.forEach((r) => ins.run(uid('a'), r.studentId, subjectId, date, r.status)));
  res.json({ saved: records.length });
}));

/* leaves */
app.post('/api/leaves', student, wrap((req, res) => {
  const { from, to, reason } = req.body || {}, re = /^\d{4}-\d{2}-\d{2}$/;
  if (!re.test(from || '') || !re.test(to || '')) return bad(res, 'Both dates are required.');
  if (from > to) return bad(res, '"From" date cannot be after "To" date.');
  if (String(reason || '').trim().length < 10) return bad(res, 'Reason must be at least 10 characters.');
  const id = uid('l');
  db.prepare('INSERT INTO leaves VALUES(?,?,?,?,?,?,?,?)').run(id, req.user.studentId, from, to, String(reason).trim().slice(0, 500), 'Pending', '', today());
  res.json({ id });
}));
app.patch('/api/leaves/:id', admin, wrap((req, res) => {
  const l = one('SELECT * FROM leaves WHERE id=?', req.params.id); if (!l) return bad(res, 'Application not found.', 404);
  if (l.status !== 'Pending') return bad(res, 'This application was already decided.', 409);
  const { status } = req.body || {}, remarks = String((req.body || {}).remarks || '').trim().slice(0, 300);
  if (!['Approved', 'Rejected'].includes(status)) return bad(res, 'Invalid decision.');
  if (status === 'Rejected' && !remarks) return bad(res, 'Please enter a reason for rejection.');
  db.prepare('UPDATE leaves SET status=?, remarks=? WHERE id=?').run(status, remarks, l.id); res.json({ ok: true });
}));
app.delete('/api/leaves/:id', student, wrap((req, res) => {
  const l = one('SELECT * FROM leaves WHERE id=? AND studentId=?', req.params.id, req.user.studentId);
  if (!l) return bad(res, 'Application not found.', 404);
  if (l.status !== 'Pending') return bad(res, 'Only pending applications can be cancelled.', 409);
  db.prepare('DELETE FROM leaves WHERE id=?').run(l.id); res.json({ ok: true });
}));

app.post('/api/password', wrap((req, res) => {
  const { oldPassword, newPassword } = req.body || {}, u = one('SELECT * FROM users WHERE id=?', req.user.id);
  if (!bcrypt.compareSync(String(oldPassword || ''), u.hash)) return bad(res, 'Current password is incorrect.', 403);
  if (String(newPassword || '').length < 6) return bad(res, 'New password must be at least 6 characters.');
  db.prepare('UPDATE users SET hash=? WHERE id=?').run(bcrypt.hashSync(String(newPassword), 10), u.id); res.json({ ok: true });
}));

app.use('/api', (req, res) => bad(res, 'Not found.', 404));
app.use(express.static(path.join(__dirname, 'public')));
app.use((err, req, res, next) => { console.error(err); if (/UNIQUE/.test(String(err.message))) return bad(res, 'That value already exists.', 409); bad(res, 'Server error.', 500); });

const PORT = process.env.PORT || 3000;
app.listen(PORT, '0.0.0.0', () => {
  console.log(`Server running. On this PC: http://localhost:${PORT}`);
  Object.values(os.networkInterfaces()).flat().filter((i) => i.family === 'IPv4' && !i.internal).forEach((i) => console.log(`From other devices on your network: http://${i.address}:${PORT}`));
});
