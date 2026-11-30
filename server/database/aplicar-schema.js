// server/database/aplicar-schema.js
// Aplica database/locafacil_postgres.sql no banco do DATABASE_URL (Neon).
//
//   node database/aplicar-schema.js          -> so aplica se o banco estiver vazio
//   node database/aplicar-schema.js --status -> mostra o que existe no banco
//
// O script SQL e feito para um banco novo: se a tabela "pedidos" ja existir,
// nada e executado.

const fs = require('fs');
const path = require('path');
const pool = require('./connection');

async function status(client) {
  const { rows } = await client.query(`
    SELECT 'tabela' AS tipo, table_name AS nome FROM information_schema.tables
     WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
    UNION ALL
    SELECT 'view', table_name FROM information_schema.views WHERE table_schema = 'public'
    UNION ALL
    SELECT lower(routine_type), routine_name FROM information_schema.routines WHERE routine_schema = 'public'
    UNION ALL
    SELECT DISTINCT 'trigger', trigger_name FROM information_schema.triggers WHERE trigger_schema = 'public'
    ORDER BY 1, 2`);
  return rows;
}

async function main() {
  const client = await pool.connect();
  try {
    if (process.argv.includes('--status')) {
      console.table(await status(client));
      return;
    }

    const existe = await client.query(`SELECT to_regclass('public.pedidos') IS NOT NULL AS existe`);
    if (existe.rows[0].existe) {
      console.log('A tabela "pedidos" ja existe: o schema nao foi reaplicado.');
      console.log('Use --status para ver os objetos do banco.');
      return;
    }

    const sql = fs.readFileSync(path.join(__dirname, 'locafacil_postgres.sql'), 'utf8');
    client.on('notice', (n) => console.log('NOTICE:', n.message));

    await client.query('BEGIN');
    await client.query(sql);
    await client.query('COMMIT');

    const objetos = await status(client);
    const contagem = objetos.reduce((acc, o) => ({ ...acc, [o.tipo]: (acc[o.tipo] || 0) + 1 }), {});
    console.log('Schema aplicado com sucesso:', contagem);
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    console.error('Falha ao aplicar o schema (nada foi gravado):', err.message);
    process.exitCode = 1;
  } finally {
    client.release();
    await pool.end();
  }
}

main();
