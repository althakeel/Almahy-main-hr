import { useEffect, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { useData } from '../context/DataContext';
import { saveConfig } from '../lib/firestore';
import { SheetImportPanel } from '../components/SheetImportPanel';
import { InviteStaffPanel } from '../components/InviteStaffPanel';
import type { AppConfig, CountMode } from '../types';

function linesToList(text: string): string[] {
  return [...new Set(text.split(/\r?\n/).map((s) => s.trim()).filter(Boolean))];
}

export function SettingsView() {
  const { user, isOwner } = useAuth();
  const { config } = useData();
  const [cfg, setCfg] = useState<AppConfig>(config);
  const [saved, setSaved] = useState(false);
  useEffect(() => setCfg(config), [config]);

  const readOnly = !isOwner;

  const save = async () => {
    if (!user || !isOwner) return;
    if (cfg.th.urg > cfg.th.warn) {
      alert('Urgent window must be ≤ early warning window');
      return;
    }
    await saveConfig(cfg, user.uid);
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  };

  if (!isOwner) {
    return (
      <div className="stack">
        <h2>Settings</h2>
        <div className="panel">
          <p className="muted">
            Settings, visa quotas and permanent delete are Owner-only. Ask the Owner if something needs changing.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="stack">
      <p className="page-kicker">Owner</p>
      <h2>Settings</h2>

      <InviteStaffPanel />

      <div className="panel stack">
        <h3>Alert windows (days)</h3>
        <div className="form-grid">
          {(
            [
              ['urg', 'Urgent'],
              ['warn', 'Visa early'],
              ['visit', 'Visit visa'],
              ['pass', 'Passport'],
              ['eid', 'Emirates ID'],
              ['lab', 'Labour card'],
            ] as const
          ).map(([k, label]) => (
            <label key={k}>
              {label}
              <input
                type="number"
                min={0}
                max={730}
                disabled={readOnly}
                value={cfg.th[k]}
                onChange={(e) => setCfg({ ...cfg, th: { ...cfg.th, [k]: Number(e.target.value) } })}
              />
            </label>
          ))}
        </div>
      </div>

      <div className="panel stack">
        <h3>Office hours</h3>
        <div className="form-grid">
          <label>
            Start
            <input
              disabled={readOnly}
              value={cfg.office.start}
              onChange={(e) => setCfg({ ...cfg, office: { ...cfg.office, start: e.target.value } })}
            />
          </label>
          <label>
            End
            <input
              disabled={readOnly}
              value={cfg.office.end}
              onChange={(e) => setCfg({ ...cfg, office: { ...cfg.office, end: e.target.value } })}
            />
          </label>
          <label>
            Grace (minutes)
            <input
              type="number"
              disabled={readOnly}
              value={cfg.office.grace}
              onChange={(e) => setCfg({ ...cfg, office: { ...cfg.office, grace: Number(e.target.value) } })}
            />
          </label>
          <label>
            Working week
            <select
              disabled={readOnly}
              value={cfg.office.week}
              onChange={(e) => setCfg({ ...cfg, office: { ...cfg.office, week: e.target.value as CountMode } })}
            >
              {['Working days (Mon–Fri)', 'Working days (Sun–Thu)', 'Working days (Sat–Thu)', 'Calendar days'].map(
                (m) => (
                  <option key={m}>{m}</option>
                ),
              )}
            </select>
          </label>
        </div>
      </div>

      <div className="panel stack">
        <h3>Leave rules</h3>
        <p className="muted">
          UAE law note: 30 days/year after 1 year of service; 2 days/month between 6 and 12 months.
        </p>
        <div className="form-grid">
          <label>
            Default annual days
            <input
              type="number"
              min={0}
              max={90}
              disabled={readOnly}
              value={cfg.leaveEnt}
              onChange={(e) => setCfg({ ...cfg, leaveEnt: Number(e.target.value) })}
            />
          </label>
          <label>
            Counting mode
            <select
              disabled={readOnly}
              value={cfg.leaveCount}
              onChange={(e) => setCfg({ ...cfg, leaveCount: e.target.value as CountMode })}
            >
              {[
                'Calendar days',
                'Working days (Mon–Fri)',
                'Working days (Sun–Thu)',
                'Working days (Sat–Thu)',
              ].map((m) => (
                <option key={m}>{m}</option>
              ))}
            </select>
          </label>
          <label>
            Leave alert window
            <input
              type="number"
              min={0}
              max={60}
              disabled={readOnly}
              value={cfg.leaveSoon}
              onChange={(e) => setCfg({ ...cfg, leaveSoon: Number(e.target.value) })}
            />
          </label>
        </div>
      </div>

      <div className="panel stack">
        <h3>Dropdown lists (one item per line)</h3>
        {(
          [
            ['companies', 'Companies'],
            ['exch', 'Exchange houses / banks'],
            ['vtype', 'Visa types'],
            ['method', 'Payment methods'],
            ['reason', 'Leaving reasons'],
            ['cur', 'Currencies'],
          ] as const
        ).map(([k, label]) => (
          <label key={k}>
            {label}
            <textarea
              disabled={readOnly}
              rows={5}
              value={cfg.lists[k].join('\n')}
              onChange={(e) =>
                setCfg({ ...cfg, lists: { ...cfg.lists, [k]: linesToList(e.target.value) } })
              }
            />
          </label>
        ))}
      </div>

      <SheetImportPanel />

      <div className="panel stack">
        <h3>Who can do what</h3>
        <ul>
          <li>
            <strong>Owner</strong> — everything, including Settings, visa quotas, permanent delete
          </li>
          <li>
            <strong>HR (Editor)</strong> — full register, leave, attendance corrections, link logins; cannot change
            Settings/quotas or permanently delete
          </li>
          <li>
            <strong>Employee</strong> — only their own portal: leave requests, balance, check-in/out
          </li>
        </ul>
      </div>

      {isOwner && (
        <div className="row">
          <button type="button" className="btn primary" onClick={() => void save()}>
            Save settings
          </button>
          {saved && <span className="muted">Saved</span>}
        </div>
      )}
    </div>
  );
}
