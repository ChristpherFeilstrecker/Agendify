/**
 * Teste de diálogos do chatbot de vendas (protótipo, sem Meta).
 * Uso: cd api && npm run build && node scripts/teste-sales-bot.mjs
 * Gera as transcrições em chatbot-vendas-dialogos-teste.md (pasta do goal).
 */
import { createRequire } from 'node:module';
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const require = createRequire(import.meta.url);
const bot = require('../dist/services/salesBot.js');

const aqui = dirname(fileURLToPath(import.meta.url));
const destino = resolve(
  aqui,
  '../../../../goals/multi-tenant-beauty-booking-website/files/chatbot-vendas-dialogos-teste.md',
);

let falhas = 0;
function verificar(condicao, descricao) {
  if (!condicao) {
    falhas += 1;
    console.error(`  ✗ FALHOU: ${descricao}`);
  } else {
    console.log(`  ✓ ${descricao}`);
  }
}

function rodarDialogo(titulo, turnos) {
  console.log(`\n=== ${titulo} ===`);
  let conversa = bot.criarConversa();
  const linhas = [`## ${titulo}`, ''];
  const historico = [];
  for (const turno of turnos) {
    if (turno.followUp) {
      const fu = bot.gerarFollowUp(conversa);
      linhas.push(`**[follow-up agendado]**`);
      if (fu) {
        conversa = fu.conversa;
        linhas.push(`> 🤖 ${fu.texto}`, '');
        historico.push({ followUp: fu.texto });
      } else {
        linhas.push('> _(sem follow-up: limite ou opt-out)_', '');
        historico.push({ followUp: null });
      }
      continue;
    }
    linhas.push(`> 👤 ${turno.lead}`);
    const r = bot.processarMensagem(conversa, turno.lead);
    conversa = r.conversa;
    for (const resp of r.respostas) linhas.push(`> 🤖 ${resp}`);
    if (r.acoes.length) linhas.push(`> _ações: ${r.acoes.join(', ')}_`);
    linhas.push('');
    historico.push({ lead: turno.lead, respostas: r.respostas, acoes: r.acoes, estado: conversa.estado });
    if (turno.espera) turno.espera(r, conversa);
  }
  linhas.push(
    `**Estado final:** ${conversa.estado}` +
      (conversa.segmento ? ` · segmento: ${conversa.segmento}` : '') +
      (conversa.profissionais ? ` · profissionais: ${conversa.profissionais}` : '') +
      (conversa.dor ? ` · dor: ${conversa.dor}` : '') +
      (conversa.motivoHandoff ? ` · handoff: ${conversa.motivoHandoff}` : ''),
    '',
  );
  return { linhas, conversa, historico };
}

const todas = [
  '# Chatbot de vendas — diálogos de teste',
  '',
  'Gerado pelo script `api/scripts/teste-sales-bot.mjs` contra o motor em',
  '`api/src/services/salesBot.ts`. Persona provisória: Lia. Nenhuma mensagem',
  'real foi enviada — são simulações locais.',
  '',
];

// (a) Salão interessado que cadastra
{
  const { linhas, conversa } = rodarDialogo('A — Salão interessado que cadastra', [
    { lead: 'SIM', espera: (r) => verificar(r.conversa.estado === 'qualificacao', 'SIM abre a qualificação') },
    { lead: 'Tenho um salão de beleza aqui no centro' },
    { lead: 'Hoje eu marco tudo pelo WhatsApp, na mão mesmo' },
    { lead: 'Somos eu e mais duas meninas, 3 profissionais', espera: (r) => verificar(r.conversa.profissionais === 3, 'extraiu 3 profissionais') },
    {
      lead: 'O pior é cliente que falta e não avisa',
      espera: (r) => {
        verificar(r.conversa.dor === 'faltas', 'dor = faltas');
        verificar(r.acoes.includes('enviar_video'), 'apresentação envia vídeo');
        verificar(r.respostas.join(' ').includes('Completo'), 'recomenda Completo para 3 profissionais');
      },
    },
    { lead: 'E quanto custa o WhatsApp, tem custo por mensagem?', espera: (r) => verificar(r.respostas.join(' ').includes('4 centavos'), 'FAQ de custo do WhatsApp respondida') },
    {
      lead: 'Gostei! Quero testar',
      espera: (r) => {
        verificar(r.acoes.includes('enviar_cadastro'), 'fechamento envia cadastro');
        verificar(r.respostas.join(' ').includes('pw.tec.br/cadastro'), 'link de cadastro presente');
      },
    },
  ]);
  verificar(conversa.estado === 'fechamento', 'A termina em fechamento');
  todas.push(...linhas);
}

// (b) Objeção de preço
{
  const { linhas, conversa } = rodarDialogo('B — Objeção de preço', [
    { lead: 'sim' },
    { lead: 'Sou manicure, atendo em casa' },
    { lead: 'Uso caderno, sempre funcionou' },
    { lead: 'Só eu mesma' },
    { lead: 'O que mais me incomoda é o tempo respondendo mensagem' },
    { lead: 'Achei caro pra mim', espera: (r) => verificar(r.respostas.join(' ').includes('menos de R$ 1'), 'objeção de preço respondida') },
    { lead: 'Mas o concorrente cobra 20 reais', espera: (r) => verificar(r.respostas.join(' ').includes('mesmo patamar'), 'objeção de concorrente respondida') },
    { lead: 'Vou pensar um pouco', espera: (r) => verificar(r.acoes.includes('agendar_followup'), 'follow-up agendado') },
    { followUp: true },
  ]);
  verificar(conversa.estado === 'fechamento', 'B termina em fechamento (pensando)');
  todas.push(...linhas);
}

// (c) Barbearia que já usa sistema concorrente
{
  const { linhas, conversa } = rodarDialogo('C — Barbearia que já usa outro sistema', [
    { lead: 'SIM' },
    { lead: 'Barbearia, somos em 2 barbeiros' },
    { lead: 'Já uso um sistema de agendamento, o Salão VIP', espera: (r) => verificar(r.conversa.comoAgendaHoje === 'sistema', 'detectou sistema atual') },
    { lead: 'Somos 2' },
    { lead: 'A bagunça de organizar os horários dos dois' },
    { lead: 'Já uso outro sistema, vale trocar?', espera: (r) => verificar(r.respostas.join(' ').includes('lado a lado'), 'FAQ de troca de sistema respondida') },
    { lead: 'Tem financeiro?', espera: (r) => verificar(r.respostas.join(' ').includes('Completo'), 'FAQ financeiro respondida') },
    { lead: 'Quero que vocês passem aqui pra mostrar', espera: (r) => verificar(r.acoes.includes('escalar_christopher'), 'visita escala para Christopher') },
  ]);
  verificar(conversa.estado === 'handoff', 'C termina em handoff (visita)');
  todas.push(...linhas);
}

// (d) Só quer preço e some → follow-up
{
  const { linhas, conversa } = rodarDialogo('D — Só quer preço e some (follow-up)', [
    { lead: 'sim' },
    { lead: 'Quanto custa?', espera: (r) => verificar(r.respostas.join(' ').includes('R$ 19,90'), 'preço respondido já na qualificação') },
    { lead: 'Trabalho com pilates' },
    { lead: 'Marco pelo WhatsApp' },
    { lead: 'Só eu' },
    { lead: 'Cliente que falta' },
    { lead: 'Vou pensar', espera: (r) => verificar(r.acoes.includes('agendar_followup'), 'follow-up agendado') },
    { followUp: true },
    { followUp: true },
    {
      followUp: true,
      // terceiro follow-up não deve existir
    },
  ]);
  verificar(conversa.followUpsEnviados === 2, 'no máximo 2 follow-ups');
  todas.push(...linhas);
}

// (e) Pedido de humano / escalonamento + opt-out
{
  const { linhas, conversa } = rodarDialogo('E — Pedido de humano e opt-out', [
    { lead: 'SIM' },
    { lead: 'Quero falar com uma pessoa de verdade', espera: (r) => verificar(r.acoes.includes('escalar_christopher'), 'humano escala para Christopher') },
    { lead: 'Oi, tem alguém aí?' },
  ]);
  verificar(conversa.estado === 'handoff', 'E termina em handoff');
  todas.push(...linhas);

  const optout = rodarDialogo('E2 — Opt-out ("não quero")', [
    { lead: 'sim' },
    { lead: 'Não quero, para de mandar mensagem', espera: (r) => verificar(r.acoes.includes('registrar_optout'), 'opt-out registrado') },
    { lead: 'Oi?' },
    { followUp: true },
  ]);
  verificar(optout.conversa.estado === 'encerrado' && optout.conversa.optOut, 'E2 encerrado com opt-out');
  todas.push(...optout.linhas);
}

// Flag de segurança: desligado por padrão, não responde nada.
verificar(bot.processarMensagemVendas(bot.criarConversa(), 'SIM') === null, 'SALES_BOT_ENABLED desligado → silêncio total');

todas.push(
  '## Resultado',
  '',
  falhas === 0
    ? 'Todos os diálogos saíram coerentes e todas as verificações passaram.'
    : `⚠️ ${falhas} verificação(ões) falharam — ver saída do script.`,
  '',
);

writeFileSync(destino, todas.join('\n'), 'utf8');
console.log(`\nTranscrições gravadas em: ${destino}`);
console.log(falhas === 0 ? 'TODOS OS TESTES PASSARAM' : `${falhas} FALHA(S)`);
process.exit(falhas === 0 ? 0 : 1);
