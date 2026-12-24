import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { prisma } from '../src/lib/prisma.js';
import { crearEscenarioCronograma, crearUsuarioDeTest } from './helpers.js';

let app: FastifyInstance;

beforeAll(async () => {
  app = await buildApp();
  await app.ready();
});

afterAll(async () => {
  await app.close();
});

describe('Cronograma, sesión y permisos por rol', () => {
  it('login y /auth/me devuelven church y ministries completos', async () => {
    const esc = await crearEscenarioCronograma();

    const loginRes = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { email: esc.leader.user.email, password: 'Password123!' },
    });
    expect(loginRes.statusCode).toBe(200);
    const loginBody = loginRes.json();
    expect(loginBody.user.church?.id).toBe(esc.church.id);
    expect(loginBody.user.ministries).toHaveLength(1);
    expect(loginBody.user.ministries[0].isLeader).toBe(true);

    const meRes = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: { authorization: `Bearer ${esc.leader.accessToken}` },
    });
    expect(meRes.statusCode).toBe(200);
    expect(meRes.json().user.ministries[0].ministry.id).toBe(esc.minSonido.id);
  });

  it('Líder puede asignar, editar y quitar en su ministerio, pero NO en otro ministerio', async () => {
    const esc = await crearEscenarioCronograma();

    // Permitido en Sonido (su ministerio)
    const okRes = await app.inject({
      method: 'POST',
      url: `/api/services/${esc.service.id}/assignments`,
      headers: { authorization: `Bearer ${esc.leader.accessToken}` },
      payload: {
        userId: esc.siervo.user.id,
        position: 'FOH',
        ministryId: esc.minSonido.id,
      },
    });
    expect(okRes.statusCode).toBe(201);
    const assignmentId = okRes.json().assignment.id as string;

    // Bloqueado al intentar asignar en Alabanza (otro ministerio)
    const forbiddenCreate = await app.inject({
      method: 'POST',
      url: `/api/services/${esc.service.id}/assignments`,
      headers: { authorization: `Bearer ${esc.leader.accessToken}` },
      payload: {
        userId: esc.leader.user.id,
        position: 'Voz',
        ministryId: esc.minAlabanza.id,
      },
    });
    expect(forbiddenCreate.statusCode).toBe(403);

    // Admin crea una asignación en Alabanza y el Líder de Sonido NO puede editarla ni borrarla
    const adminAssign = await app.inject({
      method: 'POST',
      url: `/api/services/${esc.service.id}/assignments`,
      headers: { authorization: `Bearer ${esc.admin.accessToken}` },
      payload: {
        userId: esc.leader.user.id,
        position: 'Voz',
        ministryId: esc.minAlabanza.id,
      },
    });
    expect(adminAssign.statusCode).toBe(201);
    const alabanzaAssignmentId = adminAssign.json().assignment.id as string;

    const forbiddenPatch = await app.inject({
      method: 'PATCH',
      url: `/api/services/${esc.service.id}/assignments/${alabanzaAssignmentId}`,
      headers: { authorization: `Bearer ${esc.leader.accessToken}` },
      payload: { status: 'CONFIRMED' },
    });
    expect(forbiddenPatch.statusCode).toBe(403);

    const forbiddenDelete = await app.inject({
      method: 'DELETE',
      url: `/api/services/${esc.service.id}/assignments/${alabanzaAssignmentId}`,
      headers: { authorization: `Bearer ${esc.leader.accessToken}` },
    });
    expect(forbiddenDelete.statusCode).toBe(403);

    // El Líder sí puede quitar su propia asignación de Sonido
    const okDelete = await app.inject({
      method: 'DELETE',
      url: `/api/services/${esc.service.id}/assignments/${assignmentId}`,
      headers: { authorization: `Bearer ${esc.leader.accessToken}` },
    });
    expect(okDelete.statusCode).toBe(204);
  });

  it('Siervo no puede crear servicios ni asignar, y Líder no puede auto-asignar otro ministerio', async () => {
    const esc = await crearEscenarioCronograma();

    const siervoCreateSvc = await app.inject({
      method: 'POST',
      url: '/api/services',
      headers: { authorization: `Bearer ${esc.siervo.accessToken}` },
      payload: {
        serviceTypeId: esc.serviceType.id,
        date: esc.todayKey,
        startTime: '18:00',
        endTime: '20:00',
      },
    });
    expect(siervoCreateSvc.statusCode).toBe(403);

    const siervoAssign = await app.inject({
      method: 'POST',
      url: `/api/services/${esc.service.id}/assignments`,
      headers: { authorization: `Bearer ${esc.siervo.accessToken}` },
      payload: {
        userId: esc.siervo.user.id,
        position: 'FOH',
        ministryId: esc.minSonido.id,
      },
    });
    expect(siervoAssign.statusCode).toBe(403);

    const now = new Date();
    const leaderOtherMinistryAuto = await app.inject({
      method: 'POST',
      url: '/api/services/auto-assign',
      headers: { authorization: `Bearer ${esc.leader.accessToken}` },
      payload: {
        year: now.getUTCFullYear(),
        month: now.getUTCMonth(),
        dryRun: true,
        ministryId: esc.minAlabanza.id,
      },
    });
    expect(leaderOtherMinistryAuto.statusCode).toBe(403);
  });

  it('Siervo puede confirmar turno del mismo día y solicitar reemplazo generando notificación', async () => {
    const esc = await crearEscenarioCronograma();
    const assignment = await prisma.assignment.create({
      data: {
        serviceId: esc.service.id,
        userId: esc.siervo.user.id,
        ministryId: esc.minSonido.id,
        position: 'FOH',
      },
    });

    const confirmRes = await app.inject({
      method: 'PATCH',
      url: `/api/me/assignments/${assignment.id}`,
      headers: { authorization: `Bearer ${esc.siervo.accessToken}` },
      payload: { status: 'CONFIRMED' },
    });
    expect(confirmRes.statusCode).toBe(200);

    const replaceRes = await app.inject({
      method: 'POST',
      url: `/api/me/assignments/${assignment.id}/replacement-requests`,
      headers: { authorization: `Bearer ${esc.siervo.accessToken}` },
      payload: { reason: 'Viaje familiar confirmado' },
    });
    expect(replaceRes.statusCode).toBe(201);

    const notifs = await prisma.notification.findMany({
      where: { userId: esc.leader.user.id },
    });
    expect(notifs).toHaveLength(1);
    expect(notifs[0]!.type).toBe('REPLACEMENT_REQUESTED');
  });

  it('Aislamiento estricto entre dos iglesias y permisos del rol DEV en ministerios', async () => {
    const escA = await crearEscenarioCronograma();
    const iglesiaB = await crearUsuarioDeTest({ role: 'ADMIN', name: 'Admin B' });
    const devA = await crearUsuarioDeTest({
      churchId: escA.church.id,
      role: 'DEV',
      name: 'Dev A',
    });

    const crossGet = await app.inject({
      method: 'GET',
      url: `/api/services/${escA.service.id}`,
      headers: { authorization: `Bearer ${iglesiaB.accessToken}` },
    });
    expect(crossGet.statusCode).toBe(404);

    const devPatchMinistry = await app.inject({
      method: 'PATCH',
      url: `/api/ministries/${escA.minSonido.id}`,
      headers: { authorization: `Bearer ${devA.accessToken}` },
      payload: { name: 'Sonido Pro' },
    });
    expect(devPatchMinistry.statusCode).toBe(200);
    expect(devPatchMinistry.json().ministry.name).toBe('Sonido Pro');
  });
});