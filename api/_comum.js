"use strict";

/* Código comum às funções do servidor: sessão, cifra e leitura/gravação de ligacao.json.
   Os ficheiros de api/ começados por "_" não são publicados como endereços. */

const crypto = require("node:crypto");
const fs = require("node:fs/promises");
const path = require("node:path");

const FICHEIRO = "ligacao.json";
const LOCAL = path.join(__dirname, "..", FICHEIRO);
const DIAS_SESSAO = 365; // renovada a cada abertura; mudar a BALCAO_SENHA termina todas
const COOKIE = "balcao_sessao";

class Falha extends Error {
  constructor(estado, mensagem) { super(mensagem); this.estado = estado; }
}

function ambiente(nome, minimo) {
  const v = process.env[nome] || "";
  if (v.length < minimo) throw new Falha(500, `Falta configurar ${nome} no servidor do Balcão (mínimo ${minimo} caracteres).`);
  return v;
}
const segredo = () => ambiente("BALCAO_SEGREDO", 32);
const senhaAcesso = () => ambiente("BALCAO_SENHA", 12);

const derivar = (uso, extra = "") => crypto.createHmac("sha256", segredo()).update(`${uso}\0${extra}`).digest();
const iguais = (a, b) => {
  const h = (v) => crypto.createHash("sha256").update(v).digest();
  return crypto.timingSafeEqual(h(a), h(b));
};

// ---------- Cifra (AES-256-GCM) ----------
function cifrar(ligacao) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv("aes-256-gcm", derivar("cifra"), iv);
  const dados = Buffer.concat([c.update(JSON.stringify(ligacao), "utf8"), c.final()]);
  return JSON.stringify({
    versao: 1, algoritmo: "aes-256-gcm",
    iv: iv.toString("base64"), etiqueta: c.getAuthTag().toString("base64"), dados: dados.toString("base64"),
  }, null, 2) + "\n";
}

function decifrar(texto) {
  try {
    const f = JSON.parse(texto);
    if (f.dados === "") return null; // ficheiro ainda por preencher
    const d = crypto.createDecipheriv("aes-256-gcm", derivar("cifra"), Buffer.from(f.iv, "base64"), { authTagLength: 16 });
    d.setAuthTag(Buffer.from(f.etiqueta, "base64"));
    return JSON.parse(Buffer.concat([d.update(Buffer.from(f.dados, "base64")), d.final()]).toString("utf8"));
  } catch (e) {
    if (e instanceof Falha) throw e;
    throw new Falha(500, `Não foi possível decifrar ${FICHEIRO}: o BALCAO_SEGREDO não é o que o cifrou, ou o ficheiro está danificado.`);
  }
}

// ---------- Ficheiro: GitHub (Vercel) ou disco (local) ----------
async function github(metodo, corpo) {
  const repo = process.env.GITHUB_REPO || "SimaoBrandao/BalcaoVendas";
  const ramo = process.env.GITHUB_BRANCH || "main";
  const url = `https://api.github.com/repos/${repo}/contents/${FICHEIRO}`;
  let resp;
  try {
    resp = await fetch(metodo === "GET" ? `${url}?ref=${encodeURIComponent(ramo)}` : url, {
      method: metodo,
      cache: "no-store",
      headers: {
        Authorization: `Bearer ${process.env.GITHUB_TOKEN}`,
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "balcao-vendas",
      },
      body: corpo ? JSON.stringify({ ...corpo, branch: ramo }) : undefined,
    });
  } catch { throw new Falha(502, "Não foi possível contactar o GitHub."); }
  if (metodo === "GET" && resp.status === 404) return null;
  if (resp.status === 409 || resp.status === 422) throw new Falha(409, "O ficheiro foi alterado ao mesmo tempo por outra pessoa. Tente outra vez.");
  if (!resp.ok) throw new Falha(502, `O GitHub recusou o acesso ao ficheiro (HTTP ${resp.status}). Verifique o GITHUB_TOKEN e a permissão Contents (leitura e escrita).`);
  return resp.json();
}

function usarGithub() {
  if (process.env.GITHUB_TOKEN) return true;
  if (process.env.VERCEL) throw new Falha(500, "Falta configurar GITHUB_TOKEN na Vercel.");
  return false;
}

// Devolve { ligacao, sha }; ligacao é null se ainda não houver nada gravado.
async function ler() {
  if (usarGithub()) {
    const f = await github("GET");
    return f ? { ligacao: decifrar(Buffer.from(f.content, "base64").toString("utf8")), sha: f.sha } : { ligacao: null };
  }
  let texto;
  try { texto = await fs.readFile(LOCAL, "utf8"); }
  catch (e) { if (e.code === "ENOENT") return { ligacao: null }; throw e; }
  return { ligacao: decifrar(texto) };
}

async function gravar(ligacao, sha) {
  const texto = cifrar(ligacao);
  if (usarGithub()) {
    await github("PUT", { message: "Atualizar ligação do Balcão (cifrada)", content: Buffer.from(texto).toString("base64"), sha });
    return;
  }
  await fs.writeFile(LOCAL + ".tmp", texto);
  await fs.rename(LOCAL + ".tmp", LOCAL);
}

// ---------- Sessão (cookie assinado, inacessível ao JavaScript da página) ----------
const assinar = (expira) => derivar("sessao", `${senhaAcesso()}\0${expira}`).toString("base64url");

const hostLocal = (req) => /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.host || "");

// No servidor.js, que só aceita ligações do próprio computador, não é pedida senha.
const semSenha = (req) => process.env.BALCAO_LOCAL === "1" && !process.env.VERCEL && hostLocal(req);

function cookie(req, valor, segundos) {
  const local = hostLocal(req);
  return `${COOKIE}=${valor}; Path=/api; HttpOnly; SameSite=Strict; Max-Age=${segundos}${local ? "" : "; Secure"}`;
}
function cookieSessao(req) {
  const expira = Date.now() + DIAS_SESSAO * 86400e3;
  return cookie(req, `${expira}.${assinar(expira)}`, DIAS_SESSAO * 86400);
}
const cookieFim = (req) => cookie(req, "", 0);

function exigirSessao(req) {
  if (semSenha(req)) return;
  const m = new RegExp(`(?:^|;\\s*)${COOKIE}=(\\d+)\\.([\\w-]+)`).exec(req.headers.cookie || "");
  if (!m || Number(m[1]) < Date.now() || !iguais(m[2], assinar(m[1]))) throw new Falha(401, "Entre com a senha do Balcão.");
}

// ---------- HTTP ----------
async function lerCorpo(req) {
  try {
    let c = req.body; // a Vercel já o entrega lido
    if (c === undefined) {
      let texto = "";
      for await (const parte of req) { texto += parte; if (texto.length > 10000) throw new Error(); }
      c = texto;
    }
    if (typeof c === "string") c = JSON.parse(c);
    if (!c || typeof c !== "object") throw new Error();
    return c;
  } catch { throw new Falha(400, "Pedido inválido."); }
}

function responder(res, estado, corpo) {
  res.statusCode = estado;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(corpo));
}

// metodos: { GET: async (req, res) => corpo, ... }
const funcao = (metodos) => async (req, res) => {
  try {
    if (!Object.hasOwn(metodos, req.method)) throw new Falha(405, "Método não permitido.");
    responder(res, 200, await metodos[req.method](req, res));
  } catch (e) {
    if (!(e instanceof Falha)) console.error(e);
    responder(res, e instanceof Falha ? e.estado : 500, { mensagem: e instanceof Falha ? e.message : "Erro interno do Balcão." });
  }
};

module.exports = { Falha, funcao, lerCorpo, ler, gravar, exigirSessao, semSenha, cookieSessao, cookieFim, senhaAcesso, iguais };
