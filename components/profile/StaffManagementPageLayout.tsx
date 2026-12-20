'use client';

import { useEffect, useState } from 'react';
import type { ChangeEvent, FormEvent } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import {
  ArrowLeft,
  Camera,
  Eye,
  EyeOff,
  Info,
  Trash2,
  User as UserIcon,
  UserPlus,
  Users,
} from 'lucide-react';
import type { User } from '@/lib/types';
import Sidebar from '@/components/layout/sidebar';
import Header from '@/components/layout/header';
import { useSidebar } from '@/hooks/use-sidebar';

interface StaffManagementPageLayoutProps {
  user: User;
}

interface StaffAccount {
  id: string;
  name: string;
  email: string;
  avatarUrl?: string | null;
}

const MAX_PHOTO_SIZE = 2 * 1024 * 1024; // 2 MB
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function StaffManagementPageLayout({
  user,
}: StaffManagementPageLayoutProps) {
  const { sidebarOpen, toggleSidebar, setSidebarOpen } = useSidebar();

  // Form pembuatan akun
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const [formError, setFormError] = useState('');
  const [formInfo, setFormInfo] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const [staffAccounts, setStaffAccounts] = useState<StaffAccount[]>([]);
  const [loadingStaff, setLoadingStaff] = useState(true);
  const [deleteTarget, setDeleteTarget] = useState<StaffAccount | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState('');

  useEffect(() => {
    let active = true;
    fetch('/api/staff', { credentials: 'include' })
      .then((res) => res.json())
      .then((result) => {
        if (active && result?.success && Array.isArray(result.data)) {
          setStaffAccounts(result.data as StaffAccount[]);
        }
      })
      .catch(() => {
        // biarkan kosong bila gagal memuat
      })
      .finally(() => {
        if (active) setLoadingStaff(false);
      });

    return () => {
      active = false;
    };
  }, []);

  // Bersihkan object URL preview agar tidak bocor memori.
  useEffect(() => {
    return () => {
      if (photoPreview) URL.revokeObjectURL(photoPreview);
    };
  }, [photoPreview]);

  const handlePhotoChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    setFormError('');
    if (!file) return;

    if (!file.type.startsWith('image/')) {
      setFormError('File foto harus berupa gambar (JPG, PNG, atau WebP).');
      return;
    }

    if (file.size > MAX_PHOTO_SIZE) {
      setFormError('Ukuran foto maksimal 2 MB.');
      return;
    }

    setPhotoFile(file);
    setPhotoPreview(URL.createObjectURL(file));
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) return;

    setFormError('');
    setFormInfo('');

    if (!name.trim()) {
      setFormError('Nama staff wajib diisi.');
      return;
    }

    if (!EMAIL_PATTERN.test(email.trim())) {
      setFormError('Format email belum benar.');
      return;
    }

    if (password.length < 8) {
      setFormError('Password minimal 8 karakter.');
      return;
    }
    const trimmedName = name.trim();
    const trimmedEmail = email.trim().toLowerCase();

    try {
      setSubmitting(true);
      const formData = new FormData();
      formData.append('name', trimmedName);
      formData.append('email', trimmedEmail);
      formData.append('password', password);
      if (photoFile) {
        formData.append('avatar', photoFile);
      }

      const response = await fetch('/api/staff', {
        method: 'POST',
        body: formData,
      });
      const result = await response.json().catch(() => null);
      if (!response.ok || !result?.success) {
        throw new Error(result?.message || 'Gagal membuat akun staff.');
      }

      if (result.data) {
        setStaffAccounts((prev) => [result.data as StaffAccount, ...prev]);
      }
      setName('');
      setEmail('');
      setPassword('');
      setPhotoFile(null);
      setPhotoPreview(null);
      setFormInfo('Akun Kitchen Staff berhasil dibuat.');
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : 'Gagal membuat akun staff.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmDeleteStaff = async () => {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    setDeleteError('');

    try {
      const response = await fetch(
        `/api/staff/${encodeURIComponent(deleteTarget.id)}`,
        {
          method: 'DELETE',
          credentials: 'include',
        },
      );
      const result = await response.json().catch(() => null);
      if (!response.ok || !result?.success) {
        throw new Error(result?.message || 'Gagal menghapus akun staff.');
      }

      setStaffAccounts((prev) =>
        prev.filter((item) => item.id !== deleteTarget.id),
      );
      setDeleteTarget(null);
    } catch (err) {
      setDeleteError(
        err instanceof Error ? err.message : 'Gagal menghapus akun staff.',
      );
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="owner-dashboard">
      <Sidebar
        isOpen={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
      />

      <main className="owner-dashboard-main">
        <Header
          title="Kelola Akun Staff"
          description="Kelola akun Kitchen Staff Bakso Lintang."
          onMenuClick={toggleSidebar}
          user={user}
        />

        <div className="owner-dashboard-content">
          <div className="staff-management-page">
            <Link href="/profile" className="staff-management-back">
              <ArrowLeft size={18} />
              Kembali ke Profil
            </Link>

            {/* ===== Bagian atas: buat akun ===== */}
            <section className="staff-management-card">
              <div className="staff-management-heading">
                <div className="profile-staff-card-icon">
                  <UserPlus size={24} />
                </div>

                <div>
                  <h2>Buat Akun Staff</h2>
                  <p>
                    Tambahkan foto, email, dan password untuk akun Kitchen
                    Staff baru.
                  </p>
                </div>
              </div>

              <form className="staff-form" onSubmit={handleSubmit} noValidate>
                <div className="staff-form-photo">
                  <div className="staff-form-avatar">
                    {photoPreview ? (
                      <Image
                        src={photoPreview}
                        alt="Pratinjau foto staff"
                        width={88}
                        height={88}
                        unoptimized
                      />
                    ) : (
                      <UserIcon size={36} />
                    )}
                  </div>

                  <label className="profile-button-secondary staff-form-photo-button">
                    <Camera size={17} />
                    {photoPreview ? 'Ganti foto' : 'Pilih foto'}
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      onChange={handlePhotoChange}
                      hidden
                    />
                  </label>
                  <span className="staff-form-hint">
                    JPG, PNG, atau WebP. Maksimal 2 MB.
                  </span>
                </div>

                <div className="staff-form-fields">
                  <label className="staff-form-field">
                    <span>Nama</span>
                    <input
                      type="text"
                      className="staff-form-input"
                      placeholder="Nama lengkap staff"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      autoComplete="off"
                    />
                  </label>

                  <label className="staff-form-field">
                    <span>Email</span>
                    <input
                      type="email"
                      className="staff-form-input"
                      placeholder="staff@baksolintang.com"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      autoComplete="off"
                    />
                  </label>

                  <label className="staff-form-field">
                    <span>Password</span>
                    <div className="staff-form-password">
                      <input
                        type={showPassword ? 'text' : 'password'}
                        className="staff-form-input"
                        placeholder="Minimal 8 karakter"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        autoComplete="new-password"
                      />
                      <button
                        type="button"
                        className="staff-form-password-toggle"
                        onClick={() => setShowPassword((prev) => !prev)}
                        aria-label={
                          showPassword
                            ? 'Sembunyikan password'
                            : 'Tampilkan password'
                        }
                      >
                        {showPassword ? (
                          <EyeOff size={18} />
                        ) : (
                          <Eye size={18} />
                        )}
                      </button>
                    </div>
                  </label>

                  {formError && (
                    <p className="staff-form-error" role="alert">
                      {formError}
                    </p>
                  )}

                  {formInfo && (
                    <p className="staff-form-info" role="status">
                      {formInfo}
                    </p>
                  )}

                  <div className="staff-form-actions">
                    <button
                      type="submit"
                      className="profile-button-primary"
                      disabled={submitting}
                    >
                      {submitting ? 'Membuat akun...' : 'Buat akun'}
                    </button>
                  </div>
                </div>
              </form>
            </section>

            {/* ===== Bagian bawah: daftar akun ===== */}
            <section className="staff-management-card">
              <div className="staff-management-heading">
                <div className="profile-staff-card-icon">
                  <Users size={24} />
                </div>

                <div>
                  <h2>Akun Staff Terdaftar</h2>
                  <p>
                    {staffAccounts.length} akun Kitchen Staff di Bakso
                    Lintang.
                  </p>
                </div>
              </div>

              {loadingStaff ? (
                <p>Memuat daftar akun staff...</p>
              ) : staffAccounts.length === 0 ? (
                <div className="staff-management-notice">
                  <Info size={19} />
                  <div>
                    <strong>Belum ada akun Kitchen Staff</strong>
                    <p>
                      Gunakan formulir di atas untuk menambahkan akun Kitchen
                      Staff baru.
                    </p>
                  </div>
                </div>
              ) : (
                <ul className="staff-list">
                  {staffAccounts.map((staff) => (
                    <li className="staff-list-item" key={staff.id}>
                      <div className="staff-form-avatar staff-list-avatar">
                        {staff.avatarUrl ? (
                          <Image
                            src={staff.avatarUrl}
                            alt={`Foto ${staff.name}`}
                            width={48}
                            height={48}
                            unoptimized
                          />
                        ) : (
                          <UserIcon size={22} />
                        )}
                      </div>

                      <div className="staff-list-info">
                        <strong>{staff.name}</strong>
                        <span>{staff.email}</span>
                      </div>

                      <button
                        type="button"
                        className="danger-icon-button danger-icon-button--compact"
                        aria-label={`Hapus akun ${staff.name}`}
                        onClick={() => {
                          setDeleteError('');
                          setDeleteTarget(staff);
                        }}
                      >
                        <Trash2 size={15} />
                        <span>Hapus</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        </div>
      </main>

      {deleteTarget && (
        <div
          className="profile-dialog-overlay"
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-staff-title"
          onClick={() => {
            if (!deleting) setDeleteTarget(null);
          }}
        >
          <div
            className="profile-dialog"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 id="delete-staff-title">Konfirmasi Hapus Akun Staff</h3>
            <p>
              Apakah Anda yakin ingin menghapus akun staff{' '}
              <strong>{deleteTarget.name}</strong> ({deleteTarget.email})? Akun
              ini akan dihapus secara permanen.
            </p>
            {deleteError && (
              <p className="inventory-message error">{deleteError}</p>
            )}
            <div className="confirm-dialog-actions">
              <button
                type="button"
                className="forecast-secondary-button"
                disabled={deleting}
                onClick={() => setDeleteTarget(null)}
              >
                Batal
              </button>
              <button
                type="button"
                className="danger-solid-button"
                disabled={deleting}
                onClick={() => void handleConfirmDeleteStaff()}
              >
                <Trash2 size={15} />
                {deleting ? 'Menghapus...' : 'Ya, Hapus Permanen'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}