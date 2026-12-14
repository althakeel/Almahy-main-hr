import { useEffect, useMemo, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { useData } from '../context/DataContext';
import { SideSheet } from '../components/SideSheet';
import { correctAttendance, getAttMonth, resetAttendanceDay } from '../lib/firestore';
import { dayStatus, effectivePunch, hoursWorked } from '../lib/attendance';
import { todayISO } from '../lib/dates';
import { downloadText } from '../lib/csv';
import type { AttMonth, Employee } from '../types';
import { WORKING_STATUSES } from '../types';

function isWorkingStaff(e: Employee) {
  return !e.archived && WORKING_STATUSES.includes(e.cat);
}

export function AttendanceView() {
  const { user } = useAuth();
  const { employees, leaves, config } = useData();
  const [date, setDate] = useState(todayISO());
  const [mode, setMode] = useState<'day' | 'month'>('day');
  const [q, setQ] = useState('');
  const [months, setMonths] = useState<Record<string, AttMonth>>({});
  const [edit, setEdit] = useState<{ uid: string; name: string; code: string } | null>(null);
  const [fixIn, setFixIn] = useState('');
  const [fixOut, setFixOut] = useState('');
  const [fixNote, setFixNote] = useState('');
  const [loadingAtt, setLoadingAtt] = useState(false);

  const rosterAll = useMemo(
    () => employees.filter(isWorkingStaff).sort((a, b) => a.name.localeCompare(b.name)),
    [employees],
  );
  const roster = useMemo(() => {
    const qq = q.trim().toLowerCase();
    if (!qq) return rosterAll;
    return rosterAll.filter((e) => {
      const blob = [e.name, e.code, e.title, e.work, e.spons, e.mail_c, e.mail_p]
        .join(' ')
        .toLowerCase();
      return blob.includes(qq);
    });
  }, [rosterAll, q]);
  const linked = useMemo(() => rosterAll.filter((e) => !!e.uid), [rosterAll]);

  const ym = date.slice(0, 7);
  const dd = date.slice(8, 10);

  const load = async () => {
    if (!linked.length) {
      setMonths({});
      return;
    }
    setLoadingAtt(true);
    try {
      const next: Record<string, AttMonth> = {};
      const chunk = 10;
      for (let i = 0; i < linked.length; i += chunk) {
        const slice = linked.slice(i, i + chunk);
        await Promise.all(
          slice.map(async (e) => {
            next[e.uid!] = await getAttMonth(e.uid!, ym);
          }),
        );
      }
      setMonths(next);
    } finally {
      setLoadingAtt(false);
    }
  };

  useEffect(() => {
    void load();
    const t = setInterval(() => void load(), 120000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ym, linked.map((e) => e.uid).join(',')]);

  const dayRowsAll = useMemo(() => {
    return rosterAll.map((e) => {
      const day = e.uid ? months[e.uid]?.days?.[dd] : undefined;
      const punch = effectivePunch(day);
      const st = dayStatus(date, day, e, leaves, config.office);
      const hrs = hoursWorked(punch.inn, punch.out);
      return { e, punch, st, hrs };
    });
  }, [rosterAll, months, dd, date, leaves, config.office]);

  const dayRows = useMemo(() => {
    const codes = new Set(roster.map((e) => e.code));
    return dayRowsAll.filter((r) => codes.has(r.e.code));
  }, [dayRowsAll, roster]);

  const came = dayRowsAll.filter((r) => r.punch.inn).length;
  const late = dayRowsAll.filter((r) => r.st.status === 'Late' || r.st.detail?.startsWith('late')).length;
  const absent = dayRowsAll.filter((r) => r.st.status === 'Absent').length;
  const onLeave = dayRowsAll.filter((r) => r.st.status === 'On leave').length;
  const leftEarly = dayRowsAll.filter((r) => r.st.status === 'Left early').length;
  const notLinked = rosterAll.length - linked.length;

  const exportMonth = () => {
    const lines = ['code,name,present,late,absent,on_leave,hours,linked'];
    for (const e of roster) {
      const att = (e.uid && months[e.uid]) || { days: {} };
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
      lines.push(`${e.code},${JSON.stringify(e.name)},${present},${lateN},${absentN},${leaveN},${hours.toFixed(2)},${e.uid ? 'yes' : 'no'}`);
    }
    downloadText(`attendance-${ym}.csv`, '\uFEFF' + lines.join('\n'));
  };

  return (
    <div className="stack">
      <div>
        <p className="page-kicker">Attendance</p>
        <h2>Today&apos;s attendance</h2>
        <p className="muted">
          Full working staff list for the selected day. Computer / portal punches appear when the person has a linked
          login.
        </p>
      </div>

      <div className="toolbar">
        <input
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search name, code, company…"
          aria-label="Search attendance list"
          style={{ minWidth: 'min(280px, 100%)', flex: '1 1 200px' }}
        />
        <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        <button type="button" className={`btn ${mode === 'day' ? 'primary' : ''}`} onClick={() => setMode('day')}>
          Day
        </button>
        <button type="button" className={`btn ${mode === 'month' ? 'primary' : ''}`} onClick={() => setMode('month')}>
          Month
        </button>
        <button type="button" className="btn" onClick={() => void load()} disabled={loadingAtt}>
          {loadingAtt ? 'Loading…' : 'Refresh'}
        </button>
        {mode === 'month' && (
          <button type="button" className="btn" onClick={exportMonth}>
            Export month CSV
          </button>
        )}
      </div>

      {rosterAll.length === 0 ? (
        <div className="empty-state" role="status">
          <div className="empty-mark" aria-hidden>
            A
          </div>
          <h3>No attendance list yet</h3>
          <p>Add or import working staff first. Then today&apos;s attendance table will appear here.</p>
        </div>
      ) : ((mode === 'day' && dayRows.length === 0) || (mode === 'month' && roster.length === 0)) && q.trim() ? (
        <div className="empty-state" role="status">
          <div className="empty-mark" aria-hidden>
            A
          </div>
          <h3>No matches</h3>
          <p>No staff match “{q.trim()}”. Try another name or code.</p>
          <div className="row">
            <button type="button" className="btn primary" onClick={() => setQ('')}>
              Clear search
            </button>
          </div>
        </div>
      ) : mode === 'day' ? (
        <>
          <div>
            <div className="hero-num">
              {came} / {rosterAll.length}
            </div>
            <p className="muted">
              punched in on {date} · office {config.office.start}–{config.office.end} (grace {config.office.grace}m)
              {notLinked > 0 ? ` · ${notLinked} not linked to a login yet` : ''}
              {q.trim() ? ` · showing ${dayRows.length} match${dayRows.length === 1 ? '' : 'es'}` : ''}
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
                  <th>Code</th>
                  <th>Employee</th>
                  <th>Duty</th>
                  <th>Arrived</th>
                  <th>Left</th>
                  <th>Hours</th>
                  <th>Status</th>
                  <th>App</th>
                  <th>Recorded by</th>
                </tr>
              </thead>
              <tbody>
                {dayRows.map(({ e, punch, st, hrs }) => {
                  const installed = e.uid
                    ? Object.values(months[e.uid]?.days || {}).some((d) => !!(d.pc?.in || d.pc?.out))
                    : false;
                  return (
                  <tr key={e.code}>
                    <td>{e.code}</td>
                    <td>
                      {e.uid ? (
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
                      ) : (
                        <strong>{e.name}</strong>
                      )}
                      {punch.inn && !punch.out ? (
                        <span className="track-dot track-dot--on" title="Signed in" aria-label="Signed in" />
                      ) : null}
                      <div className="muted">{e.title || e.work}</div>
                    </td>
                    <td>
                      {e.dutyStart || config.office.start}–{e.dutyEnd || config.office.end}
                      {!e.dutyStart && !e.dutyEnd ? <div className="muted">Office hours</div> : null}
                    </td>
                    <td>{punch.inn || '—'}</td>
                    <td>{punch.out || '—'}</td>
                    <td>{hrs ?? '—'}</td>
                    <td>
                      <span
                        className={`pill ${
                          st.status === 'Absent'
                            ? 'pill-red'
                            : st.status === 'Late' || st.status === 'Left early'
                              ? 'pill-amber'
                              : st.status === 'On leave'
                                ? 'pill-blue'
                                : st.status === 'Present'
                                  ? 'pill-green'
                                  : 'pill-grey'
                        }`}
                      >
                        {st.status}
                      </span>
                      {st.detail ? <div className="muted">{st.detail}</div> : null}
                    </td>
                    <td>
                      <span className={`pill ${installed ? 'pill-green' : 'pill-grey'}`}>
                        {installed ? 'Installed' : 'Not installed'}
                      </span>
                    </td>
                    <td>{e.uid ? punch.source || '—' : 'Not linked'}</td>
                  </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      ) : (
        <div className="table-wrap">
          <table className="data">
            <thead>
              <tr>
                <th>Code</th>
                <th>Employee</th>
                <th>Present</th>
                <th>Late</th>
                <th>Absent</th>
                <th>On leave</th>
                <th>Hours</th>
                <th>Avg / day</th>
                <th>Login</th>
              </tr>
            </thead>
            <tbody>
              {roster.map((e) => {
                const att = (e.uid && months[e.uid]) || { days: {} };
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
                    <td>{e.code}</td>
                    <td>{e.name}</td>
                    <td>{present}</td>
                    <td>{lateN}</td>
                    <td>{absentN}</td>
                    <td>{leaveN}</td>
                    <td>{hours.toFixed(1)}</td>
                    <td>{present ? (hours / present).toFixed(2) : '—'}</td>
                    <td>{e.uid ? 'Linked' : 'Not linked'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <SideSheet open={!!edit} title={`Correct · ${edit?.code || ''} ${edit?.name || ''}`} onClose={() => setEdit(null)}>
        {edit && (
          <div className="stack">
            <p className="muted">{date} · reason is mandatory</p>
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
              className="btn danger"
              disabled={!user}
              onClick={() => {
                if (!user) return;
                void resetAttendanceDay(edit.uid, ym, dd, user.uid).then(() => {
                  setFixIn('');
                  setFixOut('');
                  setFixNote('');
                  setEdit(null);
                  void load();
                });
              }}
            >
              Reset this day
            </button>
            <button
              type="button"
              className="btn primary"
              disabled={!fixNote.trim() || !user}
              onClick={() => {
                if (!user || !fixNote.trim()) return;
                void correctAttendance(
                  edit.uid,
                  ym,
                  dd,
                  { in: fixIn || undefined, out: fixOut || undefined, note: fixNote },
                  user.uid,
                ).then(() => {
                  setEdit(null);
                  void load();
                });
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
