// dados-comum.js
// Helpers compartilhados pelos paineis de cliente e de afiliado.
// Ficam aqui para nao existirem em duas copias iguais nos dois arquivos.

const DadosComum = {
  // Os metodos bd2* do ApiService devolvem o envelope { ok, status, data },
  // enquanto os demais devolvem o corpo direto. Isso normaliza os dois.
  corpo(r) {
    if (r && typeof r === 'object' && 'ok' in r && 'data' in r) return r.data || {};
    return r || {};
  },

  // Datas do banco vem como DATE em UTC. Formatar pelo fuso local jogaria
  // o dia para tras (01/08 virava 31/07), por isso a leitura e em UTC.
  dataBR(valor) {
    if (!valor) return '—';
    const d = new Date(valor);
    if (Number.isNaN(d.getTime())) return String(valor);
    const dia = String(d.getUTCDate()).padStart(2, '0');
    const mes = String(d.getUTCMonth() + 1).padStart(2, '0');
    return `${dia}/${mes}/${d.getUTCFullYear()}`;
  },

  // Chave AAAA-MM usada para agrupar pedidos por mes nos relatorios
  chaveMes(valor) {
    if (!valor) return '';
    const d = new Date(valor);
    if (Number.isNaN(d.getTime())) return String(valor).substring(0, 7);
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
  },

  // Valor numerico seguro vindo do banco (DECIMAL chega como string)
  numero(valor) {
    const n = Number.parseFloat(valor);
    return Number.isNaN(n) ? 0 : n;
  },

  // bit do SQL Server chega como true/false ou 1/0
  ativo(valor) {
    return !(valor === false || valor === 0);
  }
};
