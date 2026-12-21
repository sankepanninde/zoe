import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import {
  listNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  clearReadNotifications,
  type AppNotification,
} from '@/lib/notifications.api';
import { getApiError } from '@/lib/api';
import '@/pages/Inicio.css';

function formatWhen(iso: string): string {
  return new Date(iso).toLocaleString('es-CO', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function Inbox() {
  const navigate = useNavigate();
  const qc = useQueryClient();

  const { data, isPending, isError, error } = useQuery({
    queryKey: ['notifications'],
    queryFn: listNotifications,
  });

  const markOne = useMutation({
    mutationFn: (id: string) => markNotificationRead(id),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['notifications'] });
    },
    onError: (err) => toast.error(getApiError(err)),
  });

  const markAll = useMutation({
    mutationFn: markAllNotificationsRead,
    onSuccess: () => {
      toast.success('Notificaciones marcadas como leídas');
      void qc.invalidateQueries({ queryKey: ['notifications'] });
    },
    onError: (err) => toast.error(getApiError(err)),
  });

  const clearRead = useMutation({
    mutationFn: clearReadNotifications,
    onSuccess: (res) => {
      toast.success(
        res.deleted > 0
          ? `Se limpiaron ${res.deleted} notificación(es) leída(s)`
          : 'No había notificaciones leídas por limpiar'
      );
      void qc.invalidateQueries({ queryKey: ['notifications'] });
    },
    onError: (err) => toast.error(getApiError(err)),
  });

  const abrirNotificacion = (n: AppNotification) => {
    if (!n.readAt) markOne.mutate(n.id);
    if (n.link) navigate(n.link);
  };

  const items = data?.notifications ?? [];
  const unread = data?.unreadCount ?? 0;
  const hasRead = items.some((n) => Boolean(n.readAt));

  return (
    <div className="inicio">
      <header className="top">
        <div>
          <small className="eyebrow">Comunicación</small>
          <h1>Bandeja</h1>
        </div>
        {(unread > 0 || hasRead) && (
          <div className="top-actions">
            {unread > 0 && (
              <button
                type="button"
                className="btn ghost"
                disabled={markAll.isPending}
                onClick={() => markAll.mutate()}
              >
                {markAll.isPending ? 'Marcando…' : `Marcar todo como leído (${unread})`}
              </button>
            )}
            {hasRead && (
              <button
                type="button"
                className="btn ghost"
                disabled={clearRead.isPending}
                onClick={() => clearRead.mutate()}
              >
                {clearRead.isPending ? 'Limpiando…' : 'Limpiar leídas'}
              </button>
            )}
          </div>
        )}
      </header>

      <div className="card">
        <h3>Notificaciones recientes</h3>

        {isPending && <p className="empty-row">Cargando notificaciones…</p>}
        {isError && <p className="empty-row">{getApiError(error)}</p>}
        {!isPending && !isError && items.length === 0 && (
          <p className="empty-row">No tienes notificaciones por ahora.</p>
        )}

        {items.map((n) => (
          <div
            key={n.id}
            className="row"
            style={{ opacity: n.readAt ? 0.68 : 1 }}
          >
            <div>
              <div>
                {!n.readAt && (
                  <span className="tag warn" style={{ marginRight: 8 }}>
                    Nueva
                  </span>
                )}
                <strong>{n.title}</strong>
              </div>
              <span className="row-meta">{n.message}</span>
              <span className="row-meta">{formatWhen(n.createdAt)}</span>
            </div>

            <div className="acc-btns">
              {n.link && (
                <button
                  type="button"
                  className="mini"
                  onClick={() => abrirNotificacion(n)}
                >
                  Ver y cubrir
                </button>
              )}
              {!n.readAt && (
                <button
                  type="button"
                  className="mini"
                  onClick={() => markOne.mutate(n.id)}
                >
                  Leída
                </button>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}