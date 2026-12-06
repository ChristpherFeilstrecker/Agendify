# Domínio pw.tec.br — colocando no ar

Estado: pedido de registro nº 32815311 no Registro.br (2026-12-06), aguardando instruções de pagamento por e-mail. Pagar o Pix/boleto de R$ 40,00 assim que chegar; o domínio ativa após a confirmação do pagamento.

## Depois que o domínio ativar

### 1. Render — adicionar domínios personalizados
No painel do Render, em cada serviço, Settings → Custom Domains:

- Serviço web (`agendify-web-1fsi`): adicionar `pw.tec.br` e `www.pw.tec.br`.
- Serviço API (`agendify-api-vp5c`): adicionar `api.pw.tec.br`.

O Render mostra os registros DNS exatos para criar. Em geral:

- `www` → CNAME para `agendify-web-1fsi.onrender.com`
- `api` → CNAME para `agendify-api-vp5c.onrender.com`
- raiz `pw.tec.br` → registros A/ALIAS indicados pelo Render (ele fornece os IPs na tela)

### 2. Registro.br — apontar o DNS
Em registro.br → pw.tec.br → DNS, criar os registros acima. A propagação pode levar de minutos a algumas horas. O Render emite o certificado HTTPS automaticamente.

### 3. Render — trocar as URLs do sistema
Com o DNS respondendo, atualizar as variáveis (Environment) e fazer Manual Deploy:

- Web: `VITE_API_URL=https://api.pw.tec.br`
- API: `WEB_URL=https://pw.tec.br` e `CORS_ORIGIN=https://pw.tec.br`

(Atualizar também o `render.yaml` com esses valores para o Blueprint ficar coerente.)

### 4. Google — ser encontrado nas buscas
- Google Search Console: adicionar a propriedade `pw.tec.br` (verificação por DNS TXT no Registro.br) e enviar o sitemap `https://pw.tec.br/sitemap.xml`.
- Google Meu Negócio (Perfil da Empresa): criar o perfil da Plin Web com site pw.tec.br.
- Bing Webmaster Tools: importar do Search Console.

### 5. E-mail profissional (quando tiver)
- Criar caixas no domínio (ex.: contato@pw.tec.br) e trocar o contato da landing page.
- Resend: verificar o domínio pw.tec.br (registros SPF/DKIM no DNS) para os e-mails de redefinição de senha saírem de nao-responda@pw.tec.br.

### 6. pw.com.br (tentativa)
Conferir a lista do processo de liberação publicada em 07/12/2026; se pw.com.br estiver nela, candidatar-se na 1ª fase (gratuita) do processo de 09/12/2026. Se ganhar, apontar pw.com.br para o mesmo site.
