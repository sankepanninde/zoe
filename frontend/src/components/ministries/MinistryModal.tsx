import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useMutation } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Check, Loader2, X } from 'lucide-react';
import { createMinistry, updateMinistry } from '@/lib/ministries.api';
import { getApiError } from '@/lib/api';
import type { Ministry } from '@/types';
import './MinistryModal.css';

const COLOR_PRESETS = [
  '#2563EB',
  '#7C3AED',
  '#0891B2',
  '#059669',
  '#10B981',
  '#F59E0B',
  '#F97316',
  '#DC2626',
  '#DB2777',
  '#8B5CF6',
];

const ICON_PRESETS = [
  { id: 'groups', label: 'Equipo' },
  { id: 'music_note', label: 'Alabanza' },
  { id: 'graphic_eq', label: 'Sonido' },
  { id: 'videocam', label: 'Video' },
  { id: 'support_agent', label: 'Ujieres' },
  { id: 'waving_hand', label: 'Nuevos' },
  { id: 'child_care', label: 'Infantes' },
  { id: 'toys', label: 'Párvulos' },
  { id: 'backpack', label: 'Adolesc.' },
  { id: 'campaign', label: 'Anuncios' },
];

const ministryFormSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, 'Mínimo 2 caracteres')
    .max(50, 'Máximo 50 caracteres'),
});

type MinistryFormData = z.infer<typeof ministryFormSchema>;

interface MinistryModalProps {
  open: boolean;
  ministry: Ministry | null;
  onClose: () => void;
  onSuccess: () => void;
}

export function MinistryModal({
  open,
  ministry,
  onClose,
  onSuccess,
}: MinistryModalProps) {
  const isEditing = Boolean(ministry);
  const [color, setColor] = useState(COLOR_PRESETS[0]);
  const [icon, setIcon] = useState('groups');

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<MinistryFormData>({
    resolver: zodResolver(ministryFormSchema),
    defaultValues: { name: '' },
  });

  useEffect(() => {
    if (!open) return;
    if (ministry) {
      reset({ name: ministry.name });
      setColor(ministry.color || COLOR_PRESETS[0]);
      setIcon(ministry.icon || 'groups');
    } else {
      reset({ name: '' });
      setColor(COLOR_PRESETS[0]);
      setIcon('groups');
    }
  }, [open, ministry, reset]);

  const createMutation = useMutation({
    mutationFn: (data: MinistryFormData) =>
      createMinistry({ name: data.name, color, icon }),
    onSuccess: () => {
      toast.success('Ministerio creado');
      onSuccess();
    },
    onError: (err) => toast.error(getApiError(err)),
  });

  const updateMutation = useMutation({
    mutationFn: (data: MinistryFormData) =>
      updateMinistry(ministry!.id, { name: data.name, color, icon }),
    onSuccess: () => {
      toast.success('Ministerio actualizado');
      onSuccess();
    },
    onError: (err) => toast.error(getApiError(err)),
  });

  const onSubmit = (data: MinistryFormData) => {
    if (isEditing) {
      updateMutation.mutate(data);
    } else {
      createMutation.mutate(data);
    }
  };

  const isLoading = createMutation.isPending || updateMutation.isPending;

  if (!open) return null;

  return (
    <div
      className="mm-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="mm-card" role="dialog" aria-modal="true">
        <div className="mm-head">
          <h3>{isEditing ? 'Editar ministerio' : 'Nuevo ministerio'}</h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar"
            className="mm-close"
          >
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit(onSubmit)} className="mm-form">
          <div className="mm-body">
            <div className="mm-field">
              <label className="mm-label">Nombre del ministerio</label>
              <input
                type="text"
                {...register('name')}
                placeholder="Ej: Alabanza, Sonido, Ujieres"
                className="mm-input"
              />
              {errors.name && <p className="mm-err">{errors.name.message}</p>}
            </div>

            <div className="mm-field">
              <label className="mm-label">Color identificador</label>
              <div className="mm-colors">
                {COLOR_PRESETS.map((preset) => {
                  const active = color.toLowerCase() === preset.toLowerCase();
                  return (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setColor(preset)}
                      aria-label={`Color ${preset}`}
                      className={`mm-color ${active ? 'is-active' : ''}`}
                      style={{ backgroundColor: preset }}
                    >
                      {active && <Check size={14} strokeWidth={3} />}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="mm-field">
              <label className="mm-label">Ícono</label>
              <div className="mm-icons">
                {ICON_PRESETS.map((item) => {
                  const active = icon === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setIcon(item.id)}
                      className={`mm-icon-btn ${active ? 'is-active' : ''}`}
                    >
                      <span
                        className="material-symbols-outlined"
                        style={{ fontSize: 18, color: active ? color : '#868f97' }}
                      >
                        {item.id}
                      </span>
                      <span>{item.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="mm-foot">
            <button
              type="button"
              onClick={onClose}
              className="mm-btn"
              disabled={isLoading}
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="mm-btn mm-btn--primary"
              disabled={isLoading}
            >
              {isLoading ? (
                <>
                  <Loader2 size={14} className="mm-spin" />
                  Guardando...
                </>
              ) : isEditing ? (
                'Guardar cambios'
              ) : (
                'Crear ministerio'
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}