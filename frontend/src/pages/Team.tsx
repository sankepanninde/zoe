import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Plus,
  Search,
  Users,
  Mail,
  Phone,
  Trash2,
  Edit,
  Crown,
} from 'lucide-react';
import { toast } from 'sonner';
import { AppLayout } from '@/components/layout/AppLayout';
import { UserModal } from '@/components/team/UserModal';
import { listUsers, deleteUser } from '@/lib/users.api';
import { listMinistries } from '@/lib/ministries.api';
import { getApiError } from '@/lib/api';
import { cn } from '@/lib/utils';
import type { User, UserRole } from '@/types';
import { Avatar } from '@/components/ui/Avatar';
import { useAuth } from '@/stores/auth.store';
import './Team.css';

// ===========================================
// LABELS
// ===========================================

const roleLabels: Record<UserRole, string> = {
  DEV: 'Desarrollador',
  ADMIN: 'Administrador',
  LEADER: 'Líder',
  SIERVO: 'Siervo',
};

const roleBadgeClass: Record<UserRole, string> = {
  DEV: 'team-badge--dev',
  ADMIN: 'team-badge--admin',
  LEADER: 'team-badge--leader',
  SIERVO: 'team-badge--siervo',
};

// ===========================================
// PAGE
// ===========================================

export function Team() {
  const queryClient = useQueryClient();
  const { user: currentUser } = useAuth();
  const isReadOnly = currentUser?.role === 'SIERVO';

  const [modalOpen, setModalOpen] = useState(false);
  const [selectedUser, setSelectedUser] = useState<User | null>(null);
  const [search, setSearch] = useState('');
  const [filterRole, setFilterRole] = useState<string>('');
  const [filterMinistry, setFilterMinistry] = useState<string>('');
  const [showInactive, setShowInactive] = useState(false);

  // Queries
  const { data: users = [], isLoading } = useQuery({
    queryKey: ['users', showInactive],
    queryFn: () => listUsers(!showInactive),
  });

  const { data: ministries = [] } = useQuery({
    queryKey: ['ministries'],
    queryFn: listMinistries,
  });

  const visibleMinistries = useMemo(() => {
    if (!isReadOnly) return ministries;
    const myIds = new Set((currentUser?.ministries ?? []).map((m) => m.ministry.id));
    return ministries.filter((m) => myIds.has(m.id));
  }, [isReadOnly, ministries, currentUser?.ministries]);

  const deleteMutation = useMutation({
    mutationFn: (id: string) => deleteUser(id),
    onSuccess: () => {
      toast.success('Usuario desactivado');
      queryClient.invalidateQueries({ queryKey: ['users'] });
    },
    onError: (err) => toast.error(getApiError(err)),
  });

  // Filtros (para Siervo ordena líderes primero y luego alfabético)
  const filtered = useMemo(() => {
    const list = users.filter((u) => {
      const matchesSearch =
        u.name.toLowerCase().includes(search.toLowerCase()) ||
        u.email.toLowerCase().includes(search.toLowerCase());

      const matchesRole = !filterRole || u.role === filterRole;

      const matchesMinistry =
        !filterMinistry ||
        (u.ministries ?? []).some((um) => um.ministry.id === filterMinistry);

      return matchesSearch && matchesRole && matchesMinistry;
    });

    if (isReadOnly) {
      return [...list].sort((a, b) => {
        const aIsLeader =
          a.role === 'LEADER' || (a.ministries ?? []).some((m) => m.isLeader) ? 0 : 1;
        const bIsLeader =
          b.role === 'LEADER' || (b.ministries ?? []).some((m) => m.isLeader) ? 0 : 1;
        if (aIsLeader !== bIsLeader) return aIsLeader - bIsLeader;
        return a.name.localeCompare(b.name, 'es');
      });
    }

    return list;
  }, [users, search, filterRole, filterMinistry, isReadOnly]);

  // Handlers
  const handleDelete = (user: User) => {
    if (!confirm(`¿Desactivar a ${user.name}? Podrás reactivarlo luego.`)) return;
    deleteMutation.mutate(user.id);
  };

  const handleOpenEdit = (user: User) => {
    setSelectedUser(user);
    setModalOpen(true);
  };

  const handleOpenCreate = () => {
    setSelectedUser(null);
    setModalOpen(true);
  };

  const handleSuccess = () => {
    queryClient.invalidateQueries({ queryKey: ['users'] });
    setModalOpen(false);
    setSelectedUser(null);
  };

  const stats = {
    total: users.length,
    leaders: users.filter((u) => u.ministries?.some((m) => m.isLeader)).length,
    admins: users.filter((u) => u.role === 'ADMIN').length,
    active: users.filter((u) => u.active).length,
  };

  return (
    <AppLayout
      title="Equipo"
      subtitle={
        isReadOnly
          ? 'Líderes y compañeros de tus ministerios'
          : 'Personas que sirven en tu iglesia'
      }
    >
      <div className="team-page">
        {/* Stats */}
        <div className="team-stats">
          <StatCard label={isReadOnly ? 'Compañeros' : 'Total'} value={stats.total} tone="primary" />
          <StatCard label="Activos" value={stats.active} tone="success" />
          <StatCard label="Líderes" value={stats.leaders} tone="warning" />
          {!isReadOnly && <StatCard label="Admins" value={stats.admins} tone="purple" />}
        </div>

        {/* Toolbar */}
        <div className="team-toolbar">
          <div className="team-toolbar__filters">
            <div className="team-search">
              <Search className="h-3.5 w-3.5" />
              <input
                type="text"
                placeholder="Buscar por nombre o email..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="k-input"
              />
            </div>

            <select
              value={filterMinistry}
              onChange={(e) => setFilterMinistry(e.target.value)}
              className="k-select"
            >
              <option value="">Todos los ministerios</option>
              {visibleMinistries.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>

            <select
              value={filterRole}
              onChange={(e) => setFilterRole(e.target.value)}
              className="k-select"
            >
              <option value="">Todos los roles</option>
              {!isReadOnly && <option value="ADMIN">Administradores</option>}
              <option value="LEADER">Líderes</option>
              <option value="SIERVO">Siervos</option>
            </select>

            {!isReadOnly && (
              <label className="team-check">
                <input
                  type="checkbox"
                  checked={showInactive}
                  onChange={(e) => setShowInactive(e.target.checked)}
                />
                Mostrar inactivos
              </label>
            )}
          </div>

          {!isReadOnly && (
            <button onClick={handleOpenCreate} className="k-btn k-btn--auto">
              <Plus className="h-4 w-4" />
              Nuevo usuario
            </button>
          )}
        </div>

        {/* Lista */}
        {isLoading ? (
          <div className="team-loading">
            <div className="team-spinner" />
          </div>
        ) : filtered.length === 0 ? (
          <div className="team-empty">
            <div className="team-empty__icon">
              <Users className="h-6 w-6" />
            </div>
            <h3 className="team-empty__title">
              {search || filterRole || filterMinistry
                ? 'No hay resultados'
                : isReadOnly
                  ? 'Aún no perteneces a un ministerio'
                  : 'Sin usuarios todavía'}
            </h3>
            <p className="team-empty__desc">
              {search || filterRole || filterMinistry
                ? 'Prueba con otra búsqueda o filtro.'
                : isReadOnly
                  ? 'Cuando te asignen a un ministerio verás aquí a tus líderes y compañeros.'
                  : 'Agrega a las personas que sirven en tu iglesia.'}
            </p>
            {!isReadOnly && !search && !filterRole && !filterMinistry && (
              <button onClick={handleOpenCreate} className="k-btn k-btn--auto">
                <Plus className="h-4 w-4" />
                Agregar el primero
              </button>
            )}
          </div>
        ) : (
          <div className="team-grid">
            {filtered.map((user) => (
              <UserCard
                key={user.id}
                user={user}
                readOnly={isReadOnly}
                onEdit={() => handleOpenEdit(user)}
                onDelete={() => handleDelete(user)}
              />
            ))}
          </div>
        )}
      </div>

      {!isReadOnly && (
        <UserModal
          open={modalOpen}
          user={selectedUser}
          onClose={() => {
            setModalOpen(false);
            setSelectedUser(null);
          }}
          onSuccess={handleSuccess}
        />
      )}
    </AppLayout>
  );
}

// ===========================================
// STAT CARD
// ===========================================

function StatCard({
  label,
  value,
  tone,
}: {
  label: string;
  value: number;
  tone: 'primary' | 'success' | 'warning' | 'purple';
}) {
  return (
    <div className="team-stat">
      <div className={cn('team-stat__icon', `team-stat__icon--${tone}`)}>
        <Users className="h-4 w-4" />
      </div>
      <div className="min-w-0">
        <p className="team-stat__label">{label}</p>
        <p className="team-stat__value">{value}</p>
      </div>
    </div>
  );
}

// ===========================================
// USER CARD
// ===========================================

function UserCard({
  user,
  readOnly,
  onEdit,
  onDelete,
}: {
  user: User;
  readOnly?: boolean;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const ministries = user.ministries ?? [];

  return (
    <div className={cn('team-card', !user.active && 'team-card--inactive')}>
      {/* Header */}
      <div className="team-card__header">
        <Avatar
          name={user.name}
          avatarUrl={user.avatarUrl}
          size="lg"
          className={!user.active ? 'opacity-50' : ''}
        />
        <div className="min-w-0 flex-1">
          <p className="team-card__name">{user.name}</p>
          <span className={cn('team-badge', roleBadgeClass[user.role as UserRole])}>
            {roleLabels[user.role as UserRole]}
          </span>
          {!user.active && <span className="team-badge team-badge--inactive">Inactivo</span>}
        </div>
      </div>

      {/* Contacto */}
      <div className="team-card__contact">
        <div className="team-card__row">
          <Mail className="h-3 w-3" />
          <span className="truncate">{user.email}</span>
        </div>
        {user.phone && (
          <div className="team-card__row">
            <Phone className="h-3 w-3" />
            <span className="truncate">{user.phone}</span>
          </div>
        )}
      </div>

      {/* Ministerios */}
      {ministries.length > 0 ? (
        <div className="team-card__ministries">
          {ministries.map((um) => (
            <span
              key={um.id}
              className="team-chip"
              style={{ backgroundColor: um.ministry.color }}
            >
              {um.isLeader && <Crown className="h-2.5 w-2.5" />}
              {um.ministry.name}
              {um.position && <span className="opacity-80">· {um.position}</span>}
            </span>
          ))}
        </div>
      ) : (
        <div className="team-card__empty">Sin ministerios asignados</div>
      )}

      {/* Acciones */}
      {!readOnly && (
        <div className="team-card__actions">
          <button onClick={onEdit} className="team-card__btn">
            <Edit className="h-3 w-3" />
            Editar
          </button>
          {user.active && (
            <button onClick={onDelete} className="team-card__btn team-card__btn--danger">
              <Trash2 className="h-3 w-3" />
            </button>
          )}
        </div>
      )}
    </div>
  );
}