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
    expect(ficha.name).toBe('Grupo Sol Nascente');
    expect(ficha.aliases.length).toBe(5);
    await agent.get('/api/clients/by-code/99999').expect(404);
  });
});

describe('cores e resumo', () => {
  it('calcula NPS, radar, saúde e completude', async () => {
    const { agent } = await setup();
    const sol = await byName(agent, 'Grupo Sol Nascente');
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
  it('colaborador edita só a própria carteira; gestor edita todas', async () => {
    const { agent, as } = await setup();
    const ana = await as('ana@demo.com');
    const bruno = await as('bruno@demo.com');
    const sol = await byName(agent, 'Grupo Sol Nascente');
    const horizonte = await byName(agent, 'Construtora Horizonte');
    const ficha = (await agent.get(`/api/clients/${sol.id}`)).body;
    const risco = ficha.indicators.find((i: { key: string }) => i.key === 'risco');
    const medio = risco.options.find((o: { label: string }) => o.label === 'Médio').id;

    await ana.put(`/api/clients/${sol.id}/values/${risco.id}`).send({ option_id: medio, reason: 'Pagou em dia' }).expect(200);
    await ana.put(`/api/clients/${horizonte.id}/values/${risco.id}`).send({ option_id: medio }).expect(403);
    await bruno.put(`/api/clients/${horizonte.id}/values/${risco.id}`).send({ option_id: medio }).expect(200);

    const log = (await agent.get(`/api/clients/${sol.id}`)).body.log;
    expect(log[0]).toMatchObject({ field: 'Risco do negócio', from_value: 'Alto', to_value: 'Médio', reason: 'Pagou em dia', user_name: 'Ana Souza' });
  });

  it('desmarcar um sinal pede motivo e fica no histórico', async () => {
    const { agent } = await setup();
    const sol = await byName(agent, 'Grupo Sol Nascente');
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
