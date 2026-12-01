// server/routes/admin.js
// Rotas exclusivas do administrador — requer tipo='admin'

const express = require('express');
const router  = express.Router();
const { Clientes, Afiliados, Cacambas, Pedidos, statsGlobais } = require('../models/database');
const { autenticar, exigirTipo, gerarToken } = require('../middleware/auth');

// Todas as rotas exigem token + tipo admin
router.use(autenticar, exigirTipo('admin'));

// ── GET /api/admin/stats ──────────────────────────────
router.get('/stats', (req, res) => {
  res.json({ sucesso: true, stats: statsGlobais() });
});

// ══════════════════════════════════════════════════════
// CLIENTES
// ══════════════════════════════════════════════════════

router.get('/clientes', (req, res) => {
  const clientes = Clientes.findAll().map(c => ({
    ...c,
    pedidos: Pedidos.findAll({ clienteId: c.id }).length
  }));
  res.json({ sucesso: true, total: clientes.length, clientes });
});

router.get('/clientes/:id', (req, res) => {
  const c = Clientes.findById(req.params.id);
  if (!c) return res.status(404).json({ sucesso: false, erro: 'Cliente não encontrado.' });
  const { senha_hash, ...dados } = c;
  res.json({ sucesso: true, cliente: { ...dados, pedidos: Pedidos.findAll({ clienteId: c.id }) } });
});

// ══════════════════════════════════════════════════════
// AFILIADOS
// ══════════════════════════════════════════════════════

router.get('/afiliados', (req, res) => {
  const afiliados = Afiliados.findAll().map(a => ({
    ...a,
    cacambas: Cacambas.findAll({ afiliadoId: a.id }).length,
    pedidos:  Pedidos.findAll({ afiliadoId: a.id }).length
  }));
  res.json({ sucesso: true, total: afiliados.length, afiliados });
});

router.get('/afiliados/:id', (req, res) => {
  const a = Afiliados.findById(req.params.id);
  if (!a) return res.status(404).json({ sucesso: false, erro: 'Afiliado não encontrado.' });
  const { senha_hash, ...dados } = a;
  res.json({
    sucesso: true,
    afiliado: {
      ...dados,
      cacambas: Cacambas.findAll({ afiliadoId: a.id }),
      pedidos:  Pedidos.findAll({ afiliadoId: a.id })
    }
  });
});

// ══════════════════════════════════════════════════════
// PEDIDOS (visão geral admin)
// ══════════════════════════════════════════════════════

router.get('/pedidos', (req, res) => {
  const pedidos = Pedidos.findAll();
  const cMap = {}; Cacambas.findAll().forEach(c => (cMap[c.id] = c.nome));
  const cliMap = {}; Clientes.findAll().forEach(c => (cliMap[c.id] = c.nome));
  const afMap  = {}; Afiliados.findAll().forEach(a => (afMap[a.id]  = a.empresa));
  const enriquecido = pedidos.map(p => ({
    ...p,
    nomeCliente:  cliMap[p.clienteId]  || p.clienteId,
    nomeAfiliado: afMap[p.afiliadoId]  || p.afiliadoId,
    nomeCacamba:  cMap[p.cacambaId]    || p.cacambaId
  }));
  res.json({ sucesso: true, total: pedidos.length, pedidos: enriquecido });
});

// ══════════════════════════════════════════════════════
// DB EXPORT (download do JSON)
// ══════════════════════════════════════════════════════

router.get('/export', (req, res) => {
  const { db } = require('../models/database');
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Content-Disposition', 'attachment; filename="locafacil-db.json"');
  res.send(JSON.stringify(db.getState(), null, 2));
});

// ─────────────────────────────────────────────────────
// Exclusao e desativacao de pessoas no Azure SQL
//
// A regra de negocio vive no banco: os triggers
// tg_clientes_bloqueia_delete e tg_afiliados_bloqueia_delete
// sao INSTEAD OF DELETE e barram a exclusao simples. O caminho
// correto e desativar, pelos procedimentos sp_desativar_cliente
// e sp_desativar_afiliado.
// ─────────────────────────────────────────────────────

function erroDoBanco(e) {
  // THROW 50020..50026 chegam com a mensagem escrita no proprio trigger
  const num = e.number || e.code;
  return {
    erro: e.message ? String(e.message).replace(/^Error:\s*/, '') : 'Erro no banco de dados.',
    codigo: num || null,
    origem: 'Azure SQL'
  };
}

// PUT /api/admin/clientes/:id -> atualiza o cliente no banco
router.put('/clientes/:id', async (req, res) => {
  if (!/^\d+$/.test(String(req.params.id))) {
    return res.status(400).json({ sucesso: false, erro: 'Id inválido para o banco.' });
  }
  const b = req.body || {};
  try {
    const pool = require('../database/connection');
    const bcrypt = require('bcryptjs');

    await pool.query(
      `UPDATE clientes
          SET nome = $1, email = $2, telefone = $3, cep = $4, endereco = $5, ativo = $6
        WHERE id_cliente = $7`,
      [b.nome, b.email, b.telefone || null, b.cep || null, b.endereco || null,
       b.ativo === false ? 0 : 1, req.params.id]
    );

    if (b.senha && String(b.senha).length >= 6) {
      await pool.query('UPDATE clientes SET senha_hash = $1 WHERE id_cliente = $2',
        [bcrypt.hashSync(String(b.senha), 10), req.params.id]);
    }

    const r = await pool.query(
      'SELECT id_cliente, nome, email, telefone, cep, endereco, ativo FROM clientes WHERE id_cliente = $1',
      [req.params.id]
    );
    return res.json({ sucesso: true, mensagem: 'Cliente atualizado no banco.', dado: r.rows[0], origem: 'Azure SQL' });
  } catch (e) {
    console.warn('[ADMIN PUT CLIENTE]', e.message);
    return res.status(409).json({ sucesso: false, ...erroDoBanco(e) });
  }
});

// PUT /api/admin/afiliados/:id -> atualiza a empresa no banco
router.put('/afiliados/:id', async (req, res) => {
  if (!/^\d+$/.test(String(req.params.id))) {
    return res.status(400).json({ sucesso: false, erro: 'Id inválido para o banco.' });
  }
  const b = req.body || {};
  try {
    const pool = require('../database/connection');
    const bcrypt = require('bcryptjs');

    await pool.query(
      `UPDATE afiliados
          SET empresa = $1, cnpj = $2, email = $3, telefone = $4,
              cidade = $5, estado = $6, ativo = $7
        WHERE id_afiliado = $8`,
      [b.empresa, b.cnpj || null, b.email, b.telefone || null,
       b.cidade || null, b.estado || null, b.ativo === false ? 0 : 1, req.params.id]
    );

    if (b.senha && String(b.senha).length >= 6) {
      await pool.query('UPDATE afiliados SET senha_hash = $1 WHERE id_afiliado = $2',
        [bcrypt.hashSync(String(b.senha), 10), req.params.id]);
    }

    const r = await pool.query(
      'SELECT id_afiliado, empresa, cnpj, email, telefone, cidade, estado, ativo FROM afiliados WHERE id_afiliado = $1',
      [req.params.id]
    );
    return res.json({ sucesso: true, mensagem: 'Empresa atualizada no banco.', dado: r.rows[0], origem: 'Azure SQL' });
  } catch (e) {
    console.warn('[ADMIN PUT AFILIADO]', e.message);
    return res.status(409).json({ sucesso: false, ...erroDoBanco(e) });
  }
});

// DELETE /api/admin/clientes/:id  -> tenta excluir; o trigger deve barrar
router.delete('/clientes/:id', async (req, res) => {
  if (!/^\d+$/.test(String(req.params.id))) {
    return res.status(400).json({ sucesso: false, erro: 'Id inválido para o banco.' });
  }
  try {
    const pool = require('../database/connection');
    await pool.query('DELETE FROM clientes WHERE id_cliente = $1', [req.params.id]);
    return res.json({ sucesso: true, mensagem: 'Cliente excluído.', origem: 'Azure SQL' });
  } catch (e) {
    console.warn('[ADMIN DELETE CLIENTE] bloqueado pelo banco:', e.message);
    return res.status(409).json({ sucesso: false, ...erroDoBanco(e) });
  }
});

// DELETE /api/admin/afiliados/:id
router.delete('/afiliados/:id', async (req, res) => {
  if (!/^\d+$/.test(String(req.params.id))) {
    return res.status(400).json({ sucesso: false, erro: 'Id inválido para o banco.' });
  }
  try {
    const pool = require('../database/connection');
    await pool.query('DELETE FROM afiliados WHERE id_afiliado = $1', [req.params.id]);
    return res.json({ sucesso: true, mensagem: 'Empresa excluída.', origem: 'Azure SQL' });
  } catch (e) {
    console.warn('[ADMIN DELETE AFILIADO] bloqueado pelo banco:', e.message);
    return res.status(409).json({ sucesso: false, ...erroDoBanco(e) });
  }
});

// POST /api/admin/clientes/:id/desativar -> sp_desativar_cliente
router.post('/clientes/:id/desativar', async (req, res) => {
  if (!/^\d+$/.test(String(req.params.id))) {
    return res.status(400).json({ sucesso: false, erro: 'Id inválido para o banco.' });
  }
  try {
    const pool = require('../database/connection');
    const entradas = { id_cliente: Number.parseInt(req.params.id, 10) };
    const motivo = req.body && req.body.motivo;
    if (motivo) entradas.motivo = String(motivo);
    const r = await pool.chamarProcedimento('dbo.sp_desativar_cliente', entradas);
    return res.json({
      sucesso: true,
      mensagem: 'Cliente desativado por sp_desativar_cliente.',
      avisos: r.avisos || [],
      origem: 'Azure SQL'
    });
  } catch (e) {
    console.warn('[ADMIN DESATIVAR CLIENTE]', e.message);
    return res.status(409).json({ sucesso: false, ...erroDoBanco(e) });
  }
});

// POST /api/admin/afiliados/:id/desativar -> sp_desativar_afiliado
router.post('/afiliados/:id/desativar', async (req, res) => {
  if (!/^\d+$/.test(String(req.params.id))) {
    return res.status(400).json({ sucesso: false, erro: 'Id inválido para o banco.' });
  }
  try {
    const pool = require('../database/connection');
    // sp_desativar_afiliado recebe apenas @id_afiliado
    const r = await pool.chamarProcedimento('dbo.sp_desativar_afiliado', {
      id_afiliado: Number.parseInt(req.params.id, 10)
    });
    return res.json({
      sucesso: true,
      mensagem: 'Empresa desativada por sp_desativar_afiliado.',
      avisos: r.avisos || [],
      origem: 'Azure SQL'
    });
  } catch (e) {
    console.warn('[ADMIN DESATIVAR AFILIADO]', e.message);
    return res.status(409).json({ sucesso: false, ...erroDoBanco(e) });
  }
});

module.exports = router;
