import { expect, test, type Page } from '@playwright/test';

const baseUrl = process.env.PLAYWRIGHT_BASE_URL;
const email = process.env.E2E_LEADER_EMAIL;
const password = process.env.E2E_LEADER_PASSWORD;

async function navegarA(page: Page, itemLabel: string, groupLabel: string) {
  const menuBtn = page.getByRole('button', { name: 'Menú', exact: true });
  if (await menuBtn.isVisible()) {
    const barraBtn = page.locator('.fey-barra').getByRole('button', { name: itemLabel, exact: true });
    if (await barraBtn.isVisible()) {
      await barraBtn.click();
      return;
    }
    await menuBtn.click();
    await page.getByRole('dialog', { name: 'Menú' }).getByRole('button', { name: itemLabel, exact: true }).click();
    return;
  }

  const nav = page.locator('nav').first();
  const directBtn = nav.getByRole('button', { name: itemLabel, exact: true });
  if (!(await directBtn.isVisible())) {
    await nav.getByRole('button', { name: new RegExp(`^${groupLabel}`) }).click();
  }
  await directBtn.click();
}

test('Smoke staging no destructivo: Login, Cronograma y Disponibilidad', async ({ page }) => {
  test.skip(
    !baseUrl || !email || !password,
    'Define PLAYWRIGHT_BASE_URL, E2E_LEADER_EMAIL y E2E_LEADER_PASSWORD para correr el smoke de staging',
  );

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

  await page.goto('/login');
  await page.getByLabel('Correo', { exact: true }).fill(email!);
  await page.getByLabel('Contraseña', { exact: true }).fill(password!);
  await page.getByRole('button', { name: 'Entrar', exact: true }).click();
  await page.waitForURL((url) => !url.pathname.endsWith('/login'), { timeout: 20_000 });

  await navegarA(page, 'Cronograma', 'Equipo');
  await page.waitForURL('**/calendar');
  await expect(page.getByText('Servicios').first()).toBeVisible({ timeout: 15_000 });

  await navegarA(page, 'Disponibilidad', 'Mi espacio');
  await page.waitForURL('**/availability');

  expect(serverErrors, 'Respuestas HTTP 5xx').toEqual([]);
  expect(pageErrors, 'Errores JS no capturados').toEqual([]);
  expect(consoleErrors, 'Errores en consola').toEqual([]);
});