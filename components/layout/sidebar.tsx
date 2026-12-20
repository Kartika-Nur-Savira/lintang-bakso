'use client';

import { useEffect, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  Boxes,
  House,
  ShoppingBag,
  Target,
  TrendingUp,
  UserRound,
  Upload,
  X,
} from 'lucide-react';
import { getCurrentSessionUser } from '@/lib/services/session.service';
import { createClient } from '@/lib/supabase/client';
import type { UserRole } from '@/lib/types';

type SidebarProps = {
  isOpen: boolean;
  onClose: () => void;
  userRole?: UserRole;
};

const navigation: Array<{
  label: string;
  href: string;
  icon: typeof House;
  roles: UserRole[];
}> = [
  { label: 'Beranda', href: '/dashboard', icon: House, roles: ['owner', 'kitchen_staff'] },
  { label: 'Data Penjualan', href: '/sales', icon: Upload, roles: ['owner'] },
  { label: 'Proyeksi Demand', href: '/forecasting', icon: TrendingUp, roles: ['owner'] },
  { label: 'Radar Tren', href: '/trends', icon: Target, roles: ['owner'] },
  { label: 'Stok', href: '/inventory', icon: Boxes, roles: ['owner', 'kitchen_staff'] },
  { label: 'Smart Belanja', href: '/shopping', icon: ShoppingBag, roles: ['owner', 'kitchen_staff'] },
];

const SIDEBAR_ROLE_STORAGE_KEY = 'bl_sidebar_role';

function isOwnerOnlyPath(pathname: string): boolean {
  return (
    pathname === '/sales' ||
    pathname.startsWith('/sales/') ||
    pathname === '/forecasting' ||
    pathname.startsWith('/forecasting/') ||
    pathname === '/trends' ||
    pathname.startsWith('/trends/') ||
    pathname === '/profile/staff' ||
    pathname.startsWith('/profile/staff/')
  );
}


function writeStoredSidebarRole(nextRole: UserRole | null) {
if (typeof window === 'undefined') return;

  try {
    if (nextRole) {
      window.sessionStorage.setItem(SIDEBAR_ROLE_STORAGE_KEY, nextRole);
    } else {
      window.sessionStorage.removeItem(SIDEBAR_ROLE_STORAGE_KEY);
    }
  } catch {
    // Abaikan jika sessionStorage dibatasi oleh browser
  }
}

export default function Sidebar({ isOpen, onClose, userRole }: SidebarProps) {
  const pathname = usePathname();
  // Inisialisasi deterministik agar cocok antara SSR dan hydration client (tanpa Hydration Error).
  const [role, setRole] = useState<UserRole | null>(
    () => userRole ?? (isOwnerOnlyPath(pathname) ? 'owner' : null),
  );

  useEffect(() => {
    if (userRole) {
      writeStoredSidebarRole(userRole);
    }
  }, [userRole]);

  useEffect(() => {
    const supabase = createClient();
    let active = true;
    let requestId = 0;

    const loadRole = async () => {
      const currentRequestId = ++requestId;

      try {
        const user = await getCurrentSessionUser();
        if (active && currentRequestId === requestId) {
          writeStoredSidebarRole(user.role);
          setRole(user.role);
        }
      } catch (error) {
        // Pertahankan role terakhir yang valid bila sinyal/jaringan sedang bermasalah
        if (active && currentRequestId === requestId) {
          console.error('[Sidebar] Failed to load current user role:', error);
        }
      }
    };

    void loadRole();

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'INITIAL_SESSION') {
        return;
      }

      if (event === 'SIGNED_OUT') {
        requestId += 1;
        writeStoredSidebarRole(null);
        setRole(null);
        return;
      }

      if (!session) {
        return;
      }

      void loadRole();
    });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, []);

  const effectiveRole: UserRole | null =
    role ?? (isOwnerOnlyPath(pathname) ? 'owner' : null);

  const visibleNavigation =
    effectiveRole === 'kitchen_staff'
      ? navigation.filter((item) => item.roles.includes('kitchen_staff'))
      : effectiveRole === 'owner'
        ? navigation
        : [];

  const isActive = (href: string) =>
    href === '/dashboard'
      ? pathname === href
      : pathname === href || pathname.startsWith(`${href}/`);

  const profileActive = isActive('/profile');

  const handleNavClick = () => {
    if (typeof window !== 'undefined' && window.matchMedia('(max-width: 1024px)').matches) {
      onClose();
    }
  };

  return (
    <>
      {isOpen && (
        <div
          className="sidebar-backdrop"
          onClick={onClose}
          aria-hidden="true"
        />
      )}

      <aside
        aria-label="Sidebar navigasi"
        className={`app-sidebar ${
          isOpen ? 'app-sidebar--open' : 'app-sidebar--closed'
        }`}
      >
        <div
          className={`sidebar-brand ${
            !isOpen ? 'sidebar-brand--closed' : ''
          }`}
        >
          <Link
            href="/dashboard"
            title="Bakso Lintang"
            onClick={handleNavClick}
            className="sidebar-brand-link"
          >
            <div className="sidebar-brand-icon">
              <Image
                src="/logo-lintang.jpg"
                alt="Logo Bakso Lintang"
                width={38}
                height={38}
                className="sidebar-brand-logo-img"
                priority
              />
            </div>

            {isOpen && (
              <div className="sidebar-brand-text">
                <h2 className="sidebar-brand-title">Bakso Lintang</h2>
                <p className="sidebar-brand-description">
                  Inventory Forecasting
                </p>
              </div>
            )}
          </Link>

          {isOpen && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Tutup menu navigasi"
              className="sidebar-close-button"
            >
              <X size={18} strokeWidth={2} />
            </button>
          )}
        </div>

        <nav className="sidebar-navigation" aria-label="Navigasi utama">
          {isOpen && (
            <span className="sidebar-section-label">MENU UTAMA</span>
          )}

          {visibleNavigation.map((item) => {
            const Icon = item.icon;
            const active = isActive(item.href);

            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={handleNavClick}
                title={!isOpen ? item.label : undefined}
                aria-current={active ? 'page' : undefined}
                className={`sidebar-link ${
                  !isOpen ? 'sidebar-link--closed' : ''
                } ${active ? 'sidebar-link--active' : ''}`}
              >
                <Icon
                  size={18}
                  strokeWidth={active ? 2.2 : 1.85}
                  className="sidebar-link-icon"
                />

                {isOpen && <span className="sidebar-link-label">{item.label}</span>}
              </Link>
            );
          })}
        </nav>

        <div className="sidebar-bottom">
          <Link
            href="/profile"
            onClick={handleNavClick}
            title={!isOpen ? 'Profil' : undefined}
            aria-current={profileActive ? 'page' : undefined}
            className={`sidebar-link ${
              !isOpen ? 'sidebar-link--closed' : ''
            } ${profileActive ? 'sidebar-link--active' : ''}`}
          >
            <UserRound
              size={18}
              strokeWidth={profileActive ? 2.2 : 1.85}
              className="sidebar-link-icon"
            />

            {isOpen && <span className="sidebar-link-label">Profil</span>}
          </Link>
        </div>
      </aside>
    </>
  );
}
