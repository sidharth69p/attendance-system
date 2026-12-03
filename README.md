# Student Attendance & Leave Management System — Client/Server

```
server/   Node.js + Express + SQLite backend. Also serves the web app (server/public).
desktop/  Optional Electron Windows app that opens the server's web app.
```

## 1. Run the server (needs Node.js 22.13 or newer)
```
cd server
npm install
npm start
```
The console prints two addresses:
- `http://localhost:3000`     – on the server PC
- `http://192.168.x.x:3000`  – for phones/PCs on the same Wi-Fi/LAN

Data is stored in `server/data/attendance.db` (created with sample data on first run). Back up this file.

## 2. Use it from any device
Open the server address in any browser. Nothing to install.

Logins (change passwords after first login with the "Change password" button):
- Admin/Faculty: `admin` / `admin123`
- Student: `student` / `student123` (Aarav Sharma). Every student also has their own login: username = roll number (e.g. `cs102`), password `student123`.
- When an admin adds a student, they set that student's password; the login ID is the roll number.

## 2b. Students can sign themselves up
On the login page, students open the **Student sign up** tab and fill in name, roll number, email, phone, course and a password.
Their account is created instantly, they are signed in, and their **login ID is their roll number** (e.g. `cs201`).
- To stop strangers registering on a public server, set a code that students must enter: `SIGNUP_CODE=COLLEGE26` (Windows PowerShell: `$env:SIGNUP_CODE="COLLEGE26"; npm start`). The sign-up form then shows a "Sign-up code" field. Give the code to your students.

## 2c. The site updates itself
Every open screen checks for changes every few seconds. When a student signs up, an admin's Students list updates on its own with a "New student joined" notice. Leave decisions and attendance changes also appear on other people's screens without reloading.

## 3. Desktop app (optional)
```
cd desktop
npm install
npm start          (run)
npm run dist       (build Windows installer in desktop/dist)
```
Edit `desktop/config.json` and set `serverUrl` to your server address before building, e.g. `"http://192.168.1.20:3000"`.

## 4. Access from outside your network
- **Same LAN:** allow port 3000 in Windows Firewall (Advanced settings > Inbound Rules > New Rule > Port 3000).
- **Internet:** deploy `server/` to a VPS, Railway or Render. Needs Node 22.13+, a **persistent disk** for the data folder (set `DATA_DIR` to its path), HTTPS (hosts provide it, or use Caddy/nginx), and the environment variable `JWT_SECRET=<long random text>`.
- Change the default passwords before going public.

## 5. API summary (JSON, Bearer-token auth except login)
| Method | Endpoint | Who |
|---|---|---|
| POST | /api/login, /api/signup | anyone (sign-up creates a student account) |
| GET | /api/config, /api/version | anyone / logged in (used for live updates) |
| GET | /api/me, /api/data | logged in (students see only their own records) |
| POST/PUT/DELETE | /api/students[/:id] | admin |
| POST/PUT/DELETE | /api/subjects[/:id] | admin |
| POST | /api/attendance/bulk | admin |
| POST / DELETE | /api/leaves[/:id] | student (delete: own pending only) |
| PATCH | /api/leaves/:id | admin (approve/reject + remarks) |
| POST | /api/password | logged in |

## 6. Test checklist
- Wrong password is rejected; more than 10 failed logins a minute are rate-limited.
- Log in on two devices: mark attendance as admin, refresh on the student device, see the new percentage.
- Student applies for leave; admin approves with remarks on another device; student sees the status.
- A student cannot call admin endpoints (403).
- Add/edit/delete students and subjects, including bad input.
- Restart the server: all data remains.
