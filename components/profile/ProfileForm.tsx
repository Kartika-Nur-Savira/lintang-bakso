'use client';

import {useState, useEffect} from 'react';
import { useRouter } from 'next/navigation';
import {
  BookOpen,
  Settings,
  LockKeyhole,
  Mail,
  KeyRound,
  Trash2,
  LogOut,
  ShieldCheck,
  ChevronRight,
  Info,
} from 'lucide-react';
import type { User } from '@/lib/types';

type Section = 'guide' | 'settings';

interface ProfileFormProps {
  user: User | null;
}

export default function ProfileForm({ user }: ProfileFormProps) {
  const router = useRouter();
  const isKitchenStaff = user?.role === 'kitchen_staff';

  const [activeSection, setActiveSection] = useState<Section>('settings');
  const [activeDialog, setActiveDialog] = useState<string | null>(null);
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const [logoutError, setLogoutError] = useState('');
  const [deleteEmail, setDeleteEmail] = useState('');
  const [deletePassword, setDeletePassword] = useState('');
  const [isDeletingAccount, setIsDeletingAccount] = useState(false);
  const [deleteError, setDeleteError] = useState('');

  const [newEmail, setNewEmail] = useState('');
  const [emailPassword, setEmailPassword] = useState('');
  const [isUpdatingEmail, setIsUpdatingEmail] = useState(false);
  const [emailError, setEmailError] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [isUpdatingPassword, setIsUpdatingPassword] = useState(false);
  const [passwordError, setPasswordError] = useState('');
  const [statusNotice, setStatusNotice] = useState('');
  interface ActivityLogItem {
    id: string;
    actor_email: string | null;
    actor_role: string | null;
    action: string;
    entity_type: string;
    description: string;
    created_at: string;
  }
  const [activityLogs, setActivityLogs] = useState<ActivityLogItem[]>([]);
  const [loadingLogs, setLoadingLogs] = useState(false);
  const [logsError, setLogsError] = useState('');
  const [showAllLogs, setShowAllLogs] = useState(false);
  const [logsReloadKey, setLogsReloadKey] = useState(0);

  useEffect(() => {
    if (activeSection !== 'guide') return;
    const controller = new AbortController();
    let active = true;

    fetch('/api/activity-logs?limit=25', {
      credentials: 'include',
      signal: controller.signal,
    })
      .then(async (res) => {
        const json = await res.json().catch(() => null);
        if (!res.ok || !json?.success) {
          throw new Error(json?.message || 'Gagal memuat riwayat aktivitas.');
        }
        if (active && Array.isArray(json.data)) {
          setActivityLogs(json.data as ActivityLogItem[]);
          setLogsError('');
        }
      })
      .catch((err) => {
        if (controller.signal.aborted || !active) return;
        setLogsError(err instanceof Error ? err.message : 'Gagal memuat riwayat aktivitas.');
      })
      .finally(() => {
        if (active) setLoadingLogs(false);
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [activeSection, logsReloadKey]);

  const resetDialogStates = () => {
    setLogoutError('');
    setDeleteError('');
    setEmailError('');
    setPasswordError('');
    setEmailPassword('');
    setCurrentPassword('');
    setNewPassword('');
    setConfirmNewPassword('');
  };

  const handleChangeEmail = async () => {
    const trimmedEmail = newEmail.trim().toLowerCase();
    setEmailError('');
    setStatusNotice('');

    if (!trimmedEmail || !emailPassword) {
      setEmailError('Email baru dan password saat ini wajib diisi.');
      return;
    }

    if (user?.email && trimmedEmail === user.email.toLowerCase()) {
      setEmailError('Email baru harus berbeda dari email saat ini.');
      return;
    }

    setIsUpdatingEmail(true);
    try {
      const response = await fetch('/api/auth/change-email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ email: trimmedEmail, password: emailPassword }),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok || !result?.success) {
        throw new Error(result?.message || 'Gagal memperbarui email.');
      }
      setStatusNotice(
        result.message || 'Permintaan ubah email terkirim. Cek email untuk verifikasi.',
      );
      setNewEmail('');
      setEmailPassword('');
      setActiveDialog(null);
      router.refresh();
    } catch (error) {
      setEmailError(error instanceof Error ? error.message : 'Gagal memperbarui email.');
    } finally {
      setIsUpdatingEmail(false);
    }
  };

  const handleChangePassword = async () => {
    setPasswordError('');
    setStatusNotice('');

    if (!currentPassword || !newPassword || !confirmNewPassword) {
      setPasswordError('Semua field password wajib diisi.');
      return;
    }
    if (newPassword.length < 8) {
      setPasswordError('Password baru minimal 8 karakter.');
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setPasswordError('Konfirmasi password baru tidak sesuai.');
      return;
    }

    setIsUpdatingPassword(true);
    try {
      const response = await fetch('/api/auth/change-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok || !result?.success) {
        throw new Error(result?.message || 'Gagal memperbarui password.');
      }
      setStatusNotice(result.message || 'Password berhasil diperbarui.');
      setCurrentPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
      setActiveDialog(null);
      router.refresh();
    } catch (error) {
      setPasswordError(error instanceof Error ? error.message : 'Gagal memperbarui password.');
    } finally {
      setIsUpdatingPassword(false);
    }
  };

  const allSettings = [
    {
      title: 'Ubah Email',
      description: 'Perbarui alamat email akun',
      icon: Mail,
      action: 'email',
      href: undefined as string | undefined,
    },
    {
      title: 'Ubah Password',
      description: 'Perbarui kata sandi akun',
      icon: KeyRound,
      action: 'password',
      href: undefined as string | undefined,
    },
    {
      title: 'Keluar dari Akun',
      description: 'Akhiri sesi penggunaan akun',
      icon: LogOut,
      action: 'logout',
      href: undefined as string | undefined,
    },
    {
      title: 'Hapus Akun',
      description: 'Penghapusan akun secara permanen',
      icon: Trash2,
      action: 'delete',
      href: undefined as string | undefined,
    },
  ];

  // Untuk Kitchen Staff, hanya tampilkan opsi Keluar dari Akun.
  const settings = isKitchenStaff
    ? allSettings.filter((item) => item.action === 'logout')
    : allSettings;

  const handleLogout = async () => {
    setIsLoggingOut(true);
    setLogoutError('');

    try {
      const response = await fetch('/api/auth/logout', {
        method: 'POST',
        credentials: 'include',
      });

      const result = await response.json();

      if (!response.ok || !result.success) {
        throw new Error(result.message || 'Logout gagal.');
      }

      setActiveDialog(null);
      router.replace('/login');
      router.refresh();
    } catch (error) {
      setLogoutError(
        error instanceof Error ? error.message : 'Logout gagal.',
      );
    } finally {
      setIsLoggingOut(false);
    }
  };

  const handleDeleteAccount = async () => {
    setIsDeletingAccount(true);
    setDeleteError('');

    try {
      const response = await fetch('/api/auth/delete-account', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          email: deleteEmail.trim(),
          password: deletePassword,
        }),
      });

      const result = await response.json().catch(() => null);
      if (!response.ok || !result?.success) {
        throw new Error(
          result?.error?.message ||
            result?.message ||
            'Gagal menghapus akun.',
        );
      }

      setActiveDialog(null);
      router.replace('/login');
      router.refresh();
    } catch (error) {
      setDeleteError(
        error instanceof Error
          ? error.message
          : 'Gagal menghapus akun.',
      );
    } finally {
      setIsDeletingAccount(false);
    }
  };

  return (
    <section className="profile-form">
      <div className="profile-tabs">
        <button
          type="button"
          className={activeSection === 'settings' ? 'active' : ''}
          onClick={() => setActiveSection('settings')}
        >
          <Settings size={17} />
          Pengaturan Akun
        </button>

        <button
          type="button"
          className={activeSection === 'guide' ? 'active' : ''}
          onClick={() => setActiveSection('guide')}
        >
          <BookOpen size={17} />
          Panduan & Sistem
        </button>
      </div>

      {activeSection === 'guide' && (
        <div className="profile-section-content">
          <div className="profile-section-heading">
            <h2>Panduan & Aktivitas</h2>
            <p>Informasi penggunaan dan keamanan akun Bakso Lintang.</p>
          </div>

          <div className="profile-guide-list">
            <article className="profile-guide-item">
              <div className="profile-guide-icon">
                <ShieldCheck size={22} />
              </div>
              <div>
                <h3>Keamanan Akun</h3>
                <p>
              {activeDialog === 'email' &&
                'Masukkan password untuk mengonfirmasi perubahan email.'}
              {activeDialog === 'password' &&
                'Masukkan password saat ini untuk melanjutkan.'}
                  Jaga kerahasiaan email dan password. Jangan membagikan
                  informasi login kepada orang lain.
                </p>
              </div>
            </article>

            <article className="profile-guide-item">
              <div className="profile-guide-icon">
                <LockKeyhole size={22} />
              </div>
              <div>
                <h3>Pengelolaan Akun</h3>
                <p>
                  Pastikan informasi akun selalu sesuai agar memudahkan
                  pengelolaan akses pengguna.
                </p>
              </div>
            </article>

            <article className="profile-guide-item">
              <div className="profile-guide-icon">
                <Info size={22} />
              </div>
              <div>
                <h3>Informasi Sistem</h3>
                <p>Bakso Lintang — Sistem manajemen operasional.</p>
                <p>Versi aplikasi: Informasi belum tersedia.</p>
              </div>
            </article>
          
            <article className="profile-guide-item">
              <div style={{ width: "100%" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, marginBottom: 8 }}>
                  <h3 style={{ margin: 0 }}>Riwayat Aktivitas Akun</h3>
                  <button type="button" className="profile-dialog-cancel" style={{ minHeight: 32, padding: "4px 12px", fontSize: 12 }} onClick={() => setLogsReloadKey((k) => k + 1)} disabled={loadingLogs}>
                    {loadingLogs ? 'Memuat...' : 'Muat Ulang'}
                  </button>
                </div>
                {loadingLogs && <p>Memuat catatan aktivitas dari database...</p>}
                {!loadingLogs && logsError && <p className="profile-dialog-warning">{logsError}</p>}
                {!loadingLogs && !logsError && activityLogs.length === 0 && (
                  <p>Belum ada catatan aktivitas tersimpan di database.</p>
                )}
                {!loadingLogs && !logsError && activityLogs.length > 0 && (
                  <>
                    <ul style={{ display: "grid", gap: 8, padding: 0, margin: 0, listStyle: "none" }}>
                      {(showAllLogs ? activityLogs : activityLogs.slice(0, 4)).map((item) => (
                        <li key={item.id} style={{ padding: "10px 12px", border: "1px solid #e2e8f0", borderRadius: 10 }}>
                          <div style={{ fontWeight: 600, fontSize: 14 }}>{item.description}</div>
                          <div style={{ fontSize: 12, color: "#64748b", marginTop: 2 }}>
                            {item.action} ? {item.actor_email || 'Akun'} ? {new Date(item.created_at).toLocaleString('id-ID')}
                          </div>
                        </li>
                      ))}
                    </ul>
                    {activityLogs.length > 4 && (
                      <button type="button" className="profile-dialog-cancel" style={{ marginTop: 10 }} onClick={() => setShowAllLogs((v) => !v)}>
                        {showAllLogs ? 'Tampilkan Lebih Sedikit' : `Tampilkan Semua (${activityLogs.length})`}
                      </button>
                    )}
                  </>
                )}
              </div>
            </article>
          </div>

        </div>
      )}

      {activeSection === 'settings' && (
        <div className="profile-section-content">
          <div className="profile-section-heading">
            <h2>Pengaturan Akun</h2>
            {statusNotice && (
              <p className="profile-dialog-notice">{statusNotice}</p>
            )}
            <p>Kelola informasi dan keamanan akunmu.</p>
          </div>

          <div className="profile-settings-list">
            {settings.map((item) => {
              const Icon = item.icon;

              return (
                <button
                  type="button"
                  className={`profile-setting-item ${
                    item.action === 'delete'
                      ? 'profile-setting-item--danger'
                      : item.action === 'logout'
                        ? 'profile-setting-item--warning'
                        : ''
                  }`}
                  key={item.action}
                  onClick={() => {
                    if (item.href) {
                      router.push(item.href);
                      return;
                    }

                    setLogoutError('');
                    setDeleteError('');
                    setActiveDialog(item.action);
                  }}
                >
                  <div className="profile-setting-icon">
                    <Icon size={20} />
                  </div>

                  <div className="profile-setting-text">
                    <strong>{item.title}</strong>
                    <span>{item.description}</span>
                  </div>

                  <ChevronRight size={19} />
                </button>
              );
            })}
          </div>
        </div>
      )}

      {activeDialog && (
        <div
          className="profile-dialog-overlay"
          onClick={() => {
            if (!isLoggingOut && !isDeletingAccount && !isUpdatingEmail && !isUpdatingPassword) {
              setActiveDialog(null);
              resetDialogStates();
            }
          }}
        >
          <div className="profile-dialog" onClick={(e) => e.stopPropagation()}>
            <h3>
              {activeDialog === 'email' && 'Ubah Email'}
              {activeDialog === 'password' && 'Ubah Password'}
              {activeDialog === 'logout' && 'Konfirmasi Keluar'}
              {activeDialog === 'delete' && 'Konfirmasi Hapus Akun'}
            </h3>

            <p>
              {activeDialog === 'email' &&
                'Masukkan email baru dan password saat ini untuk mengonfirmasi.'}
              {activeDialog === 'password' &&
                'Masukkan password saat ini serta password baru (minimal 8 karakter).'}
              {activeDialog === 'logout' &&
                'Apakah kamu yakin ingin keluar dari akun?'}
              {activeDialog === 'delete' &&
                'Penghapusan akun bersifat permanen dan tidak dapat dibatalkan. Masukkan email dan password untuk konfirmasi.'}
            </p>

            {activeDialog === 'email' && (
              <>
                <input
                  type="email"
                  placeholder="Email baru"
                  className="profile-dialog-input"
                  value={newEmail}
                  onChange={(event) => setNewEmail(event.target.value)}
                />
                <input
                  type="password"
                  placeholder="Password saat ini"
                  className="profile-dialog-input"
                  value={emailPassword}
                  onChange={(event) => setEmailPassword(event.target.value)}
                />
                {emailError && <p className="profile-dialog-warning">{emailError}</p>}
              </>
            )}

            {activeDialog === 'password' && (
              <>
                <input
                  type="password"
                  placeholder="Password saat ini"
                  className="profile-dialog-input"
                  value={currentPassword}
                  onChange={(event) => setCurrentPassword(event.target.value)}
                />
                <input
                  type="password"
                  placeholder="Password baru"
                  className="profile-dialog-input"
                  value={newPassword}
                  onChange={(event) => setNewPassword(event.target.value)}
                />
                <input
                  type="password"
                  placeholder="Konfirmasi password baru"
                  className="profile-dialog-input"
                  value={confirmNewPassword}
                  onChange={(event) => setConfirmNewPassword(event.target.value)}
                />
                {passwordError && <p className="profile-dialog-warning">{passwordError}</p>}
              </>
            )}

            {activeDialog === 'delete' && (
              <>
                <input
                  type="email"
                  placeholder="Email akun"
                  className="profile-dialog-input"
                  value={deleteEmail}
                  onChange={(event) => setDeleteEmail(event.target.value)}
                />
                <input
                  type="password"
                  placeholder="Password"
                  className="profile-dialog-input"
                  value={deletePassword}
                  onChange={(event) => setDeletePassword(event.target.value)}
                />
              </>
            )}

            {activeDialog === 'logout' && logoutError && (
              <p className="profile-dialog-warning">{logoutError}</p>
            )}
            {activeDialog === 'delete' && deleteError && (
              <p className="profile-dialog-warning">{deleteError}</p>
            )}

            <div className="profile-dialog-actions">
              <button
                type="button"
                className="profile-dialog-cancel"
                disabled={isLoggingOut || isDeletingAccount || isUpdatingEmail || isUpdatingPassword}
                onClick={() => {
                  setActiveDialog(null);
                  resetDialogStates();
                }}
              >
                Batal
              </button>
              <button
                type="button"
                className="profile-dialog-confirm"
                disabled={isLoggingOut || isDeletingAccount || isUpdatingEmail || isUpdatingPassword}
                onClick={() => {
                  if (activeDialog === 'email') return void handleChangeEmail();
                  if (activeDialog === 'password') return void handleChangePassword();
                  if (activeDialog === 'logout') return void handleLogout();
                  if (activeDialog === 'delete') return void handleDeleteAccount();
                }}
              >
                {activeDialog === 'email'
                  ? isUpdatingEmail ? 'Menyimpan...' : 'Simpan Email'
                  : activeDialog === 'password'
                    ? isUpdatingPassword ? 'Menyimpan...' : 'Simpan Password'
                    : activeDialog === 'logout'
                      ? isLoggingOut ? 'Sedang Keluar...' : 'Keluar'
                      : isDeletingAccount ? 'Menghapus...' : 'Hapus Akun'}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
