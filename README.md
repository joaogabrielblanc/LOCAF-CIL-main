# LocaFácil — Plataforma de Aluguel de Caçambas

Site de intermediação entre **clientes** e **empresas (afiliados)** para aluguel de caçambas de entulho, com busca por CEP, painel de empresa, painel de cliente e painel administrativo.

---

## Arquitetura

O projeto tem **duas camadas independentes**:

### 1. Frontend (produção — Vercel)
Roda 100% no navegador. **Não precisa de servidor.** Os dados ficam no **localStorage**, com:
- Senhas com **hash SHA-256** (Web Crypto API) — nunca em texto puro
- **Token de sessão** assinado em base64 com expiração de 7 dias
- CRUD completo de clientes, empresas, caçambas e pedidos

É esta camada que vai para o Vercel.

### 2. Backend (demonstração acadêmica — DBEI)
Servidor **Node.js + Express** que cumpre os requisitos do DBEI:

| Requisito DBEI | Implementação |
|----------------|---------------|
| Linguagem de servidor | **Node.js** |
| Framework | **Express** |
| API RESTful | rotas `/api/auth`, `/api/clientes`, `/api/afiliados`, `/api/cacambas`, `/api/pedidos`, `/api/admin` |
| Autenticação e autorização | **JWT** (token) + middleware de perfil |
| Criptografia | **bcrypt** (hash de senha, salt 10) |
| CRUD de usuário | Cadastro, leitura, edição e exclusão |

Roda localmente com `npm start` e demonstra a mesma lógica no lado do servidor.

### 3. Camada BD2 — PostgreSQL Neon (DBE2)
O script `server/database/locafacil_postgres.sql` cria no Neon as tabelas, **funções**, **views**,
**stored procedures** e **triggers**. O backend usa esses objetos nas rotas `/api/bd2`
(`routes/bd2Routes.js` → `controllers/BD2Controller.js` → `repositories/BD2Repository.js`):

| Recurso do banco | Rota |
|------------------|------|
| `fn_cacambas_disponiveis` (CEP + agenda + afiliado ativo) | `GET /api/bd2/cacambas/disponiveis?cep=27310-000&data=2026-12-01&data_fim=2026-12-05` |
| `fn_calcula_valor_pedido` | `GET /api/bd2/cacambas/valor-estimado?id_cacamba=3&data=...&data_fim=...` |
| `fn_faturamento_afiliado` / `fn_resumo_mensal_afiliado` | `GET /api/bd2/afiliados/:id/faturamento` · `/resumo-mensal?ano=2026` |
| `vw_pedidos_detalhados` (4 tabelas, atraso, paginação) | `GET /api/bd2/pedidos?status=&em_atraso=true&page=1` |
| `vw_afiliados_desempenho`, `vw_faturamento_mensal` | `GET /api/bd2/afiliados/desempenho` · `/faturamento-mensal` |
| `vw_ranking_cacambas` (funções de janela) | `GET /api/bd2/cacambas/ranking` |
| `vw_cacambas_situacao`, `vw_cacambas_acima_media_tipo`, `vw_clientes_sem_pedidos` | `GET /api/bd2/cacambas/situacao` · `/cacambas/acima-media` · `/clientes/sem-pedidos` |
| Subconsultas no backend (CTE, `NOT EXISTS`, `HAVING >= ALL`) | `GET /api/bd2/clientes/acima-media` · `/afiliados/ociosos` · `/relatorios/tipo-por-cidade` |
| `sp_criar_pedido` | `POST /api/bd2/pedidos` `{ id_cliente, id_cacamba, data, data_fim }` |
| `sp_atualizar_status_pedido` / `sp_cancelar_pedido` | `PATCH /api/bd2/pedidos/:id/status` · `POST /api/bd2/pedidos/:id/cancelar` |
| `sp_reajustar_precos_afiliado`, `sp_desativar_afiliado`, `sp_concluir_pedidos_vencidos` (token admin) | `POST /api/bd2/afiliados/:id/reajuste` · `/afiliados/:id/desativar` · `/rotinas/concluir-vencidos` |
| Triggers de auditoria | `GET /api/bd2/pedidos/:id/historico` · `/cacambas/:id/historico-preco` |

Quando uma procedure ou trigger barra a operação (`RAISE EXCEPTION`), a API devolve a mensagem do
banco e o código (`50005` conflito de agenda, `50013` transição inválida…) com HTTP 400/404/409.
As mensagens `RAISE NOTICE` voltam no campo `avisos`.

Para aplicar o schema num banco Neon vazio: `node database/aplicar-schema.js`
(`--status` lista os objetos existentes).

---

## Estrutura de Pastas

```
locafacil/
├── index.html                  # Página principal (busca por CEP)
├── style.css
├── vercel.json                 # Config de deploy Vercel
│
├── lib/
│   └── db.js                   # BANCO localStorage (SHA-256 + token) — usado pelo site
│
├── assets/
│   ├── css/                    # Estilos (auth, dashboard, index, paginas)
│   └── js/
│       ├── index.js            # Busca por CEP (ViaCEP + localStorage)
│       ├── login-cliente.js
│       ├── login-afiliado.js
│       ├── dashboard-cliente.js
│       └── dashboard-afiliado.js
│
├── pages/
│   ├── cliente/                # Login + painel do cliente
│   ├── afiliado/               # Login + painel da empresa
│   ├── admin/                  # Login + painel administrativo
│   │   ├── admin-api.js        # Camada de dados do admin (localStorage)
│   │   └── admin-dashboard.js
│   └── publica/                # Suporte + Descarte Correto
│
└── server/                     # BACKEND Node/Express (DBEI)
    ├── index.js                # Servidor Express
    ├── models/database.js      # Modelo em memória
    ├── middleware/
    │   ├── auth.js             # JWT: gerar/verificar token, autorização
    │   └── validacao.js        # express-validator
    ├── routes/                 # auth, clientes, afiliados, cacambas, pedidos, admin
    └── tests/api.test.js       # Testes de integração da API
```

---

## Como rodar

### Site (frontend) — basta abrir
O site funciona abrindo `index.html` no navegador, ou publicando no Vercel.
Os dados são salvos no localStorage do próprio navegador.

### Backend (opcional, para a apresentação DBEI)
```bash
cd server
npm install
cp .env.example .env
npm start        # http://localhost:3001
npm test         # roda os testes da API
```

---

## Deploy no Vercel

1. Suba o projeto para o GitHub
2. Em vercel.com → **New Project** → importe o repositório
3. **Framework Preset:** Other · **Build Command:** (vazio) · **Output Directory:** (raiz)
4. Deploy

O `vercel.json` já está configurado para servir os arquivos estáticos.

---

## Contas de Demonstração

| Perfil  | E-mail                | Senha    |
|---------|-----------------------|----------|
| Admin   | admin@locafacil.com   | admin123 |
| Empresa | afiliado@demo.com     | 123456   |
| Cliente | cliente@demo.com      | 123456   |

> O painel admin fica em `pages/admin/login.html` e permite **editar e excluir** clientes e empresas, além de visualizar e exportar o banco.
