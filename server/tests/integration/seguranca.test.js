// server/tests/integration/seguranca.test.js
// Testes das proteções de segurança da API (helmet, CORS, rate limit, erros) usando Poku

const { it, assert } = require('poku');
const app = require('../../index');
const pool = require('../../database/connection');

async function runSecurityTests() {
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const BASE = `http://127.0.0.1:${server.address().port}/api`;

  try {
    await it('Cabeçalhos de segurança (helmet)', async () => {
      const res = await fetch(`${BASE}/health`);
      assert.strictEqual(res.status, 200, 'Health deve responder 200');
      assert.strictEqual(res.headers.get('x-powered-by'), null, 'X-Powered-By não deve ser enviado');
      assert.match(res.headers.get('strict-transport-security') || '', /max-age=31536000/, 'HSTS deve estar presente');
      assert.match(res.headers.get('content-security-policy') || '', /default-src 'self'/, 'CSP deve estar presente');
      assert.strictEqual(res.headers.get('x-content-type-options'), 'nosniff', 'nosniff deve estar presente');
    });

    await it('CORS recusa sites não autorizados', async () => {
      const res = await fetch(`${BASE}/health`, { headers: { Origin: 'https://site-malicioso.com' } });
      assert.strictEqual(res.headers.get('access-control-allow-origin'), null, 'Origem estranha não recebe permissão de CORS');
    });

    await it('CORS aceita localhost em desenvolvimento', async () => {
      const res = await fetch(`${BASE}/health`, { headers: { Origin: 'http://localhost:5501' } });
      assert.strictEqual(res.headers.get('access-control-allow-origin'), 'http://localhost:5501', 'Live Server local deve ser aceito');
    });

    await it('teste-banco responde sucesso sem expor dados internos', async () => {
      const original = pool.query;
      pool.query = async () => ({ rows: [{ now: '2026-11-30T12:00:00Z' }] });
      try {
        const res = await fetch(`${BASE}/teste-banco`);
        const body = await res.json();
        assert.strictEqual(res.status, 200, 'Deve responder 200 com o banco disponível');
        assert.strictEqual(body.sucesso, true, 'Deve indicar sucesso');
      } finally {
        pool.query = original;
      }
    });

    await it('teste-banco não vaza detalhes do erro', async () => {
      const original = pool.query;
      pool.query = async () => { throw new Error('senha do banco: segredo'); };
      const erroOriginal = console.error;
      console.error = () => {};
      try {
        const res = await fetch(`${BASE}/teste-banco`);
        const body = await res.json();
        assert.strictEqual(res.status, 500, 'Deve responder 500');
        assert.strictEqual(body.erro, undefined, 'Não deve devolver a mensagem do erro');
        assert.strictEqual(body.detalhes, undefined, 'Não deve devolver detalhes do erro');
        assert(!JSON.stringify(body).includes('segredo'), 'Nenhum dado interno na resposta');
      } finally {
        pool.query = original;
        console.error = erroOriginal;
      }
    });

    await it('Login bloqueia após 10 tentativas erradas (força bruta)', async () => {
      const status = [];
      for (let i = 0; i < 11; i++) {
        const res = await fetch(`${BASE}/auth/login/cliente`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: 'ataque@teste.com', senha: 'senha-errada-123' })
        });
        status.push(res.status);
      }
      assert(status.slice(0, 10).every((s) => s !== 429), 'As 10 primeiras tentativas não são bloqueadas');
      assert.strictEqual(status[10], 429, 'A 11ª tentativa deve ser bloqueada com 429');
    });
  } finally {
    server.close();
  }
}

runSecurityTests();
