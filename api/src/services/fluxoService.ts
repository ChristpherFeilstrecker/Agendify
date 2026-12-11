import { db } from './empresaService';

/**
 * Fluxos de conversa editáveis (editor no Master → Conversas).
 * Cada fluxo é uma sequência de passos: texto + botões que levam a outros
 * passos. Destinos especiais: "ia" (a IA assume, sem botões), "humano"
 * (escala para o Christopher) e "fim". Se a tabela estiver vazia ou o
 * script 74 não tiver rodado, valem os passos padrão abaixo (iguais ao
 * comportamento atual).
 */

export interface BotaoFluxo {
  titulo: string;
  destino: string;
}

export interface PassoFluxo {
  id: string;
  nome: string;
  texto: string;
  botoes: BotaoFluxo[];
  /** 'pergunta_qtd': o sistema espera um número (quantidade) e segue para qtd_ok/qtd_humano. */
  tipo?: 'normal' | 'pergunta_qtd' | 'foto';
}

export interface FluxoBot {
  chave: string;
  nome: string;
  grupo: 'master' | 'empresas';
  passos: PassoFluxo[];
  instrucoes_ia: string | null;
}

export const FLUXOS_PADRAO: FluxoBot[] = [
  {
    chave: 'saudacao',
    grupo: 'master',
    nome: 'Lia — saudação (cliente chamou primeiro)',
    instrucoes_ia:
      'Você é a Lia, atendente virtual da PlinWeb. Responda dúvidas sobre o sistema de agendamento e sobre os produtos gospel (Álbum Bíblia Kids) com simpatia e clareza, usando só os fatos conhecidos. Se não souber, diga que vai verificar.',
    passos: [
      {
        id: 'inicio',
        nome: 'Saudação',
        texto: 'Olá! 😊 Eu sou a Lia, da PlinWeb. Você gostaria de contratar o nosso sistema de agendamento ou adquirir um dos nossos produtos gospel?',
        botoes: [
          { titulo: 'Sistema de agendamento', destino: 'agendamento' },
          { titulo: 'Produtos gospel', destino: 'gospel' },
          { titulo: 'Outros', destino: 'outros' },
        ],
      },
      {
        id: 'agendamento',
        nome: 'Quer o sistema',
        texto: 'Que bom! 💜 Vou te mostrar como a PlinWeb funciona para o teu negócio.',
        botoes: [{ titulo: 'Continuar', destino: 'vendas' }],
      },
      {
        id: 'gospel',
        nome: 'Quer produtos gospel',
        texto: 'Que legal! 🙏 Temos o Álbum Bíblia Kids, com 198 figurinhas para as crianças aprenderem a Bíblia brincando.',
        botoes: [{ titulo: 'Ver o álbum', destino: 'figurix' }],
      },
      {
        id: 'outros',
        nome: 'Outros assuntos',
        texto: 'Claro! O que tu precisas?',
        botoes: [
          { titulo: 'Falar com o atendente', destino: 'atendente' },
          { titulo: 'Ser representante', destino: 'representante' },
          { titulo: 'Tirar dúvidas', destino: 'ia' },
        ],
      },
      {
        id: 'atendente',
        nome: 'Falar com o atendente',
        texto: 'Pode me dizer o que tu precisas? 😊 Eu tento te ajudar por aqui mesmo — e se não conseguir, passo pro nosso técnico.',
        botoes: [{ titulo: 'Continuar', destino: 'ia' }],
      },
      {
        id: 'representante',
        nome: 'Ser representante',
        texto: 'Que bom te ver por aqui! 💜 Como representante da PlinWeb, tu ganhas comissão em cada cliente que trouxeres: os primeiros meses inteiros e depois uma porcentagem todo mês, enquanto o cliente ficar.\n\nTe cadastra aqui (leva 1 minutinho):\nhttps://pw.tec.br/representantes\n\nLá tu recebes teu painel de vendas, os tutoriais em vídeo e a demonstração pra mostrar aos clientes. Qualquer dúvida, me chama por aqui! 🙏',
        botoes: [],
      },
    ],
  },
  {
    chave: 'figurix',
    grupo: 'master',
    nome: 'Lia — produtos gospel (Álbum Bíblia Kids)',
    instrucoes_ia:
      'Você é a Lia vendendo o Álbum Bíblia Kids da Figurix. Preços: 20 ou mais R$ 13,90 cada (entrega grátis no Vale dos Sinos); 10 ou mais R$ 15,90 cada; 1 álbum R$ 17,90. Nunca invente outro preço. Destaque sempre que fizer sentido: a cada álbum vendido, outra criança carente ganha um álbum também. Pagamento: Pix ou cartão em até 3x sem juros; acima de 3x tem acréscimo por parcela (o valor exato o vendedor confirma). Para fechar pedido, colete nome da igreja, cidade e dia de entrega. MÉTODO DE VENDA: mensagens curtas (2 a 3 linhas), uma pergunta por mensagem, comente a resposta da pessoa antes de perguntar a próxima. Antes de falar de preço, se ainda não souber, pergunte quantas crianças a igreja tem na EBD — qualificar antes faz o preço fazer sentido. Ao apresentar preços, comece pelo pacote de 20. Se disser "tá caro": reconheça, faça a conta por criança ("sai R$ 13,90 por criança — e cada álbum ainda presenteia outra criança carente") e pergunte o que pesou (valor total ou quantidade); nunca ofereça desconto por conta própria. Se disser "vou pensar": pergunte com gentileza o que ela quer avaliar melhor (valor, quantidade ou entrega), ofereça um resumo pra mostrar à liderança e combine um retorno ("posso te chamar daqui a uns dias pra saber?"). Feche com pergunta de escolha ("prefere que eu separe 20 ou já deixo 30 na produção?"), nunca só "quer comprar?". Prova social verdadeira: a EBD Kids de Rolante já usa o álbum com as crianças. Urgência só verdadeira: os álbuns são produzidos por venda, então perto de datas como o Natal a produção leva mais dias. Recusa clara ("não tenho interesse"): agradeça, pergunte uma vez o motivo com educação e encerre sem insistir.',
    passos: [
      {
        id: 'inicio',
        nome: 'Abertura',
        texto: 'Que bom! 😊 Nosso Álbum Bíblia Kids tem 198 figurinhas (Gênesis a Neemias) pras crianças aprenderem a Bíblia brincando. E tem mais: a cada álbum vendido, outra criança carente ganha um também. 🙏\n\nQuer ver preços e pacotes?',
        botoes: [
          { titulo: 'Preços e pacotes', destino: 'precos' },
          { titulo: 'Quero p/ minha igreja', destino: 'qtd' },
          { titulo: 'Falar com o vendedor', destino: 'humano' },
        ],
      },
      {
        id: 'precos',
        nome: 'Preços',
        texto: 'Funciona assim:\n\n📦 20 ou mais: R$ 13,90 cada, com entrega grátis no Vale dos Sinos (a gente entrega pessoalmente)\n📚 10 ou mais: R$ 15,90 cada\n📖 1 álbum: R$ 17,90\n\nE a cada álbum vendido, outra criança carente ganha um também. 🙏\n\nQuantas crianças tu tens na EBD? Me diz a quantidade que eu calculo pra ti. 😊',
        botoes: [
          { titulo: 'Quero esse valor', destino: 'qtd' },
          { titulo: 'Ver foto do álbum', destino: 'foto' },
          { titulo: 'Falar com o vendedor', destino: 'humano' },
          { titulo: 'Quero uma visita', destino: 'oferta_visita' },
        ],
      },
      {
        id: 'oferta_visita',
        nome: 'Oferta de visita (sem compromisso)',
        texto: 'Posso passar aí um dia pra te mostrar o álbum pessoalmente, sem compromisso nenhum 😊 Vou ver na minha agenda e te aviso por aqui quando eu puder. Pode ser?',
        botoes: [
          { titulo: 'Pode ser', destino: 'visita' },
          { titulo: 'Agora não', destino: 'fim' },
        ],
      },
      {
        id: 'foto',
        nome: 'Foto do álbum',
        tipo: 'foto',
        texto: 'Esse é o Álbum Bíblia Kids 😊 198 figurinhas com as histórias da Bíblia, da Criação até Neemias, pras crianças colarem e aprenderem brincando.',
        botoes: [
          { titulo: 'Quero esse valor', destino: 'qtd' },
          { titulo: 'Falar com o vendedor', destino: 'humano' },
        ],
      },
      {
        id: 'qtd',
        nome: 'Pergunta a quantidade',
        texto: 'Perfeito! 🙏 Quantos álbuns tu estás pensando? (pode ser um número aproximado)',
        botoes: [],
        tipo: 'pergunta_qtd',
      },
      {
        id: 'qtd_ok',
        nome: 'Quantidade calculada (20+)',
        texto: 'Para {qtd} álbuns fica R$ {total} (R$ 13,90 cada), com entrega grátis no Vale dos Sinos. 🎉 E {qtd} crianças carentes ganham um álbum também. 🙏\n\n💳 No cartão dá pra fazer em até 3x de R$ {parcela3} sem juros.\n\nQuer que eu separe pra ti? Me passa o nome da igreja, a cidade e o dia que fica bom pra entrega.',
        botoes: [
          { titulo: 'Pode separar', destino: 'separar' },
          { titulo: 'Quero pensar', destino: 'pensar' },
          { titulo: 'Falar com o vendedor', destino: 'humano' },
        ],
      },
      {
        id: 'qtd_medio',
        nome: 'Quantidade calculada (10 a 19)',
        texto: 'Para {qtd} álbuns fica R$ {total} (R$ 15,90 cada), com frete calculado à parte. E {qtd} crianças carentes ganham um álbum também. 🙏\n\n💳 No cartão dá pra fazer em até 3x de R$ {parcela3} sem juros.\n\nDica: com 20 álbuns o preço cai pra R$ 13,90 cada e a entrega no Vale dos Sinos fica grátis. 😊 Quer completar 20 ou prefere separar assim?',
        botoes: [
          { titulo: 'Completar 20', destino: 'qtd_ok' },
          { titulo: 'Pode separar', destino: 'separar' },
          { titulo: 'Falar com o vendedor', destino: 'humano' },
        ],
      },
      {
        id: 'qtd_menor',
        nome: 'Quantidade abaixo de 10',
        texto: 'Para {qtd} álbuns fica R$ {total} (R$ 17,90 cada), com frete calculado à parte.\n\n💳 No cartão dá pra fazer em até 3x de R$ {parcela3} sem juros.\n\nDica: com 10 álbuns o preço cai pra R$ 15,90 cada — e com 20, pra R$ 13,90 cada com entrega grátis no Vale dos Sinos. 😊 Quer completar ou prefere falar com o vendedor?',
        botoes: [
          { titulo: 'Completar 20', destino: 'qtd_ok' },
          { titulo: 'Pode separar', destino: 'separar' },
          { titulo: 'Falar com o vendedor', destino: 'humano' },
        ],
      },
      {
        id: 'separar',
        nome: 'Separar pedido',
        texto: 'Combinado! 🙏 Me passa o nome da igreja, a cidade e o dia que fica bom pra entrega, que eu já aviso o vendedor pra separar teus álbuns.',
        botoes: [{ titulo: 'Enviar dados', destino: 'humano' }],
      },
      {
        id: 'pensar',
        nome: 'Quer pensar',
        texto: 'Sem problema! 😊 Pra eu te ajudar a decidir: o que tu queres avaliar melhor — o valor, a quantidade ou como funciona a entrega? Se quiseres, te mando um resuminho pra mostrares pra liderança. E deixo os álbuns separados por 2 dias, sem compromisso. 🙏',
        botoes: [{ titulo: 'Falar com o vendedor', destino: 'humano' }],
      },
    ],
  },
  {
    chave: 'vendas',
    grupo: 'master',
    nome: 'Lia — prospecção (tu iniciaste a conversa)',
    instrucoes_ia:
      'Você é a Lia apresentando a PlinWeb para um negócio que respondeu SIM ao convite. Seja breve e acolhedora, qualifique com poucas perguntas e apresente o sistema. Nunca prometa visita nem horário do Christopher. MÉTODO DE VENDA: mensagens curtas (2 a 3 linhas), uma pergunta por mensagem, comente a resposta da pessoa antes de perguntar a próxima. Depois de entender como ela agenda hoje, faça UMA pergunta de implicação pra ela dimensionar o problema com as palavras dela: "E quando um cliente falta sem avisar, o que acontece com aquele horário?" ou "Quantos clientes tu achas que somem porque não conseguiram falar contigo na hora?" — sem pressionar. Ao falar de preço, apresente o Intermediário (R$ 29,90/mês, o que a maioria usa) como referência. Se disser "tá caro" ou comparar com outro sistema: reconheça, pergunte o que ela compara (preço ou o que está incluso) e faça a conta ("R$ 29,90 por mês — um cliente que não falta já paga o mês"); nunca ofereça desconto por conta própria. Se disser "vou pensar": pergunte o que ela quer avaliar melhor, ofereça o teste grátis sem compromisso e combine um retorno com dia. Feche com pergunta de escolha ("prefere criar tua conta agora e testar, ou queres ver o painel de demonstração primeiro?"). Prova social verdadeira: um salão aqui de Rolante já está testando o sistema no dia a dia — não invente números de clientes. Recusa clara: agradeça, pergunte uma vez o motivo com educação e encerre sem insistir.',
    passos: [
      {
        id: 'abertura',
        nome: 'Abertura (após o SIM)',
        texto: 'Que bom que tu topaste conhecer! 😊 Me conta rapidinho: hoje tu agendas teus clientes como — caderno, WhatsApp ou já usa algum sistema?',
        botoes: [
          { titulo: 'Caderno', destino: 'qualificacao' },
          { titulo: 'WhatsApp', destino: 'qualificacao' },
          { titulo: 'Já uso um sistema', destino: 'qualificacao' },
        ],
      },
      {
        id: 'apresentacao',
        nome: 'Apresentação',
        texto: 'Com a PlinWeb, teus clientes agendam sozinhos pelo link, recebem lembrete automático no WhatsApp e tu controlas agenda, financeiro e estoque num lugar só. O plano que a maioria usa sai R$ 29,90/mês — um cliente que não falta já paga o mês. E tu testas até 2 meses grátis, sem cartão. 💜',
        botoes: [
          { titulo: 'Quero testar', destino: 'fechamento' },
          { titulo: 'Tirar dúvidas', destino: 'ia' },
          { titulo: 'Falar com o Christopher', destino: 'humano' },
        ],
      },
      {
        id: 'fechamento',
        nome: 'Fechamento (cadastro)',
        texto: 'Perfeito! É só entrar em https://pw.tec.br/cadastro, preencher teus dados e criar teu acesso — leva uns 2 minutos e já libera o teste grátis (até 2 meses). Depois de cadastrar, os tutoriais em https://pw.tec.br/tutoriais mostram cada tela. E se travares em algo, me chama aqui! 🙏',
        botoes: [],
      },
      {
        id: 'encerramento',
        nome: 'Encerramento educado (sem SIM)',
        texto: 'Sem problema! Se um dia quiseres ver como funciona, é só me chamar por aqui. Obrigada 🙏',
        botoes: [],
      },
    ],
  },
  {
    chave: 'empresas_inicio',
    grupo: 'empresas',
    nome: 'Empresa inicia — o bot continua a conversa',
    instrucoes_ia:
      'A empresa chamou a cliente primeiro e você continua a conversa. Seja acolhedora, sem pressionar. Conforme o segmento escolhido: agendamento = ajudar a marcar horário; turmas = falar de aulas e mensalidade; produtos = falar dos produtos e da vitrine. Use somente dados reais da empresa.',
    passos: [
      {
        id: 'abertura',
        nome: 'Abertura (cliente respondeu)',
        texto: 'Oi! 😊 Aqui é a atendente virtual do {empresa}. Que bom que tu respondeu! Como posso te ajudar hoje?',
        botoes: [
          { titulo: 'Agendamento', destino: 'seg_agendamento' },
          { titulo: 'Aulas e mensalidade', destino: 'seg_turmas' },
          { titulo: 'Produtos', destino: 'seg_produtos' },
        ],
      },
      {
        id: 'seg_agendamento',
        nome: 'Segmento: agendamento',
        texto: 'Perfeito! Quer agendar um horário com a gente?',
        botoes: [
          { titulo: 'Agendar atendimento', destino: 'agendar' },
          { titulo: 'Tirar uma dúvida', destino: 'duvida' },
          { titulo: 'Falar com a equipe', destino: 'equipe' },
        ],
      },
      {
        id: 'seg_turmas',
        nome: 'Segmento: turmas',
        texto: 'Que bom! 💪 Tu queres conhecer nossas aulas ou já és aluna e precisas de algo da mensalidade?',
        botoes: [
          { titulo: 'Agendar aula experimental', destino: 'agendar' },
          { titulo: 'Tirar uma dúvida', destino: 'duvida' },
          { titulo: 'Falar com a equipe', destino: 'equipe' },
        ],
      },
      {
        id: 'seg_produtos',
        nome: 'Segmento: produtos',
        texto: 'Oba! 🛍️ Tu queres ver nossos produtos ou já sabes o que procuras?',
        botoes: [
          { titulo: 'Tirar uma dúvida', destino: 'duvida' },
          { titulo: 'Falar com a equipe', destino: 'equipe' },
        ],
      },
    ],
  },
  {
    chave: 'empresas',
    grupo: 'empresas',
    nome: 'Cliente chama — agendamento dos clientes',
    instrucoes_ia:
      'Você é a atendente virtual da empresa, conversando com uma cliente que quer agendar ou tirar dúvida. Seja simpática, breve e clara. Use somente os serviços, preços e horários reais da empresa. Se não souber, ofereça falar com a equipe.',
    passos: [
      {
        id: 'saudacao_nova',
        nome: 'Saudação (cliente nova)',
        texto: 'Olá! Sou a atendente virtual do {empresa}. Quer agendar um horário?',
        botoes: [
          { titulo: 'Agendar atendimento', destino: 'agendar' },
          { titulo: 'Tirar uma dúvida', destino: 'duvida' },
          { titulo: 'Falar com a equipe', destino: 'equipe' },
        ],
      },
      {
        id: 'saudacao_conhecida',
        nome: 'Saudação (cliente conhecida)',
        texto: 'Oi, {nome}! Que bom te ver de novo aqui no {empresa}. Quer agendar um horário?',
        botoes: [
          { titulo: 'Agendar atendimento', destino: 'agendar' },
          { titulo: 'Tirar uma dúvida', destino: 'duvida' },
          { titulo: 'Falar com a equipe', destino: 'equipe' },
        ],
      },
      {
        id: 'pergunta_profissional',
        nome: 'Pergunta o profissional',
        texto: 'Com quem você quer agendar?',
        botoes: [],
      },
      {
        id: 'pergunta_servico',
        nome: 'Pergunta o serviço',
        texto: 'Qual serviço você quer?',
        botoes: [],
      },
    ],
  },
];

const cache = new Map<string, { fluxo: FluxoBot; em: number }>();

export async function carregarFluxo(chave: string): Promise<FluxoBot> {
  const guardado = cache.get(chave);
  if (guardado && Date.now() - guardado.em < 60_000) return guardado.fluxo;
  const padrao = FLUXOS_PADRAO.find((f) => f.chave === chave) ?? FLUXOS_PADRAO[0];
  try {
    const { data } = await db().from('bot_fluxos').select('*').eq('chave', chave).maybeSingle();
    if (data) {
      const fluxo: FluxoBot = {
        chave: data.chave as string,
        nome: data.nome as string,
        grupo: padrao.grupo,
        passos: (data.passos as PassoFluxo[]) ?? padrao.passos,
        instrucoes_ia: (data.instrucoes_ia as string | null) ?? padrao.instrucoes_ia,
      };
      cache.set(chave, { fluxo, em: Date.now() });
      return fluxo;
    }
  } catch { /* tabela ainda não existe: usa o padrão */ }
  cache.set(chave, { fluxo: padrao, em: Date.now() });
  return padrao;
}

export async function listarFluxos(): Promise<FluxoBot[]> {
  const resultado: FluxoBot[] = [];
  for (const padrao of FLUXOS_PADRAO) resultado.push(await carregarFluxo(padrao.chave));
  return resultado;
}

export async function salvarFluxo(fluxo: Omit<FluxoBot, 'grupo'>): Promise<boolean> {
  const { error } = await db()
    .from('bot_fluxos')
    .upsert(
      { chave: fluxo.chave, nome: fluxo.nome, passos: fluxo.passos, instrucoes_ia: fluxo.instrucoes_ia, atualizado_em: new Date().toISOString() },
      { onConflict: 'chave' },
    );
  if (error) {
    console.error('[fluxos] falha ao salvar (script 74 rodado?)', error.message);
    return false;
  }
  cache.delete(fluxo.chave);
  return true;
}

export function passoDoFluxo(fluxo: FluxoBot, passoId: string): PassoFluxo | null {
  return fluxo.passos.find((p) => p.id === passoId) ?? null;
}

/** Substitui {qtd}, {total} e {nome} nos textos dos passos. */
export function aplicarVariaveis(texto: string, variaveis: Record<string, string>): string {
  return texto.replace(/\{(\w+)\}/g, (_m, chave: string) => variaveis[chave] ?? `{${chave}}`);
}
