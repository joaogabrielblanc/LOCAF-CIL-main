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
  },

  // Garante que a sessao carregue o id do banco, e nao um id do localStorage.
  // Quem se cadastrou pelo site ficava com um id local (tipo "c7"), e ai o
  // banco recusava o pedido. Aqui o id verdadeiro vem de /api/auth/me, que
  // le pelo token, e a sessao e corrigida de uma vez.
  async garantirIdDoBanco(sess) {
    if (!sess) return null;
    if (/^\d+$/.test(String(sess.id))) return sess.id;
    if (!window.ApiService) return sess.id;

    try {
      const r = await ApiService.meuUsuario();
      const id = r && r.sucesso && r.usuario ? r.usuario.id : null;
      if (id && /^\d+$/.test(String(id))) {
        sess.id = String(id);
        const guardada = JSON.parse(localStorage.getItem('lf_session') || 'null');
        if (guardada) {
          guardada.id = String(id);
          localStorage.setItem('lf_session', JSON.stringify(guardada));
        }
        return sess.id;
      }
    } catch (e) {
      console.warn('[sessao] nao foi possivel recuperar o id do banco:', e);
    }
    return sess.id;
  }
};
