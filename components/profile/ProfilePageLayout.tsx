'use client';

import type { User } from '@/lib/types';
import Sidebar from '@/components/layout/sidebar';
import Header from '@/components/layout/header';
import { useSidebar } from '@/hooks/use-sidebar';
import ProfileCard from '@/components/profile/ProfileCard';
import ProfileForm from '@/components/profile/ProfileForm';
import ProfileActivity from '@/components/profile/ProfileActivity';

interface ProfilePageLayoutProps {
  user: User | null;
}

export default function ProfilePageLayout({
  user,
}: ProfilePageLayoutProps) {
  const { sidebarOpen, toggleSidebar, setSidebarOpen } = useSidebar();

  return (
    <div className="owner-dashboard">
      <Sidebar
        isOpen={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
        userRole={user?.role}
      />

      <main className="owner-dashboard-main">
        <Header
          title="Profil"
          description="Kelola informasi dan pengaturan akun Bakso Lintang."
          onMenuClick={toggleSidebar}
          user={user}
        />

        <div className="owner-dashboard-content">
          <div className="profile-page-stack">
            <ProfileCard user={user} />

            <div className="profile-bottom-grid">
              <ProfileForm user={user} />
            </div>

            <ProfileActivity />
          </div>
        </div>
      </main>
    </div>
  );
}
