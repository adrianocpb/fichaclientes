import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';
import { normalizeName, similarity } from '../src/lib/names.js';
import { setup } from './helpers.js';

/** Planilha fictícia no formato do export do sistema de pesquisa (colunas repetidas, e-mail, IP…). */
async function workbook(rows: (string | number)[][]) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Sheet1');
  ws.addRow(['Internal Code', 'Name', 'Email', 'Response Company Unit Name', 'Response Created At', 'Replied At', 'Evaluation', 'Nps Comment', 'Ip', 'REPRESENTANTE', 'Evaluation']);
  for (const r of rows) ws.addRow(r);
  return Buffer.from(await wb.xlsx.writeBuffer());
}

const ROWS: (string | number)[][] = [
  ['x', 'SOL NASCENTE NATAL LTDA', 'a@x.com', 'Pesquisa Anual - RUI CADETE', '2026-10-20 10:00:00', '2026-12-01 11:00:00', '10', 'Confiança', '1.2.3.4', 'Maria', '3'],
  ['x', 'Sol Nascente Mossoró Ltda.', 'b@x.com', 'Pós Vendas - DPI', '2026-12-02 09:00:00', '2026-12-04 16:00:00', '6', 'Demorou', '1.2.3.5', 'João', ''],
  ['x', 'ALFA DISTRIBUIDORA DE ALIMENTOS LTDA', 'c@x.com', 'Pesquisa Anual - RUI CADETE GUSTAVO', '2026-10-02 08:30:00', '', '9', '', '1.2.3.6', '', ''],
  ['x', 'NOVA ERA SERVICOS MEDICOS LTDA', 'd@x.com', 'Pós Vendas - RUI CADETE', '2026-11-25 13:00:00', '2026-11-28 17:15:00', '10', '', '1.2.3.7', '', ''],
  ['x', 'EMPRESA FANTASMA SA', 'e@x.com', 'Societário - RUI CADETE', '2026-11-25 13:00:00', '', '10', '', '', '', ''],
];

describe('nomes', () => {
  it('normaliza e compara razões sociais', () => {
    expect(normalizeName('Açaí & Cia. Ltda.')).toBe('ACAI CIA LTDA');
    expect(similarity(normalizeName('Alfa Distribuidora de Alimentos Eireli'), normalizeName('ALFA DISTRIBUIDORA DE ALIMENTOS LTDA'))).toBe(1);
    expect(similarity(normalizeName('Padaria Trigo Fino'), normalizeName('Clínica Vida Plena'))).toBeLessThan(0.5);
  });
});

describe('importação da planilha de pesquisas', () => {
  it('sugere tipo e empresa, concilia nomes, grava e não duplica', async () => {
    const { agent, db } = await setup();
    const file = await workbook(ROWS);
    const preview = (await agent.post('/api/imports/preview').attach('file', file, 'export.xlsx').expect(200)).body;
    expect(preview.total).toBe(5);
    const kinds = Object.fromEntries(preview.surveys.map((s: { name: string; kind: string }) => [s.name, s.kind]));
    expect(kinds).toEqual({
      'Pesquisa Anual - RUI CADETE': 'nps',
      'Pesquisa Anual - RUI CADETE GUSTAVO': 'nps',
      'Pós Vendas - DPI': 'pos_venda',
      'Pós Vendas - RUI CADETE': 'pos_venda',
      'Societário - RUI CADETE': 'ignorar',
    });
    const dpi = preview.surveys.find((s: { name: string }) => s.name === 'Pós Vendas - DPI');
    expect(dpi.company_id).toBe((db.prepare("SELECT id FROM companies WHERE code = 'DPI'").get() as { id: number }).id);

    const status = Object.fromEntries(preview.names.map((n: { name: string; status: string }) => [n.name, n.status]));
    expect(status['SOL NASCENTE NATAL LTDA']).toBe('reconhecido');
    expect(status['Sol Nascente Mossoró Ltda.']).toBe('reconhecido');
    expect(status['ALFA DISTRIBUIDORA DE ALIMENTOS LTDA']).toBe('parecido');
    expect(status['NOVA ERA SERVICOS MEDICOS LTDA']).toBe('nao_encontrado');

    const alfa = preview.names.find((n: { name: string }) => n.name.startsWith('ALFA'));
    const nova = preview.names.find((n: { name: string }) => n.name.startsWith('NOVA'));
    const fantasma = preview.names.find((n: { name: string }) => n.name.startsWith('EMPRESA FANTASMA'));
    const body = {
      surveys: preview.surveys.map(({ name, kind, company_id }: { name: string; kind: string; company_id: number | null }) => ({ name, kind, company_id })),
      names: [
        { norm: alfa.norm, action: 'link', client_id: alfa.suggestions[0].client_id },
        { norm: nova.norm, action: 'create' },
        // Só aparece numa pesquisa "não importar": não deve virar cliente.
        { norm: fantasma.norm, action: 'create' },
      ],
    };
    const result = (await agent.post(`/api/imports/${preview.token}/commit`).send(body).expect(200)).body;
    expect(result).toMatchObject({ new: 4, duplicate: 0, ignored: 1, clients_created: 1, names_linked: 1 });
    expect(db.prepare("SELECT COUNT(*) AS n FROM clients WHERE name LIKE 'EMPRESA FANTASMA%'").get()).toEqual({ n: 0 });

    // LGPD: e-mail e IP não são guardados.
    const dump = JSON.stringify(db.prepare('SELECT * FROM responses').all());
    expect(dump).not.toMatch(/@x\.com|1\.2\.3\./);

    // A nota cai na ficha do grupo e a empresa DPI é ligada ao cliente.
    const sol = (await agent.get('/api/clients/by-code/10432')).body;
    const ficha = (await agent.get(`/api/clients/${sol.id}`)).body;
    expect(ficha.pos_venda.last_score).toBe(6);
    expect(ficha.pos_venda.color).toBe('vermelho');

    // Reimportar o mesmo arquivo não duplica.
    const again = (await agent.post('/api/imports/preview').attach('file', file, 'export.xlsx').expect(200)).body;
    expect(again.duplicates).toBe(4);
    const r2 = (await agent.post(`/api/imports/${again.token}/commit`).send({ surveys: body.surveys }).expect(200)).body;
    expect(r2).toMatchObject({ new: 0, duplicate: 4 });
  });

  it('colaborador não importa', async () => {
    const { as } = await setup();
    const ana = await as('ana@demo.com');
    await ana.post('/api/imports/preview').expect(403);
  });

  it('recusa arquivo que não é planilha do sistema de pesquisa', async () => {
    const { agent } = await setup();
    await agent.post('/api/imports/preview').attach('file', Buffer.from('nada'), 'x.xlsx').expect(400);
  });
});

describe('perguntas da pesquisa', () => {
  it('guarda cada pergunta com nota e comentário, e as etiquetas dos comentários', async () => {
    const { agent, db } = await setup();
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Sheet1');
    ws.addRow(['Name', 'Response Company Unit Name', 'Response Created At', 'Evaluation', 'Nps Comment', 'Ip', 'REPRESENTANTE', 'SERVIÇO', '.. Evaluation', '.. Comment', 'Atendimento Evaluation', 'Atendimento Comment', 'Férias entregues no prazo Evaluation', 'Férias entregues no prazo Comment', 'Comunicação']);
    ws.addRow(['SOL NASCENTE NATAL LTDA', 'Pós Vendas - RUI CADETE', '2026-12-20 10:00:00', '7', 'Ok', '1.2.3.4', 'Maria', 'Contábil', '', '', '9', '', 'N/A', 'Não usamos', 'COMPLAINT: Demora no retorno']);
    const file = Buffer.from(await wb.xlsx.writeBuffer());
    const preview = (await agent.post('/api/imports/preview').attach('file', file, 'export.xlsx').expect(200)).body;
    const body = {
      surveys: preview.surveys.map(({ name, kind, company_id }: { name: string; kind: string; company_id: number | null }) => ({ name, kind, company_id })),
      names: [], // o nome já é reconhecido: nada a conciliar
    };
    await agent.post(`/api/imports/${preview.token}/commit`).send(body).expect(200);

    const sol = (db.prepare("SELECT client_id FROM client_aliases WHERE name = 'SOL NASCENTE NATAL LTDA'").get() as { client_id: number }).client_id;
    const rc = (db.prepare("SELECT id FROM companies WHERE code = 'RC'").get() as { id: number }).id;
    const list = (await agent.get(`/api/clients/${sol}/pesquisas?kind=pos_venda&company_id=${rc}`).expect(200)).body;
    const resp = list.find((r: { responded_at: string }) => r.responded_at.startsWith('2026-12-20'));
    expect(resp.answers).toEqual([
      expect.objectContaining({ kind: 'nota', question: 'Atendimento', score: 9, answer: null }),
      expect.objectContaining({ kind: 'nota', question: 'Férias entregues no prazo', score: null, answer: 'N/A · Não usamos' }),
      expect.objectContaining({ kind: 'etiqueta', question: 'Reclamação · Comunicação', answer: 'Demora no retorno' }),
    ]);
  });
});
