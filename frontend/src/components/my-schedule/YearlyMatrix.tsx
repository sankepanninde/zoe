import { useEffect, useMemo, useState } from 'react';
import { ETIQUETA_ESTADO, bogotaNow, type MyService } from '@/lib/my-schedule';

const MESES = [
  'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
  'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre',
];
const MESES_CORTOS = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
const DIAS_SEMANA_CORTOS = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
const DIAS_CORTOS = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
const DIAS_LARGOS = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];

const pad = (n: number) => String(n).padStart(2, '0');
const claveFecha = (y: number, m: number, d: number) => `${y}-${pad(m + 1)}-${pad(d)}`;
const claseEstado = (estado: MyService['assignment']['status']) => estado.toLowerCase();

function claseDia(lista: MyService[]) {
  if (lista.some((s) => s.assignment.status === 'PENDING')) return 'warm';
  if (lista.every((s) => s.assignment.status === 'CONFIRMED')) return 'ok';
  return 'no';
}

function parseUtcDateParts(dateKey: string) {
  const [y = 0, m = 1, d = 1] = dateKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return {
    dow: DIAS_SEMANA_CORTOS[dt.getUTCDay()] ?? '',
    day: d,
    monthIndex: m - 1,
    monthShort: MESES_CORTOS[m - 1] ?? '',
    monthLong: MESES[m - 1] ?? '',
  };
}

interface Props {
  year: number;
  porDia: Map<string, MyService[]>;
  onReplace: (service: MyService) => void;
  onConfirm?: (assignmentId: string) => void;
  confirmando?: boolean;
}

export function YearlyMatrix({ year, porDia, onReplace, onConfirm, confirmando = false }: Props) {
  const ahora = new Date();
  const anioActual = ahora.getFullYear();
  const mesActual = ahora.getMonth();

  const [vista, setVista] = useState<'lista' | 'mes' | 'anio'>('lista');
  const [mes, setMes] = useState(year === anioActual ? mesActual : 0);
  const [fecha, setFecha] = useState<string | null>(null);
  const [verPasados, setVerPasados] = useState(false);

  // Al cambiar a vista Mes, preseleccionar el primer día con turno de ese mes
  useEffect(() => {
    if (vista !== 'mes') return;
    const prefix = `${year}-${pad(mes + 1)}-`;
    if (fecha && fecha.startsWith(prefix) && (porDia.get(fecha)?.length ?? 0) > 0) return;

    const hoyKey = bogotaNow().dateKey;
    const keysInMonth = [...porDia.keys()].filter((k) => k.startsWith(prefix)).sort();
    const nextInMonth = keysInMonth.find((k) => k >= hoyKey) ?? keysInMonth[0] ?? null;
    setFecha(nextInMonth);
  }, [vista, year, mes, porDia, fecha]);

  const lista = fecha ? porDia.get(fecha) ?? [] : [];

  return (
    <div className="mc">
      <div className="mc__barra">
        <div className="mc__seg" role="group" aria-label="Vista">
          <button type="button" aria-pressed={vista === 'lista'} onClick={() => setVista('lista')}>
            Lista
          </button>
          <button type="button" aria-pressed={vista === 'mes'} onClick={() => setVista('mes')}>
            Mes
          </button>
          <button type="button" aria-pressed={vista === 'anio'} onClick={() => setVista('anio')}>
            Año
          </button>
        </div>

        {vista === 'mes' && (
          <div className="mc__nav">
            <button type="button" aria-label="Mes anterior" disabled={mes === 0} onClick={() => setMes((m) => m - 1)}>‹</button>
            <strong>{MESES[mes]} {year}</strong>
            <button type="button" aria-label="Mes siguiente" disabled={mes === 11} onClick={() => setMes((m) => m + 1)}>›</button>
          </div>
        )}

        {(vista === 'lista' || vista === 'anio') && (
          <label className="mc__pasados">
            <input type="checkbox" checked={verPasados} onChange={(e) => setVerPasados(e.target.checked)} />
            Mostrar pasados
          </label>
        )}
      </div>

      {vista === 'lista' && (
        <VistaLista
          year={year}
          anioActual={anioActual}
          porDia={porDia}
          verPasados={verPasados}
          onVerPasados={() => setVerPasados(true)}
          onReplace={onReplace}
          onConfirm={onConfirm}
          confirmando={confirmando}
        />
      )}

      {vista !== 'lista' && (
        <div className="mc__cuerpo">
          <div>
            {vista === 'mes' ? (
              <VistaMes year={year} mes={mes} porDia={porDia} fecha={fecha} onElegir={setFecha} />
            ) : (
              <VistaAnio
                year={year}
                porDia={porDia}
                fecha={fecha}
                onElegir={setFecha}
                verPasados={verPasados}
                anioActual={anioActual}
                mesActual={mesActual}
              />
            )}
          </div>

          <aside className="mc__panel" aria-live="polite">
            <PanelDia
              fecha={fecha}
              servicios={lista}
              onReplace={onReplace}
              onConfirm={onConfirm}
              confirmando={confirmando}
            />
          </aside>
        </div>
      )}
    </div>
  );
}

function VistaLista(props: {
  year: number;
  anioActual: number;
  porDia: Map<string, MyService[]>;
  verPasados: boolean;
  onVerPasados: () => void;
  onReplace: (service: MyService) => void;
  onConfirm?: (assignmentId: string) => void;
  confirmando: boolean;
}) {
  const { year, anioActual, porDia, verPasados, onVerPasados, onReplace, onConfirm, confirmando } = props;
  const hoyKey = bogotaNow().dateKey;
  const mostrarTodos = verPasados || year < anioActual;

  const gruposPorMes = useMemo(() => {
    const items: MyService[] = [];
    for (const list of porDia.values()) {
      for (const s of list) {
        if (!mostrarTodos && s.date < hoyKey) continue;
        items.push(s);
      }
    }
    items.sort((a, b) => `${a.date}T${a.startTime}`.localeCompare(`${b.date}T${b.startTime}`));

    const byMonth = new Map<number, MyService[]>();
    for (const s of items) {
      const m = Number(s.date.slice(5, 7)) - 1;
      const arr = byMonth.get(m) ?? [];
      arr.push(s);
      byMonth.set(m, arr);
    }
    return [...byMonth.entries()];
  }, [porDia, mostrarTodos, hoyKey]);

  if (gruposPorMes.length === 0) {
    return (
      <div className="k-panel ms-empty">
        <p style={{ margin: 0 }}>No tienes turnos próximos en {year}.</p>
        {!mostrarTodos && (
          <div style={{ marginTop: 12 }}>
            <button type="button" className="mc__btn" onClick={onVerPasados}>
              Ver turnos pasados de {year}
            </button>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="ms-lista-wrap">
      {gruposPorMes.map(([monthIdx, items]) => (
        <section key={monthIdx} className="ms-lista-mes">
          <div className="ms-lista-mes__head">
            <span className="k-label">{MESES[monthIdx]}</span>
            <span className="k-muted">
              {items.length === 1 ? '1 turno' : `${items.length} turnos`}
            </span>
          </div>

          <div className="ms-lista-items">
            {items.map((s) => {
              const p = parseUtcDateParts(s.date);
              const estado = s.assignment.status;
              const esPasado = s.date < hoyKey;
              return (
                <article
                  key={s.assignment.id}
                  className={`ms-turno-card ${esPasado ? 'ms-turno-card--past' : ''}`}
                >
                  <div className="ms-turno-fecha" aria-hidden="true">
                    <span className="ms-turno-fecha__dow">{p.dow}</span>
                    <strong className="ms-turno-fecha__num">{p.day}</strong>
                    <span className="ms-turno-fecha__mes">{p.monthShort}</span>
                  </div>

                  <div className="ms-turno-info">
                    <div className="ms-turno-info__top">
                      <strong className="ms-turno-cargo">{s.assignment.position}</strong>
                      <span className="ms-turno-min">{s.ministry}</span>
                    </div>
                    <div className="ms-turno-info__meta">
                      <strong className="ms-turno-hora">{s.startTime}</strong>
                      {s.soundCheckTime && (
                        <span className="ms-turno-sc">Prueba {s.soundCheckTime}</span>
                      )}
                      <span className="k-muted">· {s.serviceType}</span>
                    </div>
                  </div>

                  <div className="ms-turno-acciones">
                    <span className={`mc__pill mc__pill--${claseEstado(estado)}`}>
                      {ETIQUETA_ESTADO[estado]}
                    </span>
                    {onConfirm && estado === 'PENDING' && !esPasado && (
                      <button
                        type="button"
                        className="mc__btn mc__btn--primary"
                        disabled={confirmando}
                        onClick={() => onConfirm(s.assignment.id)}
                      >
                        Confirmar
                      </button>
                    )}
                    {estado !== 'REJECTED' && !esPasado && (
                      <button type="button" className="mc__btn" onClick={() => onReplace(s)}>
                        Reemplazo
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}

function VistaMes(props: {
  year: number;
  mes: number;
  porDia: Map<string, MyService[]>;
  fecha: string | null;
  onElegir: (f: string) => void;
}) {
  const { year, mes, porDia, fecha, onElegir } = props;
  const offset = (new Date(year, mes, 1).getDay() + 6) % 7;
  const dias = new Date(year, mes + 1, 0).getDate();
  const celdas: Array<number | null> = [
    ...Array.from({ length: offset }, () => null),
    ...Array.from({ length: dias }, (_, i) => i + 1),
  ];
  while (celdas.length % 7 !== 0) celdas.push(null);

  return (
    <div className="mc__cal">
      <div className="mc__dows">
        {DIAS_CORTOS.map((d) => <span key={d}>{d}</span>)}
      </div>
      <div className="mc__grid">
        {celdas.map((dia, i) => {
          if (dia === null) return <span key={`v${i}`} className="mc__vacio" />;
          const f = claveFecha(year, mes, dia);
          const lista = porDia.get(f) ?? [];
          return (
            <button
              key={f}
              type="button"
              className={`mc__dia ${lista.length > 0 ? 'mc__dia--has' : ''}`}
              aria-pressed={fecha === f}
              onClick={() => onElegir(f)}
            >
              <span className="mc__dia-num">{dia}</span>
              {lista.map((s) => (
                <span key={s.assignment.id} className={`mc__chip mc__chip--${claseEstado(s.assignment.status)}`}>
                  {s.startTime} · {s.assignment.position}
                </span>
              ))}
              {lista.length > 0 && (
                <span className="mc__dots">
                  {lista.map((s) => (
                    <i key={s.assignment.id} className={`mc__dot mc__dot--${claseEstado(s.assignment.status)}`} />
                  ))}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function VistaAnio(props: {
  year: number;
  porDia: Map<string, MyService[]>;
  fecha: string | null;
  onElegir: (f: string) => void;
  verPasados: boolean;
  anioActual: number;
  mesActual: number;
}) {
  const { year, porDia, fecha, onElegir, verPasados, anioActual, mesActual } = props;
  const meses = Array.from({ length: 12 }, (_, m) => m).filter((m) => {
    if (verPasados) return true;
    if (year > anioActual) return true;
    if (year < anioActual) return false;
    return m >= mesActual;
  });

  return (
    <div className="mc__anio">
      {meses.map((m) => {
        const offset = (new Date(year, m, 1).getDay() + 6) % 7;
        const dias = new Date(year, m + 1, 0).getDate();
        const total = Array.from({ length: dias }, (_, i) => porDia.get(claveFecha(year, m, i + 1))?.length ?? 0)
          .reduce((a, b) => a + b, 0);
        return (
          <article key={m} className="mc__mini">
            <header className="mc__mini-head">
              <strong>{MESES[m]}</strong>
              <small>{total === 1 ? '1 turno' : `${total} turnos`}</small>
            </header>
            <div className="mc__mini-grid">
              {DIAS_CORTOS.map((d) => <span key={d}>{d[0]}</span>)}
              {Array.from({ length: offset }, (_, i) => <span key={`v${i}`} />)}
              {Array.from({ length: dias }, (_, i) => {
                const dd = i + 1;
                const f = claveFecha(year, m, dd);
                const lista = porDia.get(f) ?? [];
                if (lista.length === 0) return <span key={f}>{dd}</span>;
                return (
                  <button
                    key={f}
                    type="button"
                    className={`mc__mini-dia mc__mini-dia--${claseDia(lista)}`}
                    aria-pressed={fecha === f}
                    aria-label={`${dd} de ${MESES[m]}, ${lista.length} turnos`}
                    onClick={() => onElegir(f)}
                  >
                    {dd}
                  </button>
                );
              })}
            </div>
          </article>
        );
      })}
    </div>
  );
}

function PanelDia(props: {
  fecha: string | null;
  servicios: MyService[];
  onReplace: (service: MyService) => void;
  onConfirm?: (assignmentId: string) => void;
  confirmando: boolean;
}) {
  const { fecha, servicios, onReplace, onConfirm, confirmando } = props;

  if (!fecha) {
    return <p className="mc__muted">Toca un día para ver tus turnos aquí.</p>;
  }

  const d = new Date(fecha + 'T00:00');
  return (
    <>
      <h3>
        {DIAS_LARGOS[d.getDay()]} {d.getDate()} de {MESES[d.getMonth()].toLowerCase()}
      </h3>

      {servicios.length === 0 && <p className="mc__muted">No tienes turnos este día.</p>}

      {servicios.map((s) => {
        const estado = s.assignment.status;
        return (
          <div key={s.assignment.id} className="mc__srv">
            <div className="mc__srv-top">
              <strong>{s.assignment.position}</strong>
              <span className={`mc__pill mc__pill--${claseEstado(estado)}`}>{ETIQUETA_ESTADO[estado]}</span>
            </div>
            <div className="ms-turno-info__meta">
              <strong className="ms-turno-hora">{s.startTime}</strong>
              {s.soundCheckTime && <span className="ms-turno-sc">Prueba {s.soundCheckTime}</span>}
            </div>
            <small>{s.ministry} · {s.serviceType}</small>
            <div className="mc__acc">
              {onConfirm && estado === 'PENDING' && (
                <button
                  type="button"
                  className="mc__btn mc__btn--primary"
                  disabled={confirmando}
                  onClick={() => onConfirm(s.assignment.id)}
                >
                  Confirmar
                </button>
              )}
              {estado !== 'REJECTED' && (
                <button type="button" className="mc__btn" onClick={() => onReplace(s)}>
                  Reemplazo
                </button>
              )}
            </div>
          </div>
        );
      })}
    </>
  );
}