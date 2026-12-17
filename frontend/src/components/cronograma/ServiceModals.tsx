import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { getApiError } from '@/lib/api';
import {
  autoAssign,
  type AutoAssignCustomSlotInput,
  bulkUpsertRequirements,
  createService,
  createServiceType,
  deleteService,
  listRequirements,
  listServiceTypes,
  seedDefaultServiceTypes,
  seedYear,
  updateService,
  updateServiceType,
  type CreateServicePayload,
  type RequirementInput,
  type Shift,
} from '@/lib/services.api';
import {
  SONIDO_POSITIONS,
  capitalize,
  formatEsDate,
  isSafeHttpUrl,
  parseMinutes,
  serviceDateKey,
  shortTime,
} from '@/lib/cronograma';
import type { Ministry, Service, User } from '@/types';

const COLORES_TIPO = ['#4ebe96', '#479ffa', '#ffa16c', '#b6d6ff', '#d6fe51', '#f0616d'];

export function ServiceFormModal(props: {
  fechaInicial?: string;
  servicioEditar?: Service | null;
  tipos: { id: string; name: string }[];
  onCerrar: () => void;
  onEliminado?: (id: string) => void;
}) {
  const { fechaInicial, servicioEditar, tipos, onCerrar, onEliminado } = props;
  const esEdicion = !!servicioEditar;
  const qc = useQueryClient();

  const [tipoId, setTipoId] = useState(servicioEditar?.serviceTypeId ?? tipos[0]?.id ?? '');
  const [fecha, setFecha] = useState(
    servicioEditar ? serviceDateKey(servicioEditar) : (fechaInicial ?? ''),
  );
  const [inicio, setInicio] = useState(servicioEditar ? shortTime(servicioEditar.startTime) : '07:00');
  const [fin, setFin] = useState(servicioEditar ? shortTime(servicioEditar.endTime) : '09:45');
  const [titulo, setTitulo] = useState(servicioEditar?.title ?? '');
  const [lugar, setLugar] = useState(servicioEditar?.location ?? 'Auditorio Principal');
  const [soundCheckTime, setSoundCheckTime] = useState(
    servicioEditar?.soundCheckTime ? shortTime(servicioEditar.soundCheckTime) : '06:15',
  );
  const [sceneName, setSceneName] = useState(servicioEditar?.sceneName ?? '');
  const [patchName, setPatchName] = useState(servicioEditar?.patchName ?? '');
  const [inputListCount, setInputListCount] = useState(
    servicioEditar?.inputListCount ? String(servicioEditar.inputListCount) : '',
  );
  const [setlistUrl, setSetlistUrl] = useState(servicioEditar?.setlistUrl ?? '');
  const [notes, setNotes] = useState(servicioEditar?.notes ?? '');
  const [confirmarBorrar, setConfirmarBorrar] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!esEdicion && !tipoId && tipos[0]) setTipoId(tipos[0].id);
  }, [esEdicion, tipos, tipoId]);

  const guardar = useMutation({
    mutationFn: (payload: CreateServicePayload) =>
      esEdicion && servicioEditar
        ? updateService(servicioEditar.id, payload)
        : createService(payload),
    onSuccess: () => {
      toast.success(esEdicion ? 'Servicio actualizado' : 'Servicio creado');
      void qc.invalidateQueries({ queryKey: ['services'] });
      onCerrar();
    },
    onError: (e) => setError(getApiError(e)),
  });

  const borrar = useMutation({
    mutationFn: () => deleteService(servicioEditar!.id),
    onSuccess: () => {
      toast.success('Servicio eliminado');
      void qc.invalidateQueries({ queryKey: ['services'] });
      if (servicioEditar && onEliminado) onEliminado(servicioEditar.id);
      onCerrar();
    },
    onError: (e) => setError(getApiError(e)),
  });

  const sembrarTipos = useMutation({
    mutationFn: () => seedDefaultServiceTypes(),
    onSuccess: () => {
      toast.success('Tipos de servicio cargados');
      void qc.invalidateQueries({ queryKey: ['service-types'] });
    },
    onError: (e) => toast.error(getApiError(e)),
  });

  const enviar = (e: FormEvent) => {
    e.preventDefault();
    if (!tipoId) {
      setError('Elige un tipo de servicio.');
      return;
    }
    if (parseMinutes(fin) <= parseMinutes(inicio)) {
      setError('La hora de fin debe ser posterior a la hora de inicio.');
      return;
    }
    const cleanUrl = setlistUrl.trim();
    if (cleanUrl && !isSafeHttpUrl(cleanUrl)) {
      setError('El enlace del setlist debe iniciar con http:// o https://');
      return;
    }
    const parsedChannels = inputListCount.trim() ? Number(inputListCount.trim()) : null;
    if (
      parsedChannels !== null &&
      (!Number.isInteger(parsedChannels) || parsedChannels < 1 || parsedChannels > 500)
    ) {
      setError('Canales debe ser un entero entre 1 y 500.');
      return;
    }

    setError(null);
    guardar.mutate({
      serviceTypeId: tipoId,
      date: fecha,
      startTime: inicio,
      endTime: fin,
      title: titulo.trim() || null,
      location: lugar.trim() || null,
      soundCheckTime: soundCheckTime.trim() || null,
      sceneName: sceneName.trim() || null,
      patchName: patchName.trim() || null,
      inputListCount: parsedChannels,
      setlistUrl: cleanUrl || null,
      notes: notes.trim() || null,
    });
  };

  return (
    <div className="k-scrim cro-scrim" role="presentation" onClick={onCerrar}>
      <form
        role="dialog"
        aria-modal="true"
        aria-label={esEdicion ? 'Editar servicio y ficha técnica' : 'Nuevo servicio'}
        className="k-sheet cro-modal"
        onClick={(e) => e.stopPropagation()}
        onSubmit={enviar}
      >
        <div className="cro-modal__head">
          <div>
            <span className="k-label">Cronograma de Sonido</span>
            <h2 className="k-sheet__title">
              {esEdicion ? 'Editar servicio y ficha técnica' : 'Nuevo servicio'}
            </h2>
          </div>
          <button
            type="button"
            className="k-btn k-btn--ghost k-btn--auto"
            onClick={onCerrar}
          >
            Cerrar
          </button>
        </div>

        <div className="cro-modal__grid">
          <label className="k-field">
            <span className="k-field__label">Tipo de servicio</span>
            <select className="k-select" value={tipoId} onChange={(e) => setTipoId(e.target.value)}>
              {tipos.length === 0 && <option value="">Sin tipos de servicio</option>}
              {tipos.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </label>

          <label className="k-field">
            <span className="k-field__label">Fecha</span>
            <input
              className="k-input"
              type="date"
              value={fecha}
              onChange={(e) => setFecha(e.target.value)}
              required
            />
          </label>
        </div>

        {tipos.length === 0 && (
          <button
            type="button"
            className="k-btn k-btn--ghost k-btn--auto"
            disabled={sembrarTipos.isPending}
            onClick={() => sembrarTipos.mutate()}
          >
            {sembrarTipos.isPending ? 'Cargando…' : 'Cargar tipos por defecto'}
          </button>
        )}

        <div className="cro-modal__grid3">
          <label className="k-field">
            <span className="k-field__label">Inicio</span>
            <input
              className="k-input"
              type="time"
              value={inicio}
              onChange={(e) => setInicio(e.target.value)}
              required
            />
          </label>
          <label className="k-field">
            <span className="k-field__label">Fin</span>
            <input
              className="k-input"
              type="time"
              value={fin}
              onChange={(e) => setFin(e.target.value)}
              required
            />
          </label>
          <label className="k-field">
            <span className="k-field__label">Prueba de sonido</span>
            <input
              className="k-input"
              type="time"
              value={soundCheckTime}
              onChange={(e) => setSoundCheckTime(e.target.value)}
            />
          </label>
        </div>

        <div className="cro-modal__grid">
          <label className="k-field">
            <span className="k-field__label">Título (opcional)</span>
            <input
              className="k-input"
              value={titulo}
              onChange={(e) => setTitulo(e.target.value)}
              placeholder="Ej. Servicio Dominical — 1er Turno"
              maxLength={120}
            />
          </label>
          <label className="k-field">
            <span className="k-field__label">Lugar</span>
            <input
              className="k-input"
              value={lugar}
              onChange={(e) => setLugar(e.target.value)}
              placeholder="Auditorio Principal"
              maxLength={100}
            />
          </label>
        </div>

        <div className="cro-tech-section">
          <span className="k-label">Ficha técnica de sonido</span>
          <div className="cro-modal__grid3">
            <label className="k-field">
              <span className="k-field__label">Escena consola</span>
              <input
                className="k-input"
                value={sceneName}
                onChange={(e) => setSceneName(e.target.value)}
                placeholder="Ej. Domingo_AM"
                maxLength={100}
              />
            </label>
            <label className="k-field">
              <span className="k-field__label">Patch</span>
              <input
                className="k-input"
                value={patchName}
                onChange={(e) => setPatchName(e.target.value)}
                placeholder="Ej. Standard_32ch"
                maxLength={100}
              />
            </label>
            <label className="k-field">
              <span className="k-field__label">Canales (Input List)</span>
              <input
                className="k-input"
                type="number"
                min={1}
                max={500}
                value={inputListCount}
                onChange={(e) => setInputListCount(e.target.value)}
                placeholder="24"
              />
            </label>
          </div>

          <label className="k-field">
            <span className="k-field__label">Enlace de Setlist / Repertorio</span>
            <input
              className="k-input"
              type="url"
              value={setlistUrl}
              onChange={(e) => setSetlistUrl(e.target.value)}
              placeholder="https://..."
              maxLength={300}
            />
          </label>

          <label className="k-field">
            <span className="k-field__label">Notas técnicas</span>
            <textarea
              className="k-textarea"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Detalles de microfonía, in-ears, músicos invitados…"
              maxLength={500}
            />
          </label>
        </div>

        {error && (
          <p className="k-error" role="alert">
            {error}
          </p>
        )}

        <div className="cro-modal__foot">
          {esEdicion ? (
            confirmarBorrar ? (
              <div className="cro-confirm-del">
                <span className="k-muted">¿Eliminar este servicio?</span>
                <button
                  type="button"
                  className="k-btn k-btn--ghost k-btn--auto"
                  onClick={() => setConfirmarBorrar(false)}
                >
                  No
                </button>
                <button
                  type="button"
                  className="k-btn cro-btn-danger k-btn--auto"
                  disabled={borrar.isPending}
                  onClick={() => borrar.mutate()}
                >
                  {borrar.isPending ? 'Eliminando…' : 'Sí, eliminar'}
                </button>
              </div>
            ) : (
              <button
                type="button"
                className="k-btn k-btn--ghost k-btn--auto cro-text-danger"
                onClick={() => setConfirmarBorrar(true)}
              >
                Eliminar servicio
              </button>
            )
          ) : (
            <span />
          )}

          <div className="cro-modal__actions">
            <button type="button" className="k-btn k-btn--ghost k-btn--auto" onClick={onCerrar}>
              Cancelar
            </button>
            <button type="submit" className="k-btn k-btn--auto" disabled={guardar.isPending}>
              {guardar.isPending ? 'Guardando…' : esEdicion ? 'Guardar cambios' : 'Crear servicio'}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}

function TiposPanel() {
  const qc = useQueryClient();
  const [nombre, setNombre] = useState('');
  const [color, setColor] = useState(COLORES_TIPO[0]);
  const [error, setError] = useState<string | null>(null);

  const tipos = useQuery({
    queryKey: ['service-types', 'all'],
    queryFn: () => listServiceTypes(true),
  });

  const sembrarTipos = useMutation({
    mutationFn: () => seedDefaultServiceTypes(),
    onSuccess: () => {
      toast.success('Tipos por defecto cargados');
      void qc.invalidateQueries({ queryKey: ['service-types'] });
    },
    onError: (e) => toast.error(getApiError(e)),
  });

  const crear = useMutation({
    mutationFn: () => createServiceType({ name: nombre.trim(), color }),
    onSuccess: () => {
      toast.success('Tipo agregado');
      setNombre('');
      setError(null);
      void qc.invalidateQueries({ queryKey: ['service-types'] });
    },
    onError: (e) => setError(getApiError(e)),
  });

  const actualizar = useMutation({
    mutationFn: (v: { id: string; active: boolean }) => updateServiceType(v.id, { active: v.active }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['service-types'] });
    },
    onError: (e) => toast.error(getApiError(e)),
  });

  const enviar = (e: FormEvent) => {
    e.preventDefault();
    if (!nombre.trim()) {
      setError('Escribe un nombre para el tipo.');
      return;
    }
    setError(null);
    crear.mutate();
  };

  return (
    <div className="cro-modal__stack">
      <form onSubmit={enviar} className="cro-modal__stack">
        <label className="k-field">
          <span className="k-field__label">Nuevo tipo de culto</span>
          <input
            className="k-input"
            value={nombre}
            onChange={(e) => setNombre(e.target.value)}
            placeholder="Ej. Culto Dominical, Ensayo, Vigilia"
            maxLength={50}
          />
        </label>

        <div>
          <span className="k-field__label">Color identificador</span>
          <div className="cro-color-row">
            {COLORES_TIPO.map((c) => (
              <button
                key={c}
                type="button"
                aria-label={`Color ${c}`}
                aria-pressed={color === c}
                onClick={() => setColor(c)}
                className="cro-color-swatch"
                style={{
                  background: c,
                  borderColor: color === c ? '#ffffff' : 'transparent',
                }}
              />
            ))}
          </div>
        </div>

        {error && (
          <p className="k-error" role="alert">
            {error}
          </p>
        )}

        <div className="cro-modal__actions">
          {tipos.data?.length === 0 && (
            <button
              type="button"
              className="k-btn k-btn--ghost k-btn--auto"
              disabled={sembrarTipos.isPending}
              onClick={() => sembrarTipos.mutate()}
            >
              {sembrarTipos.isPending ? 'Cargando…' : 'Cargar tipos por defecto'}
            </button>
          )}
          <button type="submit" className="k-btn k-btn--auto" disabled={crear.isPending}>
            {crear.isPending ? 'Agregando…' : 'Agregar tipo'}
          </button>
        </div>
      </form>

      <div className="cro-list-divider">
        {tipos.isPending && <p className="k-muted">Cargando tipos…</p>}
        {tipos.isError && (
          <p className="k-error" role="alert">
            {getApiError(tipos.error)}
          </p>
        )}
        {tipos.data?.length === 0 && <p className="k-muted">Todavía no hay tipos creados.</p>}
        {tipos.data?.map((t) => (
          <div key={t.id} className="cro-tipo-row">
            <span className="cro-dot" style={{ background: t.color }} />
            <div style={{ opacity: t.active ? 1 : 0.45 }}>
              <strong style={{ textDecoration: t.active ? 'none' : 'line-through' }}>{t.name}</strong>
            </div>
            <label className="cro-check-inline">
              <span className="k-muted">{t.active ? 'Activo' : 'Inactivo'}</span>
              <input
                type="checkbox"
                checked={t.active}
                disabled={actualizar.isPending}
                onChange={(e) => actualizar.mutate({ id: t.id, active: e.target.checked })}
                aria-label={`${t.active ? 'Desactivar' : 'Activar'} ${t.name}`}
              />
            </label>
          </div>
        ))}
      </div>
    </div>
  );
}

function RequisitosPanel(props: {
  tipos: { id: string; name: string }[];
  onSaved?: () => void;
}) {
  const { tipos, onSaved } = props;
  const qc = useQueryClient();
  const [serviceTypeId, setServiceTypeId] = useState(tipos[0]?.id ?? '');
  const [shift, setShift] = useState<Shift>('MORNING');
  const [diferenciarTurnos, setDiferenciarTurnos] = useState(false);
  const [rows, setRows] = useState<RequirementInput[]>([]);

  const { data: reqs = [], isPending } = useQuery({
    queryKey: ['position-requirements'],
    queryFn: () => listRequirements(),
  });

  useEffect(() => {
    if (!serviceTypeId && tipos[0]) setServiceTypeId(tipos[0].id);
  }, [tipos, serviceTypeId]);

  const morningReqs = useMemo(
    () => reqs.filter((r) => r.serviceTypeId === serviceTypeId && r.shift === 'MORNING'),
    [reqs, serviceTypeId],
  );
  const afternoonReqs = useMemo(
    () => reqs.filter((r) => r.serviceTypeId === serviceTypeId && r.shift === 'AFTERNOON'),
    [reqs, serviceTypeId],
  );

  useEffect(() => {
    setDiferenciarTurnos(afternoonReqs.length > 0);
    if (afternoonReqs.length === 0) setShift('MORNING');
  }, [serviceTypeId, afternoonReqs.length]);

  useEffect(() => {
    const targetShift: Shift = diferenciarTurnos ? shift : 'MORNING';
    const filtered = reqs.filter((r) => r.serviceTypeId === serviceTypeId && r.shift === targetShift);
    setRows(filtered.map((r) => ({ position: r.position, count: r.count })));
  }, [reqs, serviceTypeId, shift, diferenciarTurnos]);

  const guardar = useMutation({
    mutationFn: async () => {
      const cleanRows = rows
        .map((r) => ({ position: r.position.trim(), count: Math.max(1, r.count) }))
        .filter((r) => r.position.length > 0);
      const targetShift: Shift = diferenciarTurnos ? shift : 'MORNING';

      await bulkUpsertRequirements({
        serviceTypeId,
        shift: targetShift,
        requirements: cleanRows,
      });

      if (!diferenciarTurnos && afternoonReqs.length > 0) {
        await bulkUpsertRequirements({
          serviceTypeId,
          shift: 'AFTERNOON',
          requirements: [],
        });
      }
    },
    onSuccess: () => {
      toast.success('Puestos guardados');
      void qc.invalidateQueries({ queryKey: ['position-requirements'] });
      onSaved?.();
    },
    onError: (e) => toast.error(getApiError(e)),
  });

  const addPreset = (pos: string) => {
    if (rows.some((r) => r.position.toLowerCase() === pos.toLowerCase())) return;
    setRows((prev) => [...prev, { position: pos, count: 1 }]);
  };

  const aplicarPlantillaBasica = () => {
    setRows((prev) => {
      const next = [...prev];
      for (const pos of ['FOH', 'Monitores']) {
        if (!next.some((r) => r.position.toLowerCase() === pos.toLowerCase())) {
          next.push({ position: pos, count: 1 });
        }
      }
      return next;
    });
  };

  return (
    <div className="cro-modal__stack">
      <p className="k-muted" style={{ margin: 0 }}>
        Define qué puestos necesita este tipo de culto (aplica para todos los horarios salvo que diferencies mañana y tarde).
      </p>

      <div className="cro-modal__grid">
        <label className="k-field">
          <span className="k-field__label">Tipo de culto</span>
          <select
            className="k-select"
            value={serviceTypeId}
            onChange={(e) => setServiceTypeId(e.target.value)}
          >
            {tipos.length === 0 && <option value="">Crea un tipo primero</option>}
            {tipos.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </label>

        <div className="cro-auto-note">
          <label className="cro-check-inline">
            <input
              type="checkbox"
              checked={diferenciarTurnos}
              onChange={(e) => {
                const checked = e.target.checked;
                setDiferenciarTurnos(checked);
                if (!checked) setShift('MORNING');
              }}
            />
            <span className="k-field__label">Diferenciar mañana y tarde</span>
          </label>
          <span className="k-muted" style={{ fontSize: 12 }}>
            {diferenciarTurnos
              ? 'Mañana (< 14:00) y Tarde (≥ 14:00) usan listas separadas.'
              : 'Una sola lista cubre todos los cultos de este tipo.'}
          </span>
        </div>
      </div>

      {diferenciarTurnos && (
        <div className="k-field">
          <span className="k-field__label">Horario</span>
          <div className="k-seg" role="group" aria-label="Horario">
            <button
              type="button"
              aria-pressed={shift === 'MORNING'}
              onClick={() => setShift('MORNING')}
            >
              Mañana (&lt; 14:00) ({morningReqs.reduce((s, r) => s + r.count, 0)})
            </button>
            <button
              type="button"
              aria-pressed={shift === 'AFTERNOON'}
              onClick={() => setShift('AFTERNOON')}
            >
              Tarde (≥ 14:00) ({afternoonReqs.reduce((s, r) => s + r.count, 0)})
            </button>
          </div>
        </div>
      )}

      <div className="cro-presets">
        <span className="k-label">Agregar rápido:</span>
        <div className="cro-presets__btns">
          <button
            type="button"
            className="k-btn k-btn--auto"
            onClick={aplicarPlantillaBasica}
          >
            Plantilla básica (FOH + Monitores)
          </button>
          {SONIDO_POSITIONS.map((p) => (
            <button
              key={p}
              type="button"
              className="k-btn k-btn--ghost k-btn--auto"
              onClick={() => addPreset(p)}
            >
              + {p}
            </button>
          ))}
        </div>
      </div>

      <div className="cro-req-list">
        {isPending && <p className="k-muted">Cargando puestos…</p>}
        {!isPending && rows.length === 0 && (
          <p className="k-muted">Sin puestos configurados aún. Usa “Plantilla básica” o agrega uno abajo.</p>
        )}
        {rows.map((r, idx) => (
          <div key={`${idx}-${r.position}`} className="cro-req-row">
            <input
              className="k-input"
              value={r.position}
              onChange={(e) =>
                setRows((prev) =>
                  prev.map((item, i) => (i === idx ? { ...item, position: e.target.value } : item)),
                )
              }
              placeholder="Cargo (ej. FOH)"
              maxLength={50}
            />
            <input
              className="k-input"
              type="number"
              min={1}
              max={20}
              value={r.count}
              onChange={(e) =>
                setRows((prev) =>
                  prev.map((item, i) =>
                    i === idx ? { ...item, count: Number(e.target.value) || 1 } : item,
                  ),
                )
              }
              aria-label={`Cantidad para ${r.position}`}
            />
            <button
              type="button"
              className="k-btn k-btn--ghost k-btn--auto"
              onClick={() => setRows((prev) => prev.filter((_, i) => i !== idx))}
            >
              Quitar
            </button>
          </div>
        ))}
      </div>

      <div className="cro-modal__foot">
        <button
          type="button"
          className="k-btn k-btn--ghost k-btn--auto"
          onClick={() => setRows((prev) => [...prev, { position: '', count: 1 }])}
        >
          + Puesto personalizado
        </button>
        <button
          type="button"
          className="k-btn k-btn--auto"
          disabled={guardar.isPending || !serviceTypeId}
          onClick={() => guardar.mutate()}
        >
          {guardar.isPending ? 'Guardando…' : 'Guardar puestos'}
        </button>
      </div>
    </div>
  );
}

function DomingosPanel(props: { year: number; onDone?: () => void }) {
  const { year, onDone } = props;
  const qc = useQueryClient();

  const generar = useMutation({
    mutationFn: () => seedYear(year),
    onSuccess: (res) => {
      toast.success(
        `Año ${res.year}: ${res.servicesCreated} servicios creados (${res.servicesSkipped} ya existían)`,
      );
      void qc.invalidateQueries({ queryKey: ['services'] });
      void qc.invalidateQueries({ queryKey: ['service-types'] });
      onDone?.();
    },
    onError: (e) => toast.error(getApiError(e)),
  });

  return (
    <div className="cro-modal__stack">
      <p className="k-muted" style={{ margin: 0 }}>
        Crea automáticamente los dos turnos dominicales (07:00–09:45 y 10:00–12:45) para todos los domingos de {year} que aún no existan. No duplica los ya creados.
      </p>

      {generar.isError && (
        <p className="k-error" role="alert">
          {getApiError(generar.error)}
        </p>
      )}

      <div className="cro-modal__actions">
        <button
          type="button"
          className="k-btn k-btn--auto"
          disabled={generar.isPending}
          onClick={() => generar.mutate()}
        >
          {generar.isPending ? 'Generando…' : `Generar domingos ${year}`}
        </button>
      </div>
    </div>
  );
}

export function ConfigCronogramaModal(props: {
  year: number;
  tipos: { id: string; name: string }[];
  initialTab?: 'puestos' | 'tipos' | 'domingos';
  onCerrar: () => void;
}) {
  const { year, tipos, initialTab = 'puestos', onCerrar } = props;
  const [tab, setTab] = useState<'puestos' | 'tipos' | 'domingos'>(initialTab);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  return (
    <div className="k-scrim" role="presentation" onClick={onCerrar}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Configuración del cronograma"
        className="k-sheet cro-modal cro-modal--md"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="cro-modal__head">
          <div>
            <span className="k-label">Cronograma · Configuración</span>
            <h2 className="k-sheet__title">Configurar cronograma</h2>
          </div>
          <button type="button" className="k-btn k-btn--ghost k-btn--auto" onClick={onCerrar}>
            Cerrar
          </button>
        </div>

        <div className="k-seg cro-config-tabs" role="tablist" aria-label="Secciones de configuración">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'puestos'}
            aria-pressed={tab === 'puestos'}
            onClick={() => setTab('puestos')}
          >
            Puestos por culto
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'tipos'}
            aria-pressed={tab === 'tipos'}
            onClick={() => setTab('tipos')}
          >
            Tipos de culto
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'domingos'}
            aria-pressed={tab === 'domingos'}
            onClick={() => setTab('domingos')}
          >
            Generar domingos
          </button>
        </div>

        {tab === 'puestos' && <RequisitosPanel tipos={tipos} />}
        {tab === 'tipos' && <TiposPanel />}
        {tab === 'domingos' && <DomingosPanel year={year} />}
      </div>
    </div>
  );
}

export function AutoAssignModal(props: {
  year: number;
  monthIndex: number;
  ministries: Ministry[];
  usuarios?: User[];
  onCerrar: () => void;
  onOpenConfig?: (tab?: 'puestos' | 'tipos' | 'domingos') => void;
}) {
  const { year, monthIndex, ministries, onCerrar } = props;
  const qc = useQueryClient();

  const defaultSonido = useMemo(
    () => ministries.find((m) => m.name.toLowerCase() === 'sonido')?.id ?? ministries[0]?.id ?? '',
    [ministries],
  );
  const [ministryId, setMinistryId] = useState(defaultSonido);
  const [slotsPerService, setSlotsPerService] = useState<number>(2);
  const [allowAnyMember, setAllowAnyMember] = useState(true);
  const [overrides, setOverrides] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!ministryId && defaultSonido) setMinistryId(defaultSonido);
  }, [ministryId, defaultSonido]);

  useEffect(() => {
    setOverrides({});
  }, [ministryId, slotsPerService, allowAnyMember, year, monthIndex]);

  const monthName = capitalize(
    new Date(year, monthIndex, 1).toLocaleDateString('es-CO', { month: 'long', year: 'numeric' }),
  );

  const previewQuery = useQuery({
    queryKey: ['auto-assign-preview', year, monthIndex, ministryId, slotsPerService, allowAnyMember],
    queryFn: () =>
      autoAssign({
        year,
        month: monthIndex,
        dryRun: true,
        allowAnyMember,
        slotsPerService,
        ...(ministryId ? { ministryId } : {}),
      }),
  });

  const data = previewQuery.data;

  const customAssignments = useMemo<AutoAssignCustomSlotInput[]>(() => {
    if (!data) return [];
    const rows: AutoAssignCustomSlotInput[] = [];
    for (const svc of data.preview) {
      svc.assignments.forEach((a, idx) => {
        const key = `${svc.serviceId}|${idx}`;
        const chosenUserId = overrides[key] ?? a.userId;
        const chosenCandidate = a.candidates?.find((c) => c.userId === chosenUserId);
        rows.push({
          serviceId: svc.serviceId,
          position: chosenCandidate?.position || a.position,
          userId: chosenUserId,
          ministryId: chosenCandidate?.ministryId || a.ministryId || ministryId || null,
        });
      });
    }
    return rows;
  }, [data, overrides, ministryId]);

  const aplicar = useMutation({
    mutationFn: () =>
      autoAssign({
        year,
        month: monthIndex,
        dryRun: false,
        allowAnyMember,
        slotsPerService,
        ...(ministryId ? { ministryId } : {}),
        ...(customAssignments.length > 0 ? { customAssignments } : {}),
      }),
    onSuccess: (res) => {
      toast.success(`Se crearon ${res.summary.assignmentsCreated} asignaciones`);
      void qc.invalidateQueries({ queryKey: ['services'] });
      onCerrar();
    },
    onError: (e) => toast.error(getApiError(e)),
  });

  const sinMiembros =
    !!data &&
    data.preview.length > 0 &&
    data.preview.every((svc) => svc.note?.includes('Aún no hay miembros'));

  return (
    <div className="k-scrim" role="presentation" onClick={onCerrar}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Auto-asignar cronograma del mes"
        className="k-sheet cro-modal cro-modal--lg"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="cro-modal__head">
          <div>
            <span className="k-label">Rotación inteligente · Vista previa</span>
            <h2 className="k-sheet__title">Auto-asignar {monthName}</h2>
          </div>
          <button type="button" className="k-btn k-btn--ghost k-btn--auto" onClick={onCerrar}>
            Cerrar
          </button>
        </div>

        <div className="cro-modal__grid">
          <label className="k-field">
            <span className="k-field__label">Ministerio objetivo</span>
            <select
              className="k-select"
              value={ministryId}
              onChange={(e) => setMinistryId(e.target.value)}
            >
              {ministries.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
          </label>

          <div className="k-field">
            <span className="k-field__label">Personas por culto</span>
            <div className="k-seg" role="group" aria-label="Personas por culto">
              {[1, 2, 3, 4].map((n) => (
                <button
                  key={n}
                  type="button"
                  aria-pressed={slotsPerService === n}
                  onClick={() => setSlotsPerService(n)}
                >
                  {n}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="cro-auto-note">
          <label className="cro-check-inline">
            <input
              type="checkbox"
              checked={allowAnyMember}
              onChange={(e) => setAllowAnyMember(e.target.checked)}
            />
            <strong>Usar roles de Equipo y respaldo del ministerio</strong>
          </label>
          <p className="k-muted" style={{ margin: 0 }}>
            Toma los roles que cada miembro tiene en Equipo. Si falta alguien de ese rol o nadie tiene cargo escrito, completa con otro miembro disponible sin configuraciones previas.
          </p>
        </div>

        {previewQuery.isPending && <p className="k-muted">Calculando propuesta de turnos…</p>}
        {previewQuery.isError && (
          <p className="k-error" role="alert">
            {getApiError(previewQuery.error)}
          </p>
        )}

        {data && (
          <>
            <div className="cro-auto-summary">
              <div>
                <span className="k-label">Servicios</span>
                <strong>{data.summary.servicesProcessed}</strong>
              </div>
              <div>
                <span className="k-label">Por asignar</span>
                <strong style={{ color: 'var(--ok)' }}>{data.summary.assignmentsCreated}</strong>
              </div>
              <div>
                <span className="k-label">Ya cubiertos</span>
                <strong>{data.summary.positionsSkipped}</strong>
              </div>
              <div>
                <span className="k-label">Sin candidato</span>
                <strong style={{ color: data.summary.positionsUnassigned > 0 ? 'var(--warm)' : 'inherit' }}>
                  {data.summary.positionsUnassigned}
                </strong>
              </div>
            </div>

            {sinMiembros && (
              <p className="cro-warn-inline">
                Este ministerio aún no tiene miembros asignados. Agrega personas en <strong>Equipo</strong> y vuelve a abrir Auto-asignar.
              </p>
            )}

            <div className="cro-auto-list">
              {data.preview.length === 0 && (
                <p className="k-muted">
                  No hay servicios programados en {monthName}. Usa “Configurar → Generar domingos” o crea un servicio primero.
                </p>
              )}
              {data.preview.map((svc) => (
                <div key={svc.serviceId} className="cro-auto-row">
                  <div className="cro-auto-row__head">
                    <strong>
                      {capitalize(formatEsDate(svc.date, { weekday: 'short', day: 'numeric', month: 'short' }))} · {shortTime(svc.startTime)}
                    </strong>
                    <span className="k-muted">{svc.title || svc.serviceTypeName}</span>
                  </div>

                  {svc.assignments.length === 0 && svc.unassigned.length === 0 && (
                    <span className="k-muted">{svc.note || 'Sin cambios pendientes'}</span>
                  )}

                  {svc.assignments.map((a, idx) => {
                    const key = `${svc.serviceId}|${idx}`;
                    const selectedUserId = overrides[key] ?? a.userId;
                    const candidates = a.candidates && a.candidates.length > 0 ? a.candidates : null;
                    return (
                      <div key={`${a.position}-${idx}`} className="cro-auto-slot">
                        <span>
                          {a.position}
                          {a.fallback && !overrides[key] ? (
                            <small className="k-muted"> · Respaldo</small>
                          ) : null}
                        </span>

                        {candidates ? (
                          <select
                            className="k-select--compact"
                            aria-label={`${a.position} para ${svc.date}`}
                            value={selectedUserId}
                            onChange={(e) =>
                              setOverrides((prev) => ({ ...prev, [key]: e.target.value }))
                            }
                          >
                            {candidates.map((c) => (
                              <option key={c.userId} value={c.userId}>
                                {c.userName}
                                {c.position ? ` (${c.position})` : ''}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <strong style={{ color: 'var(--ok)' }}>→ {a.userName}</strong>
                        )}
                      </div>
                    );
                  })}

                  {svc.unassigned.map((u, idx) => (
                    <div key={`un-${idx}`} className="cro-auto-slot">
                      <span>{u.position}</span>
                      <span style={{ color: 'var(--warm)' }}>{u.reason}</span>
                    </div>
                  ))}
                </div>
              ))}
            </div>
          </>
        )}

        <div className="cro-modal__foot">
          <span className="k-muted">
            {data && data.summary.assignmentsCreated === 0
              ? 'No hay nuevos turnos por aplicar.'
              : 'Los turnos se crean en estado Pendiente para confirmación del equipo.'}
          </span>
          <div className="cro-modal__actions">
            <button type="button" className="k-btn k-btn--ghost k-btn--auto" onClick={onCerrar}>
              Cancelar
            </button>
            <button
              type="button"
              className="k-btn k-btn--auto"
              disabled={aplicar.isPending || !data || data.summary.assignmentsCreated === 0}
              onClick={() => aplicar.mutate()}
            >
              {aplicar.isPending ? 'Aplicando…' : 'Aplicar asignaciones'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export function SeedYearModal(props: { year: number; onCerrar: () => void }) {
  return (
    <ConfigCronogramaModal year={props.year} tipos={[]} initialTab="domingos" onCerrar={props.onCerrar} />
  );
}