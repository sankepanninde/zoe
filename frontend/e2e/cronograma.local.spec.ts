import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

function localIsoDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

async function createUserWithTempPassword(
  request: APIRequestContext,
  adminToken: string,
  input: {
    name: string;
    email: string;
    tempPassword: string;
    role: 'LEADER' | 'SIERVO';
    ministryId: string;
    isLeader: boolean;
    position: string;
  },
) {
  const createRes = await request.post('/api/users', {
    headers: { Authorization: `Bearer ${adminToken}` },
    data: {
      name: input.name,
      email: input.email,
      password: input.tempPassword,
      role: input.role,
      ministries: [
        { ministryId: input.ministryId, isLeader: input.isLeader, position: input.position },
      ],
    },
  });
  expect(createRes.status()).toBe(201);
}

async function loginUI(page: Page, email: string, password: string) {
  await page.goto('/login');
  await page.getByLabel('Correo', { exact: true }).fill(email);
  await page.getByLabel('Contraseña', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Entrar', exact: true }).click();
  await page.waitForURL((url) => !url.pathname.endsWith('/login'), { timeout: 15_000 });
}

async function firstLoginAndChangePassword(
  page: Page,
  email: string,
  tempPassword: string,
  newPassword: string,
) {
  await loginUI(page, email, tempPassword);

  const heading = page.getByRole('heading', { name: 'Cambia tu contraseña' });
  await expect(heading).toBeVisible({ timeout: 10_000 });

  await page.getByPlaceholder('Tu contraseña temporal').fill(tempPassword);
  await page.getByPlaceholder('Mínimo 8 caracteres').fill(newPassword);
  await page.getByPlaceholder('Repite la nueva contraseña').fill(newPassword);
  await page.getByRole('button', { name: 'Cambiar contraseña' }).click();

  await page.waitForURL('**/login', { timeout: 15_000 });

  await loginUI(page, email, newPassword);
  await expect(heading).toHaveCount(0);
}

async function navegarA(page: Page, itemLabel: string, groupLabel: string) {
  const menuBtn = page.getByRole('button', { name: 'Menú', exact: true });
  if (await menuBtn.isVisible()) {
    const barraBtn = page.locator('.fey-barra').getByRole('button', { name: itemLabel, exact: true });
    if (await barraBtn.isVisible()) {
      await barraBtn.click();
      return;
    }
    await menuBtn.click();
    const sheet = page.getByRole('dialog', { name: 'Menú' });
    await sheet.getByRole('button', { name: itemLabel, exact: true }).click();
    return;
  }

  const nav = page.locator('nav').first();
  const directBtn = nav.getByRole('button', { name: itemLabel, exact: true });
  if (!(await directBtn.isVisible())) {
    await nav.getByRole('button', { name: new RegExp(`^${groupLabel}`) }).click();
  }
  await directBtn.click();
}

async function cerrarSesionUI(page: Page) {
  const menuBtn = page.getByRole('button', { name: 'Menú', exact: true });
  if (await menuBtn.isVisible()) {
    await menuBtn.click();
    await page.getByRole('dialog', { name: 'Menú' }).getByRole('button', { name: 'Cerrar sesión' }).click();
  } else {
    await page.locator('.fey-rail').hover();
    await page.getByRole('button', { name: 'Cerrar sesión' }).click();
  }
  await page.waitForURL('**/login', { timeout: 15_000 });
}

async function seleccionarServicioEnMes(
  page: Page,
  dayNumber: number,
  tituloServicio: string,
) {
  await page
    .locator('.cro-mes-cell:not(.cro-mes-cell--out)')
    .getByRole('button', { name: `Ver día ${dayNumber}`, exact: true })
    .click();

  const detail = page.getByRole('complementary', { name: 'Detalle del servicio' });
  const tabBtn = detail.getByRole('button', { name: new RegExp(tituloServicio) });
  if (await tabBtn.isVisible()) {
    await tabBtn.click();
  }
  await expect(detail.getByRole('heading', { name: tituloServicio })).toBeVisible({
    timeout: 10_000,
  });
  return detail;
}

test('Primer login exige cambiar clave; Líder crea servicio/asigna y Siervo confirma', async ({
  page,
  request,
}, testInfo) => {
  const pageErrors: string[] = [];
  const consoleErrors: string[] = [];
  const serverErrors: string[] = [];

  page.on('pageerror', (err) => pageErrors.push(err.message));
  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      const loc = msg.location()?.url ?? '';
      if (loc.includes('/api/auth/refresh') && msg.text().includes('401')) return;
      consoleErrors.push(`${msg.text()} (${loc})`);
    }
  });
  page.on('response', (res) => {
    if (res.status() >= 500) serverErrors.push(`${res.status()} ${res.url()}`);
  });

  const tag = `${Date.now()}-${testInfo.project.name}`;
  const tempPassword = 'TempPassword123!';
  const password = 'Password123!';
  const adminEmail = `admin-${tag}@zoe-e2e.test`;
  const leaderEmail = `lider-${tag}@zoe-e2e.test`;
  const siervoEmail = `siervo-${tag}@zoe-e2e.test`;
  const siervoName = `Siervo E2E ${testInfo.project.name}`;

  // 1. Setup aislado vía API
  const regRes = await request.post('/api/auth/register', {
    data: {
      churchName: `Iglesia E2E ${tag}`,
      churchSlug: `e2e-${tag}`.toLowerCase().replace(/[^a-z0-9-]/g, '-').slice(0, 48),
      name: 'Admin E2E',
      email: adminEmail,
      password,
    },
  });
  expect(regRes.status()).toBe(201);
  const { accessToken: adminToken } = (await regRes.json()) as { accessToken: string };

  const minRes = await request.get('/api/ministries', {
    headers: { Authorization: `Bearer ${adminToken}` },
  });
  expect(minRes.status()).toBe(200);
  const { ministries } = (await minRes.json()) as { ministries: Array<{ id: string; name: string }> };
  const sonido = ministries.find((m) => m.name.toLowerCase() === 'sonido') ?? ministries[0];
  expect(sonido).toBeTruthy();

  await createUserWithTempPassword(request, adminToken, {
    name: `Lider E2E ${testInfo.project.name}`,
    email: leaderEmail,
    tempPassword,
    role: 'LEADER',
    ministryId: sonido.id,
    isLeader: true,
    position: 'FOH',
  });

  await createUserWithTempPassword(request, adminToken, {
    name: siervoName,
    email: siervoEmail,
    tempPassword,
    role: 'SIERVO',
    ministryId: sonido.id,
    isLeader: false,
    position: 'Monitores',
  });

  // 2. Líder: primer login pide cambio de contraseña; luego crea servicio y asigna
  await firstLoginAndChangePassword(page, leaderEmail, tempPassword, password);
  await navegarA(page, 'Cronograma', 'Equipo');
  await page.waitForURL('**/calendar');

  const hoy = new Date();
  const manana = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate() + 1);
  const fechaServicio = localIsoDate(manana);
  const diaServicio = manana.getDate();
  const cambiaDeMes = manana.getMonth() !== hoy.getMonth();
  const tituloServicio = `Culto E2E ${tag}`;

  await page.getByRole('button', { name: '+ Nuevo servicio' }).click();
  const dialog = page.getByRole('dialog', { name: 'Nuevo servicio' });
  await expect(dialog).toBeVisible();

  const seedBtn = dialog.getByRole('button', { name: 'Cargar tipos por defecto' });
  if (await seedBtn.isVisible()) {
    await seedBtn.click();
    await expect(seedBtn).toBeHidden({ timeout: 10_000 });
  }

  await dialog.getByLabel('Fecha').fill(fechaServicio);
  await dialog.getByLabel('Inicio').fill('18:00');
  await dialog.getByLabel('Fin').fill('20:00');
  await dialog.getByLabel('Título (opcional)').fill(tituloServicio);
  await dialog.getByRole('button', { name: 'Crear servicio' }).click();
  await expect(dialog).toBeHidden({ timeout: 10_000 });

  if (cambiaDeMes) {
    await page.getByRole('button', { name: 'Período siguiente' }).click();
  }

  const detail = await seleccionarServicioEnMes(page, diaServicio, tituloServicio);
  const serverSelect = detail.getByLabel('Servidor');
  const siervoOption = serverSelect.locator('option', { hasText: siervoName }).first();
  await expect(siervoOption).toHaveCount(1, { timeout: 10_000 });
  const siervoValue = await siervoOption.getAttribute('value');
  await serverSelect.selectOption(siervoValue!);

  const cargoInput = detail.getByLabel('Cargo');
  if (!(await cargoInput.inputValue()).trim()) {
    await cargoInput.fill('Monitores');
  }
  await detail.getByRole('button', { name: 'Asignar al servicio' }).click();
  await expect(detail.getByText(siervoName)).toBeVisible({ timeout: 10_000 });

  // Recargar y comprobar persistencia real en BD
  await page.reload();
  if (cambiaDeMes) {
    await page.getByRole('button', { name: 'Período siguiente' }).click();
  }
  const detailAfterReload = await seleccionarServicioEnMes(page, diaServicio, tituloServicio);
  await expect(detailAfterReload.getByText(siervoName)).toBeVisible({ timeout: 10_000 });

  // 3. Siervo: primer login pide cambio de contraseña; luego confirma turno en Mis turnos
  await cerrarSesionUI(page);
  await firstLoginAndChangePassword(page, siervoEmail, tempPassword, password);

  const menuBtn = page.getByRole('button', { name: 'Menú', exact: true });
  if (await menuBtn.isVisible()) {
    await menuBtn.click();
    const sheet = page.getByRole('dialog', { name: 'Menú' });
    await expect(sheet.getByRole('button', { name: 'Cronograma', exact: true })).toHaveCount(0);
    await sheet.getByRole('button', { name: 'Mis turnos', exact: true }).click();
  } else {
    await expect(page.locator('nav').getByRole('button', { name: 'Cronograma', exact: true })).toHaveCount(0);
    await navegarA(page, 'Mis turnos', 'Mi espacio');
  }

  await page.waitForURL('**/my-schedule');
  await expect(page.getByText(sonido.name).first()).toBeVisible({ timeout: 10_000 });

  const confirmBtn = page.getByRole('button', { name: 'Confirmar asistencia' });
  await expect(confirmBtn).toBeVisible();
  await confirmBtn.click();
  await expect(page.getByText('Confirmado').first()).toBeVisible({ timeout: 10_000 });

  // Recargar para confirmar persistencia
  await page.reload();
  await expect(page.getByText('Confirmado').first()).toBeVisible({ timeout: 10_000 });

  expect(serverErrors, 'Respuestas HTTP 5xx').toEqual([]);
  expect(pageErrors, 'Errores JS no capturados').toEqual([]);
  expect(consoleErrors, 'Errores en consola').toEqual([]);
});