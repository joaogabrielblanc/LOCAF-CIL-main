// ── dashboard-afiliado.js ─────────────────────────────

// ── Autenticação ──────────────────────────────────────
const sess = DB.getSession();
if (!sess || sess.tipo !== 'afiliado') { location.href = 'login.html'; throw new Error('redirect'); }

document.getElementById('empNome').textContent    = sess.nome;
document.getElementById('subtituloEmp').textContent = `Bem-vindo, ${sess.nome}!`;

// ── Constantes ────────────────────────────────────────
const ICONS = {
  obra:'fa-hard-hat', organico:'fa-seedling', moveis:'fa-couch',
  gesso:'fa-palette', vidro:'fa-wine-glass', plastico:'fa-recycle'
};
const TIPO_L = {
  obra:'Obra', organico:'Orgânico', moveis:'Móveis',
  gesso:'Gesso', vidro:'Vidro', plastico:'Plástico'
};
const MN = ['Janeiro','Fevereiro','Março','Abril','Maio','Junho','Julho','Agosto','Setembro','Outubro','Novembro','Dezembro'];
const MA = ['Jan','Fev','Mar','Abr','Mai','Jun','Jul','Ago','Set','Out','Nov','Dez'];

// Status possíveis em ordem de progresso
const STATUS_FLOW  = ['pendente', 'a-caminho', 'entregue', 'recolhida'];
const STATUS_LABEL = {
  pendente:  'Pendente',
  'a-caminho':'A caminho',
  entregue:  'Entregue',
  recolhida: 'Recolhida',
  concluido: 'Concluído',
  cancelado: 'Cancelado'
};

// ── CAMADA DE DADOS ───────────────────────────────────
// Le do Azure SQL pela API. Mantem o mesmo formato que o
// painel ja esperava, com fallback para localStorage.
const Dados = {
  fonte: 'API Azure SQL',

  // Helpers compartilhados ficam em dados-comum.js
  _corpo:   (r) => DadosComum.corpo(r),
  _dataBR:  (v) => DadosComum.dataBR(v),
  _chaveMes: (v) => DadosComum.chaveMes(v),

  _pedidoDaApi(p) {
    return {
      id: String(p.id_pedido),
      id_pedido: p.id_pedido,
      status: p.status,
      data: Dados._dataBR(p.data_inicio),
      dataFim: p.data_fim ? Dados._dataBR(p.data_fim) : '',
      _mes: Dados._chaveMes(p.data_inicio),
      valor: Number.parseFloat(p.valor || 0),
      cacambaNome: p.cacamba || '-',
      tipo: p.tipo_cacamba || 'obra',
      cliente: p.cliente || '',
      endereco: p.endereco || '',
      emAtraso: p.em_atraso === 1 || p.em_atraso === true
    };
  },

  async pedidos() {
    if (window.ApiService) {
      try {
        const r = Dados._corpo(await ApiService.bd2Pedidos({ id_afiliado: sess.id, limit: 100 }));
        if (r.sucesso && Array.isArray(r.dados)) {
          this.fonte = 'API Azure SQL';
          return r.dados.map(Dados._pedidoDaApi);
        }
      } catch (e) {
        console.warn('[API] falha ao buscar pedidos do afiliado:', e);
      }
    }
    this.fonte = 'localStorage (API fora do ar)';
    const cMap = {};
    DB.getCacambas().forEach(c => (cMap[c.id] = c));
    return DB.getPedidos({ afiliadoId: sess.id }).map(p => {
      const c = cMap[p.cacambaId] || {};
      return { id: String(p.id), id_pedido: p.id_pedido, status: p.status,
               data: p.data, dataFim: p.dataFim || '', _mes: (p.data || '').substring(0, 7),
               valor: Number(p.valor || 0), cacambaNome: c.nome || '-', tipo: c.tipo || 'obra',
               cliente: p.clienteNome || '', endereco: p.endereco || '', emAtraso: false };
    });
  },

  async cacambas() {
    if (window.ApiService) {
      try {
        const r = await ApiService.getCacambasDoAfiliado(sess.id);
        if (r && r.sucesso && Array.isArray(r.cacambas)) {
          this.fonte = 'API Azure SQL';
          return r.cacambas.map(c => ({
            id: String(c.id_cacamba),
            nome: c.nome || 'Caçamba',
            tipo: c.tipo || 'obra',
            capacidade: c.capacidade || '',
            dimensoes: c.dimensoes || '',
            peso_max: c.peso_max || '',
            preco: Number.parseFloat(c.preco || 0),
            disponivel: c.disponivel !== false && c.disponivel !== 0,
            descricao: c.descricao || '',
            imagem: c.imagem || ''
          }));
        }
      } catch (e) {
        console.warn('[API] falha ao buscar cacambas do afiliado:', e);
      }
    }
    this.fonte = 'localStorage (API fora do ar)';
    return DB.getCacambas({ afiliadoId: sess.id }).map(c => ({ ...c, id: String(c.id), preco: Number(c.preco || 0) }));
  },

  // Quais cacambas estao locadas agora, pela view vw_cacambas_situacao.
  // Devolve um mapa id -> { pedido, livreEm } so com as ocupadas.
  async situacao() {
    const mapa = {};
    if (!window.ApiService) return mapa;
    try {
      const r = DadosComum.corpo(await ApiService.bd2Get('/cacambas/situacao', { id_afiliado: sess.id }));
      if (r.sucesso && Array.isArray(r.dados)) {
        r.dados.forEach(c => {
          if (c.tem_pedido_em_andamento) {
            mapa[String(c.id_cacamba)] = {
              pedido: c.pedido_atual,
              livreEm: c.livre_a_partir_de ? DadosComum.dataBR(c.livre_a_partir_de) : null
            };
          }
        });
      }
    } catch (e) {
      console.warn('[API] falha ao buscar situacao das cacambas:', e);
    }
    return mapa;
  },

  async cobertura() {
    if (window.ApiService) {
      try {
        const r = await ApiService.getCoberturaAfiliado(sess.id);
        if (r && r.sucesso && Array.isArray(r.cobertura)) return r.cobertura;
      } catch (e) {
        console.warn('[API] falha ao buscar cobertura:', e);
      }
    }
    return DB.getCobertura(sess.id);
  },

  // Mesmo formato de DB.getRelatorio, montado com dados do banco
  async relatorio() {
    const [pedidos, cacambas] = await Promise.all([this.pedidos(), this.cacambas()]);
    const meses = {}, statusCount = {};
    pedidos.forEach(p => {
      const m = p._mes;
      if (m) {
        if (!meses[m]) meses[m] = { receita: 0, pedidos: 0 };
        if (p.status !== 'cancelado') meses[m].receita += p.valor;
        meses[m].pedidos++;
      }
      statusCount[p.status] = (statusCount[p.status] || 0) + 1;
    });
    return {
      totalReceita:     pedidos.filter(p => p.status !== 'cancelado').reduce((s, p) => s + p.valor, 0),
      totalPedidos:     pedidos.length,
      pedidosAtivos:    pedidos.filter(p => ['a-caminho', 'entregue'].includes(p.status)).length,
      pedidosPendentes: pedidos.filter(p => p.status === 'pendente').length,
      cacambasAtivas:   cacambas.filter(c => c.disponivel).length,
      totalCacambas:    cacambas.length,
      mensais: meses, statusCount
    };
  }
};

// ── Toast ──────────────────────────────────────────────
function toast(msg, dur = 2400) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.add('show');
  setTimeout(() => el.classList.remove('show'), dur);
}

// ── Logout ─────────────────────────────────────────────
function sair() {
  DB.logout();
  location.href = '../../index.html';
}  

// ── Navegação ──────────────────────────────────────────
function showPage(id, btn) {
  document.querySelectorAll('.page').forEach(p => p.classList.remove('active'));
  document.querySelectorAll('.nav-item').forEach(b => b.classList.remove('active'));
  document.getElementById('page-' + id).classList.add('active');
  if (btn) btn.classList.add('active');
  if (id === 'overview')  void renderOverview();
  if (id === 'pedidos')   void renderPedidos();
  if (id === 'relatorio') void renderRelatorio();
  if (id === 'cacambas')  void renderCacambas();
  if (id === 'cobertura') void renderCobertura();
}

// ── VISÃO GERAL ────────────────────────────────────────
let chR, chS;
async function renderOverview() {
  const rel = await Dados.relatorio();
  document.getElementById('statsGrid').innerHTML = `
    <div class="stat-card"><div class="stat-icon si-green"><i class="fas fa-dollar-sign"></i></div><div class="stat-info"><div class="s-lbl">Receita Total</div><div class="s-val">R$ ${rel.totalReceita.toLocaleString('pt-BR')}</div></div></div>
    <div class="stat-card"><div class="stat-icon si-blue"><i class="fas fa-clipboard-list"></i></div><div class="stat-info"><div class="s-lbl">Pedidos</div><div class="s-val">${rel.totalPedidos}</div></div></div>
    <div class="stat-card"><div class="stat-icon si-orange"><i class="fas fa-truck"></i></div><div class="stat-info"><div class="s-lbl">Pendentes</div><div class="s-val">${rel.pedidosPendentes}</div></div></div>
    <div class="stat-card"><div class="stat-icon si-purple"><i class="fas fa-dumpster"></i></div><div class="stat-info"><div class="s-lbl">Caçambas Ativas</div><div class="s-val">${rel.cacambasAtivas}/${rel.totalCacambas}</div></div></div>
  `;

  const ms  = Object.keys(rel.mensais).sort((a, b) => a.localeCompare(b)); // chaves "AAAA-MM"
  const lb  = ms.map(m => { const [y, o] = m.split('-'); return MA[+o-1] + ' ' + y.slice(2); });
  const rv  = ms.map(m => rel.mensais[m].receita);

  if (chR) chR.destroy();
  chR = new Chart(document.getElementById('chartReceita'), {
    type: 'line',
    data: { labels: lb, datasets: [{ label: 'Receita', data: rv, borderColor: '#2d5a3d', backgroundColor: 'rgba(45, 90, 61,.1)', tension: .4, fill: true, pointBackgroundColor: '#2d5a3d' }] },
    options: { responsive: true, plugins: { legend: { display: false } }, scales: { y: { beginAtZero: true, ticks: { callback: v => 'R$' + v } } } }
  });

  const sc = rel.statusCount || {};
  if (chS) chS.destroy();
  chS = new Chart(document.getElementById('chartStatus'), {
    type: 'doughnut',
    data: { labels: ['Concluídos', 'Em andamento', 'Pendentes'], datasets: [{ data: [(sc.concluido||0)+(sc.recolhida||0), (sc['a-caminho']||0)+(sc.entregue||0), sc.pendente||0], backgroundColor: ['#6c757d', '#2d5a3d', '#f59e0b'], borderWidth: 0 }] },
    options: { responsive: true, plugins: { legend: { position: 'bottom' } }, cutout: '65%' }
  });
}

// ── PEDIDOS ────────────────────────────────────────────
async function renderPedidos() {
  const tbody = document.getElementById('tbodyPedidos');
  tbody.innerHTML = '<tr><td colspan="6" style="text-align:center;padding:28px;color:#bbb;"><i class="fas fa-spinner fa-spin"></i> Carregando pedidos do banco...</td></tr>';

  const filtro = document.getElementById('filtroStatus').value;
  let pedidos  = await Dados.pedidos();
  if (filtro) pedidos = pedidos.filter(p => p.status === filtro);

  tbody.innerHTML = pedidos.length
    ? pedidos.map((p, idx) => {
        const numId = p.id_pedido || (p.id && !Number.isNaN(Number(p.id)) ? p.id : (idx + 1));
        const numExibicao = String(numId).padStart(3, '0');
        // Cancelado nao entra no fluxo editavel do select
        const cancelado = p.status === 'cancelado';
        const opts = [...STATUS_FLOW, 'concluido'].map(s =>
          `<option value="${s}" ${p.status === s ? 'selected' : ''}>${STATUS_LABEL[s]}</option>`
        ).join('');
        const celulaStatus = cancelado
          ? `<span class="status-select cancelado" style="display:inline-block;padding:6px 10px;">Cancelado</span>`
          : `<select class="status-select ${p.status}" data-id="${p.id}" onchange="void alterarStatus(this)">${opts}</select>`;
        return `<tr>
          <td><b style="font-family:monospace;font-size:12px;">#${numExibicao}</b></td>
          <td><i class="fas ${ICONS[p.tipo]||'fa-dumpster'}" style="color:#2d5a3d;margin-right:5px;"></i>${p.cacambaNome}${p.cliente ? '<div style="font-size:11px;color:#888;">' + p.cliente + '</div>' : ''}</td>
          <td>${p.data}${p.dataFim ? ' → ' + p.dataFim : ''}${p.emAtraso ? '<div style="font-size:11px;color:#c0392b;font-weight:700;"><i class="fas fa-triangle-exclamation"></i> em atraso</div>' : ''}</td>
          <td style="font-size:12px;color:#555;">${p.endereco || '-'}</td>
          <td><b>R$ ${p.valor.toLocaleString('pt-BR')}</b></td>
          <td>${celulaStatus}</td>
        </tr>`;
      }).join('')
    : '<tr><td colspan="6" style="text-align:center;padding:28px;color:#bbb;">Nenhum pedido encontrado.</td></tr>';
}

// ── ALTERAR STATUS DO PEDIDO ───────────────────────────
async function alterarStatus(sel) {
  const id         = sel.dataset.id;
  const novoStatus = sel.value;
  const anterior   = sel.className.replace('status-select ', '').trim();

  // O banco nao tem "recolhida": o fluxo encerra em "concluido"
  const statusBanco = novoStatus === 'recolhida' ? 'concluido' : novoStatus;

  sel.disabled = true;
  let aplicado = null;
  let avisos = [];

  if (window.ApiService) {
    try {
      // sp_atualizar_status_pedido + trigger de historico
      const r = Dados._corpo(await ApiService.bd2AtualizarStatus(id, statusBanco));
      if (r.sucesso) {
        aplicado = r.dado ? r.dado.status : statusBanco;
        avisos   = Array.isArray(r.avisos) ? r.avisos : [];
      } else if (r.erro) {
        sel.disabled = false;
        sel.value = anterior;
        sel.className = `status-select ${anterior}`;
        toast('Não foi possível mudar o status: ' + r.erro, 4200);
        return;
      }
    } catch (e) {
      console.warn('[API] falha ao atualizar status:', e);
    }
  }

  if (!aplicado) {
    // Fallback local
    const pedido = DB.atualizarStatusPedido(id, novoStatus);
    sel.disabled = false;
    if (!pedido) { sel.value = anterior; sel.className = `status-select ${anterior}`; return; }
    aplicado = pedido.status;
  }

  sel.disabled = false;
  // Atualizar visual do select
  sel.value     = aplicado;
  sel.className = `status-select ${aplicado}`;

  const msgs = {
    'a-caminho': '🚚 Pedido marcado como "A caminho"!',
    entregue:    '✅ Caçamba entregue!',
    recolhida:   '✔ Recolhida — pedido concluído!',
    concluido:   '✔ Pedido concluído!',
    pendente:    '⏳ Pedido voltou para pendente.'
  };

  // Aviso do trigger tem prioridade sobre a mensagem padrao
  if (avisos.length) {
    toast(avisos[0], 4200);
  } else {
    toast(msgs[novoStatus] || '✅ Status atualizado!');
  }

  // Atualizar overview se estiver visível
  if (document.getElementById('page-overview').classList.contains('active')) {
    void renderOverview();
  }
}

// ── RELATÓRIO ──────────────────────────────────────────
let chP, chA;
async function renderRelatorio() {
  const rel = await Dados.relatorio();
  const tm  = rel.totalPedidos > 0 ? Math.round(rel.totalReceita / rel.totalPedidos) : 0;

  document.getElementById('relStats').innerHTML = `
    <div class="stat-card"><div class="stat-icon si-green"><i class="fas fa-dollar-sign"></i></div><div class="stat-info"><div class="s-lbl">Receita Total</div><div class="s-val">R$ ${rel.totalReceita.toLocaleString('pt-BR')}</div></div></div>
    <div class="stat-card"><div class="stat-icon si-blue"><i class="fas fa-ticket-alt"></i></div><div class="stat-info"><div class="s-lbl">Ticket Médio</div><div class="s-val">R$ ${tm.toLocaleString('pt-BR')}</div></div></div>
    <div class="stat-card"><div class="stat-icon si-orange"><i class="fas fa-hourglass-half"></i></div><div class="stat-info"><div class="s-lbl">Pendentes</div><div class="s-val">${rel.pedidosPendentes}</div></div></div>
    <div class="stat-card"><div class="stat-icon si-purple"><i class="fas fa-check-circle"></i></div><div class="stat-info"><div class="s-lbl">Concluídos</div><div class="s-val">${(rel.statusCount && (rel.statusCount.concluido || 0)) + (rel.statusCount && (rel.statusCount.recolhida || 0))}</div></div></div>
  `;

  const ms  = Object.keys(rel.mensais).sort((a, b) => a.localeCompare(b)); // chaves "AAAA-MM"
  const lb  = ms.map(m => { const [, o] = m.split('-'); return MA[+o-1]; });
  const pv  = ms.map(m => rel.mensais[m].pedidos);
  const rv  = ms.map(m => rel.mensais[m].receita);
  let ac = 0;
  const av  = rv.map(r => (ac += r, ac));

  if (chP) chP.destroy();
  chP = new Chart(document.getElementById('chartPedMes'), {
    type: 'bar',
    data: { labels: lb, datasets: [{ label: 'Pedidos', data: pv, backgroundColor: '#2d5a3d', borderRadius: 6 }] },
    options: { responsive: true, plugins: { legend: { display: false } }, scales: { y: { beginAtZero: true, ticks: { stepSize: 1 } } } }
  });
  if (chA) chA.destroy();
  chA = new Chart(document.getElementById('chartRecAcum'), {
    type: 'line',
    data: { labels: lb, datasets: [{ label: 'Receita', data: av, borderColor: '#2d5a3d', backgroundColor: 'rgba(45, 90, 61,.08)', tension: .4, fill: true }] },
    options: { responsive: true, plugins: { legend: { display: false } }, scales: { y: { ticks: { callback: v => 'R$' + v } } } }
  });

  document.getElementById('tbodyRel').innerHTML = ms.length
    ? ms.slice().reverse().map(m => {
        const d = rel.mensais[m], [y, o] = m.split('-');
        const tk = d.pedidos > 0 ? Math.round(d.receita / d.pedidos) : 0;
        return `<tr><td>${MN[+o-1]} ${y}</td><td>${d.pedidos}</td><td><b>R$ ${d.receita.toLocaleString('pt-BR')}</b></td><td>R$ ${tk.toLocaleString('pt-BR')}</td></tr>`;
      }).join('')
    : '<tr><td colspan="4" style="text-align:center;color:#bbb;padding:20px;">Sem dados ainda.</td></tr>';
}

// ── CAÇAMBAS ───────────────────────────────────────────
async function renderCacambas() {
  const grid = document.getElementById('cacambaGrid');
  grid.innerHTML = '<div class="empty-g"><i class="fas fa-spinner fa-spin" style="color:#2d5a3d;"></i>Carregando caçambas do banco...</div>';
  const [lista, cob, situacao] = await Promise.all([Dados.cacambas(), Dados.cobertura(), Dados.situacao()]);

  document.getElementById('alertaCobCacamba').style.display = cob.length ? 'none' : 'inline-flex';

  const cobTxt = cob.length
    ? cob.map(c => `${c.cidade}${c.bairro ? ', ' + c.bairro : ''}${c.cep_inicio && c.cep_fim ? ' (' + c.cep_inicio + '–' + c.cep_fim + ')' : ''}`).join(' · ')
    : 'Nenhuma área de entrega definida';

  document.getElementById('cacambaGrid').innerHTML = lista.length
    ? lista.map(c => {
      // "Pausada" e escolha da empresa; "Locada" vem do banco, da view de situacao
      const ocupada = situacao[String(c.id)];
      let selo = { classe: 'on', texto: 'Disponível' };
      if (!c.disponivel) selo = { classe: 'off', texto: 'Pausada' };
      else if (ocupada) selo = { classe: 'off', texto: 'Locada' };
      return `
      <div class="cacamba-card ${c.disponivel ? '' : 'inativa'}">
        <div class="cc-img-area">
          ${c.imagem ? `<img src="${c.imagem}" onerror="this.style.display='none'">` : `<i class="fas ${ICONS[c.tipo]||'fa-dumpster'}"></i>`}
          <span class="cc-tipo-badge">${TIPO_L[c.tipo] || c.tipo}</span>
          <span class="cc-disp-badge ${selo.classe}">${selo.texto}</span>
        </div>
        <div class="cc-body">
          <div class="cc-nome">${c.nome}</div>
          <div class="cc-specs">
            <div class="spec"><div class="k">Capacidade</div><div class="v">${c.capacidade || '—'}</div></div>
            <div class="spec"><div class="k">Dimensões</div><div class="v" style="font-size:11px;">${c.dimensoes || '—'}</div></div>
            <div class="spec"><div class="k">Peso máx.</div><div class="v">${c.peso_max || '—'}</div></div>
            <div class="spec"><div class="k">Preço/sem</div><div class="v">R$ ${(c.preco||0).toLocaleString('pt-BR')}</div></div>
          </div>
          ${ocupada ? `<div class="cc-cobertura" style="color:#8a6d00;"><i class="fas fa-truck-ramp-box"></i><span>Locada no pedido #${String(ocupada.pedido).padStart(3, '0')}${ocupada.livreEm ? ' · livre a partir de ' + ocupada.livreEm : ''}</span></div>` : ''}
          <div class="cc-cobertura"><i class="fas fa-map-marker-alt"></i><span>${cobTxt}</span></div>
          <div class="cc-desc">${c.descricao || ''}</div>
          <div style="display:flex;align-items:center;justify-content:space-between;">
            <div class="cc-preco">R$ ${(c.preco||0).toLocaleString('pt-BR')}<span>/semana</span></div>
          </div>
          <div class="cc-actions">
            <button class="btn-sm btn-edit" onclick="void abrirModal('${c.id}')"><i class="fas fa-edit"></i> Editar</button>
            <button class="btn-sm btn-tog"  onclick="void toggleDisp('${c.id}')">${c.disponivel ? '<i class="fas fa-pause"></i> Pausar' : '<i class="fas fa-play"></i> Ativar'}</button>
            <button class="btn-sm btn-del"  onclick="void delCacamba('${c.id}')"><i class="fas fa-trash"></i></button>
          </div>
        </div>
      </div>`;
    })
    .join('')
    : `<div class="empty-g"><i class="fas fa-dumpster" style="color:#ccc;"></i>Nenhuma caçamba cadastrada.<br>Clique em "Nova Caçamba" para começar.</div>`;
}

// ── MODAL CAÇAMBA ──────────────────────────────────────
async function abrirModal(id) {
  document.getElementById('modalTitulo').textContent = id ? 'Editar Caçamba' : 'Nova Caçamba';
  document.getElementById('editId').value = id || '';

  if (id) {
    const lista = await Dados.cacambas();
    const c = lista.find(x => String(x.id) === String(id))
      || (typeof DB !== 'undefined' ? DB.getCacambaById(id) : null);
    if (!c) { toast('Caçamba não encontrada.'); return; }
    document.getElementById('fNome').value  = c.nome || '';
    document.getElementById('fTipo').value  = c.tipo || 'obra';
    document.getElementById('fCap').value   = c.capacidade || '';
    document.getElementById('fDim').value   = c.dimensoes || '';
    document.getElementById('fPeso').value  = c.peso_max || '';
    document.getElementById('fPreco').value = c.preco || '';
    document.getElementById('fDesc').value  = c.descricao || '';
    document.getElementById('fImg').value   = c.imagem || '';
    document.getElementById('fDisp').checked = c.disponivel !== false;
  } else {
    ['fNome','fCap','fDim','fPeso','fPreco','fDesc','fImg'].forEach(i => document.getElementById(i).value = '');
    document.getElementById('fTipo').value = 'obra';
    document.getElementById('fDisp').checked = true;
  }

  const cob = await Dados.cobertura();
  document.getElementById('cobAlerta').style.display = cob.length ? 'none' : 'block';
  document.getElementById('cobInfo').style.display   = cob.length ? 'block' : 'none';
  if (cob.length) {
    document.getElementById('cobInfo').innerHTML = `<i class="fas fa-map-marker-alt" style="margin-right:5px;"></i>Ficará visível em: <strong>${cob.map(c => `${c.cidade} — ${c.estado}`).join(', ')}</strong>`;
    document.getElementById('cobTags').innerHTML = cob.map(c => `<span class="cov-tag"><i class="fas fa-map-marker-alt"></i>${c.cidade}${c.estado ? ' – ' + c.estado : ''}</span>`).join('');
  } else {
    document.getElementById('cobTags').innerHTML = '<span style="font-size:12px;color:#bbb;">Nenhuma região cadastrada ainda.</span>';
  }
  document.getElementById('modalCacamba').classList.add('open');
}

function fecharModal() { document.getElementById('modalCacamba').classList.remove('open'); }
document.getElementById('modalCacamba').addEventListener('click', e => {
  if (e.target === document.getElementById('modalCacamba')) fecharModal();
});

async function salvarCacamba() {
  const id    = document.getElementById('editId').value;
  const nome  = document.getElementById('fNome').value.trim();
  const preco = Number.parseFloat(document.getElementById('fPreco').value);
  if (!nome)          { alert('Informe o nome da caçamba.'); return; }
  if (!preco || preco <= 0) { alert('Informe um preço válido.'); return; }

  const dados = {
    id: id || undefined,
    afiliadoId: sess.id,
    id_afiliado: sess.id,
    afiliadoEmail: sess.email,
    nome,
    tipo: document.getElementById('fTipo').value,
    capacidade: document.getElementById('fCap').value,
    dimensoes:  document.getElementById('fDim').value,
    peso_max:   document.getElementById('fPeso').value,
    preco,
    descricao: document.getElementById('fDesc').value,
    imagem: document.getElementById('fImg').value || null,
    disponivel: document.getElementById('fDisp').checked
  };

  // 1. Gravar no Azure SQL: PUT quando esta editando, POST quando e nova
  let gravou = false;
  let erro   = null;
  if (window.ApiService) {
    try {
      const resApi = id
        ? await ApiService.atualizarCacamba(id, dados)
        : await ApiService.criarCacamba(dados);
      if (resApi && resApi.sucesso) {
        gravou = true;
      } else if (resApi && resApi.erro) {
        erro = resApi.erro;
      }
    } catch (errApi) {
      console.warn('[API] falha ao salvar cacamba:', errApi);
      erro = errApi.message;
    }
  }

  if (!gravou) {
    toast('Não foi possível salvar no banco' + (erro ? ': ' + erro : '.'), 4500);
    return;
  }

  fecharModal();
  await renderCacambas();
  toast(id ? '✅ Caçamba atualizada no banco!' : '✅ Caçamba cadastrada no banco!');
}

async function toggleDisp(id) {
  const lista = await Dados.cacambas();
  const c = lista.find(x => String(x.id) === String(id));
  if (!c) { toast('Caçamba não encontrada.'); return; }
  const novo = !c.disponivel;

  if (window.ApiService) {
    try {
      const r = await ApiService.atualizarCacamba(id, { disponivel: novo });
      if (r && r.sucesso) {
        await renderCacambas();
        toast(novo ? '✅ Caçamba ativada no banco!' : '⏸ Caçamba pausada no banco.');
        return;
      }
      if (r && r.erro) { toast('Não foi possível alterar: ' + r.erro, 4200); return; }
    } catch (e) {
      console.warn('[API] falha ao alternar disponibilidade:', e);
    }
  }

  // Fallback local
  const cl = DB.getCacambaById(id);
  if (cl) { cl.disponivel = novo; DB.salvarCacamba(cl); }
  await renderCacambas();
  toast(novo ? '✅ Caçamba ativada!' : '⏸ Caçamba pausada.');
}

async function delCacamba(id) {
  if (!confirm('Remover esta caçamba?')) return;

  if (window.ApiService) {
    try {
      const r = await ApiService.removerCacamba(id);
      if (r && r.sucesso) {
        await renderCacambas();
        toast('🗑 Caçamba removida do banco.');
        return;
      }
      if (r && r.erro) { toast(r.erro, 5000); return; }
    } catch (e) {
      console.warn('[API] falha ao remover cacamba:', e);
    }
  }

  DB.deletarCacamba(id);
  await renderCacambas();
  toast('🗑 Caçamba removida.');
}

// ── COBERTURA (Área de Entrega) ────────────────────────
async function renderCobertura() {
  const cob = await Dados.cobertura();
  document.getElementById('covList').innerHTML = cob.length
    ? cob.map((c, i) => `
      <div class="cov-item">
        <div class="cov-ico"><i class="fas fa-map-marker-alt"></i></div>
        <div class="cov-info">
          <div class="cov-cidade">${c.cidade}${c.estado ? ' — ' + c.estado : ''}${c.bairro ? ' · ' + c.bairro : ''}</div>
          <div class="cov-detalhe">${c.cep_inicio && c.cep_fim ? `Faixa de CEP: ${c.cep_inicio} até ${c.cep_fim}` : 'Cobertura por cidade/estado'}</div>
        </div>
        <button class="btn-rem" onclick="void remCob(${i})"><i class="fas fa-trash"></i> Remover</button>
      </div>`)
    .join('')
    : `<div class="empty"><i class="fas fa-map"></i>Nenhuma região cadastrada ainda.</div>`;
}

async function addCobertura() {
  const cidade = document.getElementById('covCidade').value.trim();
  const estado = document.getElementById('covEstado').value.trim().toUpperCase();
  const bairro = document.getElementById('covBairro').value.trim();
  const ini    = document.getElementById('covIni').value.trim();
  const fim    = document.getElementById('covFim').value.trim();
  if (!cidade || !estado) { alert('Cidade e Estado são obrigatórios.'); return; }

  const cob = await Dados.cobertura();
  if (cob.some(c => (c.cidade||'').toLowerCase() === cidade.toLowerCase()
                 && (c.estado||'').toLowerCase() === estado.toLowerCase()
                 && (c.bairro || '') === bairro)) {
    alert('Esta região já está cadastrada.'); return;
  }

  const regiao = { cidade, estado, bairro, cep_inicio: ini, cep_fim: fim };
  let gravou = false;
  if (window.ApiService) {
    try {
      const r = await ApiService.addCoberturaAfiliado(sess.id, regiao);
      gravou = !!(r && r.sucesso);
      if (r && !r.sucesso && r.erro) { toast(r.erro, 4200); return; }
    } catch (e) {
      console.warn('[API] falha ao gravar cobertura:', e);
    }
  }
  if (!gravou) {
    const local = DB.getCobertura(sess.id);
    local.push(regiao);
    DB.salvarCobertura(sess.id, local);
  }

  ['covCidade','covEstado','covBairro','covIni','covFim','cepLookup'].forEach(id => document.getElementById(id).value = '');
  document.getElementById('lkRes').textContent = '';
  document.getElementById('lkRes').className   = 'lk-res';
  await renderCobertura();
  toast(gravou ? '✅ Região gravada no banco!' : '✅ Região adicionada!');
}

async function remCob(i) {
  const cob = await Dados.cobertura();
  const alvo = cob[i];
  let removeu = false;

  if (window.ApiService && alvo) {
    try {
      // No banco a remocao e pelo id_cobertura; no mock, pelo indice
      const chave = alvo.id_cobertura !== undefined ? alvo.id_cobertura : i;
      const r = await ApiService.delCoberturaAfiliado(sess.id, chave);
      removeu = !!(r && r.sucesso);
      if (r && !r.sucesso && r.erro) { toast(r.erro, 4200); return; }
    } catch (e) {
      console.warn('[API] falha ao remover cobertura:', e);
    }
  }
  if (!removeu) {
    const local = DB.getCobertura(sess.id);
    local.splice(i, 1);
    DB.salvarCobertura(sess.id, local);
  }

  await renderCobertura();
  toast(removeu ? '🗑 Região removida do banco.' : '🗑 Região removida.');
}

// ── VIACEP ─────────────────────────────────────────────
function fmtCep(el) {
  let v = el.value.replace(/\D/g, '');
  if (v.length > 5) v = v.slice(0, 5) + '-' + v.slice(5, 8);
  el.value = v;
}
['cepLookup','covIni','covFim'].forEach(id => {
  document.getElementById(id).addEventListener('input', function () { fmtCep(this); });
});
document.getElementById('cepLookup').addEventListener('keydown', e => e.key === 'Enter' && lookupCep());

async function lookupCep() {
  const cep = document.getElementById('cepLookup').value.replace(/\D/g, '');
  const el  = document.getElementById('lkRes');
  if (cep.length !== 8) { el.textContent = 'CEP deve ter 8 dígitos.'; el.className = 'lk-res err'; return; }
  el.textContent = 'Consultando...'; el.className = 'lk-res';
  try {
    const r = await fetch(`https://viacep.com.br/ws/${cep}/json/`);
    const d = await r.json();
    if (d.erro) { el.textContent = 'CEP não encontrado.'; el.className = 'lk-res err'; return; }
    document.getElementById('covCidade').value = d.localidade || '';
    document.getElementById('covEstado').value = d.uf || '';
    if (d.bairro) document.getElementById('covBairro').value = d.bairro;
    el.textContent = `✅ ${d.logradouro ? d.logradouro + ', ' : ''}${d.bairro ? d.bairro + ' — ' : ''}${d.localidade} / ${d.uf}`;
    el.className = 'lk-res ok';
  } catch (e) {
    el.textContent = 'Erro ao consultar. Verifique sua conexão.'; el.className = 'lk-res err';
  }
}

// ── INIT ───────────────────────────────────────────────
// Mesma correcao do painel do cliente: a sessao precisa do id do banco.
void (async function iniciar() {
  await DadosComum.garantirIdDoBanco(sess);
  await renderOverview();
})();
