import { expect, test } from '@playwright/test';
import react from '@vitejs/plugin-react';
import type { AddressInfo } from 'node:net';
import { createHash } from 'node:crypto';
import { copyFile, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import ExcelJS from 'exceljs';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { createServer } from 'vite';
import { createApp } from '../../src/api/server.js';
import { loadConfig } from '../../src/config.js';
import { LocalDb } from '../../src/db/client.js';

test('upload, revisão, aprovação e Excel com isolamento por cliente', async ({ page, request }) => {
  test.setTimeout(90000);
  const storageDir = await mkdtemp(path.join(os.tmpdir(), 'rpa-e2e-'));
  const db = new LocalDb('memory://');
  const token = 'synthetic-client-a-review-access-token';
  const admin = 'synthetic-operator-privileged-token';
  const cliente = await db.clientes.create({ nome: 'Cliente A', email_padrao: 'a@example.test' });
  const outro = await db.clientes.create({ nome: 'Cliente B', email_padrao: 'b@example.test' });
  const anterior = process.env.API_IDENTITIES_FILE;
  const inboxAnterior = process.env.LOCAL_INBOX_DIR;
  const inbox = path.join(storageDir, 'inbox');
  await mkdir(path.join(inbox, outro.id), { recursive: true });
  await copyFile('tests/fixtures/nfe.xml', path.join(inbox, outro.id, 'nfe.xml'));
  process.env.LOCAL_INBOX_DIR = inbox;
  const viewer = 'synthetic-read-only-for-client-a';
  const hash = (valor: string) => createHash('sha256').update(valor).digest('hex');
  const arquivoIdentidades = path.join(storageDir, 'identidades.json');
  const identidades = {
    [hash(token)]: { id: 'qa-revisor', role: 'reviewer', clienteId: cliente.id },
    [hash(viewer)]: { id: 'qa-leitura', role: 'viewer', clienteId: cliente.id },
    [hash(admin)]: { id: 'qa-operador', role: 'operator' },
  };
  await writeFile(arquivoIdentidades, JSON.stringify(identidades));
  process.env.API_IDENTITIES_FILE = arquivoIdentidades;
  const api = createApp({ ...loadConfig(), storageDir, apiAuthToken: admin }, db).listen(0, '127.0.0.1');
  if (anterior === undefined) delete process.env.API_IDENTITIES_FILE;
  else process.env.API_IDENTITIES_FILE = anterior;
  if (inboxAnterior === undefined) delete process.env.LOCAL_INBOX_DIR;
  else process.env.LOCAL_INBOX_DIR = inboxAnterior;
  await new Promise<void>((resolve, reject) => { api.once('listening', resolve); api.once('error', reject); });
  const apiUrl = `http://127.0.0.1:${(api.address() as AddressInfo).port}`;
  const vite = await createServer({
    configFile: false, root: path.resolve('src/review'), plugins: [react()],
    server: { host: '127.0.0.1', port: 0, proxy: { '/api': apiUrl } },
  });
  try {
    await vite.listen();
    const url = `http://127.0.0.1:${(vite.httpServer?.address() as AddressInfo).port}`;
    const headers = { Authorization: `Bearer ${token}` };
    expect((await request.get(`${apiUrl}/api/documentos`)).status()).toBe(401);
    expect((await request.get(`${apiUrl}/api/documentos?cliente_id=${outro.id}`, { headers })).status()).toBe(403);
    expect((await request.get(`${apiUrl}/api/jobs`, { headers })).status()).toBe(403);

    const operador = { Authorization: `Bearer ${admin}` };
    const job = await request.post(`${apiUrl}/api/jobs/run?cliente_id=${outro.id}`, { headers: operador });
    expect(job.status()).toBe(201);
    expect(await job.json()).toMatchObject({ status: 'completed', qtd_ok: 1 });
    const outros = await (await request.get(`${apiUrl}/api/documentos?cliente_id=${outro.id}`, { headers: operador })).json();
    expect(outros).toHaveLength(1);
    expect((await request.get(`${apiUrl}/api/documentos/${outros[0].id}`, { headers })).status()).toBe(404);

    const pdf = await PDFDocument.create();
    const folha = pdf.addPage();
    const font = await pdf.embedFont(StandardFonts.Helvetica);
    folha.drawText('Nota Fiscal de Servico - NFS-e\nPrestador: Empresa Parcial\nCompetência: 05/2026', {
      x: 40, y: 780, size: 12, lineHeight: 20, font,
    });
    const buffer = Buffer.from(await pdf.save({ useObjectStreams: false }));
    await page.goto(url);
    await page.getByLabel('Token de acesso').fill(token);
    await page.getByRole('button', { name: 'Entrar' }).click();
    await page.getByTestId('client-select').selectOption(cliente.id);
    const desktop = await page.evaluate(() => ({
      main: document.querySelector('main')?.getBoundingClientRect().left ?? 0,
      sidebar: document.querySelector('aside')?.getBoundingClientRect().right ?? 0,
    }));
    expect(desktop.sidebar).toBeGreaterThan(0);
    expect(desktop.main).toBeGreaterThanOrEqual(desktop.sidebar);
    const enviado = page.waitForResponse((r) => r.url().endsWith('/api/documentos/upload'));
    await page.getByTestId('upload-input').setInputFiles({ name: 'nfse-parcial.pdf', mimeType: 'application/pdf', buffer });
    const upload = await enviado;
    expect(upload.status()).toBe(201);
    const { documento } = await upload.json();
    expect(documento.status).toBe('aguardando_revisao');
    expect(documento.confianca_geral).toBeLessThan(0.9);

    const uploadUrl = `${apiUrl}/api/documentos/upload`;
    expect((await request.post(uploadUrl, { headers, multipart: {
      cliente_id: cliente.id, file: { name: 'falso.pdf', mimeType: 'application/pdf', buffer: Buffer.from('arquivo inválido') },
    } })).status()).toBe(415);
    const repetido = await request.post(uploadUrl, { headers, multipart: {
      cliente_id: cliente.id, file: { name: 'copia.pdf', mimeType: 'application/pdf', buffer },
    } });
    expect(repetido.status()).toBe(200);
    expect(await repetido.json()).toMatchObject({ duplicado: true, documento: { id: documento.id } });

    const recurso = `${apiUrl}/api/documentos/${documento.id}`;
    expect((await request.get(recurso, { headers: { Authorization: `Bearer ${viewer}` } })).status()).toBe(200);
    expect((await request.post(`${recurso}/aprovar`, {
      headers: { Authorization: `Bearer ${viewer}` }, data: {},
    })).status()).toBe(403);
    const invalida = await request.post(`${recurso}/aprovar`, {
      headers, data: { aprovado_por: 'QA', dados_corrigidos: { valor_centavos: 0 } },
    });
    expect(invalida.status()).toBe(400);
    expect((await (await request.get(recurso, { headers })).json()).documento.status).toBe('aguardando_revisao');
    expect((await request.get(`${recurso}/arquivo`, { headers })).status()).toBe(200);

    await page.getByTestId('nav-review').click();
    await page.getByTestId(`review-item-${documento.id}`).click();
    await page.getByTestId('field-emitente_documento').fill('11222333000181');
    await page.getByTestId('field-numero_documento').fill('202600123');
    await page.getByTestId('field-valor_centavos').fill('150,00');
    await page.locator('#review-notes').fill('Valor conferido no original.');
    const aprovacao = page.waitForResponse((r) => r.url().endsWith('/aprovar'));
    await page.getByTestId('approve-document').click();
    expect((await aprovacao).status()).toBe(200);
    const final = await (await request.get(recurso, { headers })).json();
    expect(final.documento.status).toBe('aprovado_humano');
    expect(final.lancamento.dados.valor_centavos).toBe(15000);
    expect(final.historico).toEqual(expect.arrayContaining([expect.objectContaining({
      acao: 'aprovado_humano', ator: 'qa-revisor', detalhes: { observacoes: 'Valor conferido no original.' },
    })]));
    expect((await request.post(`${recurso}/rejeitar`, { headers, data: { rejeitado_por: 'QA', motivo: 'Teste' } })).status()).toBe(409);

    await page.getByTestId('nav-dashboard').click();
    await page.locator('#export-month').fill('');
    const download = page.waitForEvent('download');
    await page.getByTestId('button-export-excel').click();
    const xlsx = new ExcelJS.Workbook();
    const arquivo = await (await download).path();
    expect(arquivo).toBeTruthy();
    if (!arquivo) throw new Error('Download indisponível');
    await xlsx.xlsx.readFile(arquivo);
    const planilha = xlsx.getWorksheet('Lançamentos');
    expect(planilha?.getCell('A2').value).toBe('Cliente A');
    expect(planilha?.getCell('H1').value).toBe('Valor (R$)');
    expect(planilha?.getCell('H2').value).toBe(150);
    expect(planilha?.getCell('H2').numFmt).toContain('R$');
    expect(planilha?.views[0]).toMatchObject({ state: 'frozen', ySplit: 1 });
    expect(planilha?.autoFilter).toBeTruthy();
    expect(xlsx.getWorksheet('Resumo')?.getCell('B3').value).toBe(150);
    expect(xlsx.getWorksheet('Lançamentos')?.actualRowCount).toBe(2);
    const segundo = await request.post(uploadUrl, { headers, multipart: {
      cliente_id: cliente.id,
      file: { name: 'nfse-incompleta.pdf', mimeType: 'application/pdf', buffer: Buffer.concat([buffer, Buffer.from('\n% Fixture distinta')]) },
    } });
    expect(segundo.status()).toBe(201);
    const idRejeitado = (await segundo.json()).documento.id;
    const rejeicao = await request.post(`${apiUrl}/api/documentos/${idRejeitado}/rejeitar`, {
      headers, data: { rejeitado_por: 'QA', motivo: 'Original incompleto' },
    });
    expect(rejeicao.status()).toBe(200);
    expect(await rejeicao.json()).toMatchObject({ documento: { status: 'rejeitado' } });
    const detalheRejeitado = await request.get(`${apiUrl}/api/documentos/${idRejeitado}`, { headers });
    expect((await detalheRejeitado.json()).historico).toEqual(expect.arrayContaining([expect.objectContaining({
      acao: 'rejeitado', ator: 'qa-revisor', detalhes: { motivo: 'Original incompleto' },
    })]));
    await expect(page.getByRole('heading', { name: 'Resultados por dia' })).toBeVisible();
    await expect(page.locator('.activity-bars li')).not.toHaveCount(0);
    await page.setViewportSize({ width: 390, height: 844 });
    const menu = page.getByRole('button', { name: 'Abrir menu de navegação' });
    await menu.click();
    await expect(page.getByTestId('nav-review')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(menu).toBeFocused();
    await expect(page.getByTestId('nav-review')).not.toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
    delete identidades[hash(viewer)];
    await writeFile(arquivoIdentidades, JSON.stringify(identidades));
    expect((await request.get(recurso, { headers: { Authorization: `Bearer ${viewer}` } })).status()).toBe(401);
    expect((await request.get(recurso, { headers })).status()).toBe(200);
  } finally {
    await vite.close();
    await new Promise<void>((resolve) => api.close(() => resolve()));
    await db.close();
    await rm(storageDir, { recursive: true, force: true });
  }
});
