// server/repositories/BD2Repository.js
// Camada BD2: o backend usa os objetos criados em database/locafacil_postgres.sql
//   . FUNCOES    fn_cacambas_disponiveis, fn_calcula_valor_pedido,
//                fn_faturamento_afiliado, fn_resumo_mensal_afiliado
//   . VIEWS      vw_pedidos_detalhados, vw_afiliados_desempenho, vw_faturamento_mensal,
//                vw_clientes_sem_pedidos, vw_cacambas_acima_media_tipo,
//                vw_ranking_cacambas, vw_cacambas_situacao
//   . PROCEDURES sp_criar_pedido, sp_atualizar_status_pedido, sp_cancelar_pedido,
//                sp_reajustar_precos_afiliado, sp_desativar_afiliado,
//                sp_concluir_pedidos_vencidos
//   . TRIGGERS   disparam sozinhos nos INSERT/UPDATE/DELETE de pedidos e cacambas;
//                o historico que eles gravam e lido aqui (pedidos_historico,
//                cacambas_preco_historico)
// Mais algumas consultas com subconsultas escritas direto no backend.

const pool = require('../database/connection');
const { sql } = pool;

// As procedures do SQL Server devolvem mensagens por PRINT e valores por
// parametro OUTPUT. pool.chamarProcedimento entrega os dois:
//   { saida: { ... }, rows: [...], avisos: ['...'] }

class BD2Repository {

  // ------------------------------------------------------------
  // FUNCOES
  // ------------------------------------------------------------

  static async cacambasDisponiveis({ cep, data, dataFim, tipo }) {
    const { rows } = await pool.query(
      `SELECT * FROM dbo.fn_cacambas_disponiveis($1, CAST($2 AS DATE), CAST($3 AS DATE), $4)
        ORDER BY valor_estimado, empresa`,
      [cep, data, dataFim || null, tipo || null]
    );
    return rows;
  }

  static async valorEstimado(idCacamba, data, dataFim) {
    const { rows } = await pool.query(
      `SELECT dbo.fn_calcula_valor_pedido($1, CAST($2 AS DATE), CAST($3 AS DATE)) AS valor,
              DATEDIFF(DAY, CAST($2 AS DATE),
                       COALESCE(CAST($3 AS DATE), CAST($2 AS DATE))) + 1        AS dias`,
      [idCacamba, data, dataFim || null]
    );
    return rows[0];
  }

  static async faturamentoAfiliado(idAfiliado, inicio, fim) {
    const { rows } = await pool.query(
      `SELECT a.id_afiliado, a.empresa,
              dbo.fn_faturamento_afiliado(a.id_afiliado, CAST($2 AS DATE), CAST($3 AS DATE)) AS faturamento
         FROM afiliados a
        WHERE a.id_afiliado = $1`,
      [idAfiliado, inicio || null, fim || null]
    );
    return rows[0] || null;
  }

  static async resumoMensalAfiliado(idAfiliado, ano) {
    const { rows } = await pool.query(
      `SELECT * FROM dbo.fn_resumo_mensal_afiliado($1, $2) ORDER BY mes`,
      [idAfiliado, ano || null]
    );
    return rows;
  }

  // ------------------------------------------------------------
  // VIEWS
  // ------------------------------------------------------------

  static async pedidosDetalhados({ status, idCliente, idAfiliado, emAtraso, page, limit }) {
    const where = [];
    const params = [];
    if (status)     { params.push(status);     where.push(`status = $${params.length}`); }
    if (idCliente)  { params.push(idCliente);  where.push(`id_cliente = $${params.length}`); }
    if (idAfiliado) { params.push(idAfiliado); where.push(`id_afiliado = $${params.length}`); }
    if (emAtraso !== undefined) { params.push(emAtraso); where.push(`em_atraso = $${params.length}`); }

    params.push(limit, (page - 1) * limit);
    const { rows } = await pool.query(
      `SELECT *, COUNT(*) OVER () AS total_registros
         FROM vw_pedidos_detalhados
        ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
        ORDER BY data_inicio DESC, id_pedido DESC
        OFFSET $${params.length} ROWS FETCH NEXT $${params.length - 1} ROWS ONLY`,
      params
    );
    return rows;
  }

  static async afiliadosDesempenho() {
    const { rows } = await pool.query(
      `SELECT * FROM vw_afiliados_desempenho ORDER BY faturamento DESC, id_afiliado`
    );
    return rows;
  }

  static async faturamentoMensal(idAfiliado) {
    const { rows } = await pool.query(
      `SELECT * FROM vw_faturamento_mensal
        WHERE ($1 IS NULL OR id_afiliado = $1)
        ORDER BY mes DESC, empresa`,
      [idAfiliado || null]
    );
    return rows;
  }

  static async clientesSemPedidos() {
    const { rows } = await pool.query(`SELECT * FROM vw_clientes_sem_pedidos ORDER BY nome`);
    return rows;
  }

  static async cacambasAcimaMediaTipo() {
    const { rows } = await pool.query(
      `SELECT * FROM vw_cacambas_acima_media_tipo ORDER BY tipo, diferenca DESC`
    );
    return rows;
  }

  static async rankingCacambas(tipo) {
    const { rows } = await pool.query(
      `SELECT * FROM vw_ranking_cacambas
        WHERE ($1 IS NULL OR tipo = $1)
        ORDER BY posicao_geral, id_cacamba`,
      [tipo || null]
    );
    return rows;
  }

  static async cacambasSituacao(idAfiliado) {
    const { rows } = await pool.query(
      `SELECT s.*
         FROM vw_cacambas_situacao s
         JOIN cacambas c ON c.id_cacamba = s.id_cacamba
        WHERE ($1 IS NULL OR c.id_afiliado = $1)
        ORDER BY s.id_cacamba`,
      [idAfiliado || null]
    );
    return rows;
  }

  // ------------------------------------------------------------
  // AUDITORIA (linhas gravadas pelos triggers)
  // ------------------------------------------------------------

  static async historicoPedido(idPedido) {
    const { rows } = await pool.query(
      `SELECT * FROM pedidos_historico WHERE id_pedido = $1 ORDER BY id_historico`,
      [idPedido]
    );
    return rows;
  }

  static async historicoPrecoCacamba(idCacamba) {
    const { rows } = await pool.query(
      `SELECT h.*, c.nome AS cacamba
         FROM cacambas_preco_historico h
         JOIN cacambas c ON c.id_cacamba = h.id_cacamba
        WHERE h.id_cacamba = $1
        ORDER BY h.id_preco`,
      [idCacamba]
    );
    return rows;
  }

  // ------------------------------------------------------------
  // CONSULTAS COM SUBCONSULTAS
  // ------------------------------------------------------------

  // Clientes que gastaram acima da media de gasto dos clientes (subconsulta + CTE)
  static async clientesAcimaDaMedia() {
    const { rows } = await pool.query(`
      WITH gasto AS (
          SELECT p.id_cliente, SUM(p.valor) AS total_gasto, COUNT(*) AS pedidos
            FROM pedidos p
           WHERE p.status IN ('entregue', 'concluido')
           GROUP BY p.id_cliente
      )
      SELECT cl.id_cliente, cl.nome, cl.email, g.pedidos, g.total_gasto,
             (SELECT CAST(AVG(total_gasto) AS NUMERIC(10,2)) FROM gasto) AS media_geral
        FROM gasto g
        JOIN clientes cl ON cl.id_cliente = g.id_cliente
       WHERE g.total_gasto > (SELECT AVG(total_gasto) FROM gasto)
       ORDER BY g.total_gasto DESC`);
    return rows;
  }

  // Afiliados sem nenhum pedido em andamento (NOT EXISTS) e a ultima locacao de cada um
  static async afiliadosOciosos() {
    const { rows } = await pool.query(`
      SELECT a.id_afiliado, a.empresa, a.cidade,
             (SELECT COUNT(*) FROM cacambas c
               WHERE c.id_afiliado = a.id_afiliado AND c.disponivel = 1) AS cacambas_em_operacao,
             (SELECT MAX(p.data) FROM pedidos p
               WHERE p.id_afiliado = a.id_afiliado)                  AS ultima_locacao
        FROM afiliados a
       WHERE a.ativo = 1
         AND NOT EXISTS (SELECT 1 FROM pedidos p
                          WHERE p.id_afiliado = a.id_afiliado
                            AND p.status IN ('pendente', 'a-caminho', 'entregue'))
       ORDER BY CASE WHEN (SELECT MAX(p.data) FROM pedidos p
                          WHERE p.id_afiliado = a.id_afiliado) IS NULL
                     THEN 0 ELSE 1 END,
                ultima_locacao, a.empresa`);
    return rows;
  }

  // Tipo de cacamba mais rentavel por cidade (subconsulta correlacionada no HAVING)
  static async tipoMaisRentavelPorCidade() {
    const { rows } = await pool.query(`
      SELECT a.cidade, c.tipo, SUM(p.valor) AS receita, COUNT(*) AS pedidos
        FROM pedidos p
        JOIN cacambas  c ON c.id_cacamba  = p.id_cacamba
        JOIN afiliados a ON a.id_afiliado = p.id_afiliado
       WHERE p.status IN ('entregue', 'concluido')
       GROUP BY a.cidade, c.tipo
      HAVING SUM(p.valor) >= ALL (
             SELECT SUM(p2.valor)
               FROM pedidos p2
               JOIN cacambas  c2 ON c2.id_cacamba  = p2.id_cacamba
               JOIN afiliados a2 ON a2.id_afiliado = p2.id_afiliado
              WHERE p2.status IN ('entregue', 'concluido')
                AND a2.cidade = a.cidade
              GROUP BY c2.tipo)
       ORDER BY a.cidade`);
    return rows;
  }

  // ------------------------------------------------------------
  // PROCEDURES
  // ------------------------------------------------------------

  static async criarPedido({ idCliente, idCacamba, data, dataFim, endereco }) {
    const r = await pool.chamarProcedimento('dbo.sp_criar_pedido', {
      id_cliente: idCliente,
      id_cacamba: idCacamba,
      data,
      data_fim: dataFim || null,
      endereco: endereco || null
    }, { id_pedido: sql.BigInt });
    const pedido = await pool.query(
      `SELECT * FROM vw_pedidos_detalhados WHERE id_pedido = $1`, [r.saida.id_pedido]
    );
    return { pedido: pedido.rows[0], avisos: r.avisos };
  }

  static async atualizarStatusPedido(idPedido, novoStatus, observacao) {
    const r = await pool.chamarProcedimento('dbo.sp_atualizar_status_pedido', {
      id_pedido: idPedido,
      novo_status: novoStatus,
      observacao: observacao || null
    });
    const pedido = await pool.query(
      `SELECT * FROM vw_pedidos_detalhados WHERE id_pedido = $1`, [idPedido]
    );
    return { pedido: pedido.rows[0], avisos: r.avisos };
  }

  static async cancelarPedido(idPedido, motivo) {
    const r = await pool.chamarProcedimento('dbo.sp_cancelar_pedido', {
      id_pedido: idPedido,
      motivo: motivo || null
    });
    const pedido = await pool.query(
      `SELECT * FROM vw_pedidos_detalhados WHERE id_pedido = $1`, [idPedido]
    );
    return { pedido: pedido.rows[0], avisos: r.avisos };
  }

  static async reajustarPrecos(idAfiliado, percentual, tipo) {
    const r = await pool.chamarProcedimento('dbo.sp_reajustar_precos_afiliado', {
      id_afiliado: idAfiliado,
      percentual,
      tipo: tipo || null
    }, { afetadas: sql.Int });
    return { afetadas: r.saida.afetadas, avisos: r.avisos };
  }

  static async desativarAfiliado(idAfiliado) {
    const r = await pool.chamarProcedimento('dbo.sp_desativar_afiliado', { id_afiliado: idAfiliado });
    return { avisos: r.avisos };
  }

  static async concluirPedidosVencidos(diasTolerancia) {
    const r = await pool.chamarProcedimento('dbo.sp_concluir_pedidos_vencidos', {
      dias_tolerancia: diasTolerancia || 0
    }, { total: sql.Int });
    return { concluidos: r.saida.total, avisos: r.avisos };
  }
}

module.exports = BD2Repository;
