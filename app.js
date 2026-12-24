// =========================================================
// 1. COLE AQUI O SEU LINK ATUAL DO APPS SCRIPT
// =========================================================
const API_URL = "https://script.google.com/macros/s/AKfycbzIHg5Rajn8oh2wMlLk9MMxeZPYFWn_mfp7c6-nP8FRQTwrZGyoOTqV-ttMPpsrz736/exec";

// 2. OPCIONAL: WhatsApp da coordenação só com números (DDI + DDD + número)
// Se deixar vazio "", o WhatsApp abre livre para escolher o grupo da PASCOM
const WHATSAPP_COORD = "+55 61 99243-8166";

let escalaData = [];
let filtroAtual = "todas";
let agenteAtual = localStorage.getItem("pascom_sjb_agente") || "";
let countdownTimer = null;
let apiComColunaLocal = false;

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
function mostrarToast(msg) {
  const toast = document.getElementById("toast");
  toast.textContent = msg;
  toast.classList.add("show");
  setTimeout(() => toast.classList.remove("show"), 3000);
}

function iconeFuncao(funcao) {
  const f = (funcao || "").toLowerCase();
  if (f.includes("foto")) return "📸";
  if (f.includes("transm") || f.includes("live") || f.includes("vídeo") || f.includes("video")) return "🎥";
  if (f.includes("rede") || f.includes("social") || f.includes("stor") || f.includes("postag") || f.includes("reel")) return "📱";
  if (f.includes("proje") || f.includes("slide") || f.includes("datashow")) return "💻";
  if (f.includes("som") || f.includes("áudio") || f.includes("audio")) return "🎙️";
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

function mesmoAgente(a, b) {
  return (a || "").trim().toLowerCase() === (b || "").trim().toLowerCase();
}

function formatarDataBR(dataStr) {
  if (!dataStr) return "";
  const texto = String(dataStr).trim();
  if (/^\d{1,2}\/\d{1,2}\/\d{2,4}$/.test(texto)) return texto;
  const dt = new Date(texto);
  if (!isNaN(dt.getTime())) {
    return dt.toLocaleDateString("pt-BR");
  }
  return texto;
}

// Corrige automaticamente as colunas mesmo sem atualizar o Apps Script hoje
function normalizarItem(item) {
  const data = formatarDataBR(item.data);

  if (item.local !== undefined) {
    apiComColunaLocal = true;
    return {
      ...item,
      data,
      status: String(item.status || "PENDENTE").trim().toUpperCase()
    };
  }

  const local = String(item.celebracao || "").trim();
  const celebracao = String(item.funcao || "").trim();
  const colunaF = String(item.status || "").trim();
  const upperF = colunaF.toUpperCase();
  const ehStatusAntigo = upperF === "CONFIRMADO" || upperF === "SOS" || upperF === "PENDENTE";

  const chaveLocal = `pascom_st_${item.linha}_${data}_${item.agente}`;
  const statusSalvo = localStorage.getItem(chaveLocal);

  return {
    ...item,
    data,
    local,
    celebracao,
    funcao: ehStatusAntigo ? "PASCOM" : (colunaF || "PASCOM"),
    status: ehStatusAntigo ? upperF : (statusSalvo || "PENDENTE"),
    _chaveLocal: chaveLocal
  };
}

function abrirWhatsAppSubstituicao(item) {
  const linhas = [
    "*🆘 Solicitação de Substituição — PASCOM*",
    "",
    `*Celebração:* ${item.celebracao}`,
    `*Data:* ${item.data} às ${item.horario}`,
    item.local ? `*Local:* ${item.local}` : "",
    `*Função:* ${item.funcao}`,
    `*Agente:* ${item.agente || agenteAtual}`,
    "",
    "Alguém consegue cobrir essa escala?"
  ].filter(Boolean);

  const fone = String(WHATSAPP_COORD || "").replace(/\D/g, "");
  const base = fone ? `https://wa.me/${fone}` : "https://wa.me/";
  window.open(`${base}?text=${encodeURIComponent(linhas.join("\n"))}`, "_blank", "noopener");
}

// --- 3. COMUNICAÇÃO COM A PLANILHA ---
async function carregarEscala() {
  const grid = document.getElementById("escala-grid");
  grid.innerHTML = `<div class="empty-state">Atualizando escala da PASCOM...</div>`;

  try {
    const resp = await fetch(API_URL);
    const json = await resp.json();

    if (!json.ok) throw new Error(json.error || "Erro ao ler planilha");

    apiComColunaLocal = false;
    escalaData = (json.escala || []).map(normalizarItem);
    preencherSugestoesAgentes();
    renderizarTudo();
  } catch (err) {
    grid.innerHTML = `<div class="empty-state">Não foi possível carregar a escala.<br><small>Verifique se o link do Apps Script foi colado corretamente no app.js.</small></div>`;
    console.error(err);
  }
}

async function enviarAcao(linha, acao, btnEl) {
  if (!agenteAtual) {
    abrirModal("modal-login");
    mostrarToast("Informe seu nome primeiro.");
    return;
  }

  const item = escalaData.find(i => i.linha === linha);

  // Modo seguro imediato: evita sobrescrever a coluna "funcao" na planilha atual
  if (!apiComColunaLocal && item) {
    if (acao === "confirmar") {
      item.status = "CONFIRMADO";
      if (item._chaveLocal) localStorage.setItem(item._chaveLocal, "CONFIRMADO");
      mostrarToast("✅ Presença confirmada!");
      renderizarTudo();
      return;
    }
    if (acao === "sos") {
      abrirWhatsAppSubstituicao(item);
      mostrarToast("📲 Abrindo pedido de substituição no WhatsApp...");
      return;
    }
  }

  if (btnEl) {
    btnEl.disabled = true;
    btnEl.textContent = "Salvando...";
  }

  try {
    const resp = await fetch(API_URL, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({ linha, acao, agente: agenteAtual })
    });
    const json = await resp.json();

    if (!json.ok) throw new Error(json.error || "Falha ao salvar");

    if (acao === "confirmar") mostrarToast("✅ Presença confirmada!");
    if (acao === "sos") mostrarToast("🆘 Pedido de substituição publicado!");
    if (acao === "assumir") mostrarToast("🙌 Missão assumida com sucesso!");

    await carregarEscala();
  } catch (err) {
    mostrarToast("Erro ao salvar. Tente novamente.");
    if (btnEl) btnEl.disabled = false;
    console.error(err);
  }
}

// --- 4. RENDERIZAÇÃO DAS TELAS ---
function preencherSugestoesAgentes() {
  const datalist = document.getElementById("lista-agentes");
  const nomes = [...new Set(escalaData.map(i => i.agente).filter(Boolean))].sort();
  datalist.innerHTML = nomes.map(n => `<option value="${n}"></option>`).join("");
}

function atualizarBotaoUsuario() {
  const label = document.getElementById("user-name-label");
  label.textContent = agenteAtual ? agenteAtual : "Entrar";
}

function renderizarProximaMissao() {
  const hero = document.getElementById("hero-mission");
  if (countdownTimer) clearInterval(countdownTimer);

  if (!agenteAtual) {
    hero.style.display = "none";
    return;
  }

  const agora = new Date();
  const futuras = escalaData
    .filter(item => mesmoAgente(item.agente, agenteAtual) && item.status !== "SOS")
    .map(item => ({ ...item, dt: parseDataHora(item.data, item.horario) }))
    .filter(item => item.dt && item.dt > agora)
    .sort((a, b) => a.dt - b.dt);

  if (futuras.length === 0) {
    hero.style.display = "none";
    return;
  }

  const prox = futuras[0];
  const localTxt = prox.local ? ` • 📍 ${prox.local}` : "";
  hero.style.display = "block";
  document.getElementById("hero-title").textContent = `${prox.celebracao} — ${iconeFuncao(prox.funcao)} ${prox.funcao}`;
  document.getElementById("hero-meta").textContent = `${prox.data} às ${prox.horario}${localTxt} • Status: ${prox.status}`;

  function atualizarRelogio() {
    const diff = prox.dt - new Date();
    if (diff <= 0) {
      document.getElementById("countdown-value").textContent = "É agora!";
      return;
    }
    const dias = Math.floor(diff / 86400000);
    const horas = Math.floor((diff % 86400000) / 3600000);
    const mins = Math.floor((diff % 3600000) / 60000);
    document.getElementById("countdown-value").textContent = `${dias}d ${horas}h ${mins}m`;
  }

  atualizarRelogio();
  countdownTimer = setInterval(atualizarRelogio, 30000);
}

function renderizarSOS() {
  const sec = document.getElementById("sos-section");
  const vagas = escalaData.filter(item => item.status === "SOS");

  if (vagas.length === 0) {
    sec.style.display = "none";
    sec.innerHTML = "";
    return;
  }

  sec.style.display = "block";
  sec.innerHTML = vagas.map(item => `
    <div class="sos-banner">
      <div>
        <span class="sos-badge">🆘 VAGA ABERTA • SOS ESCALA</span>
        <div style="font-weight: 700; font-size: 1rem;">${item.celebracao} (${item.data} às ${item.horario})</div>
        <div style="font-size: 0.85rem; color: var(--text-secondary);">
          ${iconeFuncao(item.funcao)} ${item.funcao}${item.local ? ` • 📍 ${item.local}` : ""} • Era de: ${item.agente || "—"}
        </div>
      </div>
      <button class="btn btn-assume" onclick="enviarAcao(${item.linha}, 'assumir', this)">
        🙋‍♂️ Eu assumo!
      </button>
    </div>
  `).join("");
}

function renderizarCards() {
  const grid = document.getElementById("escala-grid");
  let lista = escalaData;

  if (filtroAtual === "minhas") {
    if (!agenteAtual) {
      grid.innerHTML = `<div class="empty-state">Clique em <strong>Entrar</strong> no topo para ver apenas as suas escalas.</div>`;
      return;
    }
    lista = lista.filter(i => mesmoAgente(i.agente, agenteAtual));
  } else if (filtroAtual === "sos") {
    lista = lista.filter(i => i.status === "SOS");
  }

  if (lista.length === 0) {
    grid.innerHTML = `<div class="empty-state">Nenhuma escala encontrada neste filtro.</div>`;
    return;
  }

  grid.innerHTML = lista.map(item => {
    const ehMinha = agenteAtual && mesmoAgente(item.agente, agenteAtual);
    let botoes = "";

    if (item.status === "SOS") {
      botoes = `<button class="btn btn-assume" onclick="enviarAcao(${item.linha}, 'assumir', this)">🙋‍♂️ Assumir missão</button>`;
    } else if (ehMinha) {
      if (item.status !== "CONFIRMADO") {
        botoes += `<button class="btn btn-primary" onclick="enviarAcao(${item.linha}, 'confirmar', this)">✅ Confirmar</button>`;
      }
      botoes += `<button class="btn btn-sos" onclick="enviarAcao(${item.linha}, 'sos', this)">🆘 Substituição</button>`;
    }

    return `
      <article class="card ${ehMinha ? "is-mine" : ""}">
        <div>
          <div class="card-top">
            <span class="date-chip">📅 ${item.data} • ${item.horario}</span>
            <span class="status-badge status-${item.status}">${item.status}</span>
          </div>
          <h3 class="card-title" style="margin-top: 0.65rem;">${item.celebracao}</h3>
          ${item.local ? `<div style="font-size: 0.84rem; color: var(--text-secondary); margin-bottom: 0.35rem;">📍 ${item.local}</div>` : ""}
          <div class="card-funcao">${iconeFuncao(item.funcao)} ${item.funcao}</div>
        </div>

        <div class="card-agente">
          <strong>Agente:</strong> ${item.agente || "A definir"}
        </div>

        ${botoes ? `<div class="card-actions">${botoes}</div>` : ""}
      </article>
    `;
  }).join("");
}

function renderizarTudo() {
  atualizarBotaoUsuario();
  renderizarProximaMissao();
  renderizarSOS();
  renderizarCards();
}

// --- 5. PASSAPORTE DO AGENTE ---
function abrirPassaporte() {
  const minhas = escalaData.filter(i => mesmoAgente(i.agente, agenteAtual));
  const confirmadas = minhas.filter(i => i.status === "CONFIRMADO").length;

  const contagem = {};
  minhas.forEach(i => {
    if (i.funcao && i.funcao !== "PASCOM") contagem[i.funcao] = (contagem[i.funcao] || 0) + 1;
  });
  const principal = Object.entries(contagem).sort((a, b) => b[1] - a[1])[0];

  let selo = "🌱 Agente em Missão";
  if (confirmadas >= 8) selo = "⭐ Pilar da PASCOM";
  else if (confirmadas >= 3) selo = "🔥 Comunicador Ativo";

  document.getElementById("passport-name").textContent = agenteAtual;
  document.getElementById("passport-funcao").textContent = `Função principal: ${principal ? principal[0] : "—"}`;
  document.getElementById("passport-rank").textContent = selo;
  document.getElementById("stat-total").textContent = minhas.length;
  document.getElementById("stat-confirmadas").textContent = confirmadas;

  abrirModal("modal-passaporte");
}

// --- 6. GERADOR DE ARTE DA ESCALA (PNG PARA WHATSAPP) ---
function gerarArteWhatsApp() {
  const canvas = document.getElementById("art-canvas");
  const ctx = canvas.getContext("2d");

  const itens = escalaData.slice(0, 10);
  const W = 1080;
  const H = Math.max(1150, 380 + itens.length * 98);
  canvas.width = W;
  canvas.height = H;

  const accent = getComputedStyle(document.documentElement).getPropertyValue("--accent").trim() || "#10b981";

  ctx.fillStyle = "#090d16";
  ctx.fillRect(0, 0, W, H);

  ctx.fillStyle = accent;
  ctx.fillRect(0, 0, W, 18);

  ctx.fillStyle = accent;
  ctx.font = "bold 28px Inter, sans-serif";
  ctx.fillText("PASCOM • PARÓQUIA SÃO JOÃO BATISTA", 70, 95);

  ctx.fillStyle = "#f8fafc";
  ctx.font = "800 54px Inter, sans-serif";
  ctx.fillText("ESCALA DE SERVIÇO", 70, 165);

  ctx.fillStyle = "#94a3b8";
  ctx.font = "500 26px Inter, sans-serif";
  ctx.fillText(document.getElementById("liturgia-label").textContent, 70, 210);

  let y = 275;
  itens.forEach(item => {
    ctx.fillStyle = "#121826";
    ctx.fillRect(60, y, W - 120, 82);

    ctx.fillStyle = accent;
    ctx.fillRect(60, y, 8, 82);

    ctx.fillStyle = "#f8fafc";
    ctx.font = "bold 26px Inter, sans-serif";
    const localStr = item.local ? ` (${item.local})` : "";
    ctx.fillText(`${item.data} • ${item.horario} — ${item.celebracao}${localStr}`, 90, y + 34);

    ctx.fillStyle = "#cbd5e1";
    ctx.font = "500 23px Inter, sans-serif";
    const statusTxt = item.status === "SOS" ? "🆘 VAGA ABERTA" : item.agente;
    ctx.fillText(`${item.funcao}: ${statusTxt}`, 90, y + 66);

    y += 98;
  });

  ctx.fillStyle = "#64748b";
  ctx.font = "500 22px Inter, sans-serif";
  ctx.fillText("Portal Exclusivo PASCOM SJB • Servir com alegria na comunicação", 70, H - 45);

  const dataUrl = canvas.toDataURL("image/png");
  document.getElementById("art-preview").src = dataUrl;
  abrirModal("modal-arte");
}

// --- 7. MODAIS E EVENTOS ---
function abrirModal(id) {
  document.getElementById(id).classList.add("open");
}

function fecharModal(id) {
  document.getElementById(id).classList.remove("open");
}

document.querySelectorAll("[data-close]").forEach(btn => {
  btn.addEventListener("click", () => fecharModal(btn.dataset.close));
});

document.getElementById("btn-user").addEventListener("click", () => {
  if (agenteAtual) abrirPassaporte();
  else abrirModal("modal-login");
});

document.getElementById("btn-salvar-agente").addEventListener("click", () => {
  const nome = document.getElementById("input-agente").value.trim();
  if (!nome) {
    mostrarToast("Digite seu nome para continuar.");
    return;
  }
  agenteAtual = nome;
  localStorage.setItem("pascom_sjb_agente", nome);
  fecharModal("modal-login");
  renderizarTudo();
  mostrarToast(`Bem-vindo(a), ${nome}!`);
});

document.getElementById("btn-trocar-agente").addEventListener("click", () => {
  fecharModal("modal-passaporte");
  document.getElementById("input-agente").value = agenteAtual;
  abrirModal("modal-login");
});

document.querySelectorAll(".tab-btn").forEach(btn => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".tab-btn").forEach(b => b.classList.remove("active"));
    btn.classList.add("active");
    filtroAtual = btn.dataset.filter;
    renderizarCards();
  });
});

document.getElementById("btn-refresh").addEventListener("click", carregarEscala);
document.getElementById("btn-arte").addEventListener("click", gerarArteWhatsApp);

document.getElementById("btn-baixar-arte").addEventListener("click", () => {
  const link = document.createElement("a");
  link.download = "escala-pascom-sjb.png";
  link.href = document.getElementById("art-preview").src;
  link.click();
});

// Inicialização
aplicarTemaLiturgico();
atualizarBotaoUsuario();
carregarEscala();
