import type { ReactNode } from 'react';
import { Header } from './Header';
import './layout.css';

interface AppLayoutProps {
  title: string;
  subtitle?: string;
  children: ReactNode;
}

export function AppLayout({ title, subtitle, children }: AppLayoutProps) {
  return (
    <div className="k-shell">
      <div className="k-shell__col">
        <Header title={title} subtitle={subtitle} />
        <main className="k-shell__main">
          <div className="k-shell__content">{children}</div>
        </main>
      </div>
    </div>
  );
}