'use strict';
/* Offline ML: logistic regression (gradient descent) that predicts whether a
   student-subject attendance record will END below 75%, using features from
   the attendance seen so far. Trains in the browser on LocalStorage data. */
window.ML = (function () {
  const sig = (z) => 1 / (1 + Math.exp(-z));
  function feats(recs, t) {
    const s = recs.slice(0, t), p = s.filter((r) => r.status === 'Present').length;
    const last = s.slice(-3), lp = last.length ? last.filter((r) => r.status === 'Present').length / last.length : 1;
    let streak = 0;
    for (let i = s.length - 1; i >= 0 && s[i].status === 'Absent'; i--) streak++;
    return [s.length ? p / s.length : 1, lp, Math.min(streak, 5) / 5];
  }
  function groups(db) {
    const m = {};
    db.attendance.forEach((a) => { (m[a.studentId + '|' + a.subjectId] = m[a.studentId + '|' + a.subjectId] || []).push(a); });
    Object.values(m).forEach((g) => g.sort((a, b) => a.date.localeCompare(b.date)));
    return m;
  }
  function train(db) {
    const X = [], Y = [];
    Object.values(groups(db)).forEach((recs) => {
      if (recs.length < 6) return;
      const fin = recs.filter((r) => r.status === 'Present').length / recs.length < 0.75 ? 1 : 0;
      for (let t = 3; t < recs.length; t++) { X.push(feats(recs, t)); Y.push(fin); }
    });
    const model = { w: [0, 0, 0], b: 0, n: X.length, acc: null };
    if (!X.length) return model;
    const lr = 1, lam = 0.001;
    for (let ep = 0; ep < 1000; ep++) {
      const gw = [0, 0, 0]; let gb = 0;
      X.forEach((x, i) => {
        const e = sig(model.w[0] * x[0] + model.w[1] * x[1] + model.w[2] * x[2] + model.b) - Y[i];
        for (let k = 0; k < 3; k++) gw[k] += e * x[k];
        gb += e;
      });
      for (let k = 0; k < 3; k++) model.w[k] -= lr * (gw[k] / X.length + lam * model.w[k]);
      model.b -= lr * gb / X.length;
    }
    model.acc = X.filter((x, i) => (predict(model, x) >= 0.5 ? 1 : 0) === Y[i]).length / X.length;
    return model;
  }
  const predict = (m, x) => sig(m.w[0] * x[0] + m.w[1] * x[1] + m.w[2] * x[2] + m.b);
  const level = (p) => (p >= 0.66 ? 'High' : p >= 0.33 ? 'Medium' : 'Low');
  function analyse(db) {
    const model = train(db), g = groups(db);
    const rows = db.students.map((s) => {
      const all = db.attendance.filter((a) => a.studentId === s.id);
      const present = all.filter((a) => a.status === 'Present').length;
      const probs = Object.keys(g).filter((k) => k.startsWith(s.id + '|')).map((k) => predict(model, feats(g[k], g[k].length)));
      const prob = probs.length ? Math.max(...probs) : 0;
      return { s, present, total: all.length, pct: all.length ? present / all.length * 100 : 0, prob, level: all.length ? level(prob) : 'No data' };
    });
    return { model, rows };
  }
  return { analyse };
})();
