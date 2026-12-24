import { useEffect, useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useMutation, useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Loader2, X, Crown, Check, KeyRound } from 'lucide-react';
import { getApiError } from '@/lib/api';
import { createUser, updateUser, changeUserPassword } from '@/lib/users.api';
import { listMinistries } from '@/lib/ministries.api';
import { cn } from '@/lib/utils';
import type { Ministry, User, UserMinistryInput } from '@/types';
import { useAuth } from '@/stores/auth.store';
import './user-modal.css';

// ===========================================
// SCHEMA BASE
// ===========================================

const userFormSchema = z.object({
  name: z.string().min(2, 'El nombre es requerido').max(100),
  email: z.string().email('Email inválido'),
  password: z
    .string()
    .min(8, 'Mínimo 8 caracteres')
    .max(72)
    .optional()
    .or(z.literal('')),
  phone: z.string().max(20).optional().or(z.literal('')),
  role: z.enum(['ADMIN', 'LEADER', 'SIERVO']),
});

type UserFormData = z.infer<typeof userFormSchema>;

interface UserModalProps {
  open: boolean;
  user: User | null;
  defaultMinistryId?: string | null;
  onClose: () => void;
  onSuccess: () => void;
}

// ===========================================
// COMPONENTE
// ===========================================

export function UserModal({
  open,
  user,
  defaultMinistryId,
  onClose,
  onSuccess,
}: UserModalProps) {
  const isEditing = Boolean(user);
  const { user: currentUser } = useAuth();
  const isLeaderUser = currentUser?.role === 'LEADER';

  const ledMinistryIds = useMemo(
    () =>
      new Set(
        (currentUser?.ministries ?? [])
          .filter((m) => m.isLeader)
          .map((m) => m.ministry.id)
      ),
    [currentUser?.ministries]
  );

  // Estado para ministerios
  const [selectedMinistries, setSelectedMinistries] = useState<
    Record<string, { isLeader: boolean; position: string }>
  >({});

  // Estado para reset de contraseña
  const [showPasswordReset, setShowPasswordReset] = useState(false);
  const [newPassword, setNewPassword] = useState('');
  const [passwordError, setPasswordError] = useState('');

  const { data: ministries = [], isLoading: loadingMinistries } = useQuery({
    queryKey: ['ministries'],
    queryFn: () => listMinistries(),
    enabled: open,
  });

  const visibleMinistries = useMemo(
    () =>
      isLeaderUser
        ? ministries.filter((m) => ledMinistryIds.has(m.id))
        : ministries,
    [ministries, isLeaderUser, ledMinistryIds]
  );

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<UserFormData>({
    resolver: zodResolver(userFormSchema),
    defaultValues: {
      name: '',
      email: '',
      password: '',
      phone: '',
      role: 'SIERVO',
    },
  });

  // Reset al abrir/cerrar
  useEffect(() => {
    if (open) {
      if (user) {
        reset({
          name: user.name,
          email: user.email,
          password: '',
          phone: user.phone ?? '',
          role: user.role as 'ADMIN' | 'LEADER' | 'SIERVO',
        });
        const map: Record<string, { isLeader: boolean; position: string }> = {};
        (user.ministries ?? []).forEach((um) => {
          if (isLeaderUser && !ledMinistryIds.has(um.ministry.id)) return;
          map[um.ministry.id] = {
            isLeader: um.isLeader,
            position: um.position ?? '',
          };
        });
        setSelectedMinistries(map);
      } else {
        reset({
          name: '',
          email: '',
          password: '',
          phone: '',
          role: 'SIERVO',
        });
        setSelectedMinistries(
          defaultMinistryId
            ? { [defaultMinistryId]: { isLeader: false, position: '' } }
            : {}
        );
      }
      setShowPasswordReset(false);
      setNewPassword('');
      setPasswordError('');
    }
  }, [open, user, reset, defaultMinistryId, isLeaderUser, ledMinistryIds]);

  // ===========================================
  // TOGGLE MINISTERIO
  // ===========================================

  const toggleMinistry = (m: Ministry) => {
    setSelectedMinistries((prev) => {
      const next = { ...prev };
      if (next[m.id]) {
        delete next[m.id];
      } else {
        next[m.id] = { isLeader: false, position: '' };
      }
      return next;
    });
  };

  const toggleLeader = (ministryId: string) => {
    setSelectedMinistries((prev) => ({
      ...prev,
      [ministryId]: {
        ...prev[ministryId]!,
        isLeader: !prev[ministryId]!.isLeader,
      },
    }));
  };

  const setPosition = (ministryId: string, position: string) => {
    setSelectedMinistries((prev) => ({
      ...prev,
      [ministryId]: { ...prev[ministryId]!, position },
    }));
  };

  // ===========================================
  // MUTATIONS
  // ===========================================

  const buildMinistriesPayload = (): UserMinistryInput[] =>
    Object.entries(selectedMinistries).map(([ministryId, data]) => ({
      ministryId,
      isLeader: data.isLeader,
      position: data.position.trim() || null,
    }));

  const createMutation = useMutation({
    mutationFn: (data: UserFormData) =>
      createUser({
        name: data.name,
        email: data.email,
        password: data.password!,
        phone: data.phone || null,
        role: data.role,
        ministries: buildMinistriesPayload(),
      }),
    onSuccess: () => {
      toast.success('Usuario creado');
      onSuccess();
    },
    onError: (err) => toast.error(getApiError(err)),
  });

  const updateMutation = useMutation({
    mutationFn: (data: UserFormData) =>
      updateUser(user!.id, {
        name: data.name,
        phone: data.phone || null,
        role: data.role,
        ministries: buildMinistriesPayload(),
      }),
    onSuccess: () => {
      toast.success('Usuario actualizado');
      onSuccess();
    },
    onError: (err) => toast.error(getApiError(err)),
  });

  const passwordMutation = useMutation({
    mutationFn: (password: string) => changeUserPassword(user!.id, password),
    onSuccess: () => {
      toast.success('Contraseña actualizada');
      setShowPasswordReset(false);
      setNewPassword('');
      setPasswordError('');
    },
    onError: (err) => toast.error(getApiError(err)),
  });

  const handleResetPassword = () => {
    if (!newPassword || newPassword.length < 8) {
      setPasswordError('Mínimo 8 caracteres');
      return;
    }
    setPasswordError('');
    passwordMutation.mutate(newPassword);
  };

  const onSubmit = (data: UserFormData) => {
    if (isEditing) {
      updateMutation.mutate(data);
    } else {
      if (!data.password || data.password.length < 8) {
        toast.error('La contraseña es requerida (mínimo 8 caracteres)');
        return;
      }
      createMutation.mutate(data);
    }
  };

  const isLoading = createMutation.isPending || updateMutation.isPending;
  const selectedCount = Object.keys(selectedMinistries).length;

  if (!open) return null;

  // ===========================================
  // RENDER
  // ===========================================

  return (
    <div
      className="um-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="um-card" role="dialog" aria-modal="true">
        {/* HEADER */}
        <div className="um-head">
          <h3 className="um-title">{isEditing ? 'Editar usuario' : 'Nuevo usuario'}</h3>
          <button type="button" onClick={onClose} className="um-close" aria-label="Cerrar">
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* FORM (scrollable) */}
        <form onSubmit={handleSubmit(onSubmit)} className="um-form">
          <div className="um-body">
            {/* Nombre + Teléfono */}
            <div className="um-row">
              <div className="um-field">
                <label className="um-label">Nombre completo</label>
                <input
                  type="text"
                  {...register('name')}
                  placeholder="Juan Pérez"
                  className="um-input"
                />
                {errors.name && <p className="um-err">{errors.name.message}</p>}
              </div>
              <div className="um-field">
                <label className="um-label">Teléfono</label>
                <input
                  type="tel"
                  {...register('phone')}
                  placeholder="+57 300 1234567"
                  className="um-input"
                />
              </div>
            </div>

            {/* Email */}
            <div className="um-field">
              <label className="um-label">Email</label>
              <input
                type="email"
                {...register('email')}
                placeholder="juan@iglesia.com"
                disabled={isEditing}
                className="um-input"
              />
              {isEditing && <p className="um-hint">El email no se puede cambiar</p>}
              {errors.email && <p className="um-err">{errors.email.message}</p>}
            </div>

            {/* Contraseña (solo crear) */}
            {!isEditing && (
              <div className="um-field">
                <label className="um-label">Contraseña temporal</label>
                <input
                  type="password"
                  {...register('password')}
                  placeholder="Mínimo 8 caracteres"
                  className="um-input"
                />
                {errors.password && <p className="um-err">{errors.password.message}</p>}
              </div>
            )}

            {/* Rol */}
            <div className="um-field">
              <label className="um-label">Rol</label>
              <select {...register('role')} className="um-input">
                <option value="SIERVO">Siervo</option>
                <option value="LEADER">Líder</option>
                {!isLeaderUser && <option value="ADMIN">Administrador</option>}
              </select>
            </div>

            {/* MINISTERIOS */}
            <div className="um-section">
              <div className="um-section-head">
                <div>
                  <h4 className="um-section-title">Ministerios</h4>
                  <p className="um-hint">Selecciona los ministerios donde sirve esta persona</p>
                </div>
                {selectedCount > 0 && (
                  <span className="um-count">
                    {selectedCount} seleccionado{selectedCount !== 1 ? 's' : ''}
                  </span>
                )}
              </div>

              {loadingMinistries ? (
                <div style={{ display: 'flex', justifyContent: 'center', padding: '24px 0' }}>
                  <Loader2 className="um-spin h-5 w-5" style={{ color: 'var(--focus)' }} />
                </div>
              ) : visibleMinistries.length === 0 ? (
                <p className="um-empty">
                  {isLeaderUser
                    ? 'No tienes ministerios asignados como líder.'
                    : 'No hay ministerios configurados. Contacta al administrador.'}
                </p>
              ) : (
                <div className="um-list">
                  {visibleMinistries.map((m) => {
                    const selected = !!selectedMinistries[m.id];
                    const data = selectedMinistries[m.id];
                    return (
                      <div key={m.id} className={cn('um-ministry', selected && 'um-ministry--on')}>
                        <button
                          type="button"
                          onClick={() => toggleMinistry(m)}
                          className="um-ministry__btn"
                        >
                          <span className={cn('um-check', selected && 'um-check--on')}>
                            {selected && <Check className="h-3 w-3" />}
                          </span>

                          <span className="um-dot" style={{ backgroundColor: m.color }}>
                            <span className="material-symbols-outlined" style={{ fontSize: 16 }}>
                              {m.icon || 'groups'}
                            </span>
                          </span>

                          <span className="um-ministry__name">{m.name}</span>
                        </button>

                        {selected && data && (
                          <div className="um-ministry__more">
                            <button
                              type="button"
                              onClick={() => toggleLeader(m.id)}
                              className={cn('um-leader', data.isLeader && 'um-leader--on')}
                            >
                              <Crown className="h-3 w-3" />
                              {data.isLeader ? 'Es líder' : 'Marcar como líder'}
                            </button>

                            <input
                              type="text"
                              value={data.position}
                              onChange={(e) => setPosition(m.id, e.target.value)}
                              placeholder="Posición (ej: FOH, Monitores, Streaming)"
                              className="um-input um-input--sm"
                            />
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* SEGURIDAD — RESET PASSWORD (solo editar) */}
            {isEditing && (
              <div className="um-section">
                <div className="um-section-head">
                  <div>
                    <h4 className="um-section-title">
                      <KeyRound className="h-3.5 w-3.5" />
                      Seguridad
                    </h4>
                    <p className="um-hint">Restablece la contraseña del usuario</p>
                  </div>
                  {!showPasswordReset && (
                    <button
                      type="button"
                      onClick={() => setShowPasswordReset(true)}
                      className="um-link"
                    >
                      Cambiar contraseña
                    </button>
                  )}
                </div>

                {showPasswordReset && (
                  <div className="um-warn">
                    <p>
                      <strong>Atención:</strong> al cambiar la contraseña, el usuario tendrá que
                      iniciar sesión de nuevo en todos sus dispositivos.
                    </p>
                    <input
                      type="password"
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      placeholder="Nueva contraseña (mínimo 8 caracteres)"
                      autoComplete="new-password"
                      className="um-input"
                    />
                    {passwordError && <p className="um-err">{passwordError}</p>}
                    <div className="um-actions">
                      <button
                        type="button"
                        onClick={() => {
                          setShowPasswordReset(false);
                          setNewPassword('');
                          setPasswordError('');
                        }}
                        disabled={passwordMutation.isPending}
                        className="um-btn um-btn--sm um-btn--flex"
                      >
                        Cancelar
                      </button>
                      <button
                        type="button"
                        onClick={handleResetPassword}
                        disabled={passwordMutation.isPending}
                        className="um-btn um-btn--sm um-btn--primary um-btn--flex"
                      >
                        {passwordMutation.isPending ? (
                          <>
                            <Loader2 className="um-spin h-3 w-3" />
                            Actualizando...
                          </>
                        ) : (
                          'Actualizar contraseña'
                        )}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* FOOTER */}
          <div className="um-foot">
            <button type="button" onClick={onClose} className="um-btn" disabled={isLoading}>
              Cancelar
            </button>
            <button type="submit" className="um-btn um-btn--primary" disabled={isLoading}>
              {isLoading ? (
                <>
                  <Loader2 className="um-spin h-4 w-4" />
                  Guardando...
                </>
              ) : isEditing ? (
                'Guardar cambios'
              ) : (
                'Crear usuario'
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}