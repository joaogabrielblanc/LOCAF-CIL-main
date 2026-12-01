// server/database/connection.js
// ---------------------------------------------------------------------------
// Acesso ao Azure SQL Database (SQL Server) com o driver mssql.
//
// Este modulo mantem de proposito a MESMA interface que o codigo ja usava
// com o driver pg, para que os repositorios nao precisem ser reescritos:
//
//   pool.query(texto, params)  ->  { rows, rowCount }
//   pool.connect()             ->  client com query / on('notice') / release()
//
// Os parametros continuam escritos como $1, $2 ... no SQL dos repositorios e
// sao traduzidos aqui para @p1, @p2 ..., que e a sintaxe do SQL Server.
// As mensagens PRINT das procedures chegam pelo evento 'info' do mssql e sao
// repassadas como 'notice', que era o nome do evento equivalente no pg.
// ---------------------------------------------------------------------------

const path = require('path');
const sql = require('mssql');

require('dotenv').config({ path: path.resolve(__dirname, '..', '.env') });
require('dotenv').config({ path: path.resolve(__dirname, '..', '..', '.env') });
require('dotenv').config();

function montarConfig() {
  const faltando = ['DB_SERVER', 'DB_DATABASE', 'DB_USER', 'DB_PASSWORD']
    .filter((v) => !process.env[v]);

  if (faltando.length) {
    console.error(
      '[ERRO BANCO] Variaveis ausentes no .env: ' + faltando.join(', ') +
      '. Veja o arquivo .env.example.'
    );
  }

  return {
    server: process.env.DB_SERVER,
    database: process.env.DB_DATABASE,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    port: Number(process.env.DB_PORT) || 1433,
    options: {
      encrypt: true,              // obrigatorio no Azure SQL
      trustServerCertificate: false,
      enableArithAbort: true
    },
    pool: { max: 10, min: 0, idleTimeoutMillis: 30000 },
    connectionTimeout: 30000,
    requestTimeout: 60000
  };
}

let promessaPool = null;

function obterPool() {
  if (!promessaPool) {
    promessaPool = new sql.ConnectionPool(montarConfig())
      .connect()
      .catch((erro) => {
        promessaPool = null;      // permite nova tentativa na proxima chamada
        throw erro;
      });
  }
  return promessaPool;
}

// $1, $2 ... -> @p1, @p2 ...
function traduzirParametros(texto) {
  return String(texto).replace(/\$(\d+)/g, (_, n) => '@p' + n);
}

function aplicarParametros(request, params) {
  (params || []).forEach((valor, i) => request.input('p' + (i + 1), valor));
}

// Devolve no mesmo formato que o pg devolvia
function normalizar(resultado) {
  return {
    rows: resultado.recordset || [],
    recordsets: resultado.recordsets || [],
    rowCount: Array.isArray(resultado.rowsAffected) ? resultado.rowsAffected[0] : 0
  };
}

async function query(texto, params) {
  const pool = await obterPool();
  const request = pool.request();
  aplicarParametros(request, params);
  return normalizar(await request.query(traduzirParametros(texto)));
}

// Equivalente ao pool.connect() do pg, usado para capturar as mensagens
// que as procedures imprimem enquanto executam.
async function connect() {
  const pool = await obterPool();
  const ouvintes = [];

  return {
    async query(texto, params) {
      const request = pool.request();
      aplicarParametros(request, params);
      const repassar = (info) => ouvintes.forEach((fn) => fn({ message: info.message }));
      request.on('info', repassar);
      try {
        return normalizar(await request.query(traduzirParametros(texto)));
      } finally {
        request.removeListener('info', repassar);
      }
    },
    on(evento, fn) {
      if (evento === 'notice') ouvintes.push(fn);
    },
    removeListener(evento, fn) {
      const i = ouvintes.indexOf(fn);
      if (i >= 0) ouvintes.splice(i, 1);
    },
    release() { /* o pool do mssql gerencia as conexoes sozinho */ }
  };
}

// Executa uma stored procedure com parametros nomeados e parametros de saida,
// devolvendo tambem as mensagens PRINT emitidas durante a execucao.
async function chamarProcedimento(nome, entradas = {}, saidas = {}) {
  const pool = await obterPool();
  const request = pool.request();
  const avisos = [];
  const capturar = (info) => avisos.push(info.message);
  request.on('info', capturar);

  Object.entries(entradas).forEach(([chave, valor]) => request.input(chave, valor));
  Object.entries(saidas).forEach(([chave, tipo]) => request.output(chave, tipo));

  try {
    const r = await request.execute(nome);
    return {
      saida: r.output || {},
      rows: (r.recordset || []),
      avisos
    };
  } finally {
    request.removeListener('info', capturar);
  }
}

async function encerrar() {
  if (promessaPool) {
    const pool = await promessaPool;
    await pool.close();
    promessaPool = null;
  }
}

module.exports = { query, connect, chamarProcedimento, obterPool, encerrar, sql };
