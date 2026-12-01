// ── dashboard-cliente.js ──────────────────────────────

// ── Autenticação ──────────────────────────────────────
const sess = DB.getSession();
if (!sess || sess.tipo !== 'cliente') {
  location.href = 'login.html';
  throw new Error('redirect');
}

// Preencher nome
document.getElementById('nomeTopo').textContent   = sess.nome;
document.getElementById('saudacaoTxt').textContent = `Olá, ${sess.nome.split(' ')[0]}! 👋`;

// ── Constantes ────────────────────────────────────────
const ICONS = {
  obra: 'fa-hard-hat', organico: 'fa-seedling', moveis: 'fa-couch',
  gesso: 'fa-palette', vidro: 'fa-wine-glass', plastico: 'fa-recycle'
};
const TIPO_L = {
  obra: 'Obra', organico: 'Orgânico', moveis: 'Móveis',
  gesso: 'Gesso', vidro: 'Vidro', plastico: 'Plástico'
};
const STATUS_LABEL = {
  pendente: 'Pendente', 'a-caminho': 'A caminho',
  entregue: 'Entregue', recolhida: 'Recolhida', concluido: 'Concluído',
  cancelado: 'Cancelado'
};

// ── CAMADA DE DADOS ───────────────────────────────────
// Le do Azure SQL pela API (/api/bd2 e /api/cacambas). Se a API nao
// responder, cai para o localStorage para a tela nao ficar vazia.
const Dados = {
  fonte: 'API Azure SQL',

  // Helpers compartilhados ficam em dados-comum.js
  _corpo:   (r) => DadosComum.corpo(r),
  _dataBR:  (v) => DadosComum.dataBR(v),

  _pedidoDaApi(p) {
    return {
      id: String(p.id_pedido),
      status: p.status,
      data: Dados._dataBR(p.data_inicio),
      dataFim: p.data_fim ? Dados._dataBR(p.data_fim) : '',
      valor: Number.parseFloat(p.valor || 0),
      cacambaNome: p.cacamba || 'Caçamba',
      tipo: p.tipo_cacamba || 'obra',
      empresa: p.afiliado || '',
      endereco: p.endereco || ''
    };
  },

  _pedidoLocal(p, cacambaMap) {
    const c = cacambaMap[p.cacambaId] || {};
    return {
      id: String(p.id),
      status: p.status,
      data: p.data,
      dataFim: p.dataFim || '',
      valor: Number(p.valor || 0),
      cacambaNome: c.nome || 'Caçamba',
      tipo: c.tipo || 'obra',
      empresa: '',
      endereco: p.endereco || ''
    };
  },

  // Pedidos do cliente logado, pela view vw_pedidos_detalhados
  async pedidos() {
    if (window.ApiService) {
      try {
        const r = Dados._corpo(await ApiService.bd2Pedidos({ id_cliente: sess.id, limit: 100 }));
        if (r.sucesso && Array.isArray(r.dados)) {
          this.fonte = 'API Azure SQL';
          return r.dados.map(Dados._pedidoDaApi);
        }
      } catch (e) {
        console.warn('[API] falha ao buscar pedidos do cliente:', e);
      }
    }
    this.fonte = 'localStorage (API fora do ar)';
    const cMap = {};
    DB.getCacambas().forEach(c => (cMap[c.id] = c));
    return DB.getPedidos({ clienteId: sess.id }).map(p => Dados._pedidoLocal(p, cMap));
  },

  _cacambaDaApi(c) {
    return {
      id: String(c.id_cacamba),
      nome: c.nome || 'Caçamba',
      tipo: c.tipo || 'obra',
      capacidade: c.capacidade || '—',
      dimensoes: c.dimensoes || '—',
      peso_max: c.peso_max || '—',
      preco: Number.parseFloat(c.preco || 0),
      empresa: c.empresa_afiliado || 'Empresa Parceira',
      cidade: c.cidade_afiliado || '',
      estado: c.estado_afiliado || '',
      descricao: c.descricao || '',
      imagem: c.imagem || ''
    };
  },

  // Catalogo completo de cacambas disponiveis (com detalhes para o card)
  async catalogo() {
    if (window.ApiService) {
      try {
        const r = await ApiService.getCacambas();
        if (r && r.sucesso && Array.isArray(r.dados)) {
          this.fonte = 'API Azure SQL';
          return r.dados.filter(c => c.disponivel !== false).map(Dados._cacambaDaApi);
        }
      } catch (e) {
        console.warn('[API] falha ao buscar catalogo de cacambas:', e);
      }
    }
    this.fonte = 'localStorage (API fora do ar)';
    const afiliados = {};
    DB.getAfiliados().forEach(a => (afiliados[a.id] = a));
    return DB.getCacambas().map(c => {
      const af = afiliados[c.afiliadoId] || {};
      return { ...c, id: String(c.id), empresa: af.empresa || 'Empresa Parceira',
               cidade: af.cidade || '', estado: af.estado || '',
               preco: Number(c.preco || 0) };
    });
  },

  // Cacambas que atendem o CEP e estao livres no periodo.
  // Usa fn_afiliado_atende_cep + fn_cacamba_ocupada + fn_calcula_valor_pedido.
  async disponiveisPorCep(cep, data, dataFim) {
    const catalogo = await this.catalogo();
    if (!window.ApiService) return { lista: catalogo, filtradoPorCep: false };
    try {
      const r = Dados._corpo(await ApiService.bd2CacambasDisponiveis({ cep, data, data_fim: dataFim }));
      if (r.sucesso && Array.isArray(r.dados)) {
        const porId = {};
        r.dados.forEach(d => (porId[String(d.id_cacamba)] = d));
        const lista = catalogo
          .filter(c => porId[c.id])
          .map(c => ({ ...c, valorEstimado: Number.parseFloat(porId[c.id].valor_estimado || 0) }));
        return { lista, filtradoPorCep: true };
      }
    } catch (e) {
      console.warn('[API] falha em fn_cacambas_disponiveis:', e);
    }
    return { lista: catalogo, filtradoPorCep: false };
  }
};

// ── Logout ────────────────────────────────────────────

function sair() {
  DB.logout();
  location.href = '../../index.html';
}

// ── Navegação ─────────────────────────────────────────
function showPage(id, btn) {
  document.querySelectorAll('.page').forEach(p => p.classList.remove('active'));
  document.querySelectorAll('.nav-btn').forEach(b => b.classList.remove('active'));
  document.getElementById('page-' + id).classList.add('active');
  if (btn) btn.classList.add('active');
  if (id === 'pedidos') void renderPedidosFull();
}

// ── VISÃO GERAL ───────────────────────────────────────
async function renderVisao() {
  const pedidos = await Dados.pedidos();
  const ativos  = pedidos.filter(p => ['pendente', 'a-caminho', 'entregue'].includes(p.status)).length;
  const gasto   = pedidos
    .filter(p => p.status !== 'cancelado')
    .reduce((s, p) => s + p.valor, 0);

  document.getElementById('statsRow').innerHTML = `
    <div class="stat-card">
      <div class="stat-icon si-green"><i class="fas fa-boxes"></i></div>
      <div class="stat-info"><div class="s-lbl">Total Pedidos</div><div class="s-val">${pedidos.length}</div></div>
    </div>
    <div class="stat-card">
      <div class="stat-icon si-blue"><i class="fas fa-truck"></i></div>
      <div class="stat-info"><div class="s-lbl">Em andamento</div><div class="s-val">${ativos}</div></div>
    </div>
    <div class="stat-card">
      <div class="stat-icon si-orange"><i class="fas fa-dollar-sign"></i></div>
      <div class="stat-info"><div class="s-lbl">Total investido</div><div class="s-val">R$ ${gasto.toLocaleString('pt-BR')}</div></div>
    </div>
  `;

  const recentes = [...pedidos].reverse().slice(0, 3);

  document.getElementById('pedidosRecentes').innerHTML = recentes.length
    ? recentes.map(p => pedidoHTML(p)).join('')
    : `<div class="empty"><i class="fas fa-inbox"></i>Nenhum pedido ainda. Busque caçambas!</div>`;
}

function pedidoHTML(p) {
  const lbl = STATUS_LABEL[p.status] || p.status;
  return `
    <div class="pedido-item">
      <div class="pedido-icon"><i class="fas ${ICONS[p.tipo] || 'fa-dumpster'}"></i></div>
      <div class="pedido-info">
        <h4>${p.cacambaNome}${p.empresa ? ' · ' + p.empresa : ''}</h4>
        <span><i class="fas fa-calendar" style="margin-right:4px;"></i>${p.data}${p.dataFim ? ' → ' + p.dataFim : ''}</span>
      </div>
      <div class="pedido-valor">
        <div class="v">R$ ${p.valor.toLocaleString('pt-BR')}</div>
        <span class="badge ${p.status}">${lbl}</span>
      </div>
    </div>`;
}

// ── PEDIDOS FULL ──────────────────────────────────────
async function renderPedidosFull() {
  const alvo = document.getElementById('listaPedidosFull');
  alvo.innerHTML = `<div class="empty"><i class="fas fa-spinner fa-spin" style="color:var(--green);"></i>Carregando pedidos do banco...</div>`;
  const filtro = document.getElementById('filtroPedido').value;
  let pedidos  = await Dados.pedidos();
  if (filtro) pedidos = pedidos.filter(p => p.status === filtro);
  alvo.innerHTML = pedidos.length
    ? pedidos.map(p => pedidoHTML(p)).join('')
    : `<div class="empty"><i class="fas fa-filter"></i>Nenhum pedido com esse filtro.</div>`;
}

// ── FORMATAÇÃO CEP ────────────────────────────────────
function formatCep(el) {
  let v = el.value.replace(/\D/g, '');
  if (v.length > 5) v = v.slice(0, 5) + '-' + v.slice(5, 8);
  el.value = v;
}
document.getElementById('cepBusca').addEventListener('input', function () { formatCep(this); });
document.getElementById('cepVisao').addEventListener('input', function () { formatCep(this); });

// ── BUSCA DA VISÃO GERAL ──────────────────────────────
function buscarDaVisao() {
  const cep = document.getElementById('cepVisao').value;
  document.getElementById('cepBusca').value = cep;
  document.querySelectorAll('.page').forEach(p => p.classList.remove('active'));
  document.querySelectorAll('.nav-btn').forEach(b => b.classList.remove('active'));
  document.getElementById('page-buscar').classList.add('active');
  document.querySelectorAll('.nav-btn')[2].classList.add('active');
  void buscarCacambas();
}

// ── BUSCA POR CEP ─────────────────────────────────────
let todasCacambas = [];
let tipoAtivo     = '';
let ultimaBuscaFiltrada = false;

async function buscarCacambas() {
  const cep = document.getElementById('cepBusca').value.replace(/\D/g, '');
  if (cep.length < 8) { alert('Digite um CEP válido (8 dígitos).'); return; }

  const grid = document.getElementById('resultadosGrid');
  grid.innerHTML = `<div class="empty"><i class="fas fa-spinner fa-spin" style="color:var(--green);"></i>Consultando localização...</div>`;
  document.getElementById('filtrosTipo').style.display = 'none';

  let cidadeApi = '', estadoApi = '';
  try {
    const resp  = await fetch(`https://viacep.com.br/ws/${cep}/json/`);
    const dados = await resp.json();
    if (!dados.erro) {
      cidadeApi = dados.localidade || '';
      estadoApi = dados.uf || '';
    }
  } catch (e) {
    console.warn('ViaCEP indisponível:', e);
  }

  // Datas do periodo pedido (hoje + 7 dias como padrao da busca)
  const hojeIso = new Date().toISOString().split('T')[0];
  const fimIso  = new Date(Date.now() + 7 * 86400000).toISOString().split('T')[0];

  const res = await Dados.disponiveisPorCep(
    cep.slice(0, 5) + '-' + cep.slice(5, 8), hojeIso, fimIso
  );
  todasCacambas = res.lista;
  ultimaBuscaFiltrada = res.filtradoPorCep;
  tipoAtivo     = '';
  document.querySelectorAll('.filtro-btn').forEach((b, i) => b.classList.toggle('active', i === 0));
  document.getElementById('filtrosTipo').style.display = 'flex';

  // Banner de localidade
  if (cidadeApi) {
    const banner = document.createElement('div');
    banner.style.cssText = 'grid-column:1/-1;background:#f0f9f3;border-radius:10px;padding:12px 16px;font-size:13px;color:var(--green);font-weight:700;margin-bottom:4px;display:flex;align-items:center;gap:8px;';
    banner.innerHTML = `<i class="fas fa-map-marker-alt"></i> Caçambas que atendem <b>${cidadeApi} — ${estadoApi}</b>`
      + (ultimaBuscaFiltrada ? ` <span style="font-weight:400;color:#666;">· filtrado no banco por cobertura de CEP e disponibilidade na data</span>` : '');
    grid.innerHTML = '';
    grid.appendChild(banner);
  } else {
    grid.innerHTML = '';
  }
  renderCacambas();
}

function filtrarTipo(tipo, btn) {
  tipoAtivo = tipo;
  document.querySelectorAll('.filtro-btn').forEach(b => b.classList.remove('active'));
  btn.classList.add('active');
  renderCacambas();
}

function renderCacambas() {
  const lista = tipoAtivo ? todasCacambas.filter(c => c.tipo === tipoAtivo) : todasCacambas;
  const grid  = document.getElementById('resultadosGrid');

  // Preservar banner se existir
  const banner = grid.querySelector('div[style]');

  if (!lista.length) {
    const msg = document.createElement('div');
    msg.className = 'empty';
    msg.innerHTML = ultimaBuscaFiltrada
      ? '<i class="fas fa-search-minus" style="color:#ccc;"></i>Nenhuma empresa atende esse CEP com caçamba livre nesse período.'
      : '<i class="fas fa-search-minus" style="color:#ccc;"></i>Nenhuma caçamba encontrada com esses filtros.';
    if (banner) { grid.innerHTML = ''; grid.appendChild(banner); }
    else grid.innerHTML = '';
    grid.appendChild(msg);
    return;
  }

  const cards = lista.map(c => {
    return `
      <div class="cacamba-card">
        <div class="cc-img-area">
          ${c.imagem ? `<img src="${c.imagem}" onerror="this.style.display='none'">` : `<i class="fas ${ICONS[c.tipo] || 'fa-dumpster'}"></i>`}
          <span class="cc-tipo-badge">${TIPO_L[c.tipo] || c.tipo}</span>
        </div>
        <div class="cc-body">
          <div class="cc-nome">${c.nome}</div>
          <div class="cc-empresa"><i class="fas fa-building" style="margin-right:4px;"></i>${c.empresa || 'Empresa Parceira'}${c.cidade ? ' · ' + c.cidade : ''}${c.estado ? ' - ' + c.estado : ''}</div>
          <div class="cc-specs">
            <div class="spec"><div class="k">Capacidade</div><div class="v">${c.capacidade || '—'}</div></div>
            <div class="spec"><div class="k">Dimensões</div><div class="v" style="font-size:11px;">${c.dimensoes || '—'}</div></div>
            <div class="spec"><div class="k">Peso máx.</div><div class="v">${c.peso_max || '—'}</div></div>
            <div class="spec"><div class="k">Tipo</div><div class="v">${TIPO_L[c.tipo] || '—'}</div></div>
          </div>
          <div class="cc-desc">${c.descricao || ''}</div>
          <div style="display:flex;align-items:center;justify-content:space-between;">
            <div class="cc-preco">R$ ${c.preco.toLocaleString('pt-BR')}<span>/semana</span></div>
            <button class="btn-alugar" onclick="void abrirPedido('${c.id}')"><i class="fas fa-shopping-cart"></i> Alugar</button>
          </div>
        </div>
      </div>`;
  }).join('');

  if (banner) { grid.innerHTML = ''; grid.appendChild(banner); grid.insertAdjacentHTML('beforeend', cards); }
  else grid.innerHTML = cards;
}

// ── MODAL PEDIDO ──────────────────────────────────────
let cacambaSelecionada = null;

async function abrirPedido(id) {
  cacambaSelecionada = todasCacambas.find(c => String(c.id) === String(id))
    || (typeof DB !== 'undefined' ? DB.getCacambaById(id) : null);
  if (!cacambaSelecionada) return;
  const c = cacambaSelecionada;

  document.getElementById('resumoModal').innerHTML = `
    <div class="r-nome"><i class="fas ${ICONS[c.tipo] || 'fa-dumpster'}" style="margin-right:6px;color:var(--green);"></i>${c.nome}</div>
    <div class="r-info">${c.capacidade} · ${c.dimensoes} · Peso máx. ${c.peso_max || '—'}</div>
    <div class="r-preco">R$ ${c.preco.toLocaleString('pt-BR')} <span style="font-size:12px;color:#888;font-weight:400;">por semana</span></div>`;

  const hoje = new Date().toISOString().split('T')[0];
  document.getElementById('dataInicio').value = hoje;
  document.getElementById('dataInicio').min   = hoje;

  // Endereco cadastrado do cliente, direto do banco
  let enderecoCadastrado = '';
  if (window.ApiService) {
    try {
      const r = await ApiService.getClientePorId(sess.id);
      if (r && r.sucesso && r.dado) enderecoCadastrado = r.dado.endereco || '';
    } catch (e) {
      console.warn('[API] falha ao buscar endereco do cliente:', e);
    }
  }
  if (!enderecoCadastrado) {
    const clientes = JSON.parse(localStorage.getItem('lf_clientes') || '[]');
    enderecoCadastrado = clientes.find(c => c.id === sess.id)?.endereco || '';
  }
  document.getElementById('enderecoEntrega').value = enderecoCadastrado;

  document.getElementById('successMsg').style.display = 'none';
  document.getElementById('modalPedido').classList.add('open');
}

function fecharModal() { document.getElementById('modalPedido').classList.remove('open'); }
document.getElementById('modalPedido').addEventListener('click', function (e) {
  if (e.target === this) fecharModal();
});

async function confirmarPedido() {
  const end    = document.getElementById('enderecoEntrega').value.trim();
  const data   = document.getElementById('dataInicio').value;
  const dias   = Number.parseInt(document.getElementById('periodoAluguel').value);
  if (!end)  { alert('Informe o endereço de entrega.'); return; }
  if (!data) { alert('Selecione uma data de início.'); return; }

  const dataFim = new Date(data);
  dataFim.setDate(dataFim.getDate() + dias);
  const dataFimStr = dataFim.toISOString().split('T')[0];
  const semanas    = Math.ceil(dias / 7);
  const valor      = cacambaSelecionada.preco * semanas;

  const sMsg = document.getElementById('successMsg');
  const btnConf = document.getElementById('btnConfirmar');
  if (btnConf) { btnConf.disabled = true; btnConf.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Gravando no banco...'; }

  // Grava no Azure SQL pelo procedimento sp_criar_pedido
  let gravouNoBanco = false;
  let valorGravado = null;
  let avisos = [];
  let erroBanco = null;
  let idPedido = null;

  if (window.ApiService) {
    try {
      const resApi = Dados._corpo(await ApiService.bd2CriarPedido({
        id_cliente:  sess.id,
        id_cacamba:  cacambaSelecionada.id,
        data,
        data_fim:    dataFimStr,
        endereco:    end
      }));
      if (resApi.sucesso) {
        gravouNoBanco = true;
        avisos  = Array.isArray(resApi.avisos) ? resApi.avisos : [];
        idPedido = resApi.dado ? resApi.dado.id_pedido : null;
        // O valor que vale e o que fn_calcula_valor_pedido devolveu.
        // O calculo do front e so uma estimativa para a tela do modal.
        if (resApi.dado && resApi.dado.valor !== undefined) {
          valorGravado = DadosComum.numero(resApi.dado.valor);
        }
      } else if (resApi.erro) {
        erroBanco = resApi.erro;
      }
    } catch (errApi) {
      console.warn('[API] falha ao criar pedido:', errApi);
      erroBanco = errApi.message;
    }
  }

  if (btnConf) { btnConf.disabled = false; btnConf.innerHTML = '<i class="fas fa-check"></i> Confirmar Pedido'; }

  if (!gravouNoBanco) {
    const detalhe = /^\d+$/.test(String(sess.id))
      ? (erroBanco ? '\n\n' + erroBanco : '')
      : '\n\nSua sessao esta desatualizada. Saia e entre de novo.';
    alert('Nao foi possivel gravar o pedido no banco.' + detalhe);
    return;
  }

  if (sMsg) {
    const listaAvisos = avisos.length
      ? '<div style="margin-top:8px;font-weight:400;font-size:13px;color:#8a6d00;">'
        + avisos.map(a => '<div><i class="fas fa-triangle-exclamation"></i> ' + a + '</div>').join('')
        + '</div>'
      : '';
    const valorFinal = valorGravado === null ? valor : valorGravado;
    sMsg.innerHTML = '<i class="fas fa-check-circle"></i> Pedido ' + (idPedido || '') +
      ' gravado no Azure SQL por sp_criar_pedido. Valor calculado pelo banco: R$ ' +
      valorFinal.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + '.' + listaAvisos;
    sMsg.style.display = 'block';
  }
  setTimeout(() => { fecharModal(); void renderVisao(); }, avisos.length ? 3200 : 1800);
}

// ── ENTER nos campos de busca ─────────────────────────
document.getElementById('cepBusca').addEventListener('keydown', e => e.key === 'Enter' && buscarCacambas());
document.getElementById('cepVisao').addEventListener('keydown', e => e.key === 'Enter' && buscarDaVisao());

// ── INIT ──────────────────────────────────────────────
// Corrige a sessao antes de qualquer consulta: quem se cadastrou pelo site
// ficava com um id do localStorage, e o banco recusa esse id.
void (async function iniciar() {
  await DadosComum.garantirIdDoBanco(sess);
  await renderVisao();
})();
