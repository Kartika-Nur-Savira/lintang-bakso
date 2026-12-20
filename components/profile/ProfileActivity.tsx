'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';

interface ActivityLogItem {
  id: string;
  action: string;
  description: string;
  actor_email?: string | null;
  created_at: string;
}

type Period = '1d' | '7d' | '30d' | 'custom';
const fmt = (d: Date) => d.toISOString().slice(0, 10);

export default function ProfileActivity() {
  const [logs, setLogs] = useState<ActivityLogItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [period, setPeriod] = useState<Period>('30d');
  const [anchorNow, setAnchorNow] = useState(() => Date.now());
  const [from, setFrom] = useState(() => fmt(new Date(Date.now() - 7 * 864e5)));
  const [to, setTo] = useState(() => fmt(new Date()));
  const [showAll, setShowAll] = useState(false);

  const requestLogs = useCallback(async (signal?: AbortSignal) => {
    const res = await fetch('/api/activity-logs?limit=100', { credentials: 'include', signal });
    const json = await res.json().catch(() => null);
    if (!res.ok || !json?.success) throw new Error(json?.message || 'Gagal memuat riwayat aktivitas.');
    return Array.isArray(json.data) ? (json.data as ActivityLogItem[]) : [];
  }, []);

  const handleReload = useCallback(() => {
    setLoading(true);
    setError('');
    void requestLogs()
      .then((data) => {
        setLogs(data);
        setAnchorNow(Date.now());
      })
      .catch((e) => setError(e instanceof Error ? e.message : 'Gagal memuat riwayat aktivitas.'))
      .finally(() => setLoading(false));
  }, [requestLogs]);

  useEffect(() => {
    const c = new AbortController();
    requestLogs(c.signal)
      .then((data) => {
        if (c.signal.aborted) return;
        setLogs(data);
        setAnchorNow(Date.now());
        setError('');
      })
      .catch((e) => {
        if (!c.signal.aborted) setError(e instanceof Error ? e.message : 'Gagal memuat riwayat aktivitas.');
      })
      .finally(() => {
        if (!c.signal.aborted) setLoading(false);
      });
    return () => c.abort();
  }, [requestLogs]);

  const filtered = useMemo(() => {
    const days = period === '1d' ? 1 : period === '7d' ? 7 : period === '30d' ? 30 : 0;
    const min = days ? anchorNow - days * 864e5 : from ? new Date(`${from}T00:00:00`).getTime() : -Infinity;
    const max = days ? Infinity : to ? new Date(`${to}T23:59:59.999`).getTime() : Infinity;
    return logs.filter((x) => {
      const t = new Date(x.created_at).getTime();
      return !Number.isNaN(t) && t >= min && t <= max;
    });
  }, [logs, period, from, to, anchorNow]);

  const list = showAll ? filtered : filtered.slice(0, 4);
  const pill = (active: boolean) => ({
    padding: '5px 11px', borderRadius: 8, fontSize: 12, fontWeight: 600, cursor: 'pointer',
    border: `1px solid ${active ? 'var(--primary, #0A6C44)' : '#e2e8f0'}`,
    background: active ? 'var(--primary, #0A6C44)' : '#fff',
    color: active ? 'var(--primary-foreground, #FFFFFF)' : '#334155',
  });

  return (
    <section aria-label="Riwayat Aktivitas Pengguna" style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: 12, padding: 16 }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 10, marginBottom: 10 }}>
        <h3 style={{ margin: 0, fontSize: 16, fontWeight: 700, color: '#0f172a' }}>Riwayat Aktivitas Pengguna</h3>
        <button type="button" onClick={handleReload} disabled={loading} style={{ padding: '6px 12px', borderRadius: 8, border: '1px solid #cbd5e1', background: 'var(--accent, #ECF7F1)', color: 'var(--accent-foreground, #0A6C44)', fontSize: 12, fontWeight: 600, cursor: 'pointer' }}>
          {loading ? 'Memuat...' : 'Muat Ulang'}
        </button>
      </div>

      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, marginBottom: 12 }}>
        {([['1d', '1 Hari'], ['7d', '7 Hari'], ['30d', '30 Hari Terakhir'], ['custom', 'Rentang Periode']] as const).map(([k, label]) => (
          <button key={k} type="button" style={pill(period === k)} onClick={() => { setPeriod(k); setShowAll(false); }}>{label}</button>
        ))}
        {period === 'custom' && (
          <>
            <input type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} style={{ padding: '4px 8px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 12 }} />
            <input type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} style={{ padding: '4px 8px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 12 }} />
          </>
        )}
      </div>

      {loading && <p style={{ margin: 0, fontSize: 13, color: '#64748b' }}>Memuat riwayat aktivitas...</p>}
      {!loading && error && <p style={{ margin: 0, fontSize: 13, color: '#dc2626' }}>{error}</p>}
      {!loading && !error && list.length === 0 && <p style={{ margin: 0, fontSize: 13, color: '#64748b' }}>Belum ada aktivitas pada periode ini.</p>}

      {!loading && !error && list.length > 0 && (
        <ul style={{ display: 'grid', gap: 8, padding: 0, margin: 0, listStyle: 'none' }}>
          {list.map((item) => (
            <li key={item.id} style={{ padding: '10px 14px', border: '1px solid #e2e8f0', borderRadius: 10 }}>
              <div style={{ fontWeight: 600, fontSize: 14, color: '#0f172a' }}>{item.description}</div>
              <div style={{ fontSize: 12, color: '#64748b', marginTop: 2 }}>
                {item.action} · {item.actor_email || 'Akun'} · {new Date(item.created_at).toLocaleString('id-ID')}
              </div>
            </li>
          ))}
        </ul>
      )}

      {filtered.length > 4 && (
        <button type="button" onClick={() => setShowAll((v) => !v)} style={{ marginTop: 10, padding: '7px 14px', borderRadius: 8, border: '1px solid #e2e8f0', background: '#fff', fontSize: 13, fontWeight: 600, cursor: 'pointer' }}>
          {showAll ? 'Tampilkan Lebih Sedikit' : `Tampilkan Semua (${filtered.length})`}
        </button>
      )}
    </section>
  );
}