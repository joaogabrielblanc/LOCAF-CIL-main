// server/routes/afiliados.js
// Perfil, cobertura e relatório dos afiliados

const express  = require('express');
const router   = express.Router();
const { Afiliados, Cacambas, Pedidos } = require('../models/database');
const { autenticar, exigirTipo } = require('../middleware/auth');
const { regras, checarErros }    = require('../middleware/validacao');

router.use(autenticar);

// ─────────────────────────────────────────────────────
// GET /api/afiliados/:id
// ─────────────────────────────────────────────────────
router.get('/:id', (req, res) => {
  const { id } = req.params;
  if (req.usuario.tipo === 'afiliado' && req.usuario.id !== id) {
    return res.status(403).json({ sucesso: false, erro: 'Acesso negado.' });
  }
  const af = Afiliados.findById(id);
  if (!af) return res.status(404).json({ sucesso: false, erro: 'Afiliado não encontrado.' });
  const { senha_hash, ...dados } = af;
  res.json({ sucesso: true, afiliado: dados });
});

// ─────────────────────────────────────────────────────
// PUT /api/afiliados/:id
// Atualiza perfil da empresa
// ─────────────────────────────────────────────────────
router.put('/:id', exigirTipo('afiliado'), (req, res) => {
  if (req.usuario.id !== req.params.id) {
    return res.status(403).json({ sucesso: false, erro: 'Acesso negado.' });
  }
  const { empresa, cnpj, telefone, cidade, estado } = req.body;
  const atualizado = Afiliados.update(req.params.id, { empresa, cnpj, telefone, cidade, estado });
  if (!atualizado) return res.status(404).json({ sucesso: false, erro: 'Afiliado não encontrado.' });
  res.json({ sucesso: true, mensagem: 'Perfil atualizado.', afiliado: atualizado });
});

// ─────────────────────────────────────────────────────
// GET /api/afiliados/:id/cobertura
// Lista áreas de entrega
// ─────────────────────────────────────────────────────
router.get('/:id/cobertura', exigirTipo('afiliado'), async (req, res) => {
  if (req.usuario.id !== req.params.id) {
    return res.status(403).json({ sucesso: false, erro: 'Acesso negado.' });
  }

  // 1. Tabela coberturas no Azure SQL
  if (/^\d+$/.test(String(req.params.id))) {
    try {
      const pool = require('../database/connection');
      const r = await pool.query(
        `SELECT id_cobertura, cidade, estado, bairro, cep_inicio, cep_fim
           FROM coberturas
          WHERE id_afiliado = $1
          ORDER BY cidade, bairro`,
        [req.params.id]
      );
      return res.json({ sucesso: true, cobertura: r.rows, fonte: 'Azure SQL' });
    } catch (errDb) {
      console.warn('[COBERTURA] Erro ao consultar o banco:', errDb.message);
    }
  }

  // 2. Fallback para o mock em memoria
  const af = Afiliados.findById(req.params.id);
  if (!af) return res.status(404).json({ sucesso: false, erro: 'Afiliado não encontrado.' });
  res.json({ sucesso: true, cobertura: af.cobertura || [], fonte: 'memoria' });
});

// ─────────────────────────────────────────────────────
// POST /api/afiliados/:id/cobertura
// Adiciona uma nova região de entrega
// ─────────────────────────────────────────────────────
// Insere na tabela coberturas do Azure SQL antes de cair no mock
router.post('/:id/cobertura', exigirTipo('afiliado'), regras.cobertura, checarErros, async (req, res, next) => {
  if (req.usuario.id !== req.params.id) {
    return res.status(403).json({ sucesso: false, erro: 'Acesso negado.' });
  }
  if (!/^\d+$/.test(String(req.params.id))) return next();

  const { cidade, estado, bairro, cep_inicio, cep_fim } = req.body;
  try {
    const pool = require('../database/connection');
    await pool.query(
      `INSERT INTO coberturas (id_afiliado, cidade, estado, bairro, cep_inicio, cep_fim)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [req.params.id, cidade, String(estado).toUpperCase(), bairro || null, cep_inicio || null, cep_fim || null]
    );
    const r = await pool.query(
      `SELECT id_cobertura, cidade, estado, bairro, cep_inicio, cep_fim
         FROM coberturas WHERE id_afiliado = $1 ORDER BY cidade, bairro`,
      [req.params.id]
    );
    return res.status(201).json({
      sucesso: true, mensagem: 'Região gravada no banco.',
      cobertura: r.rows, fonte: 'Azure SQL'
    });
  } catch (errDb) {
    console.warn('[COBERTURA POST] Erro no banco:', errDb.message);
    return res.status(500).json({ sucesso: false, erro: 'Erro ao gravar a região no banco.' });
  }
});

router.post('/:id/cobertura', exigirTipo('afiliado'), regras.cobertura, checarErros, (req, res) => {
  if (req.usuario.id !== req.params.id) {
    return res.status(403).json({ sucesso: false, erro: 'Acesso negado.' });
  }
  const af = Afiliados.findById(req.params.id);
  if (!af) return res.status(404).json({ sucesso: false, erro: 'Afiliado não encontrado.' });

  const { cidade, estado, bairro, cep_inicio, cep_fim } = req.body;
  const novaRegiao = { cidade, estado: estado.toUpperCase(), bairro: bairro || '', cep_inicio: cep_inicio || '', cep_fim: cep_fim || '' };

  const cobertura = [...(af.cobertura || []), novaRegiao];
  Afiliados.update(req.params.id, { cobertura });

  res.status(201).json({ sucesso: true, mensagem: 'Região adicionada.', cobertura });
});


// ─────────────────────────────────────────────────────
// DELETE /api/afiliados/:id/cobertura/:idx
// Remove região pelo índice
// ─────────────────────────────────────────────────────
router.delete('/:id/cobertura/:idx', exigirTipo('afiliado'), async (req, res) => {
  if (req.usuario.id !== req.params.id) {
    return res.status(403).json({ sucesso: false, erro: 'Acesso negado.' });
  }

  // No banco o parametro e o id_cobertura, nao o indice da lista
  if (/^\d+$/.test(String(req.params.id)) && /^\d+$/.test(String(req.params.idx))) {
    try {
      const pool = require('../database/connection');
      const dono = await pool.query(
        'SELECT id_afiliado FROM coberturas WHERE id_cobertura = $1', [req.params.idx]
      );
      if (dono.rows.length > 0) {
        if (String(dono.rows[0].id_afiliado) !== String(req.params.id)) {
          return res.status(403).json({ sucesso: false, erro: 'Esta região não é sua.' });
        }
        await pool.query('DELETE FROM coberturas WHERE id_cobertura = $1', [req.params.idx]);
        const r = await pool.query(
          `SELECT id_cobertura, cidade, estado, bairro, cep_inicio, cep_fim
             FROM coberturas WHERE id_afiliado = $1 ORDER BY cidade, bairro`,
          [req.params.id]
        );
        return res.json({
          sucesso: true, mensagem: 'Região removida do banco.',
          cobertura: r.rows, fonte: 'Azure SQL'
        });
      }
    } catch (errDb) {
      console.warn('[COBERTURA DELETE] Erro no banco:', errDb.message);
    }
  }

  const af = Afiliados.findById(req.params.id);
  if (!af) return res.status(404).json({ sucesso: false, erro: 'Afiliado não encontrado.' });

  const cobertura = [...(af.cobertura || [])];
  const idx = Number.parseInt(req.params.idx, 10);
  if (idx < 0 || idx >= cobertura.length) {
    return res.status(400).json({ sucesso: false, erro: 'Índice inválido.' });
  }
  cobertura.splice(idx, 1);
  Afiliados.update(req.params.id, { cobertura });

  res.json({ sucesso: true, mensagem: 'Região removida.', cobertura });
});

// ─────────────────────────────────────────────────────
// GET /api/afiliados/:id/cacambas
// Lista caçambas do afiliado
// ─────────────────────────────────────────────────────
router.get('/:id/cacambas', exigirTipo('afiliado'), async (req, res) => {
  if (req.usuario.id !== req.params.id) {
    return res.status(403).json({ sucesso: false, erro: 'Acesso negado.' });
  }

  // 1. Tabela cacambas no Azure SQL
  if (/^\d+$/.test(String(req.params.id))) {
    try {
      const pool = require('../database/connection');
      const r = await pool.query(
        `SELECT id_cacamba, id_afiliado, nome, tipo, capacidade, dimensoes,
                peso_max, preco, disponivel, criado_em
           FROM cacambas
          WHERE id_afiliado = $1
          ORDER BY id_cacamba DESC`,
        [req.params.id]
      );
      return res.json({ sucesso: true, total: r.rows.length, cacambas: r.rows, fonte: 'Azure SQL' });
    } catch (errDb) {
      console.warn('[CACAMBAS AFILIADO] Erro ao consultar o banco:', errDb.message);
    }
  }

  // 2. Fallback para o mock em memoria
  const cacambas = Cacambas.findAll({ afiliadoId: req.params.id });
  res.json({ sucesso: true, total: cacambas.length, cacambas, fonte: 'memoria' });
});

// ─────────────────────────────────────────────────────
// DELETE /api/afiliados/:id
// Exclui conta do afiliado
// ─────────────────────────────────────────────────────
router.delete('/:id', exigirTipo('afiliado'), (req, res) => {
  if (req.usuario.id !== req.params.id) {
    return res.status(403).json({ sucesso: false, erro: 'Acesso negado.' });
  }
  const ok = Afiliados.delete(req.params.id);
  if (!ok) return res.status(404).json({ sucesso: false, erro: 'Afiliado não encontrado.' });
  res.json({ sucesso: true, mensagem: 'Conta excluída com sucesso.' });
});

module.exports = router;
