// Time controls shared by server and client (bundled with esbuild).
export const TIME_CONTROLS = {
  bullet1: { key: 'bullet1', name: 'Bullet 1+0', category: 'bullet', baseMs: 60000, incMs: 0 },
  blitz3: { key: 'blitz3', name: 'Blitz 3+2', category: 'blitz', baseMs: 180000, incMs: 2000 },
  blitz5: { key: 'blitz5', name: 'Blitz 5+0', category: 'blitz', baseMs: 300000, incMs: 0 },
  rapid10: { key: 'rapid10', name: 'Rapid 10+0', category: 'rapid', baseMs: 600000, incMs: 0 },
  rapid15: { key: 'rapid15', name: 'Rapid 15+10', category: 'rapid', baseMs: 900000, incMs: 10000 },
};

// Disconnect / abandonment grace window: (base + 40 * increment) * 0.1, clamped 30s..180s.
export function abandonmentMs(tc) {
  const raw = (tc.baseMs + 40 * tc.incMs) * 0.1;
  return Math.min(180000, Math.max(30000, Math.round(raw)));
}

export function formatClock(ms) {
  const safe = Math.max(0, Math.ceil(ms / 1000));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  if (ms < 20000) {
    const tenths = Math.max(0, Math.ceil(ms / 100) % 10);
    return `${m}:${String(s).padStart(2, '0')}.${tenths}`;
  }
  return `${m}:${String(s).padStart(2, '0')}`;
}
