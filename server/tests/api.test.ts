import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { setup } from './helpers.js';

type Summary = { id: number; name: string; health: string; signals_count: number; nps: { average: number; class: string } | null; completeness: { filled: number; total: number } };

const byName = async (agent: Awaited<ReturnType<typeof setup>>['agent'], name: string) =>
  ((await agent.get('/api/clients').expect(200)).body.clients as Summary[]).find((c) => c.name === name)!;

describe('acesso', () => {
  it('exige login e aceita a sessão curta ou "manter conectado"', async () => {
    const { app } = await setup();
    await request(app).get('/api/clients').expect(401);
    const short = await request(app).post('/api/auth/login').send({ email: 'ana@demo.com', password: 'demo1234', remember: false }).expect(200);
    expect(String(short.headers['set-cookie'])).not.toMatch(/Expires/i);
    const long = await request(app).post('/api/auth/login').send({ email: 'ana@demo.com', password: 'demo1234', remember: true }).expect(200);
    expect(String(long.headers['set-cookie'])).toMatch(/Expires/i);
    // "Manter conectado" vale 24 h.
    const expires = new Date(/Expires=([^;]+)/i.exec(String(long.headers['set-cookie']))![1]).getTime();
    expect(Math.abs(expires - Date.now() - 24 * 3_600_000)).toBeLessThan(60_000);
    await request(app).post('/api/auth/login').send({ email: 'ana@demo.com', password: 'errada' }).expect(401);
  });

  it('o link do PAM resolve o código para a ficha', async () => {
    const { agent } = await setup();
    const { id } = (await agent.get('/api/clients/by-code/10432').expect(200)).body;
    const ficha = (await agent.get(`/api/clients/${id}`).expect(200)).body;
    expect(ficha.name).toBe('Sol Nascente Natal');
    expect(ficha.aliases.length).toBe(3); // o nome da ficha e as duas razões sociais da mesma empresa
    expect(ficha.group_name).toBe('Sol Nascente');
    await agent.get('/api/clients/by-code/99999').expect(404);
  });
});

describe('cores e resumo', () => {
  it('calcula NPS, radar, saúde e completude', async () => {
    const { agent } = await setup();
    const sol = await byName(agent, 'Sol Nascente Natal');
    expect(sol.nps).toMatchObject({ average: 9.5, class: 'promotor' });
    expect(sol.signals_count).toBe(3);
    expect(sol.health).toBe('vermelho');
    expect(sol.completeness).toEqual(expect.objectContaining({ total: 8 }));
    const tech = await byName(agent, 'TechNorte Software');
    expect(tech.health).toBe('amarelo'); // NPS 8,5 (amarelo), risco baixo, sem sinais
    const list = (await agent.get('/api/clients').expect(200)).body;
    expect(list.portfolio_nps.nps).toBeTypeOf('number');
  });
});

describe('edição dos termômetros e do radar', () => {
  it('todos os perfis editam qualquer ficha e tudo vai para o histórico', async () => {
    const { agent, as } = await setup();
    const ana = await as('ana@demo.com');
    const horizonte = await byName(agent, 'Construtora Horizonte');
    const ficha = (await agent.get(`/api/clients/${horizonte.id}`)).body;
    expect(ficha.can_edit).toBe(true);
    expect(ficha).not.toHaveProperty('responsible_id');
    const risco = ficha.indicators.find((i: { key: string }) => i.key === 'risco');
    const medio = risco.options.find((o: { label: string }) => o.label === 'Médio').id;

    await ana.put(`/api/clients/${horizonte.id}/values/${risco.id}`).send({ option_id: medio, reason: 'Pagou em dia' }).expect(200);

    const log = (await agent.get(`/api/clients/${horizonte.id}`)).body.log;
    expect(log[0]).toMatchObject({ field: 'Risco do negócio', from_value: 'Alto', to_value: 'Médio', reason: 'Pagou em dia', user_name: 'Ana Souza' });
  });

  it('desmarcar um sinal pede motivo e fica no histórico', async () => {
    const { agent } = await setup();
    const sol = await byName(agent, 'Sol Nascente Natal');
    const ficha = (await agent.get(`/api/clients/${sol.id}`)).body;
    const marked = ficha.signals.find((s: { marked: number }) => s.marked);
    const free = ficha.signals.find((s: { marked: number }) => !s.marked);
    await agent.put(`/api/clients/${sol.id}/signals/${marked.id}`).send({ marked: false }).expect(400);
    await agent.put(`/api/clients/${sol.id}/signals/${marked.id}`).send({ marked: false, reason: 'Resolvido na reunião' }).expect(200);
    const after = (await agent.put(`/api/clients/${sol.id}/signals/${free.id}`).send({ marked: true, note: 'Pediu desconto' }).expect(200)).body;
    expect(after.signals_count).toBe(3);
    const log = (await agent.get(`/api/clients/${sol.id}`)).body.log;
    expect(log.map((l: { field: string; to_value: string }) => l.to_value)).toEqual(expect.arrayContaining(['Não', 'Sim · Pediu desconto']));
  });
});

describe('administração', () => {
  it('somente o admin cadastra clientes e indicadores', async () => {
    const { agent, as } = await setup();
    const ana = await as('ana@demo.com');
    await ana.post('/api/clients').send({ name: 'Novo' }).expect(403);
    const created = (await agent.post('/api/clients').send({ name: 'Nova Empresa Ltda', pam_code: '20001', company_ids: [1] }).expect(201)).body;
    expect(created.aliases[0].name).toBe('Nova Empresa Ltda');
    await agent.post('/api/clients').send({ name: 'Outra', pam_code: '20001' }).expect(409);
    const ind = (await agent.post('/api/catalog/indicators').send({ name: 'Uso do portal', kind: 'options' }).expect(201)).body;
    await agent.post(`/api/catalog/indicators/${ind.id}/options`).send({ label: 'Usa', color: 'verde' }).expect(201);
    await agent.put('/api/catalog/settings').send({ signals_amber: 4, signals_red: 3 }).expect(400);
  });
});

describe('carteira', () => {
  it('risco é do negócio do cliente (fora da saúde) e atendimento é informativo', async () => {
    const { agent } = await setup();
    const inds = (await agent.get('/api/catalog/indicators').expect(200)).body as { key: string; in_health: number; options: { color: string }[] }[];
    expect(inds.find((i) => i.key === 'risco')!.in_health).toBe(0);
    expect(inds.find((i) => i.key === 'atendimento')!.options.every((o) => o.color === 'azul')).toBe(true);
  });

  it('exporta o Excel na ordem pedida, com o link de cada ficha', async () => {
    const { agent, as } = await setup();
    const ExcelJS = (await import('exceljs')).default;
    const list = (await agent.get('/api/clients').expect(200)).body.clients as Summary[];
    const ids = [list[2].id, list[0].id];
    const ana = await as('ana@demo.com');
    const res = await ana
      .post('/api/clients/export')
      .send({ ids })
      .buffer(true)
      .parse((r, cb) => {
        const chunks: Buffer[] = [];
        r.on('data', (c: Buffer) => chunks.push(c));
        r.on('end', () => cb(null, Buffer.concat(chunks)));
      })
      .expect(200);
    expect(res.headers['content-type']).toMatch(/spreadsheetml/);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(res.body);
    const ws = wb.worksheets[0];
    expect(ws.rowCount).toBe(3);
    expect(ws.getRow(2).getCell(1).value).toBe(list[2].name);
    expect(ws.getRow(3).getCell(1).value).toBe(list[0].name);
    const header = (ws.getRow(1).values as string[]).slice(1);
    const link = ws.getRow(2).getCell(header.indexOf('Link da ficha') + 1).value as { hyperlink: string };
    expect(link.hyperlink).toMatch(new RegExp(`/ficha/${list[2].id}$`));
  });
});

describe('interpretações do resumo', () => {
  it('opções e sinais padrão já vêm com interpretação, e o admin pode editar', async () => {
    const { agent } = await setup();
    const inds = (await agent.get('/api/catalog/indicators').expect(200)).body as { key: string; options: { id: number; label: string; interpretation: string | null }[] }[];
    const alto = inds.find((i) => i.key === 'risco')!.options.find((o) => o.label === 'Alto')!;
    expect(alto.interpretation).toMatch(/natureza do negócio/);
    const sol = (await agent.get('/api/clients/by-code/10432').expect(200)).body;
    const ficha = (await agent.get(`/api/clients/${sol.id}`).expect(200)).body;
    expect(ficha.signals.every((s: { interpretation: string | null }) => !!s.interpretation)).toBe(true);
    await agent.put(`/api/catalog/options/${alto.id}`).send({ interpretation: 'Texto do admin.' }).expect(200);
    const again = (await agent.get('/api/catalog/indicators').expect(200)).body as typeof inds;
    expect(again.find((i) => i.key === 'risco')!.options.find((o) => o.id === alto.id)!.interpretation).toBe('Texto do admin.');
  });
});

describe('particularidades', () => {
  it('qualquer perfil preenche o checklist, sem campo de senha, e vai para o histórico', async () => {
    const { agent, as } = await setup();
    const carla = await as('carla@demo.com');
    const tech = await byName(agent, 'TechNorte Software');
    const vazio = (await carla.get(`/api/clients/${tech.id}/particularidades`).expect(200)).body;
    expect(vazio.sections.length).toBeGreaterThan(4);
    expect(vazio.answers).toEqual({});
    // Nenhum item pede senha: acessos guardam só login + onde a senha está.
    expect(JSON.stringify(vazio.sections)).not.toMatch(/"label":"Senha/);

    await carla.put(`/api/clients/${tech.id}/particularidades/regime`).send({ value: 'Lucro Presumido' }).expect(200);
    await carla.put(`/api/clients/${tech.id}/particularidades/regime`).send({ value: 'Inventado' }).expect(400);
    await carla.put(`/api/clients/${tech.id}/particularidades/pgdas`).send({ not_applicable: true, value: 'ignorado' }).expect(200);
    await carla.put(`/api/clients/${tech.id}/particularidades/nao-existe`).send({ value: 'x' }).expect(404);

    const cheio = (await agent.get(`/api/clients/${tech.id}/particularidades`).expect(200)).body;
    expect(cheio.answers.regime).toMatchObject({ value: 'Lucro Presumido', updated_by_name: 'Carla Mendes' });
    expect(cheio.answers.pgdas).toMatchObject({ value: null, not_applicable: true });

    // Apagar a resposta remove o item.
    await carla.put(`/api/clients/${tech.id}/particularidades/regime`).send({ value: '' }).expect(200);
    expect((await agent.get(`/api/clients/${tech.id}/particularidades`)).body.answers.regime).toBeUndefined();

    const log = (await agent.get(`/api/clients/${tech.id}`)).body.log as { field: string; to_value: string | null }[];
    expect(log.map((l) => l.field)).toContain('Particularidades › Regime tributário');
    expect(log.find((l) => l.field.includes('PGDAS'))?.to_value).toBe('Não se aplica');
  });
});

describe('notas por empresa', () => {
  it('pós-venda da RC não some quando chega o da DPI, e a pior conta na saúde', async () => {
    const { agent } = await setup();
    const sol = await byName(agent, 'Sol Nascente Natal');
    const ficha = (await agent.get(`/api/clients/${sol.id}`).expect(200)).body;
    const pos = Object.fromEntries(ficha.pos_by_company.map((p: { company_code: string; last_score: number }) => [p.company_code, p.last_score]));
    expect(pos).toEqual({ RC: 6, DPI: 8 }); // a DPI respondeu depois, mas a RC continua aparecendo
    expect(ficha.pos_venda).toMatchObject({ company_code: 'RC', last_score: 6, color: 'vermelho' });
    expect(ficha.nps_by_company.map((n: { company_code: string }) => n.company_code)).toEqual(['RC']);

    const dpi = ficha.pos_by_company.find((p: { company_code: string }) => p.company_code === 'DPI');
    const respostas = (await agent.get(`/api/clients/${sol.id}/pesquisas?kind=pos_venda&company_id=${dpi.company_id}`).expect(200)).body;
    expect(respostas[0].score).toBe(8);
    expect(respostas[0].answers.length).toBeGreaterThan(3);
  });
});

describe('grupos e fichas duplicadas', () => {
  it('juntar fichas leva notas, nomes e histórico, e guarda o valor que não foi usado', async () => {
    const { agent, as } = await setup();
    const horizonte = await byName(agent, 'Construtora Horizonte');
    const dup = (await agent.post('/api/clients').send({ name: 'Horizonte Construções', pam_code: '99001', aliases: ['HORIZONTE CONSTRUCOES LTDA'] }).expect(201)).body;
    const ficha = (await agent.get(`/api/clients/${dup.id}`)).body;
    const risco = ficha.indicators.find((i: { key: string }) => i.key === 'risco');
    const baixo = risco.options.find((o: { label: string }) => o.label === 'Baixo').id;
    await agent.put(`/api/clients/${dup.id}/values/${risco.id}`).send({ option_id: baixo }).expect(200);

    const ana = await as('ana@demo.com');
    await ana.post(`/api/clients/${horizonte.id}/merge`).send({ from_id: dup.id }).expect(403);
    const merged = (await agent.post(`/api/clients/${horizonte.id}/merge`).send({ from_id: dup.id }).expect(200)).body;
    expect(merged.aliases.map((a: { name: string }) => a.name)).toEqual(expect.arrayContaining(['HORIZONTE CONSTRUCOES LTDA', 'CONSTRUTORA HORIZONTE LTDA']));
    expect(merged.values[String(risco.id)].label).toBe('Alto'); // ficou o desta ficha
    expect(merged.pam_code).toBe('10377');
    await agent.get(`/api/clients/${dup.id}`).expect(404);
    const log = (await agent.get(`/api/clients/${horizonte.id}`)).body.log;
    expect(log[0]).toMatchObject({ field: 'Ficha juntada', to_value: 'Horizonte Construções' });
    expect(log[0].reason).toContain('Risco do negócio: Baixo');
    expect(log.some((l: { field: string }) => l.field === 'Risco do negócio')).toBe(true); // o histórico da outra ficha veio junto
  });

  it('incluir e tirar do grupo, renomear e listar', async () => {
    const { agent } = await setup();
    const tech = await byName(agent, 'TechNorte Software');
    const padaria = await byName(agent, 'Padaria Trigo Fino');
    await agent.put(`/api/clients/${tech.id}/group`).send({ name: 'Grupo Norte' }).expect(200);
    await agent.put(`/api/clients/${padaria.id}/group`).send({ name: 'grupo norte' }).expect(200); // mesmo grupo, sem diferenciar maiúsculas
    let groups = (await agent.get('/api/groups').expect(200)).body as { id: number; name: string; clients: number }[];
    const norte = groups.find((g) => g.name === 'Grupo Norte')!;
    expect(norte.clients).toBe(2);
    await agent.put(`/api/groups/${norte.id}`).send({ name: 'Norte Participações' }).expect(200);
    expect((await byName(agent, 'TechNorte Software') as unknown as { group_name: string }).group_name).toBe('Norte Participações');
    await agent.put(`/api/clients/${tech.id}/group`).send({ name: null }).expect(200);
    await agent.put(`/api/clients/${padaria.id}/group`).send({ name: '' }).expect(200);
    groups = (await agent.get('/api/groups').expect(200)).body;
    expect(groups.some((g) => g.id === norte.id)).toBe(false); // grupo vazio some
  });
});
