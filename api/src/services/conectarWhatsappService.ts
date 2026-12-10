import { db } from './empresaService';
import { env } from '../config/env';
import { unavailable } from '../utils/errors';

/**
 * Conexão do WhatsApp da empresa pelo Embedded Signup da Meta
 * (coexistência: o número continua no WhatsApp Business do
 * celular e o sistema passa a responder junto).
 *
 * Fluxo: o painel abre a janela da Meta (FB.login com o
 * config_id de coexistência), o dono entra com o Facebook dele
 * e confirma o código no WhatsApp Business. A janela devolve
 * um código + phone_number_id + waba_id; aqui trocamos o
 * código por token, assinamos o app na WABA, criamos os
 * templates do salão e guardamos a conexão.
 */

const GRAPH = `https://graph.facebook.com/${env.whatsappGraphVersion}`;

interface TemplateSalao {
  name: string;
  category: 'UTILITY' | 'MARKETING';
  body: string;
  examples: string[];
  buttons?: string[];
}

const TEMPLATES_SALAO: TemplateSalao[] = [
  {
    name: 'confirmacao_agendamento',
    category: 'UTILITY',
    body: 'Olá, {{1}}! Seu horário está confirmado: {{2}} com {{3}}, dia {{4}}, no {{5}}. Se precisar remarcar, é só chamar a gente por aqui.',
    examples: ['Maria', 'Corte feminino', 'Ana', '12/12, 14:30', 'Salão da Ana'],
    buttons: ['Confirmar presença', 'Não fui eu'],
  },
  {
    name: 'lembrete_agendamento',
    category: 'UTILITY',
    body: 'Olá, {{1}}! Passando para lembrar do seu horário: {{2}} com {{3}}, dia {{4}}, no {{5}}. Te esperamos! Se precisar cancelar, avisa a gente por aqui.',
    examples: ['Maria', 'Corte feminino', 'Ana', '12/12, 14:30', 'Salão da Ana'],
    buttons: ['Confirmar presença', 'Preciso cancelar'],
  },
  {
    name: 'oferta_vaga',
    category: 'UTILITY',
    body: 'Oi, {{1}}! Abriu um horário: {{2}} com {{3}}, {{4}}. Quer ficar com ele? Responda em até 30 minutos. O {{5}} te espera!',
    examples: ['Maria', 'Corte feminino', 'Ana', '12/12, 14:30', 'Salão da Ana'],
    buttons: ['Quero esse horário', 'Não quero'],
  },
  {
    name: 'aniversario_cliente',
    category: 'MARKETING',
    body: 'Oi {{1}}! 🎉 Feliz aniversário! O {{2}} te deseja um dia maravilhoso. {{3}} É só responder esta mensagem que a gente te ajuda a agendar. 💜',
    examples: ['Maria', 'Salão da Ana', 'Que tal se presentear com um horário essa semana?'],
  },
  {
    name: 'retorno_cliente',
    category: 'MARKETING',
    body: 'Oi {{1}}! Sentimos sua falta aqui no {{3}} 💜 Já faz um tempo desde o seu último {{2}}. {{4}} É só responder por aqui ou usar nosso link de agendamento.',
    examples: ['Maria', 'Corte feminino', 'Salão da Ana', 'Que tal agendar de novo?'],
  },
  {
    name: 'avaliacao_google',
    category: 'MARKETING',
    body: 'Oi {{1}}! Obrigado pela visita ao {{3}} 💜 Sua opinião ajuda muito o nosso trabalho. Pode deixar uma avaliação rapidinha neste link: {{2}} — leva menos de 1 minuto. Agradecemos de coração!',
    examples: ['Maria', 'https://g.page/r/exemplo/review', 'Salão da Ana'],
  },
];

async function graphJson(path: string, token: string, init?: RequestInit): Promise<{ ok: boolean; corpo: Record<string, unknown> }> {
  const resp = await fetch(`${GRAPH}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
  });
  const corpo = (await resp.json().catch(() => ({}))) as Record<string, unknown>;
  return { ok: resp.ok, corpo };
}

function mensagemErroMeta(corpo: Record<string, unknown>, padrao: string): string {
  const erro = (corpo.error ?? {}) as { message?: string; code?: number };
  if (erro.code === 3441107 || /tech provider|embedded signup/i.test(String(erro.message ?? ''))) {
    return 'A Meta ainda está liberando esse recurso para a PlinWeb. Tente novamente em alguns dias.';
  }
  return erro.message ?? padrao;
}

export interface ResultadoConexao {
  telefone: string;
  nome_exibicao: string | null;
  templates_criados: string[];
  templates_existentes: string[];
}

export async function conectarEmpresaWhatsapp(
  empresaId: string,
  dados: { code: string; phoneNumberId: string; wabaId: string },
): Promise<ResultadoConexao> {
  if (!env.metaAppSecret) {
    throw unavailable('Conexão de WhatsApp ainda não configurada no servidor (META_APP_SECRET).');
  }
  // 1) Troca o código da janela da Meta por token da conta do dono.
  const troca = await graphJson(
    `/oauth/access_token?client_id=${env.metaAppId}&client_secret=${env.metaAppSecret}&code=${encodeURIComponent(dados.code)}`,
    '',
  );
  const token = String((troca.corpo as { access_token?: string }).access_token ?? '');
  if (!troca.ok || !token) throw unavailable(mensagemErroMeta(troca.corpo, 'A Meta não aceitou a conexão. Tente de novo.'));

  // 2) Dados do número (telefone de exibição e nome).
  const numero = await graphJson(`/${dados.phoneNumberId}?fields=display_phone_number,verified_name`, token);
  const telefoneExibicao = String((numero.corpo as { display_phone_number?: string }).display_phone_number ?? '');
  const nomeExibicao = ((numero.corpo as { verified_name?: string }).verified_name ?? null) as string | null;
  const telefoneDigitos = telefoneExibicao.replace(/\D/g, '');

  // 3) Assina o app na WABA (webhook passa a receber as mensagens).
  await graphJson(`/${dados.wabaId}/subscribed_apps`, token, { method: 'POST', body: JSON.stringify({}) });

  // 4) Cria os templates do salão (os que já existirem são ignorados).
  const criados: string[] = [];
  const existentes: string[] = [];
  for (const tpl of TEMPLATES_SALAO) {
    const components: Record<string, unknown>[] = [
      { type: 'BODY', text: tpl.body, example: { body_text: [tpl.examples] } },
    ];
    if (tpl.buttons?.length) {
      components.push({ type: 'BUTTONS', buttons: tpl.buttons.map((text) => ({ type: 'QUICK_REPLY', text })) });
    }
    const resp = await graphJson(`/${dados.wabaId}/message_templates`, token, {
      method: 'POST',
      body: JSON.stringify({ name: tpl.name, language: 'pt_BR', category: tpl.category, components }),
    });
    if (resp.ok) criados.push(tpl.name);
    else existentes.push(tpl.name);
  }

  // 5) Guarda a conexão (token da conta do dono, script 65) e o telefone.
  const agora = new Date().toISOString();
  const base = {
    empresa_id: empresaId,
    provedor: 'meta_cloud',
    meta_phone_number_id: dados.phoneNumberId,
    meta_waba_id: dados.wabaId,
    status: 'conectado',
    conectado_em: agora,
    atualizado_em: agora,
  };
  const { error } = await db()
    .from('whatsapp_conexoes')
    .upsert({ ...base, meta_access_token: token }, { onConflict: 'empresa_id' });
  if (error) {
    // Sem o script 65 (coluna do token): guarda sem o token; o
    // envio usa o token da plataforma até o script rodar.
    const { error: erro2 } = await db().from('whatsapp_conexoes').upsert(base, { onConflict: 'empresa_id' });
    if (erro2) throw erro2;
  }
  if (telefoneDigitos) {
    await db().from('empresas').update({ whatsapp_telefone: telefoneDigitos }).eq('id', empresaId);
  }
  return { telefone: telefoneExibicao, nome_exibicao: nomeExibicao, templates_criados: criados, templates_existentes: existentes };
}
