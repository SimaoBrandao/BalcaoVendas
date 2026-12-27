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
// A ligação está cifrada em ligacao.json, no repositório. Aqui fica só em memória: nada é guardado no browser.
const cfg = { url: "", chave: "" };

class ErroApi extends Error {
  constructor(message, estado, codigo, referencia) {
    super(message);
    this.estado = estado; this.codigo = codigo; this.referencia = referencia;
  }
}

async function api(caminho, { metodo = "GET", corpo, query, binario = false } = {}) {
  if (!cfg.url || !cfg.chave) throw new ErroApi("Entre e configure primeiro a ligação em «Ligação».", 0);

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

// Funções do próprio Balcão (api/sessao e api/ligacao), que leem e gravam o ficheiro cifrado.
async function balcao(caminho, metodo = "GET", corpo) {
  let resp;
  try {
    resp = await fetch(caminho, {
      method: metodo,
      headers: corpo ? { "Content-Type": "application/json" } : {},
      body: corpo ? JSON.stringify(corpo) : undefined,
    });
  } catch { throw new ErroApi("Não foi possível contactar o servidor do Balcão.", 0); }
  const json = await resp.json().catch(() => null);
  if (!resp.ok || !json) throw new ErroApi(json?.mensagem || `O servidor do Balcão não respondeu como esperado (HTTP ${resp.status}).`, resp.status);
  return json;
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
  return r;
}

// Tipos de documento de venda do ERP (FA, FR, NC...), agrupados por categoria, em todas as comboboxes "Tipo".
async function carregarTiposDocumento() {
  let tipos;
  try { tipos = await api("/api/documentos-venda/tipos"); }
  catch { return; } // sem permissão ou sem ligação: mantém a opção atual
  // Igual ao editor de vendas do PRIMAVERA: documentos ativos, por ordem alfabética, sem agrupamento.
  const html = tipos.map((t) => `<option value="${esc(t.documento)}" title="${esc(t.descricao)}">${esc(t.documento)}</option>`).join("");
  for (const sel of $$("select[data-tipos]")) {
    const atual = sel.value || "FA";
    sel.innerHTML = html;
    sel.value = tipos.some((t) => t.documento === atual) ? atual : (tipos.some((t) => t.documento === "FA") ? "FA" : tipos[0]?.documento ?? "");
  }
}

function mostrarEntrada(entrou) {
  $("#formEntrar").hidden = entrou;
  $("#formLigacao").hidden = !entrou;
}

async function ligar() {
  try {
    const r = await testarLigacao();
    $("#resLigacao").innerHTML =
      mensagem("ok", `Ligado à empresa ${r.empresa.codigo} — ${r.empresa.nome.trim()} (moeda ${r.empresa.moedaBase}).`,
        `Sistema: ${r.sistema} · Permissões: ${(r.permissoes || []).join(", ")}`);
  } catch (err) {
    estadoLigacao("erro", "Erro");
    mostrarErro("#resLigacao", err);
  }
}

function usarLigacao({ url, chave }) {
  cfg.url = url;
  cfg.chave = chave;
  $("#apiUrl").value = url || "http://localhost:9010";
  $("#apiChave").value = "";
  $("#apiChave").required = !chave;
  $("#apiChave").placeholder = chave ? "gravada (deixe vazio para manter)" : "";

  // Versões anteriores guardavam a ligação no browser: propõe-na para gravar no ficheiro e só depois a apaga.
  for (const [k, campo] of [["pva.url", "#apiUrl"], ["pva.chave", "#apiChave"]]) {
    const antigo = sessionStorage.getItem(k) || localStorage.getItem(k);
    if (chave) { sessionStorage.removeItem(k); localStorage.removeItem(k); }
    else if (antigo) $(campo).value = antigo;
  }
}

// Lê a ligação do ficheiro. Um endereço vindo de ?api= só é usado depois de confirmado em «Gravar e ligar»,
// para que um link de terceiros não consiga receber a chave.
let urlProposto = "";
async function carregarLigacao() {
  const ligacao = await balcao("/api/ligacao");
  usarLigacao(ligacao);
  $("#btnSair").hidden = ligacao.semSenha;
  mostrarEntrada(true);
  if (urlProposto && urlProposto !== cfg.url) {
    $("#apiUrl").value = urlProposto;
    $("#resLigacao").innerHTML = mensagem("aviso", `O link traz um novo endereço da API: ${urlProposto}`, "Se o reconhece, clique em «Gravar e ligar».");
    return;
  }
  if (cfg.chave) await ligar();
  else $("#resLigacao").innerHTML = mensagem("aviso", "Ainda não há ligação gravada. Indique o endereço e a chave.");
}

$("#formEntrar").addEventListener("submit", async (e) => {
  e.preventDefault();
  await ocupado(e.submitter, async () => {
    try {
      await balcao("/api/sessao", "POST", { senha: $("#senhaBalcao").value });
      $("#senhaBalcao").value = "";
      $("#resLigacao").innerHTML = "";
      await carregarLigacao();
    } catch (err) { mostrarErro("#resLigacao", err); }
  });
});

$("#formLigacao").addEventListener("submit", async (e) => {
  e.preventDefault();
  await ocupado(e.submitter, async () => {
    try {
      usarLigacao(await balcao("/api/ligacao", "PUT", { url: $("#apiUrl").value.trim(), chave: $("#apiChave").value.trim() }));
      urlProposto = "";
    } catch (err) {
      if (err.estado === 401) mostrarEntrada(false);
      return mostrarErro("#resLigacao", err);
    }
    await ligar();
  });
});

$("#btnSair").addEventListener("click", async () => {
  try { await balcao("/api/sessao", "DELETE"); }
  catch (err) { return mostrarErro("#resLigacao", err); }
  location.reload(); // limpa a chave e os dados da memória
});

// ---------- Criar documento ----------
// Artigo da linha: ao sair do campo do código, consulta-o na API e preenche a descrição, o IVA e o preço.
function ligarArtigo(tr) {
  const campo = (nome) => $(`[name="${nome}"]`, tr);
  const input = campo("artigo"), nota = $(".nota-campo", tr);
  let pedido = 0;
  const limpar = () => {
    pedido++;                                        // uma resposta atrasada do código anterior é ignorada
    for (const n of ["descricao", "codIva", "precoUnitario"]) campo(n).value = "";
    campo("codIva").title = "";
    delete tr.dataset.codIva;
    nota.textContent = "";
    input.setCustomValidity("");
    marcarConjunto(tr, false);
  };
  const consultar = async () => {
    limpar();
    const codigo = input.value.trim(), este = pedido;
    if (!codigo) return;
    nota.textContent = "a consultar…";
    try {
      const a = await api("/api/artigos", { query: { codigo } });
      if (este !== pedido) return;
      input.value = a.artigo;
      campo("descricao").value = a.descricao ?? "";
      campo("codIva").value = tr.dataset.codIva = a.codIva ?? "";
      campo("codIva").title = `Taxa: ${num(a.taxaIva)} %`;
      campo("precoUnitario").value = a.precoUnitario ?? "";
      nota.textContent = a.anulado ? "Artigo anulado" : "";
      input.setCustomValidity(a.anulado ? `O artigo ${a.artigo} está anulado no PRIMAVERA.` : "");
      // Conjunto (kit): na venda o PRIMAVERA põe os componentes; mostra-os por baixo da linha.
      if (a.conjunto) {
        marcarConjunto(tr, true);
        await mostrarComponentes(tr);
      }
    } catch (err) {
      if (este !== pedido) return;
      const naoExiste = err.codigo === "nao_encontrado";
      nota.textContent = naoExiste ? "Artigo não existe"
        : err.estado === 405 ? "A API instalada ainda não consulta artigos: atualize-a no IIS."
        : "Não foi possível consultar: " + err.message;
      if (naoExiste) input.setCustomValidity(err.message);
    }
  };
  // «change»: ao perder o foco (ou com Enter), se o código mudou.
  input.addEventListener("change", () => { tr.consulta = consultar(); });
  // Num conjunto, mudar a quantidade muda as quantidades dos componentes.
  campo("quantidade").addEventListener("change", () => { if (tr.dataset.conjunto) mostrarComponentes(tr); });
  campo("desconto").addEventListener("change", () => {
    for (const linha of tr.componentes || []) {
      const d = $('[data-campo="desconto"]', linha);
      if (!d.dataset.editado) d.value = campo("desconto").value;
    }
    totalConjunto(tr);
  });
}

// ---------- Conjuntos de artigos (kits) ----------
// O preço de um conjunto é o dos componentes: o campo do preço fica bloqueado (a API recusaria um preço nesta linha).
function marcarConjunto(tr, conjunto) {
  const preco = $('[name="precoUnitario"]', tr);
  preco.disabled = conjunto;
  preco.placeholder = conjunto ? "(componentes)" : "(do artigo)";
  if (conjunto) { preco.value = ""; tr.dataset.conjunto = "1"; }
  else { delete tr.dataset.conjunto; tirarComponentes(tr); }
}

// Retira as linhas dos componentes de um conjunto (se existirem).
function tirarComponentes(tr) {
  for (const linha of tr.componentes || []) linha.parentNode?.removeChild(linha);
  tr.componentes = null;
}

// Mostra, logo abaixo da linha do conjunto, uma linha por componente, em caixas como as outras linhas
// (artigo, descrição, quantidade, IVA, preço e desconto), como o PRIMAVERA as vai pôr no documento.
// Preço, desconto e descrição podem ser alterados: vão no pedido em «componentes» da linha do conjunto.
// Artigo, quantidade e IVA ficam bloqueados (vêm do conjunto e da linha do conjunto).
// Dados de GET /api/artigos/conjunto: quantidade, preço (PVP1 sem IVA), armazém e localização de cada componente.
async function mostrarComponentes(tr) {
  const codigo = $('[name="artigo"]', tr).value.trim();
  const quantidade = Number($('[name="quantidade"]', tr).value) || 1;
  const preco = $('[name="precoUnitario"]', tr);
  const versao = (tr.versaoConjunto = (tr.versaoConjunto || 0) + 1);   // ignora respostas de pedidos anteriores
  preco.placeholder = "a calcular…";

  // Valores já alterados à mão (ao mudar a quantidade, as linhas são refeitas e mantêm-nos).
  const alterados = new Map((tr.componentes || []).map((linha, i) => [i, {
    preco: $('[data-campo="precoUnitario"]', linha).value,
    desconto: $('[data-campo="desconto"]', linha),
    descricao: $('[data-campo="descricao"]', linha).value,
  }]));

  try {
    const c = await api("/api/artigos/conjunto", { query: { codigo, quantidade } });
    if (versao !== tr.versaoConjunto || !tr.dataset.conjunto) return;   // a linha mudou entretanto
    tirarComponentes(tr);
    const descontoConjunto = $('[name="desconto"]', tr).value;          // aplica-se a cada componente (a API faz o mesmo)
    tr.componentes = c.componentes.map((x, i) => {
      const antes = alterados.get(i);
      const linha = document.createElement("tr");
      linha.className = "componente";
      linha.dataset.artigo = x.artigo;
      linha.title = `Componente do conjunto ${c.artigo} · armazém ${x.armazem}, localização ${x.localizacao}`;
      linha.innerHTML = `
        <td><div class="cod-componente"><span class="marca">↳</span><input data-campo="artigo" value="${esc(x.artigo)}" disabled></div></td>
        <td><input data-campo="descricao" value="${esc(antes?.descricao || x.descricao)}" data-original="${esc(x.descricao)}"></td>
        <td><input data-campo="quantidade" class="num" value="${esc(x.quantidade)}" disabled title="${esc(x.unidade)}"></td>
        <td><input data-campo="codIva" value="${esc(x.codIva)}" disabled></td>
        <td><input data-campo="precoUnitario" type="number" step="any" min="0" value="${esc(antes?.preco ?? x.precoUnitario ?? "")}"
             data-original="${esc(x.precoUnitario ?? "")}" placeholder="sem preço"></td>
        <td><input data-campo="desconto" type="number" step="any" min="0" max="100"
             value="${esc(antes?.desconto.dataset.editado ? antes.desconto.value : descontoConjunto)}"></td>
        <td></td>`;
      const desc = $('[data-campo="desconto"]', linha);
      if (antes?.desconto.dataset.editado) desc.dataset.editado = "1";
      desc.addEventListener("input", () => { desc.dataset.editado = "1"; totalConjunto(tr); });
      $('[data-campo="precoUnitario"]', linha).addEventListener("input", () => totalConjunto(tr));
      return linha;
    });
    tr.after(...tr.componentes);
    preco.title = "Total do conjunto sem IVA (soma dos componentes, com os descontos)";
    totalConjunto(tr);
  } catch (err) {
    if (versao === tr.versaoConjunto) { preco.placeholder = "(componentes)"; toast("Não foi possível ler os componentes: " + err.message); }
  }
}

// Total do conjunto sem IVA (quantidade × preço − desconto de cada componente), no campo do preço (bloqueado).
function totalConjunto(tr) {
  let total = 0;
  for (const linha of tr.componentes || []) {
    const v = (campo) => Number($(`[data-campo="${campo}"]`, linha).value) || 0;
    total += v("quantidade") * v("precoUnitario") * (1 - v("desconto") / 100);
  }
  $('[name="precoUnitario"]', tr).placeholder = num(Math.round(total * 100) / 100);
}

// Alterações aos componentes para o pedido: só os campos diferentes dos do PRIMAVERA
// (preço, descrição e um desconto alterado à mão; o desconto da linha do conjunto já se aplica a todos).
function componentesDoPedido(tr) {
  const lista = [];
  for (const linha of tr.componentes || []) {
    const valor = (campo) => $(`[data-campo="${campo}"]`, linha);
    const c = { artigo: linha.dataset.artigo };
    const preco = valor("precoUnitario"), desc = valor("descricao"), desconto = valor("desconto");
    if (preco.value.trim() !== "" && preco.value !== preco.dataset.original) c.precoUnitario = Number(preco.value);
    if (desc.value.trim() !== "" && desc.value.trim() !== desc.dataset.original) c.descricao = desc.value.trim();
    if (desconto.dataset.editado && desconto.value.trim() !== "") c.desconto = Number(desconto.value);
    if (Object.keys(c).length > 1) lista.push(c);
  }
  return lista;
}

function adicionarLinha(l = {}) {
  const tr = document.createElement("tr");
  tr.className = "linha";                              // as linhas «componentes» de um conjunto não são linhas do pedido
  tr.innerHTML = `
    <td><input name="artigo" value="${esc(l.artigo)}" required autocomplete="off" placeholder="escreva o código"><small class="nota-campo" role="status"></small></td>
    <td><input name="descricao" placeholder="(do artigo)"></td>
    <td><input name="quantidade" type="number" step="any" value="${esc(l.quantidade ?? 1)}" class="num"></td>
    <td><input name="codIva" placeholder="(auto)" autocomplete="off"></td>
    <td><input name="precoUnitario" type="number" step="any" placeholder="(do artigo)"></td>
    <td><input name="desconto" type="number" step="any" min="0" max="100"></td>
    <td><button type="button" class="pequeno" title="Remover linha">✕</button></td>`;
  $("button.pequeno", tr).addEventListener("click", () => { tirarComponentes(tr); tr.parentNode.removeChild(tr); });
  ligarArtigo(tr);
  $("#tabLinhas tbody").appendChild(tr);
}

$("#btnAddLinha").addEventListener("click", () => adicionarLinha());

// Token: identificador único da venda, dado pelo sistema que consome a API (aqui, um GUID; no vosso sistema pode ser
// o número da venda). Se o pedido falhar, mantém-se: reenviar com o mesmo token nunca emite dois documentos.
function novoToken() {
  const b = crypto.getRandomValues(new Uint8Array(16));
  $('#formCriar [name="token"]').value = [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
}

// «Gravar venda»: grava no PRIMAVERA.
$("#formCriar").addEventListener("submit", async (e) => {
  e.preventDefault();
  const botao = $("#btnGravar");
  // Com Enter, a consulta do artigo pode ainda estar a decorrer.
  await ocupado(botao, () => Promise.all($$("#tabLinhas tbody tr.linha").map((tr) => tr.consulta)));
  if (!e.target.reportValidity()) return;
  const pedido = dadosForm(e.target);
  // Os campos das linhas também estão no formulário: só vão dentro de «linhas».
  for (const campo of ["artigo", "descricao", "quantidade", "codIva", "precoUnitario", "desconto"]) delete pedido[campo];
  pedido.linhas = $$("#tabLinhas tbody tr.linha").map((tr) => {
    const l = {};
    for (const i of $$("input", tr)) {
      if (i.value.trim() === "") continue;
      l[i.name] = i.type === "number" ? Number(i.value) : i.value.trim();
    }
    // IVA igual ao da ficha: não se envia, para o PRIMAVERA aplicar o regime do cliente (ex.: isento).
    if (l.codIva === tr.dataset.codIva) delete l.codIva;
    // Conjunto: preços, descontos e descrições alterados nos componentes.
    if (tr.dataset.conjunto) {
      const componentes = componentesDoPedido(tr);
      if (componentes.length) l.componentes = componentes;
    }
    return l;
  });
  if (!pedido.linhas.length) { toast("Adicione pelo menos uma linha."); return; }

  if (!confirm(`Vai GRAVAR uma venda ${pedido.tipoDoc} no PRIMAVERA para o cliente ${pedido.entidade}.\n\nO número fica atribuído e só pode ser anulado, não apagado. Continuar?`)) return;

  await ocupado(botao, async () => {
    try {
      const doc = await api("/api/documentos-venda", { metodo: "POST", corpo: pedido });
      $("#resCriar").innerHTML =
        mensagem("ok", `Venda gravada: ${doc.documento}.`) + renderDocumento(doc);
      ligarAcoesDocumento($("#resCriar"), doc);
      // Gravada: prepara a venda seguinte (token novo e linhas vazias, para um segundo clique não repetir a venda).
      novoToken();
      $("#tabLinhas tbody").innerHTML = "";
      adicionarLinha();
    } catch (err) { mostrarErro("#resCriar", err); }
  });
});

// ---------- Documento: apresentação e ações ----------
function renderDocumento(d) {
  const estado = d.anulado ? '<span class="etiqueta anulado">Anulado</span>' : '<span class="etiqueta ativo">Ativo</span>';
  const linhas = (d.linhas || []).map((l) => `
    <tr><td>${esc(l.artigo)}</td><td>${esc(l.descricao)}</td><td class="num">${num(l.quantidade)}</td><td>${esc(l.unidade)}</td>
    <td class="num">${num(l.precoUnitario)}</td><td class="num">${num(l.desconto)}</td><td class="num">${num(l.taxaIva)}</td>
    <td class="num">${num(l.precoLiquido)}</td></tr>`).join("");
  const avisos = d.avisos ? mensagem("aviso", "Avisos do ERP", d.avisos) : "";

  return `
  <div class="cartao">
    <div class="acoes" style="margin:0 0 12px;justify-content:space-between">
      <h2 style="margin:0">${esc(d.documento || `${d.tipoDoc} ${d.serie}/${d.numDoc}`)} ${estado}</h2>
      <div class="acoes" style="margin:0">
        <button type="button" data-acao="pdf">Abrir PDF</button>
        <button type="button" data-acao="download">Descarregar PDF</button>
        ${d.anulado ? "" : '<button type="button" data-acao="anular" class="perigo">Anular</button>'}
      </div>
    </div>
    <div class="ficha">
      <div><span>Cliente</span><strong>${esc(d.entidade)} — ${esc(d.nome)}</strong></div>
      <div><span>NIF</span><strong>${esc(d.numContribuinte)}</strong></div>
      <div><span>Data</span><strong>${data(d.dataDoc)}</strong></div>
      <div><span>Vencimento</span><strong>${data(d.dataVenc)}</strong></div>
      <div><span>Token</span><strong style="overflow-wrap:anywhere">${esc(d.token) || "—"}</strong></div>
      <div><span>Mercadoria</span><strong>${num(d.totalMercadoria)} ${esc(d.moeda)}</strong></div>
      <div><span>Descontos</span><strong>${num(d.totalDescontos)}</strong></div>
      <div><span>IVA</span><strong>${num(d.totalIva)}</strong></div>
      <div><span>Total</span><strong>${num(d.totalDocumento)} ${esc(d.moeda)}</strong></div>
      <div><span>Série</span><strong>${esc(d.serie)}</strong></div>
      <div><span>Número</span><strong>${esc(d.numDoc)}</strong></div>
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
    ["token", "Token"], ["valorLiquido", "Líquido", num], ["iva", "IVA", num], ["total", "Total", num], ["moeda", "Moeda"], ["anulado", "Estado"]],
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
        return `<tr>${cols.map(([k, , f]) => {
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
    } catch (err) { mostrarErro("#resExplorador", err); }
  });
}
$("#formExplorador").addEventListener("submit", (e) => { e.preventDefault(); pesquisarExplorador(1, e.submitter); });

// ---------- Cadastrar cliente / artigo ----------
// Mostra o resultado e, se ficou gravado, junta o registo às listas do Balcão (até a página ser recarregada).
function ficha(campos) {
  return `<div class="cartao ficha">${campos.map(([n, v]) => `<div><span>${n}</span><strong>${esc(v) || "—"}</strong></div>`).join("")}</div>`;
}

$("#formCliente").addEventListener("submit", async (e) => {
  e.preventDefault();
  const pedido = dadosForm(e.target);
  if (!confirm(`Vai GRAVAR o cliente ${pedido.nome} no PRIMAVERA. Continuar?`)) return;
  await ocupado(e.submitter, async () => {
    try {
      const r = await api("/api/clientes", { metodo: "POST", corpo: pedido });
      $("#resCliente").innerHTML =
        mensagem("ok", `Cliente ${r.cliente} gravado no PRIMAVERA.`, "Já pode usar este código no Criar documento.") +
        ficha([["Código", r.cliente], ["Nome", r.nome], ["NIF", r.numContribuinte]]);
    } catch (err) { mostrarErro("#resCliente", err); }
  });
});

const TIPOS_ARTIGO = { mercadoria: "Mercadoria", servico: "Serviço" };

// Só uma mercadoria pode movimentar stocks.
$("#formArtigo").tipo.addEventListener("change", (e) => {
  const caixa = $("#formArtigo").movimentaStock;
  caixa.disabled = e.target.value !== "mercadoria";
  if (caixa.disabled) caixa.checked = false;
});

// A descrição só é pedida quando a API diz que a unidade não existe; mudar a unidade volta a escondê-la.
function pedirDescricaoUnidade(pedir) {
  const campo = $("#campoUnidadeDescricao"), caixa = $("#formArtigo").unidadeDescricao;
  campo.hidden = !pedir;
  caixa.required = pedir;
  if (pedir) caixa.focus(); else caixa.value = "";
}
$("#formArtigo").unidade.addEventListener("input", () => pedirDescricaoUnidade(false));

$("#formArtigo").addEventListener("submit", async (e) => {
  e.preventDefault();
  const pedido = dadosForm(e.target);
  if (pedido.precoUnitario !== undefined) pedido.precoUnitario = Number(pedido.precoUnitario);
  if (!confirm(`Vai GRAVAR o artigo ${pedido.artigo} (${TIPOS_ARTIGO[pedido.tipo]}, ${pedido.movimentaStock ? "movimenta" : "não movimenta"} stocks)${pedido.unidadeDescricao ? ` e CRIAR a unidade ${pedido.unidade} (${pedido.unidadeDescricao})` : ""} no PRIMAVERA. Continuar?`)) return;
  await ocupado(e.submitter, async () => {
    try {
      const r = await api("/api/artigos", { metodo: "POST", corpo: pedido });
      pedirDescricaoUnidade(false);
      $("#resArtigo").innerHTML =
        mensagem("ok", `Artigo ${r.artigo} gravado no PRIMAVERA${r.unidadeCriada ? `, com a unidade nova ${r.unidade}` : ""}.`, "Já pode ser usado no Criar documento.") +
        // Uma API antiga ignora o tipo e grava sempre com o tipo da configuração.
        (r.movimentaStock !== undefined ? "" : mensagem("aviso", "A API instalada está desatualizada: atualize-a no IIS e confirme no PRIMAVERA o tipo e o movimento de stocks deste artigo.")) +
        ficha([["Código", r.artigo], ["Tipo", TIPOS_ARTIGO[r.tipo]], ["Movimenta stocks", r.movimentaStock === undefined ? "" : r.movimentaStock ? "Sim" : "Não"], ["Descrição", r.descricao], ["Unidade", r.unidade], ["Código IVA", r.codIva], ["Preço (PVP1)", num(r.precoUnitario)]]);
    } catch (err) {
      if (err.codigo !== "unidade_inexistente") return mostrarErro("#resArtigo", err);
      if (pedido.unidadeDescricao) { $("#resArtigo").innerHTML = mensagem("erro", "A API instalada ainda não cria unidades: atualize-a no IIS. Nada foi gravado."); return; }
      $("#resArtigo").innerHTML = mensagem("aviso", `A unidade ${pedido.unidade} não existe no PRIMAVERA. Nada foi gravado.`,
        "Se está certa, escreva a descrição da unidade e grave outra vez: é criada com o artigo. Se foi engano, corrija a unidade.");
      pedirDescricaoUnidade(true);
    }
  });
});

// ---------- Arranque ----------
(function iniciar() {
  // ?api=https://xxxx.trycloudflare.com define o endereço da API (útil quando o túnel muda de endereço).
  // A chave nunca vai no endereço: está cifrada em ligacao.json.
  const params = new URLSearchParams(location.search);
  const apiParam = params.get("api");
  if (apiParam && /^https?:\/\//i.test(apiParam)) {
    urlProposto = apiParam.replace(/\/+$/, "");
    params.delete("api");
    history.replaceState(null, "", location.pathname + (params.toString() ? "?" + params : "") + location.hash);
  }

  for (const f of ["#formResumo", "#formExplorador"]) {
    $(`${f} [name="dataInicial"]`).value = inicioMes();
    $(`${f} [name="dataFinal"]`).value = hoje();
  }
  $('#formCriar [name="dataDoc"]').value = hoje();
  novoToken();
  adicionarLinha();

  const vista = location.hash.substring(1);
  if (vista && $("#vista-" + vista)) irPara(vista);
  carregarLigacao().catch((err) => {
    mostrarEntrada(false);
    if (err.estado !== 401) mostrarErro("#resLigacao", err);
    irPara("ligacao");
  });
})();
