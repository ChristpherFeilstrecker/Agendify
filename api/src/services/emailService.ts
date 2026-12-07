/**
 * Envio de e-mail transacional (hoje: link de redefinição de senha).
 *
 * Provedor: Resend (https://resend.com), plano gratuito de
 * 3.000 e-mails/mês. Configure no servidor:
 *   RESEND_API_KEY  chave da API do Resend
 *   EMAIL_FROM      remetente, ex.: PlinWeb <nao-responda@pw.tec.br>
 *                   (o domínio precisa estar verificado no Resend;
 *                   para teste, onboarding@resend.dev só entrega
 *                   para o e-mail dono da conta Resend)
 *
 * Sem RESEND_API_KEY, nenhum e-mail sai: o conteúdo é registrado
 * no log do servidor para o dono testar o fluxo (modo de teste).
 * Em produção com clientes reais, configure a chave — o link de
 * redefinição não deve viver em log.
 */

export async function enviarEmail(dados: { para: string; assunto: string; texto: string }): Promise<{ enviado: boolean }> {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  // Reconstrói o remetente a partir do e-mail extraído: protege contra
  // espaços/caracteres invisíveis vindos do painel de variáveis.
  const bruto = (process.env.EMAIL_FROM || 'PlinWeb <onboarding@resend.dev>').trim().replace(/^["']|["']$/g, '');
  // Extrai o e-mail de qualquer formato (com ou sem < >, mesmo sem o > final)
  // e reconstrói o remetente sempre válido: "PlinWeb <email>".
  const emailExtraido = bruto.match(/[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+/)?.[0] ?? 'onboarding@resend.dev';
  const from = `PlinWeb <${emailExtraido}>`;
  if (!apiKey) {
    console.log(`[email:modo-teste] Para: ${dados.para} | Assunto: ${dados.assunto}\n${dados.texto}`);
    return { enviado: false };
  }
  const resposta = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from, to: [dados.para], subject: dados.assunto, text: dados.texto }),
  });
  if (!resposta.ok) {
    const detalhe = await resposta.text().catch(() => '');
    throw new Error(`Falha ao enviar e-mail (${resposta.status}): ${detalhe.slice(0, 200)}`);
  }
  return { enviado: true };
}

export async function enviarLinkRedefinicao(para: string, link: string, contexto: string): Promise<void> {
  await enviarEmail({
    para,
    assunto: 'Redefinir sua senha do PlinWeb',
    texto: [
      `Olá! Recebemos um pedido para redefinir a senha ${contexto}.`,
      '',
      'Para criar uma nova senha, abra este link (válido por 1 hora):',
      link,
      '',
      'Se não foi você que pediu, ignore este e-mail: sua senha continua a mesma.',
    ].join('\n'),
  });
}
