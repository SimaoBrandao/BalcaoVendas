"use strict";

/* Grava o endereço e a chave da API em ligacao.json.
   - Na Vercel: grava por commit no GitHub (variáveis GITHUB_TOKEN e BALCAO_SENHA).
   - Neste computador: "node api/ligacao.js" abre o Balcão em http://localhost:5500 e grava no próprio ficheiro. */

const crypto = require("node:crypto");
const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");

const RAIZ = path.join(__dirname, "..");
const LOCAL = require.main === module;

class Falha extends Error {
  constructor(estado, mensagem) { super(mensagem); this.estado = estado; }
}

async function lerCorpo(req) {
  // Obriga o browser a pedir autorização (CORS) se o pedido vier de outro site.
  if (!/^application\/json\b/i.test(req.headers["content-type"] || "")) throw new Falha(415, "Pedido inválido.");
  try {
    let c = req.body; // a Vercel já o entrega lido
    if (c === undefined) {
      c = "";
      for await (const parte of req) { c += parte; if (c.length > 10000) throw new Error(); }
    }
    if (typeof c === "string") c = JSON.parse(c);
    if (!c || typeof c !== "object") throw new Error();
    return c;
  } catch { throw new Falha(400, "Pedido inválido."); }
}

function validar({ url, chave }) {
  let u;
  try { u = new URL(url); } catch { throw new Falha(400, "Endereço da API inválido."); }
  if (!/^https?:$/.test(u.protocol)) throw new Falha(400, "O endereço da API tem de começar por http:// ou https://.");
  if (typeof chave !== "string" || !/^[\x21-\x7e]+$/.test(chave.trim())) throw new Falha(400, "Indique uma chave da API válida.");
  return { url: String(url).trim().replace(/\/+$/, ""), chave: chave.trim() };
}

// Na Vercel qualquer pessoa chega a este endereço: só grava quem souber a senha.
async function exigirSenha(senha) {
  const certa = process.env.BALCAO_SENHA || "";
  if (!process.env.GITHUB_TOKEN || certa.length < 12)
    throw new Falha(500, "Para gravar pelo site, crie na Vercel as variáveis GITHUB_TOKEN e BALCAO_SENHA (mínimo 12 caracteres) e publique de novo.");
  if (!senha) throw new Falha(401, "Para gravar, indique a senha.");
  const h = (v) => crypto.createHash("sha256").update(String(v)).digest();
  if (!crypto.timingSafeEqual(h(senha), h(certa))) {
    await new Promise((ok) => setTimeout(ok, 1000)); // atrasa tentativas em série
    throw new Falha(401, "Senha errada.");
  }
}

async function github(metodo, corpo) {
  const repo = process.env.GITHUB_REPO || "SimaoBrandao/BalcaoVendas";
  const ramo = process.env.GITHUB_BRANCH || "main";
  const url = `https://api.github.com/repos/${repo}/contents/ligacao.json`;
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
  if (resp.status === 409) throw new Falha(409, "O ficheiro foi alterado ao mesmo tempo por outra pessoa. Tente outra vez.");
  if (!resp.ok) throw new Falha(502, `O GitHub recusou a gravação (HTTP ${resp.status}). Verifique se o GITHUB_TOKEN pode ler e gravar (Contents) no repositório.`);
  return resp.json();
}

async function gravar(ligacao) {
  const texto = JSON.stringify(ligacao, null, 2) + "\n";
  if (LOCAL) return fs.writeFileSync(path.join(RAIZ, "ligacao.json"), texto);
  const content = Buffer.from(texto).toString("base64");
  const atual = await github("GET");
  if (atual && String(atual.content).replace(/\s/g, "") === content) return; // nada mudou
  await github("PUT", { message: "Atualizar ligação do Balcão", content, sha: atual?.sha });
}

async function funcao(req, res) {
  let estado = 200, corpo;
  try {
    if (req.method !== "PUT") throw new Falha(405, "Método não permitido.");
    const pedido = await lerCorpo(req);
    if (!LOCAL) await exigirSenha(pedido.senha);
    corpo = validar(pedido);
    await gravar(corpo);
  } catch (e) {
    if (!(e instanceof Falha)) console.error(e);
    estado = e instanceof Falha ? e.estado : 500;
    corpo = { mensagem: e instanceof Falha ? e.message : "Não foi possível gravar o ficheiro." };
  }
  res.statusCode = estado;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(corpo));
}

module.exports = funcao;

if (LOCAL) {
  const TIPOS = { "index.html": "text/html", "app.js": "text/javascript", "styles.css": "text/css", "ligacao.json": "application/json" };
  const porta = Number(process.env.PORT) || 5500;
  http.createServer((req, res) => {
    // Só aceita o próprio computador, mesmo que outro nome aponte para 127.0.0.1.
    if (!/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.host || "")) { res.statusCode = 403; return res.end(); }
    const caminho = req.url.split("?")[0];
    if (caminho === "/api/ligacao") return funcao(req, res);
    const ficheiro = caminho === "/" ? "index.html" : caminho.slice(1);
    if (!Object.hasOwn(TIPOS, ficheiro)) { res.statusCode = 404; return res.end("Não encontrado"); }
    res.setHeader("Content-Type", `${TIPOS[ficheiro]}; charset=utf-8`);
    res.setHeader("Cache-Control", "no-cache");
    res.end(fs.readFileSync(path.join(RAIZ, ficheiro)));
  }).listen(porta, "127.0.0.1", () => console.log(`Balcão em http://localhost:${porta}`));
}
