// server/database/aplicar-schema.js
// ---------------------------------------------------------------------------
// Verificacao do banco no Azure SQL Database.
//
//   node database/aplicar-schema.js           -> testa a conexao e resume o banco
//   node database/aplicar-schema.js --status  -> lista objeto por objeto
//
// A criacao do schema agora e feita rodando o arquivo
// LocaFacil_COMPLETO_AzureSQL.sql direto no banco (VS Code, SSMS ou Azure Data
// Studio), porque ele usa o separador GO e comandos que precisam de lotes
// separados. Este script serve para conferir se o app enxerga o banco.
// ---------------------------------------------------------------------------

const pool = require('./connection');

const ESPERADO = {
  USER_TABLE: 8,
  SQL_SCALAR_FUNCTION: 5,
  SQL_INLINE_TABLE_VALUED_FUNCTION: 2,
  SQL_STORED_PROCEDURE: 7,
  SQL_TRIGGER: 9,
  VIEW: 7
};

async function principal() {
  const detalhado = process.argv.includes('--status');

  console.log('Conectando em', process.env.DB_SERVER, '/', process.env.DB_DATABASE, '...');

  const { rows: versao } = await pool.query('SELECT @@VERSION AS versao, SYSDATETIME() AS agora');
  console.log('Conectado.');
  console.log('Horario do servidor:', versao[0].agora);
  console.log('');

  const { rows: resumo } = await pool.query(`
    SELECT type_desc, COUNT(*) AS quantidade
      FROM sys.objects
     WHERE type IN ('U','FN','IF','TF','P','TR','V') AND is_ms_shipped = 0
     GROUP BY type_desc
     ORDER BY type_desc`);

  if (!resumo.length) {
    console.log('O banco esta vazio. Rode o LocaFacil_COMPLETO_AzureSQL.sql antes de usar o app.');
    return;
  }

  console.log('Objetos encontrados:');
  for (const linha of resumo) {
    const esperado = ESPERADO[linha.type_desc];
    const marca = esperado === undefined ? '' : (Number(linha.quantidade) === esperado ? '  ok' : '  (esperado ' + esperado + ')');
    console.log('  ' + String(linha.quantidade).padStart(3) + '  ' + linha.type_desc + marca);
  }

  const { rows: dados } = await pool.query(`
    SELECT (SELECT COUNT(*) FROM dbo.clientes)  AS clientes,
           (SELECT COUNT(*) FROM dbo.afiliados) AS afiliados,
           (SELECT COUNT(*) FROM dbo.cacambas)  AS cacambas,
           (SELECT COUNT(*) FROM dbo.pedidos)   AS pedidos`);
  console.log('');
  console.log('Dados: ' + JSON.stringify(dados[0]));

  if (detalhado) {
    const { rows: lista } = await pool.query(`
      SELECT name, type_desc
        FROM sys.objects
       WHERE type IN ('U','FN','IF','TF','P','TR','V') AND is_ms_shipped = 0
       ORDER BY type_desc, name`);
    console.log('');
    for (const o of lista) console.log('  ' + o.type_desc.padEnd(34) + o.name);
  }
}

principal()
  .catch((erro) => {
    console.error('Falha ao conectar ou consultar o banco:');
    console.error('  ' + erro.message);
    process.exitCode = 1;
  })
  .finally(() => pool.encerrar().catch(() => {}));
