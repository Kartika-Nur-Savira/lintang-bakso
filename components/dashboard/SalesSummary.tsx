import {
  Award,
  Receipt,
  Wallet,
} from 'lucide-react';

import type { SalesData } from '@/lib/types';

interface SalesSummaryProps {
  data: SalesData | null;
  loading: boolean;
}

const formatRupiah = (value: number) =>
  new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(value);

function MiniSparkline({ variant = 'a' }: { variant?: 'a' | 'b' }) {
  const path =
    variant === 'a'
      ? 'M2 34 C14 26, 20 28, 32 19 C42 12, 52 20, 62 10 L76 4'
      : 'M2 32 C16 30, 22 18, 34 21 C46 24, 54 11, 66 9 L76 5';

  return (
    <svg
      width="82"
      height="42"
      viewBox="0 0 80 40"
      fill="none"
      aria-hidden="true"
    >
      <path
        d={`${path} L76 38 L2 38 Z`}
        fill="rgba(10, 108, 68, 0.08)"
      />
      <path
        d={path}
        stroke="#0A6C44"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="76" cy={variant === 'a' ? 4 : 5} r="3" fill="#0A6C44" />
    </svg>
  );
}

function BaksoIllustration() {
  return (
    <svg
      width="68"
      height="58"
      viewBox="0 0 72 64"
      fill="none"
      aria-hidden="true"
    >
      <ellipse cx="36" cy="54" rx="18" ry="4" fill="#E2E8F0" />
      <path
        d="M12 28 C12 45, 22 52, 36 52 C50 52, 60 45, 60 28 Z"
        fill="#FFFFFF"
        stroke="#0F172A"
        strokeWidth="1.8"
      />
      <path
        d="M15 36 Q36 41 57 36"
        stroke="#0A6C44"
        strokeWidth="2"
        fill="none"
      />
      <ellipse
        cx="36"
        cy="28"
        rx="24"
        ry="7"
        fill="#FEF3C7"
        stroke="#0F172A"
        strokeWidth="1.6"
      />
      <circle cx="28" cy="25" r="6" fill="#A16207" stroke="#0F172A" strokeWidth="1.4" />
      <circle cx="40" cy="24" r="6.5" fill="#92400E" stroke="#0F172A" strokeWidth="1.4" />
      <circle cx="48" cy="28" r="5" fill="#B45309" stroke="#0F172A" strokeWidth="1.4" />
      <path
        d="M21 28 Q26 22 33 27"
        stroke="#16A34A"
        strokeWidth="2.5"
        strokeLinecap="round"
      />
      <circle cx="35" cy="29" r="2" fill="#16A34A" />
      <line x1="48" y1="10" x2="62" y2="18" stroke="#78350F" strokeWidth="2.2" strokeLinecap="round" />
      <line x1="51" y1="7" x2="64" y2="14" stroke="#78350F" strokeWidth="2.2" strokeLinecap="round" />
    </svg>
  );
}

export default function SalesSummary({
  data,
  loading,
}: SalesSummaryProps) {
  const hasData = Boolean(data && data.sales.length > 0);

  const aggregatedTopMenu =
    hasData && data
      ? (() => {
          const totals = new Map<string, { menuName: string; quantity: number }>();
          for (const item of data.sales) {
            const qty = Number(item.quantity) || 0;
            if (qty <= 0) continue;
            const key = item.menuId || item.menuName;
            const prev = totals.get(key);
            totals.set(key, {
              menuName: item.menuName,
              quantity: (prev?.quantity ?? 0) + qty,
            });
          }
          let best: { menuName: string; quantity: number } | null = null;
          for (const entry of totals.values()) {
            if (!best || entry.quantity > best.quantity) {
              best = entry;
            }
          }
          return best;
        })()
      : null;

  const topMenu = data?.summary?.topMenu ?? aggregatedTopMenu;

  const summaryData = [
    {
      title: 'Total Penjualan',
      value: data ? formatRupiah(data.summary.totalRevenue) : '—',
      description: loading
        ? 'Memuat data...'
        : data
          ? 'Omzet periode terpilih'
          : 'Data belum tersedia',
      icon: Wallet,
      mutedDesc: !data,
      visual: <MiniSparkline variant="a" />,
    },
    {
      title: 'Total Porsi Terjual',
      value: data ? data.summary.totalPortions.toLocaleString('id-ID') : '—',
      description: loading
        ? 'Memuat data...'
        : data
          ? 'Porsi periode terpilih'
          : 'Data belum tersedia',
      icon: Receipt,
      mutedDesc: !data,
      visual: <MiniSparkline variant="b" />,
    },
    {
      title: 'Menu Terlaris',
      value: topMenu?.menuName ?? '—',
      description: topMenu
        ? `${topMenu.quantity.toLocaleString('id-ID')} porsi terjual`
        : 'Belum ada data menu',
      icon: Award,
      mutedDesc: true,
      visual: <BaksoIllustration />,
    },
  ];

  return (
    <section className="sales-summary-grid">
      {summaryData.map((item) => {
        const Icon = item.icon;

        return (
          <article
            key={item.title}
            className="sales-summary-card sales-summary-card--visual"
          >
            <div className="sales-summary-card-body">
              <div className="sales-summary-icon">
                <Icon size={17} strokeWidth={2} />
              </div>

              <p className="sales-summary-label">{item.title}</p>

              <h3 className="sales-summary-value">
                {loading && !data ? (
                  <span
                    className="dashboard-skeleton dashboard-skeleton--value"
                    aria-label="Memuat data"
                  />
                ) : (
                  item.value
                )}
              </h3>

              <p
                className={`sales-summary-description ${
                  item.mutedDesc ? 'sales-summary-description--muted' : ''
                }`}
              >
                {loading && !data ? (
                  <span
                    className="dashboard-skeleton dashboard-skeleton--description"
                    aria-hidden="true"
                  />
                ) : (
                  item.description
                )}
              </p>
            </div>

            <div className="sales-summary-card-visual">{item.visual}</div>
          </article>
        );
      })}
    </section>
  );
}
