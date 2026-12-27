"use strict";

const { Falha, funcao, lerCorpo, ler, gravar, exigirSessao, semSenha, cookieSessao } = require("./_comum.js");

module.exports = funcao({
  // Consultar
  async GET(req, res) {
    exigirSessao(req);
    if (!semSenha(req)) res.setHeader("Set-Cookie", cookieSessao(req)); // renova a sessão
    const { ligacao } = await ler();
    return { url: ligacao?.url || "", chave: ligacao?.chave || "", semSenha: semSenha(req) };
  },
  // Gravar ou alterar. Sem chave no pedido, mantém a que está no ficheiro.
  async PUT(req) {
    exigirSessao(req);
    const pedido = await lerCorpo(req);
    const { ligacao, sha } = await ler();

    let url;
    try { url = new URL(pedido.url); } catch { throw new Falha(400, "Endereço da API inválido."); }
    if (!/^https?:$/.test(url.protocol)) throw new Falha(400, "O endereço da API tem de começar por http:// ou https://.");
    const nova = {
      url: String(pedido.url).trim().replace(/\/+$/, ""),
      chave: (typeof pedido.chave === "string" && pedido.chave.trim()) || ligacao?.chave || "",
    };
    if (!nova.chave) throw new Falha(400, "Indique a chave da API.");
    if (!/^[\x21-\x7e]+$/.test(nova.chave)) throw new Falha(400, "A chave da API tem caracteres inválidos.");

    if (nova.url !== ligacao?.url || nova.chave !== ligacao?.chave) await gravar(nova, sha);
    return nova;
  },
});
