/* ============================================================================
   LocaFacil . SCRIPT UNICO COMPLETO . AZURE SQL DATABASE
   ============================================================================
   Sistema de locacao de cacambas.
   Disciplinas: Banco de Dados II (BD2) e DBE2.

   COMO RODAR
   ----------
   1. Conecte no banco 'locafacil' ja criado no Azure SQL Database.
      Este script nao cria o banco, porque o Azure SQL Database nao
      aceita os comandos de criacao e troca de banco dentro de um script.
   2. Execute o arquivo inteiro de uma vez. A ordem interna esta garantida.
   3. Use uma ferramenta que entenda o separador GO: VS Code com a
      extensao SQL Server (mssql), SSMS ou Azure Data Studio. O editor
      de consultas do portal do Azure nao serve.

   CONTEUDO
   --------
   PARTE 1 . Estrutura, cadastros e indices
   PARTE 2 . Camada BD2: functions, triggers, views e procedures
   PARTE 3 . Massa de dados de teste
   PARTE 4 . Protecao contra exclusao de pessoas
   PARTE 5 . Bateria de testes, roda em transacao e desfaz no final
   PARTE 6 . Conferencia do que foi criado

   Nada na PARTE 5 altera o banco em definitivo.
   ============================================================================ */

/* ============================================================
   PARTE 1 . ESTRUTURA E CADASTROS
   ============================================================ */

-- =========================
-- ADMINS
-- =========================
CREATE TABLE dbo.admins (
    id_admin   BIGINT IDENTITY(1,1) CONSTRAINT pk_admins PRIMARY KEY,
    nome       NVARCHAR(100) NOT NULL,
    email      NVARCHAR(150) NOT NULL CONSTRAINT uq_admins_email UNIQUE,
    senha_hash NVARCHAR(255) NOT NULL,
    tipo       NVARCHAR(20)  NOT NULL CONSTRAINT df_admins_tipo DEFAULT N'admin',
    criado_em  DATETIME2(0)  NOT NULL CONSTRAINT df_admins_criado DEFAULT SYSDATETIME()
);

-- =========================
-- CLIENTES
-- =========================
CREATE TABLE dbo.clientes (
    id_cliente    BIGINT IDENTITY(1,1) CONSTRAINT pk_clientes PRIMARY KEY,
    nome          NVARCHAR(120) NOT NULL,
    email         NVARCHAR(150) NOT NULL CONSTRAINT uq_clientes_email UNIQUE,
    senha_hash    NVARCHAR(255) NOT NULL,
    cep           NVARCHAR(9),
    telefone      NVARCHAR(20),
    endereco      NVARCHAR(200),
    ativo         BIT          NOT NULL CONSTRAINT df_clientes_ativo DEFAULT 1,
    criado_em     DATETIME2(0) NOT NULL CONSTRAINT df_clientes_criado DEFAULT SYSDATETIME(),
    atualizado_em DATETIME2(0)
);

-- =========================
-- AFILIADOS
-- =========================
CREATE TABLE dbo.afiliados (
    id_afiliado   BIGINT IDENTITY(1,1) CONSTRAINT pk_afiliados PRIMARY KEY,
    empresa       NVARCHAR(150) NOT NULL,
    cnpj          NVARCHAR(18)  CONSTRAINT uq_afiliados_cnpj UNIQUE,
    email         NVARCHAR(150) NOT NULL CONSTRAINT uq_afiliados_email UNIQUE,
    senha_hash    NVARCHAR(255) NOT NULL,
    telefone      NVARCHAR(20),
    cidade        NVARCHAR(100) NOT NULL,
    estado        NCHAR(2)      NOT NULL,
    ativo         BIT          NOT NULL CONSTRAINT df_afiliados_ativo DEFAULT 1,
    criado_em     DATETIME2(0) NOT NULL CONSTRAINT df_afiliados_criado DEFAULT SYSDATETIME(),
    atualizado_em DATETIME2(0)
);

-- =========================
-- CACAMBAS
-- disponivel = cacamba em operacao (controle manual).
-- =========================
CREATE TABLE dbo.cacambas (
    id_cacamba    BIGINT IDENTITY(1,1) CONSTRAINT pk_cacambas PRIMARY KEY,
    id_afiliado   BIGINT        NOT NULL,
    nome          NVARCHAR(100) NOT NULL,
    tipo          NVARCHAR(50)  NOT NULL,
    capacidade    NVARCHAR(20)  NOT NULL,
    dimensoes     NVARCHAR(100),
    peso_max      NVARCHAR(30),
    preco         DECIMAL(10,2) NOT NULL CONSTRAINT ck_cacambas_preco CHECK (preco >= 0),
    descricao     NVARCHAR(500),
    imagem        NVARCHAR(MAX),
    disponivel    BIT          NOT NULL CONSTRAINT df_cacambas_disponivel DEFAULT 1,
    criado_em     DATETIME2(0) NOT NULL CONSTRAINT df_cacambas_criado DEFAULT SYSDATETIME(),
    atualizado_em DATETIME2(0),

    CONSTRAINT fk_cacamba_afiliado
        FOREIGN KEY (id_afiliado) REFERENCES dbo.afiliados(id_afiliado)
        ON DELETE CASCADE
);

-- =========================
-- COBERTURAS
-- =========================
CREATE TABLE dbo.coberturas (
    id_cobertura BIGINT IDENTITY(1,1) CONSTRAINT pk_coberturas PRIMARY KEY,
    id_afiliado  BIGINT        NOT NULL,
    cep_inicio   NVARCHAR(9),
    cep_fim      NVARCHAR(9),
    bairro       NVARCHAR(100),
    cidade       NVARCHAR(100) NOT NULL,
    estado       NCHAR(2)      NOT NULL,

    CONSTRAINT fk_cobertura_afiliado
        FOREIGN KEY (id_afiliado) REFERENCES dbo.afiliados(id_afiliado)
        ON DELETE CASCADE
);

-- =========================
-- PEDIDOS
-- No SQL Server o "RESTRICT" se chama NO ACTION (e o padrao):
-- impede apagar o registro pai enquanto houver pedido apontando.
-- =========================
CREATE TABLE dbo.pedidos (
    id_pedido     BIGINT IDENTITY(1,1) CONSTRAINT pk_pedidos PRIMARY KEY,
    id_cliente    BIGINT        NOT NULL,
    id_cacamba    BIGINT        NOT NULL,
    id_afiliado   BIGINT        NOT NULL,
    status        NVARCHAR(30)  NOT NULL CONSTRAINT df_pedidos_status DEFAULT N'pendente',
    data          DATE          NOT NULL,
    data_fim      DATE,
    valor         DECIMAL(10,2) NOT NULL CONSTRAINT ck_pedidos_valor CHECK (valor >= 0),
    endereco      NVARCHAR(200) NOT NULL,
    criado_em     DATETIME2(0)  NOT NULL CONSTRAINT df_pedidos_criado DEFAULT SYSDATETIME(),
    atualizado_em DATETIME2(0),

    CONSTRAINT ck_pedido_status
        CHECK (status IN (N'pendente', N'a-caminho', N'entregue', N'concluido', N'cancelado')),

    CONSTRAINT ck_pedido_datas
        CHECK (data_fim IS NULL OR data_fim >= data),

    CONSTRAINT fk_pedido_cliente
        FOREIGN KEY (id_cliente) REFERENCES dbo.clientes(id_cliente)
        ON DELETE NO ACTION,

    CONSTRAINT fk_pedido_cacamba
        FOREIGN KEY (id_cacamba) REFERENCES dbo.cacambas(id_cacamba)
        ON DELETE NO ACTION,

    CONSTRAINT fk_pedido_afiliado
        FOREIGN KEY (id_afiliado) REFERENCES dbo.afiliados(id_afiliado)
        ON DELETE NO ACTION
);

-- =========================
-- TABELAS DE AUDITORIA
-- =========================
CREATE TABLE dbo.pedidos_historico (
    id_historico    BIGINT IDENTITY(1,1) CONSTRAINT pk_pedidos_historico PRIMARY KEY,
    id_pedido       BIGINT        NOT NULL,
    status_anterior NVARCHAR(30),
    status_novo     NVARCHAR(30)  NOT NULL,
    valor_anterior  DECIMAL(10,2),
    valor_novo      DECIMAL(10,2),
    origem          NVARCHAR(30)  NOT NULL CONSTRAINT df_hist_origem DEFAULT N'trigger',
    observacao      NVARCHAR(300),
    usuario_db      NVARCHAR(128) NOT NULL CONSTRAINT df_hist_usuario DEFAULT SUSER_SNAME(),
    registrado_em   DATETIME2(0)  NOT NULL CONSTRAINT df_hist_registrado DEFAULT SYSDATETIME(),

    CONSTRAINT fk_hist_pedido
        FOREIGN KEY (id_pedido) REFERENCES dbo.pedidos(id_pedido)
        ON DELETE CASCADE
);

CREATE TABLE dbo.cacambas_preco_historico (
    id_preco            BIGINT IDENTITY(1,1) CONSTRAINT pk_cacambas_preco_historico PRIMARY KEY,
    id_cacamba          BIGINT        NOT NULL,
    preco_anterior      DECIMAL(10,2) NOT NULL,
    preco_novo          DECIMAL(10,2) NOT NULL,
    variacao_percentual DECIMAL(7,2),
    usuario_db          NVARCHAR(128) NOT NULL CONSTRAINT df_hist_preco_usuario DEFAULT SUSER_SNAME(),
    registrado_em       DATETIME2(0)  NOT NULL CONSTRAINT df_hist_preco_registrado DEFAULT SYSDATETIME(),

    CONSTRAINT fk_hist_preco_cacamba
        FOREIGN KEY (id_cacamba) REFERENCES dbo.cacambas(id_cacamba)
        ON DELETE CASCADE
);

-- =========================
-- INDICES
-- =========================
CREATE INDEX idx_cacambas_afiliado        ON dbo.cacambas(id_afiliado);
CREATE INDEX idx_cacambas_disponivel      ON dbo.cacambas(disponivel);
CREATE INDEX idx_cacambas_tipo            ON dbo.cacambas(tipo);
CREATE INDEX idx_coberturas_afiliado      ON dbo.coberturas(id_afiliado);
CREATE INDEX idx_coberturas_cidade_estado ON dbo.coberturas(cidade, estado);
CREATE INDEX idx_pedidos_cliente          ON dbo.pedidos(id_cliente);
CREATE INDEX idx_pedidos_afiliado         ON dbo.pedidos(id_afiliado);
CREATE INDEX idx_pedidos_cacamba_status   ON dbo.pedidos(id_cacamba, status);
CREATE INDEX idx_pedidos_status           ON dbo.pedidos(status);
CREATE INDEX idx_pedidos_data             ON dbo.pedidos(data DESC);
CREATE INDEX idx_pedidos_periodo          ON dbo.pedidos(data, data_fim);
CREATE INDEX idx_clientes_cep             ON dbo.clientes(cep);
CREATE INDEX idx_hist_pedido              ON dbo.pedidos_historico(id_pedido);
CREATE INDEX idx_hist_registrado          ON dbo.pedidos_historico(registrado_em DESC);
CREATE INDEX idx_hist_preco_cacamba       ON dbo.cacambas_preco_historico(id_cacamba);
GO

-- =========================
-- CADASTROS DE TESTE
-- IDENTITY_INSERT permite gravar os codigos explicitamente, para
-- que os ids usados no roteiro da apresentacao sejam sempre iguais.
-- =========================
INSERT INTO dbo.admins (nome, email, senha_hash, tipo)
VALUES (N'Administrador', N'admin@locafacil.com', N'hash_teste_admin', N'admin');

SET IDENTITY_INSERT dbo.clientes ON;
INSERT INTO dbo.clientes (id_cliente, nome, email, senha_hash, cep, telefone, endereco)
VALUES
( 1, N'Carlos Silva',    N'carlos@email.com',   N'hash_teste_01', N'27310-000', N'(24) 99999-1001', N'Rua das Flores, 45, Volta Redonda - RJ'),
( 2, N'Maria Oliveira',  N'maria@email.com',    N'hash_teste_02', N'27200-000', N'(24) 99999-1002', N'Rua Principal, 120, Volta Redonda - RJ'),
( 3, N'João Santos',     N'joao@email.com',     N'hash_teste_03', N'27320-000', N'(24) 99999-1003', N'Rua A, 80, Volta Redonda - RJ'),
( 4, N'Ana Souza',       N'ana@email.com',      N'hash_teste_04', N'27330-000', N'(24) 99999-1004', N'Rua B, 210, Volta Redonda - RJ'),
( 5, N'Pedro Costa',     N'pedro@email.com',    N'hash_teste_05', N'27340-000', N'(24) 99999-1005', N'Rua C, 15, Volta Redonda - RJ'),
( 6, N'Lucas Ferreira',  N'lucas@email.com',    N'hash_teste_06', N'27350-000', N'(24) 99999-1006', N'Rua D, 60, Volta Redonda - RJ'),
( 7, N'Juliana Alves',   N'juliana@email.com',  N'hash_teste_07', N'27360-000', N'(24) 99999-1007', N'Rua E, 90, Volta Redonda - RJ'),
( 8, N'Rafael Martins',  N'rafael@email.com',   N'hash_teste_08', N'27370-000', N'(24) 99999-1008', N'Rua F, 100, Volta Redonda - RJ'),
( 9, N'Beatriz Lima',    N'beatriz@email.com',  N'hash_teste_09', N'27380-000', N'(24) 99999-1009', N'Rua G, 35, Volta Redonda - RJ'),
(10, N'Gabriel Rocha',   N'gabriel@email.com',  N'hash_teste_10', N'27390-000', N'(24) 99999-1010', N'Rua H, 70, Volta Redonda - RJ'),
(11, N'Fernanda Mendes', N'fernanda@email.com', N'hash_teste_11', N'27400-000', N'(24) 99999-1011', N'Rua I, 55, Barra Mansa - RJ'),
(12, N'Bruno Ribeiro',   N'bruno@email.com',    N'hash_teste_12', N'27410-000', N'(24) 99999-1012', N'Rua J, 140, Barra Mansa - RJ'),
(13, N'Camila Gomes',    N'camila@email.com',   N'hash_teste_13', N'27420-000', N'(24) 99999-1013', N'Rua K, 200, Barra Mansa - RJ'),
(14, N'Diego Nunes',     N'diego@email.com',    N'hash_teste_14', N'27430-000', N'(24) 99999-1014', N'Rua L, 25, Barra Mansa - RJ'),
(15, N'Larissa Castro',  N'larissa@email.com',  N'hash_teste_15', N'27440-000', N'(24) 99999-1015', N'Rua M, 95, Barra Mansa - RJ');
SET IDENTITY_INSERT dbo.clientes OFF;

SET IDENTITY_INSERT dbo.afiliados ON;
INSERT INTO dbo.afiliados (id_afiliado, empresa, cnpj, email, senha_hash, telefone, cidade, estado)
VALUES
(1, N'Caçambas Norte VR', N'12.345.678/0001-99', N'norte@locafacil.com',   N'hash_af_01', N'(24) 99999-2001', N'Volta Redonda', N'RJ'),
(2, N'EcoEntulho VR',     N'23.456.789/0001-88', N'eco@locafacil.com',     N'hash_af_02', N'(24) 99999-2002', N'Volta Redonda', N'RJ'),
(3, N'Caçamba Sul',       N'34.567.890/0001-77', N'sul@locafacil.com',     N'hash_af_03', N'(24) 99999-2003', N'Volta Redonda', N'RJ'),
(4, N'Limpa Obra',        N'45.678.901/0001-66', N'limpa@locafacil.com',   N'hash_af_04', N'(24) 99999-2004', N'Barra Mansa',   N'RJ'),
(5, N'Entulho Fácil',     N'56.789.012/0001-55', N'entulho@locafacil.com', N'hash_af_05', N'(24) 99999-2005', N'Barra Mansa',   N'RJ');
SET IDENTITY_INSERT dbo.afiliados OFF;

INSERT INTO dbo.coberturas (id_afiliado, cep_inicio, cep_fim, bairro, cidade, estado)
VALUES
(1, N'27200-000', N'27399-999', N'', N'Volta Redonda', N'RJ'),
(1, N'27400-000', N'27449-999', N'', N'Barra Mansa',   N'RJ'),
(2, N'27200-000', N'27299-999', N'', N'Volta Redonda', N'RJ'),
(2, N'27300-000', N'27399-999', N'', N'Volta Redonda', N'RJ'),
(3, N'27300-000', N'27399-999', N'', N'Volta Redonda', N'RJ'),
(4, N'27400-000', N'27499-999', N'', N'Barra Mansa',   N'RJ'),
(5, N'27400-000', N'27499-999', N'', N'Barra Mansa',   N'RJ');

SET IDENTITY_INSERT dbo.cacambas ON;
INSERT INTO dbo.cacambas (id_cacamba, id_afiliado, nome, tipo, capacidade, dimensoes, peso_max, preco, descricao, disponivel)
VALUES
( 1, 1, N'Caçamba Pequena 01', N'obra',     N'3m³',  N'1,80 x 1,20 x 0,80m', N'2 ton', 250.00, N'Ideal para pequenas reformas.', 1),
( 2, 1, N'Caçamba Média 01',   N'obra',     N'5m³',  N'2,40 x 1,50 x 1,00m', N'3 ton', 380.00, N'Para reformas médias.', 1),
( 3, 1, N'Caçamba Grande 01',  N'obra',     N'7m³',  N'3,00 x 1,60 x 1,20m', N'4 ton', 520.00, N'Para grandes volumes.', 1),
( 4, 1, N'Caçamba XL 01',      N'moveis',   N'10m³', N'3,60 x 1,80 x 1,40m', N'5 ton', 720.00, N'Para grandes projetos.', 0),
( 5, 2, N'Eco Pequena 01',     N'obra',     N'3m³',  N'1,80 x 1,20 x 0,80m', N'2 ton', 230.00, N'Modelo econômico para pequenas obras.', 1),
( 6, 2, N'Eco Média 01',       N'obra',     N'5m³',  N'2,40 x 1,50 x 1,00m', N'3 ton', 360.00, N'Boa para reformas residenciais.', 1),
( 7, 2, N'Eco Orgânica 01',    N'organico', N'7m³',  N'3,00 x 1,60 x 1,20m', N'4 ton', 500.00, N'Indicada para resíduos orgânicos.', 1),
( 8, 2, N'Eco Móveis 01',      N'moveis',   N'10m³', N'3,60 x 1,80 x 1,40m', N'5 ton', 690.00, N'Grande capacidade.', 1),
( 9, 3, N'Sul Pequena 01',     N'obra',     N'3m³',  N'1,80 x 1,20 x 0,80m', N'2 ton', 240.00, N'Caçamba compacta.', 1),
(10, 3, N'Sul Média 01',       N'obra',     N'5m³',  N'2,40 x 1,50 x 1,00m', N'3 ton', 370.00, N'Modelo mais procurado.', 1),
(11, 3, N'Sul Grande 01',      N'obra',     N'7m³',  N'3,00 x 1,60 x 1,20m', N'4 ton', 510.00, N'Alta capacidade.', 0),
-- RECONSTRUIDO (1 de 2): o arquivo original foi cortado a partir daqui
(12, 3, N'Sul Móveis 01',      N'moveis',   N'10m³', N'3,60 x 1,80 x 1,40m', N'5 ton', 710.00, N'Para descarte de móveis.', 1),
(13, 4, N'Limpa Pequena 01',   N'obra',     N'3m³',  N'1,80 x 1,20 x 0,80m', N'2 ton', 245.00, N'Caçamba compacta.', 1),
(14, 4, N'Limpa Média 01',     N'obra',     N'5m³',  N'2,40 x 1,50 x 1,00m', N'3 ton', 375.00, N'Para reformas médias.', 1),
(15, 5, N'Entulho Pequena 01', N'obra',     N'3m³',  N'1,80 x 1,20 x 0,80m', N'2 ton', 235.00, N'Caçamba compacta.', 1),
(16, 5, N'Entulho Grande 01',  N'obra',     N'7m³',  N'3,00 x 1,60 x 1,20m', N'4 ton', 505.00, N'Alta capacidade.', 1);
SET IDENTITY_INSERT dbo.cacambas OFF;
GO


/* ============================================================
   PARTE 2 . CAMADA BD2
   Cada funcao, procedure, trigger e view precisa ser o primeiro
   comando do seu lote, por isso tem um GO antes de cada uma.
   ============================================================ */

-- ------------------------------------------------------------
-- 2.1 FUNCOES
-- ------------------------------------------------------------

-- Converte CEP em inteiro comparavel ('27310-000' -> 27310000)
CREATE OR ALTER FUNCTION dbo.fn_cep_numerico (@cep NVARCHAR(20))
RETURNS INT
AS
BEGIN
    DECLARE @digitos NVARCHAR(20) =
        REPLACE(REPLACE(REPLACE(@cep, N'-', N''), N'.', N''), N' ', N'');

    IF @digitos IS NULL OR @digitos = N''
        RETURN NULL;

    -- completa com zeros a direita e corta em 8 digitos
    RETURN TRY_CAST(LEFT(@digitos + N'00000000', 8) AS INT);
END;
GO

-- 1 se o CEP cai em alguma faixa de cobertura do afiliado (EXISTS)
CREATE OR ALTER FUNCTION dbo.fn_afiliado_atende_cep (@id_afiliado BIGINT, @cep NVARCHAR(9))
RETURNS BIT
AS
BEGIN
    RETURN CASE WHEN EXISTS (
                SELECT 1
                FROM dbo.coberturas c
                WHERE c.id_afiliado = @id_afiliado
                  AND dbo.fn_cep_numerico(@cep) BETWEEN
                          ISNULL(dbo.fn_cep_numerico(c.cep_inicio), 0)
                      AND ISNULL(dbo.fn_cep_numerico(c.cep_fim), 99999999)
           ) THEN 1 ELSE 0 END;
END;
GO

-- 1 se existe pedido em andamento da cacamba com periodo sobreposto
-- Dois periodos se sobrepoem quando cada um comeca antes do outro terminar.
CREATE OR ALTER FUNCTION dbo.fn_cacamba_ocupada (
    @id_cacamba    BIGINT,
    @data          DATE,
    @data_fim      DATE,
    @ignora_pedido BIGINT
)
RETURNS BIT
AS
BEGIN
    RETURN CASE WHEN EXISTS (
                SELECT 1
                FROM dbo.pedidos p
                WHERE p.id_cacamba = @id_cacamba
                  AND p.status IN (N'pendente', N'a-caminho', N'entregue')
                  AND (@ignora_pedido IS NULL OR p.id_pedido <> @ignora_pedido)
                  AND p.data <= ISNULL(@data_fim, @data)
                  AND ISNULL(p.data_fim, p.data) >= @data
           ) THEN 1 ELSE 0 END;
END;
GO

-- Valor do aluguel: preco cobre ate 5 dias; cada dia extra soma 10% do preco.
-- Devolve NULL se a cacamba nao existir.
CREATE OR ALTER FUNCTION dbo.fn_calcula_valor_pedido (
    @id_cacamba BIGINT,
    @data       DATE,
    @data_fim   DATE
)
RETURNS DECIMAL(10,2)
AS
BEGIN
    DECLARE @preco DECIMAL(10,2), @dias INT, @extras INT;

    SELECT @preco = preco FROM dbo.cacambas WHERE id_cacamba = @id_cacamba;
    IF @preco IS NULL
        RETURN NULL;

    SET @dias   = DATEDIFF(DAY, @data, ISNULL(@data_fim, @data)) + 1;
    SET @dias   = CASE WHEN @dias < 1 THEN 1 ELSE @dias END;
    SET @extras = CASE WHEN @dias > 5 THEN @dias - 5 ELSE 0 END;

    RETURN ROUND(@preco + (@extras * @preco * 0.10), 2);
END;
GO

-- Faturamento (pedidos entregues/concluidos) de um afiliado no periodo
CREATE OR ALTER FUNCTION dbo.fn_faturamento_afiliado (
    @id_afiliado BIGINT,
    @inicio      DATE = NULL,
    @fim         DATE = NULL
)
RETURNS DECIMAL(12,2)
AS
BEGIN
    RETURN (
        SELECT ISNULL(SUM(p.valor), 0)
        FROM dbo.pedidos p
        WHERE p.id_afiliado = @id_afiliado
          AND p.status IN (N'entregue', N'concluido')
          AND (@inicio IS NULL OR p.data >= @inicio)
          AND (@fim    IS NULL OR p.data <= @fim)
    );
END;
GO

-- Catalogo: cacambas em operacao, de afiliados ativos, que cobrem o
-- CEP e estao livres no periodo. Funcao que retorna tabela.
-- Uso: SELECT * FROM dbo.fn_cacambas_disponiveis(N'27310-000', '2026-12-01', '2026-12-05', DEFAULT)
--      ORDER BY valor_estimado;
CREATE OR ALTER FUNCTION dbo.fn_cacambas_disponiveis (
    @cep      NVARCHAR(9),
    @data     DATE,
    @data_fim DATE         = NULL,
    @tipo     NVARCHAR(50) = NULL
)
RETURNS TABLE
AS
RETURN
    SELECT  c.id_cacamba,
            a.id_afiliado,
            a.empresa,
            c.nome AS cacamba,
            c.tipo,
            c.capacidade,
            c.preco,
            dbo.fn_calcula_valor_pedido(c.id_cacamba, @data, @data_fim) AS valor_estimado
    FROM dbo.cacambas c
    JOIN dbo.afiliados a ON a.id_afiliado = c.id_afiliado
    WHERE a.ativo = 1
      AND c.disponivel = 1
      AND (@tipo IS NULL OR c.tipo = @tipo)
      AND dbo.fn_afiliado_atende_cep(a.id_afiliado, @cep) = 1
      AND dbo.fn_cacamba_ocupada(c.id_cacamba, @data, @data_fim, NULL) = 0;
GO

-- Resumo mensal de um afiliado (GROUP BY por mes)
CREATE OR ALTER FUNCTION dbo.fn_resumo_mensal_afiliado (
    @id_afiliado BIGINT,
    @ano         INT = NULL
)
RETURNS TABLE
AS
RETURN
    SELECT  DATEFROMPARTS(YEAR(p.data), MONTH(p.data), 1)                       AS mes,
            COUNT(*)                                                             AS total_pedidos,
            SUM(CASE WHEN p.status = N'concluido' THEN 1 ELSE 0 END)             AS concluidos,
            SUM(CASE WHEN p.status = N'cancelado' THEN 1 ELSE 0 END)             AS cancelados,
            SUM(CASE WHEN p.status IN (N'entregue', N'concluido')
                     THEN p.valor ELSE 0 END)                                    AS faturamento,
            CAST(AVG(CASE WHEN p.status IN (N'entregue', N'concluido')
                          THEN p.valor END) AS DECIMAL(12,2))                    AS ticket_medio
    FROM dbo.pedidos p
    WHERE p.id_afiliado = @id_afiliado
      AND (@ano IS NULL OR YEAR(p.data) = @ano)
    GROUP BY DATEFROMPARTS(YEAR(p.data), MONTH(p.data), 1);
GO


-- ------------------------------------------------------------
-- 2.2 TRIGGERS
-- No SQL Server o trigger roda UMA vez por comando, e as linhas
-- afetadas ficam nas tabelas virtuais "inserted" e "deleted".
-- Um THROW dentro do trigger desfaz o comando inteiro.
-- ------------------------------------------------------------

-- 2.2.1 atualizado_em automatico em clientes e afiliados
CREATE OR ALTER TRIGGER dbo.tg_clientes_atualizado_em
ON dbo.clientes
AFTER UPDATE
AS
BEGIN
    SET NOCOUNT ON;
    UPDATE c SET atualizado_em = SYSDATETIME()
    FROM dbo.clientes c
    JOIN inserted i ON i.id_cliente = c.id_cliente;
END;
GO

CREATE OR ALTER TRIGGER dbo.tg_afiliados_atualizado_em
ON dbo.afiliados
AFTER UPDATE
AS
BEGIN
    SET NOCOUNT ON;
    UPDATE a SET atualizado_em = SYSDATETIME()
    FROM dbo.afiliados a
    JOIN inserted i ON i.id_afiliado = a.id_afiliado;
END;
GO

-- 2.2.2 Cacambas: atualizado_em + historico de reajuste de preco
CREATE OR ALTER TRIGGER dbo.tg_cacambas_update
ON dbo.cacambas
AFTER UPDATE
AS
BEGIN
    SET NOCOUNT ON;

    IF UPDATE(preco)
        INSERT INTO dbo.cacambas_preco_historico
            (id_cacamba, preco_anterior, preco_novo, variacao_percentual)
        SELECT i.id_cacamba, d.preco, i.preco,
               CASE WHEN d.preco > 0
                    THEN ROUND(((i.preco - d.preco) / d.preco) * 100, 2)
               END
        FROM inserted i
        JOIN deleted  d ON d.id_cacamba = i.id_cacamba
        WHERE i.preco <> d.preco;

    UPDATE c SET atualizado_em = SYSDATETIME()
    FROM dbo.cacambas c
    JOIN inserted i ON i.id_cacamba = c.id_cacamba;
END;
GO

-- 2.2.3 Coberturas: valida a faixa de CEP e padroniza a UF
CREATE OR ALTER TRIGGER dbo.tg_coberturas_valida
ON dbo.coberturas
AFTER INSERT, UPDATE
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @msg NVARCHAR(2048);

    SELECT TOP 1 @msg = CONCAT(N'Faixa de CEP invalida: ', i.cep_inicio,
                               N' e maior que ', i.cep_fim, N'.')
    FROM inserted i
    WHERE dbo.fn_cep_numerico(i.cep_fim) < dbo.fn_cep_numerico(i.cep_inicio);

    IF @msg IS NOT NULL
        THROW 50006, @msg, 1;

    UPDATE c SET estado = UPPER(c.estado)
    FROM dbo.coberturas c
    JOIN inserted i ON i.id_cobertura = c.id_cobertura;
END;
GO

-- 2.2.4 Pedidos . INSERT (INSTEAD OF)
-- O trigger recebe as linhas que a aplicacao tentou inserir,
-- completa e valida tudo e so entao grava de verdade:
--   . trava as cacambas envolvidas (reservas simultaneas esperam)
--   . preenche id_afiliado com o dono da cacamba, se vier nulo
--   . calcula o valor, se vier nulo ou zero
--   . usa o endereco do cliente, se vier vazio
--   . valida dono da cacamba, cliente e afiliado ativos,
--     cacamba em operacao e conflito de agenda
--   . grava a linha 'Pedido criado' no historico
CREATE OR ALTER TRIGGER dbo.tg_pedidos_insert
ON dbo.pedidos
INSTEAD OF INSERT
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @msg NVARCHAR(2048), @trava INT;

    -- trava as cacambas ate o fim da transacao
    SELECT @trava = COUNT(*)
    FROM dbo.cacambas WITH (UPDLOCK, HOLDLOCK)
    WHERE id_cacamba IN (SELECT id_cacamba FROM inserted);

    DECLARE @novos TABLE (
        linha         INT IDENTITY(1,1),
        id_cliente    BIGINT,
        id_cacamba    BIGINT,
        id_afiliado   BIGINT,
        afiliado_dono BIGINT,
        operando      BIT,
        status        NVARCHAR(30),
        data          DATE,
        data_fim      DATE,
        valor         DECIMAL(10,2),
        endereco      NVARCHAR(200)
    );

    INSERT INTO @novos (id_cliente, id_cacamba, id_afiliado, afiliado_dono, operando,
                        status, data, data_fim, valor, endereco)
    SELECT  i.id_cliente,
            i.id_cacamba,
            ISNULL(i.id_afiliado, c.id_afiliado),
            c.id_afiliado,
            c.disponivel,
            ISNULL(i.status, N'pendente'),
            i.data,
            i.data_fim,
            CASE WHEN ISNULL(i.valor, 0) = 0
                 THEN dbo.fn_calcula_valor_pedido(i.id_cacamba, i.data, i.data_fim)
                 ELSE i.valor END,
            CASE WHEN NULLIF(LTRIM(RTRIM(i.endereco)), N'') IS NULL
                 THEN ISNULL(cl.endereco, N'Endereco nao informado')
                 ELSE i.endereco END
    FROM inserted i
    LEFT JOIN dbo.cacambas c  ON c.id_cacamba  = i.id_cacamba
    LEFT JOIN dbo.clientes cl ON cl.id_cliente = i.id_cliente;

    -- cacamba existe?
    SELECT TOP 1 @msg = CONCAT(N'Cacamba ', id_cacamba, N' nao existe.')
    FROM @novos WHERE afiliado_dono IS NULL;
    IF @msg IS NOT NULL THROW 50001, @msg, 1;

    -- afiliado do pedido e o dono da cacamba?
    SELECT TOP 1 @msg = CONCAT(N'Inconsistencia: a cacamba ', id_cacamba,
                               N' pertence ao afiliado ', afiliado_dono,
                               N', e nao ao afiliado ', id_afiliado, N'.')
    FROM @novos WHERE id_afiliado <> afiliado_dono;
    IF @msg IS NOT NULL THROW 50002, @msg, 1;

    -- cliente ativo?
    SELECT TOP 1 @msg = CONCAT(N'Cliente ', n.id_cliente,
                               N' esta inativo ou nao existe e nao pode abrir pedidos.')
    FROM @novos n
    LEFT JOIN dbo.clientes cl ON cl.id_cliente = n.id_cliente
    WHERE ISNULL(cl.ativo, 0) = 0;
    IF @msg IS NOT NULL THROW 50003, @msg, 1;

    -- afiliado ativo?
    SELECT TOP 1 @msg = CONCAT(N'Afiliado ', n.id_afiliado,
                               N' esta inativo e nao pode receber pedidos.')
    FROM @novos n
    JOIN dbo.afiliados a ON a.id_afiliado = n.id_afiliado
    WHERE a.ativo = 0;
    IF @msg IS NOT NULL THROW 50004, @msg, 1;

    -- cacamba em operacao? (pedidos ja fechados passam)
    SELECT TOP 1 @msg = CONCAT(N'Cacamba ', id_cacamba,
                               N' esta fora de operacao (disponivel = 0).')
    FROM @novos
    WHERE operando = 0
      AND status IN (N'pendente', N'a-caminho', N'entregue');
    IF @msg IS NOT NULL THROW 50007, @msg, 1;

    -- conflito com pedidos ja gravados
    SELECT TOP 1 @msg = CONCAT(N'A cacamba ', id_cacamba,
                               N' ja possui pedido em andamento no periodo de ',
                               data, N' a ', ISNULL(data_fim, data), N'.')
    FROM @novos
    WHERE status IN (N'pendente', N'a-caminho', N'entregue')
      AND dbo.fn_cacamba_ocupada(id_cacamba, data, data_fim, NULL) = 1;
    IF @msg IS NOT NULL THROW 50005, @msg, 1;

    -- conflito entre as proprias linhas do mesmo INSERT
    SELECT TOP 1 @msg = CONCAT(N'O mesmo comando tenta reservar a cacamba ',
                               a.id_cacamba, N' duas vezes no mesmo periodo.')
    FROM @novos a
    JOIN @novos b ON b.id_cacamba = a.id_cacamba AND b.linha > a.linha
    WHERE a.status IN (N'pendente', N'a-caminho', N'entregue')
      AND b.status IN (N'pendente', N'a-caminho', N'entregue')
      AND a.data <= ISNULL(b.data_fim, b.data)
      AND b.data <= ISNULL(a.data_fim, a.data);
    IF @msg IS NOT NULL THROW 50005, @msg, 1;

    -- grava de verdade e registra no historico
    DECLARE @criados TABLE (id_pedido BIGINT, status NVARCHAR(30), valor DECIMAL(10,2));

    INSERT INTO dbo.pedidos (id_cliente, id_cacamba, id_afiliado, status,
                             data, data_fim, valor, endereco)
    OUTPUT inserted.id_pedido, inserted.status, inserted.valor INTO @criados
    SELECT id_cliente, id_cacamba, id_afiliado, status, data, data_fim, valor, endereco
    FROM @novos
    ORDER BY linha;

    INSERT INTO dbo.pedidos_historico
        (id_pedido, status_anterior, status_novo, valor_anterior, valor_novo, observacao)
    SELECT id_pedido, NULL, status, NULL, valor, N'Pedido criado'
    FROM @criados;
END;
GO

-- 2.2.5 Pedidos . UPDATE (AFTER)
--   . fluxo de status permitido
--   . coerencia dono da cacamba / afiliado
--   . cacamba em operacao ao trocar de cacamba
--   . conflito de agenda
--   . recalcula valor zerado e preenche atualizado_em
--   . grava mudancas de status e valor no historico
CREATE OR ALTER TRIGGER dbo.tg_pedidos_update
ON dbo.pedidos
AFTER UPDATE
AS
BEGIN
    SET NOCOUNT ON;
    IF NOT EXISTS (SELECT 1 FROM inserted) RETURN;
    DECLARE @msg NVARCHAR(2048), @trava INT;

    -- fluxo de status
    SELECT TOP 1 @msg = CONCAT(N'Transicao de status invalida no pedido ', i.id_pedido,
                               N': "', d.status, N'" -> "', i.status, N'".')
    FROM inserted i
    JOIN deleted  d ON d.id_pedido = i.id_pedido
    WHERE i.status <> d.status
      AND NOT (   (d.status = N'pendente'  AND i.status IN (N'a-caminho', N'cancelado'))
               OR (d.status = N'a-caminho' AND i.status IN (N'entregue',  N'cancelado'))
               OR (d.status = N'entregue'  AND i.status IN (N'concluido', N'cancelado')));
    IF @msg IS NOT NULL THROW 50013, @msg, 1;

    -- trava as cacambas das linhas que mudaram de cacamba, data ou status
    SELECT @trava = COUNT(*)
    FROM dbo.cacambas WITH (UPDLOCK, HOLDLOCK)
    WHERE id_cacamba IN (SELECT id_cacamba FROM inserted);

    -- afiliado tem que ser o dono da cacamba
    SELECT TOP 1 @msg = CONCAT(N'Inconsistencia: a cacamba ', i.id_cacamba,
                               N' pertence ao afiliado ', c.id_afiliado,
                               N', e nao ao afiliado ', i.id_afiliado, N'.')
    FROM inserted i
    JOIN dbo.cacambas c ON c.id_cacamba = i.id_cacamba
    WHERE i.id_afiliado <> c.id_afiliado;
    IF @msg IS NOT NULL THROW 50002, @msg, 1;

    -- trocar para cacamba fora de operacao
    SELECT TOP 1 @msg = CONCAT(N'Cacamba ', i.id_cacamba,
                               N' esta fora de operacao (disponivel = 0).')
    FROM inserted i
    JOIN deleted  d ON d.id_pedido = i.id_pedido
    JOIN dbo.cacambas c ON c.id_cacamba = i.id_cacamba
    WHERE i.id_cacamba <> d.id_cacamba
      AND c.disponivel = 0
      AND i.status IN (N'pendente', N'a-caminho', N'entregue');
    IF @msg IS NOT NULL THROW 50007, @msg, 1;

    -- conflito de agenda (a tabela ja tem os valores novos)
    SELECT TOP 1 @msg = CONCAT(N'A cacamba ', i.id_cacamba,
                               N' ja possui pedido em andamento no periodo de ',
                               i.data, N' a ', ISNULL(i.data_fim, i.data), N'.')
    FROM inserted i
    JOIN deleted  d ON d.id_pedido = i.id_pedido
    WHERE i.status IN (N'pendente', N'a-caminho', N'entregue')
      AND (   i.id_cacamba <> d.id_cacamba
           OR i.data <> d.data
           OR ISNULL(i.data_fim, '19000101') <> ISNULL(d.data_fim, '19000101')
           OR i.status <> d.status)
      AND dbo.fn_cacamba_ocupada(i.id_cacamba, i.data, i.data_fim, i.id_pedido) = 1;
    IF @msg IS NOT NULL THROW 50005, @msg, 1;

    -- valor zerado e atualizado_em
    -- (este UPDATE nao dispara o trigger de novo: RECURSIVE_TRIGGERS e OFF)
    UPDATE p
       SET atualizado_em = SYSDATETIME(),
           valor = CASE WHEN p.valor = 0
                        THEN dbo.fn_calcula_valor_pedido(p.id_cacamba, p.data, p.data_fim)
                        ELSE p.valor END
    FROM dbo.pedidos p
    JOIN inserted i ON i.id_pedido = p.id_pedido;

    -- historico
    INSERT INTO dbo.pedidos_historico
        (id_pedido, status_anterior, status_novo, valor_anterior, valor_novo, observacao)
    SELECT p.id_pedido, d.status, p.status, d.valor, p.valor,
           CASE WHEN p.status <> d.status AND p.valor <> d.valor THEN N'Status e valor alterados'
                WHEN p.status <> d.status                        THEN N'Status alterado'
                ELSE N'Valor alterado' END
    FROM dbo.pedidos p
    JOIN deleted d ON d.id_pedido = p.id_pedido
    WHERE p.status <> d.status OR p.valor <> d.valor;
END;
GO

-- 2.2.6 Pedidos . DELETE bloqueado (INSTEAD OF)
-- Pedido e registro financeiro: o caminho e cancelar
-- (sp_cancelar_pedido), nunca apagar.
-- Excecao deliberada, por exemplo para limpar dados de teste:
--   EXEC sp_set_session_context N'permitir_exclusao', N'on';
--   DELETE FROM pedidos WHERE ...;
--   EXEC sp_set_session_context N'permitir_exclusao', NULL;
-- O TRUNCATE TABLE pedidos ja e barrado pelo proprio SQL Server,
-- porque pedidos_historico tem chave estrangeira para pedidos.
CREATE OR ALTER TRIGGER dbo.tg_pedidos_bloqueia_delete
ON dbo.pedidos
INSTEAD OF DELETE
AS
BEGIN
    SET NOCOUNT ON;
    IF NOT EXISTS (SELECT 1 FROM deleted) RETURN;

    IF CAST(SESSION_CONTEXT(N'permitir_exclusao') AS NVARCHAR(10)) = N'on'
    BEGIN
        DELETE FROM dbo.pedidos
        WHERE id_pedido IN (SELECT id_pedido FROM deleted);
        RETURN;
    END;

    DECLARE @msg NVARCHAR(2048);
    SELECT TOP 1 @msg = CONCAT(N'Pedido ', id_pedido, N' nao pode ser apagado (status atual: ',
                               status, N'). Use EXEC sp_cancelar_pedido ', id_pedido,
                               N', ''motivo''.')
    FROM deleted
    ORDER BY id_pedido;

    THROW 50019, @msg, 1;
END;
GO


-- ------------------------------------------------------------
-- 2.3 VIEWS
-- ------------------------------------------------------------

-- Pedido com cliente, cacamba e afiliado, dias de locacao e atraso
CREATE OR ALTER VIEW dbo.vw_pedidos_detalhados
AS
SELECT  p.id_pedido,
        p.status,
        p.data                                                    AS data_inicio,
        p.data_fim,
        DATEDIFF(DAY, p.data, ISNULL(p.data_fim, p.data)) + 1     AS dias_locacao,
        p.valor,
        CAST(p.valor / NULLIF(DATEDIFF(DAY, p.data, ISNULL(p.data_fim, p.data)) + 1, 0)
             AS DECIMAL(10,2))                                    AS valor_por_dia,
        p.endereco,
        cl.id_cliente,
        cl.nome                                                   AS cliente,
        cl.telefone                                               AS telefone_cliente,
        ca.id_cacamba,
        ca.nome                                                   AS cacamba,
        ca.tipo                                                   AS tipo_cacamba,
        ca.capacidade,
        af.id_afiliado,
        af.empresa                                                AS afiliado,
        af.cidade                                                 AS cidade_afiliado,
        af.estado                                                 AS estado_afiliado,
        CAST(CASE
                WHEN p.status IN (N'concluido', N'cancelado') THEN 0
                WHEN ISNULL(p.data_fim, p.data) < CAST(GETDATE() AS DATE) THEN 1
                ELSE 0
             END AS BIT)                                          AS em_atraso,
        p.criado_em
FROM dbo.pedidos   p
JOIN dbo.clientes  cl ON cl.id_cliente  = p.id_cliente
JOIN dbo.cacambas  ca ON ca.id_cacamba  = p.id_cacamba
JOIN dbo.afiliados af ON af.id_afiliado = p.id_afiliado;
GO

-- Indicadores por afiliado (subqueries escalares correlacionadas)
-- cacambas_livres = em operacao e sem pedido em andamento hoje
CREATE OR ALTER VIEW dbo.vw_afiliados_desempenho
AS
SELECT  a.id_afiliado,
        a.empresa,
        a.cidade,
        a.estado,
        a.ativo,
        (SELECT COUNT(*) FROM dbo.cacambas c
          WHERE c.id_afiliado = a.id_afiliado)                              AS total_cacambas,
        (SELECT COUNT(*) FROM dbo.cacambas c
          WHERE c.id_afiliado = a.id_afiliado
            AND c.disponivel = 1
            AND dbo.fn_cacamba_ocupada(c.id_cacamba, CAST(GETDATE() AS DATE), NULL, NULL) = 0)
                                                                            AS cacambas_livres,
        (SELECT COUNT(*) FROM dbo.pedidos p
          WHERE p.id_afiliado = a.id_afiliado)                              AS total_pedidos,
        (SELECT COUNT(*) FROM dbo.pedidos p
          WHERE p.id_afiliado = a.id_afiliado
            AND p.status IN (N'pendente', N'a-caminho', N'entregue'))       AS pedidos_em_andamento,
        (SELECT COUNT(*) FROM dbo.pedidos p
          WHERE p.id_afiliado = a.id_afiliado
            AND p.status = N'cancelado')                                    AS pedidos_cancelados,
        dbo.fn_faturamento_afiliado(a.id_afiliado, NULL, NULL)              AS faturamento,
        (SELECT CAST(AVG(p.valor) AS DECIMAL(10,2)) FROM dbo.pedidos p
          WHERE p.id_afiliado = a.id_afiliado
            AND p.status IN (N'entregue', N'concluido'))                    AS ticket_medio,
        (SELECT CAST(100.0 * SUM(CASE WHEN p.status = N'cancelado' THEN 1 ELSE 0 END)
                     / NULLIF(COUNT(*), 0) AS DECIMAL(5,2))
           FROM dbo.pedidos p
          WHERE p.id_afiliado = a.id_afiliado)                              AS taxa_cancelamento_pct
FROM dbo.afiliados a;
GO

-- Faturamento mes a mes por afiliado
CREATE OR ALTER VIEW dbo.vw_faturamento_mensal
AS
SELECT  a.id_afiliado,
        a.empresa,
        DATEFROMPARTS(YEAR(p.data), MONTH(p.data), 1)                            AS mes,
        COUNT(*)                                                                 AS pedidos,
        SUM(CASE WHEN p.status IN (N'entregue', N'concluido') THEN p.valor END)  AS faturamento,
        CAST(AVG(CASE WHEN p.status IN (N'entregue', N'concluido') THEN p.valor END)
             AS DECIMAL(10,2))                                                   AS ticket_medio
FROM dbo.pedidos p
JOIN dbo.afiliados a ON a.id_afiliado = p.id_afiliado
GROUP BY a.id_afiliado, a.empresa, DATEFROMPARTS(YEAR(p.data), MONTH(p.data), 1);
GO

-- Clientes ativos que nunca alugaram (NOT EXISTS)
CREATE OR ALTER VIEW dbo.vw_clientes_sem_pedidos
AS
SELECT  cl.id_cliente, cl.nome, cl.email, cl.telefone, cl.cep, cl.criado_em
FROM dbo.clientes cl
WHERE cl.ativo = 1
  AND NOT EXISTS (SELECT 1 FROM dbo.pedidos p WHERE p.id_cliente = cl.id_cliente);
GO

-- Cacambas com preco acima da media do proprio tipo (subquery correlacionada)
CREATE OR ALTER VIEW dbo.vw_cacambas_acima_media_tipo
AS
SELECT  c.id_cacamba,
        c.nome,
        c.tipo,
        c.capacidade,
        c.preco,
        (SELECT CAST(AVG(c2.preco) AS DECIMAL(10,2))
           FROM dbo.cacambas c2 WHERE c2.tipo = c.tipo)                      AS media_do_tipo,
        CAST(c.preco - (SELECT AVG(c2.preco)
                          FROM dbo.cacambas c2 WHERE c2.tipo = c.tipo)
             AS DECIMAL(10,2))                                                AS diferenca,
        a.empresa
FROM dbo.cacambas c
JOIN dbo.afiliados a ON a.id_afiliado = c.id_afiliado
WHERE c.preco > (SELECT AVG(c3.preco) FROM dbo.cacambas c3 WHERE c3.tipo = c.tipo);
GO

-- Ranking de cacambas mais alugadas (funcoes de janela)
CREATE OR ALTER VIEW dbo.vw_ranking_cacambas
AS
WITH locacoes AS (
    SELECT  c.id_cacamba,
            c.nome    AS cacamba,
            c.tipo,
            a.empresa,
            COUNT(p.id_pedido)                                               AS vezes_alugada,
            ISNULL(SUM(CASE WHEN p.status IN (N'entregue', N'concluido')
                            THEN p.valor END), 0)                            AS receita
    FROM dbo.cacambas c
    JOIN dbo.afiliados a ON a.id_afiliado = c.id_afiliado
    LEFT JOIN dbo.pedidos p ON p.id_cacamba = c.id_cacamba
                           AND p.status <> N'cancelado'
    GROUP BY c.id_cacamba, c.nome, c.tipo, a.empresa
)
SELECT  l.*,
        RANK()       OVER (ORDER BY l.vezes_alugada DESC, l.receita DESC)     AS posicao_geral,
        DENSE_RANK() OVER (PARTITION BY l.tipo ORDER BY l.vezes_alugada DESC) AS posicao_no_tipo,
        CAST(100.0 * l.receita / NULLIF(SUM(l.receita) OVER (), 0)
             AS DECIMAL(5,2))                                                 AS pct_receita_total
FROM locacoes l;
GO

-- Situacao de cada cacamba: em operacao x ocupacao pelos pedidos
CREATE OR ALTER VIEW dbo.vw_cacambas_situacao
AS
SELECT  c.id_cacamba,
        c.nome        AS cacamba,
        c.tipo,
        c.preco,
        a.empresa,
        c.disponivel  AS em_operacao,
        CAST(CASE WHEN EXISTS (
                SELECT 1 FROM dbo.pedidos p
                WHERE p.id_cacamba = c.id_cacamba
                  AND p.status IN (N'pendente', N'a-caminho', N'entregue'))
             THEN 1 ELSE 0 END AS BIT)                                       AS tem_pedido_em_andamento,
        (SELECT TOP 1 p.id_pedido FROM dbo.pedidos p
          WHERE p.id_cacamba = c.id_cacamba
            AND p.status IN (N'pendente', N'a-caminho', N'entregue')
          ORDER BY p.data)                                                   AS pedido_atual,
        (SELECT MAX(ISNULL(p.data_fim, p.data)) FROM dbo.pedidos p
          WHERE p.id_cacamba = c.id_cacamba
            AND p.status IN (N'pendente', N'a-caminho', N'entregue'))        AS livre_a_partir_de
FROM dbo.cacambas c
JOIN dbo.afiliados a ON a.id_afiliado = c.id_afiliado;
GO


-- ------------------------------------------------------------
-- 2.4 STORED PROCEDURES (usar com EXEC)
-- ------------------------------------------------------------

-- Criar pedido
-- DECLARE @id BIGINT;
-- EXEC dbo.sp_criar_pedido 1, 3, '2026-12-01', '2026-12-05', NULL, @id OUTPUT;
-- SELECT @id;
CREATE OR ALTER PROCEDURE dbo.sp_criar_pedido
    @id_cliente BIGINT,
    @id_cacamba BIGINT,
    @data       DATE,
    @data_fim   DATE          = NULL,
    @endereco   NVARCHAR(200) = NULL,
    @id_pedido  BIGINT        = NULL OUTPUT
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @id_afiliado BIGINT, @operando BIT, @cep NVARCHAR(9),
            @valor DECIMAL(10,2), @msg NVARCHAR(2048);

    IF @data IS NULL
        THROW 50010, N'A data de inicio do pedido e obrigatoria.', 1;

    IF @data_fim IS NOT NULL AND @data_fim < @data
    BEGIN
        SET @msg = CONCAT(N'A data final (', @data_fim,
                          N') nao pode ser anterior a data inicial (', @data, N').');
        THROW 50011, @msg, 1;
    END;

    SELECT @id_afiliado = id_afiliado, @operando = disponivel
    FROM dbo.cacambas
    WHERE id_cacamba = @id_cacamba;

    IF @id_afiliado IS NULL
    BEGIN
        SET @msg = CONCAT(N'Cacamba ', @id_cacamba, N' nao encontrada.');
        THROW 50001, @msg, 1;
    END;

    IF @operando = 0
    BEGIN
        SET @msg = CONCAT(N'Cacamba ', @id_cacamba, N' esta fora de operacao (disponivel = 0).');
        THROW 50007, @msg, 1;
    END;

    IF dbo.fn_cacamba_ocupada(@id_cacamba, @data, @data_fim, NULL) = 1
    BEGIN
        SET @msg = CONCAT(N'Cacamba ', @id_cacamba, N' indisponivel no periodo de ',
                          @data, N' a ', ISNULL(@data_fim, @data), N'.');
        THROW 50005, @msg, 1;
    END;

    -- aviso (nao bloqueia): CEP do cliente fora da cobertura
    SELECT @cep = cep FROM dbo.clientes WHERE id_cliente = @id_cliente;
    IF @cep IS NOT NULL AND dbo.fn_afiliado_atende_cep(@id_afiliado, @cep) = 0
        PRINT CONCAT(N'Atencao: o CEP ', @cep,
                     N' esta fora das faixas de cobertura do afiliado ', @id_afiliado, N'.');

    SET @valor = dbo.fn_calcula_valor_pedido(@id_cacamba, @data, @data_fim);

    -- o trigger tg_pedidos_insert refaz as checagens com a cacamba travada
    INSERT INTO dbo.pedidos (id_cliente, id_cacamba, id_afiliado, status,
                             data, data_fim, valor, endereco)
    VALUES (@id_cliente, @id_cacamba, @id_afiliado, N'pendente',
            @data, @data_fim, @valor, @endereco);

    -- o INSERT passa pelo trigger INSTEAD OF, entao SCOPE_IDENTITY()
    -- nao enxerga o id gerado; ele e localizado pela reserva unica
    SELECT @id_pedido = MAX(id_pedido)
    FROM dbo.pedidos
    WHERE id_cacamba = @id_cacamba AND data = @data AND status = N'pendente';

    PRINT CONCAT(N'Pedido ', @id_pedido, N' criado. Valor calculado: R$ ', @valor, N'.');
END;
GO

-- Atualizar status respeitando o fluxo
-- EXEC dbo.sp_atualizar_status_pedido 5, N'entregue', N'Entrega confirmada';
CREATE OR ALTER PROCEDURE dbo.sp_atualizar_status_pedido
    @id_pedido   BIGINT,
    @novo_status NVARCHAR(30),
    @observacao  NVARCHAR(300) = NULL
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @atual NVARCHAR(30), @permitidos NVARCHAR(100), @msg NVARCHAR(2048);

    IF @novo_status IS NULL OR LTRIM(RTRIM(@novo_status)) = N''
    BEGIN
        SET @msg = CONCAT(N'Informe o novo status do pedido ', @id_pedido, N'.');
        THROW 50018, @msg, 1;
    END;

    SELECT @atual = status FROM dbo.pedidos WHERE id_pedido = @id_pedido;

    IF @atual IS NULL
    BEGIN
        SET @msg = CONCAT(N'Pedido ', @id_pedido, N' nao encontrado.');
        THROW 50012, @msg, 1;
    END;

    IF @atual = @novo_status
    BEGIN
        PRINT CONCAT(N'Pedido ', @id_pedido, N' ja esta no status ', @novo_status, N'. Nada a fazer.');
        RETURN;
    END;

    SET @permitidos = CASE @atual
        WHEN N'pendente'  THEN N'a-caminho, cancelado'
        WHEN N'a-caminho' THEN N'entregue, cancelado'
        WHEN N'entregue'  THEN N'concluido, cancelado'
        ELSE N'nenhum, e um status final'
    END;

    IF NOT (   (@atual = N'pendente'  AND @novo_status IN (N'a-caminho', N'cancelado'))
            OR (@atual = N'a-caminho' AND @novo_status IN (N'entregue',  N'cancelado'))
            OR (@atual = N'entregue'  AND @novo_status IN (N'concluido', N'cancelado')))
    BEGIN
        SET @msg = CONCAT(N'Transicao invalida: de "', @atual, N'" para "', @novo_status,
                          N'". Permitido a partir de "', @atual, N'": ', @permitidos, N'.');
        THROW 50013, @msg, 1;
    END;

    UPDATE dbo.pedidos SET status = @novo_status WHERE id_pedido = @id_pedido;

    -- complementa a trilha de auditoria com a observacao
    IF @observacao IS NOT NULL
        UPDATE dbo.pedidos_historico
           SET observacao = @observacao,
               origem     = N'procedure'
         WHERE id_historico = (SELECT MAX(h.id_historico)
                               FROM dbo.pedidos_historico h
                               WHERE h.id_pedido = @id_pedido);

    PRINT CONCAT(N'Pedido ', @id_pedido, N': ', @atual, N' -> ', @novo_status, N'.');
END;
GO

-- Cancelar pedido com motivo
-- EXEC dbo.sp_cancelar_pedido 6, N'Cliente desistiu da obra';
CREATE OR ALTER PROCEDURE dbo.sp_cancelar_pedido
    @id_pedido BIGINT,
    @motivo    NVARCHAR(280) = NULL
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @status NVARCHAR(30), @msg NVARCHAR(2048), @obs NVARCHAR(300);

    SELECT @status = status FROM dbo.pedidos WHERE id_pedido = @id_pedido;

    IF @status IS NULL
    BEGIN
        SET @msg = CONCAT(N'Pedido ', @id_pedido, N' nao encontrado.');
        THROW 50012, @msg, 1;
    END;

    IF @status IN (N'concluido', N'cancelado')
    BEGIN
        SET @msg = CONCAT(N'Pedido ', @id_pedido, N' esta "', @status,
                          N'" e nao pode mais ser cancelado.');
        THROW 50014, @msg, 1;
    END;

    SET @obs = ISNULL(N'Cancelamento: ' + @motivo, N'Cancelado sem motivo informado');
    EXEC dbo.sp_atualizar_status_pedido @id_pedido, N'cancelado', @obs;
END;
GO

-- Reajuste de precos de um afiliado (UPDATE em lote)
-- DECLARE @n INT; EXEC dbo.sp_reajustar_precos_afiliado 1, 5.0, NULL, @n OUTPUT; SELECT @n;
CREATE OR ALTER PROCEDURE dbo.sp_reajustar_precos_afiliado
    @id_afiliado BIGINT,
    @percentual  DECIMAL(9,4),
    @tipo        NVARCHAR(50) = NULL,
    @afetadas    INT          = NULL OUTPUT
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @msg NVARCHAR(2048);

    IF @percentual IS NULL OR @percentual < -50 OR @percentual > 50
    BEGIN
        SET @msg = CONCAT(N'Percentual de reajuste invalido (', @percentual,
                          N'). Use um valor entre -50 e 50.');
        THROW 50015, @msg, 1;
    END;

    IF NOT EXISTS (SELECT 1 FROM dbo.afiliados WHERE id_afiliado = @id_afiliado)
    BEGIN
        SET @msg = CONCAT(N'Afiliado ', @id_afiliado, N' nao encontrado.');
        THROW 50016, @msg, 1;
    END;

    SELECT @afetadas = COUNT(*)
    FROM dbo.cacambas
    WHERE id_afiliado = @id_afiliado AND (@tipo IS NULL OR tipo = @tipo);

    UPDATE dbo.cacambas
       SET preco = ROUND(preco * (1 + @percentual / 100.0), 2)
     WHERE id_afiliado = @id_afiliado
       AND (@tipo IS NULL OR tipo = @tipo);

    PRINT CONCAT(@afetadas, N' cacamba(s) reajustada(s) em ', CAST(@percentual AS DECIMAL(9,2)),
                 N'%. Historico gravado em cacambas_preco_historico.');
END;
GO

-- Desativar afiliado com seguranca
-- EXEC dbo.sp_desativar_afiliado 5;
CREATE OR ALTER PROCEDURE dbo.sp_desativar_afiliado
    @id_afiliado BIGINT
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @abertos INT, @msg NVARCHAR(2048);

    SELECT @abertos = COUNT(*)
    FROM dbo.pedidos
    WHERE id_afiliado = @id_afiliado
      AND status IN (N'pendente', N'a-caminho', N'entregue');

    IF @abertos > 0
    BEGIN
        SET @msg = CONCAT(N'Afiliado ', @id_afiliado, N' possui ', @abertos,
                          N' pedido(s) em andamento. Finalize-os antes de desativar.');
        THROW 50017, @msg, 1;
    END;

    UPDATE dbo.afiliados SET ativo = 0 WHERE id_afiliado = @id_afiliado;

    UPDATE dbo.cacambas SET disponivel = 0
    WHERE id_afiliado = @id_afiliado AND disponivel = 1;

    PRINT CONCAT(N'Afiliado ', @id_afiliado, N' desativado e frota retirada de operacao.');
END;
GO

-- Rotina de fechamento: conclui pedidos entregues e vencidos
-- (cursor com TRY/CATCH por pedido)
-- DECLARE @t INT; EXEC dbo.sp_concluir_pedidos_vencidos 2, @t OUTPUT; SELECT @t;
CREATE OR ALTER PROCEDURE dbo.sp_concluir_pedidos_vencidos
    @dias_tolerancia INT = 0,
    @total           INT = NULL OUTPUT
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @id BIGINT, @erros INT = 0;
    SET @total = 0;

    DECLARE cur_pedidos CURSOR LOCAL FAST_FORWARD FOR
        SELECT id_pedido
        FROM dbo.pedidos
        WHERE status = N'entregue'
          AND ISNULL(data_fim, data) < DATEADD(DAY, -ISNULL(@dias_tolerancia, 0), CAST(GETDATE() AS DATE))
        ORDER BY id_pedido;

    OPEN cur_pedidos;
    FETCH NEXT FROM cur_pedidos INTO @id;

    WHILE @@FETCH_STATUS = 0
    BEGIN
        BEGIN TRY
            EXEC dbo.sp_atualizar_status_pedido @id, N'concluido',
                 N'Conclusao automatica pela rotina de fechamento';
            SET @total += 1;
        END TRY
        BEGIN CATCH
            IF XACT_STATE() <> 0 ROLLBACK;
            SET @erros += 1;
            PRINT CONCAT(N'Falha ao concluir o pedido ', @id, N': ', ERROR_MESSAGE());
        END CATCH;

        FETCH NEXT FROM cur_pedidos INTO @id;
    END;

    CLOSE cur_pedidos;
    DEALLOCATE cur_pedidos;

    PRINT CONCAT(N'Rotina finalizada. Concluidos: ', @total, N'. Falhas: ', @erros, N'.');
END;
GO


/* ============================================================
   PARTE 3 . PEDIDOS DE TESTE
   RECONSTRUIDO (2 de 2): este bloco nao veio no arquivo enviado.
   Inseridos depois dos triggers: cada um passa pela validacao e
   ganha a linha 'Pedido criado' no historico. Um INSERT por
   pedido para que os ids saiam na ordem 1 a 8.
   ============================================================ */
INSERT INTO dbo.pedidos (id_cliente, id_cacamba, id_afiliado, status, data, data_fim, valor, endereco)
VALUES ( 1,  1, 1, N'concluido', '2026-08-01', '2026-08-05', 250.00, N'Rua das Flores, 45, Volta Redonda - RJ');
INSERT INTO dbo.pedidos (id_cliente, id_cacamba, id_afiliado, status, data, data_fim, valor, endereco)
VALUES ( 2,  2, 1, N'concluido', '2026-08-10', '2026-08-15', 380.00, N'Rua Principal, 120, Volta Redonda - RJ');
INSERT INTO dbo.pedidos (id_cliente, id_cacamba, id_afiliado, status, data, data_fim, valor, endereco)
VALUES ( 3,  5, 2, N'concluido', '2026-09-02', '2026-09-07', 230.00, N'Rua A, 80, Volta Redonda - RJ');
INSERT INTO dbo.pedidos (id_cliente, id_cacamba, id_afiliado, status, data, data_fim, valor, endereco)
VALUES ( 4,  6, 2, N'entregue',  '2026-10-01', '2026-10-06', 360.00, N'Rua B, 210, Volta Redonda - RJ');
INSERT INTO dbo.pedidos (id_cliente, id_cacamba, id_afiliado, status, data, data_fim, valor, endereco)
VALUES ( 5,  9, 3, N'a-caminho', '2026-11-20', '2026-11-25', 240.00, N'Rua C, 15, Volta Redonda - RJ');
INSERT INTO dbo.pedidos (id_cliente, id_cacamba, id_afiliado, status, data, data_fim, valor, endereco)
VALUES ( 6, 10, 3, N'pendente',  '2026-11-28', '2026-12-03', 370.00, N'Rua D, 60, Volta Redonda - RJ');
INSERT INTO dbo.pedidos (id_cliente, id_cacamba, id_afiliado, status, data, data_fim, valor, endereco)
VALUES (12, 14, 4, N'cancelado', '2026-10-10', '2026-10-14', 245.00, N'Rua J, 140, Barra Mansa - RJ');
INSERT INTO dbo.pedidos (id_cliente, id_cacamba, id_afiliado, status, data, data_fim, valor, endereco)
VALUES (11, 16, 5, N'concluido', '2026-09-15', '2026-09-20', 235.00, N'Rua I, 55, Barra Mansa - RJ');
GO

PRINT N'Banco LocaFacil criado com sucesso.';
GO

/* Conferencia rapida do que foi criado:
   SELECT name, type_desc FROM sys.objects
    WHERE type IN ('FN','IF','P','TR','V') ORDER BY type_desc, name;
*/


/* ============================================================================
   PARTE 4 . PROTECAO CONTRA EXCLUSAO DE PESSOAS
   ============================================================================
   Regra de negocio: cliente e afiliado nao sao apagados do banco, sao
   DESATIVADOS (exclusao logica, coluna 'ativo'), porque o historico de
   pedidos precisa continuar integro para faturamento e auditoria.

   A protecao vale mesmo quando a pessoa nao tem nenhum pedido, e mesmo
   que o DELETE venha direto da ferramenta de banco ou da aplicacao.
   ============================================================================ */


/* ------------------------------------------------------------
   1. Desativacao de cliente (o caminho correto)
   ------------------------------------------------------------ */
CREATE OR ALTER PROCEDURE dbo.sp_desativar_cliente
    @id_cliente BIGINT,
    @motivo     NVARCHAR(200) = NULL
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @ativo BIT, @abertos INT, @msg NVARCHAR(2048);

    SELECT @ativo = ativo FROM dbo.clientes WHERE id_cliente = @id_cliente;

    IF @ativo IS NULL
    BEGIN
        SET @msg = CONCAT(N'Cliente ', @id_cliente, N' nao existe.');
        THROW 50020, @msg, 1;
    END;

    IF @ativo = 0
    BEGIN
        SET @msg = CONCAT(N'Cliente ', @id_cliente, N' ja esta desativado.');
        THROW 50021, @msg, 1;
    END;

    SELECT @abertos = COUNT(*)
      FROM dbo.pedidos
     WHERE id_cliente = @id_cliente
       AND status IN (N'pendente', N'a-caminho', N'entregue');

    IF @abertos > 0
    BEGIN
        SET @msg = CONCAT(N'Cliente ', @id_cliente, N' possui ', @abertos,
                          N' pedido(s) em andamento. Finalize-os antes de desativar.');
        THROW 50022, @msg, 1;
    END;

    -- a coluna atualizado_em e preenchida pelo trigger tg_clientes_atualizado_em
    UPDATE dbo.clientes SET ativo = 0 WHERE id_cliente = @id_cliente;

    PRINT CONCAT(N'Cliente ', @id_cliente, N' desativado.',
                 CASE WHEN @motivo IS NULL THEN N'' ELSE CONCAT(N' Motivo: ', @motivo) END);
END;
GO


/* ------------------------------------------------------------
   2. Bloqueio de DELETE em clientes
   ------------------------------------------------------------
   INSTEAD OF DELETE: o comando nem chega a executar.
   A unica saida e a chave de sessao 'permitir_exclusao', que
   libera a exclusao fisica APENAS para quem nunca teve pedido
   (caso de cadastro duplicado ou erro de digitacao).
   ------------------------------------------------------------ */
CREATE OR ALTER TRIGGER dbo.tg_clientes_bloqueia_delete
ON dbo.clientes
INSTEAD OF DELETE
AS
BEGIN
    SET NOCOUNT ON;
    IF NOT EXISTS (SELECT 1 FROM deleted) RETURN;

    DECLARE @msg NVARCHAR(2048);

    IF CAST(SESSION_CONTEXT(N'permitir_exclusao') AS NVARCHAR(10)) = N'on'
    BEGIN
        IF EXISTS (SELECT 1
                     FROM deleted d
                    WHERE EXISTS (SELECT 1 FROM dbo.pedidos p
                                   WHERE p.id_cliente = d.id_cliente))
        BEGIN
            SELECT TOP 1 @msg = CONCAT(N'Cliente ', d.id_cliente, N' (', d.nome,
                   N') possui historico de pedidos e nao pode ser apagado nem com autorizacao. ',
                   N'Use EXEC dbo.sp_desativar_cliente ', d.id_cliente, N'.')
              FROM deleted d
             WHERE EXISTS (SELECT 1 FROM dbo.pedidos p WHERE p.id_cliente = d.id_cliente)
             ORDER BY d.id_cliente;
            THROW 50023, @msg, 1;
        END;

        DELETE FROM dbo.clientes
         WHERE id_cliente IN (SELECT id_cliente FROM deleted);
        RETURN;
    END;

    SELECT TOP 1 @msg = CONCAT(N'Cliente ', id_cliente, N' (', nome,
           N') nao pode ser apagado. Clientes sao desativados, nao excluidos. ',
           N'Use EXEC dbo.sp_desativar_cliente ', id_cliente, N'.')
      FROM deleted
     ORDER BY id_cliente;

    THROW 50024, @msg, 1;
END;
GO


/* ------------------------------------------------------------
   3. Bloqueio de DELETE em afiliados
   ------------------------------------------------------------
   Mesma regra. A desativacao de afiliado ja existia no script
   principal (sp_desativar_afiliado), mas nada impedia o DELETE.
   ------------------------------------------------------------ */
CREATE OR ALTER TRIGGER dbo.tg_afiliados_bloqueia_delete
ON dbo.afiliados
INSTEAD OF DELETE
AS
BEGIN
    SET NOCOUNT ON;
    IF NOT EXISTS (SELECT 1 FROM deleted) RETURN;

    DECLARE @msg NVARCHAR(2048);

    IF CAST(SESSION_CONTEXT(N'permitir_exclusao') AS NVARCHAR(10)) = N'on'
    BEGIN
        IF EXISTS (SELECT 1
                     FROM deleted d
                    WHERE EXISTS (SELECT 1 FROM dbo.pedidos  p WHERE p.id_afiliado = d.id_afiliado)
                       OR EXISTS (SELECT 1 FROM dbo.cacambas c WHERE c.id_afiliado = d.id_afiliado))
        BEGIN
            SELECT TOP 1 @msg = CONCAT(N'Afiliado ', d.id_afiliado, N' (', d.empresa,
                   N') possui cacambas ou pedidos vinculados e nao pode ser apagado. ',
                   N'Use EXEC dbo.sp_desativar_afiliado ', d.id_afiliado, N'.')
              FROM deleted d
             ORDER BY d.id_afiliado;
            THROW 50025, @msg, 1;
        END;

        DELETE FROM dbo.afiliados
         WHERE id_afiliado IN (SELECT id_afiliado FROM deleted);
        RETURN;
    END;

    SELECT TOP 1 @msg = CONCAT(N'Afiliado ', id_afiliado, N' (', empresa,
           N') nao pode ser apagado. Afiliados sao desativados, nao excluidos. ',
           N'Use EXEC dbo.sp_desativar_afiliado ', id_afiliado, N'.')
      FROM deleted
     ORDER BY id_afiliado;

    THROW 50026, @msg, 1;
END;
GO


PRINT N'Protecao de exclusao instalada: tg_clientes_bloqueia_delete, tg_afiliados_bloqueia_delete e sp_desativar_cliente.';
GO


/* ============================================================================
   PARTE 5 . BATERIA DE TESTES DA PROTECAO DE EXCLUSAO
   ============================================================================
   Os testes que alteram dados rodam dentro de transacao e terminam em
   ROLLBACK. O banco volta ao estado original. Pode rodar quantas vezes
   quiser, inclusive ao vivo durante a apresentacao.
   ============================================================================ */
SET NOCOUNT ON;
GO

/* ------------------------------------------------------------
   Cenario: quem e quem nos dados de teste
   ------------------------------------------------------------ */
PRINT N'===== CENARIO =====';
SELECT c.id_cliente,
       c.nome,
       c.ativo,
       COUNT(p.id_pedido) AS qtd_pedidos
  FROM dbo.clientes c
  LEFT JOIN dbo.pedidos p ON p.id_cliente = c.id_cliente
 GROUP BY c.id_cliente, c.nome, c.ativo
 ORDER BY qtd_pedidos, c.id_cliente;
GO


/* ------------------------------------------------------------
   TESTE 1 . DELETE em cliente SEM nenhum pedido
   Esperado: BLOQUEADO (erro 50024)
   Este e o caso que antes passava direto.
   ------------------------------------------------------------ */
PRINT N'';
PRINT N'===== TESTE 1: apagar cliente SEM pedidos =====';
DECLARE @semPedido BIGINT =
    (SELECT TOP 1 c.id_cliente
       FROM dbo.clientes c
      WHERE NOT EXISTS (SELECT 1 FROM dbo.pedidos p WHERE p.id_cliente = c.id_cliente)
      ORDER BY c.id_cliente);

IF @semPedido IS NULL
    PRINT N'AVISO: nao ha cliente sem pedidos nos dados de teste. Pulando.';
ELSE
BEGIN
    PRINT CONCAT(N'Tentando: DELETE FROM clientes WHERE id_cliente = ', @semPedido);
    BEGIN TRY
        DELETE FROM dbo.clientes WHERE id_cliente = @semPedido;
        PRINT N'>>> FALHA NO TESTE: o cliente foi apagado, a protecao nao funcionou.';
    END TRY
    BEGIN CATCH
        PRINT CONCAT(N'>>> OK, bloqueado. Erro ', ERROR_NUMBER(), N': ', ERROR_MESSAGE());
    END CATCH;
END;
GO


/* ------------------------------------------------------------
   TESTE 2 . DELETE em cliente COM pedidos
   Esperado: BLOQUEADO (erro 50024)
   ------------------------------------------------------------ */
PRINT N'';
PRINT N'===== TESTE 2: apagar cliente COM pedidos =====';
DECLARE @comPedido BIGINT =
    (SELECT TOP 1 p.id_cliente FROM dbo.pedidos p ORDER BY p.id_cliente);

PRINT CONCAT(N'Tentando: DELETE FROM clientes WHERE id_cliente = ', @comPedido);
BEGIN TRY
    DELETE FROM dbo.clientes WHERE id_cliente = @comPedido;
    PRINT N'>>> FALHA NO TESTE: o cliente foi apagado.';
END TRY
BEGIN CATCH
    PRINT CONCAT(N'>>> OK, bloqueado. Erro ', ERROR_NUMBER(), N': ', ERROR_MESSAGE());
END CATCH;
GO


/* ------------------------------------------------------------
   TESTE 3 . Caminho correto: desativar o cliente
   Esperado: FUNCIONA, ativo passa de 1 para 0
   Roda em transacao e desfaz no final.
   ------------------------------------------------------------ */
PRINT N'';
PRINT N'===== TESTE 3: desativar cliente (caminho correto) =====';
BEGIN TRANSACTION;
BEGIN TRY
    DECLARE @alvo BIGINT =
        (SELECT TOP 1 c.id_cliente
           FROM dbo.clientes c
          WHERE c.ativo = 1
            AND NOT EXISTS (SELECT 1 FROM dbo.pedidos p
                             WHERE p.id_cliente = c.id_cliente
                               AND p.status IN (N'pendente', N'a-caminho', N'entregue'))
          ORDER BY c.id_cliente);

    PRINT CONCAT(N'Antes:  ativo = ', (SELECT ativo FROM dbo.clientes WHERE id_cliente = @alvo));
    EXEC dbo.sp_desativar_cliente @id_cliente = @alvo, @motivo = N'teste de bateria';
    PRINT CONCAT(N'Depois: ativo = ', (SELECT ativo FROM dbo.clientes WHERE id_cliente = @alvo));
    PRINT N'>>> OK, desativacao funcionou e o historico de pedidos continua intacto.';
END TRY
BEGIN CATCH
    PRINT CONCAT(N'>>> ERRO inesperado ', ERROR_NUMBER(), N': ', ERROR_MESSAGE());
END CATCH;
IF @@TRANCOUNT > 0 ROLLBACK TRANSACTION;
PRINT N'(rollback aplicado, o banco voltou ao estado original)';
GO


/* ------------------------------------------------------------
   TESTE 4 . Exclusao fisica autorizada, cliente SEM pedidos
   Esperado: FUNCIONA, mas so com a chave de sessao ligada
   Tambem roda em transacao e desfaz no final.
   ------------------------------------------------------------ */
PRINT N'';
PRINT N'===== TESTE 4: exclusao autorizada de cliente SEM pedidos =====';
BEGIN TRANSACTION;
BEGIN TRY
    DECLARE @livre BIGINT =
        (SELECT TOP 1 c.id_cliente
           FROM dbo.clientes c
          WHERE NOT EXISTS (SELECT 1 FROM dbo.pedidos p WHERE p.id_cliente = c.id_cliente)
          ORDER BY c.id_cliente);

    IF @livre IS NULL
        PRINT N'AVISO: nao ha cliente sem pedidos. Pulando.';
    ELSE
    BEGIN
        EXEC sp_set_session_context @key = N'permitir_exclusao', @value = N'on';
        DELETE FROM dbo.clientes WHERE id_cliente = @livre;
        PRINT CONCAT(N'>>> OK, cliente ', @livre, N' apagado com autorizacao. Linhas afetadas: ', @@ROWCOUNT);
    END;
END TRY
BEGIN CATCH
    PRINT CONCAT(N'>>> ERRO ', ERROR_NUMBER(), N': ', ERROR_MESSAGE());
END CATCH;
EXEC sp_set_session_context @key = N'permitir_exclusao', @value = NULL;
IF @@TRANCOUNT > 0 ROLLBACK TRANSACTION;
PRINT N'(rollback aplicado, autorizacao desligada)';
GO


/* ------------------------------------------------------------
   TESTE 5 . Exclusao autorizada em cliente COM pedidos
   Esperado: BLOQUEADO mesmo com autorizacao (erro 50023)
   ------------------------------------------------------------ */
PRINT N'';
PRINT N'===== TESTE 5: exclusao autorizada de cliente COM pedidos =====';
BEGIN TRANSACTION;
BEGIN TRY
    DECLARE @hist BIGINT = (SELECT TOP 1 p.id_cliente FROM dbo.pedidos p ORDER BY p.id_cliente);
    EXEC sp_set_session_context @key = N'permitir_exclusao', @value = N'on';
    DELETE FROM dbo.clientes WHERE id_cliente = @hist;
    PRINT N'>>> FALHA NO TESTE: apagou um cliente com historico.';
END TRY
BEGIN CATCH
    PRINT CONCAT(N'>>> OK, bloqueado mesmo com autorizacao. Erro ', ERROR_NUMBER(), N': ', ERROR_MESSAGE());
END CATCH;
EXEC sp_set_session_context @key = N'permitir_exclusao', @value = NULL;
IF @@TRANCOUNT > 0 ROLLBACK TRANSACTION;
GO


/* ------------------------------------------------------------
   TESTE 6 . DELETE em afiliado
   Esperado: BLOQUEADO (erro 50026)
   ------------------------------------------------------------ */
PRINT N'';
PRINT N'===== TESTE 6: apagar afiliado =====';
DECLARE @af BIGINT = (SELECT TOP 1 id_afiliado FROM dbo.afiliados ORDER BY id_afiliado);
BEGIN TRY
    DELETE FROM dbo.afiliados WHERE id_afiliado = @af;
    PRINT N'>>> FALHA NO TESTE: o afiliado foi apagado.';
END TRY
BEGIN CATCH
    PRINT CONCAT(N'>>> OK, bloqueado. Erro ', ERROR_NUMBER(), N': ', ERROR_MESSAGE());
END CATCH;
GO


/* ------------------------------------------------------------
   Conferencia final: nada mudou no banco
   ------------------------------------------------------------ */
PRINT N'';
PRINT N'===== ESTADO FINAL (deve ser igual ao inicial) =====';
SELECT (SELECT COUNT(*) FROM dbo.clientes)                  AS total_clientes,
       (SELECT COUNT(*) FROM dbo.clientes WHERE ativo = 1)  AS clientes_ativos,
       (SELECT COUNT(*) FROM dbo.afiliados)                 AS total_afiliados,
       (SELECT COUNT(*) FROM dbo.pedidos)                   AS total_pedidos;
GO


/* ============================================================================
   PARTE 6 . CONFERENCIA DO QUE FOI CRIADO
   ============================================================================ */
PRINT N'';
PRINT N'===== RESUMO DOS OBJETOS CRIADOS =====';
SELECT CASE type
         WHEN 'U'  THEN 'Tabela'
         WHEN 'FN' THEN 'Function escalar'
         WHEN 'IF' THEN 'Function de tabela'
         WHEN 'TF' THEN 'Function de tabela'
         WHEN 'P'  THEN 'Procedure'
         WHEN 'TR' THEN 'Trigger'
         WHEN 'V'  THEN 'View'
       END AS tipo,
       COUNT(*) AS quantidade
  FROM sys.objects
 WHERE type IN ('U','FN','IF','TF','P','TR','V') AND is_ms_shipped = 0
 GROUP BY type
 ORDER BY tipo;

SELECT name AS objeto, type_desc AS tipo
  FROM sys.objects
 WHERE type IN ('U','FN','IF','TF','P','TR','V') AND is_ms_shipped = 0
 ORDER BY type_desc, name;
GO

PRINT N'';
PRINT N'===== BANCO LocaFacil PRONTO =====';
GO
