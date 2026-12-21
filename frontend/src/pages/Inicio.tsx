import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Bell } from "lucide-react";
import { toast } from "sonner";
import { listServices } from "@/lib/services.api";
import { listUsers } from "@/lib/users.api";
import { listMinistries } from "@/lib/ministries.api";
import { listMyServices, confirmAssignment } from "@/lib/my-schedule.api";
import {
  listNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  type AppNotification,
} from "@/lib/notifications.api";
import { formatFechaLarga, bogotaNow, nextShift, summarizeByMonth } from "@/lib/my-schedule";
import { getApiError } from "@/lib/api";
import type { Service } from "@/types";
import "./Inicio.css";

export type RolVista = "te" | "le" | "ad" | "dev";

interface Props {
  rol: RolVista;
  nombre: string;
}

const W = 400;
const H = 175;
const PAD = 28;
const MESES_CORTOS = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"];

function Barras({
  datos,
  max,
  color,
  etiquetas,
  label,
}: {
  datos: number[];
  max: number;
  color: string;
  etiquetas: string[];
  label: string;
}) {
  const safeMax = Math.max(max, 1);
  const ancho = (W - PAD * 2) / Math.max(datos.length, 1);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label} className="ch">
      {[0, 1, 2, 3].map((i) => {
        const y = PAD / 2 + ((H - PAD * 1.5) * i) / 3;
        return <line key={i} x1={PAD} x2={W - PAD / 2} y1={y} y2={y} className="ch-grid" />;
      })}
      {datos.map((v, i) => {
        const h = Math.max(((H - PAD * 1.5) * v) / safeMax, v > 0 ? 4 : 0);
        const x = PAD + i * ancho + ancho * 0.22;
        return (
          <g key={`${etiquetas[i]}-${i}`}>
            <rect
              x={x}
              y={H - PAD - h}
              width={ancho * 0.56}
              height={h}
              rx={5}
              fill={color}
              fillOpacity={v > 0 ? 0.9 : 0.2}
            >
              <title>{`${etiquetas[i]}: ${v}`}</title>
            </rect>
            <text x={x + ancho * 0.28} y={H - 8} textAnchor="middle" className="ch-txt">
              {etiquetas[i]}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

function getDateWindow() {
  const now = bogotaNow();
  const [y = 2026, m = 1] = now.dateKey.split("-").map(Number);
  const startYear = `${y}-01-01`;
  const endYear = `${y}-12-31`;
  return { today: now.dateKey, year: y, monthIndex: m - 1, startYear, endYear };
}

function normalizeDateKey(d: string): string {
  return d.slice(0, 10);
}

function formatServiceHeadline(s: Service): string {
  const dateKey = normalizeDateKey(s.date);
  return `${formatFechaLarga(dateKey)} · ${s.startTime}–${s.endTime}`;
}

function VistaSiervo() {
  const queryClient = useQueryClient();
  const { today, year, monthIndex, startYear, endYear } = useMemo(getDateWindow, []);

  const { data: myServices = [] } = useQuery({
    queryKey: ["my-services", startYear, endYear],
    queryFn: () => listMyServices(startYear, endYear),
  });

  const confirmMut = useMutation({
    mutationFn: (assignmentId: string) => confirmAssignment(assignmentId),
    onSuccess: () => {
      toast.success("Turno confirmado");
      void queryClient.invalidateQueries({ queryKey: ["my-services"] });
    },
    onError: (err) => toast.error(getApiError(err)),
  });

  const upcoming = useMemo(
    () => myServices.filter((s) => s.date >= today && s.assignment.status !== "REJECTED"),
    [myServices, today]
  );

  const proximo = useMemo(() => nextShift(myServices), [myServices]);
  const pendingNext = useMemo(
    () => upcoming.find((s) => s.assignment.status === "PENDING") ?? null,
    [upcoming]
  );

  const monthSummaries = useMemo(() => summarizeByMonth(myServices, year), [myServices, year]);
  const currentMonthTotal = monthSummaries[monthIndex]?.total ?? 0;
  const confirmedTotal = myServices.filter((s) => s.assignment.status === "CONFIRMED").length;
  const pendingTotal = upcoming.filter((s) => s.assignment.status === "PENDING").length;

  const chartMonths = useMemo(() => {
    const start = Math.max(0, monthIndex - 5);
    const slice = monthSummaries.slice(start, monthIndex + 1);
    return {
      etiquetas: slice.map((b) => MESES_CORTOS[b.month] ?? ""),
      datos: slice.map((b) => b.total),
      max: Math.max(...slice.map((b) => b.total), 4),
    };
  }, [monthSummaries, monthIndex]);

  return (
    <>
      <div className="card ancla">
        <div>
          <small className="eyebrow">Próximo turno asignado</small>
          <h2>
            {proximo
              ? `${formatFechaLarga(proximo.date)} · ${proximo.startTime}`
              : "Sin turnos próximos"}
          </h2>
          {proximo && (
            <p>
              {proximo.ministry} · {proximo.assignment.position}
            </p>
          )}
        </div>
        <div className="pct pct--sm">
          {proximo
            ? proximo.assignment.status === "CONFIRMED"
              ? "Confirmado"
              : "Pendiente"
            : "Al día"}
          <small>{upcoming.length} próximo(s) en {year}</small>
        </div>
      </div>

      {pendingNext && (
        <div className="card accion">
          <div>
            <strong>
              Confirma tu turno del {formatFechaLarga(pendingNext.date)} ({pendingNext.startTime})
            </strong>
            <span className="accion-sub">
              {pendingNext.ministry} · {pendingNext.assignment.position}
            </span>
          </div>
          <div className="acc-btns">
            <button
              className="btn"
              disabled={confirmMut.isPending}
              onClick={() => confirmMut.mutate(pendingNext.assignment.id)}
            >
              {confirmMut.isPending ? "Confirmando…" : "Confirmar turno"}
            </button>
            <Link to="/my-schedule" className="btn ghost">
              Ver mi horario
            </Link>
          </div>
        </div>
      )}

      <div className="stats">
        <div className="card stat">
          <b>{currentMonthTotal}</b>
          <span>Turnos este mes</span>
        </div>
        <div className="card stat">
          <b>{confirmedTotal}</b>
          <span>Confirmados en {year}</span>
        </div>
        <div className="card stat">
          <b>{pendingTotal}</b>
          <span>Por confirmar</span>
        </div>
      </div>

      <div className="grid2">
        <div className="card">
          <h3>Turnos últimos meses</h3>
          <Barras
            datos={chartMonths.datos}
            max={chartMonths.max}
            color="#479ffa"
            etiquetas={chartMonths.etiquetas}
            label="Turnos por mes"
          />
        </div>
        <div className="card">
          <h3>Mis próximos turnos</h3>
          {upcoming.length === 0 ? (
            <p className="empty-row">No tienes turnos pendientes por ahora.</p>
          ) : (
            upcoming.slice(0, 4).map((s) => (
              <div className="row" key={s.assignment.id}>
                <div>
                  <div>{s.serviceType} · {s.assignment.position}</div>
                  <span className="row-meta">
                    {formatFechaLarga(s.date)} · {s.startTime}
                  </span>
                </div>
                <span className={`tag ${s.assignment.status === "CONFIRMED" ? "ok" : "warn"}`}>
                  {s.assignment.status === "CONFIRMED" ? "Confirmado" : "Pendiente"}
                </span>
              </div>
            ))
          )}
        </div>
      </div>
    </>
  );
}

function VistaCoordinacion({ rol }: { rol: "le" | "ad" | "dev" }) {
  const { today, startYear, endYear } = useMemo(getDateWindow, []);

  const { data: services = [] } = useQuery({
    queryKey: ["services", startYear, endYear],
    queryFn: () => listServices({ from: startYear, to: endYear }),
  });

  const { data: users = [] } = useQuery({
    queryKey: ["users", false],
    queryFn: () => listUsers(true),
  });

  const { data: ministries = [] } = useQuery({
    queryKey: ["ministries"],
    queryFn: listMinistries,
  });

  const upcomingServices = useMemo(
    () =>
      services
        .filter((s) => normalizeDateKey(s.date) >= today && s.status !== "CANCELLED")
        .sort((a, b) => normalizeDateKey(a.date).localeCompare(normalizeDateKey(b.date))),
    [services, today]
  );

  const nextService = upcomingServices[0];
  const nextAssignments = nextService?.assignments ?? [];
  const nextConfirmed = nextAssignments.filter((a) => a.status === "CONFIRMED").length;
  const nextPending = nextAssignments.filter((a) => a.status === "PENDING").length;
  const nextCoveragePct =
    nextAssignments.length > 0
      ? Math.round((nextConfirmed / nextAssignments.length) * 100)
      : 0;

  const totalPendingGlobal = useMemo(
    () =>
      upcomingServices.reduce(
        (acc, svc) => acc + svc.assignments.filter((a) => a.status === "PENDING").length,
        0
      ),
    [upcomingServices]
  );

  const chartServices = useMemo(() => {
    const slice = upcomingServices.slice(0, 6);
    if (slice.length === 0) {
      return { etiquetas: ["—"], datos: [0], max: 4 };
    }
    return {
      etiquetas: slice.map((s) => normalizeDateKey(s.date).slice(5)),
      datos: slice.map((s) => s.assignments.length),
      max: Math.max(...slice.map((s) => s.assignments.length), 4),
    };
  }, [upcomingServices]);

  const ministryBreakdown = useMemo(() => {
    return ministries.slice(0, 5).map((m) => ({
      id: m.id,
      name: m.name,
      count: m._count?.users ?? users.filter((u) => u.ministries?.some((um) => um.ministry.id === m.id)).length,
    }));
  }, [ministries, users]);

  const rejectedSlots = useMemo(
    () =>
      upcomingServices.flatMap((svc) =>
        svc.assignments
          .filter((a) => a.status === "REJECTED")
          .map((a) => ({
            assignmentId: a.id,
            serviceId: svc.id,
            dateKey: normalizeDateKey(svc.date),
            startTime: svc.startTime,
            userName: a.user.name,
            position: a.position,
            reason: a.notes,
          }))
      ),
    [upcomingServices]
  );

  return (
    <>
      <div className="card ancla">
        <div>
          <small className="eyebrow">
            {nextService ? `Próximo culto · ${formatServiceHeadline(nextService)}` : "Cobertura de servicios"}
          </small>
          <h2>
            {nextService
              ? nextAssignments.length > 0
                ? `${nextConfirmed} de ${nextAssignments.length} asignaciones confirmadas`
                : nextService.title || nextService.serviceType.name
              : "Sin próximos servicios programados"}
          </h2>
          {nextService && nextAssignments.length > 0 && (
            <div className="meter">
              <i style={{ width: `${nextCoveragePct}%` }} />
            </div>
          )}
        </div>
        <div className="pct">
          {nextService && nextAssignments.length > 0 ? `${nextCoveragePct}%` : upcomingServices.length}
          <small>{nextService && nextAssignments.length > 0 ? "confirmado" : "próximos"}</small>
        </div>
      </div>

      {rol === "le" && rejectedSlots.length > 0 && (
        <div className="card accion">
          <div>
            <strong>
              {rejectedSlots.length} solicitud{rejectedSlots.length !== 1 ? "es" : ""} de reemplazo por cubrir
            </strong>
            <span className="accion-sub">
              {rejectedSlots[0].userName} ({rejectedSlots[0].position}) ·{" "}
              {formatFechaLarga(rejectedSlots[0].dateKey)} {rejectedSlots[0].startTime}
              {rejectedSlots[0].reason ? ` — Motivo: ${rejectedSlots[0].reason}` : ""}
            </span>
          </div>
          <div className="acc-btns">
            <Link
              to={`/calendar?serviceId=${rejectedSlots[0].serviceId}&date=${rejectedSlots[0].dateKey}`}
              className="btn"
            >
              Ir a cubrir turno
            </Link>
            <Link to="/inbox" className="btn ghost">
              Ver bandeja
            </Link>
          </div>
        </div>
      )}

      {totalPendingGlobal > 0 && (
        <div className="card accion">
          <div>
            <strong>
              {totalPendingGlobal} asignación{totalPendingGlobal !== 1 ? "es" : ""} esperando confirmación
            </strong>
            <span className="accion-sub">
              Revisa el cronograma para dar seguimiento al equipo asignado.
            </span>
          </div>
          <div className="acc-btns">
            <Link to="/calendar" className="btn">
              Abrir cronograma
            </Link>
          </div>
        </div>
      )}

      <div className="stats">
        <div className="card stat">
          <b>{upcomingServices.length}</b>
          <span>Servicios próximos</span>
        </div>
        <div className="card stat">
          <b>{users.length}</b>
          <span>Siervos activos</span>
        </div>
        <div className="card stat">
          <b>{ministries.length}</b>
          <span>{rol === "le" ? "Ministerios" : "Ministerios activos"}</span>
        </div>
      </div>

      <div className="grid2">
        <div className="card">
          <h3>Asignaciones por próximo servicio</h3>
          <Barras
            datos={chartServices.datos}
            max={chartServices.max}
            color={rol === "ad" ? "#4ebe96" : "#ffa16c"}
            etiquetas={chartServices.etiquetas}
            label="Asignaciones por servicio"
          />
        </div>

        <div className="card">
          <h3>
            {nextPending > 0 ? "Pendientes de respuesta" : "Ministerios del equipo"}
          </h3>
          {nextPending > 0 && nextService ? (
            nextService.assignments
              .filter((a) => a.status === "PENDING")
              .slice(0, 4)
              .map((a) => (
                <div className="row" key={a.id}>
                  <div>
                    <div>{a.user.name}</div>
                    <span className="row-meta">
                      {a.position}
                      {a.ministry ? ` · ${a.ministry.name}` : ""}
                    </span>
                  </div>
                  <span className="tag warn">Pendiente</span>
                </div>
              ))
          ) : ministryBreakdown.length === 0 ? (
            <p className="empty-row">No hay ministerios registrados aún.</p>
          ) : (
            ministryBreakdown.map((m) => (
              <div className="row" key={m.id}>
                <div>{m.name}</div>
                <span className="tag ok">{m.count} personas</span>
              </div>
            ))
          )}
        </div>
      </div>
    </>
  );
}

function CampanaNotificaciones() {
  const [abierta, setAbierta] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();
  const qc = useQueryClient();

  const { data } = useQuery({
    queryKey: ["notifications"],
    queryFn: listNotifications,
    refetchInterval: 30_000,
  });

  const markOne = useMutation({
    mutationFn: (id: string) => markNotificationRead(id),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["notifications"] }),
  });

  const markAll = useMutation({
    mutationFn: markAllNotificationsRead,
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["notifications"] }),
  });

  useEffect(() => {
    if (!abierta) return;
    const cerrar = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setAbierta(false);
    };
    document.addEventListener("click", cerrar);
    return () => document.removeEventListener("click", cerrar);
  }, [abierta]);

  const items = data?.notifications ?? [];
  const unread = data?.unreadCount ?? 0;

  const abrir = (n: AppNotification) => {
    if (!n.readAt) markOne.mutate(n.id);
    setAbierta(false);
    if (n.link) navigate(n.link);
  };

  return (
    <div className="campana-wrap" ref={ref}>
      <button
        type="button"
        className="campana"
        aria-haspopup="true"
        aria-expanded={abierta}
        aria-label="Notificaciones"
        onClick={() => setAbierta((v) => !v)}
      >
        <Bell size={18} strokeWidth={1.75} aria-hidden="true" />
        {unread > 0 && <b>{unread > 9 ? "9+" : unread}</b>}
      </button>

      {abierta && (
        <div className="bandeja-menu">
          <div className="bm-head">Notificaciones</div>
          {items.length === 0 ? (
            <p className="bm-empty">No tienes notificaciones.</p>
          ) : (
            items.slice(0, 6).map((n) => (
              <button
                key={n.id}
                type="button"
                className={`bm-row ${n.readAt ? "leido" : ""}`}
                onClick={() => abrir(n)}
              >
                <span className="bm-txt">
                  <strong>{n.title}</strong>
                  <small>{n.message}</small>
                </span>
                {!n.readAt && <span className="bm-dot" aria-hidden="true" />}
              </button>
            ))
          )}
          <div className="bm-foot">
            <Link to="/inbox" className="bm-link" onClick={() => setAbierta(false)}>
              Ver todas
            </Link>
            {unread > 0 && (
              <button
                type="button"
                className="bm-todo"
                onClick={() => markAll.mutate()}
              >
                Marcar leídas
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export function Inicio({ rol, nombre }: Props) {
  const { today, startYear, endYear } = useMemo(getDateWindow, []);

  const { data: services = [] } = useQuery({
    queryKey: ["services", startYear, endYear],
    queryFn: () => listServices({ from: startYear, to: endYear }),
  });

  const nextService = useMemo(
    () =>
      services
        .filter((s) => normalizeDateKey(s.date) >= today && s.status !== "CANCELLED")
        .sort((a, b) => normalizeDateKey(a.date).localeCompare(normalizeDateKey(b.date)))[0],
    [services, today]
  );

  return (
    <div className="inicio">
      <header className="top">
        <div>
          <small className="eyebrow">
            {nextService
              ? `Próximo servicio · ${formatServiceHeadline(nextService)}`
              : "Panel general de ministerio"}
          </small>
          <h1>Hola{nombre ? `, ${nombre}` : ""}</h1>
        </div>
        <div className="top-actions">
          <Link to="/calendar" className="btn ghost">
            Cronograma
          </Link>
          <Link to="/my-schedule" className="btn">
            Mi horario
          </Link>
          <CampanaNotificaciones />
        </div>
      </header>

      {rol === "te" ? <VistaSiervo /> : <VistaCoordinacion rol={rol} />}
    </div>
  );
}