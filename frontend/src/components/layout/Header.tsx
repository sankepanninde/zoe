import { useAuth } from '@/stores/auth.store';
import { MobileNav } from './MobileNav';
import './layout.css';

interface HeaderProps {
  title: string;
  subtitle?: string;
}

export function Header({ title, subtitle }: HeaderProps) {
  const { user } = useAuth();
  const church = user?.church;

  return (
    <header className="k-header">
      <div className="k-header__left">
        <MobileNav />
        <div className="k-header__text">
          <h2 className="k-header__title">{title}</h2>
          {subtitle && <p className="k-header__sub">{subtitle}</p>}
        </div>
      </div>
      <div className="k-header__right">
        <div className="k-header__church">
          <p className="k-header__name">{church?.name ?? '—'}</p>
          <p className="k-header__plan">
            Plan: <b>{church?.plan ?? 'FREE'}</b>
          </p>
        </div>
        <div className="k-header__badge">
          {church?.name?.charAt(0).toUpperCase() ?? 'Z'}
        </div>
      </div>
    </header>
  );
}