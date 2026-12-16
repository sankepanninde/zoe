import { ETIQUETA_ESTADO, bogotaNow, formatFechaLarga, type MyService } from '@/lib/my-schedule';

interface Props {
  service: MyService;
  onConfirm: (assignmentId: string) => void;
  confirming: boolean;
  onReplace: () => void;
}

function etiquetaRelativa(dateKey: string): string {
  const hoyKey = bogotaNow().dateKey;
  if (dateKey === hoyKey) return 'Hoy';
  const [hy = 0, hm = 1, hd = 1] = hoyKey.split('-').map(Number);
  const [ty = 0, tm = 1, td = 1] = dateKey.split('-').map(Number);
  const diffDays = Math.round(
    (Date.UTC(ty, tm - 1, td) - Date.UTC(hy, hm - 1, hd)) / 86_400_000,
  );
  if (diffDays === 1) return 'Mañana';
  if (diffDays > 1 && diffDays <= 14) return `En ${diffDays} días`;
  return '';
}

export function NextShiftCard({ service, onConfirm, confirming, onReplace }: Props) {
  const { assignment } = service;
  const confirmado = assignment.status === 'CONFIRMED';
  const relativa = etiquetaRelativa(service.date);

  return (
    <section className="k-panel ms-next" aria-labelledby="ms-next-titulo">
      <div className="ms-next__top">
        <div className="ms-next__eyebrow">
          <span className="k-label" id="ms-next-titulo">
            Próximo turno
          </span>
          {relativa && <span className="ms-rel">{relativa}</span>}
        </div>
        <span className={`ms-badge ${confirmado ? 'ms-badge--confirmed' : 'ms-badge--pending'}`}>
          {ETIQUETA_ESTADO[assignment.status]}
        </span>
      </div>

      <div className="ms-next__main">
        <div className="ms-next__cargo-wrap">
          <strong className="ms-next__cargo">{assignment.position}</strong>
          <span className="ms-next__meta">
            {service.ministry} · {service.serviceType}
          </span>
        </div>

        <div className="ms-next__cuando">
          <p className="ms-next__fecha">{formatFechaLarga(service.date)}</p>
          <div className="ms-next__horas">
            <span className="ms-hora ms-hora--culto">Culto {service.startTime}</span>
            {service.soundCheckTime && (
              <span className="ms-hora ms-hora--sc">
                Prueba de sonido {service.soundCheckTime}
              </span>
            )}
          </div>
        </div>
      </div>

      <div className="ms-next__acciones">
        {!confirmado && (
          <button
            type="button"
            className="k-btn"
            onClick={() => onConfirm(assignment.id)}
            disabled={confirming}
          >
            {confirming ? 'Confirmando…' : 'Confirmar asistencia'}
          </button>
        )}
        <button type="button" className="k-btn k-btn--ghost" onClick={onReplace}>
          Solicitar reemplazo
        </button>
      </div>
    </section>
  );
}