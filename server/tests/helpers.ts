import request from 'supertest';
import { createApp } from '../src/app.js';
import { migrate, openDatabase } from '../src/db/connection.js';
import { DEMO_PASSWORD, seedDemo } from '../src/db/seed.js';

/** Banco em memória com os dados de demonstração e um agente logado (admin por padrão). */
export async function setup(email = 'admin@empresa.com', password = 'admin123') {
  const db = openDatabase(':memory:');
  migrate(db);
  seedDemo(db);
  const app = createApp(db);
  const agent = request.agent(app);
  await agent.post('/api/auth/login').send({ email, password }).expect(200);
  const as = async (who: string) => {
    const a = request.agent(app);
    await a.post('/api/auth/login').send({ email: who, password: DEMO_PASSWORD }).expect(200);
    return a;
  };
  return { db, app, agent, as };
}
