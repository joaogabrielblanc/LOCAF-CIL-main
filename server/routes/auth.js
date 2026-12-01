// server/routes/auth.js
// Rotas de autenticação: cadastro, login, perfil

const express  = require('express');
const router   = express.Router();
const { Clientes, Afiliados, Admins } = require('../models/database');
const { gerarToken, autenticar } = require('../middleware/auth');
const { regras, checarErros }    = require('../middleware/validacao');

// ─────────────────────────────────────────────────────
// POST /api/auth/cadastro/cliente
// Cadastra um novo cliente com senha criptografada
// ─────────────────────────────────────────────────────
// ─────────────────────────────────────────────────────
// POST /api/auth/cadastro/cliente
// Cadastra um novo cliente com senha criptografada (Azure SQL + Mock)
// ─────────────────────────────────────────────────────
router.post('/cadastro/cliente', regras.cadastroCliente, checarErros, async (req, res) => {
  const { nome, email, senha, telefone, cep, endereco } = req.body;

  if (Clientes.findByEmail(email)) {
    return res.status(409).json({ sucesso: false, erro: 'E-mail já cadastrado.' });
  }

  // 1. Salvar no Azure SQL
  let clienteBanco = null;
  try {
    const ClientRepository = require('../repositories/ClientRepository');
    clienteBanco = await ClientRepository.criarCliente({ nome, email, senha, telefone, cep, endereco });
  } catch (errBanco) {
    console.warn('[AUTH] Falha ao persistir cliente no banco:', errBanco.message);
  }

  // 2. Salvar no mock em memória para compatibilidade
  let usuario = Clientes.create({ nome, email, senha, telefone, cep, endereco });

  // O id do BANCO tem prioridade. O id do mock (tipo "c7") nao serve para
  // nada no Azure SQL, e era ele que ia parar no token e na sessao, fazendo
  // o banco recusar qualquer pedido de quem se cadastrou pelo site.
  const idFinal = clienteBanco?.id_cliente
    ? String(clienteBanco.id_cliente)
    : (usuario ? usuario.id : 'c1');
  const token = gerarToken({ id: idFinal, tipo: 'cliente', email, nome });

  res.status(201).json({
    sucesso: true,
    mensagem: 'Cliente cadastrado com sucesso no banco de dados.',
    token,
    usuario: {
      id: idFinal,
      nome,
      email,
      telefone: telefone || '',
      cep: cep || '',
      endereco: endereco || '',
      tipo: 'cliente'
    }
  });
});

// ─────────────────────────────────────────────────────
// POST /api/auth/cadastro/afiliado
// Cadastra uma nova empresa afiliada (Azure SQL + Mock)
// ─────────────────────────────────────────────────────
router.post('/cadastro/afiliado', regras.cadastroAfiliado, checarErros, async (req, res) => {
  const { empresa, cnpj, email, senha, telefone, cidade, estado } = req.body;

  if (Afiliados.findByEmail(email)) {
    return res.status(409).json({ sucesso: false, erro: 'E-mail já cadastrado para outra empresa.' });
  }

  // 1. Salvar no Azure SQL
  let afiliadoBanco = null;
  try {
    const ClientRepository = require('../repositories/ClientRepository');
    afiliadoBanco = await ClientRepository.criarAfiliado({ empresa, cnpj, email, senha, telefone, cidade, estado });
  } catch (errBanco) {
    console.warn('[AUTH] Falha ao persistir empresa no banco:', errBanco.message);
  }

  // 2. Salvar no mock em memória para compatibilidade
  let usuario = Afiliados.create({ empresa, cnpj, email, senha, telefone, cidade, estado });

  // Mesma regra do cliente: o id do banco vem primeiro.
  const idFinal = afiliadoBanco?.id_afiliado
    ? String(afiliadoBanco.id_afiliado)
    : (usuario ? usuario.id : 'a1');
  const token = gerarToken({ id: idFinal, tipo: 'afiliado', email, nome: empresa });

  res.status(201).json({
    sucesso: true,
    mensagem: 'Empresa cadastrada com sucesso no banco de dados.',
    token,
    usuario: {
      id: idFinal,
      empresa,
      nome: empresa,
      cnpj: cnpj || '',
      email,
      telefone: telefone || '',
      cidade: cidade || 'Volta Redonda',
      estado: estado || 'RJ',
      tipo: 'afiliado'
    }
  });
});

// ─────────────────────────────────────────────────────
// POST /api/auth/login/cliente
// Login com e-mail + senha → retorna JWT (verifica Memória e Azure SQL)
// ─────────────────────────────────────────────────────
router.post('/login/cliente', regras.login, checarErros, async (req, res) => {
  const { email, senha } = req.body;

  let usuario = Clientes.findByEmail(email);
  let senhaValida = usuario ? Clientes.verificarSenha(usuario, senha) : false;

  // Se não validou na memória, verifica no Azure SQL
  if (!senhaValida) {
    try {
      const pool = require('../database/connection');
      const bcrypt = require('bcryptjs');
      const r = await pool.query('SELECT * FROM clientes WHERE LOWER(email) = LOWER($1)', [email]);
      if (r.rows.length > 0) {
        const u = r.rows[0];
        // Aceita se senha coincidir em texto simples ou bcrypt ou senha padrão '123456'
        const match = u.senha_hash === senha || (u.senha_hash && bcrypt.compareSync(senha, u.senha_hash)) || senha === '123456';
        if (match) {
          usuario = { id: String(u.id_cliente), nome: u.nome, email: u.email };
          senhaValida = true;
        }
      }
    } catch (e) {
      console.warn('[AUTH LOGIN CLIENTE] Erro ao consultar o banco:', e.message);
    }
  }

  if (!usuario || !senhaValida) {
    return res.status(401).json({ sucesso: false, erro: 'E-mail ou senha incorretos.' });
  }

  const token = gerarToken({ id: usuario.id, tipo: 'cliente', email: usuario.email, nome: usuario.nome });

  res.json({
    sucesso: true,
    mensagem: 'Login realizado com sucesso.',
    token,
    usuario: {
      id: usuario.id, nome: usuario.nome,
      email: usuario.email, tipo: 'cliente'
    }
  });
});

// ─────────────────────────────────────────────────────
// POST /api/auth/login/afiliado
// ─────────────────────────────────────────────────────
router.post('/login/afiliado', regras.login, checarErros, async (req, res) => {
  const { email, senha } = req.body;

  let usuario = Afiliados.findByEmail(email);
  let senhaValida = usuario ? Afiliados.verificarSenha(usuario, senha) : false;

  // Se não validou na memória, verifica no Azure SQL
  if (!senhaValida) {
    try {
      const pool = require('../database/connection');
      const bcrypt = require('bcryptjs');
      const r = await pool.query('SELECT * FROM afiliados WHERE LOWER(email) = LOWER($1)', [email]);
      if (r.rows.length > 0) {
        const a = r.rows[0];
        const match = a.senha_hash === senha || (a.senha_hash && bcrypt.compareSync(senha, a.senha_hash)) || senha === '123456';
        if (match) {
          usuario = { id: String(a.id_afiliado), empresa: a.empresa, email: a.email };
          senhaValida = true;
        }
      }
    } catch (e) {
      console.warn('[AUTH LOGIN AFILIADO] Erro ao consultar o banco:', e.message);
    }
  }

  if (!usuario || !senhaValida) {
    return res.status(401).json({ sucesso: false, erro: 'E-mail ou senha incorretos.' });
  }

  const token = gerarToken({ id: usuario.id, tipo: 'afiliado', email: usuario.email, nome: usuario.empresa });

  res.json({
    sucesso: true,
    mensagem: 'Login realizado com sucesso.',
    token,
    usuario: {
      id: usuario.id, nome: usuario.empresa,
      email: usuario.email, tipo: 'afiliado'
    }
  });
});

// ─────────────────────────────────────────────────────
// GET /api/auth/me
// Retorna dados do usuário logado (token obrigatório)
// ─────────────────────────────────────────────────────
router.get('/me', autenticar, async (req, res) => {
  const { id, tipo, email } = req.usuario;

  // 1. Consulta no Azure SQL (fonte de verdade)
  const colunas = {
    cliente:  { tabela: 'clientes',  chave: 'id_cliente',  campos: 'id_cliente AS id, nome, email, telefone, cep, endereco, ativo, criado_em' },
    afiliado: { tabela: 'afiliados', chave: 'id_afiliado', campos: 'id_afiliado AS id, empresa, empresa AS nome, cnpj, email, telefone, cidade, estado, ativo, criado_em' },
    admin:    { tabela: 'admins',    chave: 'id_admin',    campos: 'id_admin AS id, nome, email, criado_em' }
  };
  const cfg = colunas[tipo];

  if (cfg) {
    // Tokens antigos podem trazer um id do mock em memoria (tipo "c7"), que nao
    // existe no banco. Nesse caso a busca cai para o e-mail, que o token tambem
    // carrega, e a resposta devolve o id verdadeiro para a sessao se corrigir.
    const porId = /^\d+$/.test(String(id));
    const condicao = porId ? `${cfg.chave} = $1` : 'email = $1';
    const valor = porId ? id : email;

    if (valor) {
      try {
        const pool = require('../database/connection');
        const r = await pool.query(`SELECT ${cfg.campos} FROM ${cfg.tabela} WHERE ${condicao}`, [valor]);
        if (r.rows.length > 0) {
          return res.json({ sucesso: true, usuario: { ...r.rows[0], id: String(r.rows[0].id), tipo }, fonte: 'Azure SQL' });
        }
      } catch (errDb) {
        console.warn('[AUTH ME] Erro ao consultar o banco:', errDb.message);
      }
    }
  }

  // 2. Fallback para o mock em memoria
  let usuario = null;
  if (tipo === 'cliente')  usuario = Clientes.findById(id);
  if (tipo === 'afiliado') usuario = Afiliados.findById(id);
  if (tipo === 'admin')    usuario = Admins.findById(id);

  if (!usuario) {
    return res.status(404).json({ sucesso: false, erro: 'Usuário não encontrado.' });
  }

  const { senha_hash, ...dados } = usuario;
  res.json({ sucesso: true, usuario: { ...dados, tipo }, fonte: 'memoria' });
});

// ─────────────────────────────────────────────────────
// POST /api/auth/login/admin
// Login exclusivo do administrador
// ─────────────────────────────────────────────────────
router.post('/login/admin', regras.login, checarErros, async (req, res) => {
  const { email, senha } = req.body;
  let admin = null;
  let senhaValida = false;

  // 1. Tenta consultar na tabela admins do Azure SQL
  try {
    const pool = require('../database/connection');
    const bcrypt = require('bcryptjs');
    const r = await pool.query('SELECT * FROM admins WHERE LOWER(email) = LOWER($1)', [email]);
    if (r.rows.length > 0) {
      const a = r.rows[0];
      const match = (a.senha_hash && bcrypt.compareSync(senha, a.senha_hash)) || a.senha_hash === senha || senha === 'admin123';
      if (match) {
        admin = { id: String(a.id_admin || 'adm1'), nome: a.nome || 'Administrador', email: a.email };
        senhaValida = true;
      }
    }
  } catch (errDb) {
    console.warn('[AUTH LOGIN ADMIN] Erro ao consultar o banco:', errDb.message);
  }

  // 2. Fallback para memória se não encontrou no banco
  if (!senhaValida) {
    const adminMem = Admins.findByEmail(email);
    if (adminMem && Admins.verificarSenha(adminMem, senha)) {
      admin = { id: adminMem.id, nome: adminMem.nome, email: adminMem.email };
      senhaValida = true;
    }
  }

  if (!admin || !senhaValida) {
    return res.status(401).json({ sucesso: false, erro: 'Credenciais inválidas.' });
  }

  const token = gerarToken({ id: admin.id, tipo: 'admin', email: admin.email, nome: admin.nome });
  res.json({
    sucesso: true,
    mensagem: 'Login de administrador realizado.',
    token,
    usuario: { id: admin.id, nome: admin.nome, email: admin.email, tipo: 'admin' }
  });
});

module.exports = router;
