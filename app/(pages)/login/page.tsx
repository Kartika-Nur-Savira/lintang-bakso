
"use client";

import { useState } from "react";
import type { FormEvent } from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  Mail,
} from "lucide-react";

export default function LoginPage() {
  const router = useRouter();

  const [identifier, setIdentifier] = useState("owner@baksolintang.com");
  const [password, setPassword] = useState("owner123");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (loading) return;

    setError("");
    setLoading(true);

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 60000);

    try {
      const response = await fetch("/api/auth/login", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          identifier: identifier.trim(),
          password,
        }),
        signal: controller.signal,
      });

      const data = await response.json().catch(() => null);

      if (!response.ok) {
        throw new Error(
          data?.message || "Email/username atau password salah."
        );
      }

      router.replace("/dashboard");
      router.refresh();
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") {
        setError("Permintaan terlalu lama. Silakan coba kembali.");
      } else {
        setError(
          err instanceof Error
            ? err.message
            : "Gagal masuk. Silakan coba lagi."
        );
      }
    } finally {
      clearTimeout(timeout);
      setLoading(false);
    }
  }

  return (
    <main className="login-page">
      {/* PANEL KIRI */}
      <section className="login-hero" aria-label="Tentang Bakso Lintang">
        <div className="login-hero-decoration login-decoration-one" />
        <div className="login-hero-decoration login-decoration-two" />

        <div className="login-hero-content">
          <div className="login-brand">
            <Image
              src="/logo-lintang.jpg"
              alt="Logo Bakso Lintang"
              width={100}
              height={100}
              className="login-hero-logo"
              priority
            />

            <div>
              <h2 className="login-brand-name">Bakso Lintang</h2>
              <p className="login-brand-caption">
                Smart Purchasing & BI
              </p>
            </div>
          </div>

          <div className="login-hero-text">
            <span className="login-eyebrow">
              SMART BUSINESS MANAGEMENT
            </span>

            <h1 className="login-hero-title">
              Kelola Bisnis Bakso
              <span>Lebih Cerdas.</span>
            </h1>

            <p className="login-hero-description">
              Dengan data yang akurat, keputusan lebih tepat,
              bisnis semakin maju.
            </p>

            <div className="login-hero-features">
              <div className="login-feature">
                <span className="login-feature-dot" />
                Prediksi penjualan lebih akurat
              </div>

              <div className="login-feature">
                <span className="login-feature-dot" />
                Pengelolaan stok lebih efisien
              </div>

              <div className="login-feature">
                <span className="login-feature-dot" />
                Rekomendasi belanja cerdas
              </div>
            </div>
          </div>

          <p className="login-hero-footer">
            Smart decisions, better business.
          </p>
        </div>
      </section>

      {/* PANEL KANAN */}
      <section className="login-panel">
        <div className="login-card">
          <header className="login-header">
            <Image
              src="/logo-lintang.jpg"
              alt="Logo Bakso Lintang"
              width={100}
              height={100}
              className="login-logo"
              priority
            />

            <h2 className="login-title">Selamat Datang!</h2>

            <p className="login-subtitle">
              Masuk ke akun Anda untuk melanjutkan
            </p>
          </header>

          <form className="login-form" onSubmit={handleSubmit}>
            <label className="login-label" htmlFor="identifier">
              Email atau Username
            </label>

            <div className="login-field">
              <Mail className="login-field-icon" size={20} />

              <input
                id="identifier"
                type="text"
                name="identifier"
                placeholder="Masukkan email atau username"
                autoComplete="username"
                value={identifier}
                onChange={(event) => setIdentifier(event.target.value)}
                required
              />
            </div>

            <label className="login-label" htmlFor="password">
              Password
            </label>

            <div className="login-field">
              <Lock className="login-field-icon" size={20} />

              <input
                id="password"
                type={showPassword ? "text" : "password"}
                name="password"
                placeholder="Masukkan password"
                autoComplete="current-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                required
              />

              <button
                type="button"
                className="login-field-toggle"
                onClick={() => setShowPassword((previous) => !previous)}
                aria-label={
                  showPassword
                    ? "Sembunyikan password"
                    : "Tampilkan password"
                }
              >
                {showPassword ? (
                  <EyeOff size={20} />
                ) : (
                  <Eye size={20} />
                )}
              </button>
            </div>

            {error && (
              <p className="login-error" role="alert">
                {error}
              </p>
            )}

            <button
              type="submit"
              className="login-submit"
              disabled={loading}
            >
              {loading ? (
                <>
                  <Loader2 className="login-spinner" size={20} />
                  Memproses...
                </>
              ) : (
                <>
                  Masuk
                  <ArrowRight size={20} />
                </>
              )}
            </button>
          </form>

          <p className="login-footer">
            Belum punya akun?{" "}
            <Link href="/register" className="login-link">Daftar sekarang</Link>
          </p>
        </div>

        <p className="login-copyright">
          © 2026 Bakso Lintang. All rights reserved.
        </p>
      </section>
    </main>
  );
}
