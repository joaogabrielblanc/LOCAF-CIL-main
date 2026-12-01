// server/index.js
// Servidor principal — Node.js + Express
// API RESTful com JWT, bcrypt e CORS

const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '.env') });
require('dotenv').config({ path: path.resolve(__dirname, '..', '.env') });
require('dotenv').config();

const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const pool = require('./database/connection');

const app = express();
const EM_PRODUCAO = process.env.NODE_ENV === 'production';

// Não revela que o servidor usa Express (cabeçalho X-Powered-By)
app.disable('x-powered-by');

// Atrás do proxy da Vercel: usa o IP real do cliente no limite de tentativas
app.set('trust proxy', 1);

// =====================================================
// MIDDLEWARES GLOBAIS DE SEGURANÇA
// =====================================================

// Cabeçalhos de segurança: CSP, HSTS (força HTTPS), anti-clickjacking, nosniff etc.
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'", "'unsafe-inline'", 'https://cdn.jsdelivr.net'],
      scriptSrcAttr: ["'unsafe-inline'"],
      styleSrc: ["'self'", "'unsafe-inline'", 'https://cdnjs.cloudflare.com'],
      fontSrc: ["'self'", 'data:', 'https://cdnjs.cloudflare.com'],
      imgSrc: ["'self'", 'data:', 'https:'],
      connectSrc: ["'self'", 'https://viacep.com.br', ...(EM_PRODUCAO ? [] : ['http://localhost:3001'])],
      objectSrc: ["'none'"],
      frameAncestors: ["'none'"],
      upgradeInsecureRequests: EM_PRODUCAO ? [] : null
    }
  },
  strictTransportSecurity: { maxAge: 31536000, includeSubDomains: true }
}));

// CORS: só os domínios autorizados (FRONTEND_URL, separados por vírgula).
// Em desenvolvimento também aceita localhost/127.0.0.1 em qualquer porta (ex.: Live Server).
const origensPermitidas = (process.env.FRONTEND_URL || '')
  .split(',')
  .map((o) => o.trim())
  .filter(Boolean);

function origemPermitida(origin) {
  if (!origin) return true; // mesma origem, curl, apps
  if (origensPermitidas.includes(origin)) return true;
  if (!EM_PRODUCAO && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) return true;
  return false;
}

app.use(cors({
  origin: (origin, callback) => callback(null, origemPermitida(origin)),
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization'],
  credentials: true
}));

// Limita o tamanho do corpo das requisições
app.use(express.json({ limit: '100kb' }));
app.use(express.urlencoded({ extended: true, limit: '100kb' }));

// Proteção contra força bruta: no máximo 10 logins errados por IP a cada 15 minutos
const limiteLogin = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: Number(process.env.LOGIN_RATE_LIMIT) || 10,
  skipSuccessfulRequests: true,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: {
    sucesso: false,
    erro: 'Muitas tentativas de login. Tente novamente em 15 minutos.'
  }
});
app.use('/api/auth/login', limiteLogin);

// Limite geral da API contra abuso (300 requisições por IP a cada 15 minutos)
app.use('/api', rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: Number(process.env.API_RATE_LIMIT) || 300,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { sucesso: false, erro: 'Muitas requisições. Tente novamente mais tarde.' }
}));


// =====================================================
// TESTE DO BANCO DE DADOS
// =====================================================
// Essa rota não precisa de login ou token.

app.get('/api/teste-banco', async (req, res) => {
  try {
    const resultado = await pool.query('SELECT SYSDATETIME() AS agora');

    res.json({
      sucesso: true,
      mensagem: 'Banco conectado!',
      horario: resultado.rows[0]
    });

  } catch (error) {
    // O detalhe do erro fica só no log do servidor, nunca na resposta
    console.error('[ERRO BANCO COMPLETO]', error);

    res.status(500).json({
      sucesso: false,
      mensagem: 'Erro ao conectar ao banco.'
    });
  }
});


// =====================================================
// SERVIR FRONTEND
// =====================================================

// ─────────────────────────────────────────────────────
// Os arquivos estaticos saem da raiz do projeto, que tambem contem o
// codigo do servidor. Sem este bloqueio, /server/routes/auth.js e o
// script do banco ficavam baixaveis por qualquer visitante.
// ─────────────────────────────────────────────────────
const CAMINHOS_INTERNOS = /^\/(server|node_modules|tests|coverage|scripts|\.)/i;

app.use((req, res, next) => {
  // bloqueia as pastas internas e qualquer arquivo oculto (.env, .git, ...)
  if (CAMINHOS_INTERNOS.test(req.path) || /\/\.[^/]/.test(req.path)) {
    return res.status(404).json({ sucesso: false, erro: 'Não encontrado.' });
  }
  next();
});

app.use(express.static(path.join(__dirname, '..')));


// =====================================================
// ROTAS DA API
// =====================================================

// Camada BD2: funções, views, procedures e triggers do Azure SQL (DBE2)
app.use('/api/bd2', require('./routes/bd2Routes'));

// Rotas do Azure SQL (Consultas complexas, Estatísticas e CRUD direto)
app.use('/api', require('./routes/clientRoutes'));

app.use('/api/auth', require('./routes/auth'));

app.use('/api/clientes', require('./routes/clientes'));

app.use('/api/afiliados', require('./routes/afiliados'));

app.use('/api/cacambas', require('./routes/cacambas'));

app.use('/api/pedidos', require('./routes/pedidos'));

app.use('/api/admin', require('./routes/admin'));


// =====================================================
// HEALTH CHECK
// =====================================================

app.get('/api/health', (req, res) => {
  res.json({
    sucesso: true,
    status: 'online',
    versao: '1.0.0',
    ambiente: process.env.NODE_ENV || 'development',
    horario: new Date().toISOString()
  });
});


// =====================================================
// DOCUMENTAÇÃO DA API
// =====================================================

app.get('/api', (req, res) => {
  res.json({
    nome: 'LocaFácil API',
    versao: '1.0.0',
    descricao: 'API RESTful para gerenciamento de aluguel de caçambas',
    autenticacao: 'JWT Bearer Token',

    endpoints: {
      bd2_funcoes: {
        'GET /api/bd2/cacambas/disponiveis?cep=27310-000&data=2026-12-01&data_fim=2026-12-05&tipo=obra': 'fn_cacambas_disponiveis — catálogo por CEP, período livre e afiliado ativo',
        'GET /api/bd2/cacambas/valor-estimado?id_cacamba=3&data=2026-12-01&data_fim=2026-12-08': 'fn_calcula_valor_pedido — preço cobre 5 dias, +10% por dia extra',
        'GET /api/bd2/afiliados/:id/faturamento?inicio=2026-08-01&fim=2026-12-31': 'fn_faturamento_afiliado',
        'GET /api/bd2/afiliados/:id/resumo-mensal?ano=2026': 'fn_resumo_mensal_afiliado'
      },
      bd2_views: {
        'GET /api/bd2/pedidos?status=&id_cliente=&id_afiliado=&em_atraso=true&page=1&limit=20': 'vw_pedidos_detalhados (4 tabelas, dias de locação, atraso)',
        'GET /api/bd2/afiliados/desempenho': 'vw_afiliados_desempenho (subconsultas por afiliado)',
        'GET /api/bd2/faturamento-mensal?id_afiliado=': 'vw_faturamento_mensal',
        'GET /api/bd2/clientes/sem-pedidos': 'vw_clientes_sem_pedidos (NOT EXISTS)',
        'GET /api/bd2/cacambas/acima-media': 'vw_cacambas_acima_media_tipo (subconsulta correlacionada)',
        'GET /api/bd2/cacambas/ranking?tipo=': 'vw_ranking_cacambas (RANK, DENSE_RANK, SUM OVER)',
        'GET /api/bd2/cacambas/situacao?id_afiliado=': 'vw_cacambas_situacao'
      },
      bd2_auditoria_triggers: {
        'GET /api/bd2/pedidos/:id/historico': 'pedidos_historico (gravado por tg_pedidos_after_insert/update)',
        'GET /api/bd2/cacambas/:id/historico-preco': 'cacambas_preco_historico (gravado por tg_cacambas_update)'
      },
      bd2_subconsultas: {
        'GET /api/bd2/clientes/acima-media': 'Clientes com gasto acima da média (CTE + subconsulta)',
        'GET /api/bd2/afiliados/ociosos': 'Afiliados ativos sem pedido em andamento (NOT EXISTS)',
        'GET /api/bd2/relatorios/tipo-por-cidade': 'Tipo de caçamba mais rentável por cidade (HAVING >= ALL)'
      },
      bd2_procedures: {
        'POST /api/bd2/pedidos': 'sp_criar_pedido { id_cliente, id_cacamba, data, data_fim?, endereco? }',
        'PATCH /api/bd2/pedidos/:id/status': 'sp_atualizar_status_pedido { status, observacao? }',
        'POST /api/bd2/pedidos/:id/cancelar': 'sp_cancelar_pedido { motivo? }',
        'POST /api/bd2/afiliados/:id/reajuste': 'sp_reajustar_precos_afiliado { percentual, tipo? } (admin)',
        'POST /api/bd2/afiliados/:id/desativar': 'sp_desativar_afiliado (admin)',
        'POST /api/bd2/rotinas/concluir-vencidos': 'sp_concluir_pedidos_vencidos { dias_tolerancia? } (admin)'
      },
      consultas_complexas_postgresql: {
        'GET /api/pedidos/consulta?page=1&limit=10&status=concluido': 'Consulta complexa com 4 tabelas (pedidos, clientes, cacambas, afiliados) e paginação',
        'GET /api/pedidos/consulta/:id': 'Detalhe do pedido com 4 tabelas relacionadas',
        'GET /api/clientes/consulta': 'Listagem de clientes com total_pedidos (GROUP BY)',
        'GET /api/afiliados/consulta': 'Listagem de empresas com total_cacambas e total_pedidos (GROUP BY)',
        'GET /api/cacambas/consulta': 'Listagem de caçambas com dados da empresa afiliada',
        'GET /api/estatisticas/consulta': 'Relatório geral com subconsultas e somatório de faturamento',
        'GET /api/teste-banco': 'Status da conexão com Azure SQL'
      },

      auth: {
        'POST /api/auth/cadastro/cliente': 'Cadastrar novo cliente',
        'POST /api/auth/cadastro/afiliado': 'Cadastrar nova empresa',
        'POST /api/auth/login/cliente': 'Login do cliente',
        'POST /api/auth/login/afiliado': 'Login da empresa',
        'POST /api/auth/login/admin': 'Login do administrador',
        'GET /api/auth/me': 'Dados do usuário logado'
      },

      clientes: {
        'GET /api/clientes': 'Listar clientes',
        'GET /api/clientes/:id': 'Buscar cliente',
        'PUT /api/clientes/:id': 'Atualizar perfil',
        'DELETE /api/clientes/:id': 'Excluir conta',
        'GET /api/clientes/:id/pedidos': 'Pedidos do cliente'
      },

      afiliados: {
        'GET /api/afiliados/:id': 'Dados do afiliado',
        'PUT /api/afiliados/:id': 'Atualizar perfil',
        'DELETE /api/afiliados/:id': 'Excluir conta',
        'GET /api/afiliados/:id/cobertura': 'Listar áreas de entrega',
        'POST /api/afiliados/:id/cobertura': 'Adicionar área de entrega',
        'DELETE /api/afiliados/:id/cobertura/:i': 'Remover área de entrega',
        'GET /api/afiliados/:id/cacambas': 'Caçambas do afiliado'
      },

      cacambas: {
        'GET /api/cacambas': 'Listar caçambas',
        'GET /api/cacambas/:id': 'Buscar caçamba',
        'POST /api/cacambas': 'Criar caçamba',
        'PUT /api/cacambas/:id': 'Atualizar caçamba',
        'PATCH /api/cacambas/:id/disponibilidade': 'Alterar disponibilidade',
        'DELETE /api/cacambas/:id': 'Remover caçamba'
      },

      pedidos: {
        'GET /api/pedidos': 'Meus pedidos',
        'GET /api/pedidos/relatorio': 'Relatório de vendas',
        'GET /api/pedidos/:id': 'Buscar pedido',
        'POST /api/pedidos': 'Criar pedido',
        'PATCH /api/pedidos/:id/status': 'Atualizar status'
      }
    }
  });
});


// =====================================================
// ROTAS NÃO ENCONTRADAS
// =====================================================

app.use((req, res, next) => {
  if (req.path.startsWith('/api/')) {
    return res.status(404).json({
      sucesso: false,
      erro: `Rota ${req.method} ${req.path} não encontrada.`
    });
  }

  res.sendFile(path.join(__dirname, '..', 'index.html'));
});


// =====================================================
// TRATAMENTO GLOBAL DE ERROS
// =====================================================

app.use((err, req, res, next) => {
  console.error('[ERRO]', err);

  res.status(err.status || 500).json({
    sucesso: false,
    erro: process.env.NODE_ENV === 'production'
      ? 'Erro interno do servidor.'
      : err.message
  });
});


// =====================================================
// INICIAR SERVIDOR
// =====================================================

const PORT = process.env.PORT || 3001;

if (require.main === module) {
  app.listen(PORT, () => {
    console.log('');
    console.log('==========================================');
    console.log('           LocaFácil API');
    console.log('==========================================');
    console.log(`Servidor:  http://localhost:${PORT}`);
    console.log(`API:       http://localhost:${PORT}/api`);
    console.log(`Health:    http://localhost:${PORT}/api/health`);
    console.log(`Banco:     http://localhost:${PORT}/api/teste-banco`);
    console.log('==========================================');
    console.log('');
  });
}

module.exports = app;
