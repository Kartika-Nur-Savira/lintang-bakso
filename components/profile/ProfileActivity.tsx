'use client';

import { useEffect, useState } from 'react';

interface ActivityLogItem {
  id: string;
  action: string;
  entity_type: string;
  description?: string | null;
  created_at: string;
}

export default function ProfileActivity() {
  const [logs, setLogs] = useState<ActivityLogItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    const controller = new AbortController();

    async function loadLogs() {
      try {
        const res = await fetch('/api/activity-logs?limit=25', {
          credentials: 'include',
          signal: controller.signal,
        });
        if (!res.ok) {
          throw new Error('Gagal memuat log aktivitas.');
        }
        const data = await res.json();
        if (!controller.signal.aborted) {
          setLogs(Array.isArray(data?.data) ? data.data : Array.isArray(data?.logs) ? data.logs : []);
          setError('');
        }
      } catch (err) {
        if (controller.signal.aborted) return;
        setError(err instanceof Error ? err.message : 'Gagal memuat log aktivitas.');
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    }

    void loadLogs();
    return () => controller.abort();
  }, []);

  if (loading) {
    return <p className="text-sm text-gray-500">Memuat riwayat aktivitas...</p>;
  }

  if (error) {
    return <p className="text-sm text-red-600">{error}</p>;
  }

  if (logs.length === 0) {
    return <p className="text-sm text-gray-500">Belum ada aktivitas tercatat.</p>;
  }

  return (
    <ul className="space-y-2 text-sm">
      {logs.map((item) => (
        <li key={item.id} className="rounded border p-3">
          <div className="font-medium">{item.description || item.action}</div>
          <div className="text-xs text-gray-500">
            {item.entity_type} · {new Date(item.created_at).toLocaleString('id-ID')}
          </div>
        </li>
      ))}
    </ul>
  );
}