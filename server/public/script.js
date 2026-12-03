'use strict';
const KEY = 'sals_db_v1';
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = (p) => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
const todayStr = () => new Date().toISOString().slice(0, 10);
const daysAgo = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return d.toISOString().slice(0, 10); };

/* ---------- Data layer (server API) ---------- */
let db = { students: [], subjects: [], attendance: [], leaves: [] };
let token = sessionStorage.getItem('sals_token');
async function api(method, url, body) {
  let r;
  try { r = await fetch('/api' + url, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: body ? JSON.stringify(body) : undefined }); }
  catch (e) { throw new Error('Cannot reach the server. Check your connection.'); }
  let d = {}; try { d = await r.json(); } catch (e) { /* no body */ }
  if (r.status === 401 && token) { token = null; sessionStorage.removeItem('sals_token'); alert('Session expired. Please log in again.'); location.reload(); }
  if (!r.ok) throw new Error(d.error || 'Request failed (' + r.status + ')');
  return d;
}
const apiErr = async (fn) => { try { await fn(); } catch (e) { return e.message; } };
async function refresh() { db = await api('GET', '/data'); }
const stu = (id) => db.students.find((s) => s.id === id);
const subj = (id) => db.subjects.find((s) => s.id === id);

/* ---------- Calculations ---------- */
function calc(studentId, subjectId) {
  const r = db.attendance.filter((a) => (!studentId || a.studentId === studentId) && (!subjectId || a.subjectId === subjectId));
  const total = r.length, present = r.filter((a) => a.status === 'Present').length;
  return { total, present, absent: total - present, pct: total === 0 ? 0 : (present / total) * 100 };
}
const fmt = (n) => n.toFixed(1) + '%';
const elig = (c) => c.total === 0 ? '<span class="badge">No data</span>' : c.pct >= 75 ? '<span class="badge b-ok">Eligible</span>' : '<span class="badge b-bad">Not Eligible</span>';
const bar = (c) => `<div class="bar"><i class="${c.pct < 75 ? 'low' : ''}" style="width:${c.pct}%"></i></div>`;
const lbadge = (s) => `<span class="badge ${s === 'Approved' ? 'b-ok' : s === 'Rejected' ? 'b-bad' : 'b-warn'}">${s}</span>`;

/* ---------- Auth / navigation ---------- */
let user = null, view = 'dashboard';
const NAV = {
  admin: [['dashboard', '📊 Dashboard'], ['students', '👥 Students'], ['subjects', '📚 Subjects'], ['attendance', '✅ Attendance'], ['leaves', '📝 Leave Requests'], ['reports', '📄 Reports'], ['ml', '🤖 ML Insights'], ['docs', '🧪 Documentation & Testing']],
  student: [['dashboard', '📊 My Dashboard'], ['leave', '📝 Leave'], ['ml', '🤖 My Risk Forecast'], ['docs', '🧪 Documentation & Testing']]
};
async function enter(u) { user = u; view = 'dashboard'; await refresh(); $('#login').hidden = true; $('#app').hidden = false; go('dashboard'); startPolling(); }
$('#loginForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const u = $('#lu').value.trim(), p = $('#lp').value;
  if (!u || !p) { $('#lerr').textContent = 'Enter both username and password.'; return; }
  try { const r = await api('POST', '/login', { username: u, password: p }); token = r.token; sessionStorage.setItem('sals_token', token); $('#lerr').textContent = ''; await enter(r.user); }
  catch (err) { $('#lerr').textContent = err.message; }
});
if (token) api('GET', '/me').then(enter).catch(() => { token = null; });
function go(v) {
  view = v;
  $('#nav').innerHTML = NAV[user.role].map((n) => `<button data-act="nav" data-id="${n[0]}" class="${n[0] === v ? 'on' : ''}">${ICON[n[0]] || ''}<span>${n[1].replace(/^\S+\s/, '')}</span></button>`).join('');
  $('#top').innerHTML = `<h2>${NAV[user.role].find((n) => n[0] === v)[1].replace(/^\S+\s/, '')}</h2><span class="muted">Signed in as <b>${esc(user.username)}</b> (${user.role === 'admin' ? 'Admin/Faculty' : 'Student'}) <button class="btn sm ghost" data-act="chpw">Change password</button></span>`;
  $('#view').innerHTML = (VIEWS[user.role][v] || (() => ''))();
  animate();
  if (v === 'attendance') loadMark();
}

/* ---------- Modal helpers ---------- */
const closeM = () => { $('#modal').classList.remove('show'); $('#modal').innerHTML = ''; };
function formModal(title, fields, submit) {
  const input = (f) => f.t === 'select'
    ? `<select name="${f.k}">${f.o.map((o) => `<option value="${esc(o[0])}" ${o[0] === f.v ? 'selected' : ''}>${esc(o[1])}</option>`).join('')}</select>`
    : f.t === 'textarea' ? `<textarea name="${f.k}" rows="3">${esc(f.v)}</textarea>`
      : `<input name="${f.k}" type="${f.t || 'text'}" value="${esc(f.v)}">`;
  $('#modal').innerHTML = `<div class="box"><h3>${title}</h3><form id="mf" novalidate>${fields.map((f) => `<label>${f.l}${input(f)}</label>`).join('')}<div class="err" id="ferr"></div><div class="row"><button class="btn">Save</button><button type="button" class="btn ghost" data-act="close">Cancel</button></div></form></div>`;
  $('#modal').classList.add('show');
  $('#mf').onsubmit = async (e) => { e.preventDefault(); const btn = e.target.querySelector('.btn'); btn.disabled = true; let err; try { err = await submit(Object.fromEntries(new FormData(e.target))); } catch (x) { err = x.message; } btn.disabled = false; if (err) $('#ferr').textContent = err; else { await refresh(); closeM(); go(view); } };
}
function infoModal(html) { $('#modal').innerHTML = `<div class="box wide">${html}<div class="row"><button class="btn ghost" data-act="close">Close</button></div></div>`; $('#modal').classList.add('show'); }

/* ---------- Shared HTML builders ---------- */
function subjectTable(sid) {
  return `<table><tr><th>Subject</th><th>Present</th><th>Absent</th><th>Total</th><th>%</th><th></th><th>Status</th></tr>${db.subjects.map((j) => { const c = calc(sid, j.id); return `<tr><td>${esc(j.name)}</td><td>${c.present}</td><td>${c.absent}</td><td>${c.total}</td><td>${fmt(c.pct)}</td><td>${bar(c)}</td><td>${elig(c)}</td></tr>`; }).join('') || '<tr><td colspan="7" class="empty">No subjects yet.</td></tr>'}</table>`;
}
function recordTable(rows) {
  return rows.length ? `<table><tr><th>Date</th><th>Student</th><th>Subject</th><th>Status</th></tr>${rows.map((a) => `<tr><td>${a.date}</td><td>${esc(stu(a.studentId)?.name)}</td><td>${esc(subj(a.subjectId)?.name)}</td><td><span class="badge ${a.status === 'Present' ? 'b-ok' : 'b-bad'}">${a.status}</span></td></tr>`).join('')}</table>` : '<div class="empty">No records found.</div>';
}
const sortedRecs = (f) => db.attendance.filter(f).sort((a, b) => b.date.localeCompare(a.date));

/* ---------- Views ---------- */
const VIEWS = { admin: {}, student: {} };
VIEWS.admin.dashboard = () => {
  const all = calc(), pend = db.leaves.filter((l) => l.status === 'Pending').length;
  const cards = [['Total students', db.students.length], ['Total subjects', db.subjects.length], ['Present records', all.present], ['Absent records', all.absent], ['Average attendance', fmt(all.pct)], ['Pending leaves', pend]];
  return `<div class="cards">${cards.map((c) => `<div class="card stat"><b>${c[1]}</b><span>${c[0]}</span></div>`).join('')}</div>
  <div class="panel"><h3>Average attendance by subject</h3><div class="chart">${db.subjects.map((j) => { const c = calc(null, j.id); return `<span>${esc(j.name)}</span>${bar(c)}<span>${fmt(c.pct)}</span>`; }).join('') || '<div class="empty">No subjects.</div>'}</div></div>`;
};
VIEWS.admin.students = () => `<div class="panel"><div class="bar-row"><label>Search<input id="q" placeholder="Name, roll or email"></label>
  <label>Eligibility<select id="ef"><option value="">All</option><option>Eligible</option><option>Not Eligible</option></select></label>
  <button class="btn" data-act="addStudent">+ Add student</button></div><div id="stuList">${stuRows()}</div></div>`;
function stuRows() {
  const q = ($('#q')?.value || '').toLowerCase(), ef = $('#ef')?.value || '';
  const rows = db.students.filter((s) => [s.name, s.roll, s.email].join(' ').toLowerCase().includes(q)).filter((s) => { const c = calc(s.id); return !ef || (c.total > 0 && (c.pct >= 75) === (ef === 'Eligible')); });
  return rows.length ? `<table><tr><th>Roll</th><th>Name</th><th>Email</th><th>Phone</th><th>Attendance</th><th>Status</th><th>Actions</th></tr>${rows.map((s) => { const c = calc(s.id); return `<tr><td>${esc(s.roll)}</td><td>${esc(s.name)}</td><td>${esc(s.email)}</td><td>${esc(s.phone)}</td><td>${fmt(c.pct)}</td><td>${elig(c)}</td><td><div class="row"><button class="btn sm ghost" data-act="viewStudent" data-id="${s.id}">View</button><button class="btn sm" data-act="editStudent" data-id="${s.id}">Edit</button><button class="btn sm danger" data-act="delStudent" data-id="${s.id}">Delete</button></div></td></tr>`; }).join('')}</table>` : '<div class="empty">No students match.</div>';
}
function studentForm(s) {
  const edit = !!s;
  formModal(edit ? 'Edit student' : 'Add student', [
    { k: 'roll', l: 'Roll number', v: s?.roll }, { k: 'name', l: 'Full name', v: s?.name }, { k: 'email', l: 'Email', v: s?.email, t: 'email' },
    { k: 'course', l: 'Course', v: s?.course }, { k: 'phone', l: 'Phone (10 digits)', v: s?.phone },
    { k: 'password', l: edit ? 'New password (leave blank to keep)' : 'Initial password (min 6). Login ID = roll number', t: 'password', v: '' }
  ], async (d) => {
    d.roll = d.roll.trim(); d.name = d.name.trim(); d.email = d.email.trim(); d.course = d.course.trim(); d.phone = d.phone.trim();
    if (!d.roll || !d.name || !d.email || !d.course || !d.phone) return 'All fields are required.';
    if (!/^[A-Za-z .'-]{2,}$/.test(d.name)) return 'Name must contain letters only (min 2).';
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(d.email)) return 'Enter a valid email address.';
    if (!/^\d{10}$/.test(d.phone)) return 'Phone must be exactly 10 digits.';
    if (db.students.some((x) => x.roll.toLowerCase() === d.roll.toLowerCase() && x.id !== s?.id)) return 'Roll number already exists.';
    const pw = d.password || '';
    if ((!edit || pw) && pw.length < 6) return 'Password must be at least 6 characters.';
    return apiErr(() => (edit ? api('PUT', '/students/' + s.id, d) : api('POST', '/students', d)));
  });
}
VIEWS.admin.subjects = () => `<div class="panel"><div class="bar-row"><button class="btn" data-act="addSubject">+ Add subject</button></div>${db.subjects.length ? `<table><tr><th>Code</th><th>Name</th><th>Avg attendance</th><th>Actions</th></tr>${db.subjects.map((j) => `<tr><td>${esc(j.code)}</td><td>${esc(j.name)}</td><td>${fmt(calc(null, j.id).pct)}</td><td><div class="row"><button class="btn sm" data-act="editSubject" data-id="${j.id}">Edit</button><button class="btn sm danger" data-act="delSubject" data-id="${j.id}">Delete</button></div></td></tr>`).join('')}</table>` : '<div class="empty">No subjects. Add one to begin.</div>'}</div>`;
function subjectForm(j) {
  formModal(j ? 'Edit subject' : 'Add subject', [{ k: 'code', l: 'Subject code', v: j?.code }, { k: 'name', l: 'Subject name', v: j?.name }], async (d) => {
    d.code = d.code.trim(); d.name = d.name.trim();
    if (!d.code || !d.name) return 'Code and name are required.';
    if (db.subjects.some((x) => x.code.toLowerCase() === d.code.toLowerCase() && x.id !== j?.id)) return 'Subject code already exists.';
    return apiErr(() => (j ? api('PUT', '/subjects/' + j.id, d) : api('POST', '/subjects', d)));
  });
}
VIEWS.admin.attendance = () => `<div class="panel"><h3>Mark attendance</h3><div class="bar-row">
  <label>Subject<select id="mSub">${db.subjects.map((j) => `<option value="${j.id}">${esc(j.name)}</option>`).join('')}</select></label>
  <label>Date<input type="date" id="mDate" value="${todayStr()}" max="${todayStr()}"></label>
  <button class="btn ghost" data-act="loadMark">Load students</button>
  <button class="btn ok" data-act="markAll" data-id="Present">All present</button><button class="btn danger" data-act="markAll" data-id="Absent">All absent</button></div>
  <div id="markList"></div><div class="err" id="merr"></div><button class="btn" data-act="saveMark">Save attendance</button></div>
  <div class="panel"><h3>Attendance records</h3><div class="bar-row"><label>Search student<input id="rq"></label>
  <label>Subject<select id="rSub"><option value="">All</option>${db.subjects.map((j) => `<option value="${j.id}">${esc(j.name)}</option>`).join('')}</select></label>
  <label>Date<input type="date" id="rDate"></label><label>Status<select id="rSt"><option value="">All</option><option>Present</option><option>Absent</option></select></label></div>
  <div id="recList">${recRows()}</div></div>`;
function recRows() {
  const q = ($('#rq')?.value || '').toLowerCase(), sj = $('#rSub')?.value || '', dt = $('#rDate')?.value || '', st = $('#rSt')?.value || '';
  return recordTable(sortedRecs((a) => (!sj || a.subjectId === sj) && (!dt || a.date === dt) && (!st || a.status === st) && (stu(a.studentId)?.name || '').toLowerCase().includes(q)).slice(0, 300));
}
function loadMark() {
  if (!$('#markList')) return;
  const sj = $('#mSub').value, dt = $('#mDate').value;
  if (!db.students.length || !sj) { $('#markList').innerHTML = '<div class="empty">Add students and subjects first.</div>'; return; }
  $('#markList').innerHTML = `<table><tr><th>Roll</th><th>Name</th><th>Present</th><th>Absent</th></tr>${db.students.map((s) => {
    const ex = db.attendance.find((a) => a.studentId === s.id && a.subjectId === sj && a.date === dt); const st = ex ? ex.status : 'Present';
    return `<tr><td>${esc(s.roll)}</td><td>${esc(s.name)}</td><td><input type="radio" name="m_${s.id}" value="Present" ${st === 'Present' ? 'checked' : ''}></td><td><input type="radio" name="m_${s.id}" value="Absent" ${st === 'Absent' ? 'checked' : ''}></td></tr>`;
  }).join('')}</table>`;
}
VIEWS.admin.leaves = () => `<div class="panel"><div class="bar-row"><label>Status<select id="lf"><option value="">All</option><option>Pending</option><option>Approved</option><option>Rejected</option></select></label></div><div id="leaveList">${leaveRows()}</div></div>`;
function leaveRows() {
  const f = $('#lf')?.value || '', rows = db.leaves.filter((l) => !f || l.status === f).sort((a, b) => b.applied.localeCompare(a.applied));
  return rows.length ? `<table><tr><th>Student</th><th>From</th><th>To</th><th>Reason</th><th>Status</th><th>Remarks</th><th>Action</th></tr>${rows.map((l) => `<tr><td>${esc(stu(l.studentId)?.name)}</td><td>${l.from}</td><td>${l.to}</td><td>${esc(l.reason)}</td><td>${lbadge(l.status)}</td><td>${esc(l.remarks)}</td><td>${l.status === 'Pending' ? `<div class="row"><button class="btn sm ok" data-act="decide" data-id="${l.id}" data-d="Approved">Approve</button><button class="btn sm danger" data-act="decide" data-id="${l.id}" data-d="Rejected">Reject</button></div>` : '—'}</td></tr>`).join('')}</table>` : '<div class="empty">No leave applications.</div>';
}
VIEWS.admin.reports = () => `<div class="panel"><div class="bar-row no-print"><label>Subject<select id="rpSub"><option value="">Overall</option>${db.subjects.map((j) => `<option value="${j.id}">${esc(j.name)}</option>`).join('')}</select></label>
  <button class="btn" data-act="csv">Export CSV</button><button class="btn ghost" data-act="print">Print</button></div><div id="repList">${repRows()}</div></div>`;
function repRows() {
  const sj = $('#rpSub')?.value || '';
  return `<h3>Attendance report — ${sj ? esc(subj(sj)?.name) : 'Overall'} (${todayStr()})</h3><table><tr><th>Roll</th><th>Name</th><th>Present</th><th>Total</th><th>%</th><th>Eligibility</th></tr>${db.students.map((s) => { const c = calc(s.id, sj || null); return `<tr><td>${esc(s.roll)}</td><td>${esc(s.name)}</td><td>${c.present}</td><td>${c.total}</td><td>${fmt(c.pct)}</td><td>${elig(c)}</td></tr>`; }).join('') || '<tr><td colspan="6" class="empty">No students.</td></tr>'}</table>`;
}
/* Student views */
const me = () => stu(user && user.studentId);
VIEWS.student.dashboard = () => {
  const s = me(); if (!s) return '<div class="panel empty">Your profile was removed by the administrator.</div>';
  const c = calc(s.id);
  return `<div class="panel"><h3>Profile</h3><p><b>${esc(s.name)}</b> — ${esc(s.roll)}<br>${esc(s.course)} · ${esc(s.email)} · ${esc(s.phone)}</p></div>
  <div class="cards"><div class="card stat"><b>${fmt(c.pct)}</b><span>Overall attendance</span></div><div class="card stat"><b>${c.present}</b><span>Present</span></div><div class="card stat"><b>${c.absent}</b><span>Absent</span></div><div class="card stat"><b>${elig(c)}</b><span>Eligibility (75% rule)</span></div></div>
  <div class="panel"><h3>Subject-wise attendance</h3>${subjectTable(s.id)}</div><div class="panel"><h3>Recent records</h3>${recordTable(sortedRecs((a) => a.studentId === s.id).slice(0, 30))}</div>`;
};
VIEWS.student.leave = () => {
  const s = me(); if (!s) return '<div class="panel empty">Profile not found.</div>';
  const mine = db.leaves.filter((l) => l.studentId === s.id).sort((a, b) => b.applied.localeCompare(a.applied));
  return `<div class="panel"><h3>Apply for leave</h3><button class="btn" data-act="applyLeave">+ New application</button></div><div class="panel"><h3>My applications</h3>${mine.length ? `<table><tr><th>Applied</th><th>From</th><th>To</th><th>Reason</th><th>Status</th><th>Remarks</th><th></th></tr>${mine.map((l) => `<tr><td>${l.applied}</td><td>${l.from}</td><td>${l.to}</td><td>${esc(l.reason)}</td><td>${lbadge(l.status)}</td><td>${esc(l.remarks)}</td><td>${l.status === 'Pending' ? `<button class="btn sm danger" data-act="cancelLeave" data-id="${l.id}">Cancel</button>` : ''}</td></tr>`).join('')}</table>` : '<div class="empty">No applications yet.</div>'}</div>`;
};

/* ---------- Documentation & Testing ---------- */
const DOCS = [
['1. SRS — Functional & Non-functional Requirements', `Purpose: record attendance, compute eligibility, manage leave.
Users: Admin/Faculty, Student.
FUNCTIONAL
 FR1 Login by role            FR2 CRUD students/subjects
 FR3 Mark attendance          FR4 Compute % = Present/Total x 100
 FR5 Eligibility (>=75%)      FR6 Apply/approve/reject leave with remarks
 FR7 Search/filter, reports (CSV/print)
NON-FUNCTIONAL
 NFR1 Offline, no server      NFR2 Data persists (LocalStorage)
 NFR3 Response < 1s (<=1000 records)   NFR4 Input validation, output escaping
 NFR5 Electron: contextIsolation on, nodeIntegration off   NFR6 Windows 10+`],
['2. Decision table — leave approval', `Rules:                         R1  R2  R3  R4
C1 Dates valid (from<=to)       N   Y   Y   Y
C2 Reason >= 10 chars           -   N   Y   Y
C3 Overall attendance >= 75%    -   -   Y   N
C4 Admin approves               -   -   Y   Y/N
Actions:
 Reject at submission (validation)  X   X
 Approve (routine)                          X
 Admin judgement (low attendance)               X`],
['3. Decision tree — leave approval', `Submit leave
 ├─ Dates valid? ── No ──> Reject form
 └─ Yes
     ├─ Reason >= 10 chars? ── No ──> Reject form
     └─ Yes -> status = Pending
         ├─ Attendance >= 75% ── Admin reviews -> Approve / Reject (+remarks)
         └─ Attendance < 75%  ── Admin reviews carefully -> Approve / Reject (+remarks)`],
['4. DFD Level 0 / 1 / 2', `LEVEL 0
 [Student] --leave, login--> (Attendance & Leave System) --status, %--> [Student]
 [Admin]   --students, attendance, decisions--> (System) --reports--> [Admin]
LEVEL 1
 (1.0 Authenticate) (2.0 Manage Master Data) (3.0 Mark Attendance)
 (4.0 Calculate %/Eligibility) (5.0 Leave Management) (6.0 Reports)
 D1 Students | D2 Subjects | D3 Attendance | D4 Leaves
LEVEL 2 (process 5.0)
 5.1 Validate application -> 5.2 Store as Pending (D4) -> 5.3 Admin review
 -> 5.4 Record decision+remarks (D4) -> 5.5 Update student dashboard`],
['5. UML Use Case Diagram', `Actors: Admin, Student
 Admin  : Login, Manage Students, Manage Subjects, Mark Attendance, View Records,
          Approve/Reject Leave, Generate Report, Logout
 Student: Login, View Profile, View Attendance, Check Eligibility,
          Apply Leave, View Leave Status, Logout
 <<include>> Approve Leave -> View Pending Leaves; Mark Attendance -> Select Subject/Date`],
['6. UML Class Diagram', `Student(id, roll, name, email, course, phone)
Subject(id, code, name)
Attendance(id, studentId, subjectId, date, status)
Leave(id, studentId, from, to, reason, status, remarks, applied)
Student 1 ──── * Attendance * ──── 1 Subject
Student 1 ──── * Leave
AttendanceService: calc(studentId, subjectId) : {present,total,pct}
LeaveService: submit(), decide(id, status, remarks)`],
['7. UML Sequence Diagram — leave approval', `Student      UI          Validator     LocalStorage      Admin
  |-submit--->|--validate->|              |                |
  |           |<--ok-------|              |                |
  |           |------------save Pending-->|                |
  |           |                           |<--list pending-|
  |           |                           |<--decide+remark|
  |<-----status shown on dashboard--------|                |`],
['8. UML Activity Diagram — mark attendance', `(Start) -> Login -> Select subject & date -> Load students
 -> Choose Present/Absent per student -> [All chosen?]
      no -> continue choosing | yes -> Save (replace existing same day/subject)
 -> Recalculate % -> (End)`],
['9. Black-box: Equivalence Partitioning', `Attendance % classes:  [no records] -> "No data" | [0,75) -> Not Eligible | [75,100] -> Eligible
Phone:  valid=10 digits | invalid=<10 | invalid=>10 | invalid=non-digit
Leave dates: from<=to valid | from>to invalid`],
['10. Black-box: Boundary Value Analysis', `Present/Total   Expected
 0/0            No data, no error
 74/100 (74%)   Not Eligible
 75/100 (75%)   Eligible
 76/100 (76%)   Eligible
 3/4 (75%)      Eligible       2/3 (66.7%)  Not Eligible
Phone length 9 -> reject | 10 -> accept | 11 -> reject
Reason length 9 -> reject | 10 -> accept`],
['11. White-box testing — calc()', `Control flow: total==0 ? pct=0 : pct=present/total*100   (cyclomatic complexity = 2)
 Path 1: total=0 -> pct 0 (no divide-by-zero)
 Path 2: total>0 -> pct computed
Statement/branch coverage: both paths executed by TC-W1, TC-W2.
Also: duplicate roll check (2 paths), leave date check (2 paths).`],
['12. Integration testing', `IT1 Add student -> appears in Mark Attendance list and Reports.
IT2 Mark attendance -> student dashboard % and eligibility change.
IT3 Student applies leave -> appears Pending in admin Leave Requests.
IT4 Admin approves with remarks -> student sees Approved + remarks.
IT5 Delete student -> attendance & leaves removed; dashboard totals update.
IT6 Restart app -> all changes still present.`]
];
VIEWS.admin.docs = VIEWS.student.docs = () => `<div class="panel">${DOCS.map((d, i) => `<details ${i === 0 ? 'open' : ''}><summary>${esc(d[0])}</summary><pre>${esc(d[1])}</pre></details>`).join('')}</div>`;

/* ---------- Actions ---------- */
function csvExport() {
  const sj = $('#rpSub').value || null;
  const rows = [['Roll', 'Name', 'Present', 'Total', 'Percent', 'Eligibility']].concat(db.students.map((s) => { const c = calc(s.id, sj); return [s.roll, s.name, c.present, c.total, c.pct.toFixed(1), c.total === 0 ? 'No data' : c.pct >= 75 ? 'Eligible' : 'Not Eligible']; }));
  const csv = rows.map((r) => r.map((v) => '"' + String(v).replace(/"/g, '""') + '"').join(',')).join('\n');
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' })); a.download = 'attendance-report.csv'; a.click();
}
async function saveMark() {
  const sj = $('#mSub').value, dt = $('#mDate').value;
  if (!sj || !dt) { $('#merr').textContent = 'Select a subject and date.'; return; }
  if (dt > todayStr()) { $('#merr').textContent = 'Date cannot be in the future.'; return; }
  if (!db.students.length) { $('#merr').textContent = 'No students to mark.'; return; }
  const records = db.students.map((s) => ({ studentId: s.id, status: document.querySelector(`input[name="m_${s.id}"]:checked`)?.value || 'Present' }));
  try { await api('POST', '/attendance/bulk', { subjectId: sj, date: dt, records }); await refresh(); $('#merr').textContent = ''; $('#recList').innerHTML = recRows(); alert('Attendance saved.'); }
  catch (e) { $('#merr').textContent = e.message; }
}
function decide(id, d) {
  const l = db.leaves.find((x) => x.id === id); if (!l) return;
  formModal(`${d === 'Approved' ? 'Approve' : 'Reject'} leave — ${esc(stu(l.studentId)?.name)}`, [{ k: 'remarks', l: 'Remarks' + (d === 'Rejected' ? ' (required)' : ''), t: 'textarea', v: '' }], async (f) => {
    if (d === 'Rejected' && !f.remarks.trim()) return 'Please enter a reason for rejection.';
    return apiErr(() => api('PATCH', '/leaves/' + id, { status: d, remarks: f.remarks.trim() }));
  });
}
function applyLeave() {
  formModal('Leave application', [{ k: 'from', l: 'From', t: 'date', v: todayStr() }, { k: 'to', l: 'To', t: 'date', v: todayStr() }, { k: 'reason', l: 'Reason (min 10 characters)', t: 'textarea', v: '' }], async (d) => {
    if (!d.from || !d.to) return 'Both dates are required.';
    if (d.from > d.to) return '"From" date cannot be after "To" date.';
    if (d.reason.trim().length < 10) return 'Reason must be at least 10 characters.';
    return apiErr(() => api('POST', '/leaves', { from: d.from, to: d.to, reason: d.reason.trim() }));
  });
}
const delVia = (msg, url) => async (id) => { if (!confirm(msg)) return; try { await api('DELETE', url + id); await refresh(); go(view); } catch (e) { alert(e.message); } };
const ACTS = {
  nav: (id) => go(id), close: closeM,
  logout: () => { if (confirm('Log out?')) { token = null; sessionStorage.removeItem('sals_token'); user = null; stopPolling(); db = { students: [], subjects: [], attendance: [], leaves: [] }; $('#app').hidden = true; $('#login').hidden = false; $('#lu').value = ''; $('#lp').value = ''; } },
  addStudent: () => studentForm(null), editStudent: (id) => studentForm(stu(id)),
  viewStudent: (id) => { const s = stu(id), c = calc(id); infoModal(`<h3>${esc(s.name)} (${esc(s.roll)})</h3><p>Overall: <b>${fmt(c.pct)}</b> ${elig(c)}</p>${subjectTable(id)}<h4>Records</h4>${recordTable(sortedRecs((a) => a.studentId === id).slice(0, 40))}`); },
  delStudent: delVia('Delete this student, their login, attendance and leave records?', '/students/'),
  addSubject: () => subjectForm(null), editSubject: (id) => subjectForm(subj(id)),
  delSubject: delVia('Delete this subject and its attendance records?', '/subjects/'),
  loadMark, saveMark,
  markAll: (v) => document.querySelectorAll(`#markList input[value="${v}"]`).forEach((r) => { r.checked = true; }),
  decide: (id, b) => decide(id, b.dataset.d), applyLeave,
  cancelLeave: delVia('Cancel this application?', '/leaves/'),
  csv: csvExport, print: () => window.print()
};
document.addEventListener('click', (e) => { const b = e.target.closest('[data-act]'); if (b && ACTS[b.dataset.act]) ACTS[b.dataset.act](b.dataset.id, b); });
document.addEventListener('input', (e) => {
  const m = { q: ['#stuList', stuRows], ef: ['#stuList', stuRows], rq: ['#recList', recRows], rSub: ['#recList', recRows], rDate: ['#recList', recRows], rSt: ['#recList', recRows], lf: ['#leaveList', leaveRows], rpSub: ['#repList', repRows] }[e.target.id];
  if (m) $(m[0]).innerHTML = m[1]();
  if (e.target.id === 'mSub' || e.target.id === 'mDate') loadMark();
});

/* ---------- ML insights ---------- */
const mlBadge = (l) => `<span class="badge ${l === 'High' ? 'b-bad' : l === 'Medium' ? 'b-warn' : l === 'Low' ? 'b-ok' : ''}">${l}</span>`;
function advice(P, T) {
  if (!T) return 'No attendance data yet';
  if (P / T < 0.75) { const n = 3 * T - 4 * P; return `Attend the next ${n} class${n > 1 ? 'es' : ''} in a row to reach 75%`; }
  const m = Math.floor((4 * P - 3 * T) / 3);
  return `Can miss ${m} more class${m === 1 ? '' : 'es'} and stay eligible`;
}
VIEWS.admin.ml = () => {
  const { model, rows } = ML.analyse(db);
  rows.sort((a, b) => b.prob - a.prob);
  return `<div class="panel"><h3>At-risk attendance prediction</h3>
  <p class="muted">A logistic-regression model trained on this app's attendance data predicts which students will finish a subject below 75%. Features: attendance so far, last-3-class form, current absence streak.</p>
  <table><tr><th>Student</th><th>Attendance</th><th>Risk probability</th><th>Risk level</th><th>Advice</th></tr>${rows.map((r) => `<tr><td>${esc(r.s.name)}</td><td>${r.total ? fmt(r.pct) : '—'}</td><td>${r.total ? (r.prob * 100).toFixed(0) + '%' : '—'}</td><td>${mlBadge(r.level)}</td><td>${advice(r.present, r.total)}</td></tr>`).join('') || '<tr><td colspan="5" class="empty">No students.</td></tr>'}</table></div>
  <div class="panel"><h3>Model details</h3><p>Training samples: <b>${model.n}</b> · Training accuracy: <b>${model.acc == null ? 'n/a' : (model.acc * 100).toFixed(1) + '%'}</b><br>
  Weights — attendance so far: ${model.w[0].toFixed(2)}, recent form: ${model.w[1].toFixed(2)}, absence streak: ${model.w[2].toFixed(2)}, bias: ${model.b.toFixed(2)}</p>
  <button class="btn" data-act="retrain">Retrain model</button></div>`;
};
VIEWS.student.ml = () => {
  const s = me(); if (!s) return '<div class="panel empty">Profile not found.</div>';
  const r = ML.analyse(db).rows.find((x) => x.s.id === s.id);
  return `<div class="cards"><div class="card stat"><b>${r.total ? (r.prob * 100).toFixed(0) + '%' : '—'}</b><span>Risk of falling below 75%</span></div><div class="card stat"><b>${mlBadge(r.level)}</b><span>Risk level</span></div></div>
  <div class="panel"><h3>What should I do?</h3><p>Overall: ${advice(r.present, r.total)}.</p>${db.subjects.map((j) => { const c = calc(s.id, j.id); return `<p><b>${esc(j.name)}</b> (${fmt(c.pct)}): ${advice(c.present, c.total)}</p>`; }).join('')}</div>`;
};
ACTS.retrain = () => go('ml');

ACTS.chpw = () => formModal('Change password', [{ k: 'oldPassword', l: 'Current password', t: 'password', v: '' }, { k: 'newPassword', l: 'New password (min 6)', t: 'password', v: '' }], async (d) => {
  if ((d.newPassword || '').length < 6) return 'New password must be at least 6 characters.';
  return apiErr(() => api('POST', '/password', d));
});

/* ---------- Premium UI helpers ---------- */
const svgi = (p) => `<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${p}</svg>`;
const P = {
  dashboard: '<rect x="3" y="3" width="7" height="9" rx="1.5"/><rect x="14" y="3" width="7" height="5" rx="1.5"/><rect x="14" y="12" width="7" height="9" rx="1.5"/><rect x="3" y="16" width="7" height="5" rx="1.5"/>',
  students: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6"/><circle cx="17.5" cy="9" r="2.5"/><path d="M17 14.2c2.7.2 4.5 2 4.5 4.8"/>',
  subjects: '<path d="M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2z"/><path d="M4 21V5M9 8h6"/>',
  attendance: '<circle cx="12" cy="12" r="9"/><path d="m8 12.5 2.8 2.8 5.7-5.8"/>',
  absent: '<circle cx="12" cy="12" r="9"/><path d="m9 9 6 6M15 9l-6 6"/>',
  leaves: '<path d="M6 3h9l4 4v14H6z"/><path d="M14 3v5h5M9 13h6M9 17h6"/>',
  reports: '<path d="M4 20V10M10 20V4M16 20v-8M22 20H2"/>',
  ml: '<path d="M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8z"/><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z"/>',
  docs: '<path d="M9 3h6M10 3v6L5 19a2 2 0 0 0 1.8 3h10.4A2 2 0 0 0 19 19l-5-10V3"/>'
};
const ICON = {}; Object.keys(P).forEach((k) => { ICON[k] = svgi(P[k]); }); ICON.leave = ICON.leaves;
function ring(p, label, size = 150) {
  const r = size / 2 - 12, c = 2 * Math.PI * r, off = c * (1 - Math.min(Math.max(p, 0), 100) / 100), m = size / 2;
  return `<svg class="ring" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}"><circle class="ring-bg" cx="${m}" cy="${m}" r="${r}"/><circle class="ring-fg ${p >= 75 ? 'good' : 'bad'}" cx="${m}" cy="${m}" r="${r}" stroke-dasharray="${c}" stroke-dashoffset="${c}" data-off="${off}" transform="rotate(-90 ${m} ${m})"/><text x="${m}" y="${m + 8}" text-anchor="middle" font-size="${size / 5.2}" font-weight="700">${label}</text></svg>`;
}
function animate() {
  const calm = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  document.querySelectorAll('[data-count]').forEach((el) => {
    const to = parseFloat(el.dataset.count) || 0, dec = +el.dataset.dec || 0, suf = el.dataset.suf || '', t0 = performance.now();
    if (calm) { el.textContent = to.toFixed(dec) + suf; return; }
    const step = (t) => { const k = Math.min(1, (t - t0) / 900), e = 1 - Math.pow(1 - k, 3); el.textContent = (to * e).toFixed(dec) + suf; if (k < 1) requestAnimationFrame(step); };
    requestAnimationFrame(step);
  });
  requestAnimationFrame(() => requestAnimationFrame(() => document.querySelectorAll('.ring-fg').forEach((c) => { c.style.strokeDashoffset = c.dataset.off; })));
}
function toast(msg) {
  let t = $('#toast'); if (!t) { t = document.createElement('div'); t.id = 'toast'; document.body.appendChild(t); }
  t.textContent = msg; t.classList.add('show'); clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove('show'), 4500);
}
const countB = (n, dec = 0, suf = '') => `<b data-count="${n}" data-dec="${dec}" data-suf="${suf}">0</b>`;
VIEWS.admin.dashboard = () => {
  const all = calc(), pend = db.leaves.filter((l) => l.status === 'Pending').length;
  const stats = [['students', 'Total students', db.students.length], ['subjects', 'Total subjects', db.subjects.length], ['attendance', 'Present records', all.present], ['absent', 'Absent records', all.absent], ['leaves', 'Pending leaves', pend]];
  const risk = db.students.map((s) => ({ s, c: calc(s.id) })).filter((x) => x.c.total > 0 && x.c.pct < 75).sort((a, b) => a.c.pct - b.c.pct).slice(0, 5);
  return `<div class="dash"><div class="card ringcard">${ring(all.pct, fmt(all.pct))}<div><h3>Average attendance</h3><p>Across every student and subject. Minimum required: 75%.</p>${elig(all)}</div></div>
  <div class="cards">${stats.map((x) => `<div class="card stat">${ICON[x[0]]}${countB(x[2])}<span>${x[1]}</span></div>`).join('')}</div></div>
  <div class="two"><div class="panel"><h3>Attendance by subject</h3><div class="chart">${db.subjects.map((j) => { const c = calc(null, j.id); return `<span>${esc(j.name)}</span>${bar(c)}<span>${fmt(c.pct)}</span>`; }).join('') || '<div class="empty">No subjects.</div>'}</div></div>
  <div class="panel"><h3>Needs attention</h3>${risk.length ? risk.map((x) => `<div class="mini"><span>${esc(x.s.name)}</span><span class="badge b-bad">${fmt(x.c.pct)}</span></div>`).join('') : '<div class="empty">Everyone is on track.</div>'}</div></div>`;
};
VIEWS.student.dashboard = () => {
  const s = me(); if (!s) return '<div class="panel empty">Your profile was removed by the administrator.</div>';
  const c = calc(s.id), ini = s.name.split(' ').map((w) => w[0]).slice(0, 2).join('').toUpperCase();
  return `<div class="card herocard"><div class="profile"><div class="avatar">${esc(ini)}</div><div><h3>${esc(s.name)}</h3><p>${esc(s.roll)} · ${esc(s.course)}<br>${esc(s.email)} · ${esc(s.phone)}</p></div></div>
  <div class="ringwrap">${ring(c.pct, fmt(c.pct), 140)}<div>${elig(c)}<p>75% attendance required</p></div></div></div>
  <div class="cards"><div class="card stat">${ICON.attendance}${countB(c.present)}<span>Classes present</span></div><div class="card stat">${ICON.absent}${countB(c.absent)}<span>Classes absent</span></div><div class="card stat">${ICON.subjects}${countB(c.total)}<span>Total classes</span></div></div>
  <div class="panel"><h3>Subject-wise attendance</h3>${subjectTable(s.id)}</div><div class="panel"><h3>Recent records</h3>${recordTable(sortedRecs((a) => a.studentId === s.id).slice(0, 30))}</div>`;
};

/* ---------- Self sign-up ---------- */
ACTS.tab = (id) => {
  $('#loginForm').hidden = id !== 'in'; $('#signupForm').hidden = id !== 'up';
  document.querySelectorAll('.tabs button').forEach((b) => b.classList.toggle('on', b.dataset.id === id));
  $('#lerr').textContent = ''; $('#serr').textContent = '';
};
api('GET', '/config').then((c) => { if (c.codeRequired) $('#codeRow').hidden = false; }).catch(() => { });
$('#signupForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = Object.fromEntries(new FormData(e.target)), err = $('#serr'), btn = e.target.querySelector('.btn');
  if (f.password !== f.confirm) { err.textContent = 'Passwords do not match.'; return; }
  btn.disabled = true;
  try {
    const r = await api('POST', '/signup', f);
    token = r.token; sessionStorage.setItem('sals_token', token); err.textContent = ''; e.target.reset();
    await enter(r.user); toast('Welcome! Your login ID is ' + r.user.username);
  } catch (x) { err.textContent = x.message; }
  btn.disabled = false;
});

/* ---------- Live updates: screens refresh themselves when anyone changes data ---------- */
let lastV = null, pollT = null;
function stopPolling() { clearInterval(pollT); pollT = null; lastV = null; }
function startPolling() {
  stopPolling();
  api('GET', '/version').then((r) => { if (lastV === null) lastV = r.v; }).catch(() => { });
  pollT = setInterval(async () => {
    if (!user || document.hidden) return;
    try {
      const { v } = await api('GET', '/version');
      if (lastV !== null && v !== lastV) {
        const known = new Set(db.students.map((x) => x.id));
        await refresh();
        const joined = db.students.filter((x) => !known.has(x.id));
        if (user.role === 'admin' && joined.length) toast('New student joined: ' + joined.map((x) => x.name).join(', '));
        else if (user.role === 'student') toast('Your data was updated');
        const typing = /INPUT|SELECT|TEXTAREA/.test((document.activeElement || {}).tagName || '');
        if (!$('#modal').classList.contains('show')) {
          const part = { students: ['#stuList', stuRows], leaves: ['#leaveList', leaveRows], reports: ['#repList', repRows], attendance: ['#recList', recRows] }[view];
          if (part && $(part[0])) $(part[0]).innerHTML = part[1](); else if (!part && !typing) go(view);
        }
      }
      lastV = v;
    } catch (e) { /* offline or session ended: try again next tick */ }
  }, 4000);
}
