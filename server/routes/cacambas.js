// server/routes/cacambas.js
// CRUD de caçambas + busca pública por localidade

const express  = require('express');
const router = express.Router();

// ─────────────────────────────────────────────────────
// Confere no Azure SQL se a cacamba existe e pertence ao afiliado logado.
// Devolve { pool } quando pode seguir, { erro } quando nao, e null quando
// os ids nao sao numericos (usuario ainda em modo localStorage).
// ─────────────────────────────────────────────────────
async function conferirDonoNoBanco(idCacamba, idUsuario) {
  if (!/^\d+$/.test(String(idCacamba)) || !/^\d+$/.test(String(idUsuario))) {
    return null;
  }
  const pool = require('../database/connection');
  const dono = await pool.query(
    'SELECT id_afiliado, disponivel FROM cacambas WHERE id_cacamba = $1', [idCacamba]
  );
  if (dono.rows.length === 0) {
    return { erro: { status: 404, corpo: { sucesso: false, erro: 'Caçamba não encontrada.' } } };
  }
  if (String(dono.rows[0].id_afiliado) !== String(idUsuario)) {
    return { erro: { status: 403, corpo: { sucesso: false, erro: 'Você não é o dono desta caçamba.' } } };
  }
  return { pool, cacamba: dono.rows[0] };
}

const { Cacambas, Afiliados } = require('../models/database');
const { autenticar, exigirTipo } = require('../middleware/auth');
const { regras, checarErros }    = require('../middleware/validacao');

// ─────────────────────────────────────────────────────
// GET /api/cacambas
// Lista caçambas disponíveis (pública)
// Query: ?cidade=&estado=&cep=&tipo=
// ─────────────────────────────────────────────────────
router.get('/', (req, res) => {
  const { cidade, estado, cep, tipo } = req.query;

  let lista;
  if (cidade || cep) {
    const cepNum = cep ? Number.parseInt(cep.replace(/\D/g, ''), 10) : 0;
    lista = Cacambas.buscarPorLocalidade(cidade || '', estado || '', cepNum);
  } else {
    lista = Cacambas.findAll({ disponivel: true });
  }

  if (tipo) lista = lista.filter(c => c.tipo === tipo);

  // Enriquecer com nome da empresa
  const afiliados = {};
  Afiliados.findAll().forEach(a => (afiliados[a.id] = a));
  const enriquecido = lista.map(c => ({
    ...c,
    empresa: afiliados[c.afiliadoId]?.empresa || '',
    cidadeEmpresa: afiliados[c.afiliadoId]?.cidade || '',
    estadoEmpresa: afiliados[c.afiliadoId]?.estado || ''
  }));

  res.json({ sucesso: true, total: enriquecido.length, cacambas: enriquecido });
});

// ─────────────────────────────────────────────────────
// GET /api/cacambas/:id
// Busca caçamba por ID (pública)
// ─────────────────────────────────────────────────────
router.get('/:id', (req, res) => {
  const cacamba = Cacambas.findById(req.params.id);
  if (!cacamba) return res.status(404).json({ sucesso: false, erro: 'Caçamba não encontrada.' });
  res.json({ sucesso: true, cacamba });
});

// ─────────────────────────────────────────────────────
// POST /api/cacambas
// Cria nova caçamba (afiliado autenticado)
// ─────────────────────────────────────────────────────
router.post('/', autenticar, exigirTipo('afiliado'), regras.cacamba, checarErros, (req, res) => {
  const { nome, tipo, capacidade, dimensoes, peso_max, preco, descricao, imagem, disponivel } = req.body;

  const nova = Cacambas.create({
    afiliadoId: req.usuario.id,
    nome, tipo, capacidade, dimensoes, peso_max,
    preco: Number.parseFloat(preco),
    descricao: descricao || '',
    imagem: imagem || null,
    disponivel: disponivel !== false
  });

  res.status(201).json({ sucesso: true, mensagem: 'Caçamba cadastrada.', cacamba: nova });
});

// ─────────────────────────────────────────────────────
// PUT /api/cacambas/:id
// Atualiza caçamba (somente o afiliado dono)
// ─────────────────────────────────────────────────────
router.put('/:id', autenticar, exigirTipo('afiliado'), regras.cacamba, checarErros, async (req, res) => {
  const idCacamba = req.params.id;

  // 1. Azure SQL
  if (/^\d+$/.test(String(idCacamba)) && /^\d+$/.test(String(req.usuario.id))) {
    try {
      const pool = require('../database/connection');
      const dono = await pool.query(
        'SELECT id_afiliado FROM cacambas WHERE id_cacamba = $1', [idCacamba]
      );
      if (dono.rows.length === 0) {
        return res.status(404).json({ sucesso: false, erro: 'Caçamba não encontrada.' });
      }
      if (String(dono.rows[0].id_afiliado) !== String(req.usuario.id)) {
        return res.status(403).json({ sucesso: false, erro: 'Você não é o dono desta caçamba.' });
      }

      const b = req.body || {};
      // O trigger de preco grava em cacambas_preco_historico quando o preco muda
      await pool.query(
        `UPDATE cacambas
            SET nome = $1, tipo = $2, capacidade = $3, dimensoes = $4,
                peso_max = $5, preco = $6, disponivel = $7
          WHERE id_cacamba = $8`,
        [b.nome, b.tipo, b.capacidade || null, b.dimensoes || null,
         b.peso_max || null, Number.parseFloat(b.preco),
         (b.disponivel === true || b.disponivel === 'true' || b.disponivel === 1) ? 1 : 0,
         idCacamba]
      );
      const r = await pool.query(
        `SELECT id_cacamba, id_afiliado, nome, tipo, capacidade, dimensoes,
                peso_max, preco, disponivel FROM cacambas WHERE id_cacamba = $1`, [idCacamba]
      );
      return res.json({ sucesso: true, mensagem: 'Caçamba atualizada no banco.', cacamba: r.rows[0], fonte: 'Azure SQL' });
    } catch (errDb) {
      console.warn('[CACAMBA PUT] Erro no banco:', errDb.message);
      return res.status(500).json({ sucesso: false, erro: 'Erro ao atualizar a caçamba no banco.' });
    }
  }

  // 2. Fallback mock
  const cacamba = Cacambas.findById(idCacamba);
  if (!cacamba) return res.status(404).json({ sucesso: false, erro: 'Caçamba não encontrada.' });
  if (cacamba.afiliadoId !== req.usuario.id) {
    return res.status(403).json({ sucesso: false, erro: 'Você não é o dono desta caçamba.' });
  }
  const { nome, tipo, capacidade, dimensoes, peso_max, preco, descricao, imagem, disponivel } = req.body;
  const atualizada = Cacambas.update(req.params.id, {
    nome, tipo, capacidade, dimensoes, peso_max,
    preco: Number.parseFloat(preco), descricao, imagem,
    disponivel: Boolean(disponivel)
  });
  res.json({ sucesso: true, mensagem: 'Caçamba atualizada.', cacamba: atualizada });
});

// ─────────────────────────────────────────────────────
// PATCH /api/cacambas/:id/disponibilidade
// Ativar / pausar disponibilidade
// ─────────────────────────────────────────────────────
router.patch('/:id/disponibilidade', autenticar, exigirTipo('afiliado'), async (req, res) => {
  const idCacamba = req.params.id;

  // 1. Azure SQL
  try {
    const checagem = await conferirDonoNoBanco(idCacamba, req.usuario.id);
    if (checagem) {
      if (checagem.erro) return res.status(checagem.erro.status).json(checagem.erro.corpo);
      const { pool } = checagem;

      // Se o corpo trouxer "disponivel", usa esse valor; senao inverte o atual
      const atual = checagem.cacamba.disponivel === true || checagem.cacamba.disponivel === 1;
      const novo  = req.body && req.body.disponivel !== undefined
        ? (req.body.disponivel === true || req.body.disponivel === 'true' || req.body.disponivel === 1)
        : !atual;

      await pool.query('UPDATE cacambas SET disponivel = $1 WHERE id_cacamba = $2', [novo ? 1 : 0, idCacamba]);
      const r = await pool.query(
        `SELECT id_cacamba, id_afiliado, nome, tipo, capacidade, dimensoes,
                peso_max, preco, disponivel FROM cacambas WHERE id_cacamba = $1`, [idCacamba]
      );
      return res.json({
        sucesso: true,
        mensagem: `Caçamba ${novo ? 'ativada' : 'pausada'} no banco.`,
        cacamba: r.rows[0], fonte: 'Azure SQL'
      });
    }
  } catch (errDb) {
    console.warn('[CACAMBA DISPONIBILIDADE] Erro no banco:', errDb.message);
    return res.status(500).json({ sucesso: false, erro: 'Erro ao atualizar a caçamba no banco.' });
  }

  // 2. Fallback mock
  const cacamba = Cacambas.findById(idCacamba);
  if (!cacamba) return res.status(404).json({ sucesso: false, erro: 'Caçamba não encontrada.' });
  if (cacamba.afiliadoId !== req.usuario.id) {
    return res.status(403).json({ sucesso: false, erro: 'Acesso negado.' });
  }
  const atualizada = Cacambas.update(idCacamba, { disponivel: !cacamba.disponivel });
  res.json({ sucesso: true, mensagem: `Caçamba ${atualizada.disponivel ? 'ativada' : 'pausada'}.`, cacamba: atualizada });
});

// ─────────────────────────────────────────────────────
// DELETE /api/cacambas/:id
// Remove caçamba (somente o dono)
// ─────────────────────────────────────────────────────
router.delete('/:id', autenticar, exigirTipo('afiliado'), async (req, res) => {
  const idCacamba = req.params.id;

  // 1. Azure SQL
  try {
    const checagem = await conferirDonoNoBanco(idCacamba, req.usuario.id);
    if (checagem) {
      if (checagem.erro) return res.status(checagem.erro.status).json(checagem.erro.corpo);
      const { pool } = checagem;

      // A FK de pedidos usa NO ACTION: nao deixa apagar caçamba com historico
      const comPedidos = await pool.query(
        'SELECT COUNT(*) AS total FROM pedidos WHERE id_cacamba = $1', [idCacamba]
      );
      const total = Number.parseInt(comPedidos.rows[0] ? comPedidos.rows[0].total : 0, 10);
      if (total > 0) {
        return res.status(409).json({
          sucesso: false,
          erro: `Esta caçamba tem ${total} pedido(s) no histórico e não pode ser excluída. Pause a caçamba em vez de removê-la.`
        });
      }

      await pool.query('DELETE FROM cacambas WHERE id_cacamba = $1', [idCacamba]);
      return res.json({ sucesso: true, mensagem: 'Caçamba removida do banco.', fonte: 'Azure SQL' });
    }
  } catch (errDb) {
    console.warn('[CACAMBA DELETE] Erro no banco:', errDb.message);
    return res.status(500).json({ sucesso: false, erro: 'Erro ao remover a caçamba no banco.' });
  }

  // 2. Fallback mock
  const cacamba = Cacambas.findById(idCacamba);
  if (!cacamba) return res.status(404).json({ sucesso: false, erro: 'Caçamba não encontrada.' });
  if (cacamba.afiliadoId !== req.usuario.id) {
    return res.status(403).json({ sucesso: false, erro: 'Acesso negado.' });
  }
  Cacambas.delete(idCacamba);
  res.json({ sucesso: true, mensagem: 'Caçamba removida.' });
});

module.exports = router;
