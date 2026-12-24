import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import './kit.css';
import './Cronograma.css';
import { getApiError } from '@/lib/api';
import {
  DIAS_CORTOS,
  addDays,
  buildMonthGrid,
  capitalize,
  computeServiceCoverage,
  dayOfWeekMondayFirst,
  formatEsDate,
  getMonthDateBounds,
  isoDate,
  mondayOf,
  parseMinutes,
  serviceDateKey,
  shortTime,
} from '@/lib/cronograma';
import { listMinistries, listMyMinistries } from '@/lib/ministries.api';
import {
  createAssignment,
  deleteAssignment,
  listMyServices,
  listRequirements,
  listServiceTypes,
  listServices,
  type PositionRequirement,
} from '@/lib/services.api';
import { listUsers } from '@/lib/users.api';
import { useAuth } from '@/stores/auth.store';
import type { Ministry, Service, User } from '@/types';
import { ServiceDetailPanel } from '@/components/cronograma/ServiceDetailPanel';
import {
  AutoAssignModal,
  ConfigCronogramaModal,
  ServiceFormModal,
} from '@/components/cronograma/ServiceModals';

type VistaCronograma = 'mes' | 'semana' | 'anio';

const pad = (n: number) => String(n).padStart(2, '0');

export function Cronograma() {
  const user = useAuth((s) => s.user);
  const esLider = !!user && user.role !== 'SIERVO';
  const esAdmin = !!user && (user.role === 'ADMIN' || user.role === 'DEV');
  const hoy = useMemo(() => new Date(), []);
  const hoyIso = isoDate(hoy);

  const [vista, setVista] = useState<VistaCronograma>('mes');
  const [anio, setAnio] = useState(hoy.getFullYear());
  const [mes, setMes] = useState(hoy.getMonth()); // 0..11
  const [semana, setSemana] = useState(() => mondayOf(hoyIso));
  const [diaSel, setDiaSel] = useState(dayOfWeekMondayFirst(hoy));
  const [selFecha, setSelFecha] = useState<string>(hoyIso);
  const [selId, setSelId] = useState<string | null>(null);
  const [soloSinCubrir, setSoloSinCubrir] = useState(false);

  // Modales
  const [creandoEn, setCreandoEn] = useState<string | null>(null);
  const [editandoServicio, setEditandoServicio] = useState<Service | null>(null);
  const [configTab, setConfigTab] = useState<'puestos' | 'tipos' | 'domingos' | null>(null);
  const [modalAutoAsignar, setModalAutoAsignar] = useState(false);

  const { desde, hasta } = useMemo(() => {
    if (vista === 'mes') {
      const b = getMonthDateBounds(anio, mes);
      return { desde: b.from, hasta: b.to };
    }
    if (vista === 'semana') {
      return { desde: isoDate(semana), hasta: isoDate(addDays(semana, 6)) };
    }
    return { desde: `${anio}-01-01`, hasta: `${anio}-12-31` };
  }, [vista, anio, mes, semana]);

  const servicios = useQuery({
    queryKey: ['services', esLider ? 'lider' : 'siervo', desde, hasta],
    queryFn: () => (esLider ? listServices({ from: desde, to: hasta }) : listMyServices()),
    placeholderData: keepPreviousData,
    staleTime: 60_000,
    enabled: !!user,
  });

  const tipos = useQuery({
    queryKey: ['service-types'],
    queryFn: () => listServiceTypes(),
    staleTime: 60_000,
    enabled: esLider,
  });

  const usuarios = useQuery({
    queryKey: ['users', 'active'],
    queryFn: () => listUsers(true),
    staleTime: 60_000,
    enabled: esLider,
  });

  const ministerios = useQuery({
    queryKey: ['ministries', esAdmin ? 'all' : 'mine'],
    queryFn: async (): Promise<Ministry[]> => {
      if (esAdmin) return listMinistries();
      const mine = await listMyMinistries();
      return mine.filter((m) => m.isLeader);
    },
    staleTime: 60_000,
    enabled: esLider,
  });

  const requisitosQuery = useQuery({
    queryKey: ['position-requirements'],
    queryFn: () => listRequirements(),
    staleTime: 60_000,
    enabled: !!user,
  });

  const requisitos = useMemo(() => requisitosQuery.data ?? [], [requisitosQuery.data]);

  const lista = useMemo(() => {
    const base = (servicios.data ?? [])
      .filter((s) => serviceDateKey(s) >= desde && serviceDateKey(s) <= hasta)
      .sort(
        (a, b) =>
          serviceDateKey(a).localeCompare(serviceDateKey(b)) ||
          parseMinutes(a.startTime) - parseMinutes(b.startTime),
      );

    if (!soloSinCubrir) return base;
    return base.filter(
      (s) => s.status !== 'CANCELLED' && !computeServiceCoverage(s, requisitos).isComplete,
    );
  }, [servicios.data, desde, hasta, soloSinCubrir, requisitos]);

  const porFecha = useMemo(() => {
    const m: Record<string, Service[]> = {};
    for (const s of lista) (m[serviceDateKey(s)] ||= []).push(s);
    return m;
  }, [lista]);

  // Selección automática del próximo servicio relevante para mantener útil el panel derecho
  useEffect(() => {
    if (lista.length === 0) {
      if (selId !== null) setSelId(null);
      return;
    }
    if (selId && lista.some((s) => s.id === selId)) return;

    const onSelectedDay = porFecha[selFecha]?.[0];
    if (onSelectedDay) {
      setSelId(onSelectedDay.id);
      return;
    }
    const upcoming = lista.find((s) => serviceDateKey(s) >= hoyIso) ?? lista[0];
    setSelId(upcoming.id);
    setSelFecha(serviceDateKey(upcoming));
  }, [lista, porFecha, selFecha, selId, hoyIso]);

  const servicioSeleccionado = useMemo(
    () => lista.find((s) => s.id === selId) ?? null,
    [lista, selId],
  );

  // KPIs del período visible
  const kpis = useMemo(() => {
    let totalServices = 0;
    let assigned = 0;
    let required = 0;
    let confirmed = 0;
    let alerts = 0;

    for (const s of lista) {
      if (s.status === 'CANCELLED') continue;
      totalServices += 1;
      const cov = computeServiceCoverage(s, requisitos);
      assigned += cov.assignedCount;
      required += cov.requiredCount;
      confirmed += cov.confirmedCount;
      if (!cov.isComplete || cov.rejectedCount > 0) {
        alerts += 1;
      }
    }

    return {
      totalServices,
      assigned,
      required,
      confirmed,
      alerts,
    };
  }, [lista, requisitos]);

  // Navegación
  const navegarAnterior = () => {
    if (vista === 'mes') {
      const d = new Date(anio, mes - 1, 1);
      setAnio(d.getFullYear());
      setMes(d.getMonth());
      setSelId(null);
      return;
    }
    if (vista === 'semana') {
      const prev = addDays(semana, -7);
      setSemana(prev);
      setAnio(prev.getFullYear());
      setMes(prev.getMonth());
      setSelId(null);
      return;
    }
    setAnio((a) => a - 1);
    setSelId(null);
  };

  const navegarSiguiente = () => {
    if (vista === 'mes') {
      const d = new Date(anio, mes + 1, 1);
      setAnio(d.getFullYear());
      setMes(d.getMonth());
      setSelId(null);
      return;
    }
    if (vista === 'semana') {
      const next = addDays(semana, 7);
      setSemana(next);
      setAnio(next.getFullYear());
      setMes(next.getMonth());
      setSelId(null);
      return;
    }
    setAnio((a) => a + 1);
    setSelId(null);
  };

  const irAHoy = () => {
    const now = new Date();
    const nowIso = isoDate(now);
    setAnio(now.getFullYear());
    setMes(now.getMonth());
    setSemana(mondayOf(nowIso));
    setDiaSel(dayOfWeekMondayFirst(now));
    setSelFecha(nowIso);
    setSelId(null);
  };

  const irASemana = (f: string) => {
    const d = new Date(`${f}T00:00:00`);
    setSemana(mondayOf(f));
    setDiaSel(dayOfWeekMondayFirst(d));
    setAnio(d.getFullYear());
    setMes(d.getMonth());
    setSelFecha(f);
    setVista('semana');
  };

  const irAMes = (f: string) => {
    const d = new Date(`${f}T00:00:00`);
    setAnio(d.getFullYear());
    setMes(d.getMonth());
    setSelFecha(f);
    setVista('mes');
  };

  // Mutaciones de asignación
  const qc = useQueryClient();
  const refrescar = () => {
    void qc.invalidateQueries({ queryKey: ['services'] });
    void qc.invalidateQueries({ queryKey: ['service-team-availability'] });
  };

  const asignar = useMutation({
    mutationFn: (v: { serviceId: string; userId: string; position: string; ministryId?: string | null }) =>
      createAssignment(v.serviceId, {
        userId: v.userId,
        position: v.position,
        ...(v.ministryId !== undefined ? { ministryId: v.ministryId } : {}),
      }),
    onSuccess: () => {
      toast.success('Servidor asignado al turno');
      refrescar();
    },
    onError: (e) => toast.error(getApiError(e)),
  });

  const quitar = useMutation({
    mutationFn: (v: { serviceId: string; assignmentId: string }) =>
      deleteAssignment(v.serviceId, v.assignmentId),
    onSuccess: () => {
      toast.success('Asignación quitada');
      refrescar();
    },
    onError: (e) => toast.error(getApiError(e)),
  });

  const titulo = useMemo(() => {
    if (vista === 'mes') {
      return capitalize(
        new Date(anio, mes, 1).toLocaleDateString('es-CO', { month: 'long', year: 'numeric' }),
      );
    }
    if (vista === 'semana') {
      return `${formatEsDate(isoDate(semana), { day: 'numeric', month: 'short' })} – ${formatEsDate(isoDate(addDays(semana, 6)), { day: 'numeric', month: 'short', year: 'numeric' })}`;
    }
    return `Año ${anio}`;
  }, [vista, anio, mes, semana]);

  const ministerioPrincipal = ministerios.data?.[0]?.name;
  const subtituloCronograma = esAdmin
    ? 'Cronograma · General'
    : esLider
      ? ministerioPrincipal
        ? `Cronograma · ${ministerioPrincipal}`
        : 'Cronograma'
      : 'Mis turnos';

  return (
    <div className="cro-wrap">
      <header className="cro-cab">
        <div className="cro-cab__title">
          <span className="k-label">{subtituloCronograma}</span>
          <h1>{titulo}</h1>
        </div>

        {esLider && (
          <div className="cro-leader-btns">
            <button
              type="button"
              className="k-btn k-btn--ghost k-btn--auto"
              onClick={() => setConfigTab('puestos')}
            >
              Configurar
            </button>
            <button
              type="button"
              className="k-btn k-btn--ghost k-btn--auto"
              onClick={() => setModalAutoAsignar(true)}
            >
              Auto-asignar mes
            </button>
            <button
              type="button"
              className="k-btn k-btn--auto"
              onClick={() => setCreandoEn(selFecha || hoyIso)}
            >
              + Nuevo servicio
            </button>
          </div>
        )}
      </header>

      <div className="cro-controles">
        <div className="cro-controles__left">
          <div className="k-seg" role="group" aria-label="Vista del cronograma">
            <button type="button" aria-pressed={vista === 'mes'} onClick={() => setVista('mes')}>
              Mes
            </button>
            <button
              type="button"
              aria-pressed={vista === 'semana'}
              onClick={() => setVista('semana')}
            >
              Semana
            </button>
            <button type="button" aria-pressed={vista === 'anio'} onClick={() => setVista('anio')}>
              Año
            </button>
          </div>

          <div className="cro-nav-btns" role="group" aria-label="Navegación temporal">
            <button
              type="button"
              className="k-btn k-btn--ghost k-btn--auto"
              aria-label="Período anterior"
              onClick={navegarAnterior}
            >
              ←
            </button>
            <button
              type="button"
              className="k-btn k-btn--ghost k-btn--auto"
              onClick={irAHoy}
            >
              Hoy
            </button>
            <button
              type="button"
              className="k-btn k-btn--ghost k-btn--auto"
              aria-label="Período siguiente"
              onClick={navegarSiguiente}
            >
              →
            </button>
          </div>
        </div>

        {esLider && (
          <label className="cro-recordar">
            <input
              type="checkbox"
              checked={soloSinCubrir}
              onChange={(e) => setSoloSinCubrir(e.target.checked)}
            />
            <span>Mostrar solo turnos sin cobertura completa</span>
          </label>
        )}
      </div>

      {/* KPI strip del período */}
      <section className="cro-kpis" aria-label="Resumen del período">
        <article className="cro-kpi">
          <span className="k-label">Servicios</span>
          <strong className="cro-kpi__val">{kpis.totalServices}</strong>
        </article>
        <article className="cro-kpi">
          <span className="k-label">Puestos cubiertos</span>
          <strong className="cro-kpi__val">
            {kpis.required > 0 ? `${kpis.assigned}/${kpis.required}` : kpis.assigned}
          </strong>
        </article>
        <article className="cro-kpi">
          <span className="k-label">Confirmados</span>
          <strong className="cro-kpi__val cro-kpi__val--ok">{kpis.confirmed}</strong>
        </article>
        <article className="cro-kpi">
          <span className="k-label">Por resolver</span>
          <strong
            className={`cro-kpi__val ${kpis.alerts > 0 ? 'cro-kpi__val--warn' : 'cro-kpi__val--ok'}`}
          >
            {kpis.alerts}
          </strong>
        </article>
      </section>

      {servicios.isError && (
        <p className="k-error" role="alert">
          {getApiError(servicios.error)}
        </p>
      )}
      {esLider && (usuarios.isError || ministerios.isError) && (
        <p className="k-error" role="alert">
          {getApiError(usuarios.error ?? ministerios.error)}
        </p>
      )}
      {servicios.isPending && (
        <p className="k-muted" role="status">
          Cargando programación…
        </p>
      )}

      {vista === 'mes' && (
        <VistaMes
          anio={anio}
          mes={mes}
          hoyIso={hoyIso}
          porFecha={porFecha}
          selFecha={selFecha}
          servicio={servicioSeleccionado}
          requisitos={requisitos}
          esLider={esLider}
          usuarios={usuarios.data ?? []}
          ministerios={ministerios.data ?? []}
          miId={user?.id ?? ''}
          onSelectFecha={(f) => {
            setSelFecha(f);
            const dayServices = porFecha[f] ?? [];
            if (dayServices.length > 0) setSelId(dayServices[0].id);
          }}
          onSelectServicio={(s) => {
            setSelFecha(serviceDateKey(s));
            setSelId(s.id);
          }}
          onCrearEn={(f) => setCreandoEn(f)}
          onEditar={(s) => setEditandoServicio(s)}
          onAsignar={(serviceId, userId, position, ministryId) =>
            asignar.mutate({ serviceId, userId, position, ministryId })
          }
          onQuitar={(serviceId, assignmentId) => quitar.mutate({ serviceId, assignmentId })}
          asignando={asignar.isPending || quitar.isPending}
        />
      )}

      {vista === 'semana' && (
        <VistaSemana
          semana={semana}
          diaSel={diaSel}
          setDiaSel={setDiaSel}
          porFecha={porFecha}
          servicio={servicioSeleccionado}
          setSelId={(id) => setSelId(id)}
          requisitos={requisitos}
          esLider={esLider}
          usuarios={usuarios.data ?? []}
          ministerios={ministerios.data ?? []}
          miId={user?.id ?? ''}
          onAsignar={(serviceId, userId, position, ministryId) =>
            asignar.mutate({ serviceId, userId, position, ministryId })
          }
          onQuitar={(serviceId, assignmentId) => quitar.mutate({ serviceId, assignmentId })}
          onEditar={(s) => setEditandoServicio(s)}
          asignando={asignar.isPending || quitar.isPending}
          onCrearEn={(f) => setCreandoEn(f)}
        />
      )}

      {vista === 'anio' && (
        <VistaAnio
          anio={anio}
          porFecha={porFecha}
          selFecha={selFecha}
          onDia={(f) => {
            setSelFecha(f);
            const first = porFecha[f]?.[0];
            if (first) setSelId(first.id);
          }}
          onVerMes={irAMes}
          onVerSemana={irASemana}
          esLider={esLider}
          usuarios={usuarios.data ?? []}
          ministerios={ministerios.data ?? []}
          requisitos={requisitos}
          miId={user?.id ?? ''}
          onAsignar={(serviceId, userId, position, ministryId) =>
            asignar.mutate({ serviceId, userId, position, ministryId })
          }
          onQuitar={(serviceId, assignmentId) => quitar.mutate({ serviceId, assignmentId })}
          onEditar={(s) => setEditandoServicio(s)}
          asignando={asignar.isPending || quitar.isPending}
        />
      )}

      {creandoEn && (
        <ServiceFormModal
          fechaInicial={creandoEn}
          tipos={tipos.data ?? []}
          onCerrar={() => setCreandoEn(null)}
        />
      )}

      {editandoServicio && (
        <ServiceFormModal
          servicioEditar={editandoServicio}
          tipos={tipos.data ?? []}
          onCerrar={() => setEditandoServicio(null)}
          onEliminado={(id) => {
            if (selId === id) setSelId(null);
          }}
        />
      )}

      {configTab && (
        <ConfigCronogramaModal
          year={anio}
          tipos={tipos.data ?? []}
          initialTab={configTab}
          onCerrar={() => setConfigTab(null)}
        />
      )}

      {modalAutoAsignar && (
        <AutoAssignModal
          year={anio}
          monthIndex={mes}
          ministries={ministerios.data ?? []}
          usuarios={usuarios.data ?? []}
          onOpenConfig={(tab) => setConfigTab(tab ?? 'puestos')}
          onCerrar={() => setModalAutoAsignar(false)}
        />
      )}
    </div>
  );
}

// ---------- Vista Mes (por defecto para Cronograma de Sonido) ----------
function VistaMes(props: {
  anio: number;
  mes: number;
  hoyIso: string;
  porFecha: Record<string, Service[]>;
  selFecha: string;
  servicio: Service | null;
  requisitos: PositionRequirement[];
  esLider: boolean;
  usuarios: User[];
  ministerios: Ministry[];
  miId: string;
  onSelectFecha: (f: string) => void;
  onSelectServicio: (s: Service) => void;
  onCrearEn: (f: string) => void;
  onEditar: (s: Service) => void;
  onAsignar: (serviceId: string, userId: string, position: string, ministryId?: string | null) => void;
  onQuitar: (serviceId: string, assignmentId: string) => void;
  asignando: boolean;
}) {
  const {
    anio,
    mes,
    hoyIso,
    porFecha,
    selFecha,
    servicio,
    requisitos,
    esLider,
    usuarios,
    ministerios,
    miId,
    onSelectFecha,
    onSelectServicio,
    onCrearEn,
    onEditar,
    onAsignar,
    onQuitar,
    asignando,
  } = props;

  const cells = useMemo(() => buildMonthGrid(anio, mes), [anio, mes]);
  const dayServices = porFecha[selFecha] ?? [];

  return (
    <div className="cro-mes-layout">
      <div className="cro-mes-board" role="region" aria-label="Calendario mensual">
        <div className="cro-mes-weekdays">
          {DIAS_CORTOS.map((d) => (
            <span key={d}>{d}</span>
          ))}
        </div>

        <div className="cro-mes-grid">
          {cells.map((cell) => {
            const items = porFecha[cell.dateKey] ?? [];
            const isSelected = cell.dateKey === selFecha;
            const isToday = cell.dateKey === hoyIso;

            return (
              <div
                key={cell.dateKey}
                className={[
                  'cro-mes-cell',
                  !cell.inCurrentMonth && 'cro-mes-cell--out',
                  isSelected && 'cro-mes-cell--sel',
                  isToday && 'cro-mes-cell--hoy',
                ]
                  .filter(Boolean)
                  .join(' ')}
              >
                <div className="cro-mes-cell__head">
                  <button
                    type="button"
                    className="cro-mes-day-btn"
                    onClick={() => onSelectFecha(cell.dateKey)}
                    aria-label={`Ver día ${cell.dayNumber}`}
                  >
                    {cell.dayNumber}
                  </button>

                  {esLider && cell.inCurrentMonth && (
                    <button
                      type="button"
                      className="cro-mes-add-btn"
                      onClick={() => onCrearEn(cell.dateKey)}
                      aria-label={`Agregar servicio el ${cell.dateKey}`}
                      title="Agregar servicio"
                    >
                      +
                    </button>
                  )}
                </div>

                <div className="cro-mes-events">
                  {items.map((s) => {
                    const cov = computeServiceCoverage(s, requisitos);
                    const active = servicio?.id === s.id;
                    const isCancelled = s.status === 'CANCELLED';
                    const covClass = isCancelled
                      ? 'cro-cov--bad'
                      : cov.rejectedCount > 0
                        ? 'cro-cov--bad'
                        : cov.isComplete
                          ? 'cro-cov--ok'
                          : 'cro-cov--warn';

                    return (
                      <button
                        key={s.id}
                        type="button"
                        className={`cro-mes-evt ${active ? 'cro-mes-evt--active' : ''} ${isCancelled ? 'cro-mes-evt--cancelled' : ''}`}
                        style={{ '--c': s.serviceType.color } as CSSProperties}
                        aria-pressed={active}
                        onClick={() => onSelectServicio(s)}
                      >
                        <span className="cro-mes-evt__top">
                          <span className="cro-mes-evt__time">{shortTime(s.startTime)}</span>
                          <span className={`cro-mes-evt__cov ${covClass}`}>
                            {isCancelled
                              ? 'Cancelado'
                              : cov.requiredCount > 0
                                ? `${cov.assignedCount}/${cov.requiredCount}`
                                : cov.assignedCount}
                          </span>
                        </span>
                        <span className="cro-mes-evt__title">
                          {s.title || s.serviceType.name}
                        </span>
                        {s.soundCheckTime && (
                          <span className="cro-mes-evt__sc">
                            SC {shortTime(s.soundCheckTime)}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <aside className="caja cro-panel" aria-label="Detalle del servicio">
        {dayServices.length > 1 && (
          <div className="cro-day-switcher">
            <span className="k-label">
              {capitalize(
                formatEsDate(selFecha, { weekday: 'short', day: 'numeric', month: 'short' }),
              )}
              {' · '}
              {dayServices.length} servicios
            </span>
            <div className="cro-day-switcher__btns">
              {dayServices.map((s) => {
                const active = servicio?.id === s.id;
                return (
                  <button
                    key={s.id}
                    type="button"
                    className={`cro-day-tab ${active ? 'cro-day-tab--active' : ''}`}
                    aria-pressed={active}
                    onClick={() => onSelectServicio(s)}
                  >
                    <span className="cro-day-tab__time">{shortTime(s.startTime)}</span>
                    <span className="cro-day-tab__name">{s.title || s.serviceType.name}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {!servicio ? (
          <div className="cro-empty-panel">
            <span className="k-label">
              {capitalize(
                formatEsDate(selFecha, { weekday: 'long', day: 'numeric', month: 'long' }),
              )}
            </span>
            <p className="k-muted" style={{ margin: 0 }}>
              {esLider
                ? 'No hay servicios programados en este día. Selecciona un servicio del calendario o crea uno nuevo.'
                : 'No tienes turnos programados para este día.'}
            </p>
            {esLider && (
              <button
                type="button"
                className="k-btn k-btn--auto"
                onClick={() => onCrearEn(selFecha)}
              >
                + Crear servicio este día
              </button>
            )}
          </div>
        ) : (
          <ServiceDetailPanel
            servicio={servicio}
            esLider={esLider}
            usuarios={usuarios}
            ministerios={ministerios}
            requisitos={requisitos}
            miId={miId}
            onAsignar={onAsignar}
            onQuitar={onQuitar}
            onEditar={onEditar}
            asignando={asignando}
          />
        )}
      </aside>
    </div>
  );
}

// ---------- Vista Año ----------
function VistaAnio(props: {
  anio: number;
  porFecha: Record<string, Service[]>;
  selFecha: string | null;
  onDia: (f: string) => void;
  onVerMes: (f: string) => void;
  onVerSemana: (f: string) => void;
  esLider: boolean;
  usuarios: User[];
  ministerios: Ministry[];
  requisitos: PositionRequirement[];
  miId: string;
  onAsignar: (serviceId: string, userId: string, position: string, ministryId?: string | null) => void;
  onQuitar: (serviceId: string, assignmentId: string) => void;
  onEditar: (s: Service) => void;
  asignando: boolean;
}) {
  const {
    anio,
    porFecha,
    selFecha,
    onDia,
    onVerMes,
    onVerSemana,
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
  const lista = selFecha ? porFecha[selFecha] ?? [] : [];

  return (
    <>
      <div className="anio">
        {Array.from({ length: 12 }, (_, m) => {
          const primero = new Date(anio, m, 1);
          const offset = dayOfWeekMondayFirst(primero);
          const dias = new Date(anio, m + 1, 0).getDate();
          const celdas = [];
          for (let i = 0; i < offset; i++) celdas.push(<span key={`v${i}`} className="dia dia--vacio" />);
          for (let dd = 1; dd <= dias; dd++) {
            const f = isoDate(new Date(anio, m, dd));
            const items = porFecha[f] ?? [];
            const colores = [
              ...new Map(items.map((s) => [s.serviceType.color, s.serviceType.color])).values(),
            ].slice(0, 3);
            const cls = [
              'dia',
              selFecha === f && 'dia--sel',
              items.length === 0 && 'dia--atenuado',
            ]
              .filter(Boolean)
              .join(' ');
            celdas.push(
              <button key={f} type="button" className={cls} onClick={() => onDia(f)}>
                {dd}
                {colores.length > 0 && (
                  <span className="dia__pts">
                    {colores.map((c) => (
                      <i key={c} style={{ '--c': c } as CSSProperties} />
                    ))}
                  </span>
                )}
              </button>,
            );
          }
          return (
            <div key={m} className="mes">
              <h3>{capitalize(primero.toLocaleDateString('es-CO', { month: 'long' }))}</h3>
              <div className="mes__rejilla">
                {['L', 'M', 'X', 'J', 'V', 'S', 'D'].map((x) => (
                  <span key={x} className="mes__dia-n">
                    {x}
                  </span>
                ))}
                {celdas}
              </div>
            </div>
          );
        })}
      </div>

      <div className="caja detalle">
        {!selFecha && <p className="k-muted">Toca un día para ver sus servicios.</p>}
        {selFecha && (
          <>
            <div className="cro-year-detail-head">
              <strong>
                {capitalize(formatEsDate(selFecha, { weekday: 'long', day: 'numeric', month: 'long' }))}
              </strong>
              <div className="cro-modal__actions">
                <button
                  type="button"
                  className="k-btn k-btn--ghost k-btn--auto"
                  onClick={() => onVerMes(selFecha)}
                >
                  Ver mes
                </button>
                <button
                  type="button"
                  className="k-btn k-btn--auto"
                  onClick={() => onVerSemana(selFecha)}
                >
                  {esLider ? 'Ver semana' : 'Ver mi semana'}
                </button>
              </div>
            </div>

            {lista.length === 0 && <p className="k-muted">Sin servicios este día.</p>}
            {lista.map((s) => (
              <div key={s.id} className="caja cro-year-service-box">
                <ServiceDetailPanel
                  servicio={s}
                  esLider={esLider}
                  usuarios={usuarios}
                  ministerios={ministerios}
                  requisitos={requisitos}
                  miId={miId}
                  onAsignar={onAsignar}
                  onQuitar={onQuitar}
                  onEditar={onEditar}
                  asignando={asignando}
                />
              </div>
            ))}
          </>
        )}
      </div>
    </>
  );
}

// ---------- Vista Semana ----------
function VistaSemana(props: {
  semana: Date;
  diaSel: number;
  setDiaSel: (n: number) => void;
  porFecha: Record<string, Service[]>;
  servicio: Service | null;
  setSelId: (id: string | null) => void;
  requisitos: PositionRequirement[];
  esLider: boolean;
  usuarios: User[];
  ministerios: Ministry[];
  miId: string;
  onAsignar: (serviceId: string, userId: string, position: string, ministryId?: string | null) => void;
  onQuitar: (serviceId: string, assignmentId: string) => void;
  onEditar: (s: Service) => void;
  asignando: boolean;
  onCrearEn: (f: string) => void;
}) {
  const {
    semana,
    diaSel,
    setDiaSel,
    porFecha,
    servicio,
    setSelId,
    requisitos,
    esLider,
    usuarios,
    ministerios,
    miId,
    onAsignar,
    onQuitar,
    onEditar,
    asignando,
    onCrearEn,
  } = props;
  const dias = Array.from({ length: 7 }, (_, i) => addDays(semana, i));
  const hoyIso = isoDate(new Date());
  const top = (t: string) => ((parseMinutes(t) - 420) * 40) / 60;
  const alto = (d: string, h: string) => ((parseMinutes(h) - parseMinutes(d)) * 40) / 60;

  return (
    <div className="cro-semana">
      <div className="cro-semana__cal">
        <div className="cal-sel">
          {dias.map((d, i) => (
            <button
              key={i}
              type="button"
              className={`k-btn k-btn--auto ${i === diaSel ? '' : 'k-btn--ghost'}`}
              onClick={() => setDiaSel(i)}
            >
              {DIAS_CORTOS[i]} {d.getDate()}
            </button>
          ))}
        </div>

        <div className="cal">
          <div className="cal__head" />
          {dias.map((d, i) => (
            <div
              key={i}
              className={`cal__head ${isoDate(d) === hoyIso ? 'cal__head--hoy' : ''} ${i === diaSel ? 'cal__head--sel' : ''}`}
            >
              <b>{d.getDate()}</b>
              {DIAS_CORTOS[i]}
            </div>
          ))}
          <div className="cal__horas">
            {Array.from({ length: 16 }, (_, k) => 7 + k).map((h) => (
              <span key={h} style={{ top: ((h * 60 - 420) * 40) / 60 }}>
                {pad(h)}:00
              </span>
            ))}
          </div>
          {dias.map((d, i) => {
            const f = isoDate(d);
            return (
              <div key={i} className={`cal__col ${i === diaSel ? 'cal__col--sel' : ''}`}>
                {(porFecha[f] ?? []).map((s) => {
                  const cov = computeServiceCoverage(s, requisitos);
                  const isCancelled = s.status === 'CANCELLED';
                  return (
                    <button
                      key={s.id}
                      type="button"
                      className={`bloque ${isCancelled ? 'bloque--cancelled' : ''}`}
                      style={
                        {
                          top: Math.max(0, top(s.startTime)),
                          height: Math.max(alto(s.startTime, s.endTime), 36),
                          '--c': s.serviceType.color,
                        } as CSSProperties
                      }
                      aria-pressed={servicio?.id === s.id}
                      onClick={() => setSelId(s.id)}
                    >
                      <b>{s.title || s.serviceType.name}</b>
                      <small>
                        {shortTime(s.startTime)}–{shortTime(s.endTime)} ·{' '}
                        {isCancelled
                          ? 'Cancelado'
                          : cov.requiredCount > 0
                            ? `${cov.assignedCount}/${cov.requiredCount}`
                            : cov.assignedCount}
                      </small>
                    </button>
                  );
                })}
                {esLider && (porFecha[f] ?? []).length === 0 && (
                  <button
                    type="button"
                    className="k-btn k-btn--ghost k-btn--auto cro-vacio"
                    onClick={() => onCrearEn(f)}
                  >
                    + Crear
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </div>

      <aside className="caja cro-panel" aria-label="Detalle del servicio">
        {!servicio ? (
          <p className="k-muted">Toca un bloque para ver el detalle técnico y asignar personas.</p>
        ) : (
          <ServiceDetailPanel
            servicio={servicio}
            esLider={esLider}
            usuarios={usuarios}
            ministerios={ministerios}
            requisitos={requisitos}
            miId={miId}
            onAsignar={onAsignar}
            onQuitar={onQuitar}
            onEditar={onEditar}
            asignando={asignando}
          />
        )}
      </aside>
    </div>
  );
}