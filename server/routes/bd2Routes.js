// server/routes/bd2Routes.js
// Rotas da camada BD2 (montadas em /api/bd2).
// Leituras sao publicas, como as demais rotas /consulta do Azure SQL.
// Operacoes em lote sobre afiliados exigem token de admin.

const express = require('express');
const C = require('../controllers/BD2Controller');
const { autenticar, exigirTipo } = require('../middleware/auth');

const router = express.Router();
const soAdmin = [autenticar, exigirTipo('admin')];

// Funcoes
router.get('/cacambas/disponiveis',          C.cacambasDisponiveis);   // fn_cacambas_disponiveis
router.get('/cacambas/valor-estimado',       C.valorEstimado);         // fn_calcula_valor_pedido
router.get('/afiliados/:id/faturamento',     C.faturamentoAfiliado);   // fn_faturamento_afiliado
router.get('/afiliados/:id/resumo-mensal',   C.resumoMensalAfiliado);  // fn_resumo_mensal_afiliado

// Views
router.get('/pedidos',                       C.pedidosDetalhados);     // vw_pedidos_detalhados
router.get('/afiliados/desempenho',          C.afiliadosDesempenho);   // vw_afiliados_desempenho
router.get('/faturamento-mensal',            C.faturamentoMensal);     // vw_faturamento_mensal
router.get('/clientes/sem-pedidos',          C.clientesSemPedidos);    // vw_clientes_sem_pedidos
router.get('/cacambas/acima-media',          C.cacambasAcimaMedia);    // vw_cacambas_acima_media_tipo
router.get('/cacambas/ranking',              C.rankingCacambas);       // vw_ranking_cacambas
router.get('/cacambas/situacao',             C.cacambasSituacao);      // vw_cacambas_situacao

// Auditoria gravada pelos triggers
router.get('/pedidos/:id/historico',         C.historicoPedido);       // pedidos_historico
router.get('/cacambas/:id/historico-preco',  C.historicoPrecoCacamba); // cacambas_preco_historico

// Subconsultas
router.get('/clientes/acima-media',          C.clientesAcimaDaMedia);
router.get('/afiliados/ociosos',             C.afiliadosOciosos);
router.get('/relatorios/tipo-por-cidade',    C.tipoMaisRentavelPorCidade);

// Procedures
router.post('/pedidos',                      C.criarPedido);              // sp_criar_pedido
router.patch('/pedidos/:id/status',          C.atualizarStatusPedido);    // sp_atualizar_status_pedido
router.post('/pedidos/:id/cancelar',         C.cancelarPedido);           // sp_cancelar_pedido
router.post('/afiliados/:id/reajuste', ...soAdmin, C.reajustarPrecos);    // sp_reajustar_precos_afiliado
router.post('/afiliados/:id/desativar', ...soAdmin, C.desativarAfiliado); // sp_desativar_afiliado
router.post('/rotinas/concluir-vencidos', ...soAdmin, C.concluirPedidosVencidos); // sp_concluir_pedidos_vencidos

module.exports = router;
