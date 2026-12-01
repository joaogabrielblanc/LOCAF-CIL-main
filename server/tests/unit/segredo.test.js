// server/tests/unit/segredo.test.js
// Testes do segredo do JWT: obrigatório em produção, nunca um valor fixo no código

const { describe, it, assert } = require('poku');
const jwt = require('jsonwebtoken');

const CAMINHO = require.resolve('../../middleware/auth');

// Carrega o middleware do zero com as variáveis de ambiente indicadas
function carregarAuth(env) {
  const anterior = { JWT_SECRET: process.env.JWT_SECRET, NODE_ENV: process.env.NODE_ENV };
  const avisoOriginal = console.warn;
  console.warn = () => {};
  delete require.cache[CAMINHO];
  for (const [k, v] of Object.entries(env)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  try {
    return require(CAMINHO);
  } finally {
    for (const [k, v] of Object.entries(anterior)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    console.warn = avisoOriginal;
    delete require.cache[CAMINHO];
  }
}

describe('Segredo do JWT', () => {

  it('em produção, sem JWT_SECRET, o servidor não inicia', () => {
    assert.throws(
      () => carregarAuth({ NODE_ENV: 'production', JWT_SECRET: undefined }),
      /JWT_SECRET não configurado/,
      'Deve lançar erro quando falta o segredo em produção'
    );
  });

  it('em desenvolvimento, sem JWT_SECRET, usa um segredo aleatório (não o antigo fixo)', () => {
    const { gerarToken } = carregarAuth({ NODE_ENV: 'development', JWT_SECRET: undefined });
    const token = gerarToken({ id: 'x', tipo: 'cliente' });
    assert.throws(
      () => jwt.verify(token, 'locafacil_jwt_secret_2025'),
      'O antigo segredo fixo não pode validar tokens'
    );
  });

  it('com JWT_SECRET definido, usa o segredo e o algoritmo HS256', () => {
    const { gerarToken } = carregarAuth({ NODE_ENV: 'production', JWT_SECRET: 'segredo-de-teste-123' });
    const token = gerarToken({ id: 'y', tipo: 'admin' });
    const decoded = jwt.verify(token, 'segredo-de-teste-123', { algorithms: ['HS256'] });
    assert.strictEqual(decoded.id, 'y', 'Token deve ser validado com o segredo da variável');
  });

});
