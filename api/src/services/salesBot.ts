/**
 * Chatbot de vendas da PlinWeb — motor de conversa (protótipo).
 *
 * Desenho combinado com Christopher (2026-12-07):
 * - NUNCA abordagem fria. O bot só conversa com quem respondeu SIM à
 *   primeira mensagem manual de Christopher (opt-in).
 * - O bot é a vendedora (persona); Christopher é o técnico e entra no
 *   handoff (visita, negociação, dúvida técnica, reclamação).
 * - Follow-up só para opt-in, no máximo 2, e para na hora no opt-out.
 *
 * Este arquivo é um motor PURO e testável: não envia nada pela Meta,
 * não grava em banco e não altera o comportamento atual do sistema.
 * Para ligar no futuro, o webhook de vendas chama
 * `processarMensagemVendas` apenas se SALES_BOT_ENABLED=true
 * (padrão: desligado) e envia as respostas pelo whatsappService.
 *
 * Roteiro completo e textos aprovados:
 * goals/multi-tenant-beauty-booking-website/files/chatbot-vendas-roteiro.md
 */

import { ATENDENTE_IA_PRECO, DOMINIO_PRECO_ANUAL, IA_USO_INCLUSO_MES, PLANOS, SITE_ADICIONAL_PRECO } from '../config/planos';

export const SALES_BOT_ENABLED = process.env.SALES_BOT_ENABLED === 'true';

/** Nome provisório da persona; Christopher escolhe o definitivo. */
export const PERSONA_NOME = process.env.SALES_BOT_NOME?.trim() || 'Lia';

export type EstadoBot =
  | 'inicio'
  | 'qualificacao'
  | 'apresentacao'
  | 'duvidas'
  | 'fechamento'
  | 'handoff'
  | 'encerrado';

export type AcaoBot =
  | 'enviar_video'
  | 'enviar_demo'
  | 'enviar_cadastro'
  | 'agendar_followup'
  | 'escalar_christopher'
  | 'registrar_optout'
  | 'registrar_visita';

export interface ConversaVendas {
  estado: EstadoBot;
  /** Etapa da qualificação: agenda_hoje → profissionais → dor (segmento só se desconhecido). */
  etapaQualificacao: 'segmento' | 'agenda_hoje' | 'profissionais' | 'dor' | 'concluida';
  /** Nome do negócio quando o lead já é conhecido (lista de prospecção). */
  empresaLead: string | null;
  segmento: string | null;
  demoAcesso?: string | null;
  comoAgendaHoje: 'caderno' | 'whatsapp' | 'sistema' | 'outro' | null;
  sistemaAtual: string | null;
  profissionais: number | null;
  dor: 'faltas' | 'tempo' | 'organizacao' | 'outra' | null;
  viuApresentacao: boolean;
  followUpsEnviados: number;
  /** Quantas respostas da IA de reserva já foram usadas nesta conversa. */
  iaUsos?: number;
  iaSemAvanco?: number;
  visitaEtapa?: 'perguntando_dia' | 'aguardando_chris' | 'proposta' | null;
  visitaId?: string | null;
  visitaAvisouEspera?: boolean;
  pedidoEtapa?: 'dados' | 'forma' | null;
  pedidoDados?: string | null;
  /** Quantas vezes seguidas o bot não entendeu (2 = oferece handoff). */
  naoEntendeuSeguidas: number;
  optOut: boolean;
  motivoHandoff: string | null;
  /** Roteiro da Lia para este contato: v1 agendamento, v2 comércio, v3 academia, livrinho igreja. */
  roteiro?: string;
  /** Humano respondeu pelo app (echo): Lia silencia até este instante. */
  pausadoAte?: string | null;
  /** Modo Figurix: etapa do roteiro do álbum nesta conversa. */
  figurixEtapa?: 'menu' | 'qtd' | 'humano' | null;
  /** Modo Figurix: instante em que a pausa humana começou. */
  figurixPausaDesde?: string | null;
  /** Caso aguardando revisão na fila do Dovakin. */
  filaPendente?: boolean;
  /** Passo atual no editor de conversas: "fluxo:passo" (ex.: "figurix:qtd"). */
  fluxoPasso?: string | null;
  /** Última quantidade informada no fluxo Figurix. */
  fluxoQtd?: number | null;
  /** Conversa aberta pelo dono (echo antes de qualquer resposta): vale o Modo da Lia. */
  iniciadaPorDono?: boolean;
  /** Cliente chamou primeiro: Lia perguntou agendamento ou produtos gospel. */
  aguardandoEscolha?: boolean;
  /** Escolha do cliente que chamou primeiro. */
  origemEscolhida?: 'figurix' | 'agendamento' | null;
  /** Cliente pediu atendente: a IA tenta responder; se não der, passa pro técnico. */
  atendimentoIa?: boolean;
  /** Fluxo "quero ser representante": aguardando nome/cidade/experiência. */
  representanteEtapa?: 'dados' | null;
  /** Cliente tocou em "Outros": aguardando atendente/representante/dúvidas. */
  aguardandoOutros?: boolean;
}

export interface BotaoResposta {
  id: string;
  titulo: string;
}

export interface RespostaBot {
  respostas: string[];
  acoes: AcaoBot[];
  conversa: ConversaVendas;
  /** Botões de toque rápido anexados à ÚLTIMA mensagem de `respostas`. */
  botoes?: BotaoResposta[];
}

const BOTOES_SEGMENTO: BotaoResposta[] = [
  { id: 'lia_seg_salao', titulo: 'Salão / beleza' },
  { id: 'lia_seg_academia', titulo: 'Academia' },
  { id: 'lia_seg_comercio', titulo: 'Comércio / loja' },
];
const BOTOES_AGENDA: BotaoResposta[] = [
  { id: 'lia_caderno', titulo: 'Caderno' },
  { id: 'lia_whatsapp', titulo: 'WhatsApp na mão' },
  { id: 'lia_sistema', titulo: 'Já uso sistema' },
];
const BOTOES_PROFISSIONAIS: BotaoResposta[] = [
  { id: 'lia_so_eu', titulo: 'Só eu' },
  { id: 'lia_2', titulo: 'Somos 2' },
  { id: 'lia_3mais', titulo: '3 ou mais' },
];
const BOTOES_DOR: BotaoResposta[] = [
  { id: 'lia_faltas', titulo: 'Cliente falta' },
  { id: 'lia_tempo', titulo: 'Tempo respondendo' },
  { id: 'lia_org', titulo: 'Organização' },
];
const BOTOES_FECHO: BotaoResposta[] = [
  { id: 'lia_testar', titulo: 'Quero testar' },
  { id: 'lia_duvida', titulo: 'Tenho uma dúvida' },
  { id: 'lia_visita', titulo: 'Prefiro visita' },
];

function botoesDaEtapa(c: ConversaVendas): BotaoResposta[] | undefined {
  switch (c.etapaQualificacao) {
    case 'segmento':
      return BOTOES_SEGMENTO;
    case 'agenda_hoje':
      return BOTOES_AGENDA;
    case 'profissionais':
      return BOTOES_PROFISSIONAIS;
    case 'dor':
      return BOTOES_DOR;
    default:
      return undefined;
  }
}

export function criarConversa(lead?: { empresa: string; segmento: string; roteiro?: string } | null): ConversaVendas {
  return {
    estado: 'inicio',
    // Lead conhecido: já sabemos o negócio — nunca perguntar o segmento.
    etapaQualificacao: lead ? 'agenda_hoje' : 'segmento',
    empresaLead: lead?.empresa ?? null,
    segmento: lead?.segmento ?? null,
    comoAgendaHoje: null,
    sistemaAtual: null,
    profissionais: null,
    dor: null,
    viuApresentacao: false,
    followUpsEnviados: 0,
    naoEntendeuSeguidas: 0,
    optOut: false,
    motivoHandoff: null,
    roteiro: lead?.roteiro ?? 'v1',
  };
}

/* ------------------------------------------------------------------ */
/* Utilidades de texto                                                 */
/* ------------------------------------------------------------------ */

function normalizar(texto: string): string {
  return texto
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^\w\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function contemAlguma(texto: string, termos: string[]): boolean {
  return termos.some((t) => {
    // Termo de uma palavra só casa com fronteira de palavra, para
    // "app" não casar dentro de "whatsapp" nem "caro" dentro de outra.
    if (!t.includes(' ')) {
      return new RegExp(`(^| )${t}( |$)`).test(texto);
    }
    return texto.includes(t);
  });
}

function extrairNumero(texto: string): number | null {
  const digito = texto.match(/\d+/);
  if (digito) return parseInt(digito[0], 10);
  const palavras: Record<string, number> = {
    um: 1, uma: 1, dois: 2, duas: 2, tres: 3, quatro: 4, cinco: 5,
    seis: 6, sete: 7, oito: 8, nove: 9, dez: 10,
  };
  for (const [palavra, valor] of Object.entries(palavras)) {
    if (new RegExp(`\\b${palavra}\\b`).test(texto)) return valor;
  }
  if (contemAlguma(texto, ['so eu', 'sozinha', 'sozinho', 'eu mesma', 'eu mesmo', 'só eu'])) return 1;
  return null;
}

/* ------------------------------------------------------------------ */
/* Textos (espelham chatbot-vendas-roteiro.md)                         */
/* ------------------------------------------------------------------ */

const LINKS = {
  cadastro: 'pw.tec.br/cadastro',
  demo: 'pw.tec.br/studio-bella',
  demoAcademia: 'pw.tec.br/academia-teste',
  demoComercio: 'pw.tec.br/v2/fruteira-boa-praca',
  tutoriais: 'pw.tec.br/tutoriais',
};

function textoAbertura(c: ConversaVendas): string[] {
  if (c.empresaLead) {
    return [
      `Que bom! Como eu já conheço o trabalho de vocês aí no ${c.empresaLead}, vou direto ao ponto.`,
      'Hoje, como vocês marcam os horários? Caderno, WhatsApp na mão, ou já usam algum sistema?',
    ];
  }
  return [
    `Oi! Aqui é a ${PERSONA_NOME}, da PlinWeb 😊 A gente faz sistema pra negócios que trabalham com horário marcado e pra pequenos comércios.`,
    'Pra te mostrar o que faz sentido pro teu negócio: tu és de qual ramo?',
  ];
}

function textoPlanos(): string {
  return (
    'Os planos são: *Básico R$ 19,90/mês* (agenda + confirmação no WhatsApp), ' +
    '*Intermediário R$ 29,90/mês* (+ lembretes pra cliente não faltar, financeiro e venda de produtos) e ' +
    '*Completo R$ 49,00/mês* (+ profissionais ilimitados, lista de espera e comissões). ' +
    'E tu tem *até 2 meses grátis* pra testar sem compromisso — 2 meses no Intermediário ou Completo com site e atendente IA (a IA é paga desde o primeiro mês, o plano e o site é que são grátis), 1 mês nas outras opções.'
  );
}

function recomendacao(c: ConversaVendas): string {
  if ((c.profissionais ?? 1) >= 2) {
    return 'Como vocês são mais de uma pessoa atendendo, o que costuma valer mais é o *Completo*: agenda de todo mundo separada, comissões calculadas por profissional e lista de espera pra preencher horário vago — e os R$ 49,00 divididos entre a equipe saem bem leves.';
  }
  if (c.dor === 'faltas') {
    return 'Como o que mais te incomoda é falta, o *Intermediário* é o que resolve: ele manda lembrete 1 dia antes e na manhã do horário, e a cliente confirma ou cancela com um toque.';
  }
  return 'Pro teu caso, o *Básico* já resolve: agenda online com confirmação no WhatsApp por R$ 19,90. Se depois quiseres os lembretes, é só subir de plano.';
}

function textoApresentacaoAcademia(c: ConversaVendas): string[] {
  const msgs = [
    'Perfeito, obrigada! Pra academias funciona assim: o aluno (ou o pai do aluno) entra no site da tua academia, vê as modalidades e os horários das turmas, e agenda a aula experimental sozinho — sem baixar aplicativo, só nome e telefone. A confirmação chega no WhatsApp dele na hora.',
    `Te mando um vídeo rapidinho mostrando como é. E se quiseres mexer, tem uma demonstração ao vivo: ${LINKS.demoAcademia} — é uma academia de mentira (jiu-jitsu, muay thai e kids), pode agendar aula experimental à vontade pra testar.`,
    'No painel tu controlas as turmas com vagas, a ficha de cada aluno e as mensalidades: o sistema avisa quem está com a mensalidade atrasada e lembra o aluno no WhatsApp antes do vencimento. Adeus caderno.',
    textoPlanos(),
    'Pra academia, o que costuma valer mais é o *Intermediário com site e atendente IA*: mensalidades, turmas, o site com modalidades e grade de horários e a IA respondendo os alunos no WhatsApp — e ainda ganha 2 meses grátis do plano e do site (a IA é paga desde o primeiro mês).',
    'Quer que eu te mande o link pra testar grátis, ou preferes tirar alguma dúvida antes?',
  ];
  if (c.demoAcesso) {
    const acessoAcademia = c.demoAcesso.replace(/studio-bella/g, 'academia-teste');
    msgs.splice(2, 0, `E se quiseres ver o painel por dentro — turmas, mensalidades, tudo — entra na nossa demonstração: ${acessoAcademia} Pode mexer à vontade, é um ambiente de teste.`);
  }
  return msgs;
}

function textoApresentacaoComercio(c: ConversaVendas): string[] {
  const msgs = [
    'Que bom! Para pequenos comércios funciona assim: tu cadastra teus produtos uma vez — por unidade, por quilo, por metro ou até por dose — e na venda é só escolher o item e a quantidade. O total sai na hora, sem conta de cabeça.',
    `Te mando um vídeo rapidinho mostrando como é. E se quiseres mexer, tem uma demonstração ao vivo: ${LINKS.demoComercio} — é uma fruteira de mentira, entra com usuário *admin* e senha *admin123* e pode fazer venda à vontade pra testar.`,
    'No Pix, o sistema gera o QR Code já com o valor exato da venda, e o estoque baixa sozinho a cada venda. No fim do dia, o financeiro mostra quanto vendeu, quanto custou e quanto lucrou.',
    'O cadastro de comércios a gente faz junto com o Christopher, nosso técnico — ele te chama em seguida pra deixar tudo pronto e liberar teu teste grátis, tá?',
  ];
  return msgs;
}

function textoApresentacao(c: ConversaVendas): string[] {
  const ehAcademia = /academia|artes marciais|jiu|muay|boxe|karat|jud|taekwondo|pilates/i.test(c.segmento ?? '');
  if (ehAcademia) return textoApresentacaoAcademia(c);
  const msgs = [
    'Perfeito, obrigada! Funciona assim: tua cliente recebe o link do teu negócio, escolhe profissional, serviço e horário sozinha — sem baixar aplicativo, só nome e telefone. O horário cai na tua agenda e ela recebe a confirmação no WhatsApp na hora.',
    `Te mando um vídeo rapidinho mostrando como é. E se quiseres mexer, tem uma demonstração ao vivo: ${ehAcademia ? LINKS.demoAcademia : LINKS.demo} — é ${ehAcademia ? 'uma academia' : 'um salão'} de mentira, pode agendar à vontade pra testar.`,
    textoPlanos(),
    recomendacao(c),
    'Quer que eu te mande o link pra testar grátis, ou preferes tirar alguma dúvida antes?',
  ];
  if (c.demoAcesso) {
    msgs.splice(2, 0, `E se quiseres ver o painel por dentro — agenda, financeiro, tudo — entra na nossa demonstração: ${c.demoAcesso} Pode mexer à vontade, é um ambiente de teste.`);
  }
  return msgs;
}

function textoFechamento(): string[] {
  return [
    `Quer testar? O cadastro leva 2 minutos e já libera o teste grátis (até 2 meses): ${LINKS.cadastro}. Tu mesma crias teu acesso e já sais agendando.`,
    'Se preferires, eu passo teu contato pro Christopher — nosso técnico — e ele te chama do número pessoal dele pra combinar contigo o melhor jeito de te mostrar pessoalmente, sem compromisso. O que tu preferes?',
  ];
}

function textoHandoff(motivo: string): string {
  return `Essa parte quem resolve melhor é o Christopher, nosso técnico. Já passei teu contato pra ele (${motivo}) e ele vai te chamar do número pessoal dele para combinar contigo. Obrigada pela paciência 😊`;
}

const TEXTO_OPTOUT =
  'Entendido, desculpa o incômodo! Não te mando mais nada. Se um dia precisares de agenda online, o site é pw.tec.br. Obrigada pelo teu tempo 🙏';

/* ------------------------------------------------------------------ */
/* FAQ e objeções                                                      */
/* ------------------------------------------------------------------ */

interface EntradaFaq {
  id: string;
  termos: string[];
  resposta: string;
}

const FAQ: EntradaFaq[] = [
  {
    id: 'preco',
    termos: ['preco', 'quanto custa', 'quanto e', 'valor', 'planos', 'mensalidade quanto'],
    resposta:
      'São 3 planos: *Básico R$ 19,90/mês* (agenda online + confirmação no WhatsApp), *Intermediário R$ 29,90/mês* (tudo do Básico + lembretes 1 dia antes e na manhã do horário, pra reduzir falta, financeiro e venda de produtos) e *Completo R$ 49,00/mês* (tudo + profissionais ilimitados, lista de espera e comissões). E os 2 primeiros meses são grátis pra testar.',
  },
  {
    id: 'teste',
    termos: ['teste gratis', 'gratis mesmo', 'periodo de teste', 'meses gratis', 'cobrado no teste', 'paga no teste'],
    resposta:
      'É grátis mesmo: até 2 meses sem pagar o plano e o site (2 meses no Intermediário ou Completo com site e atendente IA — a IA é paga desde o primeiro mês; 1 mês nas outras opções), sem cartão de crédito. Fora a IA, a única coisa que pode ser cobrada no teste é o uso do WhatsApp acima de R$ 5,00 no mês — e isso só acontece com um volume bem alto de lembretes.',
  },
  {
    id: 'custo-whatsapp',
    termos: ['custo do whatsapp', 'custa o whatsapp', 'por mensagem', 'cobra mensagem', 'taxa whatsapp', 'whatsapp pago', 'paga whatsapp'],
    resposta:
      'É simples: mensagem que a cliente te manda é grátis. O sistema respondendo na hora também é grátis, até 1.000 respostas por mês. Só o lembrete em outro dia custa 4 centavos por mensagem. E responder na mão pelo aplicativo nunca custa nada. No fim do mês, o uso vem somado na mensalidade, com tudo discriminado.',
  },
  {
    id: 'como-agenda',
    termos: ['como a cliente agenda', 'como agenda', 'como funciona o agendamento', 'como marca', 'como a cliente marca'],
    resposta:
      'Ela abre teu link (pw.tec.br/teu-negocio), digita nome e telefone — sem senha e sem baixar nada — escolhe a profissional, o serviço e o horário livre. Confirmou, recebe a confirmação no WhatsApp. Tu acompanhas tudo na agenda do painel.',
  },
  {
    id: 'aplicativo',
    termos: ['baixar aplicativo', 'precisa de app', 'tem aplicativo', 'instalar', 'baixar app'],
    resposta:
      'Não precisa baixar nada, nem tu nem a cliente. Tudo funciona no navegador do celular: a cliente agenda pelo link e tu gerencias pelo painel, que abre como um site comum.',
  },
  {
    id: 'pix',
    termos: ['pix', 'pagamento da cliente', 'cliente paga', 'receber pagamento'],
    resposta:
      'Tem Pix com valor exato: o sistema gera o QR Code já com o valor do serviço, a cliente só escaneia e paga — não digita valor nenhum. Se ela fizer dois serviços, sai um Pix único com a soma.',
  },
  {
    id: 'site',
    termos: ['site do salao', 'faz site', 'tem site', 'pagina', 'dominio'],
    resposta:
      'Sim! Por +R$ 9,90/mês o teu negócio ganha uma página completa (fotos, serviços, preços, promoções e botão de agendar) no endereço pw.tec.br/teu-negocio/site. Se quiseres um domínio só teu, a gente registra e configura por R$ 40/ano; se já tiveres o domínio, apontamos sem custo.',
  },
  {
    id: 'financeiro',
    termos: ['financeiro', 'lucro', 'controle de caixa', 'quanto ganhei', 'relatorio', 'despesa', 'conta a pagar', 'demonstrativo', 'crediario', 'parcelado', 'vender produto', 'estoque'],
    resposta:
      'Tem, a partir do plano Intermediário: ele soma os atendimentos concluídos e desconta o custo dos produtos de cada serviço, as comissões e até o custo das mensagens do WhatsApp — então o lucro que aparece é o lucro de verdade, por dia, semana ou mês. Tu também lanças as despesas do salão (aluguel, luz, fornecedor — as fixas repetem todo mês sozinhas) e vês o demonstrativo do mês com tudo que entrou, os custos e o resultado, com planilha pra baixar. E dá pra vender produto pelo link de agendamento: a cliente reserva e paga no Pix, cartão, dinheiro ou crediário parcelado direto contigo — no crediário, o sistema manda o Pix de cada parcela no WhatsApp dela um dia antes de vencer.',
  },
  {
    id: 'cancelar',
    termos: ['cancelar', 'cancela', 'multa', 'fidelidade', 'sair do plano', 'encerrar'],
    resposta:
      'Sem multa e sem fidelidade: é só avisar que a gente encerra. Tu não ficas presa a contrato nenhum — a ideia é tu ficares porque funciona, não por obrigação.',
  },
  {
    id: 'suporte',
    termos: ['suporte', 'ajuda', 'se travar', 'se der problema', 'atendimento'],
    resposta: `Tem suporte dentro do próprio painel, e tutoriais em vídeo e escritos de cada área em ${LINKS.tutoriais}. E o Christopher, nosso técnico, atende pessoalmente quando precisa — ele é aqui de Rolante mesmo.`,
  },
  {
    id: 'seguranca',
    termos: ['seguro', 'seguranca', 'dados', 'privacidade', 'vazam', 'lgpd'],
    resposta:
      'Sim, é seguro. Cada negócio tem seus dados separados dos outros, o painel pede senha e a cliente só entra com nome e telefone dela. A gente não vende nem compartilha dado de cliente com ninguém.',
  },
  {
    id: 'outro-sistema',
    termos: ['outro sistema', 'ja uso', 'uso o', 'trocar de sistema', 'migrar', 'salao vip', 'concorrente usa'],
    resposta:
      'Depende do que tu pagas hoje e do que usas. A PlinWeb é mais simples e os planos começam em R$ 19,90, com até 2 meses grátis pra testar lado a lado sem compromisso. Se quiseres, o Christopher te ajuda a cadastrar teus serviços e profissionais pra tu não começares do zero.',
  },
  {
    id: 'instagram',
    termos: ['instagram', 'rede social', 'facebook', 'nao tenho insta'],
    resposta:
      'Funciona mesmo sem Instagram! O link de agendamento pode ir na bio, mas também pode ser mandado direto no WhatsApp, impresso num cartão ou colado na porta do salão. Quem tem Instagram ganha um canal a mais, mas não é obrigatório.',
  },
  {
    id: 'pagamento-mensalidade',
    termos: ['como pago', 'forma de pagamento', 'pagar a mensalidade', 'boleto', 'cartao de credito', 'vencimento'],
    resposta:
      'Por Pix, todo dia 10, com QR Code de valor exato dentro do painel. Tem tolerância até o dia 17, então sem estresse se atrasar uns dias.',
  },
  {
    id: 'lembretes',
    termos: ['lembrete', 'lembra a cliente', 'avisa a cliente', 'falta', 'faltas', 'nao aparece', 'bolo'],
    resposta:
      'Nos planos Intermediário e Completo, o sistema manda lembrete 1 dia antes e na manhã do horário, pelo WhatsApp da tua empresa. A cliente confirma ou cancela com um toque — é o que mais reduz falta. No Básico, ela recebe a confirmação logo após agendar.',
  },
];

interface EntradaObjecao {
  id: string;
  termos: string[];
  resposta: string;
  acao?: AcaoBot;
}

const OBJECOES: EntradaObjecao[] = [
  {
    id: 'caro',
    termos: ['caro', 'ta caro', 'muito caro', 'caro demais', 'nao tenho condicao', 'sem condicao', 'apertado'],
    resposta:
      'Entendo. Só pra comparar: o Básico sai R$ 19,90 — menos de R$ 1 por dia útil. Se ele evitar 2 faltas no mês, já se pagou. E tu testas grátis antes de decidir qualquer coisa — 1 mês no Básico, 2 meses no Intermediário ou Completo com site e atendente IA.',
  },
  {
    id: 'caderno',
    termos: ['caderno', 'agenda de papel', 'funciona assim', 'sempre foi assim'],
    resposta:
      'Caderno funciona mesmo — até o dia em que ele fica em casa, molha, ou a cliente marca pelo WhatsApp às 22h e tu só vês no outro dia. Com o link, ela agenda na hora e tu não paras de atender pra responder. Testa grátis e compara com calma.',
  },
  {
    id: 'concorrente',
    termos: ['concorrente', 'outro cobra', 'cobra 20', 'mais barato', 'outro sistema e'],
    resposta:
      'Tem sistema bom por esse preço mesmo. A diferença aqui: o lembrete automático no WhatsApp da tua empresa (que é o que mais reduz falta), o Pix com valor exato e o suporte de quem é daqui. E o Básico custa R$ 19,90, ou seja, no mesmo patamar — com teste grátis pra tu comparares de verdade.',
  },
  {
    id: 'tempo-aprender',
    termos: ['sem tempo', 'nao tenho tempo', 'aprender', 'complicado', 'dificil de usar', 'nao sei mexer'],
    resposta:
      'O cadastro leva uns 2 minutos e os tutoriais mostram cada tela em vídeo curto. E se travares em algo, o Christopher te ajuda a deixar tudo montado. A parte difícil é só o primeiro dia.',
  },
  {
    id: 'clientes-velhas',
    termos: ['clientes velhas', 'mais velhas', 'idosa', 'senhoras', 'nao vao usar', 'nao sabem mexer'],
    resposta:
      'Essa é a dúvida mais comum — e a experiência é o contrário: como é só nome e telefone, sem senha e sem aplicativo, quem usa WhatsApp consegue. E quem preferir continua ligando ou chamando no WhatsApp, que tu agendas por ela no painel em segundos.',
  },
  {
    id: 'pensar',
    termos: ['vou pensar', 'depois eu vejo', 'mais tarde', 'semana que vem', 'agora nao'],
    resposta: `Claro, sem pressa nenhuma. Te deixo a demonstração aqui pra mexeres quando quiseres: ${LINKS.demo}. Amanhã eu passo rapidinho só pra saber se surgiu alguma dúvida, pode ser?`,
    acao: 'agendar_followup',
  },
];

/* ------------------------------------------------------------------ */
/* Detecção de intenções                                               */
/* ------------------------------------------------------------------ */

const TERMOS_OPTOUT = [
  'parar', 'pare', 'nao quero', 'não quero', 'sai daqui', 'sair', 'remover',
  'nao me manda', 'não me manda', 'chega', 'desisto', 'sem interesse',
  'nao tenho interesse', 'não tenho interesse',
];

const TERMOS_HUMANO = [
  'falar com humano', 'falar com uma pessoa', 'falar com alguem', 'atendente',
  'pessoa de verdade', 'humano', 'christopher', 'dono', 'responsavel',
];

const TERMOS_CADASTRO = [
  'quero testar', 'quero cadastrar', 'me cadastra', 'quero comecar',
  'quero começar', 'manda o link', 'link de cadastro', 'quero assinar',
  'vou testar', 'quero o teste', 'topo', 'quero sim', 'manda ai', 'manda aí',
];

const TERMOS_VISITA = [
  'visita', 'passar aqui', 'passa aqui', 'passem aqui', 'passar ai', 'vem aqui',
  'venham', 'pessoalmente', 'presencial', 'mostrar pessoalmente', 'mostra aqui',
  'vem ca', 'vem cá',
];

const TERMOS_DESCONTO = [
  'desconto', 'mais barato pra mim', 'faz por menos', 'condicao especial',
  'condição especial', 'negociar', 'abaixa', 'promocao pra mim',
];

const TERMOS_RECLAMACAO = [
  'reclamacao', 'reclamação', 'problema serio', 'insatisfeito', 'insatisfeita',
  'pessimo', 'péssimo', 'horrivel', 'horrível', 'vergonha',
];

const SEGMENTOS: { termos: string[]; nome: string }[] = [
  { termos: ['academia', 'artes marciais', 'jiu', 'muay', 'boxe', 'karate', 'judo', 'taekwondo', 'tatame'], nome: 'academia de artes marciais' },
  { termos: ['igreja', 'livrinho', 'figurinha gospel', 'ministerio', 'pastor'], nome: 'igreja' },
  { termos: ['comercio', 'loja', 'fruteira', 'padaria', 'ferragem', 'bar', 'mercado', 'mercearia', 'mercearia', 'estoque', 'vendo produto'], nome: 'comércio' },
  { termos: ['barbearia', 'barbeiro', 'barba'], nome: 'barbearia' },
  { termos: ['manicure', 'pedicure', 'unha', 'nail'], nome: 'manicure/pedicure' },
  { termos: ['cilios', 'sobrancelha', 'lash'], nome: 'cílios/sobrancelhas' },
  { termos: ['maquiagem', 'make'], nome: 'maquiagem' },
  { termos: ['estetica', 'depilacao', 'facial'], nome: 'estética' },
  { termos: ['pilates'], nome: 'pilates' },
  { termos: ['massagem', 'massoterapia'], nome: 'massagem' },
  { termos: ['quiropraxia', 'quiro'], nome: 'quiropraxia' },
  { termos: ['tatuagem', 'tattoo', 'piercing'], nome: 'tatuagem' },
  { termos: ['clinica', 'consultorio', 'dentista', 'odonto'], nome: 'clínica' },
  { termos: ['pet', 'veterinaria', 'banho e tosa'], nome: 'pet' },
  { termos: ['salao', 'cabeleireira', 'cabeleireiro', 'cabelo', 'beleza'], nome: 'salão de beleza' },
];

function detectarSegmento(texto: string): string | null {
  for (const s of SEGMENTOS) {
    if (contemAlguma(texto, s.termos)) return s.nome;
  }
  return null;
}

function detectarComoAgenda(texto: string): { tipo: ConversaVendas['comoAgendaHoje']; sistema: string | null } {
  if (contemAlguma(texto, ['caderno', 'papel', 'agenda fisica', 'anoto'])) return { tipo: 'caderno', sistema: null };
  if (contemAlguma(texto, ['sistema', 'aplicativo', 'app', 'programa', 'plataforma', 'salao vip', 'outro sistema'])) {
    const sistema = contemAlguma(texto, ['salao vip']) ? 'Salão VIP' : null;
    return { tipo: 'sistema', sistema };
  }
  if (contemAlguma(texto, ['whatsapp', 'mensagem', 'na mao', 'direto comigo'])) return { tipo: 'whatsapp', sistema: null };
  return { tipo: 'outro', sistema: null };
}

function detectarDor(texto: string): ConversaVendas['dor'] {
  if (contemAlguma(texto, ['falta', 'faltam', 'nao aparece', 'nao vem', 'bolo', 'esquece', 'esquecem'])) return 'faltas';
  if (contemAlguma(texto, ['tempo', 'respondendo', 'responder', 'celular', 'mensagem', 'parar de atender'])) return 'tempo';
  if (contemAlguma(texto, ['organizacao', 'organizar', 'bagunca', 'confusao', 'horario trocado', 'marcar errado'])) return 'organizacao';
  return 'outra';
}

function buscarFaq(texto: string): EntradaFaq | null {
  // Vence o FAQ cujo termo que casou é o mais longo (mais específico):
  // "quanto custa o WhatsApp" casa com custo-whatsapp, não com preço.
  let melhor: EntradaFaq | null = null;
  let melhorTamanho = 0;
  for (const faq of FAQ) {
    for (const termo of faq.termos) {
      if (texto.includes(termo) && termo.length > melhorTamanho) {
        melhor = faq;
        melhorTamanho = termo.length;
      }
    }
  }
  return melhor;
}

function buscarObjecao(texto: string): EntradaObjecao | null {
  for (const o of OBJECOES) {
    if (contemAlguma(texto, o.termos)) return o;
  }
  return null;
}

/* ------------------------------------------------------------------ */
/* IA de reserva da Lia (Christopher, 2026-12-10)                      */
/* ------------------------------------------------------------------ */

/**
 * IA de reserva: o roteiro manda; a IA só responde perguntas que o
 * FAQ/objeções não cobrem, usando SOMENTE os fatos abaixo. Travas:
 * nunca inventa preço/função/prazo, nunca promete horário ou visita
 * do Christopher, nunca dá desconto; na dúvida retorna null e o
 * motor escala/cortesia. Preço citado fora da tabela = descartado.
 * Desliga com LIA_IA_ATIVA=false no ambiente.
 */
const LIA_IA_ATIVA = process.env.LIA_IA_ATIVA !== 'false';
const LIA_IA_MAX_USOS = 5;

function precosPermitidos(): Set<string> {
  const valores = [
    ...Object.values(PLANOS).map((p) => p.precoMensal),
    SITE_ADICIONAL_PRECO,
    ATENDENTE_IA_PRECO,
    DOMINIO_PRECO_ANUAL,
    IA_USO_INCLUSO_MES,
    17.9,
    15.9,
    13.9,
    159,
    278,
    0.04,
    5,
    0,
  ];
  return new Set(valores.map((v) => v.toFixed(2)));
}

function precosOk(texto: string): boolean {
  const permitidos = precosPermitidos();
  for (const m of texto.matchAll(/R\$\s*([0-9][0-9.,]*)/g)) {
    const bruto = m[1].replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.');
    const numero = Number(bruto);
    if (!Number.isFinite(numero) || !permitidos.has(numero.toFixed(2))) return false;
  }
  return true;
}

export async function responderComIA(
  conversa: ConversaVendas,
  mensagem: string,
  instrucoesExtras?: string | null,
): Promise<string | null> {
  const chave = process.env.IA_API_KEY;
  if (!LIA_IA_ATIVA || !chave) return null;
  if ((conversa.iaUsos ?? 0) >= LIA_IA_MAX_USOS) return null;
  const planosTxt = Object.values(PLANOS)
    .map((p) => `- ${p.nome}: R$ ${p.precoMensal.toFixed(2).replace('.', ',')}/mês`)
    .join('\n');
  const { usarMeuNumeroSync } = await import('./vendasService');
  const meuNumero = usarMeuNumeroSync();
  const sistema = [
    meuNumero
      ? 'Você está respondendo pelo número pessoal do Christopher, o dono da PlinWeb e da Figurix. Fale em primeira pessoa, como se fosse ele ("eu", "minha agenda"), sem se apresentar como Lia nem como robô. Responda em português brasileiro, simpático e breve (máx. 3 frases curtas), como numa conversa de WhatsApp.'
      : `Você é a ${PERSONA_NOME}, atendente de vendas da PlinWeb no WhatsApp. Responda em português brasileiro, simpática e breve (máx. 3 frases curtas), como numa conversa de WhatsApp.`,
    'Use SOMENTE os fatos abaixo. Nunca invente preço, função, prazo ou condição. Nunca prometa data, horário ou disponibilidade. Nunca ofereça desconto. Você PODE oferecer uma visita pessoal para mostrar o produto, sem prometer dia: diga que vai ver na agenda e avisar quando puder. Se o cliente ACEITAR a visita ou pedir para conhecer pessoalmente, responda exatamente: VISITA. Se a pergunta fugir dos fatos, for negociação de preço, reclamação ou assunto técnico complexo, responda exatamente: ESCALAR',
    `Fatos da PlinWeb:\nPlanos:\n${planosTxt}\n- Site da empresa: adicional de R$ ${SITE_ADICIONAL_PRECO.toFixed(2).replace('.', ',')}/mês\n- Atendente IA (responde clientes no WhatsApp do salão): adicional de R$ ${ATENDENTE_IA_PRECO.toFixed(2).replace('.', ',')}/mês, inclui até R$ ${IA_USO_INCLUSO_MES.toFixed(2).replace('.', ',')} de uso da IA; acima, só o excedente na fatura seguinte\n- Domínio próprio: R$ ${DOMINIO_PRECO_ANUAL.toFixed(2).replace('.', ',')}/ano (a PlinWeb registra) ou o cliente usa o dele sem custo\n- Teste grátis: até 2 meses (2 meses no Intermediário ou Completo com site e atendente IA — a IA é paga desde o primeiro mês; 1 mês nas outras opções), sem cartão de crédito\n- WhatsApp: mensagens de serviço grátis dentro da janela de 24h; lembretes fora da janela custam R$ 0,04 por mensagem entregue; no teste, uso de WhatsApp até R$ 5,00/mês é absorvido pela PlinWeb\n- A PlinWeb é um sistema de agendamento online com WhatsApp para salões, barbearias, estética, academias e negócios com hora marcada: agenda, lembretes automáticos, financeiro, estoque, venda de produtos, pacotes, mensalidades e site da empresa\n- Cadastro: ${LINKS.cadastro}\n- Demonstração salões: ${LINKS.demo} · academias: ${LINKS.demoAcademia} · comércios: ${LINKS.demoComercio} (painel de teste: usuário admin, senha admin123)`,
    'Fatos do Figurix (produtos gospel): Álbum Bíblia Kids com 198 figurinhas das histórias da Bíblia (da Criação até Neemias), checklist, feito à mão; a cada álbum vendido, outra criança carente ganha um álbum também (você compra, outra criança recebe) — destaque isso na conversa. Preços: 1 álbum R$ 17,90; 10 ou mais R$ 15,90 cada (10 álbuns = R$ 159,00); 20 ou mais R$ 13,90 cada (20 álbuns = R$ 278,00), com entrega pessoal gratuita no Vale dos Sinos (Taquara, Parobé, Novo Hamburgo e região) nos pedidos de 20+; abaixo de 20 o frete é calculado pelo CEP. Pagamento na retirada (Pix ou cartão em até 3x sem juros; acima de 3x tem acréscimo por parcela — para parcelamento acima de 3x, responda ESCALAR). Os álbuns são produzidos por venda: depois do pedido confirmado, entram em produção e o cliente é avisado quando estiverem prontos. Pix antes da retirada só se o cliente pedir. Para fechar pedido ou separar álbuns, responda ESCALAR.',
    `Contexto do lead: segmento=${conversa.segmento ?? 'desconhecido'}, profissionais=${conversa.profissionais ?? '?'}, hoje agenda via=${conversa.comoAgendaHoje ?? '?'}, etapa=${conversa.estado}.`,
    ...(instrucoesExtras ? [`Instruções do dono para o teu tom e foco (definidas no editor de conversas): ${instrucoesExtras.slice(0, 1500)}`] : []),
  ].join('\n\n');
  try {
    const resp = await fetch(process.env.IA_API_URL ?? 'https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${chave}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: process.env.IA_MODELO ?? 'gpt-4o-mini',
        temperature: 0.3,
        max_tokens: 220,
        messages: [
          { role: 'system', content: sistema },
          { role: 'user', content: mensagem.slice(0, 1000) },
        ],
      }),
    });
    if (!resp.ok) {
      console.error('[lia-ia] OpenAI respondeu', resp.status);
      return null;
    }
    const dados = (await resp.json()) as { choices?: Array<{ message?: { content?: string } }>; usage?: { prompt_tokens?: number; completion_tokens?: number } };
    const texto = dados.choices?.[0]?.message?.content?.trim() ?? '';
    console.log('[lia-ia] uso', JSON.stringify({ tokens_entrada: dados.usage?.prompt_tokens ?? 0, tokens_saida: dados.usage?.completion_tokens ?? 0, escalou: texto === 'ESCALAR' }));
    if (texto === 'VISITA') return 'VISITA';
    if (!texto || texto === 'ESCALAR' || texto.length > 700) return null;
    if (!precosOk(texto)) {
      console.error('[lia-ia] resposta descartada: preço fora da tabela');
      return null;
    }
    conversa.iaUsos = (conversa.iaUsos ?? 0) + 1;
    return texto;
  } catch (err) {
    console.error('[lia-ia] falha', err);
    return null;
  }
}

/* ------------------------------------------------------------------ */
/* Motor principal                                                     */
/* ------------------------------------------------------------------ */

function handoff(c: ConversaVendas, motivo: string): RespostaBot {
  c.estado = 'handoff';
  c.motivoHandoff = motivo;
  return { respostas: [textoHandoff(motivo)], acoes: ['escalar_christopher'], conversa: c };
}

function avancarQualificacao(c: ConversaVendas, textoBruto: string, texto: string): RespostaBot {
  switch (c.etapaQualificacao) {
    case 'segmento': {
      // Lead desconhecido: identifica o ramo (botões ou texto livre) e
      // roteia para a conversa certa: academia vende completa, comércio
      // e igreja recebem apresentação + Christopher continua.
      c.segmento = detectarSegmento(texto) ?? c.segmento;
      if (c.segmento === 'academia de artes marciais') {
        c.etapaQualificacao = 'concluida';
        c.estado = 'apresentacao';
        c.viuApresentacao = true;
        return { respostas: textoApresentacaoAcademia(c), acoes: ['enviar_video', 'enviar_demo'], conversa: c, botoes: BOTOES_FECHO };
      }
      if (c.segmento === 'comércio') {
        c.estado = 'handoff';
        c.motivoHandoff = 'lead comércio — apresentação feita, Christopher continua';
        return { respostas: textoApresentacaoComercio(c), acoes: ['enviar_video', 'enviar_demo', 'escalar_christopher'], conversa: c };
      }
      if (c.segmento === 'igreja') {
        c.estado = 'handoff';
        c.motivoHandoff = 'lead igreja — apresentação feita, Christopher continua';
        return { respostas: ['Que bom! A PlinWeb tem um livrinho de figurinhas gospel feito para igrejas. O Christopher, que preparou o material, vai te chamar em seguida para mostrar os modelos e os pacotes, tá? 🙏'], acoes: ['escalar_christopher'], conversa: c };
      }
      const { tipo, sistema } = detectarComoAgenda(texto);
      if (tipo && tipo !== 'outro') {
        c.comoAgendaHoje = tipo;
        c.sistemaAtual = sistema;
        c.etapaQualificacao = 'profissionais';
        return {
          respostas: ['Entendi! Tu atendes sozinha ou tem mais gente contigo? Quantos profissionais, mais ou menos?'],
          acoes: [],
          conversa: c,
          botoes: BOTOES_PROFISSIONAIS,
        };
      }
      c.segmento = c.segmento ?? textoBruto.trim();
      c.etapaQualificacao = 'agenda_hoje';
      return {
        respostas: ['Legal! E hoje, como tu marcas os horários? Caderno, WhatsApp na mão, ou já usas algum sistema?'],
        acoes: [],
        conversa: c,
        botoes: BOTOES_AGENDA,
      };
    }
    case 'agenda_hoje': {
      const { tipo, sistema } = detectarComoAgenda(texto);
      c.comoAgendaHoje = tipo;
      c.sistemaAtual = sistema;
      c.etapaQualificacao = 'profissionais';
      const extra =
        tipo === 'sistema'
          ? 'Entendi — então já conheces agendamento online, isso facilita a comparação. '
          : tipo === 'whatsapp'
            ? 'Entendi — hoje tu paras o que estás fazendo pra responder cada mensagem, né? '
            : '';
      return {
        respostas: [`${extra}Tu atendes sozinha ou tem mais gente contigo? Quantos profissionais, mais ou menos?`],
        acoes: [],
        conversa: c,
        botoes: BOTOES_PROFISSIONAIS,
      };
    }
    case 'profissionais': {
      const n = extrairNumero(texto);
      c.profissionais = n ?? 1;
      c.etapaQualificacao = 'dor';
      return {
        respostas: [
          'E o que mais te incomoda hoje: cliente que falta, tempo gasto respondendo mensagem, ou a bagunça pra organizar os horários?',
        ],
        acoes: [],
        conversa: c,
        botoes: BOTOES_DOR,
      };
    }
    case 'dor': {
      c.dor = detectarDor(texto);
      c.etapaQualificacao = 'concluida';
      c.estado = 'apresentacao';
      c.viuApresentacao = true;
      return {
        respostas: textoApresentacao(c),
        acoes: ['enviar_video', 'enviar_demo'],
        conversa: c,
        botoes: BOTOES_FECHO,
      };
    }
    default:
      return { respostas: textoApresentacao(c), acoes: [], conversa: c };
  }
}

/**
 * Processa uma mensagem recebida do lead e devolve as respostas do bot.
 * Função pura (exceto o TODO de IA): quem chama decide como enviar.
 */
export async function processarMensagem(conversa: ConversaVendas, mensagemBruta: string): Promise<RespostaBot> {
  const c: ConversaVendas = { ...conversa };
  const texto = normalizar(mensagemBruta);

  if (c.estado === 'encerrado' || c.optOut) {
    return { respostas: [], acoes: [], conversa: c };
  }
  if (c.estado === 'handoff') {
    return {
      respostas: ['Já passei teu contato pro Christopher — ele vai te chamar do número pessoal dele, tá? 😊'],
      acoes: [],
      conversa: c,
    };
  }

  // 1) Opt-out tem prioridade absoluta.
  if (contemAlguma(texto, TERMOS_OPTOUT.map(normalizar))) {
    c.estado = 'encerrado';
    c.optOut = true;
    return { respostas: [TEXTO_OPTOUT], acoes: ['registrar_optout'], conversa: c };
  }

  // 2) Pedido de humano / desconto / reclamação → Christopher.
  if (contemAlguma(texto, TERMOS_HUMANO)) return handoff(c, 'pedido de atendimento humano');
  if (contemAlguma(texto, TERMOS_DESCONTO.map(normalizar))) return handoff(c, 'negociação de preço');
  if (contemAlguma(texto, TERMOS_RECLAMACAO.map(normalizar))) return handoff(c, 'reclamação');

  // 2.5) Roteiros especiais: academia (v3) já é produto real e segue o
  // fluxo completo de venda (apresentação própria via textoApresentacao);
  // comércio (v2) e livrinho ainda são apresentação + Christopher continua.
  if (c.roteiro === 'v3') c.roteiro = 'v1';
  if (c.roteiro && c.roteiro !== 'v1' && c.estado === 'inicio') {
    if (contemAlguma(texto, ['sim', 'quero', 'pode mandar', 'manda', 'oi', 'ola', 'bom dia', 'boa tarde', 'boa noite'])) {
      const nome = c.empresaLead ? ` ${c.empresaLead}` : '';
      if (c.roteiro === 'v2') {
        c.estado = 'handoff';
        c.motivoHandoff = 'roteiro v2 — apresentação feita, Christopher continua';
        return { respostas: textoApresentacaoComercio(c), acoes: ['enviar_video', 'enviar_demo', 'escalar_christopher'], conversa: c };
      }
      const apresentacoes: Record<string, string> = {
        livrinho: `Oi! Aqui é a Lia, da PlinWeb 😊 O Christopher preparou um livrinho de figurinhas gospel para igrejas e pediu para eu te apresentar. Ele mesmo vai te chamar em seguida para mostrar os modelos e os pacotes, tá? 🙏`,
      };
      c.estado = 'handoff';
      c.motivoHandoff = `roteiro ${c.roteiro} — apresentação feita, Christopher continua`;
      return { respostas: [apresentacoes[c.roteiro] ?? apresentacoes.v2], acoes: ['enviar_video', 'escalar_christopher'], conversa: c };
    }
    c.estado = 'encerrado';
    return { respostas: ['Sem problema! Se um dia quiseres ver como funciona, é só me chamar por aqui. Obrigada 🙏'], acoes: [], conversa: c };
  }

  // 3) Início: só entra quem respondeu SIM (ou saudação equivalente).
  if (c.estado === 'inicio') {
    const { carregarFluxo: carregarFluxoVendas, passoDoFluxo: passoVendas, aplicarVariaveis: aplicarVarsVendas } = await import('./fluxoService');
    const fluxoVendas = await carregarFluxoVendas('vendas').catch(() => null);
    if (contemAlguma(texto, ['sim', 'quero', 'pode mandar', 'manda', 'oi', 'ola', 'bom dia', 'boa tarde', 'boa noite'])) {
      c.estado = 'qualificacao';
      const abertura = fluxoVendas ? passoVendas(fluxoVendas, 'abertura') : null;
      if (abertura?.texto.trim()) {
        return { respostas: [aplicarVarsVendas(abertura.texto, { empresa: c.empresaLead ?? '' })], acoes: [], conversa: c, botoes: abertura.botoes.length ? abertura.botoes.map((b, i) => ({ id: `fluxo:${i}`, titulo: b.titulo.slice(0, 20) })) : botoesDaEtapa(c) };
      }
      return { respostas: textoAbertura(c), acoes: [], conversa: c, botoes: botoesDaEtapa(c) };
    }
    // Sem SIM claro, o bot não insiste: encerra com educação.
    c.estado = 'encerrado';
    const encerramento = fluxoVendas ? passoVendas(fluxoVendas, 'encerramento') : null;
    return {
      respostas: [encerramento?.texto.trim() || 'Sem problema! Se um dia quiseres ver como funciona, é só me chamar por aqui. Obrigada 🙏'],
      acoes: [],
      conversa: c,
    };
  }

  // 4) Intenção de cadastro → fechamento direto.
  if (contemAlguma(texto, TERMOS_CADASTRO.map(normalizar)) && c.estado !== 'qualificacao') {
    c.estado = 'fechamento';
    const { carregarFluxo: carregarFluxoFech, passoDoFluxo: passoFech } = await import('./fluxoService');
    const fechamento = await carregarFluxoFech('vendas').then((f) => passoFech(f, 'fechamento')).catch(() => null);
    if (fechamento?.texto.trim()) {
      return { respostas: [fechamento.texto], acoes: ['enviar_cadastro'], conversa: c };
    }
    return {
      respostas: [
        `Perfeito! É só entrar em ${LINKS.cadastro}, preencher teus dados e criar teu acesso — leva uns 2 minutos e já libera o teste grátis (até 2 meses).`,
        `Depois de cadastrar, os tutoriais em ${LINKS.tutoriais} mostram cada tela. E se travares em algo, me chama aqui que eu te ajudo ou chamo o Christopher.`,
      ],
      acoes: ['enviar_cadastro'],
      conversa: c,
    };
  }

  // 5) Pedido de visita → Christopher confirma o horário.
  if (contemAlguma(texto, TERMOS_VISITA.map(normalizar)) && c.estado !== 'qualificacao') {
    return handoff(c, 'pedido de visita presencial');
  }

  // 6) FAQ vale em qualquer etapa depois da abertura. Na qualificação,
  // só interrompe se for pergunta de verdade ("Quanto custa?") — senão
  // a resposta da etapa ("cliente que falta") seria roubada pelo FAQ.
  const parecePergunta =
    mensagemBruta.includes('?') ||
    /^(quanto|como|qual|quais|tem|voces|da pra|precisa|e se|posso|consigo)\b/.test(texto);
  const faq = c.estado === 'qualificacao' && !parecePergunta ? null : buscarFaq(texto);
  if (faq) {
    c.naoEntendeuSeguidas = 0;
    const respostas = [faq.resposta];
    if (c.estado === 'qualificacao') {
      respostas.push('Mas me conta: ' + perguntaAtual(c));
    } else if (c.estado === 'apresentacao' || c.estado === 'duvidas') {
      c.estado = 'duvidas';
      respostas.push('Quer que eu te mande o link pra testar grátis, ou tens mais alguma dúvida?');
    }
    return {
      respostas,
      acoes: [],
      conversa: c,
      botoes: c.estado === 'qualificacao' ? botoesDaEtapa(c) : BOTOES_FECHO,
    };
  }

  // 6b) Pergunta fora do FAQ: a IA de reserva responde com os fatos
  // da PlinWeb e a conversa retoma o roteiro. Sem resposta segura da
  // IA, o fluxo segue como antes.
  if (parecePergunta) {
    const respostaIa = await responderComIA(c, mensagemBruta);
    if (respostaIa === 'VISITA') {
      c.estado = 'handoff';
      c.motivoHandoff = 'Cliente aceitou uma visita para conhecer pessoalmente.';
      return {
        respostas: ['Que bom! 😊 Que dia e horário fica bom pra vocês me receberem? Pode me dizer 1 ou 2 opções que eu vejo na minha agenda.'],
        acoes: ['registrar_visita'],
        conversa: c,
        botoes: [],
      };
    }
    if (respostaIa) {
      c.naoEntendeuSeguidas = 0;
      if (c.estado === 'qualificacao') {
        return {
          respostas: [respostaIa, 'Mas me conta: ' + perguntaAtual(c)],
          acoes: [],
          conversa: c,
          botoes: botoesDaEtapa(c),
        };
      }
      if (c.estado === 'apresentacao' || c.estado === 'duvidas' || c.estado === 'fechamento') {
        c.estado = 'duvidas';
        return {
          respostas: [respostaIa, 'Quer que eu te mande o link pra testar grátis, ou tens mais alguma dúvida?'],
          acoes: [],
          conversa: c,
          botoes: BOTOES_FECHO,
        };
      }
    }
  }

  // 7) Na qualificação, a resposta da etapa vem primeiro; se ela também
  // for uma objeção ("uso caderno"), a resposta da objeção entra antes
  // da próxima pergunta, sem atropelar o fluxo.
  if (c.estado === 'qualificacao') {
    const r = avancarQualificacao(c, mensagemBruta, texto);
    const objecao = buscarObjecao(texto);
    if (objecao && objecao.id !== 'pensar') {
      r.respostas = [objecao.resposta, ...r.respostas];
    }
    return r;
  }

  // 8) Objeções (fora da qualificação).
  const objecao = buscarObjecao(texto);
  if (objecao) {
    c.naoEntendeuSeguidas = 0;
    if (objecao.id === 'pensar') c.estado = 'fechamento';
    else if (c.estado === 'apresentacao') c.estado = 'duvidas';
    return {
      respostas: [objecao.resposta],
      acoes: objecao.acao ? [objecao.acao] : [],
      conversa: c,
    };
  }

  // 9) Fluxo por estado.
  if ((c.estado === 'apresentacao' || c.estado === 'duvidas' || c.estado === 'fechamento') && contemAlguma(texto, ['duvida', 'pergunta'])) {
    c.estado = 'duvidas';
    return { respostas: ['Pode perguntar! 😊 O que tu queres saber?'], acoes: [], conversa: c };
  }
  if (c.estado === 'apresentacao' || c.estado === 'duvidas') {
    if (contemAlguma(texto, ['sim', 'quero', 'pode', 'manda', 'ok', 'beleza', 'fechado'])) {
      c.estado = 'fechamento';
      return { respostas: textoFechamento(), acoes: ['enviar_cadastro'], conversa: c, botoes: BOTOES_FECHO };
    }
  }

  if (c.estado === 'fechamento') {
    if (contemAlguma(texto, ['visita', 'passar', 'pessoalmente', 'sabado', 'sábado', 'noite'])) {
      return handoff(c, 'pedido de visita presencial');
    }
    if (contemAlguma(texto, ['cadastro', 'testar', 'sozinha', 'sozinho', 'eu mesma', 'eu mesmo'])) {
      return {
        respostas: [
          `Combinado! O link é ${LINKS.cadastro} — 2 minutos e o teste grátis está liberado. Qualquer dúvida no caminho, me chama aqui 😊`,
        ],
        acoes: ['enviar_cadastro'],
        conversa: c,
      };
    }
  }

  // 9) Não entendeu: a IA de reserva tenta responder com os fatos;
  // sem resposta segura, cortesia; na segunda seguida, Christopher.
  const respostaIaFinalBruta = await responderComIA(c, mensagemBruta);
  const respostaIaFinal = respostaIaFinalBruta === 'VISITA' ? null : respostaIaFinalBruta;
  if (respostaIaFinal) {
    c.naoEntendeuSeguidas = 0;
    c.estado = 'duvidas';
    return {
      respostas: [respostaIaFinal, 'Quer que eu te mande o link pra testar grátis, ou tens mais alguma dúvida?'],
      acoes: [],
      conversa: c,
      botoes: BOTOES_FECHO,
    };
  }
  c.naoEntendeuSeguidas += 1;
  if (c.naoEntendeuSeguidas >= 2) {
    return handoff(c, 'dúvida fora do roteiro');
  }
  return {
    respostas: [
      'Boa pergunta! Pra não te passar informação errada, deixa eu confirmar isso direitinho. Enquanto isso: queres que eu te mostre como funciona o teste grátis, ou preferes falar direto com o Christopher, nosso técnico?',
    ],
    acoes: [],
    conversa: c,
  };
}

function perguntaAtual(c: ConversaVendas): string {
  switch (c.etapaQualificacao) {
    case 'segmento':
      return 'o que tu faz hoje? Salão, barbearia, estética...?';
    case 'agenda_hoje':
      return 'como tu marcas os horários hoje? Caderno, WhatsApp na mão, ou já usas algum sistema?';
    case 'profissionais':
      return 'tu atendes sozinha ou tem mais gente contigo?';
    case 'dor':
      return 'o que mais te incomoda hoje: cliente que falta, tempo respondendo mensagem, ou organizar os horários?';
    default:
      return 'queres testar grátis ou tens mais alguma dúvida?';
  }
}

/**
 * Mensagem de follow-up para quem pediu tempo (só opt-in).
 * Retorna null quando não cabe mais follow-up (opt-out, handoff ou
 * já foram 2). Quem chama agenda o envio; aqui só gera o texto.
 */
export function gerarFollowUp(conversa: ConversaVendas): { texto: string; conversa: ConversaVendas } | null {
  const c: ConversaVendas = { ...conversa };
  if (c.optOut || c.estado === 'encerrado' || c.estado === 'handoff') return null;
  if (c.followUpsEnviados >= 2) return null;
  c.followUpsEnviados += 1;
  const texto =
    c.followUpsEnviados === 1
      ? 'Oi! Só passando pra saber se conseguiste dar uma olhada no vídeo. Qualquer dúvida, me chama por aqui 😊'
      : `Oi! Não quero te incomodar — só deixo o link da demonstração aqui de novo: ${LINKS.demo}. Se um dia fizer sentido, o teste grátis continua valendo. Abraço!`;
  return { texto, conversa: c };
}

/**
 * Ponto de entrada para o futuro webhook de vendas.
 * Com SALES_BOT_ENABLED desligado (padrão), não responde nada.
 */
export async function processarMensagemVendas(
  conversa: ConversaVendas,
  mensagem: string,
): Promise<RespostaBot | null> {
  if (!SALES_BOT_ENABLED) return null;
  return processarMensagem(conversa, mensagem);
}
