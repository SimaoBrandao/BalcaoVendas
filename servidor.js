"use strict";

/* Servidor local do Balcão: node servidor.js → http://localhost:5500
   Serve a página e as mesmas funções api/ que correm na Vercel (onde este ficheiro não é usado). */

const crypto = require("node:crypto");
const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");

const ENV = path.join(__dirname, ".env");
if (!fs.existsSync(ENV)) {
  fs.writeFileSync(ENV,
    "# Segredos do Balcão. NUNCA enviar para o Git. Na Vercel, criar variáveis com os mesmos nomes e valores.\n" +
    "# Cifra ligacao.json: se mudar ou se perder, é preciso apagar esse ficheiro e gravar a chave de novo.\n" +
    `BALCAO_SEGREDO=${crypto.randomBytes(32).toString("hex")}\n` +
    "# Senha para entrar no Balcão (mínimo 12 caracteres). Pode trocá-la.\n" +
    `BALCAO_SENHA=${crypto.randomBytes(12).toString("base64url")}\n`);
  console.log(`Criado ${ENV} com a senha de acesso ao Balcão.`);
}
process.loadEnvFile(ENV);
process.env.BALCAO_LOCAL = "1"; // neste computador não pede senha

// Só estes ficheiros são servidos (nunca .env, .git ou ligacao.json).
const PAGINA = {
  "/": ["index.html", "text/html"],
  "/index.html": ["index.html", "text/html"],
  "/app.js": ["app.js", "text/javascript"],
  "/styles.css": ["styles.css", "text/css"],
};
const FUNCOES = { "/api/sessao": require("./api/sessao.js"), "/api/ligacao": require("./api/ligacao.js") };

const porta = Number(process.env.PORT) || 5500;
http.createServer((req, res) => {
  const caminho = req.url.split("?")[0];
  if (Object.hasOwn(FUNCOES, caminho)) return FUNCOES[caminho](req, res);
  if (!Object.hasOwn(PAGINA, caminho)) { res.statusCode = 404; return res.end("Não encontrado"); }
  const [ficheiro, tipo] = PAGINA[caminho];
  res.setHeader("Content-Type", `${tipo}; charset=utf-8`);
  res.setHeader("Cache-Control", "no-cache");
  res.end(fs.readFileSync(path.join(__dirname, ficheiro)));
}).listen(porta, "127.0.0.1", () => console.log(`Balcão em http://localhost:${porta}`));
