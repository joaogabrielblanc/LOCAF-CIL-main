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
// Edicao, exclusao e desativacao de pessoas no Azure SQL
//
// A regra de negocio vive no banco: os triggers
// tg_clientes_bloqueia_delete e tg_afiliados_bloqueia_delete
// sao INSTEAD OF DELETE e barram a exclusao simples. O caminho
// correto e desativar, pelos procedimentos sp_desativar_cliente
// e sp_desativar_afiliado.
//
// Cliente e afiliado seguem exatamente o mesmo fluxo, mudando so
// a tabela, a chave e os campos. Por isso as rotas sao geradas a
// partir da configuracao abaixo, em vez de existirem duas copias
// de cada handler.
// ─────────────────────────────────────────────────────

const PESSOAS = {
  clientes: {
    rotulo: 'Cliente',
    // concordancia escrita por extenso: "Empresa atualizada", nao "atualizado"
    msgAtualizado: 'Cliente atualizado',
    msgExcluido: 'Cliente excluído',
    msgDesativado: 'Cliente desativado',
    tabela: 'clientes',
    chave: 'id_cliente',
    procDesativar: 'dbo.sp_desativar_cliente',
    aceitaMotivo: true,
    colunas: ['nome', 'email', 'telefone', 'cep', 'endereco'],
    retorno: 'id_cliente, nome, email, telefone, cep, endereco, ativo'
  },
  afiliados: {
    rotulo: 'Empresa',
    msgAtualizado: 'Empresa atualizada',
    msgExcluido: 'Empresa excluída',
    msgDesativado: 'Empresa desativada',
    tabela: 'afiliados',
    chave: 'id_afiliado',
    procDesativar: 'dbo.sp_desativar_afiliado',
    aceitaMotivo: false,
    colunas: ['empresa', 'cnpj', 'email', 'telefone', 'cidade', 'estado'],
    retorno: 'id_afiliado, empresa, cnpj, email, telefone, cidade, estado, ativo'
  }
};

function erroDoBanco(e) {
  // THROW 50020..50026 chegam com a mensagem escrita no proprio trigger
  const num = e.number || e.code;
  return {
    erro: e.message ? String(e.message).replace(/^Error:\s*/, '') : 'Erro no banco de dados.',
    codigo: num || null,
    origem: 'Azure SQL'
  };
}

function idValido(id) {
  return /^\d+$/.test(String(id));
}

function respostaIdInvalido(res) {
  return res.status(400).json({ sucesso: false, erro: 'Id inválido para o banco.' });
}

// Monta o UPDATE a partir das colunas configuradas para a entidade
async function atualizarPessoa(cfg, id, corpo) {
  const pool = require('../database/connection');
  const bcrypt = require('bcryptjs');

  const atribuicoes = cfg.colunas.map((col, i) => `${col} = $${i + 1}`).join(', ');
  // campo ausente ou vazio vira NULL, como fazia o codigo anterior
  const valores = cfg.colunas.map((col) => {
    const v = corpo[col];
    return v === undefined || v === null || v === '' ? null : v;
  });
  const posAtivo = cfg.colunas.length + 1;

  await pool.query(
    `UPDATE ${cfg.tabela} SET ${atribuicoes}, ativo = $${posAtivo} WHERE ${cfg.chave} = $${posAtivo + 1}`,
    [...valores, corpo.ativo === false ? 0 : 1, id]
  );

  if (corpo.senha && String(corpo.senha).length >= 6) {
    await pool.query(
      `UPDATE ${cfg.tabela} SET senha_hash = $1 WHERE ${cfg.chave} = $2`,
      [bcrypt.hashSync(String(corpo.senha), 10), id]
    );
  }

  const r = await pool.query(
    `SELECT ${cfg.retorno} FROM ${cfg.tabela} WHERE ${cfg.chave} = $1`, [id]
  );
  return r.rows[0];
}

for (const [caminho, cfg] of Object.entries(PESSOAS)) {
  // PUT /api/admin/<caminho>/:id -> atualiza no banco
  router.put(`/${caminho}/:id`, async (req, res) => {
    if (!idValido(req.params.id)) return respostaIdInvalido(res);
    try {
      const dado = await atualizarPessoa(cfg, req.params.id, req.body || {});
      return res.json({
        sucesso: true,
        mensagem: `${cfg.msgAtualizado} no banco.`,
        dado, origem: 'Azure SQL'
      });
    } catch (e) {
      console.warn(`[ADMIN PUT ${cfg.tabela}]`, e.message);
      return res.status(409).json({ sucesso: false, ...erroDoBanco(e) });
    }
  });

  // DELETE /api/admin/<caminho>/:id -> tenta excluir; o trigger deve barrar
  router.delete(`/${caminho}/:id`, async (req, res) => {
    if (!idValido(req.params.id)) return respostaIdInvalido(res);
    try {
      const pool = require('../database/connection');
      await pool.query(`DELETE FROM ${cfg.tabela} WHERE ${cfg.chave} = $1`, [req.params.id]);
      return res.json({ sucesso: true, mensagem: `${cfg.msgExcluido}.`, origem: 'Azure SQL' });
    } catch (e) {
      console.warn(`[ADMIN DELETE ${cfg.tabela}] bloqueado pelo banco:`, e.message);
      return res.status(409).json({ sucesso: false, ...erroDoBanco(e) });
    }
  });

  // POST /api/admin/<caminho>/:id/desativar -> procedimento do banco
  router.post(`/${caminho}/:id/desativar`, async (req, res) => {
    if (!idValido(req.params.id)) return respostaIdInvalido(res);
    try {
      const pool = require('../database/connection');
      const entradas = { [cfg.chave]: Number.parseInt(req.params.id, 10) };
      const motivo = req.body && req.body.motivo;
      if (cfg.aceitaMotivo && motivo) entradas.motivo = String(motivo);

      const r = await pool.chamarProcedimento(cfg.procDesativar, entradas);
      return res.json({
        sucesso: true,
        mensagem: `${cfg.msgDesativado} por ${cfg.procDesativar.replace('dbo.', '')}.`,
        avisos: r.avisos || [],
        origem: 'Azure SQL'
      });
    } catch (e) {
      console.warn(`[ADMIN DESATIVAR ${cfg.tabela}]`, e.message);
      return res.status(409).json({ sucesso: false, ...erroDoBanco(e) });
    }
  });
}

module.exports = router;
