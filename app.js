// =========================================================
// COLE AQUI O SEU LINK "/exec" ATUAL DO APPS SCRIPT
// =========================================================
const API_URL = "https://script.google.com/macros/s/AKfycbzjmdO8Pn7r5O7v9mYoIta1HfVYotr4BavLfRv_6rU_E8GyEy060L2tyEN6o4tbScrh/exec";

const HORAS_POS_CELEBRACAO = 2;
const INTERVALO_ATUALIZACAO_MS = 30000;

let escalaData = [];
let historicoData = [];
let anoPassaporte = new Date().getFullYear();
let agentesOficiais = [];
let sosStatsMap = {};
let contatosMap = JSON.parse(localStorage.getItem("pascom_sjb_contatos") || "{}");

let filtroAtual = "todas";
let filtroFuncaoAtual = "todas";
let formatoArteAtual = "feed";
let modoArteAtual = "escala"; // "escala" ou "perfil"

let agentePin = localStorage.getItem("pascom_sjb_pin") || "";
let agenteAtual = agentePin ? (localStorage.getItem("pascom_sjb_agente") || "") : "";
let isCoordenador = localStorage.getItem("pascom_sjb_coord") === "1";
let coordPinSalvo = sessionStorage.getItem("pascom_sjb_coord_pin") || "";

let countdownTimer = null;
let autoRefreshTimer = null;
let carregandoEscala = false;
let enviandoAcao = false;
let ultimoHashEscala = "";
let ultimoUidConfirmado = "";
let logoImageCache = undefined;

// --- 1. TEMA LITÚRGICO DINÂMICO ---
function calcularPascoa(ano) {
  const a = ano % 19;
  const b = Math.floor(ano / 100);
  const c = ano % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const mes = Math.floor((h + l - 7 * m + 114) / 31) - 1;
  const dia = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(ano, mes, dia);
}

function aplicarTemaLiturgico() {
  const hoje = new Date();
  const ano = hoje.getFullYear();
  const mes = hoje.getMonth();
  const dia = hoje.getDate();

  const pascoa = calcularPascoa(ano);
  const diffPascoa = Math.floor((hoje - pascoa) / 86400000);

  let tema = "verde";
  let nomeTempo = "Tempo Comum";

  if ((mes === 11 && dia >= 25) || (mes === 0 && dia <= 10)) {
    tema = "dourado";
    nomeTempo = "Tempo do Natal";
  } else if ((mes === 10 && dia >= 27) || (mes === 11 && dia <= 24)) {
    tema = "roxo";
    nomeTempo = "Tempo do Advento";
  } else if (diffPascoa >= -46 && diffPascoa <= -1) {
    tema = "roxo";
    nomeTempo = "Tempo da Quaresma";
  } else if (diffPascoa === 49) {
    tema = "vermelho";
    nomeTempo = "Pentecostes";
  } else if (diffPascoa >= 0 && diffPascoa < 49) {
    tema = "dourado";
    nomeTempo = "Tempo Pascal";
  }

  if (tema !== "verde") {
    document.documentElement.setAttribute("data-tema", tema);
  }
  document.getElementById("liturgia-label").textContent = nomeTempo;
}

// --- 2. UTILITÁRIOS ---
function esc(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function normalizarTxt(str) {
  return String(str || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

function mostrarToast(msg) {
  const toast = document.getElementById("toast");
  toast.textContent = msg;
  toast.classList.add("show");
  clearTimeout(toast._t);
  toast._t = setTimeout(() => toast.classList.remove("show"), 3300);
}

function limparSessaoLocal() {
  agenteAtual = "";
  agentePin = "";
  isCoordenador = false;
  coordPinSalvo = "";
  contatosMap = {};
  localStorage.removeItem("pascom_sjb_agente");
  localStorage.removeItem("pascom_sjb_pin");
  localStorage.removeItem("pascom_sjb_coord");
  localStorage.removeItem("pascom_sjb_contatos");
  sessionStorage.removeItem("pascom_sjb_coord_pin");
}

function formatarNomeFuncao(texto) {
  const limpo = String(texto || "").trim();
  if (!limpo) return "";
  const lower = normalizarTxt(limpo);

  if (lower === "pascom") return "PASCOM";
  if (lower === "story" || lower === "stories") return "Stories";
  if (lower === "foto" || lower === "fotos") return "Fotos";
  if (lower === "reel" || lower === "reels") return "Reels";
  if (lower === "postagem" || lower === "postagens") return "Postagens";
  if (lower === "transmissao") return "Transmissão";
  if (lower === "video") return "Vídeo";
  if (lower === "projecao") return "Projeção";

  return limpo.charAt(0).toUpperCase() + limpo.slice(1).toLowerCase();
}

function separarFuncoes(funcaoStr) {
  const partes = String(funcaoStr || "")
    .split(/[,;/+|]+|\s+e\s+/i)
    .map(formatarNomeFuncao)
    .filter(Boolean);
  const unicas = [...new Set(partes)];
  return unicas.length ? unicas : ["PASCOM"];
}

function iconeFuncao(funcao) {
  const f = normalizarTxt(funcao);
  if (f.includes("foto")) return "📸";
  if (f.includes("transm") || f.includes("live") || f.includes("video")) return "🎥";
  if (f.includes("reel")) return "🎬";
  if (f.includes("stor")) return "📱";
  if (f.includes("postag") || f.includes("rede") || f.includes("social")) return "📝";
  if (f.includes("proje") || f.includes("slide")) return "💻";
  if (f.includes("som") || f.includes("audio")) return "🎙️";
  return "✨";
}

function parseDataHora(dataStr, horaStr) {
  if (!dataStr) return null;
  const partes = String(dataStr).trim().split("/");
  if (partes.length !== 3) return null;
  const [dia, mes, anoRaw] = partes.map(Number);
  const ano = anoRaw < 100 ? anoRaw + 2000 : anoRaw;
  const matchHora = String(horaStr || "").match(/(\d{1,2})(?:[:hH]\s*(\d{2}))?/);
  const h = matchHora ? Number(matchHora[1]) : 0;
  const m = matchHora && matchHora[2] ? Number(matchHora[2]) : 0;
  return new Date(ano, mes - 1, dia, h, m);
}

function ehFuturaOuAtiva(item) {
  const temHora = /\d/.test(String(item.horario || ""));
  const dt = parseDataHora(item.data, temHora ? item.horario : "23:59");
  if (!dt) return true;
  const limite = temHora ? new Date(dt.getTime() + HORAS_POS_CELEBRACAO * 3600000) : dt;
  return limite > new Date();
}

function faltaMenosDe24h(item) {
  const dt = parseDataHora(item.data, item.horario);
  if (!dt) return false;
  const diff = dt - new Date();
  return diff > -3600000 && diff <= 24 * 3600000;
}

function rotuloDiaRelativo(dataStr) {
  const dt = parseDataHora(dataStr, "12:00");
  if (!dt) return "";
  const hoje = new Date();
  const inicioHoje = new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate());
  const inicioAlvo = new Date(dt.getFullYear(), dt.getMonth(), dt.getDate());
  const diffDias = Math.round((inicioAlvo - inicioHoje) / 86400000);
  if (diffDias === 0) return "HOJE";
  if (diffDias === 1) return "AMANHÃ";
  return "";
}

function mesmoAgente(a, b) {
  return normalizarTxt(a) === normalizarTxt(b);
}

function formatarDataBR(dataStr) {
  if (!dataStr) return "";
  const texto = String(dataStr).trim();
  const m = texto.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);
  if (m) {
    return `${m[1].padStart(2, "0")}/${m[2].padStart(2, "0")}/${m[3].length === 2 ? "20" + m[3] : m[3]}`;
  }
  const dt = new Date(texto);
  if (!isNaN(dt.getTime())) return dt.toLocaleDateString("pt-BR");
  return texto;
}

function expandirItensPorFuncao(lista) {
  const resultado = [];
  lista.forEach(raw => {
    const item = {
      ...raw,
      data: formatarDataBR(raw.data),
      local: String(raw.local || "").trim(),
      celebracao: String(raw.celebracao || "").trim(),
      agente: String(raw.agente || "").trim(),
      pauta: String(raw.pauta || "").trim(),
      funcao: String(raw.funcao || "").trim() || "PASCOM",
      status: String(raw.status || "PENDENTE").trim().toUpperCase()
    };
    const funcoes = separarFuncoes(item.funcao);
    funcoes.forEach((f, idx) => {
      resultado.push({
        ...item,
        uid: `${item.linha}_${idx}`,
        funcao: f,
        subIndice: idx
      });
    });
  });
  return resultado;
}

function obterEscalaAtiva() {
  return escalaData
    .filter(ehFuturaOuAtiva)
    .sort((a, b) => {
      const da = parseDataHora(a.data, a.horario);
      const db = parseDataHora(b.data, b.horario);
      if (!da && !db) return a.linha - b.linha || (a.subIndice || 0) - (b.subIndice || 0);
      if (!da) return 1;
      if (!db) return -1;
      return da - db || a.linha - b.linha || (a.subIndice || 0) - (b.subIndice || 0);
    });
}

function agruparPorCelebracao(lista) {
  const gruposMap = new Map();
  lista.forEach(item => {
    const chave = [
      item.data,
      item.horario,
      normalizarTxt(item.local),
      normalizarTxt(item.celebracao)
    ].join("|");

    if (!gruposMap.has(chave)) {
      gruposMap.set(chave, {
        chave,
        data: item.data,
        horario: item.horario,
        local: item.local,
        celebracao: item.celebracao,
        pautas: [],
        slots: []
      });
    }
    const g = gruposMap.get(chave);
    if (item.pauta && !g.pautas.includes(item.pauta)) g.pautas.push(item.pauta);
    g.slots.push(item);
  });
  return Array.from(gruposMap.values());
}

function gerarLinkWhatsAppCobranca(item) {
  const tel = contatosMap[normalizarTxt(item.agente)] || "";
  const localTxt = item.local ? ` (${item.local})` : "";
  const msg = `Olá, ${item.agente}! Tudo bem? 😊 Passando para lembrar da sua escala da PASCOM em *${item.funcao}* na *${item.celebracao}* (${item.data} às ${item.horario}${localTxt}). Quando puder, confirma lá no portal pra gente! 🙏✨\n\nhttps://paroquiasaojoaobatista.github.io/escala-pascom/`;
  const encoded = encodeURIComponent(msg);
  return tel ? `https://wa.me/${tel}?text=${encoded}` : `https://wa.me/?text=${encoded}`;
}

function gerarHashEscala(lista) {
  return JSON.stringify(
    lista.map(i => [
      i.linha, i.uid, i.data, i.horario, i.local,
      i.celebracao, i.agente, i.funcao, i.status, i.pauta, ehFuturaOuAtiva(i)
    ])
  );
}

// --- CONFETE DISCRETO AO ASSUMIR SOS ---
function dispararConfete() {
  const canvas = document.getElementById("confetti-canvas");
  if (!canvas) return;
  const ctx = canvas.getContext("2d");
  canvas.width = window.innerWidth;
  canvas.height = window.innerHeight;

  const accent = getComputedStyle(document.documentElement).getPropertyValue("--accent").trim() || "#10b981";
  const cores = [accent, "#22c55e", "#f8fafc", "#eab308", "#38bdf8"];
  const particulas = Array.from({ length: 58 }, () => ({
    x: canvas.width * (0.2 + Math.random() * 0.6),
    y: canvas.height * 0.38,
    vx: (Math.random() - 0.5) * 9,
    vy: -Math.random() * 11 - 3,
    size: Math.random() * 6 + 4,
    cor: cores[Math.floor(Math.random() * cores.length)],
    rot: Math.random() * 360,
    vrot: (Math.random() - 0.5) * 12,
    alpha: 1
  }));

  let frame = 0;
  function animar() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    let ativas = 0;
    particulas.forEach(p => {
      p.x += p.vx;
      p.y += p.vy;
      p.vy += 0.34;
      p.rot += p.vrot;
      p.alpha -= 0.014;
      if (p.alpha > 0) {
        ativas++;
        ctx.save();
        ctx.globalAlpha = p.alpha;
        ctx.translate(p.x, p.y);
        ctx.rotate((p.rot * Math.PI) / 180);
        ctx.fillStyle = p.cor;
        ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size * 0.6);
        ctx.restore();
      }
    });
    if (ativas > 0 && frame++ < 110) requestAnimationFrame(animar);
    else ctx.clearRect(0, 0, canvas.width, canvas.height);
  }
  requestAnimationFrame(animar);
}

function renderizarSkeletons() {
  const grid = document.getElementById("escala-grid");
  grid.innerHTML = Array.from({ length: 3 }, () => `
    <div class="skeleton-card">
      <div class="skel skel-pill"></div>
      <div class="skel skel-title"></div>
      <div class="skel skel-row"></div>
      <div class="skel skel-row"></div>
    </div>
  `).join("");
}

// --- 3. COMUNICAÇÃO COM A PLANILHA ---
async function carregarEscala(opcoes = {}) {
  const { silencioso = false, forcarRender = false } = opcoes;
  const grid = document.getElementById("escala-grid");
  const btnRefresh = document.getElementById("btn-refresh");

  if (!API_URL) {
    grid.innerHTML = `<div class="empty-state">Cole o link do Apps Script na variável <strong>API_URL</strong> no arquivo <code>app.js</code>.</div>`;
    return;
  }

  if (carregandoEscala) return;
  carregandoEscala = true;

  if (!silencioso && escalaData.length === 0) {
    renderizarSkeletons();
  }
  if (!silencioso && btnRefresh) {
    btnRefresh.disabled = true;
    btnRefresh.style.opacity = "0.5";
  }

  try {
    const sep = API_URL.includes("?") ? "&" : "?";
    const resp = await fetch(`${API_URL}${sep}t=${Date.now()}`, { cache: "no-store" });
    const json = await resp.json();

    if (!json.ok) throw new Error(json.error || "Erro ao ler planilha");

    agentesOficiais = Array.isArray(json.agentes) ? json.agentes : [];
    sosStatsMap = json.sosStats || {};
    anoPassaporte = Number(json.anoAtual) || new Date().getFullYear();

    const novaLista = expandirItensPorFuncao(json.escala || []);
    const novoHistorico = expandirItensPorFuncao(json.historico || []);
    const novoHash = gerarHashEscala(novaLista) + "|" + gerarHashEscala(novoHistorico);
    const houveMudanca = novoHash !== ultimoHashEscala;

    escalaData = novaLista;
    historicoData = novoHistorico;

    if (houveMudanca || forcarRender || !silencioso) {
      ultimoHashEscala = novoHash;
      preencherSugestoesAgentes();
      renderizarTudo();
    }
  } catch (err) {
    if (!silencioso) {
      if (escalaData.length === 0) {
        grid.innerHTML = `<div class="empty-state">Não foi possível carregar a escala agora.<br><small>Toque em ↻ para tentar novamente.</small></div>`;
      } else {
        mostrarToast("Sem conexão no momento. Tentando novamente em breve.");
      }
    }
    console.error(err);
  } finally {
    carregandoEscala = false;
    if (!silencioso && btnRefresh) {
      btnRefresh.disabled = false;
      btnRefresh.style.opacity = "1";
    }
  }
}

function sincronizarEmSegundoPlano() {
  if (document.visibilityState !== "visible" || enviandoAcao || !API_URL) return;
  carregarEscala({ silencioso: true });
}

function iniciarAtualizacaoAutomatica() {
  if (autoRefreshTimer) clearInterval(autoRefreshTimer);
  autoRefreshTimer = setInterval(sincronizarEmSegundoPlano, INTERVALO_ATUALIZACAO_MS);

  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") sincronizarEmSegundoPlano();
  });
  window.addEventListener("focus", sincronizarEmSegundoPlano);
  window.addEventListener("online", sincronizarEmSegundoPlano);
}

async function realizarLogin() {
  const inputAgente = document.getElementById("input-agente");
  const inputPin = document.getElementById("input-pin");
  const btnSalvar = document.getElementById("btn-salvar-agente");

  const nome = (inputAgente ? inputAgente.value : "").trim();
  const pin = (inputPin ? inputPin.value : "").trim();

  if (!nome) return mostrarToast("Digite seu nome para continuar.");
  if (!pin) {
    mostrarToast("Digite seu PIN de acesso.");
    if (inputPin) inputPin.focus();
    return;
  }

  const textoOriginal = btnSalvar.textContent;
  btnSalvar.disabled = true;
  btnSalvar.textContent = "Verificando...";

  try {
    const resp = await fetch(API_URL, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({ acao: "login", agente: nome, pin })
    });
    const json = await resp.json();

    if (!json.ok) {
      mostrarToast(json.error || "Nome ou PIN incorreto.");
      return;
    }

    agenteAtual = json.agente || nome;
    agentePin = pin;
    isCoordenador = Boolean(json.isCoordenador);
    contatosMap = json.contatos || {};

    localStorage.setItem("pascom_sjb_agente", agenteAtual);
    localStorage.setItem("pascom_sjb_pin", agentePin);
    localStorage.setItem("pascom_sjb_coord", isCoordenador ? "1" : "0");
    localStorage.setItem("pascom_sjb_contatos", JSON.stringify(contatosMap));

    if (inputPin) inputPin.value = "";
    fecharModal("modal-login");
    renderizarTudo();
    mostrarToast(`Bem-vindo(a), ${agenteAtual}! ✨`);
  } catch (err) {
    mostrarToast("Erro ao validar PIN. Tente novamente.");
    console.error(err);
  } finally {
    btnSalvar.disabled = false;
    btnSalvar.textContent = textoOriginal;
  }
}

async function desbloquearCoordenador() {
  const input = document.getElementById("input-coord-pin");
  const btn = document.getElementById("btn-desbloquear-coord");
  const pinCoord = (input ? input.value : "").trim();
  if (!pinCoord) return mostrarToast("Digite o PIN da coordenação.");

  const orig = btn.textContent;
  btn.disabled = true;
  btn.textContent = "Validando...";

  try {
    const resp = await fetch(API_URL, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({
        acao: "coordenador_auth",
        agente: agenteAtual,
        pin: agentePin,
        pinCoordenador: pinCoord
      })
    });
    const json = await resp.json();

    if (!json.ok) {
      mostrarToast(json.error || "PIN inválido.");
      return;
    }

    isCoordenador = true;
    coordPinSalvo = pinCoord;
    contatosMap = json.contatos || contatosMap;
    sessionStorage.setItem("pascom_sjb_coord_pin", pinCoord);
    localStorage.setItem("pascom_sjb_contatos", JSON.stringify(contatosMap));

    input.value = "";
    fecharModal("modal-coord-pin");
    mudarAba("coord");
    mostrarToast("🛡️ Painel da Coordenação desbloqueado!");
  } catch (err) {
    mostrarToast("Erro ao validar coordenação.");
  } finally {
    btn.disabled = false;
    btn.textContent = orig;
  }
}

async function enviarComunicadoPush() {
  const tituloEl = document.getElementById("coord-push-titulo");
  const msgEl = document.getElementById("coord-push-msg");
  const btn = document.getElementById("btn-enviar-comunicado");

  const titulo = tituloEl.value.trim() || "📢 Comunicado PASCOM";
  const mensagem = msgEl.value.trim();

  if (!mensagem) return mostrarToast("Escreva a mensagem do comunicado.");
  if (!window.confirm(`Enviar push agora para TODA a equipe?\n\n${titulo}\n${mensagem}`)) return;

  const orig = btn.textContent;
  btn.disabled = true;
  btn.textContent = "Enviando push...";

  try {
    const resp = await fetch(API_URL, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({
        acao: "comunicado",
        agente: agenteAtual,
        pin: agentePin,
        pinCoordenador: coordPinSalvo,
        titulo,
        mensagem
      })
    });
    const json = await resp.json();
    if (!json.ok) {
      mostrarToast(json.error || "Falha ao enviar comunicado.");
      return;
    }
    tituloEl.value = "";
    msgEl.value = "";
    mostrarToast("🚀 Comunicado enviado para toda a equipe!");
  } catch (err) {
    mostrarToast("Erro de rede ao disparar comunicado.");
  } finally {
    btn.disabled = false;
    btn.textContent = orig;
  }
}

async function enviarAcao(uid, acao, btnEl) {
  if (!agenteAtual || !agentePin) {
    abrirModal("modal-login");
    mostrarToast("Entre com seu nome e PIN primeiro.");
    return;
  }

  const item = escalaData.find(i => i.uid === uid);
  if (!item) {
    mostrarToast("Escala desatualizada. Atualizando...");
    await carregarEscala({ forcarRender: true });
    return;
  }

  if (acao === "sos") {
    const ok = window.confirm(
      `Abrir pedido de substituição (SOS) para ${item.funcao} em ${item.celebracao} (${item.data} às ${item.horario})?`
    );
    if (!ok) return;
  }

  const textoOriginal = btnEl ? btnEl.innerHTML : "";
  if (btnEl) {
    btnEl.disabled = true;
    btnEl.textContent = "...";
  }

  enviandoAcao = true;

  try {
    const resp = await fetch(API_URL, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({
        linha: item.linha,
        acao,
        agente: agenteAtual,
        pin: agentePin,
        funcao: item.funcao,
        data: item.data,
        horario: item.horario,
        celebracao: item.celebracao,
        local: item.local,
        agenteOriginal: item.agente
      })
    });
    const json = await resp.json();

    if (!json.ok) {
      mostrarToast(json.error || "Falha ao salvar.");
      if (json.authError) {
        limparSessaoLocal();
        renderizarTudo();
        abrirModal("modal-login");
      } else {
        await carregarEscala({ silencioso: true, forcarRender: true });
      }
      return;
    }

    if (acao === "confirmar") {
      ultimoUidConfirmado = uid;
      mostrarToast(`✅ ${item.funcao} confirmada!`);
    }
    if (acao === "sos") {
      mostrarToast(`🆘 SOS aberto para ${item.funcao}! A equipe foi avisada.`);
    }
    if (acao === "assumir") {
      ultimoUidConfirmado = uid;
      dispararConfete();
      mostrarToast(`🙌 Você salvou a missão em ${item.funcao}!`);
    }

    await carregarEscala({ silencioso: true, forcarRender: true });
    setTimeout(() => { ultimoUidConfirmado = ""; }, 900);
  } catch (err) {
    mostrarToast("Erro ao salvar. Tente novamente.");
    if (btnEl) {
      btnEl.disabled = false;
      btnEl.innerHTML = textoOriginal;
    }
    console.error(err);
  } finally {
    enviandoAcao = false;
  }
}

// --- 4. RENDERIZAÇÃO DAS TELAS ---
function preencherSugestoesAgentes() {
  const datalist = document.getElementById("lista-agentes");
  const nomes = [...new Set([...agentesOficiais, ...escalaData.map(i => i.agente)].filter(Boolean))]
    .sort((a, b) => a.localeCompare(b, "pt-BR"));
  datalist.innerHTML = nomes.map(n => `<option value="${esc(n)}"></option>`).join("");
}

function atualizarBotaoUsuario() {
  const label = document.getElementById("user-name-label");
  const navLabel = document.getElementById("nav-perfil-label");
  if (label) label.textContent = agenteAtual || "Entrar";
  if (navLabel) navLabel.textContent = agenteAtual ? agenteAtual.split(" ")[0] : "Entrar";
}

function atualizarBadgesSOS() {
  const totalSOS = obterEscalaAtiva().filter(i => i.status === "SOS").length;
  const tabBadge = document.getElementById("sos-tab-badge");
  const navDot = document.getElementById("sos-nav-badge");

  if (tabBadge) {
    tabBadge.textContent = totalSOS;
    tabBadge.style.display = totalSOS > 0 ? "inline-flex" : "none";
  }
  if (navDot) {
    navDot.style.display = totalSOS > 0 ? "block" : "none";
  }
}

function renderizarProximaMissao() {
  const hero = document.getElementById("hero-mission");
  const heroActions = document.getElementById("hero-actions");
  if (countdownTimer) clearInterval(countdownTimer);

  if (!agenteAtual || filtroAtual === "coord") {
    hero.style.display = "none";
    return;
  }

  const agora = new Date();
  const futuras = escalaData
    .filter(item => mesmoAgente(item.agente, agenteAtual) && item.status !== "SOS")
    .map(item => ({ ...item, dt: parseDataHora(item.data, item.horario) }))
    .filter(item => item.dt && item.dt > agora)
    .sort((a, b) => a.dt - b.dt || a.linha - b.linha);

  if (futuras.length === 0) {
    hero.style.display = "none";
    return;
  }

  const prox = futuras[0];
  const daMesmaMissa = futuras.filter(
    i => i.data === prox.data && i.horario === prox.horario && i.celebracao === prox.celebracao
  );
  const funcoesTxt = [...new Set(daMesmaMissa.map(i => `${iconeFuncao(i.funcao)} ${i.funcao}`))].join(" • ");
  const localTxt = prox.local ? ` • 📍 ${prox.local}` : "";

  hero.style.display = "block";
  document.getElementById("hero-title").textContent = `${prox.celebracao} — ${funcoesTxt}`;
  document.getElementById("hero-meta").textContent = `${prox.data} às ${prox.horario}${localTxt}`;

  const pendentes = daMesmaMissa.filter(i => i.status !== "CONFIRMADO");
  heroActions.innerHTML = pendentes.length
    ? pendentes.map(i => `
        <button class="btn btn-primary btn-sm" data-action="confirmar" data-uid="${esc(i.uid)}">
          ✅ Confirmar ${esc(i.funcao)}
        </button>
      `).join("")
    : `<span class="status-badge status-CONFIRMADO">✅ Presença confirmada</span>`;

  function atualizarRelogio() {
    const diff = prox.dt - new Date();
    if (diff <= 0) {
      document.getElementById("countdown-value").textContent = "É agora!";
      return;
    }
    const dias = Math.floor(diff / 86400000);
    const horas = Math.floor((diff % 86400000) / 3600000);
    const mins = Math.floor((diff % 3600000) / 60000);
    document.getElementById("countdown-value").textContent = dias > 0 ? `${dias}d ${horas}h ${mins}m` : `${horas}h ${mins}m`;
  }

  atualizarRelogio();
  countdownTimer = setInterval(atualizarRelogio, 30000);
}

function renderizarSOS() {
  const sec = document.getElementById("sos-section");
  if (filtroAtual === "coord") {
    sec.style.display = "none";
    return;
  }

  const vagas = obterEscalaAtiva().filter(item => item.status === "SOS");
  if (vagas.length === 0) {
    sec.style.display = "none";
    sec.innerHTML = "";
    return;
  }

  sec.style.display = "grid";
  sec.innerHTML = vagas.map(item => `
    <div class="sos-banner">
      <div>
        <span class="sos-badge">🆘 VAGA ABERTA • SOS ESCALA</span>
        <div style="font-weight:800; font-size:0.98rem;">${esc(item.celebracao)} (${esc(item.data)} às ${esc(item.horario)})</div>
        <div style="font-size:0.82rem; color:var(--text-secondary); margin-top:0.15rem;">
          ${iconeFuncao(item.funcao)} ${esc(item.funcao)}${item.local ? ` • 📍 ${esc(item.local)}` : ""} • Era de: ${esc(item.agente || "—")}
        </div>
      </div>
      <button class="btn btn-assume" data-action="assumir" data-uid="${esc(item.uid)}">
        🙋‍♂️ Eu assumo!
      </button>
    </div>
  `).join("");
}

function renderizarFiltroFuncoes() {
  const bar = document.getElementById("funcao-filter-bar");
  if (filtroAtual === "coord") {
    bar.style.display = "none";
    return;
  }

  const ativas = obterEscalaAtiva();
  const funcoes = [...new Set(ativas.map(i => i.funcao))]
    .filter(f => f && f !== "PASCOM")
    .sort((a, b) => a.localeCompare(b, "pt-BR"));

  if (funcoes.length === 0) {
    bar.style.display = "none";
    bar.innerHTML = "";
    return;
  }

  if (filtroFuncaoAtual !== "todas" && !funcoes.includes(filtroFuncaoAtual)) {
    filtroFuncaoAtual = "todas";
  }

  bar.style.display = "flex";
  bar.innerHTML = ["todas", ...funcoes].map(f => {
    const ativo = filtroFuncaoAtual === f;
    const label = f === "todas" ? "✨ Todas" : `${iconeFuncao(f)} ${esc(f)}`;
    return `<button type="button" class="funcao-chip ${ativo ? "active" : ""}" data-funcao-filter="${esc(f)}">${label}</button>`;
  }).join("");

  bar.querySelectorAll("[data-funcao-filter]").forEach(btn => {
    btn.addEventListener("click", () => {
      filtroFuncaoAtual = btn.dataset.funcaoFilter;
      renderizarFiltroFuncoes();
      renderizarCards();
    });
  });
}

function renderizarCards() {
  const grid = document.getElementById("escala-grid");
  const coordView = document.getElementById("coord-view");

  if (filtroAtual === "coord") {
    grid.style.display = "none";
    coordView.style.display = "flex";
    renderizarPainelCoordenador();
    return;
  }

  coordView.style.display = "none";
  grid.style.display = "grid";

  let lista = obterEscalaAtiva();

  if (filtroAtual === "minhas") {
    if (!agenteAtual) {
      grid.innerHTML = `<div class="empty-state">Entre com seu nome e PIN para ver apenas as suas escalas.<br><br><button class="btn btn-primary" onclick="abrirModal('modal-login')">🔑 Entrar agora</button></div>`;
      return;
    }
    lista = lista.filter(i => mesmoAgente(i.agente, agenteAtual));
  } else if (filtroAtual === "sos") {
    lista = lista.filter(i => i.status === "SOS");
  }

  if (filtroFuncaoAtual !== "todas") {
    lista = lista.filter(i => i.funcao === filtroFuncaoAtual);
  }

  if (lista.length === 0) {
    grid.innerHTML = `<div class="empty-state">Nenhuma celebração encontrada neste filtro.</div>`;
    return;
  }

  const grupos = agruparPorCelebracao(lista);

  grid.innerHTML = grupos.map(grupo => {
    const total = grupo.slots.length;
    const confirmados = grupo.slots.filter(s => s.status === "CONFIRMADO").length;
    const sosCount = grupo.slots.filter(s => s.status === "SOS").length;
    const temMinha = agenteAtual && grupo.slots.some(s => mesmoAgente(s.agente, agenteAtual));
    const diaRel = rotuloDiaRelativo(grupo.data);

    let readinessTxt = `${confirmados}/${total} confirmados`;
    let readinessCls = "";
    if (sosCount > 0) {
      readinessTxt = `🆘 ${sosCount} vaga aberta`;
      readinessCls = "has-sos";
    } else if (confirmados === total) {
      readinessTxt = `✅ Equipe pronta (${total}/${total})`;
      readinessCls = "all-ok";
    }

    const pautaHtml = grupo.pautas.length
      ? `<div class="pauta-box"><span>📌</span><div><strong>Pauta:</strong> ${esc(grupo.pautas.join(" • "))}</div></div>`
      : "";

    const slotsHtml = grupo.slots.map(item => {
      const ehMinha = agenteAtual && mesmoAgente(item.agente, agenteAtual);
      const podeCobrar = item.status === "PENDENTE" && faltaMenosDe24h(item) && !ehMinha && item.agente;
      const justConfirmed = ultimoUidConfirmado && ultimoUidConfirmado === item.uid;

      let acoes = "";
      if (item.status === "SOS") {
        acoes += `<button class="btn btn-assume btn-sm" data-action="assumir" data-uid="${esc(item.uid)}">🙋‍♂️ Assumir</button>`;
      } else if (ehMinha) {
        if (item.status !== "CONFIRMADO") {
          acoes += `<button class="btn btn-primary btn-sm" data-action="confirmar" data-uid="${esc(item.uid)}">✅ Confirmar</button>`;
        }
        acoes += `<button class="btn btn-sos btn-sm" data-action="sos" data-uid="${esc(item.uid)}">🆘 Substituição</button>`;
      }

      if (podeCobrar) {
        acoes += `<a class="btn btn-whatsapp btn-sm" href="${gerarLinkWhatsAppCobranca(item)}" target="_blank" rel="noopener">💬 Cobrar</a>`;
      }

      return `
        <div class="team-slot ${ehMinha ? "is-mine" : ""} ${item.status === "SOS" ? "is-sos" : ""} ${justConfirmed ? "just-confirmed" : ""}">
          <div class="slot-main">
            <div class="slot-info">
              <div class="slot-funcao">${iconeFuncao(item.funcao)} ${esc(item.funcao)}</div>
              <div class="slot-agente">
                ${esc(item.agente || "A definir")}
                ${ehMinha ? `<span class="you-tag">Você</span>` : ""}
              </div>
            </div>
            <span class="status-badge status-${esc(item.status)}">${esc(item.status)}</span>
          </div>
          ${acoes ? `<div class="slot-actions">${acoes}</div>` : ""}
        </div>
      `;
    }).join("");

    return `
      <article class="celebration-card ${temMinha ? "has-mine" : ""} ${sosCount > 0 ? "has-sos" : ""}">
        <div>
          <div class="cel-header-top">
            <span class="date-chip ${diaRel === "HOJE" ? "is-today" : ""}">
              📅 ${diaRel ? `${diaRel} • ` : ""}${esc(grupo.data)} • ${esc(grupo.horario)}
            </span>
            <span class="team-readiness ${readinessCls}">${readinessTxt}</span>
          </div>
          <h3 class="cel-title">${esc(grupo.celebracao)}</h3>
          ${grupo.local ? `<div class="cel-local">📍 ${esc(grupo.local)}</div>` : ""}
        </div>

        ${pautaHtml}

        <div class="team-list">${slotsHtml}</div>
      </article>
    `;
  }).join("");
}

function renderizarPainelCoordenador() {
  const agora = new Date();
  const em7Dias = new Date(agora.getTime() + 7 * 86400000);
  const ativas = obterEscalaAtiva();
  const semana = ativas.filter(i => {
    const dt = parseDataHora(i.data, i.horario);
    return dt && dt <= em7Dias;
  });
  const base = semana.length ? semana : ativas;

  const confirmados = base.filter(i => i.status === "CONFIRMADO").length;
  const pendentes = base.filter(i => i.status === "PENDENTE").length;
  const sos = base.filter(i => i.status === "SOS").length;
  const taxa = base.length ? Math.round((confirmados / base.length) * 100) : 0;

  document.getElementById("coord-rate-value").textContent = `${taxa}%`;
  document.getElementById("coord-rate-bar").style.width = `${taxa}%`;
  document.getElementById("coord-stat-confirmados").textContent = confirmados;
  document.getElementById("coord-stat-pendentes").textContent = pendentes;
  document.getElementById("coord-stat-sos").textContent = sos;

  const gargalosEl = document.getElementById("coord-gargalos-list");
  const pendencias = ativas.filter(i => i.status === "PENDENTE" || i.status === "SOS").slice(0, 12);

  if (pendencias.length === 0) {
    gargalosEl.innerHTML = `<div class="empty-state" style="padding:1.2rem;">🎉 Nenhuma pendência nas próximas celebrações!</div>`;
    return;
  }

  gargalosEl.innerHTML = pendencias.map(item => `
    <div class="gargalo-item">
      <div>
        <div style="font-weight:700; font-size:0.88rem;">
          ${esc(item.agente || "Sem agente")} • ${iconeFuncao(item.funcao)} ${esc(item.funcao)}
        </div>
        <div style="font-size:0.78rem; color:var(--text-secondary);">
          ${esc(item.data)} às ${esc(item.horario)} — ${esc(item.celebracao)}
        </div>
      </div>
      <div style="display:flex; align-items:center; gap:0.45rem;">
        <span class="status-badge status-${esc(item.status)}">${esc(item.status)}</span>
        ${item.status === "PENDENTE" && item.agente
          ? `<a class="btn btn-whatsapp btn-sm" href="${gerarLinkWhatsAppCobranca(item)}" target="_blank" rel="noopener">💬 Cobrar</a>`
          : ""}
      </div>
    </div>
  `).join("");
}

function renderizarTudo() {
  atualizarBotaoUsuario();
  atualizarBadgesSOS();
  renderizarProximaMissao();
  renderizarSOS();
  renderizarFiltroFuncoes();
  renderizarCards();
}

// --- 5. PASSAPORTE 2.0 & CONQUISTAS ---
function extrairAnoData(dataStr) {
  const m = String(dataStr || "").trim().match(/\/(\d{4})$/);
  return m ? Number(m[1]) : null;
}

function obterEscalasAnuaisDoAgente(nomeAgente) {
  const mapaUnico = new Map();
  const todos = [...historicoData, ...escalaData];

  todos.forEach(item => {
    if (!mesmoAgente(item.agente, nomeAgente)) return;
    if (extrairAnoData(item.data) !== anoPassaporte) return;

    const chave = [
      item.data,
      item.horario,
      normalizarTxt(item.local),
      normalizarTxt(item.celebracao),
      normalizarTxt(item.agente),
      normalizarTxt(item.funcao)
    ].join("|");

    mapaUnico.set(chave, item);
  });

  return Array.from(mapaUnico.values());
}

function calcularDadosPassaporte() {
  const minhas = obterEscalasAnuaisDoAgente(agenteAtual);
  const confirmadas = minhas.filter(i => i.status === "CONFIRMADO").length;
  const sosSalvos = Number(sosStatsMap[normalizarTxt(agenteAtual)] || 0);

  const contagem = {};
  minhas.forEach(i => {
    if (i.funcao && i.funcao !== "PASCOM") {
      contagem[i.funcao] = (contagem[i.funcao] || 0) + 1;
    }
  });
  const funcoesDistintas = Object.keys(contagem).length;
  const principal = Object.entries(contagem).sort((a, b) => b[1] - a[1])[0];

  let selo = "🌱 Agente em Missão";
  if (confirmadas >= 8) selo = "⭐ Pilar da PASCOM";
  else if (confirmadas >= 3) selo = "🔥 Comunicador Ativo";

  const conquistas = [
    {
      icone: "👼",
      titulo: "Anjo do SOS",
      desc: sosSalvos >= 1 ? `${sosSalvos} vaga(s) em ${anoPassaporte}` : "Assuma 1 vaga em SOS",
      unlocked: sosSalvos >= 1
    },
    {
      icone: "🎯",
      titulo: "Polivalente",
      desc: `${funcoesDistintas}/3 funções em ${anoPassaporte}`,
      unlocked: funcoesDistintas >= 3
    },
    {
      icone: "🛡️",
      titulo: "Fidelidade",
      desc: `${Math.min(confirmadas, 3)}/3 confirmadas no ano`,
      unlocked: confirmadas >= 3
    },
    {
      icone: "⭐",
      titulo: "Pilar PASCOM",
      desc: `${Math.min(confirmadas, 8)}/8 confirmadas no ano`,
      unlocked: confirmadas >= 8
    }
  ];

  return {
    ano: anoPassaporte,
    total: minhas.length,
    confirmadas,
    sosSalvos,
    principal: principal ? `${iconeFuncao(principal[0])} ${principal[0]}` : "—",
    selo,
    conquistas
  };
}

function abrirPassaporte() {
  const dados = calcularDadosPassaporte();
  const tituloModal = document.querySelector("#modal-passaporte .modal-header h3");
  if (tituloModal) tituloModal.textContent = `🪪 Passaporte PASCOM ${dados.ano}`;

  document.getElementById("passport-avatar").textContent = (agenteAtual || "P").charAt(0).toUpperCase();
  document.getElementById("passport-name").textContent = agenteAtual;
  document.getElementById("passport-rank").textContent = dados.selo;
  document.getElementById("passport-funcao").textContent = `Função principal (${dados.ano}): ${dados.principal}`;
  document.getElementById("stat-total").textContent = dados.total;
  document.getElementById("stat-confirmadas").textContent = dados.confirmadas;
  document.getElementById("stat-sos").textContent = dados.sosSalvos;

  document.getElementById("passport-badges").innerHTML = dados.conquistas.map(c => `
    <div class="medal-card ${c.unlocked ? "unlocked" : "locked"}">
      <div class="medal-title">${c.icone} ${esc(c.titulo)}</div>
      <div class="medal-desc">${esc(c.desc)}</div>
    </div>
  `).join("");

if (window.PascomArquetipo) {
    const servicosDoAgente = obterEscalasAnuaisDoAgente(agenteAtual);
    window.PascomArquetipo.renderizar(servicosDoAgente, {
      ano: dados.ano
    });
  }

if (window.PascomDupla) {
    const todosOsRegistos = [...historicoData, ...escalaData];
    window.PascomDupla.renderizar(agenteAtual, todosOsRegistos, {
      ano: dados.ano,
      paroquia: "@psjbpontanegra"
    });
  }

/* ===== PASSO 5: HORAS EM MISSÃO E MÊS DE OURO ===== */
  if (window.PascomHorasMes) {
    const servicosDoAgenteHoras = obterEscalasAnuaisDoAgente(agenteAtual);
    window.PascomHorasMes.renderizar(servicosDoAgenteHoras, {
      ano: dados.ano
    });
  }

  /* ===== PASSO 5: MAPA DE CALOR LITÚRGICO ===== */
  if (window.PascomHeat) {
    const servicosDoAgenteHeat = obterEscalasAnuaisDoAgente(agenteAtual);
    window.PascomHeat.renderizar(servicosDoAgenteHeat, {
      ano: dados.ano
    });
  }
  
  abrirModal("modal-passaporte");
}

// --- 6. ESTÚDIO DE ARTE (ESCALA 4:5 & 9:16 + STORIES PASSAPORTE) ---
function carregarLogoImagem() {
  if (logoImageCache !== undefined) return Promise.resolve(logoImageCache);
  return new Promise(resolve => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => { logoImageCache = img; resolve(img); };
    img.onerror = () => { logoImageCache = null; resolve(null); };
    img.src = "logo.png";
  });
}

function truncarTextoCanvas(ctx, texto, maxLargura) {
  if (ctx.measureText(texto).width <= maxLargura) return texto;
  let cortado = texto;
  while (cortado.length > 0 && ctx.measureText(`${cortado}...`).width > maxLargura) {
    cortado = cortado.slice(0, -1);
  }
  return `${cortado.trim()}...`;
}

function desenharRetanguloArredondado(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function desenharBrasaoCanvas(ctx, logoImg, x, y, size, accent) {
  ctx.save();
  desenharRetanguloArredondado(ctx, x, y, size, size, 24);
  ctx.fillStyle = "rgba(255,255,255,0.07)";
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = accent;
  ctx.stroke();
  ctx.clip();

  if (logoImg) {
    ctx.drawImage(logoImg, x, y, size, size);
  } else {
    ctx.fillStyle = accent;
    ctx.font = `900 ${Math.round(size * 0.34)}px Inter, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("SJB", x + size / 2, y + size / 2);
  }
  ctx.restore();
}

async function gerarArteEscala(formato = formatoArteAtual) {
  modoArteAtual = "escala";
  formatoArteAtual = formato;

  const grupos = agruparPorCelebracao(obterEscalaAtiva()).slice(0, formato === "story" ? 7 : 5);
  if (grupos.length === 0) {
    mostrarToast("Não há escalas futuras para gerar a arte.");
    return;
  }

  document.getElementById("art-modal-title").textContent = "🎨 Estúdio de Arte • Escala";
  document.getElementById("art-format-switcher").style.display = "grid";
  document.querySelectorAll("[data-art-format]").forEach(b => {
    b.classList.toggle("active", b.dataset.artFormat === formato);
  });

  const logoImg = await carregarLogoImagem();
  const canvas = document.getElementById("art-canvas");
  const ctx = canvas.getContext("2d");

  const W = 1080;
  const H = formato === "story" ? 1920 : 1350;
  canvas.width = W;
  canvas.height = H;

  const accent = getComputedStyle(document.documentElement).getPropertyValue("--accent").trim() || "#10b981";
  const tempoLiturgico = document.getElementById("liturgia-label").textContent;

  // Fundo editorial com brilho litúrgico
  const grad = ctx.createLinearGradient(0, 0, W, H);
  grad.addColorStop(0, "#0b1222");
  grad.addColorStop(0.55, "#070b14");
  grad.addColorStop(1, "#0d1526");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);

  const glow = ctx.createRadialGradient(W * 0.85, 140, 40, W * 0.85, 140, 560);
  glow.addColorStop(0, `${accent}44`);
  glow.addColorStop(1, "transparent");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);

  ctx.fillStyle = accent;
  ctx.fillRect(0, 0, W, 16);

  // Cabeçalho
  const topY = formato === "story" ? 115 : 75;
  desenharBrasaoCanvas(ctx, logoImg, 70, topY, 108, accent);

  ctx.fillStyle = accent;
  ctx.font = "800 26px Inter, sans-serif";
  ctx.fillText("PASCOM • PARÓQUIA SÃO JOÃO BATISTA", 205, topY + 34);

  ctx.fillStyle = "#f8fafc";
  ctx.font = "900 54px Inter, sans-serif";
  ctx.fillText("ESCALA DE SERVIÇO", 205, topY + 95);

  ctx.fillStyle = "#94a3b8";
  ctx.font = "600 25px Inter, sans-serif";
  ctx.fillText(`${tempoLiturgico}  •  Atualizada em ${new Date().toLocaleDateString("pt-BR")}`, 70, topY + 152);

  // Cards agrupados
  let y = topY + 195;
  const maxY = H - 120;

  for (const g of grupos) {
    const linhasEquipe = g.slots.slice(0, 4);
    const cardH = 104 + linhasEquipe.length * 36 + (g.pautas.length ? 30 : 0);
    if (y + cardH > maxY) break;

    desenharRetanguloArredondado(ctx, 64, y, W - 128, cardH, 24);
    ctx.fillStyle = "rgba(255,255,255,0.055)";
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = "rgba(255,255,255,0.1)";
    ctx.stroke();

    // Barra lateral litúrgica
    desenharRetanguloArredondado(ctx, 64, y, 10, cardH, 5);
    ctx.fillStyle = accent;
    ctx.fill();

    // Data e local
    ctx.fillStyle = accent;
    ctx.font = "800 23px Inter, sans-serif";
    const meta = `${g.data} • ${g.horario}${g.local ? `  •  ${g.local}` : ""}`;
    ctx.fillText(truncarTextoCanvas(ctx, meta, W - 190), 100, y + 40);

    // Título da celebração
    ctx.fillStyle = "#f8fafc";
    ctx.font = "800 30px Inter, sans-serif";
    ctx.fillText(truncarTextoCanvas(ctx, g.celebracao, W - 190), 100, y + 78);

    // Equipe
    let sy = y + 118;
    linhasEquipe.forEach(s => {
      const statusTxt = s.status === "SOS" ? "🆘 VAGA ABERTA" : s.agente;
      ctx.fillStyle = "#94a3b8";
      ctx.font = "700 22px Inter, sans-serif";
      ctx.fillText(`${s.funcao}:`, 100, sy);

      const labelW = ctx.measureText(`${s.funcao}: `).width;
      ctx.fillStyle = s.status === "SOS" ? "#fca5a5" : "#f8fafc";
      ctx.font = "600 22px Inter, sans-serif";
      ctx.fillText(truncarTextoCanvas(ctx, statusTxt, W - 200 - labelW), 100 + labelW, sy);
      sy += 36;
    });

    if (g.pautas.length) {
      ctx.fillStyle = "#fde68a";
      ctx.font = "600 20px Inter, sans-serif";
      ctx.fillText(truncarTextoCanvas(ctx, `📌 ${g.pautas[0]}`, W - 190), 100, sy + 2);
    }

    y += cardH + 22;
  }

  // Rodapé
  ctx.fillStyle = "#64748b";
  ctx.font = "600 22px Inter, sans-serif";
  ctx.fillText("Portal PASCOM SJB  •  Servir com alegria na comunicação", 70, H - 52);

  document.getElementById("art-preview").src = canvas.toDataURL("image/png");
  abrirModal("modal-arte");
}

async function gerarCardStoryPerfil() {
  modoArteAtual = "perfil";
  const dados = calcularDadosPassaporte();
  const logoImg = await carregarLogoImagem();

  fecharModal("modal-passaporte");
  document.getElementById("art-modal-title").textContent = "📸 Meu Passaporte • Stories";
  document.getElementById("art-format-switcher").style.display = "none";

  const canvas = document.getElementById("art-canvas");
  const ctx = canvas.getContext("2d");
  const W = 1080;
  const H = 1920;
  canvas.width = W;
  canvas.height = H;

  const accent = getComputedStyle(document.documentElement).getPropertyValue("--accent").trim() || "#10b981";

  const grad = ctx.createLinearGradient(0, 0, W, H);
  grad.addColorStop(0, "#0d162a");
  grad.addColorStop(0.5, "#070b14");
  grad.addColorStop(1, "#111b33");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);

  const glow = ctx.createRadialGradient(W / 2, 460, 40, W / 2, 460, 560);
  glow.addColorStop(0, `${accent}55`);
  glow.addColorStop(1, "transparent");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);

  // Brasão central
  desenharBrasaoCanvas(ctx, logoImg, (W - 150) / 2, 160, 150, accent);

  ctx.textAlign = "center";
  ctx.fillStyle = accent;
  ctx.font = "800 28px Inter, sans-serif";
  ctx.fillText(`PASSAPORTE PASCOM • TEMPORADA ${dados.ano}`, W / 2, 375);

  ctx.fillStyle = "#f8fafc";
  ctx.font = "900 72px Inter, sans-serif";
  ctx.fillText(truncarTextoCanvas(ctx, agenteAtual, W - 140), W / 2, 470);

  // Pill de Rank
  desenharRetanguloArredondado(ctx, (W - 480) / 2, 515, 480, 68, 34);
  ctx.fillStyle = `${accent}28`;
  ctx.fill();
  ctx.strokeStyle = accent;
  ctx.lineWidth = 2.5;
  ctx.stroke();

  ctx.fillStyle = "#f8fafc";
  ctx.font = "800 30px Inter, sans-serif";
  ctx.fillText(dados.selo, W / 2, 560);

  // Bloco de Métricas
  const stats = [
    { val: String(dados.total), label: "ESCALAS" },
    { val: String(dados.confirmadas), label: "CONFIRMADAS" },
    { val: String(dados.sosSalvos), label: "SOS SALVOS" }
  ];

  stats.forEach((st, idx) => {
    const bw = 286;
    const x = 90 + idx * 307;
    desenharRetanguloArredondado(ctx, x, 660, bw, 195, 28);
    ctx.fillStyle = "rgba(255,255,255,0.06)";
    ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,0.12)";
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.fillStyle = accent;
    ctx.font = "900 68px Inter, sans-serif";
    ctx.fillText(st.val, x + bw / 2, 755);

    ctx.fillStyle = "#94a3b8";
    ctx.font = "700 22px Inter, sans-serif";
    ctx.fillText(st.label, x + bw / 2, 815);
  });

  // Conquistas desbloqueadas
  ctx.fillStyle = "#94a3b8";
  ctx.font = "800 26px Inter, sans-serif";
  ctx.fillText("CONQUISTAS DE MISSÃO", W / 2, 960);

  dados.conquistas.forEach((c, idx) => {
    const col = idx % 2;
    const row = Math.floor(idx / 2);
    const bw = 435;
    const bh = 165;
    const x = 90 + col * 465;
    const y = 1015 + row * 195;

    desenharRetanguloArredondado(ctx, x, y, bw, bh, 26);
    ctx.fillStyle = c.unlocked ? `${accent}22` : "rgba(255,255,255,0.03)";
    ctx.fill();
    ctx.strokeStyle = c.unlocked ? accent : "rgba(255,255,255,0.08)";
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.fillStyle = c.unlocked ? "#f8fafc" : "#64748b";
    ctx.font = "800 32px Inter, sans-serif";
    ctx.fillText(`${c.icone} ${c.titulo}`, x + bw / 2, y + 72);

    ctx.fillStyle = c.unlocked ? "#cbd5e1" : "#475569";
    ctx.font = "600 22px Inter, sans-serif";
    ctx.fillText(c.unlocked ? "✓ Desbloqueada" : c.desc, x + bw / 2, y + 118);
  });

  ctx.fillStyle = "#cbd5e1";
  ctx.font = "600 28px Inter, sans-serif";
  ctx.fillText(`Função principal: ${dados.principal}`, W / 2, 1520);

  ctx.fillStyle = "#64748b";
  ctx.font = "600 25px Inter, sans-serif";
  ctx.fillText("Paróquia São João Batista • PASCOM", W / 2, 1785);

  ctx.textAlign = "left";
  document.getElementById("art-preview").src = canvas.toDataURL("image/png");
  abrirModal("modal-arte");
}

// --- 7. NAVEGAÇÃO, MODAIS E EVENTOS ---
function abrirModal(id) {
  document.getElementById(id).classList.add("open");
}

function fecharModal(id) {
  document.getElementById(id).classList.remove("open");
}

function mudarAba(destino) {
  if (destino === "perfil") {
    if (agenteAtual && agentePin) abrirPassaporte();
    else abrirModal("modal-login");
    return;
  }

  if (destino === "coord" && !isCoordenador && !coordPinSalvo) {
    abrirModal("modal-coord-pin");
    setTimeout(() => document.getElementById("input-coord-pin")?.focus(), 100);
    return;
  }

  filtroAtual = destino;

  document.querySelectorAll(".tab-btn").forEach(b => {
    b.classList.toggle("active", b.dataset.filter === destino);
  });
  document.querySelectorAll(".bottom-nav-btn").forEach(b => {
    b.classList.toggle("active", b.dataset.nav === destino);
  });

  renderizarTudo();
  window.scrollTo({ top: 0, behavior: "smooth" });
}

// Delegação de cliques para ações de card / hero / SOS
document.addEventListener("click", (e) => {
  const actionBtn = e.target.closest("[data-action][data-uid]");
  if (actionBtn) {
    enviarAcao(actionBtn.dataset.uid, actionBtn.dataset.action, actionBtn);
    return;
  }

  const closeBtn = e.target.closest("[data-close]");
  if (closeBtn) {
    fecharModal(closeBtn.dataset.close);
    return;
  }

  if (e.target.classList.contains("modal-backdrop")) {
    e.target.classList.remove("open");
  }
});

document.querySelectorAll(".tab-btn").forEach(btn => {
  btn.addEventListener("click", () => mudarAba(btn.dataset.filter));
});

document.querySelectorAll(".bottom-nav-btn").forEach(btn => {
  btn.addEventListener("click", () => mudarAba(btn.dataset.nav));
});

document.getElementById("btn-user").addEventListener("click", () => mudarAba("perfil"));
document.getElementById("btn-salvar-agente").addEventListener("click", realizarLogin);
document.getElementById("input-pin").addEventListener("keydown", e => { if (e.key === "Enter") realizarLogin(); });

document.getElementById("btn-desbloquear-coord").addEventListener("click", desbloquearCoordenador);
document.getElementById("input-coord-pin").addEventListener("keydown", e => { if (e.key === "Enter") desbloquearCoordenador(); });
document.getElementById("btn-enviar-comunicado").addEventListener("click", enviarComunicadoPush);

document.getElementById("btn-bloquear-coord").addEventListener("click", () => {
  coordPinSalvo = "";
  sessionStorage.removeItem("pascom_sjb_coord_pin");
  if (localStorage.getItem("pascom_sjb_coord") !== "1") isCoordenador = false;
  mudarAba("todas");
  mostrarToast("🔒 Painel da coordenação bloqueado.");
});

document.getElementById("btn-trocar-agente").addEventListener("click", () => {
  fecharModal("modal-passaporte");
  document.getElementById("input-agente").value = agenteAtual;
  document.getElementById("input-pin").value = "";
  abrirModal("modal-login");
});

document.getElementById("btn-sair-conta").addEventListener("click", () => {
  limparSessaoLocal();
  fecharModal("modal-passaporte");
  mudarAba("todas");
  mostrarToast("Sessão encerrada.");
});

document.getElementById("btn-refresh").addEventListener("click", () => carregarEscala({ forcarRender: true }));
document.getElementById("btn-arte").addEventListener("click", () => gerarArteEscala(formatoArteAtual));
document.getElementById("btn-gerar-story-perfil").addEventListener("click", gerarCardStoryPerfil);

document.querySelectorAll("[data-art-format]").forEach(btn => {
  btn.addEventListener("click", () => gerarArteEscala(btn.dataset.artFormat));
});

document.getElementById("btn-baixar-arte").addEventListener("click", () => {
  const link = document.createElement("a");
  link.download = modoArteAtual === "perfil"
    ? `passaporte-pascom-${normalizarTxt(agenteAtual)}.png`
    : `escala-pascom-${formatoArteAtual}.png`;
  link.href = document.getElementById("art-preview").src;
  link.click();
});

document.getElementById("btn-compartilhar-arte").addEventListener("click", async () => {
  const dataUrl = document.getElementById("art-preview").src;
  try {
    const res = await fetch(dataUrl);
    const blob = await res.blob();
    const file = new File([blob], "pascom-sjb.png", { type: "image/png" });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({ files: [file], title: "PASCOM São João Batista" });
    } else {
      document.getElementById("btn-baixar-arte").click();
    }
  } catch (err) {
    if (err.name !== "AbortError") document.getElementById("btn-baixar-arte").click();
  }
});

// Inicialização principal
aplicarTemaLiturgico();
atualizarBotaoUsuario();
carregarEscala();
iniciarAtualizacaoAutomatica();

// --- 8. NOTIFICAÇÕES PUSH (ONESIGNAL) ---
const ONESIGNAL_APP_ID = "52d59593-12c8-45f4-8cad-9a023d93d74c";
const ONESIGNAL_SAFARI_WEB_ID = "web.onesignal.auto.2510e921-2066-4b3b-be25-8e0e09bd836c";

function atualizarBotaoNotificacao(ativo) {
  const btn = document.getElementById("btn-notificacoes");
  if (!btn) return;
  btn.classList.toggle("active-alert", Boolean(ativo));
  btn.innerHTML = ativo ? `🔔 <span>Ativos</span>` : `🔔 <span>Alertas</span>`;
}

function inicializarOneSignal() {
  const basePath = window.location.pathname.endsWith("/")
    ? window.location.pathname
    : window.location.pathname.replace(/\/[^/]*$/, "/");
  const swPath = `${basePath.replace(/^\//, "")}OneSignalSDKWorker.js`;

  window.OneSignalDeferred = window.OneSignalDeferred || [];
  window.OneSignalDeferred.push(async function (OneSignal) {
    await OneSignal.init({
      appId: ONESIGNAL_APP_ID,
      safari_web_id: ONESIGNAL_SAFARI_WEB_ID,
      serviceWorkerPath: swPath,
      serviceWorkerParam: { scope: basePath },
      notifyButton: { enable: false }
    });

    atualizarBotaoNotificacao(OneSignal.User.PushSubscription.optedIn);
    OneSignal.User.PushSubscription.addEventListener("change", ev => {
      atualizarBotaoNotificacao(ev.current.optedIn);
    });
  });
}

document.getElementById("btn-notificacoes").addEventListener("click", () => {
  const ehIOS = /iPad|iPhone|iPod/.test(navigator.userAgent);
  const ehStandalone = window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone === true;

  if (ehIOS && !ehStandalone) {
    mostrarToast("No iPhone, adicione à Tela de Início pelo Safari e abra pelo ícone.");
    return;
  }
  if ("Notification" in window && Notification.permission === "denied") {
    mostrarToast("Notificações bloqueadas nas configurações do navegador.");
    return;
  }
  if (!window.OneSignalDeferred) {
    mostrarToast("Carregando alertas... tente novamente em alguns segundos.");
    return;
  }

  window.OneSignalDeferred.push(async function (OneSignal) {
    if (OneSignal.User.PushSubscription.optedIn) {
      atualizarBotaoNotificacao(true);
      mostrarToast("🔔 Os alertas da PASCOM já estão ativos neste aparelho!");
      return;
    }
    await OneSignal.Notifications.requestPermission();
    if (OneSignal.Notifications.permission) {
      await OneSignal.User.PushSubscription.optIn();
      atualizarBotaoNotificacao(true);
      mostrarToast("🔔 Alertas ativados com sucesso!");
    }
  });
});

inicializarOneSignal();

/* ===== MELHORIA #01: ARQUÉTIPO DA TEMPORADA ===== */
(function (global) {
  "use strict";

  function normalizar(texto) {
    return String(texto || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .trim();
  }

  function escaparHtml(texto) {
    return String(texto || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function extrairFuncoes(item) {
    if (!item || typeof item !== "object") return [];
    const bruto =
      item.funcoes ??
      item.funcao ??
      item.roles ??
      item.role ??
      item.area ??
      item.equipe ??
      "";

    const lista = Array.isArray(bruto)
      ? bruto
      : String(bruto).split(/[,;/|+]+|\s+e\s+/i);

    return lista
      .map((f) => String(f || "").trim())
      .filter((f) => f.length > 1);
  }

  function extrairHora(item) {
    if (!item || typeof item !== "object") return null;
    const texto = String(
      item.horario ?? item.hora ?? item.time ?? item.data ?? item.date ?? ""
    );
    const match = texto.match(/(\d{1,2})\s*[:hH]\s*(\d{0,2})/);
    if (!match) return null;
    const hora = Number(match[1]);
    return Number.isInteger(hora) && hora >= 0 && hora <= 23 ? hora : null;
  }

  function classificarCategoria(funcao) {
    const f = normalizar(funcao);
    if (/foto|camera|lente|clique|ensaio/.test(f)) return "foto";
    if (
      /stor|reels|video|film|tiktok|edic|arte|design|redac|texto|legenda|social|insta|cobert|capta/.test(
        f
      )
    ) {
      return "social";
    }
    if (
      /live|transm|youtube|obs|stream|som|audio|mesa|projec|datashow|telao|slide/.test(
        f
      )
    ) {
      return "transmissao";
    }
    if (/coord|apoio|pauta|escala|organiz|gest/.test(f)) return "coord";
    return "geral";
  }

  function calcular(servicos) {
    const lista = Array.isArray(servicos) ? servicos : [];
    const total = lista.length;

    const porFuncao = {};
    const porCategoria = { foto: 0, social: 0, transmissao: 0, coord: 0, geral: 0 };
    const porTurno = { Manhã: 0, Tarde: 0, Noite: 0 };
    let totalTagsFuncao = 0;
    let totalComHora = 0;

    lista.forEach((item) => {
      const funcoes = extrairFuncoes(item);
      funcoes.forEach((fn) => {
        const chave = fn.trim();
        porFuncao[chave] = (porFuncao[chave] || 0) + 1;
        const cat = classificarCategoria(chave);
        porCategoria[cat] = (porCategoria[cat] || 0) + 1;
        totalTagsFuncao += 1;
      });

      const hora = extrairHora(item);
      if (hora !== null) {
        totalComHora += 1;
        if (hora < 12) porTurno.Manhã += 1;
        else if (hora < 18) porTurno.Tarde += 1;
        else porTurno.Noite += 1;
      }
    });

    const funcoesOrdenadas = Object.entries(porFuncao).sort((a, b) => b[1] - a[1]);
    const funcaoDestaque = funcoesOrdenadas[0] ? funcoesOrdenadas[0][0] : "Geral";
    const qtdFuncoesDistintas = funcoesOrdenadas.length;

    const turnosOrdenados = Object.entries(porTurno).sort((a, b) => b[1] - a[1]);
    const turnoDestaque =
      totalComHora > 0 && turnosOrdenados[0][1] > 0
        ? turnosOrdenados[0][0]
        : "Variado";
    const pctTurno =
      totalComHora > 0 ? Math.round((turnosOrdenados[0][1] / totalComHora) * 100) : 0;

    const catsPrincipais = ["foto", "social", "transmissao", "coord"]
      .map((c) => [c, porCategoria[c]])
      .sort((a, b) => b[1] - a[1]);
    const [catTop, catTopQtd] = catsPrincipais[0];
    const pctCatTop =
      totalTagsFuncao > 0 ? Math.round((catTopQtd / totalTagsFuncao) * 100) : 0;

    // Critérios de definição do arquétipo
    if (total === 0) {
      return {
        icone: "🌱",
        titulo: "Semente em Missão",
        descricao: "Pronto para registrar as primeiras celebrações desta temporada.",
        total,
        funcaoDestaque: "A definir",
        turnoDestaque: "Variado",
        rotuloBarra: "Início da jornada",
        percentual: 12,
      };
    }

    if (total <= 2) {
      return {
        icone: "🌱",
        titulo: "Semente em Missão",
        descricao: "Primeiros passos firmes a serviço da comunicação paroquial.",
        total,
        funcaoDestaque,
        turnoDestaque,
        rotuloBarra: "Ritmo de estreia",
        percentual: Math.min(100, Math.max(25, total * 20)),
      };
    }

    if (qtdFuncoesDistintas >= 3 && pctCatTop < 55) {
      return {
        icone: "🧩",
        titulo: "Camaleão da Missão",
        descricao: "Versatilidade pura: assume qualquer posto onde a equipe precisar.",
        total,
        funcaoDestaque,
        turnoDestaque,
        rotuloBarra: "Versatilidade entre funções",
        percentual: Math.min(100, Math.max(55, qtdFuncoesDistintas * 22)),
      };
    }

    const perfisCategoria = {
      foto: {
        icone: "📷",
        titulo: "Guardião da Luz",
        descricao: "Onde há emoção no altar, a sua lente já está pronta para eternizar.",
        rotuloBarra: "Afinidade com Fotografia",
      },
      social: {
        icone: "📱",
        titulo: "Voz da Notícia",
        descricao: "Transforma cada celebração em encontro vivo nas redes da paróquia.",
        rotuloBarra: "Afinidade com Cobertura e Redes",
      },
      transmissao: {
        icone: "📡",
        titulo: "Sentinela da Transmissão",
        descricao: "Sustenta os bastidores para que quem está longe participe de perto.",
        rotuloBarra: "Afinidade com Transmissão e Técnica",
      },
      coord: {
        icone: "🧭",
        titulo: "Eixo da Missão",
        descricao: "Organiza, orienta e mantém a engrenagem da escala em harmonia.",
        rotuloBarra: "Afinidade com Apoio e Coordenação",
      },
    };

    if (catTopQtd > 0 && pctCatTop >= 45 && perfisCategoria[catTop]) {
      const p = perfisCategoria[catTop];
      return {
        icone: p.icone,
        titulo: p.titulo,
        descricao: p.descricao,
        total,
        funcaoDestaque,
        turnoDestaque,
        rotuloBarra: p.rotuloBarra,
        percentual: pctCatTop,
      };
    }

    if (totalComHora > 0 && pctTurno >= 60) {
      if (turnoDestaque === "Manhã") {
        return {
          icone: "🌅",
          titulo: "Alvorada do Altar",
          descricao: "Desperta a comunidade logo nas primeiras celebrações do dia.",
          total,
          funcaoDestaque,
          turnoDestaque,
          rotuloBarra: "Presença nas missas da manhã",
          percentual: pctTurno,
        };
      }
      if (turnoDestaque === "Noite") {
        return {
          icone: "🌙",
          titulo: "Vigília da Comunidade",
          descricao: "Firme nas missas noturnas, sustentando a missão até o último amém.",
          total,
          funcaoDestaque,
          turnoDestaque,
          rotuloBarra: "Presença nas missas da noite",
          percentual: pctTurno,
        };
      }
    }

    if (total >= 8) {
      return {
        icone: "🛡️",
        titulo: "Pilar da Constância",
        descricao: "Presença regular que traz segurança e ritmo para toda a equipe.",
        total,
        funcaoDestaque,
        turnoDestaque,
        rotuloBarra: "Índice de constância",
        percentual: Math.min(100, Math.round((total / 12) * 100)),
      };
    }

    return {
      icone: "✨",
      titulo: "Mensageiro em Ação",
      descricao: "Atuação equilibrada entre diferentes horários e necessidades da paróquia.",
      total,
      funcaoDestaque,
      turnoDestaque,
      rotuloBarra: "Equilíbrio de serviço",
      percentual: Math.max(40, pctCatTop || 50),
    };
  }

  function renderizar(servicos, opcoes) {
    const cfg = opcoes || {};
    const slotId = cfg.slotId || "pascom-arq-slot";
    const slot = document.getElementById(slotId);
    if (!slot) return null;

    const ano = cfg.ano || new Date().getFullYear();
    const dados = calcular(servicos);
    const estiloCor = cfg.cor ? ` style="--arq-accent: ${escaparHtml(cfg.cor)};"` : "";
    const rotuloTotal = dados.total === 1 ? "1 serviço" : `${dados.total} serviços`;

    slot.innerHTML = `
      <article class="pascom-arq-card"${estiloCor}>
        <div class="pascom-arq-top">
          <span class="pascom-arq-kicker">Arquétipo da Temporada</span>
          <span class="pascom-arq-year">${escaparHtml(ano)}</span>
        </div>
        <div class="pascom-arq-main">
          <div class="pascom-arq-icon" aria-hidden="true">${escaparHtml(dados.icone)}</div>
          <div>
            <h3 class="pascom-arq-title">${escaparHtml(dados.titulo)}</h3>
            <p class="pascom-arq-subtitle">${escaparHtml(dados.descricao)}</p>
          </div>
        </div>
        <div class="pascom-arq-pills">
          <span class="pascom-arq-pill">${escaparHtml(rotuloTotal)}</span>
          <span class="pascom-arq-pill">Destaque: ${escaparHtml(dados.funcaoDestaque)}</span>
          <span class="pascom-arq-pill">Turno: ${escaparHtml(dados.turnoDestaque)}</span>
        </div>
        <div class="pascom-arq-bar-wrap">
          <div class="pascom-arq-bar-head">
            <span>${escaparHtml(dados.rotuloBarra)}</span>
            <span>${escaparHtml(dados.percentual)}%</span>
          </div>
          <div class="pascom-arq-bar-track">
            <div class="pascom-arq-bar-fill" style="width: ${Number(dados.percentual)}%;"></div>
          </div>
        </div>
      </article>
    `;

    return dados;
  }

  global.PascomArquetipo = { calcular, renderizar };
})(window);

/* ===== MELHORIA #02 (BLOCO A): MOTOR DE CRUZAMENTO DATA + HORÁRIO + LOCAL ===== */
(function (global) {
  "use strict";

  const IGNORAR = new Set([
    "", "-", "—", "vago", "vaga", "aberto", "aberta",
    "a definir", "definir", "n/a", "na", "sem",
    "nenhum", "nenhuma", "tbd", "pendente"
  ]);

  function normalizar(texto) {
    return String(texto || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/\s+/g, " ")
      .trim();
  }

  function escaparHtml(texto) {
    return String(texto || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function obterIniciais(nome) {
    const partes = String(nome || "").trim().split(/\s+/).filter(Boolean);
    if (partes.length === 0) return "?";
    if (partes.length === 1) return partes[0].slice(0, 2).toUpperCase();
    return (partes[0][0] + partes[partes.length - 1][0]).toUpperCase();
  }

  function parsearData(dataStr, anoExplicito) {
    const s = String(dataStr || "").trim();
    const anoFallback = anoExplicito ? Number(anoExplicito) : null;
    if (!s) return { ts: 0, ano: anoFallback, exibicao: "" };

    let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
    if (m) {
      const ano = Number(m[1]), mes = Number(m[2]), dia = Number(m[3]);
      const d = new Date(ano, mes - 1, dia);
      return {
        ts: Number.isNaN(d.getTime()) ? 0 : d.getTime(),
        ano,
        exibicao: `${String(dia).padStart(2, "0")}/${String(mes).padStart(2, "0")}/${ano}`
      };
    }

    m = s.match(/^(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?/);
    if (m) {
      const dia = Number(m[1]), mes = Number(m[2]);
      let ano = m[3] ? Number(m[3]) : anoFallback;
      if (ano && ano < 100) ano += 2000;
      const anoCalc = ano || new Date().getFullYear();
      const d = new Date(anoCalc, mes - 1, dia);
      return {
        ts: Number.isNaN(d.getTime()) ? 0 : d.getTime(),
        ano: ano || null,
        exibicao: `${String(dia).padStart(2, "0")}/${String(mes).padStart(2, "0")}/${anoCalc}`
      };
    }

    return { ts: 0, ano: anoFallback, exibicao: s };
  }

  function normalizarHora(texto) {
    const m = String(texto || "").match(/(\d{1,2})\s*[:hH]\s*(\d{0,2})/);
    if (!m) return normalizar(texto);
    return `${String(Number(m[1])).padStart(2, "0")}:${String(m[2] ? Number(m[2]) : 0).padStart(2, "0")}`;
  }

  function extrairLocal(item) {
    const bruto =
      item.local ?? item.comunidade ?? item.igreja ?? item.capela ??
      item.matriz ?? item.lugar ?? item.localidade ??
      item.celebracao ?? item.missa ?? item.evento ?? "";
    const original = String(bruto).replace(/\s+/g, " ").trim();
    return { original, norm: normalizar(original) };
  }

  function limparNome(valor) {
    const original = String(valor || "").replace(/\s+/g, " ").trim();
    const norm = normalizar(original);
    if (!norm || norm.length < 2 || IGNORAR.has(norm)) return null;
    return { original, norm };
  }

  function extrairParticipantes(item) {
    if (!item || typeof item !== "object") return [];
    const encontrados = [];
    const colecao =
      item.participantes ?? item.membros ?? item.agentes ?? item.pessoas ?? item.escalados;

    if (Array.isArray(colecao)) {
      colecao.forEach((p) => {
        const valor = typeof p === "string" ? p : (p && (p.nome ?? p.agente ?? p.membro ?? p.name));
        const limpo = limparNome(valor);
        if (limpo) encontrados.push(limpo);
      });
      return encontrados;
    }

    const bruto =
      item.nome ?? item.agente ?? item.membro ?? item.pessoa ?? item.escalado ?? item.name ?? "";
    String(bruto).split(/[,;/|]+/).forEach((parte) => {
      const limpo = limparNome(parte);
      if (limpo) encontrados.push(limpo);
    });
    return encontrados;
  }

  function chaveCobertura(item, dataInfo, localInfo, indice) {
    const data = dataInfo.exibicao;
    const hora = normalizarHora(item.horario ?? item.hora ?? item.time ?? "");
    const local = localInfo.norm;
    if (!data && !hora && !local) return `registro-${indice}`;
    return `${data}|${hora}|${local}`;
  }

  function calcular(nomeAgente, registros, opcoes) {
    const cfg = opcoes || {};
    const anoAlvo = cfg.ano === null ? null : Number(cfg.ano || new Date().getFullYear());
    const alvoLimpo = limparNome(nomeAgente);
    const lista = Array.isArray(registros) ? registros : [];

    if (!alvoLimpo || lista.length === 0) {
      return {
        ano: anoAlvo,
        agente: nomeAgente || "Agente",
        totalCoberturasAgente: 0,
        dupla: null,
        empatadosTopo: 0,
        percentualSintonia: 0,
        selo: "Início da Jornada",
        ranking: []
      };
    }

    const coberturas = new Map();

    lista.forEach((item, idx) => {
      if (!item || typeof item !== "object") return;
      const dataInfo = parsearData(item.data ?? item.date ?? "", item.ano ?? item.year);
      if (anoAlvo && dataInfo.ano && dataInfo.ano !== anoAlvo) return;

      const localInfo = extrairLocal(item);
      const chave = chaveCobertura(item, dataInfo, localInfo, idx);

      if (!coberturas.has(chave)) {
        coberturas.set(chave, {
          dataInfo,
          localOriginal: localInfo.original,
          participantes: new Map()
        });
      }

      const grupo = coberturas.get(chave);
      if (dataInfo.ts > grupo.dataInfo.ts) grupo.dataInfo = dataInfo;
      if (!grupo.localOriginal && localInfo.original) grupo.localOriginal = localInfo.original;

      extrairParticipantes(item).forEach((p) => {
        if (!grupo.participantes.has(p.norm)) {
          grupo.participantes.set(p.norm, p.original);
        }
      });
    });

    const parceiros = new Map();
    let totalCoberturasAgente = 0;

    coberturas.forEach((grupo) => {
      if (!grupo.participantes.has(alvoLimpo.norm)) return;
      totalCoberturasAgente += 1;

      grupo.participantes.forEach((original, norm) => {
        if (norm === alvoLimpo.norm) return;
        const atual = parceiros.get(norm) || {
          nome: original,
          vezes: 0,
          ultimoTs: 0,
          ultimaData: "",
          locais: {}
        };
        atual.vezes += 1;
        if (grupo.dataInfo.ts >= atual.ultimoTs && grupo.dataInfo.exibicao) {
          atual.ultimoTs = grupo.dataInfo.ts;
          atual.ultimaData = grupo.dataInfo.exibicao;
        }
        if (grupo.localOriginal) {
          atual.locais[grupo.localOriginal] = (atual.locais[grupo.localOriginal] || 0) + 1;
        }
        parceiros.set(norm, atual);
      });
    });

    const ordenados = Array.from(parceiros.values())
      .map((p) => {
        const topLocal = Object.entries(p.locais).sort((a, b) => b[1] - a[1])[0];
        return {
          nome: p.nome,
          vezes: p.vezes,
          ultimoTs: p.ultimoTs,
          ultimaData: p.ultimaData,
          localPrincipal: topLocal ? topLocal[0] : ""
        };
      })
      .sort((a, b) => {
        if (b.vezes !== a.vezes) return b.vezes - a.vezes;
        if (b.ultimoTs !== a.ultimoTs) return b.ultimoTs - a.ultimoTs;
        return a.nome.localeCompare(b.nome, "pt-BR");
      });

    const dupla = ordenados[0] || null;
    const empatadosTopo = dupla
      ? ordenados.filter((p) => p.vezes === dupla.vezes).length - 1
      : 0;
    const percentualSintonia =
      dupla && totalCoberturasAgente > 0
        ? Math.min(100, Math.round((dupla.vezes / totalCoberturasAgente) * 100))
        : 0;

    let selo = "Missão Solo";
    if (totalCoberturasAgente === 0) selo = "Aguardando Missas";
    else if (!dupla) selo = "Missão Solo";
    else if (percentualSintonia >= 75 && dupla.vezes >= 3) selo = "Parceria Inseparável";
    else if (dupla.vezes >= 5) selo = "Dupla Veterana";
    else if (dupla.vezes >= 3) selo = "Sintonia Fina";
    else if (dupla.vezes === 2) selo = "Parceria em Alta";
    else selo = "Primeiro Encontro";

    return {
      ano: anoAlvo,
      agente: alvoLimpo.original,
      totalCoberturasAgente,
      dupla,
      empatadosTopo,
      percentualSintonia,
      selo,
      ranking: ordenados.slice(0, 3)
    };
  }

  global.PascomDuplaCore = { calcular, obterIniciais, escaparHtml };
})(window);

/* ===== MELHORIA #02 (BLOCO B): INTERFACE + GERADOR DE STORIES 9:16 ===== */
(function (global) {
  "use strict";

  function obterCore() {
    if (!global.PascomDuplaCore) {
      console.error("[PascomDupla] Cole o Bloco A antes do Bloco B.");
      return null;
    }
    return global.PascomDuplaCore;
  }

  function desenharRetanguloArredondado(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
  }

  function obterCorDestaque(cfgCor) {
    if (cfgCor) return cfgCor;
    const cs = getComputedStyle(document.documentElement);
    return (
      cs.getPropertyValue("--liturgical-color").trim() ||
      cs.getPropertyValue("--accent-color").trim() ||
      "#2f6f4e"
    );
  }

  async function gerarCardStories(dados, opcoes) {
    const core = obterCore();
    if (!core || !dados || !dados.dupla) return;

    const cfg = opcoes || {};
    const paroquia = cfg.paroquia || "@psjbpontanegra";
    const accent = obterCorDestaque(cfg.cor);
    const anoTexto = dados.ano ? String(dados.ano) : String(new Date().getFullYear());

    const W = 1080, H = 1920;
    const canvas = document.createElement("canvas");
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext("2d");

    // Fundo escuro + brilho litúrgico
    const grad = ctx.createLinearGradient(0, 0, W, H);
    grad.addColorStop(0, "#101418");
    grad.addColorStop(1, "#1b222a");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);

    [
      { x: W * 0.8, y: H * 0.14, r: 720, a: 0.35 },
      { x: W * 0.2, y: H * 0.86, r: 620, a: 0.22 }
    ].forEach((g) => {
      const glow = ctx.createRadialGradient(g.x, g.y, 40, g.x, g.y, g.r);
      glow.addColorStop(0, accent);
      glow.addColorStop(1, "rgba(0,0,0,0)");
      ctx.save();
      ctx.globalAlpha = g.a;
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, W, H);
      ctx.restore();
    });

    const font = '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
    ctx.textAlign = "center";

    // Selo topo
    ctx.fillStyle = "rgba(255,255,255,0.12)";
    desenharRetanguloArredondado(ctx, 270, 170, 540, 68, 34);
    ctx.fill();
    ctx.fillStyle = "#f4f6f8";
    ctx.font = `700 28px ${font}`;
    ctx.fillText(`PASCOM WRAPPED • ${anoTexto}`, W / 2, 214);

    ctx.fillStyle = "rgba(255,255,255,0.72)";
    ctx.font = `600 34px ${font}`;
    ctx.fillText("MINHA DUPLA DE MISSÃO", W / 2, 330);

    // Card central
    ctx.fillStyle = "rgba(255,255,255,0.07)";
    ctx.strokeStyle = "rgba(255,255,255,0.18)";
    ctx.lineWidth = 3;
    desenharRetanguloArredondado(ctx, 90, 390, 900, 960, 48);
    ctx.fill();
    ctx.stroke();

    // Avatares
    const cy = 570;
    ctx.save();
    ctx.lineWidth = 6;
    ctx.strokeStyle = "#ffffff";

    ctx.beginPath();
    ctx.arc(W / 2 - 72, cy, 98, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(255,255,255,0.16)";
    ctx.fill();
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(W / 2 + 72, cy, 98, 0, Math.PI * 2);
    ctx.fillStyle = accent;
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    ctx.fillStyle = "#ffffff";
    ctx.font = `800 58px ${font}`;
    ctx.fillText(core.obterIniciais(dados.agente), W / 2 - 72, cy + 20);
    ctx.fillText(core.obterIniciais(dados.dupla.nome), W / 2 + 72, cy + 20);

    // Nomes
    ctx.fillStyle = "rgba(255,255,255,0.78)";
    ctx.font = `600 36px ${font}`;
    ctx.fillText(`${dados.agente}  +`, W / 2, 760);

    ctx.fillStyle = "#ffffff";
    const tamNome = dados.dupla.nome.length > 18 ? 58 : 74;
    ctx.font = `800 ${tamNome}px ${font}`;
    ctx.fillText(dados.dupla.nome, W / 2, 850, 820);

    // Selo de sintonia
    ctx.fillStyle = accent;
    desenharRetanguloArredondado(ctx, 310, 905, 460, 64, 32);
    ctx.fill();
    ctx.fillStyle = "#ffffff";
    ctx.font = `700 30px ${font}`;
    ctx.fillText(dados.selo.toUpperCase(), W / 2, 947);

    // Números
    const rotuloCob = dados.dupla.vezes === 1 ? "cobertura juntos" : "coberturas juntos";
    ctx.fillStyle = "#ffffff";
    ctx.font = `800 92px ${font}`;
    ctx.fillText(`${dados.dupla.vezes}`, W / 2 - 210, 1110);
    ctx.fillText(`${dados.percentualSintonia}%`, W / 2 + 210, 1110);

    ctx.fillStyle = "rgba(255,255,255,0.74)";
    ctx.font = `600 30px ${font}`;
    ctx.fillText(rotuloCob, W / 2 - 210, 1160);
    ctx.fillText("de sintonia", W / 2 + 210, 1160);

    if (dados.dupla.localPrincipal) {
      ctx.fillStyle = "rgba(255,255,255,0.85)";
      ctx.font = `600 32px ${font}`;
      ctx.fillText(`📍 Ponto de encontro: ${dados.dupla.localPrincipal}`, W / 2, 1270, 820);
    }

    // Caixa para @marcação no Instagram
    ctx.save();
    ctx.setLineDash([14, 12]);
    ctx.strokeStyle = "rgba(255,255,255,0.45)";
    ctx.lineWidth = 3;
    ctx.fillStyle = "rgba(255,255,255,0.06)";
    desenharRetanguloArredondado(ctx, 180, 1430, 720, 150, 32);
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    ctx.fillStyle = "rgba(255,255,255,0.78)";
    ctx.font = `600 30px ${font}`;
    ctx.fillText("MARQUE SUA DUPLA AQUI 👇", W / 2, 1492);
    ctx.fillStyle = "rgba(255,255,255,0.45)";
    ctx.font = `500 26px ${font}`;
    ctx.fillText("(cole a @menção do Instagram neste espaço)", W / 2, 1545);

    // Rodapé
    ctx.fillStyle = "rgba(255,255,255,0.68)";
    ctx.font = `700 30px ${font}`;
    ctx.fillText(`PASCOM • ${paroquia}`, W / 2, 1740);

    const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
    if (!blob) return;

    const nomeArquivo = `dupla-de-missao-${anoTexto}.png`;
    const arquivo = new File([blob], nomeArquivo, { type: "image/png" });

    if (navigator.canShare && navigator.canShare({ files: [arquivo] })) {
      try {
        await navigator.share({
          files: [arquivo],
          title: `Minha Dupla de Missão ${anoTexto}`,
          text: `Minha Dupla de Missão ${anoTexto} na PASCOM foi ${dados.dupla.nome}! ${dados.dupla.vezes} coberturas juntos (${paroquia})`
        });
        return;
      } catch (err) {
        if (err && err.name === "AbortError") return;
      }
    }

    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = nomeArquivo;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }

  function renderizar(nomeAgente, registros, opcoes) {
    const core = obterCore();
    if (!core) return null;

    const cfg = opcoes || {};
    const slot = document.getElementById(cfg.slotId || "pascom-dupla-slot");
    if (!slot) return null;

    const dados = core.calcular(nomeAgente, registros, cfg);
    const esc = core.escaparHtml;
    const estiloCor = cfg.cor ? ` style="--dupla-accent: ${esc(cfg.cor)};"` : "";
    const iniAgente = core.obterIniciais(dados.agente);
    const anoExib = dados.ano || new Date().getFullYear();

    let corpoHtml = "";

    if (!dados.dupla) {
      const msgSub =
        dados.totalCoberturasAgente > 0
          ? "Você cobriu as celebrações do ano sem outro agente registrado na mesma data, horário e local."
          : "Assim que houver coberturas compartilhadas neste ano, sua dupla aparece aqui.";

      corpoHtml = `
        <div class="pascom-dupla-hero">
          <div class="pascom-dupla-avatars" aria-hidden="true">
            <span class="pascom-dupla-avatar">${esc(iniAgente)}</span>
          </div>
          <div>
            <h3 class="pascom-dupla-title">${
              dados.totalCoberturasAgente > 0 ? "Firme em missão solo" : "Sem dupla registrada"
            }</h3>
            <p class="pascom-dupla-subtitle">${esc(msgSub)}</p>
          </div>
        </div>
      `;
    } else {
      const iniParceiro = core.obterIniciais(dados.dupla.nome);
      const rotuloVezes =
        dados.dupla.vezes === 1 ? "1 cobertura juntos" : `${dados.dupla.vezes} coberturas juntos`;
      const pillLocal = dados.dupla.localPrincipal
        ? `<span class="pascom-dupla-pill">📍 ${esc(dados.dupla.localPrincipal)}</span>`
        : "";
      const pillUltima = dados.dupla.ultimaData
        ? `<span class="pascom-dupla-pill">Última: ${esc(dados.dupla.ultimaData)}</span>`
        : "";
      const extraEmpate =
        dados.empatadosTopo > 0
          ? `<span class="pascom-dupla-pill">Empate +${dados.empatadosTopo}</span>`
          : "";

      const medalhas = ["🥇", "🥈", "🥉"];
      const podioHtml =
        dados.ranking.length > 1
          ? `
            <div class="pascom-dupla-podium">
              <span class="pascom-dupla-podium-label">Top parceiros do ano</span>
              ${dados.ranking
                .map(
                  (p, i) => `
                  <div class="pascom-dupla-row">
                    <span class="pascom-dupla-row-name">${medalhas[i] || "•"} ${esc(p.nome)}</span>
                    <span class="pascom-dupla-row-count">${p.vezes}x</span>
                  </div>
                `
                )
                .join("")}
            </div>
          `
          : "";

      corpoHtml = `
        <div class="pascom-dupla-hero">
          <div class="pascom-dupla-avatars" aria-hidden="true">
            <span class="pascom-dupla-avatar">${esc(iniAgente)}</span>
            <span class="pascom-dupla-avatar pascom-dupla-avatar--partner">${esc(iniParceiro)}</span>
          </div>
          <div>
            <h3 class="pascom-dupla-title">${esc(dados.dupla.nome)}</h3>
            <p class="pascom-dupla-subtitle">
              Quem mais dividiu cobertura com você em ${esc(anoExib)} (${dados.dupla.vezes} de ${dados.totalCoberturasAgente}).
            </p>
          </div>
        </div>
        <div class="pascom-dupla-pills">
          <span class="pascom-dupla-pill">🤝 ${esc(rotuloVezes)}</span>
          ${pillLocal}
          ${pillUltima}
          ${extraEmpate}
        </div>
        <div class="pascom-dupla-bar-wrap">
          <div class="pascom-dupla-bar-head">
            <span>Sintonia na escala</span>
            <span>${dados.percentualSintonia}%</span>
          </div>
          <div class="pascom-dupla-bar-track">
            <div class="pascom-dupla-bar-fill" style="width: ${Math.max(
              0,
              Math.min(100, dados.percentualSintonia)
            )}%;"></div>
          </div>
        </div>
        ${podioHtml}
        <div class="pascom-dupla-actions">
          <button type="button" class="pascom-dupla-share-btn">
            📲 Gerar Card para Stories
          </button>
        </div>
      `;
    }

    slot.innerHTML = `
      <article class="pascom-dupla-card"${estiloCor}>
        <div class="pascom-dupla-top">
          <span class="pascom-dupla-kicker">Dupla de Missão • ${esc(anoExib)}</span>
          <span class="pascom-dupla-badge">${esc(dados.selo)}</span>
        </div>
        ${corpoHtml}
      </article>
    `;

    const btnStories = slot.querySelector(".pascom-dupla-share-btn");
    if (btnStories && dados.dupla) {
      btnStories.addEventListener("click", async () => {
        const textoOriginal = btnStories.textContent;
        btnStories.disabled = true;
        btnStories.textContent = "Gerando card 9:16...";
        try {
          await gerarCardStories(dados, cfg);
        } finally {
          btnStories.disabled = false;
          btnStories.textContent = textoOriginal;
        }
      });
    }

    return dados;
  }

  global.PascomDupla = {
    calcular: function (nomeAgente, registros, opcoes) {
      const core = obterCore();
      return core ? core.calcular(nomeAgente, registros, opcoes) : null;
    },
    renderizar,
    gerarCardStories
  };
})(window);

/* ===== MELHORIA #03 (BLOCO A): MOTOR DE HORAS EM MISSÃO E MÊS DE OURO ===== */
(function (global) {
  "use strict";

  const MESES = [
    { sigla: "J", curto: "Jan", nome: "Janeiro" },
    { sigla: "F", curto: "Fev", nome: "Fevereiro" },
    { sigla: "M", curto: "Mar", nome: "Março" },
    { sigla: "A", curto: "Abr", nome: "Abril" },
    { sigla: "M", curto: "Mai", nome: "Maio" },
    { sigla: "J", curto: "Jun", nome: "Junho" },
    { sigla: "J", curto: "Jul", nome: "Julho" },
    { sigla: "A", curto: "Ago", nome: "Agosto" },
    { sigla: "S", curto: "Set", nome: "Setembro" },
    { sigla: "O", curto: "Out", nome: "Outubro" },
    { sigla: "N", curto: "Nov", nome: "Novembro" },
    { sigla: "D", curto: "Dez", nome: "Dezembro" }
  ];

  const REGEX_SOLENE =
    /solen|vigil|festa|prociss|natal|pascoa|semana santa|quinta-feira santa|sexta-feira santa|corpus christi|padroeir|crisma|eucaristia|ordenac|casamento|novena|triduo/i;

  function normalizar(texto) {
    return String(texto || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/\s+/g, " ")
      .trim();
  }

  function escaparHtml(texto) {
    return String(texto || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function parsearData(dataStr, anoExplicito) {
    const s = String(dataStr || "").trim();
    const anoFallback = anoExplicito ? Number(anoExplicito) : null;
    if (!s) return null;

    let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
    if (m) {
      const ano = Number(m[1]), mes = Number(m[2]), dia = Number(m[3]);
      if (mes >= 1 && mes <= 12) return { dia, mes, ano };
    }

    m = s.match(/^(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?/);
    if (m) {
      const dia = Number(m[1]), mes = Number(m[2]);
      let ano = m[3] ? Number(m[3]) : anoFallback;
      if (ano && ano < 100) ano += 2000;
      if (mes >= 1 && mes <= 12) return { dia, mes, ano: ano || null };
    }

    return null;
  }

  function normalizarHora(texto) {
    const m = String(texto || "").match(/(\d{1,2})\s*[:hH]\s*(\d{0,2})/);
    if (!m) return normalizar(texto);
    return `${String(Number(m[1])).padStart(2, "0")}:${String(m[2] ? Number(m[2]) : 0).padStart(2, "0")}`;
  }

  function formatarHoras(totalMinutos) {
    const mins = Math.max(0, Math.round(totalMinutos));
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    if (h === 0 && m === 0) return "0h";
    if (m === 0) return `${h}h`;
    if (h === 0) return `${m}min`;
    return `${h}h${String(m).padStart(2, "0")}`;
  }

  function estimarMinutos(item, minPadrao, minSolene) {
    const texto = normalizar(
      `${item.celebracao ?? ""} ${item.missa ?? ""} ${item.evento ?? ""} ${item.titulo ?? ""}`
    );
    return REGEX_SOLENE.test(texto) ? minSolene : minPadrao;
  }

  function calcular(servicos, opcoes) {
    const cfg = opcoes || {};
    const anoAlvo = cfg.ano === null ? null : Number(cfg.ano || new Date().getFullYear());
    const minPadrao = Math.round((Number(cfg.horasPadrao) || 1.5) * 60);
    const minSolene = Math.round((Number(cfg.horasSolene) || 2) * 60);
    const lista = Array.isArray(servicos) ? servicos : [];

    // Deduplica por data + horário + local para não contar em dobro quem fez 2 funções na mesma missa
    const celebracoesUnicas = new Map();

    lista.forEach((item, idx) => {
      if (!item || typeof item !== "object") return;
      const dataInfo = parsearData(item.data ?? item.date ?? "", item.ano ?? item.year);
      if (anoAlvo && dataInfo && dataInfo.ano && dataInfo.ano !== anoAlvo) return;

      const dataChave = dataInfo
        ? `${String(dataInfo.dia).padStart(2, "0")}/${String(dataInfo.mes).padStart(2, "0")}/${dataInfo.ano || anoAlvo || ""}`
        : `sem-data-${idx}`;
      const horaChave = normalizarHora(item.horario ?? item.hora ?? item.time ?? "");
      const localChave = normalizar(
        item.local ?? item.comunidade ?? item.igreja ?? item.capela ?? item.celebracao ?? ""
      );
      const chave = `${dataChave}|${horaChave}|${localChave}`;
      const minutos = estimarMinutos(item, minPadrao, minSolene);

      if (!celebracoesUnicas.has(chave)) {
        celebracoesUnicas.set(chave, { mes: dataInfo ? dataInfo.mes - 1 : null, minutos });
      } else {
        const atual = celebracoesUnicas.get(chave);
        if (minutos > atual.minutos) atual.minutos = minutos;
      }
    });

    const resumoMensal = MESES.map((m, idx) => ({
      indice: idx,
      sigla: m.sigla,
      curto: m.curto,
      nome: m.nome,
      qtd: 0,
      minutos: 0
    }));

    let totalMinutos = 0;
    let totalCelebracoes = 0;

    celebracoesUnicas.forEach((c) => {
      totalCelebracoes += 1;
      totalMinutos += c.minutos;
      if (c.mes !== null && resumoMensal[c.mes]) {
        resumoMensal[c.mes].qtd += 1;
        resumoMensal[c.mes].minutos += c.minutos;
      }
    });

    const maxQtd = resumoMensal.reduce((max, m) => Math.max(max, m.qtd), 0);
    const mesesAtivos = resumoMensal.filter((m) => m.qtd > 0).length;

    let mesOuro = null;
    let empatados = 0;

    if (maxQtd > 0) {
      const campeoes = resumoMensal.filter((m) => m.qtd === maxQtd);
      // Em caso de empate, prioriza o maior tempo em missão e depois o mês mais recente
      campeoes.sort((a, b) => (b.minutos - a.minutos) || (b.indice - a.indice));
      mesOuro = campeoes[0];
      empatados = campeoes.length - 1;
    }

    const mediaMensal =
      mesesAtivos > 0 ? (totalCelebracoes / mesesAtivos).toFixed(1).replace(".", ",") : "0";

    return {
      ano: anoAlvo || new Date().getFullYear(),
      totalCelebracoes,
      totalMinutos,
      horasTexto: formatarHoras(totalMinutos),
      mesesAtivos,
      mediaMensal,
      maxQtd,
      mesOuro,
      empatados,
      resumoMensal
    };
  }

  global.PascomHorasCore = { calcular, formatarHoras, escaparHtml };
})(window);

/* ===== MELHORIA #03 (BLOCO B): INTERFACE HORAS EM MISSÃO E MÊS DE OURO ===== */
(function (global) {
  "use strict";

  function renderizar(servicos, opcoes) {
    const core = global.PascomHorasCore;
    if (!core) {
      console.error("[PascomHorasMes] Cole o Bloco A antes do Bloco B.");
      return null;
    }

    const cfg = opcoes || {};
    const slot = document.getElementById(cfg.slotId || "pascom-horas-slot");
    if (!slot) return null;

    const dados = core.calcular(servicos, cfg);
    const esc = core.escaparHtml;
    const estiloCor = cfg.cor ? ` style="--horas-accent: ${esc(cfg.cor)};"` : "";

    const rotuloCel =
      dados.totalCelebracoes === 1 ? "1 celebração" : `${dados.totalCelebracoes} celebrações`;
    const textoHoras = dados.totalMinutos > 0 ? `~${dados.horasTexto}` : "0h";

    const tituloMesOuro = dados.mesOuro ? dados.mesOuro.nome : "A definir";
    const subMesOuro = dados.mesOuro
      ? `${dados.mesOuro.qtd} ${dados.mesOuro.qtd === 1 ? "missa" : "missas"} • ~${core.formatarHoras(dados.mesOuro.minutos)}`
      : "Sem registros no ano";

    const seloTopo = dados.mesOuro
      ? `🏆 ${dados.mesOuro.curto}/${dados.ano}`
      : `Temporada ${dados.ano}`;

    const barrasHtml = dados.resumoMensal
      .map((m) => {
        const ehOuro = Boolean(dados.mesOuro && m.indice === dados.mesOuro.indice);
        const alturaPx =
          m.qtd === 0 ? 4 : Math.max(10, Math.round((m.qtd / Math.max(1, dados.maxQtd)) * 42));
        const classeBar = ehOuro
          ? "pascom-horas-bar pascom-horas-bar--ouro"
          : m.qtd > 0
            ? "pascom-horas-bar pascom-horas-bar--ativo"
            : "pascom-horas-bar";
        const classeCol = ehOuro
          ? "pascom-horas-col pascom-horas-col--ouro"
          : "pascom-horas-col";
        const tooltip = `${m.nome}: ${m.qtd} ${m.qtd === 1 ? "celebração" : "celebrações"} (~${core.formatarHoras(m.minutos)})`;

        return `
          <div class="${classeCol}" title="${esc(tooltip)}">
            <span class="pascom-horas-bar-num">${m.qtd > 0 ? m.qtd : ""}</span>
            <div class="${classeBar}" style="height: ${alturaPx}px;"></div>
            <span class="pascom-horas-bar-mes">${esc(m.sigla)}</span>
          </div>
        `;
      })
      .join("");

    const pillEmpate =
      dados.empatados > 0
        ? `<span class="pascom-horas-pill">Empate no topo (+${dados.empatados})</span>`
        : "";

    slot.innerHTML = `
      <article class="pascom-horas-card"${estiloCor}>
        <div class="pascom-horas-top">
          <span class="pascom-horas-kicker">Horas em Missão &amp; Mês de Ouro</span>
          <span class="pascom-horas-badge">${esc(seloTopo)}</span>
        </div>

        <div class="pascom-horas-grid">
          <div class="pascom-horas-box">
            <span class="pascom-horas-label">⏱️ Horas em Missão</span>
            <strong class="pascom-horas-value">${esc(textoHoras)}</strong>
            <span class="pascom-horas-sub">${esc(rotuloCel)} (est. 1h30/missa)</span>
          </div>
          <div class="pascom-horas-box pascom-horas-box--gold">
            <span class="pascom-horas-label">🏆 Mês de Ouro</span>
            <strong class="pascom-horas-value">${esc(tituloMesOuro)}</strong>
            <span class="pascom-horas-sub">${esc(subMesOuro)}</span>
          </div>
        </div>

        <div class="pascom-horas-chart-wrap">
          <div class="pascom-horas-chart-head">
            <span>Ritmo mensal (${esc(dados.ano)})</span>
            <span>${dados.mesesAtivos}/12 meses ativos</span>
          </div>
          <div class="pascom-horas-chart" role="img" aria-label="Distribuição mensal de celebrações">
            ${barrasHtml}
          </div>
        </div>

        <div class="pascom-horas-pills">
          <span class="pascom-horas-pill">📊 Média: ${esc(dados.mediaMensal)}/mês ativo</span>
          ${pillEmpate}
        </div>
      </article>
    `;

    return dados;
  }

  global.PascomHorasMes = {
    calcular: function (servicos, opcoes) {
      return global.PascomHorasCore ? global.PascomHorasCore.calcular(servicos, opcoes) : null;
    },
    renderizar
  };
})(window);

/* ===== MELHORIA #04 (BLOCO A): MOTOR DO MAPA DE CALOR LITÚRGICO ===== */
(function (global) {
  "use strict";

  const MESES_CURTOS = ["Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"];
  const DIA_MS = 86400000;

  function normalizar(texto) {
    return String(texto || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/\s+/g, " ")
      .trim();
  }

  function escaparHtml(texto) {
    return String(texto || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  // Algoritmo gregoriano para encontrar a Páscoa de qualquer ano
  function calcularPascoaUTC(ano) {
    const a = ano % 19;
    const b = Math.floor(ano / 100);
    const c = ano % 100;
    const d = Math.floor(b / 4);
    const e = b % 4;
    const f = Math.floor((b + 8) / 25);
    const g = Math.floor((b - f + 1) / 3);
    const h = (19 * a + b - d - g + 15) % 30;
    const i = Math.floor(c / 4);
    const k = c % 4;
    const l = (32 + 2 * e + 2 * i - h - k) % 7;
    const m = Math.floor((a + 11 * h + 22 * l) / 451);
    const mes = Math.floor((h + l - 7 * m + 114) / 31);
    const dia = ((h + l - 7 * m + 114) % 31) + 1;
    return Date.UTC(ano, mes - 1, dia);
  }

  function criarReferenciasLiturgicas(ano) {
    const pascoa = calcularPascoaUTC(ano);
    const natal = Date.UTC(ano, 11, 25);
    const diaSemNatal = new Date(natal).getUTCDay();
    const diasAte4Dom = diaSemNatal === 0 ? 7 : diaSemNatal;
    const adventoInicio = natal - (diasAte4Dom + 21) * DIA_MS;

    // Fim do Tempo do Natal: domingo seguinte a 6 de janeiro
    let batismo = Date.UTC(ano, 0, 7);
    while (new Date(batismo).getUTCDay() !== 0) {
      batismo += DIA_MS;
    }

    return {
      pascoa,
      cinzas: pascoa - 46 * DIA_MS,
      ramos: pascoa - 7 * DIA_MS,
      sextaSanta: pascoa - 2 * DIA_MS,
      pentecostes: pascoa + 49 * DIA_MS,
      corpusChristi: pascoa + 60 * DIA_MS,
      adventoInicio,
      natal,
      batismo
    };
  }

  function classificarTempoLiturgico(utcMs, mes, dia, refs) {
    if (utcMs === refs.ramos) return { cor: "vermelho", nome: "Domingo de Ramos" };
    if (utcMs === refs.sextaSanta) return { cor: "vermelho", nome: "Sexta-feira Santa" };
    if (utcMs === refs.pentecostes) return { cor: "vermelho", nome: "Pentecostes" };
    if (utcMs === refs.corpusChristi) return { cor: "branco", nome: "Corpus Christi" };

    // Datas fixas importantes (inclui São João Batista em 24/06)
    if (mes === 6 && dia === 24) return { cor: "branco", nome: "Solenidade de São João Batista" };
    if (mes === 10 && dia === 12) return { cor: "branco", nome: "N. Sra. Aparecida" };
    if (mes === 11 && dia === 2) return { cor: "roxo", nome: "Finados" };
    if (mes === 12 && dia === 8) return { cor: "branco", nome: "Imaculada Conceição" };

    if (utcMs <= refs.batismo || utcMs >= refs.natal) {
      return { cor: "branco", nome: "Tempo do Natal" };
    }
    if (utcMs >= refs.cinzas && utcMs < refs.pascoa) {
      return { cor: "roxo", nome: "Quaresma" };
    }
    if (utcMs >= refs.pascoa && utcMs < refs.pentecostes) {
      return { cor: "branco", nome: "Tempo Pascal" };
    }
    if (utcMs >= refs.adventoInicio && utcMs < refs.natal) {
      return { cor: "roxo", nome: "Advento" };
    }
    return { cor: "verde", nome: "Tempo Comum" };
  }

  function parsearData(dataStr, anoExplicito) {
    const s = String(dataStr || "").trim();
    const anoFallback = anoExplicito ? Number(anoExplicito) : null;
    if (!s) return null;

    let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
    if (m) return { ano: Number(m[1]), mes: Number(m[2]), dia: Number(m[3]) };

    m = s.match(/^(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?/);
    if (m) {
      let ano = m[3] ? Number(m[3]) : anoFallback;
      if (ano && ano < 100) ano += 2000;
      return { ano: ano || null, mes: Number(m[2]), dia: Number(m[1]) };
    }
    return null;
  }

  function normalizarHora(texto) {
    const m = String(texto || "").match(/(\d{1,2})\s*[:hH]\s*(\d{0,2})/);
    if (!m) return String(texto || "").trim();
    return `${String(Number(m[1])).padStart(2, "0")}:${String(m[2] ? Number(m[2]) : 0).padStart(2, "0")}`;
  }

  function calcular(servicos, opcoes) {
    const cfg = opcoes || {};
    const ano = Number(cfg.ano || new Date().getFullYear());
    const refs = criarReferenciasLiturgicas(ano);
    const lista = Array.isArray(servicos) ? servicos : [];

    // Agrupa celebrações únicas por dia (sem duplicar quem fez 2 funções na mesma missa)
    const eventosPorDia = new Map();

    lista.forEach((item, idx) => {
      if (!item || typeof item !== "object") return;
      const d = parsearData(item.data ?? item.date ?? "", item.ano ?? item.year);
      if (!d || (d.ano && d.ano !== ano)) return;

      const iso = `${ano}-${String(d.mes).padStart(2, "0")}-${String(d.dia).padStart(2, "0")}`;
      const hora = normalizarHora(item.horario ?? item.hora ?? item.time ?? "");
      const local = String(
        item.local ?? item.comunidade ?? item.igreja ?? item.capela ?? ""
      ).trim();
      const celebracao = String(
        item.celebracao ?? item.missa ?? item.evento ?? item.titulo ?? ""
      ).trim();
      const chaveMissa = `${hora}|${normalizar(local || celebracao || String(idx))}`;

      if (!eventosPorDia.has(iso)) eventosPorDia.set(iso, new Map());
      const mapaDia = eventosPorDia.get(iso);

      if (!mapaDia.has(chaveMissa)) {
        const resumo = [local || celebracao || "Celebração", hora].filter(Boolean).join(" • ");
        mapaDia.set(chaveMissa, resumo);
      }
    });

    // Monta a grade completa de 1º de janeiro a 31 de dezembro
    const inicioUTC = Date.UTC(ano, 0, 1);
    const fimUTC = Date.UTC(ano, 11, 31);
    const offsetInicio = new Date(inicioUTC).getUTCDay(); // 0 = Domingo

    const celulas = [];
    for (let i = 0; i < offsetInicio; i += 1) {
      celulas.push(null);
    }

    const mesesPosicao = {};
    const contagemCores = { verde: 0, roxo: 0, branco: 0, vermelho: 0 };
    const diasPorIso = {};
    let totalDiasAtivos = 0;
    let totalCelebracoes = 0;
    let ultimoDiaAtivo = null;
    let ultimaColunaAtiva = -1;

    for (let utc = inicioUTC; utc <= fimUTC; utc += DIA_MS) {
      const dt = new Date(utc);
      const mes = dt.getUTCMonth() + 1;
      const dia = dt.getUTCDate();
      const iso = `${ano}-${String(mes).padStart(2, "0")}-${String(dia).padStart(2, "0")}`;
      const dataBr = `${String(dia).padStart(2, "0")}/${String(mes).padStart(2, "0")}/${ano}`;

      const indiceCelula = celulas.length;
      const coluna = Math.floor(indiceCelula / 7);
      if (dia === 1) {
        mesesPosicao[coluna] = MESES_CURTOS[mes - 1];
      }

      const tempo = classificarTempoLiturgico(utc, mes, dia, refs);
      const mapaDia = eventosPorDia.get(iso);
      const itens = mapaDia ? Array.from(mapaDia.values()) : [];
      const qtd = itens.length;

      const infoDia = {
        iso,
        dataBr,
        mes,
        dia,
        coluna,
        qtd,
        itens,
        cor: tempo.cor,
        tempoNome: tempo.nome
      };

      if (qtd > 0) {
        totalDiasAtivos += 1;
        totalCelebracoes += qtd;
        contagemCores[tempo.cor] = (contagemCores[tempo.cor] || 0) + 1;
        ultimoDiaAtivo = infoDia;
        ultimaColunaAtiva = coluna;
      }

      diasPorIso[iso] = infoDia;
      celulas.push(infoDia);
    }

    // Completa a última coluna até sábado
    while (celulas.length % 7 !== 0) {
      celulas.push(null);
    }

    const totalColunas = celulas.length / 7;

    // Maior sequência de semanas consecutivas com serviço
    let seqAtual = 0;
    let maiorSequenciaSemanas = 0;
    for (let col = 0; col < totalColunas; col += 1) {
      let teveNaSemana = false;
      for (let row = 0; row < 7; row += 1) {
        const c = celulas[col * 7 + row];
        if (c && c.qtd > 0) {
          teveNaSemana = true;
          break;
        }
      }
      if (teveNaSemana) {
        seqAtual += 1;
        if (seqAtual > maiorSequenciaSemanas) maiorSequenciaSemanas = seqAtual;
      } else {
        seqAtual = 0;
      }
    }

    return {
      ano,
      celulas,
      totalColunas,
      mesesPosicao,
      diasPorIso,
      totalDiasAtivos,
      totalCelebracoes,
      maiorSequenciaSemanas,
      contagemCores,
      ultimoDiaAtivo,
      ultimaColunaAtiva
    };
  }

  global.PascomHeatCore = { calcular, escaparHtml };
})(window);

/* ===== MELHORIA #04 (BLOCO B): INTERFACE DO MAPA DE CALOR LITÚRGICO ===== */
(function (global) {
  "use strict";

  function renderizar(servicos, opcoes) {
    const core = global.PascomHeatCore;
    if (!core) {
      console.error("[PascomHeat] Cole o Bloco A antes do Bloco B.");
      return null;
    }

    const cfg = opcoes || {};
    const slot = document.getElementById(cfg.slotId || "pascom-heat-slot");
    if (!slot) return null;

    const dados = core.calcular(servicos, cfg);
    const esc = core.escaparHtml;

    const mesesHtml = [];
    for (let col = 0; col < dados.totalColunas; col += 1) {
      const lbl = dados.mesesPosicao[col] || "";
      mesesHtml.push(`<span class="pascom-heat-month-lbl">${esc(lbl)}</span>`);
    }

    const celulasHtml = dados.celulas
      .map((c) => {
        if (!c) return `<span class="pascom-heat-cell pascom-heat-cell--vazio"></span>`;
        if (c.qtd === 0) {
          return `<span class="pascom-heat-cell" title="${esc(c.dataBr)} • ${esc(c.tempoNome)}"></span>`;
        }
        const multi = c.qtd > 1 ? " pascom-heat-cell--multi" : "";
        const sel =
          dados.ultimoDiaAtivo && dados.ultimoDiaAtivo.iso === c.iso
            ? " pascom-heat-cell--selecionado"
            : "";
        const titulo = `${c.dataBr} • ${c.tempoNome} (${c.qtd}x)`;
        return `<button type="button" class="pascom-heat-cell pascom-heat-cell--ativo pascom-heat-cell--${esc(
          c.cor
        )}${multi}${sel}" data-iso="${esc(c.iso)}" title="${esc(titulo)}" aria-label="${esc(
          titulo
        )}"></button>`;
      })
      .join("");

    const badgeTexto =
      dados.totalDiasAtivos === 1
        ? "1 dia em missão"
        : `${dados.totalDiasAtivos} dias em missão`;

    const streakTexto =
      dados.maiorSequenciaSemanas > 1
        ? ` • 🔥 ${dados.maiorSequenciaSemanas} sem. seguidas`
        : "";

    function montarDetalheHtml(diaInfo) {
      if (!diaInfo) {
        return `
          <div class="pascom-heat-detail-head">
            <span>Calendário pronto para ${esc(dados.ano)}</span>
          </div>
          <div class="pascom-heat-detail-sub">
            Cada dia em que você servir acende aqui na cor litúrgica correspondente.
          </div>
        `;
      }
      const rotuloQtd =
        diaInfo.qtd === 1 ? "1 celebração" : `${diaInfo.qtd} celebrações`;
      const listaItens = diaInfo.itens.join("  |  ");
      return `
        <div class="pascom-heat-detail-head">
          <span>📅 ${esc(diaInfo.dataBr)} • ${esc(diaInfo.tempoNome)}</span>
          <span>${esc(rotuloQtd)}</span>
        </div>
        <div class="pascom-heat-detail-sub">${esc(listaItens)}</div>
      `;
    }

    slot.innerHTML = `
      <article class="pascom-heat-card">
        <div class="pascom-heat-top">
          <span class="pascom-heat-kicker">Mapa de Calor Litúrgico • ${esc(dados.ano)}</span>
          <span class="pascom-heat-badge">${esc(badgeTexto)}</span>
        </div>

        <div class="pascom-heat-wrap">
          <div class="pascom-heat-days" aria-hidden="true">
            <span>D</span><span></span><span>T</span><span></span><span>Q</span><span></span><span>S</span>
          </div>
          <div class="pascom-heat-scroll">
            <div class="pascom-heat-months" style="grid-template-columns: repeat(${dados.totalColunas}, 12px);">
              ${mesesHtml.join("")}
            </div>
            <div class="pascom-heat-grid">
              ${celulasHtml}
            </div>
          </div>
        </div>

        <div class="pascom-heat-detail">
          ${montarDetalheHtml(dados.ultimoDiaAtivo)}
        </div>

        <div class="pascom-heat-legend">
          <span class="pascom-heat-leg-item"><i class="pascom-heat-dot" style="background:#2ecc71;"></i> Comum (${dados.contagemCores.verde})</span>
          <span class="pascom-heat-leg-item"><i class="pascom-heat-dot" style="background:#9b6bff;"></i> Quaresma/Adv (${dados.contagemCores.roxo})</span>
          <span class="pascom-heat-leg-item"><i class="pascom-heat-dot" style="background:#f5c542;"></i> Festas/Páscoa (${dados.contagemCores.branco})</span>
          <span class="pascom-heat-leg-item"><i class="pascom-heat-dot" style="background:#ef5350;"></i> Solen. Verm. (${dados.contagemCores.vermelho})</span>
          ${streakTexto ? `<span class="pascom-heat-leg-item">${esc(streakTexto.trim())}</span>` : ""}
        </div>
      </article>
    `;

    // Interação de toque/clique nas células ativas
    const detalheBox = slot.querySelector(".pascom-heat-detail");
    const grid = slot.querySelector(".pascom-heat-grid");
    if (grid && detalheBox) {
      grid.addEventListener("click", (ev) => {
        const btn = ev.target.closest(".pascom-heat-cell--ativo");
        if (!btn) return;
        const info = dados.diasPorIso[btn.dataset.iso];
        if (!info) return;

        const anterior = grid.querySelector(".pascom-heat-cell--selecionado");
        if (anterior) anterior.classList.remove("pascom-heat-cell--selecionado");
        btn.classList.add("pascom-heat-cell--selecionado");
        detalheBox.innerHTML = montarDetalheHtml(info);
      });
    }

    // Posiciona a rolagem horizontal automaticamente na região do último serviço
    const scrollEl = slot.querySelector(".pascom-heat-scroll");
    if (scrollEl) {
      const posicionarScroll = () => {
        if (dados.ultimaColunaAtiva >= 0) {
          const destino = Math.max(0, dados.ultimaColunaAtiva * 15 - scrollEl.clientWidth * 0.65);
          scrollEl.scrollLeft = destino;
        } else {
          scrollEl.scrollLeft = scrollEl.scrollWidth;
        }
      };
      requestAnimationFrame(posicionarScroll);
      setTimeout(posicionarScroll, 150);
    }

    return dados;
  }

  global.PascomHeat = {
    calcular: function (servicos, opcoes) {
      return global.PascomHeatCore ? global.PascomHeatCore.calcular(servicos, opcoes) : null;
    },
    renderizar
  };
})(window);
