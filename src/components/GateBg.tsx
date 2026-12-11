'use client';

/** Login backdrop — soft light wash + drifting color panes */
export function GateBg() {
  return (
    <div className="gate-bg gate-bg--wash" aria-hidden>
      <div className="gate-wash" />
      <div className="gate-pane gate-pane--coral" />
      <div className="gate-pane gate-pane--gold" />
      <div className="gate-pane gate-pane--mint" />
      <div className="gate-light gate-light--1" />
      <div className="gate-light gate-light--2" />
      <svg className="gate-curves" viewBox="0 0 1200 800" preserveAspectRatio="none">
        <path
          className="gate-curve gate-curve--1"
          d="M0,520 C240,420 420,620 600,500 C780,380 960,560 1200,460 L1200,800 L0,800 Z"
        />
        <path
          className="gate-curve gate-curve--2"
          d="M0,600 C280,520 480,700 700,580 C920,460 1040,640 1200,560 L1200,800 L0,800 Z"
        />
        <path
          className="gate-curve gate-curve--3"
          d="M0,680 C200,640 400,760 640,680 C880,600 1000,720 1200,660 L1200,800 L0,800 Z"
        />
      </svg>
    </div>
  );
}
