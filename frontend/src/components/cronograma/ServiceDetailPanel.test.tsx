import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useAuth } from '@/stores/auth.store';
import { server } from '@/test/msw/server';
import type { Ministry, Service, User } from '@/types';
import { ServiceDetailPanel } from './ServiceDetailPanel';

const minSonido: Ministry = {
  id: 'min-sonido',
  name: 'Sonido',
  color: '#2563EB',
  icon: null,
  active: true,
  isDefault: true,
};

const minAlabanza: Ministry = {
  id: 'min-alabanza',
  name: 'Alabanza',
  color: '#7C3AED',
  icon: null,
  active: true,
  isDefault: true,
};

const baseService: Service = {
  id: 'svc-1',
  churchId: 'ch-1',
  serviceTypeId: 'st-1',
  serviceType: { id: 'st-1', name: 'Culto Especial', color: '#3B82F6', icon: null },
  title: 'Vigilia',
  date: '2026-12-20T12:00:00.000Z',
  startTime: '19:00',
  endTime: '21:00',
  status: 'PENDING',
  assignments: [
    {
      id: 'asg-1',
      serviceId: 'svc-1',
      userId: 'u-ocupado',
      position: 'FOH',
      status: 'CONFIRMED',
      ministryId: 'min-sonido',
      ministry: { id: 'min-sonido', name: 'Sonido', color: '#2563EB', icon: null },
      user: { id: 'u-ocupado', name: 'Pedro Ocupado', email: 'pedro@test.com' },
    },
  ],
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
};

const usuariosFixture: User[] = [
  {
    id: 'u-ocupado',
    email: 'pedro@test.com',
    name: 'Pedro Ocupado',
    role: 'SIERVO',
    churchId: 'ch-1',
    active: true,
    ministries: [{ id: 'um-1', isLeader: false, position: 'FOH', ministry: minSonido }],
  },
  {
    id: 'u-libre',
    email: 'carlos@test.com',
    name: 'Carlos Libre',
    role: 'SIERVO',
    churchId: 'ch-1',
    active: true,
    ministries: [{ id: 'um-2', isLeader: false, position: 'Monitores', ministry: minSonido }],
  },
  {
    id: 'u-dayoff',
    email: 'ana@test.com',
    name: 'Ana Día Libre',
    role: 'SIERVO',
    churchId: 'ch-1',
    active: true,
    ministries: [{ id: 'um-3', isLeader: false, position: 'Streaming', ministry: minSonido }],
  },
  {
    id: 'u-alabanza',
    email: 'mateo@test.com',
    name: 'Mateo Alabanza',
    role: 'SIERVO',
    churchId: 'ch-1',
    active: true,
    ministries: [{ id: 'um-4', isLeader: false, position: 'Guitarra', ministry: minAlabanza }],
  },
];

function renderPanel(opts: {
  role: 'LEADER' | 'ADMIN';
  ministerios: Ministry[];
  onAsignar?: ReturnType<typeof vi.fn>;
}) {
  useAuth.setState({
    user: {
      id: 'u-actor',
      email: 'actor@test.com',
      name: 'Actor',
      role: opts.role,
      churchId: 'ch-1',
      active: true,
    },
    loading: false,
  });

  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });

  const onAsignar = opts.onAsignar ?? vi.fn();

  render(
    <QueryClientProvider client={qc}>
      <ServiceDetailPanel
        servicio={baseService}
        esLider
        usuarios={usuariosFixture}
        ministerios={opts.ministerios}
        requisitos={[]}
        miId="u-actor"
        onAsignar={onAsignar}
        onQuitar={vi.fn()}
        onEditar={vi.fn()}
        asignando={false}
      />
    </QueryClientProvider>,
  );

  return { onAsignar };
}

describe('ServiceDetailPanel', () => {
  beforeEach(() => {
    server.use(
      http.get('*/services/:id/team-availability', () =>
        HttpResponse.json({
          availability: [
            { userId: 'u-libre', available: true, reason: null },
            { userId: 'u-dayoff', available: false, reason: 'DAY_OFF' },
          ],
        }),
      ),
    );
  });

  it('Líder solo ve siervos libres/de su ministerio, con aviso de disponibilidad, y envía la asignación', async () => {
    const user = userEvent.setup();
    const { onAsignar } = renderPanel({ role: 'LEADER', ministerios: [minSonido] });

    await waitFor(() => {
      expect(screen.getByRole('option', { name: /Ana Día Libre — \[No disponible ese día\]/ })).toBeInTheDocument();
    });

    // No debe listar a Pedro (ya asignado) ni a Mateo (otro ministerio)
    expect(screen.queryByRole('option', { name: /Pedro Ocupado/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('option', { name: /Mateo Alabanza/ })).not.toBeInTheDocument();

    const selectServidor = screen.getByLabelText('Servidor');
    await user.selectOptions(selectServidor, 'u-libre');

    // Al elegir a Carlos debe autocompletar su cargo sugerido ("Monitores")
    const inputCargo = screen.getByLabelText('Cargo') as HTMLInputElement;
    expect(inputCargo.value).toBe('Monitores');

    await user.click(screen.getByRole('button', { name: 'Asignar al servicio' }));
    expect(onAsignar).toHaveBeenCalledWith('svc-1', 'u-libre', 'Monitores', 'min-sonido');
  });

  it('Muestra aviso claro si el Líder no tiene ministerio asignado', () => {
    renderPanel({ role: 'LEADER', ministerios: [] });
    expect(screen.getByText('No tienes un ministerio asignado como líder.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Asignar al servicio' })).toBeDisabled();
  });

  it('Admin puede incluir personas de otros ministerios mediante el checkbox', async () => {
    const user = userEvent.setup();
    renderPanel({ role: 'ADMIN', ministerios: [minSonido, minAlabanza] });

    expect(screen.queryByRole('option', { name: /Mateo Alabanza/ })).not.toBeInTheDocument();

    const checkOtros = screen.getByLabelText('Incluir personas de otros ministerios');
    await user.click(checkOtros);

    expect(screen.getByRole('option', { name: /Mateo Alabanza/ })).toBeInTheDocument();
  });
});