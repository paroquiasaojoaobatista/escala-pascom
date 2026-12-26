// =========================================================
// COLE AQUI O SEU LINK "/exec" ATUAL DO APPS SCRIPT
// =========================================================
const API_URL = "https://script.google.com/macros/s/AKfycbxKQGAySTWnlJwSCoDiEa63POQYsVl-RryLNFnX2JA7WI7GZOs8N8KduDbWckoHgAph/exec";

// Tempo (em horas) após o início da celebração para ela sair da tela
const HORAS_POS_CELEBRACAO = 2;

// Intervalo da atualização automática silenciosa (30 segundos)
const INTERVALO_ATUALIZACAO_MS = 30000;

let escalaData = [];
let agentesOficiais = [];
let filtroAtual = "todas";
let filtroFuncaoAtual = "todas";
let agentePin = localStorage.getItem("pascom_sjb_pin") || "";
let agenteAtual = agentePin ? (localStorage.getItem("pascom_sjb_agente") || "") : "";
let countdownTimer = null;
let autoRefreshTimer = null;
let apiComColunaLocal = false;
let carregandoEscala = false;
let enviandoAcao = false;
let ultimoHashEscala = "";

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
  setTimeout(() => toast.classList.remove("show"), 3200);
}

function limparSessaoLocal() {
  agenteAtual = "";
  agentePin = "";
  localStorage.removeItem("pascom_sjb_agente");
  localStorage.removeItem("pascom_sjb_pin");
}

function formatarNomeFuncao(texto) {
  const limpo = String(texto || "").trim();
  if (!limpo) return "";
  const lower = limpo
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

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
  const f = (funcao || "").toLowerCase();
  if (f.includes("foto")) return "📸";
  if (f.includes("transm") || f.includes("live") || f.includes("vídeo") || f.includes("video")) return "🎥";
  if (f.includes("reel")) return "🎬";
  if (f.includes("stor")) return "📱";
  if (f.includes("postag") || f.includes("rede") || f.includes("social")) return "📝";
  if (f.includes("proje") || f.includes("slide") || f.includes("datashow")) return "💻";
  if (f.includes("som") || f.includes("áudio") || f.includes("audio")) return "🎙️";
  return "✨";
}

function renderizarChipFuncao(funcao) {
  return `
    <div class="card-funcao" style="display:flex; flex-wrap:wrap; gap:0.4rem; margin-top:0.35rem;">
      <span style="display:inline-flex; align-items:center; gap:0.3rem; padding:0.22rem 0.6rem; border-radius:999px; font-size:0.78rem; font-weight:600; background:rgba(255,255,255,0.06); border:1px solid rgba(255,255,255,0.12); color:var(--text-primary, #f8fafc);">
        ${iconeFuncao(funcao)} ${funcao}
      </span>
    </div>
  `;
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
  const limite = temHora
    ? new Date(dt.getTime() + HORAS_POS_CELEBRACAO * 3600000)
    : dt;
  return limite > new Date();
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

function normalizarItem(item) {
  const data = formatarDataBR(item.data);

  if (item.local !== undefined) {
    apiComColunaLocal = true;
    return {
      ...item,
      data,
      funcao: String(item.funcao || "").trim() || "PASCOM",
      status: String(item.status || "PENDENTE").trim().toUpperCase()
    };
  }

  const local = String(item.celebracao || "").trim();
  const celebracao = String(item.funcao || "").trim();
  const colunaF = String(item.status || "").trim();
  const upperF = colunaF.toUpperCase();
  const ehStatusAntigo = upperF === "CONFIRMADO" || upperF === "SOS" || upperF === "PENDENTE";

  return {
    ...item,
    data,
    local,
    celebracao,
    funcao: ehStatusAntigo ? "PASCOM" : (colunaF || "PASCOM"),
    status: ehStatusAntigo ? upperF : "PENDENTE"
  };
}

function expandirItensPorFuncao(lista) {
  const resultado = [];
  lista.forEach(raw => {
    const item = normalizarItem(raw);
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

function gerarHashEscala(lista) {
  return JSON.stringify(
    lista.map(i => [
      i.linha,
      i.uid,
      i.data,
      i.horario,
      i.local,
      i.celebracao,
      i.agente,
      i.funcao,
      i.status,
      ehFuturaOuAtiva(i)
    ])
  );
}

function truncarTextoCanvas(ctx, texto, maxLargura) {
  if (ctx.measureText(texto).width <= maxLargura) return texto;
  let cortado = texto;
  while (cortado.length > 0 && ctx.measureText(`${cortado}...`).width > maxLargura) {
    cortado = cortado.slice(0, -1);
  }
  return `${cortado.trim()}...`;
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
    grid.innerHTML = `<div class="empty-state">Atualizando escala da PASCOM...</div>`;
  }
  if (!silencioso && btnRefresh) {
    btnRefresh.disabled = true;
    btnRefresh.textContent = "↻ Atualizando...";
  }

  try {
    const sep = API_URL.includes("?") ? "&" : "?";
    const resp = await fetch(`${API_URL}${sep}t=${Date.now()}`, { cache: "no-store" });
    const json = await resp.json();

    if (!json.ok) throw new Error(json.error || "Erro ao ler planilha");

    apiComColunaLocal = false;
    agentesOficiais = Array.isArray(json.agentes) ? json.agentes : [];
    const novaLista = expandirItensPorFuncao(json.escala || []);
    const novoHash = gerarHashEscala(novaLista);
    const houveMudanca = novoHash !== ultimoHashEscala;

    escalaData = novaLista;

    if (houveMudanca || forcarRender || !silencioso) {
      ultimoHashEscala = novoHash;
      preencherSugestoesAgentes();
      renderizarTudo();
    }
  } catch (err) {
    if (!silencioso) {
      if (escalaData.length === 0) {
        grid.innerHTML = `<div class="empty-state">Não foi possível carregar a escala.<br><small>Verifique se o link do Apps Script foi colado corretamente no app.js.</small></div>`;
      } else {
        mostrarToast("Não foi possível atualizar agora. Tentando novamente em breve.");
      }
    }
    console.error(err);
  } finally {
    carregandoEscala = false;
    if (!silencioso && btnRefresh) {
      btnRefresh.disabled = false;
      btnRefresh.textContent = "↻ Atualizar";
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
    if (document.visibilityState === "visible") {
      sincronizarEmSegundoPlano();
    }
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

  if (!nome) {
    mostrarToast("Digite seu nome para continuar.");
    return;
  }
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
    localStorage.setItem("pascom_sjb_agente", agenteAtual);
    localStorage.setItem("pascom_sjb_pin", agentePin);

    if (inputPin) inputPin.value = "";
    fecharModal("modal-login");
    renderizarTudo();
    mostrarToast(`Bem-vindo(a), ${agenteAtual}!`);
  } catch (err) {
    mostrarToast("Erro ao validar PIN. Tente novamente.");
    console.error(err);
  } finally {
    btnSalvar.disabled = false;
    btnSalvar.textContent = textoOriginal;
  }
}

async function enviarAcao(uid, acao, btnEl) {
  if (!agenteAtual || !agentePin) {
    abrirModal("modal-login");
    mostrarToast("Entre com seu nome e PIN primeiro.");
    return;
  }

  if (!apiComColunaLocal) {
    mostrarToast("⚠️ Publique a nova versão do Apps Script e atualize o link API_URL.");
    return;
  }

  const item = escalaData.find(i => i.uid === uid);
  if (!item) {
    mostrarToast("Escala desatualizada. Atualizando...");
    await carregarEscala({ forcarRender: true });
    return;
  }

  if (acao === "sos") {
    const confirmou = window.confirm(
      `Deseja abrir pedido de substituição (SOS) para ${item.funcao} em ${item.celebracao} (${item.data} às ${item.horario})?`
    );
    if (!confirmou) return;
  }

  const textoOriginal = btnEl ? btnEl.innerHTML : "";
  if (btnEl) {
    btnEl.disabled = true;
    btnEl.textContent = "Salvando...";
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

    if (acao === "confirmar") mostrarToast(`✅ ${item.funcao} confirmada!`);
    if (acao === "sos") mostrarToast(`🆘 Vaga de ${item.funcao} aberta em SOS!`);
    if (acao === "assumir") mostrarToast(`🙌 Você assumiu ${item.funcao}!`);

    await carregarEscala({ silencioso: true, forcarRender: true });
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
  const nomes = [
    ...new Set([
      ...agentesOficiais,
      ...escalaData.map(i => i.agente)
    ].filter(Boolean))
  ].sort((a, b) => a.localeCompare(b, "pt-BR"));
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
    .sort((a, b) => a.dt - b.dt || a.linha - b.linha || (a.subIndice || 0) - (b.subIndice || 0));

  if (futuras.length === 0) {
    hero.style.display = "none";
    return;
  }

  const prox = futuras[0];
  const funcoesMesmaMissa = [
    ...new Set(
      futuras
        .filter(i => i.data === prox.data && i.horario === prox.horario && i.celebracao === prox.celebracao)
        .map(i => `${iconeFuncao(i.funcao)} ${i.funcao}`)
    )
  ].join(" • ");

  const localTxt = prox.local ? ` • 📍 ${prox.local}` : "";
  hero.style.display = "block";
  document.getElementById("hero-title").textContent = `${prox.celebracao} — ${funcoesMesmaMissa}`;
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
  const vagas = obterEscalaAtiva().filter(item => item.status === "SOS");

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
      <button class="btn btn-assume" onclick="enviarAcao('${item.uid}', 'assumir', this)">
        🙋‍♂️ Eu assumo!
      </button>
    </div>
  `).join("");
}

function renderizarFiltroFuncoes() {
  const grid = document.getElementById("escala-grid");
  let bar = document.getElementById("funcao-filter-bar");

  if (!bar) {
    bar = document.createElement("div");
    bar.id = "funcao-filter-bar";
    bar.style.cssText = "display:flex; flex-wrap:wrap; gap:0.45rem; margin:-0.35rem 0 1.1rem; align-items:center;";
    grid.parentNode.insertBefore(bar, grid);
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

  const opcoes = ["todas", ...funcoes];
  bar.style.display = "flex";
  bar.innerHTML = opcoes.map(f => {
    const ativo = filtroFuncaoAtual === f;
    const label = f === "todas" ? "✨ Todas as funções" : `${iconeFuncao(f)} ${f}`;
    const estilo = ativo
      ? "background:var(--accent, #eab308); color:#090d16; border:1px solid var(--accent, #eab308); font-weight:700;"
      : "background:rgba(255,255,255,0.04); color:var(--text-secondary, #94a3b8); border:1px solid rgba(255,255,255,0.1); font-weight:600;";

    return `
      <button
        type="button"
        data-funcao-filter="${f}"
        style="cursor:pointer; padding:0.35rem 0.75rem; border-radius:999px; font-size:0.8rem; transition:all 0.15s ease; ${estilo}"
      >
        ${label}
      </button>
    `;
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
  let lista = obterEscalaAtiva();

  if (filtroAtual === "minhas") {
    if (!agenteAtual) {
      grid.innerHTML = `<div class="empty-state">Clique em <strong>Entrar</strong> no topo para ver apenas as suas escalas.</div>`;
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
    grid.innerHTML = `<div class="empty-state">Nenhuma escala futura encontrada neste filtro.</div>`;
    return;
  }

  grid.innerHTML = lista.map(item => {
    const ehMinha = agenteAtual && mesmoAgente(item.agente, agenteAtual);
    let botoes = "";

    if (item.status === "SOS") {
      botoes = `<button class="btn btn-assume" onclick="enviarAcao('${item.uid}', 'assumir', this)">🙋‍♂️ Assumir missão</button>`;
    } else if (ehMinha) {
      if (item.status !== "CONFIRMADO") {
        botoes += `<button class="btn btn-primary" onclick="enviarAcao('${item.uid}', 'confirmar', this)">✅ Confirmar</button>`;
      }
      botoes += `<button class="btn btn-sos" onclick="enviarAcao('${item.uid}', 'sos', this)">🆘 Substituição</button>`;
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
          ${renderizarChipFuncao(item.funcao)}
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
  renderizarFiltroFuncoes();
  renderizarCards();
}

// --- 5. PASSAPORTE DO AGENTE (CONTA TODO O HISTÓRICO) ---
function abrirPassaporte() {
  const minhas = escalaData.filter(i => mesmoAgente(i.agente, agenteAtual));
  const confirmadas = minhas.filter(i => i.status === "CONFIRMADO").length;

  const contagem = {};
  minhas.forEach(i => {
    if (i.funcao && i.funcao !== "PASCOM") {
      contagem[i.funcao] = (contagem[i.funcao] || 0) + 1;
    }
  });
  const principal = Object.entries(contagem).sort((a, b) => b[1] - a[1])[0];

  let selo = "🌱 Agente em Missão";
  if (confirmadas >= 8) selo = "⭐ Pilar da PASCOM";
  else if (confirmadas >= 3) selo = "🔥 Comunicador Ativo";

  document.getElementById("passport-name").textContent = agenteAtual;
  document.getElementById("passport-funcao").textContent = `Função principal: ${principal ? `${iconeFuncao(principal[0])} ${principal[0]}` : "—"}`;
  document.getElementById("passport-rank").textContent = selo;
  document.getElementById("stat-total").textContent = minhas.length;
  document.getElementById("stat-confirmadas").textContent = confirmadas;

  abrirModal("modal-passaporte");
}

// --- 6. GERADOR DE ARTE DA ESCALA (PNG PARA WHATSAPP) ---
function gerarArteWhatsApp() {
  const itens = obterEscalaAtiva().slice(0, 12);
  if (itens.length === 0) {
    mostrarToast("Não há escalas futuras para gerar a arte.");
    return;
  }

  const canvas = document.getElementById("art-canvas");
  const ctx = canvas.getContext("2d");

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
    ctx.font = "bold 25px Inter, sans-serif";
    const localStr = item.local ? ` (${item.local})` : "";
    const tituloLinha = truncarTextoCanvas(
      ctx,
      `${item.data} • ${item.horario} — ${item.celebracao}${localStr}`,
      W - 180
    );
    ctx.fillText(tituloLinha, 90, y + 34);

    ctx.fillStyle = "#cbd5e1";
    ctx.font = "500 22px Inter, sans-serif";
    const statusTxt = item.status === "SOS" ? "🆘 VAGA ABERTA" : item.agente;
    const subLinha = truncarTextoCanvas(ctx, `${item.funcao}: ${statusTxt}`, W - 180);
    ctx.fillText(subLinha, 90, y + 66);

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
  if (agenteAtual && agentePin) abrirPassaporte();
  else abrirModal("modal-login");
});

document.getElementById("btn-salvar-agente").addEventListener("click", realizarLogin);

const inputPinEl = document.getElementById("input-pin");
if (inputPinEl) {
  inputPinEl.addEventListener("keydown", (e) => {
    if (e.key === "Enter") realizarLogin();
  });
}

document.getElementById("btn-trocar-agente").addEventListener("click", () => {
  fecharModal("modal-passaporte");
  document.getElementById("input-agente").value = agenteAtual;
  if (inputPinEl) inputPinEl.value = "";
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

document.getElementById("btn-refresh").addEventListener("click", () => carregarEscala({ forcarRender: true }));
document.getElementById("btn-arte").addEventListener("click", gerarArteWhatsApp);

document.getElementById("btn-baixar-arte").addEventListener("click", () => {
  const link = document.createElement("a");
  link.download = "escala-pascom-sjb.png";
  link.href = document.getElementById("art-preview").src;
  link.click();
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
  if (ativo) {
    btn.textContent = "🔔 Alertas ativos";
    btn.style.opacity = "0.75";
  } else {
    btn.textContent = "🔔 Ativar alertas";
    btn.style.opacity = "1";
  }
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

    OneSignal.User.PushSubscription.addEventListener("change", (ev) => {
      atualizarBotaoNotificacao(ev.current.optedIn);
    });
  });
}

const btnNotif = document.getElementById("btn-notificacoes");
if (btnNotif) {
  btnNotif.addEventListener("click", () => {
    const ehIOS = /iPad|iPhone|iPod/.test(navigator.userAgent);
    const ehStandalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      window.navigator.standalone === true;

    if (ehIOS && !ehStandalone) {
      mostrarToast("No iPhone, adicione o site à Tela de Início e abra pelo ícone para ativar alertas.");
      return;
    }

    if ("Notification" in window && Notification.permission === "denied") {
      mostrarToast("Notificações bloqueadas neste aparelho. Libere nas configurações do navegador.");
      return;
    }

    if (!window.OneSignalDeferred) {
      mostrarToast("Serviço de alertas carregando. Tente novamente em alguns segundos.");
      return;
    }

    window.OneSignalDeferred.push(async function (OneSignal) {
      if (OneSignal.User.PushSubscription.optedIn) {
        atualizarBotaoNotificacao(true);
        mostrarToast("🔔 Os alertas de SOS já estão ativos neste aparelho!");
        return;
      }

      await OneSignal.Notifications.requestPermission();
      if (OneSignal.Notifications.permission) {
        await OneSignal.User.PushSubscription.optIn();
        atualizarBotaoNotificacao(true);
        mostrarToast("🔔 Alertas de SOS ativados neste celular!");
      }
    });
  });
}

inicializarOneSignal();
