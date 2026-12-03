import type { ReactNode } from 'react';
import { Search } from 'lucide-react';
import { useAuth } from '@/stores/auth.store';
import { getInitials } from '@/lib/utils';
import './dash-layout.css';

interface DashboardLayoutProps {
  children: ReactNode;
}

export function DashboardLayout({ children }: DashboardLayoutProps) {
  const { user } = useAuth();
  const church = user?.church;

  const today = new Date();
  const dateStr = new Intl.DateTimeFormat('es-CO', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  }).format(today);

  return (
    <div className="dl-root">
      <div className="dl-wrap">
        <main className="dl-main">
          {/* HEADER */}
          <header className="dl-head">
            <div className="dl-head__left">
              <div className="dl-head__text">
                <div className="dl-crumb">
                  <span className="dl-crumb__church">{church?.name ?? 'Mi iglesia'}</span>
                  <span className="dl-crumb__dot" />
                  <span className="dl-crumb__date">{dateStr}</span>
                </div>

                <h1 className="dl-title">Resumen General</h1>

                <div className="dl-chips">
                  <button className="dl-chip dl-chip--active">Vista General</button>
                  <button className="dl-chip">Mi ministerio</button>
                </div>
              </div>
            </div>

            <div className="dl-tools">
              <div className="dl-search">
                <Search className="h-4 w-4" />
                <input type="text" placeholder="Buscar personas, eventos..." />
              </div>

              <div className="dl-user">
                <div className="dl-user__avatar">
                  {getInitials(user?.name ?? 'U')}
                </div>
                <span className="dl-user__name">{user?.name}</span>
              </div>
            </div>
          </header>

          <div className="dl-body">{children}</div>
        </main>
      </div>
    </div>
  );
}