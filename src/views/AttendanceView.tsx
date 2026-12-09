import { useEffect, useMemo, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { useData } from '../context/DataContext';
import { SideSheet } from '../components/SideSheet';
import { correctAttendance, getAttMonth } from '../lib/firestore';
import { dayStatus, effectivePunch, hoursWorked } from '../lib/attendance';
import { todayISO } from '../lib/dates';
import { downloadText } from '../lib/csv';
import type { AttMonth } from '../types';

export function AttendanceView() {
  const { user } = useAuth();
  const { employees, leaves, config } = useData();
  const [date, setDate] = useState(todayISO());
  const [mode, setMode] = useState<'day' | 'month'>('day');
  const [months, setMonths] = useState<Record<string, AttMonth>>({});
  const [edit, setEdit] = useState<{ uid: string; name: string; code: string } | null>(null);
  const [fixIn, setFixIn] = useState('');
  const [fixOut, setFixOut] = useState('');
  const [fixNote, setFixNote] = useState('');

  const linked = employees.filter((e) => e.uid && !e.archived && (e.cat === 'Active' || e.cat === 'Remote Contract'));

  const ym = date.slice(0, 7);
  const dd = date.slice(8, 10);

  const load = async () => {
    const next: Record<string, AttMonth> = {};
    await Promise.all(
      linked.map(async (e) => {
        next[e.uid!] = await getAttMonth(e.uid!, ym);
      }),
    );
    setMonths(next);
  };

  useEffect(() => {
    void load();
    const t = setInterval(() => void load(), 120000);
    return () => clearInterval(t);
  }, [ym, linked.map((e) => e.uid).join(',')]);

  const dayRows = useMemo(() => {
    return linked.map((e) => {
      const day = months[e.uid!]?.days?.[dd];
      const punch = effectivePunch(day);
      const st = dayStatus(date, day, e, leaves, config.office);
      const hrs = hoursWorked(punch.inn, punch.out);
      return { e, punch, st, hrs };
    });
  }, [linked, months, dd, date, leaves, config.office]);

  const came = dayRows.filter((r) => r.punch.inn).length;
  const late = dayRows.filter((r) => r.st.status === 'Late' || r.st.detail?.startsWith('late')).length;
  const absent = dayRows.filter((r) => r.st.status === 'Absent').length;
  const onLeave = dayRows.filter((r) => r.st.status === 'On leave').length;
  const leftEarly = dayRows.filter((r) => r.st.status === 'Left early').length;

  const exportMonth = () => {
    const lines = ['code,name,present,late,absent,on_leave,hours'];
    for (const e of linked) {
      const att = months[e.uid!] || { days: {} };
      let present = 0,
        lateN = 0,
        absentN = 0,
        leaveN = 0,
        hours = 0;
      for (let d = 1; d <= 31; d++) {
        const key = String(d).padStart(2, '0');
        const iso = `${ym}-${key}`;
        if (Number.isNaN(Date.parse(iso))) continue;
        const day = att.days[key];
        const st = dayStatus(iso, day, e, leaves, config.office);
        const punch = effectivePunch(day);
        const h = hoursWorked(punch.inn, punch.out);
        if (st.status === 'Present' || st.status === 'Late' || st.status === 'Left early') present += 1;
        if (st.status === 'Late') lateN += 1;
        if (st.status === 'Absent') absentN += 1;
        if (st.status === 'On leave') leaveN += 1;
        if (h) hours += h;
      }
      lines.push(`${e.code},${e.name},${present},${lateN},${absentN},${leaveN},${hours.toFixed(2)}`);
    }
    downloadText(`attendance-${ym}.csv`, '\uFEFF' + lines.join('\n'));
  };

  return (
    <div className="stack">
      <div className="toolbar">
        <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        <button type="button" className={`btn ${mode === 'day' ? 'primary' : ''}`} onClick={() => setMode('day')}>
          Day
        </button>
        <button type="button" className={`btn ${mode === 'month' ? 'primary' : ''}`} onClick={() => setMode('month')}>
          Month
        </button>
        <button type="button" className="btn" onClick={() => void load()}>
          Refresh
        </button>
        {mode === 'month' && (
          <button type="button" className="btn" onClick={exportMonth}>
            Export month CSV
          </button>
        )}
      </div>

      {linked.length === 0 ? (
        <p className="muted">No employee is linked to a staff login yet</p>
      ) : mode === 'day' ? (
        <>
          <div>
            <div className="hero-num">
              {came} / {linked.length}
            </div>
            <p className="muted">
              came in on {date} · office {config.office.start}–{config.office.end} (grace {config.office.grace}m)
            </p>
          </div>
          <div className="grid-cards">
            <div className="stat-card">
              <div className="muted">Late</div>
              <div className="n">{late}</div>
            </div>
            <div className="stat-card">
              <div className="muted">Absent</div>
              <div className="n">{absent}</div>
            </div>
            <div className="stat-card">
              <div className="muted">On leave</div>
              <div className="n">{onLeave}</div>
            </div>
            <div className="stat-card">
              <div className="muted">Left early</div>
              <div className="n">{leftEarly}</div>
            </div>
          </div>
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>Employee</th>
                  <th>Arrived</th>
                  <th>Left</th>
                  <th>Hours</th>
                  <th>Status</th>
                  <th>Recorded by</th>
                </tr>
              </thead>
              <tbody>
                {dayRows.map(({ e, punch, st, hrs }) => (
                  <tr key={e.code}>
                    <td>
                      <button
                        type="button"
                        className="linkish"
                        onClick={() => {
                          setEdit({ uid: e.uid!, name: e.name, code: e.code });
                          setFixIn(punch.inn || '');
                          setFixOut(punch.out || '');
                          setFixNote('');
                        }}
                      >
                        {e.name}
                      </button>
                      <div className="muted">{e.title}</div>
                    </td>
                    <td>{punch.inn}</td>
                    <td>{punch.out}</td>
                    <td>{hrs ?? ''}</td>
                    <td>
                      {st.status}
                      {st.detail ? ` · ${st.detail}` : ''}
                    </td>
                    <td>{punch.source}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      ) : (
        <div className="table-wrap">
          <table className="data">
            <thead>
              <tr>
                <th>Employee</th>
                <th>Present</th>
                <th>Late</th>
                <th>Absent</th>
                <th>On leave</th>
                <th>Hours</th>
                <th>Avg / day</th>
              </tr>
            </thead>
            <tbody>
              {linked.map((e) => {
                const att = months[e.uid!] || { days: {} };
                let present = 0,
                  lateN = 0,
                  absentN = 0,
                  leaveN = 0,
                  hours = 0;
                for (let d = 1; d <= 31; d++) {
                  const key = String(d).padStart(2, '0');
                  const iso = `${ym}-${key}`;
                  if (Number.isNaN(Date.parse(iso))) continue;
                  const day = att.days[key];
                  const st = dayStatus(iso, day, e, leaves, config.office);
                  const punch = effectivePunch(day);
                  const h = hoursWorked(punch.inn, punch.out);
                  if (st.status === 'Present' || st.status === 'Late' || st.status === 'Left early') present += 1;
                  if (st.status === 'Late') lateN += 1;
                  if (st.status === 'Absent') absentN += 1;
                  if (st.status === 'On leave') leaveN += 1;
                  if (h) hours += h;
                }
                return (
                  <tr key={e.code}>
                    <td>{e.name}</td>
                    <td>{present}</td>
                    <td>{lateN}</td>
                    <td>{absentN}</td>
                    <td>{leaveN}</td>
                    <td>{hours.toFixed(1)}</td>
                    <td>{present ? (hours / present).toFixed(2) : ''}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <SideSheet open={!!edit} title={`Correct · ${edit?.name || ''}`} onClose={() => setEdit(null)}>
        {edit && (
          <div className="stack">
            <p className="muted">
              {date} · reason is mandatory
            </p>
            <label>
              Arrival
              <input value={fixIn} onChange={(e) => setFixIn(e.target.value)} placeholder="HH:MM" />
            </label>
            <label>
              Leaving
              <input value={fixOut} onChange={(e) => setFixOut(e.target.value)} placeholder="HH:MM" />
            </label>
            <label>
              Reason
              <textarea value={fixNote} onChange={(e) => setFixNote(e.target.value)} />
            </label>
            <button
              type="button"
              className="btn primary"
              disabled={!fixNote.trim() || !user}
              onClick={() => {
                if (!user || !fixNote.trim()) return;
                void correctAttendance(edit.uid, ym, dd, { in: fixIn || undefined, out: fixOut || undefined, note: fixNote }, user.uid).then(
                  () => {
                    setEdit(null);
                    void load();
                  },
                );
              }}
            >
              Save correction
            </button>
          </div>
        )}
      </SideSheet>
    </div>
  );
}
