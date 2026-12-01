// admin-bd2.js — Aba "Relatórios BD2" do painel admin
// Mostra na tela o que o SQL Server faz sozinho: funcoes, views,
// stored procedures, triggers e subconsultas do Azure SQL (rotas /api/bd2).

const BD2 = (() => {
  const STATUS_SEGUINTE = { 'pendente': 'a-caminho', 'a-caminho': 'entregue', 'entregue': 'concluido' };
  const STATUS_ROTULO = {
    'pendente': 'Pendente', 'a-caminho': 'A caminho', 'entregue': 'Entregue',
    'concluido': 'Concluído', 'cancelado': 'Cancelado'
  };
  let abaAtual = 'catalogo';
  let iniciado = false;

  // ── Helpers ────────────────────────────────────────────
  const $ = (id) => document.getElementById(id);

  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const moeda = (v) => (v === null || v === undefined || v === '')
    ? '—'
    : Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

  // datas DATE chegam como 'AAAA-MM-DD': formata sem passar por fuso horário
  const data = (v) => {
    if (!v) return '—';
    const s = String(v);
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) { const [a, m, d] = s.split('-'); return `${d}/${m}/${a}`; }
    const dt = new Date(s);
    return Number.isNaN(dt.getTime()) ? s : dt.toLocaleString('pt-BR');
  };

  const mes = (v) => {
    if (!v) return '—';
    const [a, m] = String(v).split('-');
    return new Date(Number(a), Number(m) - 1, 1).toLocaleDateString('pt-BR', { month: 'short', year: 'numeric' });
  };

  // texto seguro dentro de onclick="...('texto')"
  const jsArg = (v) => esc(String(v ?? '').replace(/['"\\]/g, ''));

  const badgeStatus = (s) => `<span class="badge ${esc(s)}">${esc(STATUS_ROTULO[s] || s)}</span>`;
  const simNao = (b, sim = 'Sim', nao = 'Não') =>
    `<span class="badge ${b ? 'ativo' : 'inativo'}">${b ? sim : nao}</span>`;

  const hoje = (dias = 0) => {
    const d = new Date(); d.setDate(d.getDate() + dias);
    return d.toLocaleDateString('sv-SE');
  };

  const carregando = (el) => { $(el).innerHTML = '<div class="bd2-vazio"><i class="fas fa-spinner fa-spin"></i> Consultando o Azure SQL...</div>'; };

  // Monta uma tabela a partir de colunas [{ t: 'Título', v: (linha) => html }]
  function tabela(el, linhas, colunas, vazio = 'Nenhum registro.') {
    if (!linhas || !linhas.length) { $(el).innerHTML = `<div class="bd2-vazio">${vazio}</div>`; return; }
    $(el).innerHTML = `<div class="tbl-wrap"><table>
      <thead><tr>${colunas.map(c => `<th>${c.t}</th>`).join('')}</tr></thead>
      <tbody>${linhas.map(l => `<tr>${colunas.map(c => `<td>${c.v(l)}</td>`).join('')}</tr>`).join('')}</tbody>
    </table></div>`;
  }

  // Mostra a resposta de erro da API (inclusive o RAISE EXCEPTION do banco)
  function erroApi(r, el) {
    let texto;
    if (r.status === 0) texto = 'Backend offline. Rode "npm start" na pasta server e recarregue a página.';
    else if (r.status === 401) texto = 'Sessão sem token da API. Saia e entre de novo no painel com o servidor ligado.';
    else texto = r.data?.erro || `Erro ${r.status}`;
    const codigo = r.data?.codigo ? ` <span class="bd2-cod">código ${r.data.codigo} · ${esc(r.data.origem || 'banco')}</span>` : '';
    if (el) $(el).innerHTML = `<div class="bd2-msg erro"><i class="fas fa-ban"></i> ${esc(texto)}${codigo}</div>`;
    else toast(texto, true);
    return null;
  }

  function avisos(lista) {
    return (lista || []).map(a => `<div class="bd2-aviso"><i class="fas fa-info-circle"></i> Aviso do banco: ${esc(a)}</div>`).join('');
  }

  async function lista(promessa, el) {
    const r = await promessa;
    if (!r.ok) return erroApi(r, el);
    return r.data.dados;
  }

  // ── Navegação ──────────────────────────────────────────
  function abrir() {
    if (!iniciado) {
      iniciado = true;
      $('catData').value = hoje(7);
      $('catDataFim').value = hoje(11);
      $('npData').value = hoje(30);
      $('npDataFim').value = hoje(34);
    }
    carregarAba(abaAtual);
  }

  function aba(btn) {
    document.querySelectorAll('[data-bd2tab]').forEach(b => b.classList.remove('active'));
    document.querySelectorAll('.bd2-aba').forEach(a => a.classList.remove('active'));
    btn.classList.add('active');
    abaAtual = btn.dataset.bd2tab;
    $('bd2-' + abaAtual).classList.add('active');
    carregarAba(abaAtual);
  }

  function carregarAba(nome) {
    if (nome === 'catalogo') void buscarCatalogo();
    if (nome === 'pedidos') { void carregarSelects(); void carregarPedidos(); }
    if (nome === 'empresas') void carregarEmpresas();
    if (nome === 'cacambas') void carregarCacambas();
    if (nome === 'subconsultas') void carregarSubconsultas();
  }

  // ── Catálogo (funções) ─────────────────────────────────
  async function buscarCatalogo(ev) {
    if (ev) ev.preventDefault();
    carregando('bd2Catalogo');
    const dados = await lista(ApiService.bd2CacambasDisponiveis({
      cep: $('catCep').value, data: $('catData').value,
      data_fim: $('catDataFim').value, tipo: $('catTipo').value
    }), 'bd2Catalogo');
    if (!dados) return;
    tabela('bd2Catalogo', dados, [
      { t: '#', v: l => esc(l.id_cacamba) },
      { t: 'Caçamba', v: l => `<strong>${esc(l.cacamba)}</strong>` },
      { t: 'Tipo', v: l => esc(l.tipo) },
      { t: 'Capacidade', v: l => esc(l.capacidade) },
      { t: 'Empresa', v: l => esc(l.empresa) },
      { t: 'Preço base', v: l => moeda(l.preco) },
      { t: 'Valor no período', v: l => `<strong class="bd2-valor">${moeda(l.valor_estimado)}</strong>` }
    ], 'Nenhuma caçamba livre para esse CEP e período.');
  }

  // ── Pedidos (view + procedures) ────────────────────────
  async function carregarSelects() {
    if ($('npCliente').options.length) return;
    const [cli, cac] = await Promise.all([ApiService.getClientes(), ApiService.getCacambas()]);
    $('npCliente').innerHTML = (cli?.dados || [])
      .map(c => `<option value="${esc(c.id_cliente)}">${esc(c.id_cliente)} · ${esc(c.nome)}</option>`).join('');
    $('npCacamba').innerHTML = (cac?.dados || [])
      .sort((a, b) => a.id_cacamba - b.id_cacamba)
      .map(c => `<option value="${esc(c.id_cacamba)}">${esc(c.id_cacamba)} · ${esc(c.nome)} (${esc(c.empresa_afiliado)})${c.disponivel ? '' : ' — fora de operação'}</option>`).join('');
  }

  async function criarPedido(ev) {
    ev.preventDefault();
    const r = await ApiService.bd2CriarPedido({
      id_cliente: $('npCliente').value, id_cacamba: $('npCacamba').value,
      data: $('npData').value, data_fim: $('npDataFim').value || null
    });
    if (!r.ok) return erroApi(r, 'bd2NovoMsg');
    const p = r.data.dado;
    $('bd2NovoMsg').innerHTML = `<div class="bd2-msg ok"><i class="fas fa-check-circle"></i>
      Pedido <strong>#${esc(p.id_pedido)}</strong> criado: ${esc(p.cacamba)} para ${esc(p.cliente)},
      ${data(p.data_inicio)} a ${data(p.data_fim || p.data_inicio)} (${esc(p.dias_locacao)} dias) —
      valor calculado pelo banco: <strong>${moeda(p.valor)}</strong></div>${avisos(r.data.avisos)}`;
    toast(`Pedido #${p.id_pedido} criado pela procedure`);
    void carregarPedidos();
  }

  async function carregarPedidos() {
    carregando('bd2Pedidos');
    const filtro = { status: $('bd2FiltroStatus').value, limit: 100 };
    if ($('bd2FiltroAtraso').checked) filtro.em_atraso = 'true';
    const dados = await lista(ApiService.bd2Pedidos(filtro), 'bd2Pedidos');
    if (!dados) return;
    tabela('bd2Pedidos', dados, [
      { t: '#', v: l => `<strong>${esc(l.id_pedido)}</strong>` },
      { t: 'Cliente', v: l => esc(l.cliente) },
      { t: 'Caçamba', v: l => `${esc(l.cacamba)}<div class="bd2-sub">${esc(l.afiliado)}</div>` },
      { t: 'Período', v: l => `${data(l.data_inicio)} a ${data(l.data_fim || l.data_inicio)}<div class="bd2-sub">${esc(l.dias_locacao)} dias · ${moeda(l.valor_por_dia)}/dia</div>` },
      { t: 'Valor', v: l => moeda(l.valor) },
      { t: 'Status', v: l => badgeStatus(l.status) + (l.em_atraso ? ' <span class="badge inativo">Em atraso</span>' : '') },
      {
        t: 'Ações', v: l => `<div class="actions">
          ${STATUS_SEGUINTE[l.status] ? `<button class="btn-ed" onclick="BD2.avancar(${l.id_pedido}, '${l.status}')" title="CALL sp_atualizar_status_pedido"><i class="fas fa-forward"></i> ${STATUS_ROTULO[STATUS_SEGUINTE[l.status]]}</button>` : ''}
          ${['pendente', 'a-caminho', 'entregue'].includes(l.status) ? `<button class="btn-del" onclick="BD2.cancelar(${l.id_pedido})" title="CALL sp_cancelar_pedido"><i class="fas fa-ban"></i> Cancelar</button>` : ''}
          <button class="btn-ed" onclick="BD2.historicoPedido(${l.id_pedido})" title="Linhas gravadas pelos triggers"><i class="fas fa-history"></i></button>
        </div>`
      }
    ], 'Nenhum pedido com esse filtro.');
  }

  async function avancar(id, atual) {
    const novo = STATUS_SEGUINTE[atual];
    const obs = prompt(`Pedido #${id}: ${STATUS_ROTULO[atual]} → ${STATUS_ROTULO[novo]}.\nObservação para o histórico (opcional):`, '');
    if (obs === null) return;
    const r = await ApiService.bd2AtualizarStatus(id, novo, obs || null);
    if (!r.ok) return erroApi(r);
    toast((r.data.avisos || [])[0] || `Pedido #${id} atualizado`);
    void carregarPedidos();
  }

  async function cancelar(id) {
    const motivo = prompt(`Cancelar o pedido #${id}?\nMotivo do cancelamento:`, '');
    if (motivo === null) return;
    const r = await ApiService.bd2CancelarPedido(id, motivo || null);
    if (!r.ok) return erroApi(r);
    toast(`Pedido #${id} cancelado pela procedure`);
    void carregarPedidos();
  }

  async function concluirVencidos() {
    if (!confirm('Executar a rotina de fechamento?\nTodos os pedidos "entregue" com data final já passada serão marcados como "concluído".')) return;
    const r = await ApiService.bd2ConcluirVencidos(0);
    if (!r.ok) return erroApi(r);
    abrirModal('Rotina de fechamento', `<p class="bd2-nota">CALL sp_concluir_pedidos_vencidos(0, NULL)</p>
      <div class="bd2-msg ok"><i class="fas fa-check-circle"></i> Pedidos concluídos: <strong>${esc(r.data.concluidos)}</strong></div>${avisos(r.data.avisos)}`);
    void carregarPedidos();
  }

  async function historicoPedido(id) {
    abrirModal(`Histórico do pedido #${id}`, '<div class="bd2-vazio"><i class="fas fa-spinner fa-spin"></i></div>');
    const dados = await lista(ApiService.bd2HistoricoPedido(id), 'bd2ModalCorpo');
    if (!dados) return;
    $('bd2ModalCorpo').innerHTML = '<p class="bd2-nota">Tabela <code>pedidos_historico</code>, preenchida pelos triggers <code>tg_pedidos_after_insert</code> e <code>tg_pedidos_after_update</code>.</p><div id="bd2ModalTab"></div>';
    tabela('bd2ModalTab', dados, [
      { t: 'Quando', v: l => data(l.registrado_em) },
      { t: 'De', v: l => l.status_anterior ? badgeStatus(l.status_anterior) : '—' },
      { t: 'Para', v: l => badgeStatus(l.status_novo) },
      { t: 'Valor', v: l => l.valor_anterior && l.valor_anterior !== l.valor_novo ? `${moeda(l.valor_anterior)} → ${moeda(l.valor_novo)}` : moeda(l.valor_novo) },
      { t: 'Origem', v: l => esc(l.origem) },
      { t: 'Observação', v: l => esc(l.observacao) }
    ]);
  }

  // ── Empresas ───────────────────────────────────────────
  async function carregarEmpresas() {
    carregando('bd2Desempenho'); carregando('bd2FatMensal');
    const [desemp, fat] = await Promise.all([
      lista(ApiService.bd2Desempenho(), 'bd2Desempenho'),
      lista(ApiService.bd2FaturamentoMensal(), 'bd2FatMensal')
    ]);
    if (desemp) tabela('bd2Desempenho', desemp, [
      { t: 'Empresa', v: l => `<strong>${esc(l.empresa)}</strong><div class="bd2-sub">${esc(l.cidade)}/${esc(l.estado)}</div>` },
      { t: 'Ativa', v: l => simNao(l.ativo) },
      { t: 'Caçambas', v: l => `${esc(l.cacambas_livres)} livres de ${esc(l.total_cacambas)}` },
      { t: 'Pedidos', v: l => `${esc(l.total_pedidos)}<div class="bd2-sub">${esc(l.pedidos_em_andamento)} em andamento</div>` },
      { t: 'Faturamento', v: l => `<strong>${moeda(l.faturamento)}</strong>` },
      { t: 'Ticket médio', v: l => moeda(l.ticket_medio) },
      { t: 'Cancelamento', v: l => l.taxa_cancelamento_pct === null ? '—' : `${Number(l.taxa_cancelamento_pct).toLocaleString('pt-BR')}%` },
      {
        t: 'Ações', v: l => `<div class="actions">
          <button class="btn-ed" onclick="BD2.resumoMensal(${l.id_afiliado}, '${jsArg(l.empresa)}')" title="fn_resumo_mensal_afiliado"><i class="fas fa-chart-bar"></i></button>
          <button class="btn-ed" onclick="BD2.reajustar(${l.id_afiliado}, '${jsArg(l.empresa)}')" title="CALL sp_reajustar_precos_afiliado"><i class="fas fa-percent"></i> Reajuste</button>
          ${l.ativo ? `<button class="btn-del" onclick="BD2.desativar(${l.id_afiliado}, '${jsArg(l.empresa)}')" title="CALL sp_desativar_afiliado"><i class="fas fa-power-off"></i></button>` : ''}
        </div>`
      }
    ]);
    if (fat) tabela('bd2FatMensal', fat, [
      { t: 'Mês', v: l => mes(l.mes) },
      { t: 'Empresa', v: l => esc(l.empresa) },
      { t: 'Pedidos', v: l => esc(l.pedidos) },
      { t: 'Faturamento', v: l => moeda(l.faturamento) },
      { t: 'Ticket médio', v: l => moeda(l.ticket_medio) }
    ]);
  }

  async function resumoMensal(id, empresa) {
    abrirModal(`Resumo mensal — ${empresa}`, '<div class="bd2-vazio"><i class="fas fa-spinner fa-spin"></i></div>');
    const dados = await lista(ApiService.bd2ResumoMensal(id), 'bd2ModalCorpo');
    if (!dados) return;
    $('bd2ModalCorpo').innerHTML = '<p class="bd2-nota"><code>SELECT * FROM fn_resumo_mensal_afiliado(id)</code></p><div id="bd2ModalTab"></div>';
    tabela('bd2ModalTab', dados, [
      { t: 'Mês', v: l => mes(l.mes) },
      { t: 'Pedidos', v: l => esc(l.total_pedidos) },
      { t: 'Concluídos', v: l => esc(l.concluidos) },
      { t: 'Cancelados', v: l => esc(l.cancelados) },
      { t: 'Faturamento', v: l => moeda(l.faturamento) },
      { t: 'Ticket médio', v: l => moeda(l.ticket_medio) }
    ], 'Essa empresa ainda não tem pedidos.');
  }

  async function reajustar(id, empresa) {
    const pct = prompt(`Reajustar os preços de "${empresa}" em quantos %?\n(entre -50 e 50; negativo = desconto)`, '5');
    if (pct === null) return;
    const r = await ApiService.bd2ReajustarPrecos(id, Number(String(pct).replace(',', '.')));
    if (!r.ok) return erroApi(r);
    toast(`${r.data.afetadas} caçamba(s) reajustada(s). Histórico gravado pelo trigger.`);
    void carregarEmpresas();
  }

  async function desativar(id, empresa) {
    if (!confirm(`Desativar "${empresa}"?\nA procedure recusa se houver pedidos em andamento e tira a frota de operação.`)) return;
    const r = await ApiService.bd2DesativarAfiliado(id);
    if (!r.ok) return erroApi(r);
    toast(`${empresa} desativada`);
    void carregarEmpresas();
  }

  // ── Caçambas ───────────────────────────────────────────
  async function carregarCacambas() {
    ['bd2Ranking', 'bd2Situacao', 'bd2AcimaMedia'].forEach(carregando);
    const [rank, sit, acima] = await Promise.all([
      lista(ApiService.bd2Ranking(), 'bd2Ranking'),
      lista(ApiService.bd2Situacao(), 'bd2Situacao'),
      lista(ApiService.bd2CacambasAcimaMedia(), 'bd2AcimaMedia')
    ]);
    if (rank) tabela('bd2Ranking', rank, [
      { t: 'Posição', v: l => `<strong>${esc(l.posicao_geral)}º</strong>` },
      { t: 'No tipo', v: l => `${esc(l.posicao_no_tipo)}º` },
      { t: 'Caçamba', v: l => `${esc(l.cacamba)}<div class="bd2-sub">${esc(l.empresa)}</div>` },
      { t: 'Tipo', v: l => esc(l.tipo) },
      { t: 'Vezes alugada', v: l => esc(l.vezes_alugada) },
      { t: 'Receita', v: l => moeda(l.receita) },
      { t: '% da receita', v: l => l.pct_receita_total === null ? '—' : `${Number(l.pct_receita_total).toLocaleString('pt-BR')}%` }
    ]);
    if (sit) tabela('bd2Situacao', sit, [
      { t: '#', v: l => esc(l.id_cacamba) },
      { t: 'Caçamba', v: l => `${esc(l.cacamba)}<div class="bd2-sub">${esc(l.empresa)}</div>` },
      { t: 'Preço', v: l => moeda(l.preco) },
      { t: 'Em operação', v: l => simNao(l.em_operacao) },
      { t: 'Ocupada', v: l => l.tem_pedido_em_andamento ? `<span class="badge a-caminho">Pedido #${esc(l.pedido_atual)}</span>` : '<span class="badge ativo">Livre</span>' },
      { t: 'Livre a partir de', v: l => l.livre_a_partir_de ? data(l.livre_a_partir_de) : '—' },
      { t: '', v: l => `<button class="btn-ed" onclick="BD2.historicoPreco(${l.id_cacamba}, '${jsArg(l.cacamba)}')" title="cacambas_preco_historico"><i class="fas fa-history"></i> Preços</button>` }
    ]);
    if (acima) tabela('bd2AcimaMedia', acima, [
      { t: 'Caçamba', v: l => `${esc(l.nome)}<div class="bd2-sub">${esc(l.empresa)}</div>` },
      { t: 'Tipo', v: l => esc(l.tipo) },
      { t: 'Preço', v: l => moeda(l.preco) },
      { t: 'Média do tipo', v: l => moeda(l.media_do_tipo) },
      { t: 'Diferença', v: l => `<span class="bd2-valor">+ ${moeda(l.diferenca)}</span>` }
    ]);
  }

  async function historicoPreco(id, nome) {
    abrirModal(`Histórico de preços — ${nome}`, '<div class="bd2-vazio"><i class="fas fa-spinner fa-spin"></i></div>');
    const dados = await lista(ApiService.bd2HistoricoPreco(id), 'bd2ModalCorpo');
    if (!dados) return;
    $('bd2ModalCorpo').innerHTML = '<p class="bd2-nota">Tabela <code>cacambas_preco_historico</code>, preenchida pelo trigger <code>tg_cacambas_update</code> sempre que o preço muda.</p><div id="bd2ModalTab"></div>';
    tabela('bd2ModalTab', dados, [
      { t: 'Quando', v: l => data(l.registrado_em) },
      { t: 'De', v: l => moeda(l.preco_anterior) },
      { t: 'Para', v: l => moeda(l.preco_novo) },
      { t: 'Variação', v: l => l.variacao_percentual === null ? '—' : `${Number(l.variacao_percentual).toLocaleString('pt-BR')}%` },
      { t: 'Usuário do banco', v: l => esc(l.usuario_db) }
    ], 'O preço desta caçamba ainda não foi alterado. Use "Reajuste" na aba Empresas.');
  }

  // ── Subconsultas ───────────────────────────────────────
  async function carregarSubconsultas() {
    ['bd2CliAcima', 'bd2CliSem', 'bd2Ociosos', 'bd2TipoCidade'].forEach(carregando);
    const [acima, sem, ociosos, tipo] = await Promise.all([
      lista(ApiService.bd2ClientesAcimaMedia(), 'bd2CliAcima'),
      lista(ApiService.bd2ClientesSemPedidos(), 'bd2CliSem'),
      lista(ApiService.bd2AfiliadosOciosos(), 'bd2Ociosos'),
      lista(ApiService.bd2TipoPorCidade(), 'bd2TipoCidade')
    ]);
    if (acima) tabela('bd2CliAcima', acima, [
      { t: 'Cliente', v: l => esc(l.nome) },
      { t: 'Pedidos', v: l => esc(l.pedidos) },
      { t: 'Gasto', v: l => `<strong>${moeda(l.total_gasto)}</strong>` },
      { t: 'Média geral', v: l => moeda(l.media_geral) }
    ]);
    if (sem) tabela('bd2CliSem', sem, [
      { t: 'Cliente', v: l => esc(l.nome) },
      { t: 'E-mail', v: l => esc(l.email) },
      { t: 'Cadastro', v: l => data(l.criado_em) }
    ], 'Todos os clientes já alugaram.');
    if (ociosos) tabela('bd2Ociosos', ociosos, [
      { t: 'Empresa', v: l => `${esc(l.empresa)}<div class="bd2-sub">${esc(l.cidade)}</div>` },
      { t: 'Em operação', v: l => esc(l.cacambas_em_operacao) },
      { t: 'Última locação', v: l => data(l.ultima_locacao) }
    ], 'Todas as empresas têm pedidos em andamento.');
    if (tipo) tabela('bd2TipoCidade', tipo, [
      { t: 'Cidade', v: l => esc(l.cidade) },
      { t: 'Tipo', v: l => `<strong>${esc(l.tipo)}</strong>` },
      { t: 'Pedidos', v: l => esc(l.pedidos) },
      { t: 'Receita', v: l => moeda(l.receita) }
    ]);
  }

  // ── Modal ──────────────────────────────────────────────
  function abrirModal(titulo, html) {
    $('bd2ModalTitulo').textContent = titulo;
    $('bd2ModalCorpo').innerHTML = html;
    $('modalBd2').classList.add('open');
  }
  function fecharModal() { $('modalBd2').classList.remove('open'); }

  return {
    abrir, aba, buscarCatalogo, criarPedido, carregarPedidos, avancar, cancelar,
    concluirVencidos, historicoPedido, resumoMensal, reajustar, desativar,
    historicoPreco, fecharModal
  };
})();
