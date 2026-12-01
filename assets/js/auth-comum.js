// auth-comum.js
// Funcoes de interface e validacao usadas pelas duas telas de login,
// a de cliente e a de afiliado. Ficam aqui para nao existirem em duas
// copias iguais, que era o caso antes.

// ── Abas de login / cadastro ──────────────────────────
function setTab(t) {
  document.querySelectorAll('.auth-tab').forEach((el, i) =>
    el.classList.toggle('active', i === (t === 'login' ? 0 : 1))
  );
  document.getElementById('panelLogin').style.display    = t === 'login'    ? 'block' : 'none';
  document.getElementById('panelCadastro').style.display = t === 'cadastro' ? 'block' : 'none';
}

// ── Mensagens de erro do formulario ───────────────────
function showError(id, msg) {
  const el = document.getElementById(id);
  el.querySelector('span').textContent = msg;
  el.classList.add('visible');
}
function hideError(id) { document.getElementById(id).classList.remove('visible'); }

// ── Validacoes de campo comuns as duas telas ──────────
function vEmail(input, fieldId) {
  const field = document.getElementById(fieldId);
  const v = input.value.trim();
  if (!v) { setEstado(field, 'neutro'); return false; }
  if (Validador.email(v)) { setEstado(field, 'valido', 'E-mail válido'); return true; }
  setEstado(field, 'invalido', 'Digite um e-mail válido (ex: nome@email.com)');
  return false;
}

function vSenhaLogin(input, fieldId) {
  const field = document.getElementById(fieldId);
  if (!input.value) { setEstado(field, 'neutro'); return false; }
  setEstado(field, 'valido');
  return true;
}

function vSenhaCadastro(input, fieldId, barId) {
  const field = document.getElementById(fieldId);
  const v = input.value;
  const bar = document.querySelector('#' + barId + ' span');
  if (!v) { setEstado(field, 'neutro'); if (bar) bar.style.width = '0'; return false; }
  const f = Validador.forcaSenha(v);
  if (bar) { bar.style.width = f.pct + '%'; bar.style.background = f.cor; }
  if (v.length < 6) { setEstado(field, 'invalido', 'Minimo de 6 caracteres'); return false; }
  setEstado(field, 'valido', 'Senha ' + f.label.toLowerCase());
  return true;
}

// Telefone e opcional nas duas telas: vazio continua valido
function vTelefone(input, fieldId) {
  const field = document.getElementById(fieldId);
  if (!input.value.trim()) { setEstado(field, 'neutro'); return true; }
  if (Validador.telefone(input.value)) { setEstado(field, 'valido', 'Telefone válido'); return true; }
  setEstado(field, 'invalido', 'Telefone incompleto');
  return false;
}
