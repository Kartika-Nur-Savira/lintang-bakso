const fs = require('fs');
const { createClient } = require('@supabase/supabase-js');

function env() {
  const out = {};
  for (const line of fs.readFileSync('.env.local', 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([^#=\s]+)\s*=\s*(.*)$/);
    if (m) out[m[1]] = m[2].trim().replace(/^["']|["']$/g, '');
  }
  return out;
}

async function main() {
  const e = env();
  const db = createClient(e.NEXT_PUBLIC_SUPABASE_URL, e.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false }
  });

  const all = [];
  for (let start = 0; ; start += 1000) {
    const { data, error } = await db
      .from('daily_sales')
      .select('sale_date, menu_id, quantity, status, menus!inner(name, price)')
      .eq('status', 'sale')
      .gte('sale_date', '2026-10-05')
      .lte('sale_date', '2026-10-11')
      .order('sale_date', { ascending: true })
      .range(start, start + 999);

    if (error) throw error;
    all.push(...(data || []));
    if (!data || data.length < 1000) break;
  }

  if (!all.length) throw new Error('Data penjualan tidak ditemukan.');

  const shifted = all.map(r => ({
    ...r,
    sale_date: new Date(Date.parse(r.sale_date + 'T00:00:00Z') + 44 * 86400000)
      .toISOString().slice(0, 10)
  }));

  const dates = [...new Set(shifted.map(r => r.sale_date))].sort();
  const menus = new Map();

  for (const r of shifted) {
    const m = menus.get(r.menu_id) || {
      menu_id: r.menu_id,
      menu_name: r.menus?.name || 'Tidak diketahui',
      price: Number(r.menus?.price) || 0,
      total7: 0
    };
    m.total7 += Number(r.quantity) || 0;
    menus.set(r.menu_id, m);
  }

  const predictions = [...menus.values()].map(m => {
    const avg = dates.length >= 7 ? m.total7 / 7 : m.total7 / dates.length;
    const qty = Math.max(0, Math.round(avg));
    return {
      menu_id: m.menu_id,
      menu_name: m.menu_name,
      total_quantity: m.total7,
      average_daily: avg,
      predicted_quantity: qty,
      lower_bound: Math.round(qty * 0.85),
      upper_bound: Math.round(qty * 1.15),
      estimated_revenue: qty * m.price
    };
  });

  const result = {
    source_period: '2026-10-05 sampai 2026-10-11',
    simulated_period: '2026-11-18 sampai 2026-11-24',
    target_date: '2026-11-25',
    total_rows: all.length,
    dates,
    distinct_dates: dates.length,
    cold_start: dates.length < 28,
    model: dates.length < 28 ? 'moving_average_7d_fallback' : 'moving_average_7d',
    daily_row_counts: dates.map(d => ({
      date: d,
      rows: shifted.filter(r => r.sale_date === d).length
    })),
    predictions,
    shifted_sales: shifted
  };

  fs.writeFileSync('forecast-simulation-2026-11-25.json', JSON.stringify(result, null, 2));
  console.log('TOTAL BARIS:', all.length);
  console.log('TANGGAL:', dates.join(', '));
  console.log('JUMLAH TANGGAL:', dates.length);
  console.log('JUMLAH MENU:', predictions.length);
  console.log('MODEL:', result.model);
  console.log('FILE: forecast-simulation-2026-11-25.json');
}

main().catch(e => {
  console.error('GAGAL:', e.message);
  process.exitCode = 1;
});
