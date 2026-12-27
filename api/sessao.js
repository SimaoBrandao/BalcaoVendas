"use strict";

const { Falha, funcao, lerCorpo, cookieSessao, cookieFim, senhaAcesso, iguais } = require("./_comum.js");

module.exports = funcao({
  // Entrar
  async POST(req, res) {
    const { senha } = await lerCorpo(req);
    if (typeof senha !== "string" || !iguais(senha, senhaAcesso())) {
      await new Promise((ok) => setTimeout(ok, 1000)); // atrasa tentativas em série
      throw new Falha(401, "Senha errada.");
    }
    res.setHeader("Set-Cookie", cookieSessao(req));
    return { ok: true };
  },
  // Sair
  async DELETE(req, res) {
    res.setHeader("Set-Cookie", cookieFim(req));
    return { ok: true };
  },
});
