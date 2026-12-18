"use strict";

/* Balcão de Vendas — aplicação de testes da PRIMAVERA Vendas API. JavaScript puro, sem dependências. */

// ---------- Utilitários ----------
const $ = (sel, raiz = document) => raiz.querySelector(sel);
const $$ = (sel, raiz = document) => [...raiz.querySelectorAll(sel)];

const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

const fmtNum = new Intl.NumberFormat("pt-PT", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const num = (v) => (v === null || v === undefined || v === "" ? "" : fmtNum.format(Number(v)));
const data = (v) => (v ? String(v).substring(0, 10).split("-").reverse().join("/") : "");
const hoje = () => new Date().toISOString().substring(0, 10);
const inicioMes = () => hoje().substring(0, 8) + "01";

function toast(msg) {
  const t = $("#toast");
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toast._t);
  toast._t = setTimeout(() => (t.hidden = true), 3500);
}

function dadosForm(form) {
  const o = {};
  for (const el of form.elements) {
    if (!el.name) continue;
    if (el.type === "checkbox") o[el.name] = el.checked;
    else if (el.value.trim() !== "") o[el.name] = el.value.trim();
  }
  return o;
}

function mensagem(tipo, texto, detalhe) {
  return `<div class="mensagem ${tipo}">${esc(texto)}${detalhe ? `<small>${esc(detalhe)}</small>` : ""}</div>`;
}

function mostrarErro(alvo, e) {
  const ref = e.referencia ? `Referência no registo da API: ${e.referencia}` : e.codigo ? `Código: ${e.codigo}` : "";
  $(alvo).innerHTML = mensagem("erro", e.message, ref);
}

async function ocupado(botao, fn) {
  const texto = botao.textContent;
  botao.disabled = true;
  botao.textContent = "A processar…";
  try { return await fn(); }
  finally { botao.disabled = false; botao.textContent = texto; }
}

// ---------- Configuração e chamadas à API ----------
const cfg = {
  get url() { return (localStorage.getItem("pva.url") || "").replace(/\/+$/, ""); },
  set url(v) { localStorage.setItem("pva.url", v.replace(/\/+$/, "")); },
  get chave() { return sessionStorage.getItem("pva.chave") || localStorage.getItem("pva.chave") || ""; },
  guardarChave(v, lembrar) {
    sessionStorage.setItem("pva.chave", v);
    if (lembrar) localStorage.setItem("pva.chave", v); else localStorage.removeItem("pva.chave");
  },
  esquecerChave() { sessionStorage.removeItem("pva.chave"); localStorage.removeItem("pva.chave"); },
};

class ErroApi extends Error {
  constructor(message, estado, codigo, referencia) {
    super(message);
    this.estado = estado; this.codigo = codigo; this.referencia = referencia;
  }
}

async function api(caminho, { metodo = "GET", corpo, query, binario = false } = {}) {
  if (!cfg.url || !cfg.chave) throw new ErroApi("Configure primeiro o endereço e a chave em «Ligação».", 0);

  const url = new URL(cfg.url + caminho);
  if (query) for (const [k, v] of Object.entries(query)) if (v !== undefined && v !== null && v !== "") url.searchParams.set(k, v);

  let resp;
  try {
    resp = await fetch(url, {
      method: metodo,
      headers: { "X-Api-Key": cfg.chave, ...(corpo !== undefined ? { "Content-Type": "application/json" } : {}) },
      body: corpo !== undefined ? JSON.stringify(corpo) : undefined,
    });
  } catch {
    throw new ErroApi(
      "Não foi possível contactar a API. Verifique se está a correr, se o endereço está certo e se este site está em Api.OrigensPermitidas (CORS). " +
      "No Chrome, permita o acesso à rede local quando for pedido.", 0);
  }

  if (binario && resp.ok) return resp;
  const texto = await resp.text();
  let json = null;
  try { json = texto ? JSON.parse(texto) : null; } catch { /* resposta não JSON */ }

  if (!resp.ok) {
    let msg = json?.mensagem || json?.message || `Erro HTTP ${resp.status}`;
    if (resp.status === 429) msg += resp.headers.get("Retry-After") ? ` (aguarde ${resp.headers.get("Retry-After")} s)` : "";
    throw new ErroApi(msg, resp.status, json?.codigo, json?.referencia);
  }
  return json;
}

// ---------- Clientes de teste (fixos) ----------
// Clientes de teste do FAPI que a consola permite escolher. Só se pode selecionar um destes.
const CLIENTES_TESTE = [
  { codigo: "C1", nome: "CLIENTE 1" },
  { codigo: "C2", nome: "CLIENTE 2" },
  { codigo: "C4", nome: "CLIENTE 4" },
  { codigo: "C5", nome: "CLIENTE 5" },
  { codigo: "C00001", nome: "CLIENTE TESTE API, LDA" },
];

function preencherClientes() {
  const opcoes = CLIENTES_TESTE.map((c) => `<option value="${esc(c.codigo)}">${esc(c.codigo)} - ${esc(c.nome)}</option>`).join("");
  for (const sel of $$("select[data-clientes]"))
    sel.innerHTML = (sel.hasAttribute("data-todos") ? '<option value="">(todos)</option>' : "") + opcoes;
  // Só na criação de documentos: permite indicar um cliente novo, criado no ERP antes do documento.
  $('#formCriar [name="entidade"]').insertAdjacentHTML("beforeend", '<option value="__novo__">+ Novo cliente…</option>');
}

function mostrarNovoCliente(novo) {
  $("#novoCliente").hidden = !novo;
  $('[data-nc="nome"]').required = novo;
}

// Condição e modo de pagamento: vêm da ficha do cliente no PRIMAVERA (só leitura, não são enviados).
// Se o cliente não os tiver, ou for um cliente novo, a API usa os valores por omissão.
async function atualizarPagamento() {
  const codigo = $('#formCriar [name="entidade"]').value;
  const cond = $("#condPagInfo"), modo = $("#modoPagInfo"), info = $("#pagamentoInfo");
  cond.value = modo.value = info.textContent = "";
  if (!codigo || !cfg.url || !cfg.chave) return;
  try {
    const p = codigo === "__novo__"
      ? { ...(await api("/api/clientes/pagamento-omissao")), porOmissao: true }
      : (await api(`/api/clientes/${encodeURIComponent(codigo)}`)).pagamento;
    if ($('#formCriar [name="entidade"]').value !== codigo) return; // entretanto escolheu outro cliente
    cond.value = [p.condPag, p.condPagDescricao].filter(Boolean).join(" - ");
    modo.value = [p.modoPag, p.modoPagDescricao].filter(Boolean).join(" - ");
    info.textContent = p.porOmissao ? "valores por omissão (o cliente não os tem)" : "";
    info.style.color = p.porOmissao ? "var(--aviso)" : "";
  } catch (err) {
    info.textContent = err.message;
    info.style.color = "var(--erro)";
  }
}

$('#formCriar [name="entidade"]').addEventListener("change", (e) => {
  mostrarNovoCliente(e.target.value === "__novo__");
  atualizarPagamento();
});

// Fechar: limpa os campos e volta ao primeiro cliente da lista.
$("#btnFecharNovoCliente").addEventListener("click", () => {
  for (const i of $$("[data-nc]")) i.value = "";
  const sel = $('#formCriar [name="entidade"]');
  sel.selectedIndex = 0;
  mostrarNovoCliente(false);
  atualizarPagamento();
  sel.focus();
});

// ---------- Listas de escolha (artigos do ERP) ----------
// Os códigos e nomes vêm do PRIMAVERA: o utilizador escreve parte do código, nome ou NIF e escolhe da lista.
const cache = { clientes: new Map(), artigos: new Map() };

function ligarPesquisa(input) {
  const tipo = input.dataset.pesquisa;
  const lista = $("#dlArtigos");
  const legenda = input.parentElement.querySelector("[data-escolhido]");
  let temporizador, ultimo = null;

  const mostrarEscolhido = () => {
    const r = cache[tipo].get(input.value.trim().toUpperCase());
    if (legenda) legenda.textContent = r ? (r.nome || r.descricao) : "";
    input.dispatchEvent(new CustomEvent("escolhido", { detail: r || null }));
  };

  input.addEventListener("input", () => {
    mostrarEscolhido();
    clearTimeout(temporizador);
    const texto = input.value.trim();
    if (texto.length < 1 || texto === ultimo) return;
    temporizador = setTimeout(async () => {
      ultimo = texto;
      try {
        const itens = await api(`/api/${tipo}`, { query: { pesquisa: texto, top: 20 } });
        lista.innerHTML = itens.map((i) => {
          const codigo = i.cliente ?? i.artigo;
          cache[tipo].set(String(codigo).toUpperCase(), i);
          const rotulo = tipo === "clientes"
            ? `${i.nome}${i.numContribuinte ? " · NIF " + i.numContribuinte : ""}`
            : `${i.descricao}${i.preco ? " · " + num(i.preco) + " " + i.moeda : ""}`;
          return `<option value="${esc(codigo)}">${esc(rotulo)}</option>`;
        }).join("");
        mostrarEscolhido();
        if (texto === input.value.trim())
          input.dispatchEvent(new CustomEvent("pesquisado", { detail: cache[tipo].get(texto.toUpperCase()) || null }));
      } catch { /* sem ligação: a lista fica vazia */ }
    }, 250);
  });
  input.addEventListener("change", mostrarEscolhido);
}

// ---------- Navegação ----------
function irPara(vista) {
  $$(".menu button").forEach((b) => b.classList.toggle("ativo", b.dataset.vista === vista));
  $$(".vista").forEach((s) => s.classList.toggle("ativa", s.id === "vista-" + vista));
  history.replaceState(null, "", "#" + vista);
}
$("#menu").addEventListener("click", (e) => { if (e.target.dataset.vista) irPara(e.target.dataset.vista); });

// ---------- Ligação ----------
function estadoLigacao(tipo, texto) {
  const el = $("#estadoLigacao");
  el.className = "estado " + tipo;
  el.textContent = texto;
}

async function testarLigacao() {
  const r = await api("/api/estado");
  estadoLigacao("ligado", `${r.empresa.codigo} · ${r.sistema ?? ""}`);
  carregarTiposDocumento();
  atualizarPagamento();
  return r;
}

// Tipos de documento de venda do ERP (FA, FR, NC...), agrupados por categoria, em todas as comboboxes "Tipo".
async function carregarTiposDocumento() {
  let tipos;
  try { tipos = await api("/api/documentos-venda/tipos"); }
  catch { return; } // sem permissão ou sem ligação: mantém a opção atual
  // Igual ao editor de vendas do PRIMAVERA: documentos ativos, por ordem alfabética, sem agrupamento.
  const html = tipos.map((t) => `<option value="${esc(t.documento)}">${esc(t.documento)} - ${esc(t.descricao)}</option>`).join("");
  for (const sel of $$("select[data-tipos]")) {
    const atual = sel.value || "FA";
    sel.innerHTML = html;
    sel.value = tipos.some((t) => t.documento === atual) ? atual : (tipos.some((t) => t.documento === "FA") ? "FA" : tipos[0]?.documento ?? "");
  }
  for (const f of ["#formCriar", "#formDoc", "#formImportar"]) atualizarSerie($(f));
}

// Série predefinida no PRIMAVERA para o tipo e a data.
// Na criação é só informativa e não é enviada: a API usa sempre a série predefinida do ERP.
// Na consulta e importação serve de valor inicial (pode consultar documentos de outras séries).
async function atualizarSerie(form) {
  const tipo = $('[name="tipoDoc"]', form).value;
  const dataDoc = $('[name="dataDoc"]', form)?.value;
  const campo = form.id === "formCriar" ? $("#serieCriar") : $('[name="serie"]', form);
  const info = form.id === "formCriar" ? $("#serieCriarInfo") : null;
  if (!tipo) return;
  try {
    const r = await api(`/api/documentos-venda/tipos/${encodeURIComponent(tipo)}/serie-predefinida`, { query: { data: dataDoc } });
    campo.value = r.serie;
    if (info) {
      info.textContent = r.aviso || (r.descricao && r.descricao !== r.serie ? r.descricao : "");
      info.style.color = r.aviso ? "var(--erro)" : "";
    }
  } catch (err) {
    if (form.id === "formCriar") {
      campo.value = "";
      info.textContent = err.message;
      info.style.color = "var(--erro)";
    }
  }
}

for (const f of ["#formCriar", "#formDoc", "#formImportar"]) {
  const form = $(f);
  $('[name="tipoDoc"]', form).addEventListener("change", () => atualizarSerie(form));
  $('[name="dataDoc"]', form)?.addEventListener("change", () => atualizarSerie(form));
}

$("#formLigacao").addEventListener("submit", async (e) => {
  e.preventDefault();
  cfg.url = $("#apiUrl").value.trim();
  cfg.guardarChave($("#apiChave").value.trim(), $("#lembrarChave").checked);
  await ocupado(e.submitter, async () => {
    try {
      const r = await testarLigacao();
      $("#resLigacao").innerHTML =
        mensagem("ok", `Ligado à empresa ${r.empresa.codigo} — ${r.empresa.nome.trim()} (moeda ${r.empresa.moedaBase}).`,
          `Sistema: ${r.sistema} · Permissões: ${(r.permissoes || []).join(", ")}`);
    } catch (err) {
      estadoLigacao("erro", "Erro");
      mostrarErro("#resLigacao", err);
    }
  });
});

$("#btnEsquecer").addEventListener("click", () => {
  cfg.esquecerChave();
  $("#apiChave").value = "";
  $("#lembrarChave").checked = false;
  estadoLigacao("desligado", "Desligado");
  toast("Chave removida deste browser.");
});

// ---------- Criar documento ----------
// Combobox de artigos: lista os artigos do ERP (filtrada pelo texto) e, ao escolher, preenche a descrição e o preço.
// Um código escrito que não exista no ERP é um artigo novo (a descrição passa a obrigatória).
function ligarComboArtigo(tr) {
  const input = $('[name="artigo"]', tr);
  const lista = $(".combo-lista", tr);
  const desc = $('[name="descricao"]', tr);
  const preco = $('[name="precoUnitario"]', tr);
  let itens = [], ativo = -1, temporizador, pedido = 0;
  let preenchido = { descricao: "", preco: "" };   // valores postos pela escolha (para os limpar se o artigo mudar)

  const fechar = () => { lista.hidden = true; input.setAttribute("aria-expanded", "false"); ativo = -1; };
  const marcar = (i) => {
    ativo = i;
    $$("li", lista).forEach((li, k) => li.classList.toggle("ativo", k === i));
    const li = $$("li", lista)[i];
    if (li) li.scrollIntoView({ block: "nearest" });
  };
  const desenhar = () => {
    lista.innerHTML = itens.length
      ? itens.map((a, k) => `<li role="option" data-i="${k}"><b>${esc(a.artigo)}</b><span>${esc(a.descricao)}</span><em>${a.preco ? num(a.preco) + " " + esc(a.moeda) : ""}</em></li>`).join("")
      : `<li class="vazio">Sem artigos${input.value.trim() ? " — será criado como artigo novo" : ""}</li>`;
    lista.hidden = false;
    input.setAttribute("aria-expanded", "true");
    ativo = -1;
  };
  const preencher = (a) => {
    desc.value = a.descricao || "";
    preco.value = a.preco != null && a.preco !== "" ? String(a.preco) : "";
    preenchido = { descricao: desc.value, preco: preco.value };
  };
  const limparPreenchido = () => {
    if (desc.value === preenchido.descricao) desc.value = "";
    if (preco.value === preenchido.preco) preco.value = "";
    preenchido = { descricao: "", preco: "" };
  };
  const estadoNovo = (existe) => {
    const novo = input.value.trim() !== "" && !existe;
    input.classList.toggle("artigo-novo", novo);
    input.title = novo ? "Artigo novo: será criado no PRIMAVERA" : "";
    desc.required = novo;
    desc.placeholder = novo ? "obrigatória (artigo novo)" : "(do artigo)";
  };
  const escolher = (a) => {
    input.value = a.artigo;
    cache.artigos.set(String(a.artigo).toUpperCase(), a);
    preencher(a);
    estadoNovo(true);
    fechar();
    $('[name="quantidade"]', tr).focus();
  };
  const pesquisar = (texto) => {
    clearTimeout(temporizador);
    temporizador = setTimeout(async () => {
      const n = ++pedido;
      try {
        const r = await api("/api/artigos", { query: { pesquisa: texto, top: 30 } });
        if (n !== pedido) return;   // resposta antiga
        itens = r;
        itens.forEach((a) => cache.artigos.set(String(a.artigo).toUpperCase(), a));
        if (document.activeElement === input) desenhar();
        if (texto && texto === input.value.trim()) estadoNovo(cache.artigos.has(texto.toUpperCase()));
      } catch { if (n === pedido) { itens = []; fechar(); } }
    }, texto ? 250 : 0);
  };

  input.addEventListener("focus", () => pesquisar(input.value.trim()));
  input.addEventListener("input", () => {
    const texto = input.value.trim();
    limparPreenchido();
    estadoNovo(texto === "" || cache.artigos.has(texto.toUpperCase()));
    pesquisar(texto);
  });
  input.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (lista.hidden) { pesquisar(input.value.trim()); return; }
      if (!itens.length) return;
      marcar(e.key === "ArrowDown" ? (ativo + 1) % itens.length : (ativo <= 0 ? itens.length - 1 : ativo - 1));
    } else if (e.key === "Enter" && !lista.hidden) {
      e.preventDefault();
      const texto = input.value.trim().toUpperCase();
      const a = itens[ativo] || itens.find((x) => String(x.artigo).toUpperCase() === texto) || (itens.length === 1 ? itens[0] : null);
      if (a) escolher(a); else fechar();
    } else if (e.key === "Escape") fechar();
  });
  input.addEventListener("blur", () => setTimeout(() => {
    if (document.activeElement === input) return;
    fechar();
    // Código escrito à mão que corresponde a um artigo: preenche como se tivesse sido escolhido.
    const a = cache.artigos.get(input.value.trim().toUpperCase());
    if (a && !desc.value && !preco.value) { preencher(a); estadoNovo(true); }
  }, 150));
  // mousedown (não click) para escolher antes do blur do input
  lista.addEventListener("mousedown", (e) => {
    e.preventDefault();
    const li = e.target.closest("li[data-i]");
    if (li) escolher(itens[Number(li.dataset.i)]);
  });
  $(".combo-seta", tr).addEventListener("mousedown", (e) => {
    e.preventDefault();
    if (!lista.hidden) { fechar(); return; }
    if (document.activeElement !== input) input.focus(); else pesquisar(input.value.trim());
  });
}

function adicionarLinha(l = {}) {
  const tr = document.createElement("tr");
  tr.innerHTML = `
    <td><div class="combo">
      <input name="artigo" value="${esc(l.artigo)}" required autocomplete="off" role="combobox" aria-autocomplete="list" aria-expanded="false" placeholder="escolha ou escreva o código">
      <button type="button" class="combo-seta" tabindex="-1" aria-label="Mostrar artigos">▾</button>
      <ul class="combo-lista" role="listbox" hidden></ul>
    </div></td>
    <td><input name="descricao" placeholder="(do artigo)"></td>
    <td><input name="quantidade" type="number" step="any" value="${esc(l.quantidade ?? 1)}" class="num"></td>
    <td><input name="precoUnitario" type="number" step="any" placeholder="(do artigo)"></td>
    <td><input name="desconto" type="number" step="any" min="0" max="100"></td>
    <td><button type="button" class="pequeno" title="Remover linha">✕</button></td>`;
  $("button.pequeno", tr).addEventListener("click", () => tr.remove());
  ligarComboArtigo(tr);
  $("#tabLinhas tbody").appendChild(tr);
}
$("#btnAddLinha").addEventListener("click", () => adicionarLinha());

// «Gravar venda»: grava no PRIMAVERA (uma referência já usada é sempre recusada).
$("#formCriar").addEventListener("submit", async (e) => {
  e.preventDefault();
  const botao = $("#btnGravar");
  const pedido = dadosForm(e.target);
  pedido.simular = false;
  pedido.rejeitarReferenciaDuplicada = true;
  delete pedido.quantidade;
  if (pedido.entidade === "__novo__") {
    const nc = {};
    for (const i of $$("[data-nc]")) if (i.value.trim()) nc[i.dataset.nc] = i.value.trim();
    pedido.entidade = nc.codigo || undefined;
    delete nc.codigo;
    pedido.cliente = nc;
  }
  pedido.linhas = $$("#tabLinhas tbody tr").map((tr) => {
    const l = {};
    for (const i of $$("input", tr)) {
      if (i.value.trim() === "") continue;
      l[i.name] = i.type === "number" ? Number(i.value) : i.value.trim();
    }
    return l;
  });
  if (!pedido.linhas.length) { toast("Adicione pelo menos uma linha."); return; }

  const novos = $$("#tabLinhas input.artigo-novo").map((i) => i.value.trim());
  const extra = (pedido.cliente ? `\n• Cria o cliente ${pedido.cliente.nome}.` : "") + (novos.length ? `\n• Cria os artigos: ${novos.join(", ")}.` : "");
  if (!pedido.simular &&
      !confirm(`Vai GRAVAR uma venda ${pedido.tipoDoc} no PRIMAVERA para o cliente ${pedido.cliente ? pedido.cliente.nome : pedido.entidade}.${extra}\n\nO número fica atribuído e só pode ser anulado, não apagado. Continuar?`)) return;

  await ocupado(botao, async () => {
    try {
      const doc = await api("/api/documentos-venda", { metodo: "POST", corpo: pedido });
      const c = doc.criados;
      const textoCriados = c ? [c.cliente ? `cliente ${c.cliente}` : "", c.artigos?.length ? `artigos ${c.artigos.join(", ")}` : ""].filter(Boolean).join(" e ") : "";
      $("#resCriar").innerHTML =
        (doc.simulado ? mensagem("aviso", "Simulação: nada foi gravado no ERP.", textoCriados ? `Seriam criados: ${textoCriados}.` : "")
                      : mensagem("ok", `Venda gravada: ${doc.documento}.`, textoCriados ? `Criados no PRIMAVERA: ${textoCriados}.` : "")) +
        renderDocumento(doc);
      ligarAcoesDocumento($("#resCriar"), doc);
    } catch (err) { mostrarErro("#resCriar", err); }
  });
});

// ---------- Documento: apresentação e ações ----------
function renderDocumento(d) {
  const estado = d.simulado ? '<span class="etiqueta simulado">Simulado</span>'
    : d.anulado ? '<span class="etiqueta anulado">Anulado</span>' : '<span class="etiqueta ativo">Ativo</span>';
  const linhas = (d.linhas || []).map((l) => `
    <tr><td>${esc(l.artigo)}</td><td>${esc(l.descricao)}</td><td class="num">${num(l.quantidade)}</td><td>${esc(l.unidade)}</td>
    <td class="num">${num(l.precoUnitario)}</td><td class="num">${num(l.desconto)}</td><td class="num">${num(l.taxaIva)}</td>
    <td class="num">${num(l.precoLiquido)}</td></tr>`).join("");
  const avisos = d.avisos ? mensagem("aviso", "Avisos do ERP", d.avisos) : "";

  return `
  <div class="cartao">
    <div class="acoes" style="margin:0 0 12px;justify-content:space-between">
      <h2 style="margin:0">${esc(d.documento || `${d.tipoDoc} ${d.serie}/${d.numDoc}`)} ${estado}</h2>
      ${d.simulado ? "" : `<div class="acoes" style="margin:0">
        <button type="button" data-acao="pdf">Abrir PDF</button>
        <button type="button" data-acao="download">Descarregar PDF</button>
        ${d.anulado ? "" : '<button type="button" data-acao="anular" class="perigo">Anular</button>'}
      </div>`}
    </div>
    <div class="ficha">
      <div><span>Cliente</span><strong>${esc(d.entidade)} — ${esc(d.nome)}</strong></div>
      <div><span>NIF</span><strong>${esc(d.numContribuinte)}</strong></div>
      <div><span>Data</span><strong>${data(d.dataDoc)}</strong></div>
      <div><span>Vencimento</span><strong>${data(d.dataVenc)}</strong></div>
      <div><span>Referência</span><strong>${esc(d.referencia) || "—"}</strong></div>
      <div><span>Mercadoria</span><strong>${num(d.totalMercadoria)} ${esc(d.moeda)}</strong></div>
      <div><span>Descontos</span><strong>${num(d.totalDescontos)}</strong></div>
      <div><span>IVA</span><strong>${num(d.totalIva)}</strong></div>
      <div><span>Total</span><strong>${num(d.totalDocumento)} ${esc(d.moeda)}</strong></div>
      <div><span>Série</span><strong>${esc(d.serie)}</strong></div>
      <div><span>Número</span><strong>${d.simulado ? `${esc(d.numDoc)} (provisório)` : esc(d.numDoc)}</strong></div>
    </div>
    ${avisos}
    <h2>Linhas</h2>
    <div class="envolve-tabela"><table class="tabela">
      <thead><tr><th>Artigo</th><th>Descrição</th><th class="num">Qtd.</th><th>Un.</th><th class="num">Preço</th><th class="num">Desc. %</th><th class="num">IVA %</th><th class="num">Líquido</th></tr></thead>
      <tbody>${linhas}</tbody>
    </table></div>
  </div>`;
}

function ligarAcoesDocumento(raiz, doc) {
  for (const b of $$("[data-acao]", raiz)) {
    b.addEventListener("click", () => {
      if (b.dataset.acao === "anular") return abrirAnular(doc, raiz);
      return ocupado(b, () => abrirPdf(doc.id, b.dataset.acao === "download"));
    });
  }
}

// O botão PDF pede um link novo à API (link-pdf) e abre-o: é o mesmo fluxo recomendado para o vosso sistema.
async function abrirPdf(id, download) {
  const janela = download ? null : window.open("", "_blank");
  try {
    const r = await api(`/api/documentos-venda/${encodeURIComponent(id)}/link-pdf`);
    const assinado = new URL(r.pdfUrl);
    const url = new URL(assinado.pathname + assinado.search, cfg.url + "/");
    if (!download) url.searchParams.set("download", "false");
    if (janela) janela.location = url.toString();
    else {
      const a = document.createElement("a");
      a.href = url.toString();
      a.rel = "noopener";
      document.body.appendChild(a); a.click(); a.remove();
    }
  } catch (err) {
    if (janela) janela.close();
    toast(err.message);
  }
}

function abrirAnular(doc, raiz) {
  const dlg = $("#dlgAnular");
  $("#anularDoc").textContent = doc.documento;
  $("#formAnular").reset();
  dlg.showModal();
  dlg.onclose = async () => {
    if (dlg.returnValue !== "ok") return;
    const corpo = dadosForm($("#formAnular"));
    try {
      const r = await api(`/api/documentos-venda/${encodeURIComponent(doc.id)}/anular`, { metodo: "POST", corpo });
      toast(`Documento ${doc.documento} anulado.`);
      raiz.insertAdjacentHTML("afterbegin", mensagem("ok", `Documento ${doc.documento} anulado.`, r?.motivo ? `Motivo: ${r.motivo}` : ""));
      $('[data-acao="anular"]', raiz)?.remove();
    } catch (err) {
      raiz.insertAdjacentHTML("afterbegin", mensagem("erro", err.message, err.referencia ? `Referência: ${err.referencia}` : ""));
    }
  };
}

// ---------- Consultar documento ----------
async function mostrarDocumento(promessa, botao) {
  await ocupado(botao, async () => {
    try {
      const doc = await promessa();
      $("#resDoc").innerHTML = renderDocumento(doc);
      ligarAcoesDocumento($("#resDoc"), doc);
    } catch (err) { mostrarErro("#resDoc", err); }
  });
}

$("#formDoc").addEventListener("submit", (e) => {
  e.preventDefault();
  const f = dadosForm(e.target);
  mostrarDocumento(() => api(`/api/documentos-venda/${encodeURIComponent(f.tipoDoc)}/${encodeURIComponent(f.serie)}/${encodeURIComponent(f.numDoc)}`,
    { query: { filial: f.filial } }), e.submitter);
});

// Abre um documento (ex.: a partir do explorador) preenchendo o tipo, a série e o número.
function abrirDocumento(tipoDoc, serie, numDoc, filial) {
  irPara("documentos");
  const f = $("#formDoc");
  $('[name="tipoDoc"]', f).value = tipoDoc;
  $('[name="serie"]', f).value = serie;
  $('[name="numDoc"]', f).value = numDoc;
  $('[name="filial"]', f).value = filial || "000";
  f.requestSubmit($('button[type="submit"]', f));
}

// ---------- Resumos ----------
function kpis(t, moeda) {
  if (!t) return "";
  const k = [["Documentos", t.numDocumentos, false], ["Valor bruto", t.valorBruto, true], ["Descontos", t.descontos, true],
    ["Valor líquido", t.valorLiquido, true], ["IVA", t.iva, true], ["Total", t.total, true]];
  if (t.quantidade !== undefined && t.quantidade !== null) k.splice(1, 0, ["Quantidade", t.quantidade, true]);
  return `<div class="kpis">${k.map(([n, v, dec]) =>
    `<div class="kpi"><span>${n}${dec && moeda ? ` (${esc(moeda)})` : ""}</span><strong>${dec ? num(v) : esc(v)}</strong></div>`).join("")}</div>`;
}

$("#formResumo").addEventListener("submit", async (e) => {
  e.preventDefault();
  const f = dadosForm(e.target);
  const { agrupamento, ...query } = f;
  await ocupado(e.submitter, async () => {
    try {
      const r = await api(`/api/vendas/resumos/${encodeURIComponent(agrupamento)}`, { query });
      const max = Math.max(...r.linhas.map((l) => Math.abs(l.valorLiquido)), 1);
      const linhas = r.linhas.map((l) => `
        <tr><td>${esc(l.chave)}</td><td>${esc(l.descricao)}</td><td class="num">${esc(l.numDocumentos)}</td>
        <td class="num">${num(l.quantidade)}</td><td class="num">${num(l.valorLiquido)}</td><td class="num">${num(l.iva)}</td>
        <td class="num">${num(l.total)}</td><td class="num">${num(l.percentagem)}%</td>
        <td style="width:160px"><div class="barra" style="width:${(Math.abs(l.valorLiquido) / max) * 100}%"></div></td></tr>`).join("");
      $("#resResumo").innerHTML = `
        <p class="nota">Período ${data(r.dataInicial)} a ${data(r.dataFinal)} · valores em ${esc(r.moedaBase)}, sem IVA salvo indicação.</p>
        ${kpis(r.totais, r.moedaBase)}
        ${r.linhas.length ? `<div class="envolve-tabela"><table class="tabela">
          <thead><tr><th>Chave</th><th>Descrição</th><th class="num">Docs</th><th class="num">Qtd.</th><th class="num">Líquido</th>
          <th class="num">IVA</th><th class="num">Total</th><th class="num">% líq.</th><th></th></tr></thead>
          <tbody>${linhas}</tbody></table></div>` : mensagem("aviso", "Sem vendas no período.")}`;
    } catch (err) { mostrarErro("#resResumo", err); }
  });
});

// ---------- Explorador ----------
const colunasExplorador = {
  documentos: [["documento", "Documento"], ["data", "Data", data], ["entidade", "Cliente"], ["nome", "Nome"], ["numContribuinte", "NIF"],
    ["referencia", "Referência"], ["valorLiquido", "Líquido", num], ["iva", "IVA", num], ["total", "Total", num], ["moeda", "Moeda"], ["anulado", "Estado"]],
  linhas: [["documento", "Documento"], ["data", "Data", data], ["entidade", "Cliente"], ["artigo", "Artigo"], ["descricao", "Descrição"],
    ["quantidade", "Qtd.", num], ["precoUnitario", "Preço", num], ["desconto", "Desc. %", num], ["valorLiquido", "Líquido", num],
    ["iva", "IVA", num], ["total", "Total", num], ["anulado", "Estado"]],
};
let paginaExplorador = 1;

async function pesquisarExplorador(pagina, botao) {
  paginaExplorador = pagina;
  const { modo, ...query } = dadosForm($("#formExplorador"));
  query.pagina = pagina;
  await ocupado(botao, async () => {
    try {
      const r = await api(`/api/vendas/explorador/${modo}`, { query });
      const cols = colunasExplorador[modo];
      const corpo = r.itens.map((i) => {
        return `<tr data-doc="${esc(JSON.stringify([i.tipoDoc, i.serie, i.numDoc, i.filial]))}" style="cursor:pointer" title="Abrir documento">${cols.map(([k, , f]) => {
          if (k === "anulado") return `<td>${i.anulado ? '<span class="etiqueta anulado">Anulado</span>' : '<span class="etiqueta ativo">Ativo</span>'}</td>`;
          return `<td class="${f === num ? "num" : ""}">${f ? f(i[k]) : esc(i[k])}</td>`;
        }).join("")}</tr>`;
      }).join("");

      $("#resExplorador").innerHTML = `
        ${kpis(r.totais)}
        ${r.itens.length ? `<div class="envolve-tabela"><table class="tabela">
          <thead><tr>${cols.map(([, n, f]) => `<th class="${f === num ? "num" : ""}">${n}</th>`).join("")}</tr></thead>
          <tbody>${corpo}</tbody></table></div>
          <div class="paginacao">
            <button type="button" data-pag="${r.pagina - 1}" ${r.pagina <= 1 ? "disabled" : ""}>‹ Anterior</button>
            Página ${r.pagina} de ${r.totalPaginas} · ${r.totalRegistos} registos
            <button type="button" data-pag="${r.pagina + 1}" ${r.pagina >= r.totalPaginas ? "disabled" : ""}>Seguinte ›</button>
          </div>` : mensagem("aviso", "Nenhum resultado.")}`;

      $$("[data-pag]", $("#resExplorador")).forEach((b) => b.addEventListener("click", () => pesquisarExplorador(Number(b.dataset.pag), b)));
      $$("tbody tr[data-doc]", $("#resExplorador")).forEach((tr) => tr.addEventListener("click", () => abrirDocumento(...JSON.parse(tr.dataset.doc))));
    } catch (err) { mostrarErro("#resExplorador", err); }
  });
}
$("#formExplorador").addEventListener("submit", (e) => { e.preventDefault(); pesquisarExplorador(1, e.submitter); });

// ---------- Clientes ----------
$("#formCliente").addEventListener("submit", async (e) => {
  e.preventDefault();
  const codigo = dadosForm(e.target).codigo;
  await ocupado(e.submitter, async () => {
    try {
      const c = await api(`/api/clientes/${encodeURIComponent(codigo)}`);
      $("#resCliente").innerHTML = renderCliente(c);
    } catch (err) { mostrarErro("#resCliente", err); }
  });
});

function renderCliente(c) {
  const campos = [["Código", c.cliente], ["Nome", c.nome], ["NIF", c.numContribuinte], ["Morada", c.morada], ["Localidade", c.localidade],
    ["Código postal", [c.codigoPostal, c.localidadeCodigoPostal].filter(Boolean).join(" ")], ["País", c.pais], ["Moeda", c.moeda],
    ["Cond. pagamento", c.pagamento ? [c.pagamento.condPag, c.pagamento.condPagDescricao].filter(Boolean).join(" - ") : c.condPag],
    ["Modo pagamento", c.pagamento ? [c.pagamento.modoPag, c.pagamento.modoPagDescricao].filter(Boolean).join(" - ") : c.modoPag],
    ["Telefone", c.telefone], ["Email", c.email]];
  return `<div class="cartao ficha">${campos.map(([n, v]) => `<div><span>${n}</span><strong>${esc(v) || "—"}</strong></div>`).join("")}</div>`;
}

$("#formImportar").addEventListener("submit", async (e) => {
  e.preventDefault();
  const pedido = dadosForm(e.target);
  pedido.numDoc = Number(pedido.numDoc);
  if (!pedido.simular && !confirm(`Vai CRIAR no ERP o cliente do documento ${pedido.tipoDoc} ${pedido.serie}/${pedido.numDoc}. Continuar?`)) return;
  await ocupado(e.submitter, async () => {
    try {
      const r = await api("/api/clientes/importar-de-documento", { metodo: "POST", corpo: pedido });
      const textos = { criado: "Cliente criado.", existente: "O cliente já existia.", simulado: "Simulação: o cliente seria criado.", ignorado: "Documento ignorado." };
      $("#resCliente").innerHTML =
        mensagem(r.resultado === "ignorado" ? "aviso" : "ok", textos[r.resultado] || r.resultado, r.motivo) +
        (r.cliente ? renderCliente(r.cliente) : "");
    } catch (err) { mostrarErro("#resCliente", err); }
  });
});

// ---------- Arranque ----------
(function iniciar() {
  // ?api=https://xxxx.trycloudflare.com define o endereço da API (útil quando o túnel muda de endereço).
  // A chave nunca vai no endereço: fica guardada neste browser.
  const params = new URLSearchParams(location.search);
  const apiParam = params.get("api");
  if (apiParam && /^https?:\/\//i.test(apiParam)) {
    cfg.url = apiParam;
    params.delete("api");
    history.replaceState(null, "", location.pathname + (params.toString() ? "?" + params : "") + location.hash);
  }

  $("#apiUrl").value = cfg.url || "http://localhost:9010";
  $("#apiChave").value = cfg.chave;
  // «Lembrar» ligado por omissão; desligado só se a chave estiver guardada apenas nesta sessão.
  $("#lembrarChave").checked = !!localStorage.getItem("pva.chave") || !sessionStorage.getItem("pva.chave");
  for (const f of ["#formResumo", "#formExplorador"]) {
    $(`${f} [name="dataInicial"]`).value = inicioMes();
    $(`${f} [name="dataFinal"]`).value = hoje();
  }
  $('#formCriar [name="dataDoc"]').value = hoje();
  preencherClientes();
  $$("input[data-pesquisa]").filter((i) => !i.closest("#tabLinhas")).forEach(ligarPesquisa);
  adicionarLinha();

  const vista = location.hash.substring(1);
  if (vista && $("#vista-" + vista)) irPara(vista);
  if (cfg.url && cfg.chave) testarLigacao().catch(() => estadoLigacao("erro", "Erro"));
})();
