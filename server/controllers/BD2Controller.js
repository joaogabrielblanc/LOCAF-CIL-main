// server/controllers/BD2Controller.js
// Endpoints da camada BD2 (funcoes, views, procedures e triggers do Azure SQL).
// As regras de negocio ficam no banco: quando uma procedure ou trigger faz
// THROW 500xx, a mensagem e o numero do erro voltam para o cliente.

const BD2Repository = require('../repositories/BD2Repository');

// numero do THROW no SQL Server -> status HTTP
const STATUS_POR_CODIGO = {
  50001: 404, // cacamba nao existe
  50012: 404, // pedido nao encontrado
  50016: 404, // afiliado nao encontrado
  50020: 404, // cliente nao existe
  50002: 400, // data invalida
  50003: 400, // periodo invalido
  50004: 409, // cacamba indisponivel
  50005: 409, // conflito de agenda
  50006: 409, // cliente inativo
  50007: 409, // afiliado inativo
  50010: 409, // regra na criacao do pedido
  50011: 409, // regra na criacao do pedido
  50013: 409, // transicao de status invalida
  50014: 409, // pedido ja fechado
  50015: 409, // pedido ja cancelado
  50017: 409, // afiliado com pedidos em andamento
  50018: 409, // reajuste invalido
  50019: 409, // pedido nao pode ser apagado
  50021: 409, // ja desativado
  50022: 409, // cliente com pedidos em andamento
  50023: 409, // exclusao de cliente com pedidos
  50024: 409, // exclusao de cliente bloqueada pelo trigger
  50025: 409, // exclusao de afiliado com pedidos
  50026: 409  // exclusao de afiliado bloqueada pelo trigger
};

// Erros nativos do SQL Server que vale traduzir para o usuario
const ERROS_DO_SQL_SERVER = {
  547:  'Operacao viola uma regra da tabela (chave estrangeira ou CHECK).',
  2627: 'Registro duplicado (chave ja existe).',
  2601: 'Registro duplicado (indice unico).',
  515:  'Faltou preencher um campo obrigatorio.',
  245:  'Formato de dado invalido.',
  241:  'Data invalida.',
  8114: 'Tipo de dado invalido para a coluna.'
};

function responderErroBanco(res, err, contexto) {
  // O driver mssql devolve o numero do THROW em err.number. Quando o erro
  // nasce dentro de outro comando, ele aparece em err.precedingErrors.
  const numeros = [err.number, ...(err.precedingErrors || []).map((e) => e.number)]
    .filter((n) => typeof n === 'number');
  const codigoRegra = numeros.find((n) => n >= 50000 && n <= 59999);

  // THROW das procedures e triggers: a mensagem ja vem pronta do banco
  if (codigoRegra) {
    const origemErro = (err.precedingErrors || []).find((e) => e.number === codigoRegra) || err;
    const objeto = origemErro.procName || err.procName || '';
    let origem = 'banco';
    if (/^tg_/.test(objeto)) origem = 'trigger';
    else if (objeto) origem = 'procedure';
    return res.status(STATUS_POR_CODIGO[codigoRegra] || 409).json({
      sucesso: false,
      erro: origemErro.message || err.message,
      codigo: codigoRegra,
      origem,
      objeto: objeto || undefined
    });
  }

  // Erros nativos do SQL Server
  const nativo = numeros.find((n) => ERROS_DO_SQL_SERVER[n]);
  if (nativo) {
    return res.status(400).json({
      sucesso: false,
      erro: ERROS_DO_SQL_SERVER[nativo],
      detalhe: err.message,
      codigo: nativo
    });
  }

  console.error(`[ERRO BD2 ${contexto}]`, err);
  return res.status(500).json({ sucesso: false, erro: `Erro no banco ao ${contexto}.` });
}

// Envolve um handler: lista -> { total, dados }, objeto -> { dado }
function rota(contexto, fn) {
  return async (req, res) => {
    try {
      const resultado = await fn(req, res);
      if (res.headersSent) return;
      if (Array.isArray(resultado)) {
        return res.json({ sucesso: true, total: resultado.length, dados: resultado });
      }
      return res.json({ sucesso: true, ...resultado });
    } catch (err) {
      return responderErroBanco(res, err, contexto);
    }
  };
}

const id = (v) => {
  const n = Number.parseInt(v, 10);
  return Number.isInteger(n) && n > 0 ? n : null;
};

function exigir(res, condicao, mensagem) {
  if (!condicao) res.status(400).json({ sucesso: false, erro: mensagem });
  return condicao;
}

const BD2Controller = {

  // ---------------- FUNCOES ----------------

  cacambasDisponiveis: rota('buscar cacambas disponiveis', async (req, res) => {
    const { cep, data, data_fim, tipo } = req.query;
    if (!exigir(res, cep && data, 'Informe cep e data (ex.: ?cep=27310-000&data=2026-12-01&data_fim=2026-12-05).')) return;
    return BD2Repository.cacambasDisponiveis({ cep, data, dataFim: data_fim, tipo });
  }),

  valorEstimado: rota('calcular valor', async (req, res) => {
    const idCacamba = id(req.query.id_cacamba);
    const { data, data_fim } = req.query;
    if (!exigir(res, idCacamba && data, 'Informe id_cacamba e data.')) return;
    const r = await BD2Repository.valorEstimado(idCacamba, data, data_fim);
    if (r.valor === null) {
      return res.status(404).json({ sucesso: false, erro: `Cacamba ${idCacamba} nao existe.` });
    }
    return { dado: { id_cacamba: idCacamba, ...r } };
  }),

  faturamentoAfiliado: rota('calcular faturamento', async (req, res) => {
    const r = await BD2Repository.faturamentoAfiliado(id(req.params.id), req.query.inicio, req.query.fim);
    if (!r) return res.status(404).json({ sucesso: false, erro: 'Afiliado nao encontrado.' });
    return { dado: { ...r, inicio: req.query.inicio || null, fim: req.query.fim || null } };
  }),

  resumoMensalAfiliado: rota('gerar resumo mensal', async (req) =>
    BD2Repository.resumoMensalAfiliado(id(req.params.id), id(req.query.ano))),

  // ---------------- VIEWS ----------------

  pedidosDetalhados: rota('listar pedidos detalhados', async (req) => {
    const page = id(req.query.page) || 1;
    const limit = Math.min(id(req.query.limit) || 20, 100);
    const emAtraso = req.query.em_atraso === undefined ? undefined : req.query.em_atraso === 'true';
    const linhas = await BD2Repository.pedidosDetalhados({
      status: req.query.status && req.query.status !== 'todos' ? req.query.status : null,
      idCliente: id(req.query.id_cliente),
      idAfiliado: id(req.query.id_afiliado),
      emAtraso, page, limit
    });
    const total = linhas.length ? Number.parseInt(linhas[0].total_registros, 10) : 0;
    return {
      pagina: page, limite: limit, total, totalPaginas: Math.ceil(total / limit),
      dados: linhas.map(({ total_registros, ...l }) => l)
    };
  }),

  afiliadosDesempenho: rota('listar desempenho', () => BD2Repository.afiliadosDesempenho()),
  faturamentoMensal:   rota('listar faturamento mensal', (req) => BD2Repository.faturamentoMensal(id(req.query.id_afiliado))),
  clientesSemPedidos:  rota('listar clientes sem pedidos', () => BD2Repository.clientesSemPedidos()),
  cacambasAcimaMedia:  rota('listar cacambas acima da media', () => BD2Repository.cacambasAcimaMediaTipo()),
  rankingCacambas:     rota('gerar ranking', (req) => BD2Repository.rankingCacambas(req.query.tipo)),
  cacambasSituacao:    rota('listar situacao das cacambas', (req) => BD2Repository.cacambasSituacao(id(req.query.id_afiliado))),

  // ---------------- AUDITORIA ----------------

  historicoPedido:       rota('ler historico', (req) => BD2Repository.historicoPedido(id(req.params.id))),
  historicoPrecoCacamba: rota('ler historico de precos', (req) => BD2Repository.historicoPrecoCacamba(id(req.params.id))),

  // ---------------- SUBCONSULTAS ----------------

  clientesAcimaDaMedia:      rota('listar clientes acima da media', () => BD2Repository.clientesAcimaDaMedia()),
  afiliadosOciosos:          rota('listar afiliados ociosos', () => BD2Repository.afiliadosOciosos()),
  tipoMaisRentavelPorCidade: rota('listar tipo mais rentavel', () => BD2Repository.tipoMaisRentavelPorCidade()),

  // ---------------- PROCEDURES ----------------

  criarPedido: rota('criar pedido', async (req, res) => {
    const b = req.body || {};
    const idCliente = id(b.id_cliente);
    const idCacamba = id(b.id_cacamba);
    if (!exigir(res, idCliente && idCacamba && b.data, 'Informe id_cliente, id_cacamba e data.')) return;
    const r = await BD2Repository.criarPedido({
      idCliente, idCacamba, data: b.data, dataFim: b.data_fim, endereco: b.endereco
    });
    res.status(201);
    return { mensagem: `Pedido ${r.pedido.id_pedido} criado via sp_criar_pedido.`, dado: r.pedido, avisos: r.avisos };
  }),

  atualizarStatusPedido: rota('atualizar status', async (req, res) => {
    const { status, observacao } = req.body || {};
    if (!exigir(res, status, 'Informe o novo status.')) return;
    const r = await BD2Repository.atualizarStatusPedido(id(req.params.id), status, observacao);
    return { dado: r.pedido, avisos: r.avisos };
  }),

  cancelarPedido: rota('cancelar pedido', async (req) => {
    const r = await BD2Repository.cancelarPedido(id(req.params.id), (req.body || {}).motivo);
    return { dado: r.pedido, avisos: r.avisos };
  }),

  reajustarPrecos: rota('reajustar precos', async (req, res) => {
    const { percentual, tipo } = req.body || {};
    if (!exigir(res, percentual !== undefined && !Number.isNaN(Number(percentual)), 'Informe o percentual (entre -50 e 50).')) return;
    return BD2Repository.reajustarPrecos(id(req.params.id), Number(percentual), tipo);
  }),

  desativarAfiliado: rota('desativar afiliado', (req) => BD2Repository.desativarAfiliado(id(req.params.id))),

  concluirPedidosVencidos: rota('concluir pedidos vencidos', (req) =>
    BD2Repository.concluirPedidosVencidos(Number.parseInt((req.body || {}).dias_tolerancia, 10) || 0))
};

module.exports = BD2Controller;
