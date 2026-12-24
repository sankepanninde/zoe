import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { getApiError } from '@/lib/api';
import {
  ESTADO_ASIGNACION_TXT,
  SONIDO_POSITIONS,
  capitalize,
  computeServiceCoverage,
  formatEsDate,
  isSafeHttpUrl,
  serviceDateKey,
  shortTime,
} from '@/lib/cronograma';
import { confirmAssignment } from '@/lib/my-schedule.api';
import {
  getServiceTeamAvailability,
  updateAssignment,
  updateServiceStatus,
  type PositionRequirement,
  type TeamAvailabilityEntry,
} from '@/lib/services.api';
import { useAuth } from '@/stores/auth.store';
import type { Ministry, Service, ServiceAssignment, User } from '@/types';

const REASON_LABELS: Record<NonNullable<TeamAvailabilityEntry['reason']>, string> = {
  ASSIGNED: 'Ya asignado',
  BLOCKED: 'Bloqueado',
  DAY_OFF: 'No disponible ese día',
  SERVICE_OFF: 'No disponible en este turno',
  OVERLAP: 'Choque con otro turno',
};

export function ServiceDetailPanel(props: {
  servicio: Service;
  esLider: boolean;
  usuarios: User[];
  ministerios: Ministry[];
  requisitos: PositionRequirement[];
  miId: string;
  onAsignar: (serviceId: string, userId: string, position: string, ministryId?: string | null) => void;
  onQuitar: (serviceId: string, assignmentId: string) => void;
  onEditar: (servicio: Service) => void;
  asignando: boolean;
}) {
  const {
    servicio,
    esLider,
    usuarios,
    ministerios,
    requisitos,
    miId,
    onAsignar,
    onQuitar,
    onEditar,
    asignando,
  } = props;

  const qc = useQueryClient();
  const role = useAuth((s) => s.user?.role);
  const esAdmin = role === 'ADMIN' || role === 'DEV';

  const ledMinistryIds = useMemo(
    () => new Set(ministerios.map((m) => m.id)),
    [ministerios],
  );

  const sonidoMinistry = useMemo(
    () => ministerios.find((m) => m.name.toLowerCase() === 'sonido') ?? ministerios[0],
    [ministerios],
  );

  const [userId, setUserId] = useState('');
  const [cargo, setCargo] = useState('');
  const [ministryId, setMinistryId] = useState(sonidoMinistry?.id ?? '');
  const [incluirOtrosMinisterios, setIncluirOtrosMinisterios] = useState(false);
  const [confirmarCancelar, setConfirmarCancelar] = useState(false);

  useEffect(() => {
    setConfirmarCancelar(false);
  }, [servicio.id]);

  useEffect(() => {
    if (!ministryId && sonidoMinistry?.id) {
      setMinistryId(sonidoMinistry.id);
    } else if (!esAdmin && ministryId && ministerios.length > 0 && !ledMinistryIds.has(ministryId)) {
      setMinistryId(sonidoMinistry?.id ?? '');
    }
  }, [ministryId, sonidoMinistry, esAdmin, ministerios.length, ledMinistryIds]);

  // Se consulta bajo demanda SOLO para el servicio seleccionado
  const teamAvailability = useQuery({
    queryKey: ['service-team-availability', servicio.id],
    queryFn: () => getServiceTeamAvailability(servicio.id),
    enabled: esLider,
    staleTime: 30_000,
  });

  const availabilityMap = useMemo(() => {
    const map = new Map<string, TeamAvailabilityEntry>();
    for (const entry of teamAvailability.data ?? []) {
      map.set(entry.userId, entry);
    }
    return map;
  }, [teamAvailability.data]);

  const ocupados = new Set(servicio.assignments.map((a) => a.userId));
  const opciones = useMemo(() => {
    const list = usuarios.filter((u) => {
      if (ocupados.has(u.id)) return false;
      if (!ministryId) return esAdmin;
      if (esAdmin && incluirOtrosMinisterios) return true;
      return u.ministries?.some((m) => m.ministry.id === ministryId) ?? false;
    });
    return [...list].sort((a, b) => {
      const avA = availabilityMap.get(a.id)?.available !== false ? 0 : 1;
      const avB = availabilityMap.get(b.id)?.available !== false ? 0 : 1;
      if (avA !== avB) return avA - avB;
      return a.name.localeCompare(b.name);
    });
  }, [usuarios, ocupados, ministryId, esAdmin, incluirOtrosMinisterios, availabilityMap]);

  useEffect(() => {
    if (userId && !opciones.some((u) => u.id === userId)) {
      setUserId('');
    }
  }, [userId, opciones]);

  const coverage = useMemo(
    () => computeServiceCoverage(servicio, requisitos),
    [servicio, requisitos],
  );

  const confirmarMio = useMutation({
    mutationFn: (assignmentId: string) => confirmAssignment(assignmentId),
    onSuccess: () => {
      toast.success('Turno confirmado');
      void qc.invalidateQueries({ queryKey: ['services'] });
      void qc.invalidateQueries({ queryKey: ['my-services'] });
    },
    onError: (e) => toast.error(getApiError(e)),
  });

  const cambiarEstadoAsignacion = useMutation({
    mutationFn: (v: { assignmentId: string; status: ServiceAssignment['status'] }) =>
      updateAssignment(servicio.id, v.assignmentId, { status: v.status }),
    onSuccess: () => {
      toast.success('Estado actualizado');
      void qc.invalidateQueries({ queryKey: ['services'] });
    },
    onError: (e) => toast.error(getApiError(e)),
  });

  const cambiarEstadoServicio = useMutation({
    mutationFn: (status: Service['status']) => updateServiceStatus(servicio.id, status),
    onSuccess: (_data, nextStatus) => {
      toast.success(nextStatus === 'CANCELLED' ? 'Culto cancelado' : 'Culto reactivado');
      void qc.invalidateQueries({ queryKey: ['services'] });
    },
    onError: (e) => toast.error(getApiError(e)),
  });

  const onSelectPerson = (nextUserId: string) => {
    setUserId(nextUserId);
    const chosen = usuarios.find((u) => u.id === nextUserId);
    if (chosen && !cargo.trim()) {
      const mMatch = chosen.ministries?.find((m) => m.ministry.id === ministryId);
      const suggested = mMatch?.position || chosen.position || '';
      if (suggested) setCargo(suggested);
    }
  };

  const agregar = (e: FormEvent) => {
    e.preventDefault();
    if (!userId || !cargo.trim()) return;
    if (!esAdmin && !ministryId) return;
    onAsignar(servicio.id, userId, cargo.trim(), ministryId || null);
    setUserId('');
    setCargo('');
  };

  const hasTechSpecs = Boolean(
    servicio.soundCheckTime ||
      servicio.sceneName ||
      servicio.patchName ||
      servicio.inputListCount ||
      servicio.setlistUrl ||
      servicio.notes,
  );

  return (
    <div className="cro-detail">
      <div className="cro-detail__top">
        <div>
          <div className="cro-detail__kicker">
            <span className="cro-dot" style={{ background: servicio.serviceType.color }} />
            <span>{servicio.serviceType.name}</span>
            {servicio.status === 'CANCELLED' && (
              <>
                <span aria-hidden="true">·</span>
                <span className="k-status k-status--bad">Cancelado</span>
              </>
            )}
          </div>
          <h2 className="cro-detail__title">{servicio.title || servicio.serviceType.name}</h2>
          <p className="cro-detail__meta">
            {capitalize(
              formatEsDate(serviceDateKey(servicio), {
                weekday: 'long',
                day: 'numeric',
                month: 'short',
              }),
            )}
            {' · '}
            {shortTime(servicio.startTime)}–{shortTime(servicio.endTime)}
            {servicio.location ? ` · ${servicio.location}` : ''}
          </p>
        </div>

        {esLider && (
          <div className="cro-detail__top-actions">
            <button
              type="button"
              className="k-btn k-btn--ghost k-btn--auto"
              onClick={() => onEditar(servicio)}
            >
              Editar ficha
            </button>

            {servicio.status === 'CANCELLED' ? (
              <button
                type="button"
                className="k-btn k-btn--ghost k-btn--auto"
                disabled={cambiarEstadoServicio.isPending}
                onClick={() => cambiarEstadoServicio.mutate('CONFIRMED')}
              >
                Reactivar culto
              </button>
            ) : confirmarCancelar ? (
              <button
                type="button"
                className="k-btn cro-btn-danger k-btn--auto"
                disabled={cambiarEstadoServicio.isPending}
                onClick={() => {
                  setConfirmarCancelar(false);
                  cambiarEstadoServicio.mutate('CANCELLED');
                }}
              >
                ¿Confirmar?
              </button>
            ) : (
              <button
                type="button"
                className="k-btn k-btn--ghost k-btn--auto cro-text-danger"
                onClick={() => setConfirmarCancelar(true)}
              >
                Cancelar culto
              </button>
            )}
          </div>
        )}
      </div>

      {/* Ficha técnica de Sonido */}
      <section className="cro-tech-card" aria-label="Ficha técnica de sonido">
        <div className="cro-tech-card__head">
          <span className="k-label">Ficha técnica de sonido</span>
          {esLider && !hasTechSpecs && (
            <button
              type="button"
              className="k-link-btn"
              onClick={() => onEditar(servicio)}
            >
              Completar ficha
            </button>
          )}
        </div>

        {!hasTechSpecs ? (
          <p className="k-muted" style={{ margin: 0 }}>
            Sin datos técnicos cargados (soundcheck, escena o patch).
          </p>
        ) : (
          <dl className="cro-tech-grid">
            <div>
              <dt>Soundcheck</dt>
              <dd>{servicio.soundCheckTime ? shortTime(servicio.soundCheckTime) : '—'}</dd>
            </div>
            <div>
              <dt>Escena</dt>
              <dd>{servicio.sceneName || '—'}</dd>
            </div>
            <div>
              <dt>Patch</dt>
              <dd>{servicio.patchName || '—'}</dd>
            </div>
            <div>
              <dt>Canales</dt>
              <dd>{servicio.inputListCount ? `${servicio.inputListCount} ch` : '—'}</dd>
            </div>
          </dl>
        )}

        {servicio.setlistUrl && isSafeHttpUrl(servicio.setlistUrl) && (
          <a
            href={servicio.setlistUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="k-link cro-setlist-link"
          >
            Abrir Setlist / Repertorio ↗
          </a>
        )}
        {servicio.notes && <p className="cro-notes">{servicio.notes}</p>}
      </section>

      {/* Cobertura del turno */}
      <div className="cro-coverage-row">
        <span className="k-label">Equipo asignado</span>
        <span className="cro-coverage-num">
          {coverage.requiredCount > 0
            ? `${coverage.assignedCount}/${coverage.requiredCount} puestos · ${coverage.confirmedCount} conf.`
            : `${coverage.assignedCount} asignados · ${coverage.confirmedCount} conf.`}
        </span>
      </div>

      <div className="cro-assignments">
        {servicio.assignments.length === 0 && (
          <p className="k-muted">Sin personas asignadas en este servicio.</p>
        )}
        {servicio.assignments.map((a) => {
          const isMine = a.userId === miId;
          const puedeGestionarFila =
            esLider && (esAdmin || (!!a.ministryId && ledMinistryIds.has(a.ministryId)));
          const aStatusCls =
            a.status === 'CONFIRMED'
              ? 'k-status--ok'
              : a.status === 'REJECTED'
                ? 'k-status--bad'
                : 'k-status--warn';

          return (
            <div key={a.id} className="cro-fila">
              <div>
                <strong>
                  {a.user.name}
                  {isMine ? ' (Tú)' : ''}
                </strong>
                <div className="k-muted">
                  {a.position}
                  {a.ministry ? ` · ${a.ministry.name}` : ''}
                  {' · '}
                  <span className={aStatusCls}>{ESTADO_ASIGNACION_TXT[a.status]}</span>
                </div>
              </div>

              <div className="cro-fila__actions">
                {isMine && a.status === 'PENDING' && (
                  <button
                    type="button"
                    className="k-btn k-btn--auto"
                    disabled={confirmarMio.isPending}
                    onClick={() => confirmarMio.mutate(a.id)}
                  >
                    Confirmar
                  </button>
                )}

                {puedeGestionarFila && (
                  <>
                    <select
                      className="k-select--compact"
                      aria-label={`Estado de ${a.user.name}`}
                      value={a.status}
                      disabled={cambiarEstadoAsignacion.isPending}
                      onChange={(e) =>
                        cambiarEstadoAsignacion.mutate({
                          assignmentId: a.id,
                          status: e.target.value as ServiceAssignment['status'],
                        })
                      }
                    >
                      <option value="PENDING">Pendiente</option>
                      <option value="CONFIRMED">Confirmado</option>
                      <option value="REJECTED">Rechazado</option>
                    </select>
                    <button
                      type="button"
                      className="k-btn k-btn--ghost k-btn--auto"
                      disabled={asignando}
                      onClick={() => onQuitar(servicio.id, a.id)}
                      aria-label={`Quitar a ${a.user.name}`}
                    >
                      Quitar
                    </button>
                  </>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {esLider && (
        <form className="cro-assign-form" onSubmit={agregar}>
          <span className="k-label">Asignar al turno</span>
          <label className="k-field">
            <span className="k-field__label">Servidor</span>
            <select
              className="k-select"
              value={userId}
              onChange={(e) => onSelectPerson(e.target.value)}
            >
              <option value="">Elegir persona…</option>
              {opciones.map((u) => {
                const av = availabilityMap.get(u.id);
                const hint =
                  av && !av.available && av.reason ? ` — [${REASON_LABELS[av.reason]}]` : '';
                return (
                  <option key={u.id} value={u.id}>
                    {u.name}
                    {hint}
                  </option>
                );
              })}
            </select>
            {opciones.length === 0 && (
              <small className="k-muted">
                {!esAdmin && ministerios.length === 0
                  ? 'No tienes un ministerio asignado como líder.'
                  : 'No hay siervos disponibles sin asignar en este ministerio.'}
              </small>
            )}
          </label>

          {userId && availabilityMap.get(userId) && !availabilityMap.get(userId)?.available && (
            <p className="cro-warn-inline" role="status">
              Aviso: {REASON_LABELS[availabilityMap.get(userId)!.reason!]}. Puedes asignarlo manualmente si ya coordinaron.
            </p>
          )}

          <div className="cro-modal__grid">
            <label className="k-field">
              <span className="k-field__label">Cargo</span>
              <input
                className="k-input"
                list="sonido-positions-list"
                value={cargo}
                onChange={(e) => setCargo(e.target.value)}
                placeholder="Ej. FOH / Monitores"
                maxLength={50}
              />
              <datalist id="sonido-positions-list">
                {SONIDO_POSITIONS.map((pos) => (
                  <option key={pos} value={pos} />
                ))}
              </datalist>
            </label>

            <label className="k-field">
              <span className="k-field__label">Ministerio</span>
              <select
                className="k-select"
                value={ministryId}
                onChange={(e) => setMinistryId(e.target.value)}
              >
                {esAdmin && <option value="">Sin ministerio</option>}
                {!esAdmin && ministerios.length === 0 && (
                  <option value="">Sin ministerios asignados</option>
                )}
                {ministerios.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
            </label>
          </div>

          {esAdmin && ministryId && (
            <label className="cro-recordar">
              <input
                type="checkbox"
                checked={incluirOtrosMinisterios}
                onChange={(e) => setIncluirOtrosMinisterios(e.target.checked)}
              />
              <span>Incluir personas de otros ministerios</span>
            </label>
          )}

          <button
            type="submit"
            className="k-btn"
            disabled={asignando || !userId || !cargo.trim() || (!esAdmin && !ministryId)}
          >
            {asignando ? 'Asignando…' : 'Asignar al servicio'}
          </button>
        </form>
      )}
    </div>
  );
}