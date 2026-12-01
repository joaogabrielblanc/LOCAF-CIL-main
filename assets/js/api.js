// assets/js/api.js
// ─────────────────────────────────────────────────────────────
// Camada de integracao com o Backend Node.js / Express / Azure SQL Server
// Detecta automaticamente se o front está sendo servido pelo próprio
// backend (porta 3001) ou por servidor externo/Live Server (ex: 5500).
// ─────────────────────────────────────────────────────────────

// Detecta dinamicamente a URL base da API:
// - Se window.API_BASE_URL estiver definido manualmente, usa-o.
// - Se estiver no Live Server local (ex: porta 5500) ou abrindo direto por arquivo (file:), aponta para o backend local (porta 3001).
// - Se estiver na Vercel (produção/preview) ou rodando direto pelo backend Express (porta 3001), usa '/api'.
const isFileProtocol = window.location.protocol === 'file:';
const isLocalDev = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';
const isLiveServer = isLocalDev && window.location.port !== '3001' && window.location.port !== '';

const API_BASE_URL = window.API_BASE_URL || (
  (isLiveServer || isFileProtocol)
    ? 'http://localhost:3001/api'
    : '/api'
);

const ApiService = {
  baseUrl: API_BASE_URL,
  apiOnline: false,

  // Helper para requisições fetch com timeout e tratamento de erro
  async request(endpoint, options = {}) {
    const url = `${this.baseUrl}${endpoint.startsWith('/') ? endpoint : '/' + endpoint}`;
    const token = localStorage.getItem('lf_token') || sessionStorage.getItem('lf_token');

    const headers = {
      'Content-Type': 'application/json',
      ...(token ? { 'Authorization': `Bearer ${token}` } : {}),
      ...options.headers
    };

    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 6000); // 6s timeout

      const res = await fetch(url, {
        ...options,
        headers,
        signal: controller.signal
      });
      clearTimeout(timeoutId);

      this.apiOnline = true;
      const data = await res.json();
      return { ok: res.ok, status: res.status, data };
    } catch (err) {
      console.warn(`[API] Falha de comunicação com ${url}:`, err.message);
      this.apiOnline = false;
      return { ok: false, status: 0, erro: err.message, data: null };
    }
  },

  // ── Checagem de Conexão e Banco ──────────────────────────
  async checkHealth() {
    const res = await this.request('/health');
    if (!res.ok) return { online: false };
    const banco = await this.request('/teste-banco');
    return {
      online: true,
      bancoConectado: banco.ok && banco.data?.sucesso === true,
      info: res.data
    };
  },

  // ── CONSULTAS COMPLEXAS DO TRABALHO (Azure SQL Server) ───

  /**
   * 1. Consulta Complexa de Pedidos (com 4 JOINs e Paginação)
   * @param {number} page - número da página (inicia em 1)
   * @param {number} limit - itens por página (default: 10)
   * @param {string} [status] - filtro opcional por status
   */
  async getPedidos(page = 1, limit = 10, status = null, ordem = 'asc') {
    let endpoint = `/pedidos/consulta?page=${page}&limit=${limit}&ordem=${ordem}`;
    if (status && status !== 'todos') {
      endpoint += `&status=${encodeURIComponent(status)}`;
    }
    const res = await this.request(endpoint);
    return res.data;
  },

  /**
   * 2. Consulta de Clientes (com agregação COUNT(pedidos))
   */
  async getClientes() {
    const res = await this.request('/clientes/consulta');
    return res.data;
  },

  /**
   * 3. Consulta de Afiliados/Empresas (com agregação COUNT caçambas e pedidos)
   */
  async getAfiliados() {
    const res = await this.request('/afiliados/consulta');
    return res.data;
  },

  /**
   * 4. Consulta de Caçambas (com JOIN em afiliados)
   */
  async getCacambas() {
    const res = await this.request('/cacambas/consulta');
    return res.data;
  },

  /**
   * 5. Estatísticas Gerais (Subconsultas escalares e somas)
   */
  async getEstatisticas() {
    const res = await this.request('/estatisticas/consulta');
    return res.data;
  },

  /**
   * Detalhes por ID
   */
  async getPedidoPorId(id) {
    const res = await this.request(`/pedidos/consulta/${id}`);
    return res.data;
  },

  async getClientePorId(id) {
    const res = await this.request(`/clientes/consulta/${id}`);
    return res.data;
  },

  async getAfiliadoPorId(id) {
    const res = await this.request(`/afiliados/consulta/${id}`);
    return res.data;
  },

  // ── CAMADA BD2: funções, views, procedures e triggers (/api/bd2) ──
  // Todas devolvem { ok, status, data } para a tela poder mostrar a
  // mensagem que o banco devolve quando uma procedure/trigger barra algo.

  _qs(params = {}) {
    const q = Object.entries(params)
      .filter(([, v]) => v !== undefined && v !== null && v !== '')
      .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
      .join('&');
    return q ? `?${q}` : '';
  },

  bd2Get(caminho, params) {
    return this.request(`/bd2${caminho}${this._qs(params)}`);
  },

  bd2Post(caminho, corpo = {}, metodo = 'POST') {
    return this.request(`/bd2${caminho}`, { method: metodo, body: JSON.stringify(corpo) });
  },

  // Funções
  bd2CacambasDisponiveis: (f)          => ApiService.bd2Get('/cacambas/disponiveis', f),
  bd2ValorEstimado: (f)                => ApiService.bd2Get('/cacambas/valor-estimado', f),
  bd2FaturamentoAfiliado: (id, f)      => ApiService.bd2Get(`/afiliados/${id}/faturamento`, f),
  bd2ResumoMensal: (id, ano)           => ApiService.bd2Get(`/afiliados/${id}/resumo-mensal`, { ano }),
  // Views
  bd2Pedidos: (f)                      => ApiService.bd2Get('/pedidos', f),
  bd2Desempenho: ()                    => ApiService.bd2Get('/afiliados/desempenho'),
  bd2FaturamentoMensal: (idAfiliado)   => ApiService.bd2Get('/faturamento-mensal', { id_afiliado: idAfiliado }),
  bd2ClientesSemPedidos: ()            => ApiService.bd2Get('/clientes/sem-pedidos'),
  bd2CacambasAcimaMedia: ()            => ApiService.bd2Get('/cacambas/acima-media'),
  bd2Ranking: (tipo)                   => ApiService.bd2Get('/cacambas/ranking', { tipo }),
  bd2Situacao: (idAfiliado)            => ApiService.bd2Get('/cacambas/situacao', { id_afiliado: idAfiliado }),
  // Auditoria dos triggers
  bd2HistoricoPedido: (id)             => ApiService.bd2Get(`/pedidos/${id}/historico`),
  bd2HistoricoPreco: (id)              => ApiService.bd2Get(`/cacambas/${id}/historico-preco`),
  // Subconsultas
  bd2ClientesAcimaMedia: ()            => ApiService.bd2Get('/clientes/acima-media'),
  bd2AfiliadosOciosos: ()              => ApiService.bd2Get('/afiliados/ociosos'),
  bd2TipoPorCidade: ()                 => ApiService.bd2Get('/relatorios/tipo-por-cidade'),
  // Procedures
  bd2CriarPedido: (dados)              => ApiService.bd2Post('/pedidos', dados),
  bd2AtualizarStatus: (id, status, obs) => ApiService.bd2Post(`/pedidos/${id}/status`, { status, observacao: obs }, 'PATCH'),
  bd2CancelarPedido: (id, motivo)      => ApiService.bd2Post(`/pedidos/${id}/cancelar`, { motivo }),
  bd2ReajustarPrecos: (id, percentual, tipo) => ApiService.bd2Post(`/afiliados/${id}/reajuste`, { percentual, tipo }),
  bd2DesativarAfiliado: (id)           => ApiService.bd2Post(`/afiliados/${id}/desativar`),
  bd2ConcluirVencidos: (dias)          => ApiService.bd2Post('/rotinas/concluir-vencidos', { dias_tolerancia: dias }),

  // ── AUTENTICAÇÃO E CONTROLE ──────────────────────────────
  async loginAdmin(email, senha) {
    const res = await this.request('/auth/login/admin', {
      method: 'POST',
      body: JSON.stringify({ email, senha })
    });
    return res.data;
  },

  async loginCliente(email, senha) {
    const res = await this.request('/auth/login/cliente', {
      method: 'POST',
      body: JSON.stringify({ email, senha })
    });
    return res.data;
  },

  async loginAfiliado(email, senha) {
    const res = await this.request('/auth/login/afiliado', {
      method: 'POST',
      body: JSON.stringify({ email, senha })
    });
    return res.data;
  },

  async cadastroCliente(dados) {
    const res = await this.request('/auth/cadastro/cliente', {
      method: 'POST',
      body: JSON.stringify(dados)
    });
    return res.data;
  },

  async cadastroAfiliado(dados) {
    const res = await this.request('/auth/cadastro/afiliado', {
      method: 'POST',
      body: JSON.stringify(dados)
    });
    return res.data;
  },

  // ── INSERÇÃO NO BANCO DE DADOS NEON (POSTGRESQL) ─────────
  // Usuario logado, lido do banco pelo token
  async meuUsuario() {
    const res = await this.request('/auth/me');
    return res.data;
  },

  // ── Admin: exclusao e desativacao de pessoas no banco ────
  async atualizarClienteAdmin(id, dados) {
    const res = await this.request(`/admin/clientes/${id}`, { method: 'PUT', body: JSON.stringify(dados) });
    return res.data;
  },

  async atualizarAfiliadoAdmin(id, dados) {
    const res = await this.request(`/admin/afiliados/${id}`, { method: 'PUT', body: JSON.stringify(dados) });
    return res.data;
  },

  async excluirClienteAdmin(id) {
    const res = await this.request(`/admin/clientes/${id}`, { method: 'DELETE' });
    return res.data;
  },

  async excluirAfiliadoAdmin(id) {
    const res = await this.request(`/admin/afiliados/${id}`, { method: 'DELETE' });
    return res.data;
  },

  async desativarClienteAdmin(id, motivo) {
    const res = await this.request(`/admin/clientes/${id}/desativar`, {
      method: 'POST',
      body: JSON.stringify({ motivo: motivo || null })
    });
    return res.data;
  },

  async desativarAfiliadoAdmin(id) {
    const res = await this.request(`/admin/afiliados/${id}/desativar`, { method: 'POST', body: '{}' });
    return res.data;
  },

  // ── Area de cobertura e cacambas do afiliado logado ──────
  async getCoberturaAfiliado(idAfiliado) {
    const res = await this.request(`/afiliados/${idAfiliado}/cobertura`);
    return res.data;
  },

  async addCoberturaAfiliado(idAfiliado, regiao) {
    const res = await this.request(`/afiliados/${idAfiliado}/cobertura`, {
      method: 'POST',
      body: JSON.stringify(regiao)
    });
    return res.data;
  },

  async delCoberturaAfiliado(idAfiliado, indice) {
    const res = await this.request(`/afiliados/${idAfiliado}/cobertura/${indice}`, { method: 'DELETE' });
    return res.data;
  },

  // Atualiza campos da cacamba (usa PATCH de disponibilidade ou PUT completo)
  async atualizarCacamba(idCacamba, dados) {
    const soDisponibilidade = Object.keys(dados || {}).length === 1 && dados.disponivel !== undefined;
    if (soDisponibilidade) {
      const res = await this.request(`/cacambas/${idCacamba}/disponibilidade`, {
        method: 'PATCH',
        body: JSON.stringify({ disponivel: dados.disponivel })
      });
      return res.data;
    }
    const res = await this.request(`/cacambas/${idCacamba}`, {
      method: 'PUT',
      body: JSON.stringify(dados)
    });
    return res.data;
  },

  async removerCacamba(idCacamba) {
    const res = await this.request(`/cacambas/${idCacamba}`, { method: 'DELETE' });
    return res.data;
  },

  async getCacambasDoAfiliado(idAfiliado) {
    const res = await this.request(`/afiliados/${idAfiliado}/cacambas`);
    return res.data;
  },

  async criarCacamba(dados) {
    const res = await this.request('/cacambas/cadastro', {
      method: 'POST',
      body: JSON.stringify(dados)
    });
    return res.data;
  },

  async criarPedido(dados) {
    const res = await this.request('/pedidos/cadastro', {
      method: 'POST',
      body: JSON.stringify(dados)
    });
    return res.data;
  },

  async criarAfiliado(dados) {
    const res = await this.request('/afiliados/cadastro', {
      method: 'POST',
      body: JSON.stringify(dados)
    });
    return res.data;
  },

  async criarCliente(dados) {
    const res = await this.request('/clientes/cadastro', {
      method: 'POST',
      body: JSON.stringify(dados)
    });
    return res.data;
  }
};

// Exporta globalmente no navegador
window.ApiService = ApiService;
