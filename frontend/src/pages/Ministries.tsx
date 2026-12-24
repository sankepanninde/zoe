import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ChevronDown,
  Crown,
  Edit,
  Layers,
  Plus,
  Power,
  RotateCcw,
  Search,
  UserPlus,
} from 'lucide-react';
import { toast } from 'sonner';
import { MinistryModal } from '@/components/ministries/MinistryModal';
import { UserModal } from '@/components/team/UserModal';
import {
  deleteMinistry,
  listAllMinistries,
  listMyMinistries,
  updateMinistry,
} from '@/lib/ministries.api';
import { listUsers } from '@/lib/users.api';
import { getApiError } from '@/lib/api';
import { useAuth } from '@/stores/auth.store';
import type { Ministry, User } from '@/types';
import './Ministries.css';

interface MinistryMemberRow {
  user: User;
  isLeader: boolean;
  position: string | null;
}

function getInitials(name: string): string {
  return name
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join('');
}

export function Ministries() {
  const queryClient = useQueryClient();
  const { user: currentUser } = useAuth();

  const isAdmin = currentUser?.role === 'ADMIN' || currentUser?.role === 'DEV';
  const isLeader = currentUser?.role === 'LEADER';

  const [search, setSearch] = useState('');
  const [showInactive, setShowInactive] = useState(false);
  const [openIds, setOpenIds] = useState<Record<string, boolean>>({});

  // Modales
  const [ministryModalOpen, setMinistryModalOpen] = useState(false);
  const [editingMinistry, setEditingMinistry] = useState<Ministry | null>(null);

  const [userModalOpen, setUserModalOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<User | null>(null);
  const [defaultMinistryId, setDefaultMinistryId] = useState<string | null>(null);

  const { data: adminMinistries = [], isLoading: loadingAdmin } = useQuery({
    queryKey: ['ministries', 'all', showInactive],
    queryFn: () => listAllMinistries(showInactive),
    enabled: isAdmin,
  });

  const { data: myMinistries = [], isLoading: loadingMine } = useQuery({
    queryKey: ['ministries', 'mine'],
    queryFn: listMyMinistries,
    enabled: !isAdmin,
  });

  const { data: users = [], isLoading: loadingUsers } = useQuery({
    queryKey: ['users', false],
    queryFn: () => listUsers(true),
  });

  const baseMinistries: Ministry[] = useMemo(() => {
    if (isAdmin) return adminMinistries;
    if (isLeader) return myMinistries.filter((m) => m.isLeader);
    return myMinistries;
  }, [isAdmin, isLeader, adminMinistries, myMinistries]);

  const toggleActiveMutation = useMutation({
    mutationFn: async ({ id, active }: { id: string; active: boolean }) => {
      if (active) {
        await updateMinistry(id, { active: true });
      } else {
        await deleteMinistry(id);
      }
    },
    onSuccess: (_, vars) => {
      toast.success(vars.active ? 'Ministerio reactivado' : 'Ministerio desactivado');
      void queryClient.invalidateQueries({ queryKey: ['ministries'] });
      void queryClient.invalidateQueries({ queryKey: ['users'] });
    },
    onError: (err) => toast.error(getApiError(err)),
  });

  const groups = useMemo(() => {
    const q = search.trim().toLowerCase();

    return baseMinistries
      .map((ministry) => {
        const membersInMinistry: MinistryMemberRow[] = [];

        for (const u of users) {
          if (!u.active) continue;
          const membership = (u.ministries ?? []).find(
            (um) => um.ministry.id === ministry.id
          );
          if (!membership) continue;
          membersInMinistry.push({
            user: u,
            isLeader: membership.isLeader,
            position: membership.position,
          });
        }

        const leaders = membersInMinistry
          .filter((m) => m.isLeader)
          .sort((a, b) => a.user.name.localeCompare(b.user.name, 'es'));

        const siervos = membersInMinistry
          .filter((m) => !m.isLeader)
          .sort((a, b) => a.user.name.localeCompare(b.user.name, 'es'));

        const ministryMatches = ministry.name.toLowerCase().includes(q);
        const matchesMember = (row: MinistryMemberRow) =>
          row.user.name.toLowerCase().includes(q) ||
          row.user.email.toLowerCase().includes(q) ||
          (row.position ?? '').toLowerCase().includes(q);

        const filteredLeaders =
          !q || ministryMatches ? leaders : leaders.filter(matchesMember);
        const filteredSiervos =
          !q || ministryMatches ? siervos : siervos.filter(matchesMember);

        return {
          ministry,
          leaders: filteredLeaders,
          siervos: filteredSiervos,
          totalLeaders: leaders.length,
          totalSiervos: siervos.length,
          visible:
            !q ||
            ministryMatches ||
            filteredLeaders.length > 0 ||
            filteredSiervos.length > 0,
        };
      })
      .filter((g) => g.visible);
  }, [baseMinistries, users, search]);

  useEffect(() => {
    if (groups.length === 0) return;
    setOpenIds((prev) => {
      if (Object.keys(prev).length > 0) return prev;
      return { [groups[0]!.ministry.id]: true };
    });
  }, [groups]);

  const toggleAccordion = (id: string) => {
    setOpenIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const handleOpenCreateMinistry = () => {
    setEditingMinistry(null);
    setMinistryModalOpen(true);
  };

  const handleOpenEditMinistry = (ministry: Ministry) => {
    setEditingMinistry(ministry);
    setMinistryModalOpen(true);
  };

  const handleToggleMinistryActive = (ministry: Ministry) => {
    if (ministry.active) {
      if (
        !confirm(
          `¿Desactivar el ministerio "${ministry.name}"? Se conservará el historial de servicios pasados.`
        )
      ) {
        return;
      }
      toggleActiveMutation.mutate({ id: ministry.id, active: false });
    } else {
      toggleActiveMutation.mutate({ id: ministry.id, active: true });
    }
  };

  const handleAddMember = (ministryId: string | null) => {
    setEditingUser(null);
    setDefaultMinistryId(ministryId);
    setUserModalOpen(true);
  };

  const handleEditMember = (member: User) => {
    setEditingUser(member);
    setDefaultMinistryId(null);
    setUserModalOpen(true);
  };

  const canEditMember = (member: User) => {
    if (isAdmin) return true;
    if (isLeader) return member.role !== 'ADMIN' && member.role !== 'DEV';
    return false;
  };

  const totals = useMemo(() => {
    const activeMinistries = baseMinistries.filter((m) => m.active);
    const leaderIds = new Set<string>();
    const memberIds = new Set<string>();

    for (const g of groups) {
      g.leaders.forEach((l) => leaderIds.add(l.user.id));
      g.siervos.forEach((s) => memberIds.add(s.user.id));
    }

    return {
      ministries: activeMinistries.length,
      leaders: leaderIds.size,
      siervos: memberIds.size,
    };
  }, [baseMinistries, groups]);

  const isLoading = (isAdmin ? loadingAdmin : loadingMine) || loadingUsers;
  const pageTitle = isLeader ? 'Mi ministerio' : 'Mis ministerios';
  const pageSubtitle = isLeader
    ? 'Líderes y siervos de los ministerios que acompañas'
    : 'Estructura de ministerios, líderes y siervos de tu iglesia';

  return (
    <div className="min-page">
      <header className="min-top">
        <div>
          <small className="min-eyebrow">Equipo</small>
          <h1>{pageTitle}</h1>
          <p className="min-sub">{pageSubtitle}</p>
        </div>

        <div>
          {isLeader && baseMinistries.length > 0 && (
            <button
              type="button"
              onClick={() => handleAddMember(baseMinistries[0]!.id)}
              className="min-btn"
            >
              <UserPlus size={15} />
              Agregar siervo
            </button>
          )}
          {isAdmin && (
            <button
              type="button"
              onClick={handleOpenCreateMinistry}
              className="min-btn"
            >
              <Plus size={15} />
              Nuevo ministerio
            </button>
          )}
        </div>
      </header>

      <div className="min-stats">
        <div className="min-stat">
          <span>{isLeader ? 'Mis ministerios' : 'Ministerios activos'}</span>
          <b>{totals.ministries}</b>
        </div>
        <div className="min-stat">
          <span>Líderes</span>
          <b className="is-warm">{totals.leaders}</b>
        </div>
        <div className="min-stat">
          <span>Siervos</span>
          <b className="is-ok">{totals.siervos}</b>
        </div>
      </div>

      <div className="min-toolbar">
        <div className="min-search">
          <Search size={15} className="min-search-icon" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar ministerio, líder, siervo o cargo..."
            className="min-input"
          />
        </div>

        {isAdmin && (
          <label className="min-check">
            <input
              type="checkbox"
              checked={showInactive}
              onChange={(e) => setShowInactive(e.target.checked)}
            />
            Mostrar inactivos
          </label>
        )}
      </div>

      {isLoading ? (
        <div className="min-state">
          <div className="min-spinner" />
        </div>
      ) : groups.length === 0 ? (
        <div className="min-state">
          <div className="min-state__icon">
            <Layers size={20} />
          </div>
          <h3>
            {search
              ? 'Sin coincidencias'
              : isLeader
                ? 'Aún no lideras un ministerio'
                : 'Sin ministerios creados'}
          </h3>
          <p>
            {search
              ? 'Prueba buscando con otro nombre o limpia el filtro.'
              : isLeader
                ? 'Cuando el administrador te marque como líder en un ministerio aparecerá aquí.'
                : 'Crea el primer ministerio para empezar a organizar líderes y siervos.'}
          </p>
          {isAdmin && !search && (
            <button
              type="button"
              onClick={handleOpenCreateMinistry}
              className="min-btn"
            >
              <Plus size={15} />
              Crear primer ministerio
            </button>
          )}
        </div>
      ) : (
        <div className="min-list">
          {groups.map(({ ministry, leaders, siervos, totalLeaders, totalSiervos }) => {
            const isOpen = Boolean(search.trim()) || Boolean(openIds[ministry.id]);

            return (
              <section
                key={ministry.id}
                className={`min-acc ${!ministry.active ? 'min-acc--inactive' : ''}`}
              >
                <div
                  role="button"
                  tabIndex={0}
                  aria-expanded={isOpen}
                  onClick={() => toggleAccordion(ministry.id)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      toggleAccordion(ministry.id);
                    }
                  }}
                  className="min-acc__head"
                >
                  <div className="min-acc__left">
                    <div className="min-badge-icon">
                      <span
                        className="material-symbols-outlined"
                        style={{ fontSize: 19, color: ministry.color || '#ffffff' }}
                      >
                        {ministry.icon || 'groups'}
                      </span>
                    </div>

                    <div style={{ minWidth: 0 }}>
                      <h2 className="min-acc__title">
                        {ministry.name}
                        {!ministry.active && (
                          <span className="min-acc__inactive">· Inactivo</span>
                        )}
                      </h2>
                      <p className="min-acc__meta">
                        {totalLeaders} {totalLeaders === 1 ? 'líder' : 'líderes'} ·{' '}
                        {totalSiervos} {totalSiervos === 1 ? 'siervo' : 'siervos'}
                      </p>
                    </div>
                  </div>

                  <div
                    className="min-acc__actions"
                    onClick={(e) => e.stopPropagation()}
                  >
                    {(isAdmin || isLeader) && ministry.active && (
                      <button
                        type="button"
                        onClick={() => handleAddMember(ministry.id)}
                        className="min-btn min-btn--ghost min-btn--sm"
                      >
                        <UserPlus size={13} />
                        Agregar
                      </button>
                    )}

                    {isAdmin && (
                      <>
                        <button
                          type="button"
                          onClick={() => handleOpenEditMinistry(ministry)}
                          aria-label={`Editar ${ministry.name}`}
                          className="min-btn min-btn--ghost min-btn--sm"
                        >
                          <Edit size={13} />
                          Editar
                        </button>

                        <button
                          type="button"
                          onClick={() => handleToggleMinistryActive(ministry)}
                          disabled={toggleActiveMutation.isPending}
                          aria-label={
                            ministry.active
                              ? `Desactivar ${ministry.name}`
                              : `Reactivar ${ministry.name}`
                          }
                          title={ministry.active ? 'Desactivar' : 'Reactivar'}
                          className={`min-btn min-btn--icon ${
                            ministry.active ? 'min-btn--danger' : 'min-btn--ok'
                          }`}
                        >
                          {ministry.active ? <Power size={13} /> : <RotateCcw size={13} />}
                        </button>
                      </>
                    )}

                    <button
                      type="button"
                      onClick={() => toggleAccordion(ministry.id)}
                      aria-label={isOpen ? 'Contraer' : 'Expandir'}
                      className={`min-chevron ${isOpen ? 'is-open' : ''}`}
                    >
                      <ChevronDown size={16} />
                    </button>
                  </div>
                </div>

                {isOpen && (
                  <div className="min-acc__body">
                    <div className="min-group">
                      <h3 className="min-group__title min-group__title--warm">
                        <Crown size={13} />
                        Líderes ({leaders.length})
                      </h3>

                      {leaders.length === 0 ? (
                        <p className="min-group__empty">
                          Sin líderes asignados en este ministerio.
                        </p>
                      ) : (
                        <div className="min-rows">
                          {leaders.map(({ user: member, position }) => (
                            <MemberRow
                              key={member.id}
                              member={member}
                              position={position}
                              isLeaderRow
                              canEdit={canEditMember(member)}
                              onEdit={() => handleEditMember(member)}
                            />
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="min-group">
                      <h3 className="min-group__title">
                        Siervos ({siervos.length})
                      </h3>

                      {siervos.length === 0 ? (
                        <p className="min-group__empty">
                          No hay siervos asignados todavía.
                        </p>
                      ) : (
                        <div className="min-rows">
                          {siervos.map(({ user: member, position }) => (
                            <MemberRow
                              key={member.id}
                              member={member}
                              position={position}
                              isLeaderRow={false}
                              canEdit={canEditMember(member)}
                              onEdit={() => handleEditMember(member)}
                            />
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </section>
            );
          })}
        </div>
      )}

      <MinistryModal
        open={ministryModalOpen}
        ministry={editingMinistry}
        onClose={() => {
          setMinistryModalOpen(false);
          setEditingMinistry(null);
        }}
        onSuccess={() => {
          void queryClient.invalidateQueries({ queryKey: ['ministries'] });
          void queryClient.invalidateQueries({ queryKey: ['users'] });
          setMinistryModalOpen(false);
          setEditingMinistry(null);
        }}
      />

      <UserModal
        open={userModalOpen}
        user={editingUser}
        defaultMinistryId={defaultMinistryId}
        onClose={() => {
          setUserModalOpen(false);
          setEditingUser(null);
          setDefaultMinistryId(null);
        }}
        onSuccess={() => {
          void queryClient.invalidateQueries({ queryKey: ['users'] });
          void queryClient.invalidateQueries({ queryKey: ['ministries'] });
          setUserModalOpen(false);
          setEditingUser(null);
          setDefaultMinistryId(null);
        }}
      />
    </div>
  );
}

function MemberRow({
  member,
  position,
  isLeaderRow,
  canEdit,
  onEdit,
}: {
  member: User;
  position: string | null;
  isLeaderRow: boolean;
  canEdit: boolean;
  onEdit: () => void;
}) {
  const details = [position, member.email, member.phone].filter(Boolean).join(' · ');

  return (
    <div className="min-row">
      <div className="min-person">
        <div className="min-av">
          {member.avatarUrl ? (
            <img src={member.avatarUrl} alt={member.name} />
          ) : (
            getInitials(member.name)
          )}
        </div>
        <div className="min-person__info">
          <div className="min-person__name-row">
            <span className="min-person__name">{member.name}</span>
            {isLeaderRow && <span className="min-leader-mark">· Líder</span>}
          </div>
          <p className="min-person__meta">{details}</p>
        </div>
      </div>

      {canEdit && (
        <button
          type="button"
          onClick={onEdit}
          className="min-btn min-btn--ghost min-btn--sm"
        >
          Editar
        </button>
      )}
    </div>
  );
}