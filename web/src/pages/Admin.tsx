import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { esconderSplash } from '../splash';
import { useParams } from 'react-router-dom';
import { GUIAS, slugTopico } from '../tutoriaisConteudo';
import { api, acordarApi, ApiError, lerBrandingCache, salvarBrandingCache, apiForm, chaveAdmin, formatarDataHora, formatarPreco, mascaraTelefone, ROTULO_STATUS_PAGAMENTO, type Empresa, type Notificacao, type PagamentoInfo, type Profissional, type Servico, type UsoWhatsapp, type WhatsappInfo } from '../api';

function formatarMesAno(anoMes: string): string {
  const [ano, mes] = anoMes.split('-');
  const nomes = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
  return `${nomes[Number(mes) - 1] ?? mes}/${ano}`;
}
import ModalRedefinirSenha from '../components/ModalRedefinirSenha';
import CampoSenha from '../components/CampoSenha';
import CampoImagem from '../components/CampoImagem';
import CampoCor from '../components/CampoCor';
import { TurmasTab, AlunosTab, FinanceiroMensalTurmas } from './TurmasAdmin';

interface Sessao {
  token: string;
  usuario: { nome_usuario: string; email?: string; papel: string; pode_ver_outros_profissionais: boolean; pode_ver_financeiro: boolean; profissional_id?: string | null; abas?: string[] };
  assinatura?: { situacao: string; bloqueada: boolean; bloqueio_manual?: boolean; vencimento: string | null; tolerancia_ate?: string | null; teste_ate: string | null; primeiro_mes_pago: string };
}
interface EntradaEspera {
  id: string;
  data_desejada: string;
  status: string;
  oferta_inicio?: string | null;
  clientes?: { nome: string; telefone: string } | null;
  profissionais?: { nome: string } | null;
  servicos?: { nome: string } | null;
}

interface AgendaItem {
  id: string;
  data_hora_inicio: string;
  status: string;
  preco_cobrado: number;
  profissional_id: string;
  presenca_confirmada?: boolean;
  whatsapp_confirmacao?: string | null;
  pago?: boolean;
  retorno_id?: string | null;
  sinal_status?: string | null;
  sinal_valor?: number | null;
  cancelado_motivo?: string | null;
  cliente_id?: string;
  servico_id?: string;
  pacote_cliente_id?: string | null;
  pacote_sessoes?: number;
  clientes?: { nome: string; telefone: string; observacoes?: string | null; data_nascimento?: string | null } | null;
  profissionais?: { nome: string } | null;
  servicos?: { nome: string; vagas?: number } | null;
}
interface Produto { id: string; nome: string; custo: number; preco_venda?: number | null; estoque_qtd?: number | null; estoque_minimo?: number; disponivel_venda?: boolean }
interface ComandaItem { id: string; tipo: string; descricao: string; quantidade: number; valor_unitario: number }
interface Comanda { id: string; cliente_nome?: string | null; total: number; desconto: number; desconto_produtos?: number; itens: ComandaItem[] }
interface SinaisResumo { saldo_a_sacar: number; itens: Array<{ id: string; valor: number; taxa: number | null; status: string; pago_em: string | null; criado_em: string; cliente_nome: string | null; servico_nome: string | null }> }
interface Financeiro { total: { servicos_concluidos: number; receita: number; custo_produtos: number; comissao: number; custo_whatsapp: number; taxa_cartao_pct?: number; receita_cartao?: number; custo_taxa_cartao?: number; despesas?: number; lucro: number }; por_dia: Array<{ dia: string; servicos: number; receita: number; custo_whatsapp: number; lucro: number }> }
interface MensagemSuporte { id: string; mensagem: string; resposta: string | null; criado_em: string }
interface Horario { id: string; profissional_id: string; dia_semana: number; hora_inicio: string; hora_fim: string }

const DIAS = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];
type Aba = 'agenda' | 'turmas' | 'alunos' | 'clientes' | 'profissionais' | 'servicos' | 'produtos' | 'financeiro' | 'whatsapp' | 'site' | 'pagamento' | 'perfil' | 'suporte';
/** Abas que o master pode liberar para um profissional (Pagamento e Equipe são só do master). */
const ABAS_PROFISSIONAL: { chave: Aba; rotulo: string }[] = [
  { chave: 'agenda', rotulo: 'Agenda' },
  { chave: 'turmas', rotulo: 'Turmas' },
  { chave: 'alunos', rotulo: 'Alunos' },
  { chave: 'servicos', rotulo: 'Serviços (só leitura)' },
  { chave: 'clientes', rotulo: 'Clientes (só leitura)' },
  { chave: 'financeiro', rotulo: 'Financeiro (só o dele)' },
  { chave: 'whatsapp', rotulo: 'WhatsApp (só leitura)' },
  { chave: 'site', rotulo: 'Site (só leitura)' },
  { chave: 'perfil', rotulo: 'Perfil (só o dele)' },
  { chave: 'suporte', rotulo: 'Suporte' },
];
const ABAS_PADRAO_PROFISSIONAL = ['agenda', 'clientes', 'perfil', 'suporte'];
type Folga = { id: string; profissional_id: string | null; data_inicio: string; data_fim: string; hora_inicio: string | null; hora_fim: string | null; motivo: string; profissionais?: { nome: string } | null };

function hojeISO(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function SecaoSite({ titulo, opcional, aberta, aoAlternar, aoSalvar, salvando, children }: { titulo: string; opcional?: boolean; aberta: boolean; aoAlternar: () => void; aoSalvar?: () => void; salvando?: boolean; children: ReactNode }) {
  return (
    <div className={`secao-site${aberta ? ' aberta' : ''}`}>
      <button type="button" className="secao-site-cabecalho" onClick={aoAlternar} aria-expanded={aberta}>
        <span>{titulo}</span>
        {opcional && <span className="secao-site-opcional">Opcional</span>}
        <svg className="secao-site-seta" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
      </button>
      {aberta && (
        <div className="secao-site-corpo">
          {children}
          {aoSalvar && (
            <div className="acoes" style={{ marginTop: 12 }}>
              <button type="button" className="btn" onClick={aoSalvar}>{salvando ? <><span className="spinner" />Salvando…</> : 'Salvar'}</button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function dividirComandaUi(itens: ComandaItem[], descontoServicos: number, descontoProdutos: number) {
  let servicos = 0;
  let produtos = 0;
  for (const i of itens) {
    const valor = Number(i.quantidade) * Number(i.valor_unitario);
    if (i.tipo === 'produto') produtos += valor;
    else servicos += valor;
  }
  servicos = Math.max(0, servicos - descontoServicos);
  produtos = Math.max(0, produtos - descontoProdutos);
  return { servicos, produtos, total: servicos + produtos };
}

export default function Admin() {
  const { empresa: slug = '' } = useParams();
  const [sessao, setSessao] = useState<Sessao | null>(() => {
    const s = localStorage.getItem(chaveAdmin(slug));
    return s ? (JSON.parse(s) as Sessao) : null;
  });
  const [nomeUsuario, setNomeUsuario] = useState('');
  const [senha, setSenha] = useState('');
  const [enviandoLogin, setEnviandoLogin] = useState(false);
  const [manterConectado, setManterConectado] = useState(() => localStorage.getItem(`plinweb-login-permanente-${slug}`) === '1');
  const [aba, setAba] = useState<Aba>('agenda');
  const [erro, setErro] = useState('');
  const [aviso, setAviso] = useState('');

  const [dataAgenda, setDataAgenda] = useState(hojeISO());
  const [folgas, setFolgas] = useState<Folga[]>([]);
  const [folgasErro, setFolgasErro] = useState('');
  const [formFolga, setFormFolga] = useState({ profissional_id: '', data_inicio: hojeISO(), data_fim: hojeISO(), parcial: false, hora_inicio: '12:00', hora_fim: '18:00', motivo: '' });
  const [agenda, setAgenda] = useState<AgendaItem[]>(() => {
    try {
      const bruto = localStorage.getItem(`plinweb-agenda-${slug}`);
      if (bruto) {
        const cache = JSON.parse(bruto) as { data: string; itens: AgendaItem[] };
        if (cache.data === hojeISO()) return cache.itens;
      }
    } catch { /* cache opcional */ }
    return [];
  });
  const [listaEspera, setListaEspera] = useState<EntradaEspera[]>([]);
  const [mostrarListaEspera, setMostrarListaEspera] = useState(false);
  const [subAbaAgenda, setSubAbaAgenda] = useState<'agenda' | 'espera' | 'cancelados'>('agenda');
  const [visaoAgenda, setVisaoAgenda] = useState<'grade' | 'lista'>('grade');
  const [agendamentoDetalhe, setAgendamentoDetalhe] = useState<AgendaItem | null>(null);
  const [agendamentoDestaque, setAgendamentoDestaque] = useState<string | null>(null);
  const [horaDesejada, setHoraDesejada] = useState('');
  const [formListaEspera, setFormListaEspera] = useState({ nome: '', telefone: '', profissional_id: '', servico_id: '', data: hojeISO() });
  const [profissionais, setProfissionais] = useState<Profissional[]>([]);
  const [servicos, setServicos] = useState<Servico[]>([]);
  const [produtos, setProdutos] = useState<Produto[]>([]);
  const [horarios, setHorarios] = useState<Horario[]>([]);
  const [financeiro, setFinanceiro] = useState<Financeiro | null>(null);
  const [sinais, setSinais] = useState<SinaisResumo | null>(null);
  const [comanda, setComanda] = useState<Comanda | null>(null);
  const [produtosAg, setProdutosAg] = useState<{ agendamentoId: string; itens: Array<{ produto_id: string; nome: string; quantidade: number; quantidade_padrao: number; estoque_qtd: number | null }> } | null>(null);
  const [reservasProdutos, setReservasProdutos] = useState<{ reservas: Array<{ id: string; cliente_nome: string; cliente_telefone: string; forma_pagamento: string; status: string; total: number; criado_em: string; entrega_tipo?: string; endereco?: string | null; taxa_entrega?: number; agendamentos?: { data_hora_inicio: string; servicos?: { nome: string } | null } | null; produto_reserva_itens?: Array<{ nome: string; quantidade: number; valor_unitario: number }> }>; balcao: Array<{ id: string; cliente_nome?: string | null; total: number; forma_pagamento?: string | null; fechado_em?: string | null; comanda_itens?: Array<{ descricao: string; quantidade: number; valor_unitario: number; produto_id?: string | null }> }> } | null>(null);
  const [formasVenda, setFormasVenda] = useState<{ pix: boolean; cartao: boolean; dinheiro: boolean; crediario: boolean; max_parcelas: number; entrega_ativo: boolean; taxa_entrega: number; frete_gratis_acima: number | null }>({ pix: true, cartao: true, dinheiro: true, crediario: false, max_parcelas: 3, entrega_ativo: false, taxa_entrega: 0, frete_gratis_acima: null });
  const [indicadores, setIndicadores] = useState<{ servicos_top: Array<{ nome: string; quantidade: number; receita: number }>; produtos_top: Array<{ nome: string; quantidade: number; receita: number; lucro: number }>; dias_semana: Array<{ nome: string; atendimentos: number; receita: number }>; profissionais: Array<{ nome: string; quantidade: number; receita: number }>; clientes_top: Array<{ nome: string; visitas: number; gasto: number }>; faltas: { total: number; faltas: number; cancelamentos: number; taxa_faltas: number; taxa_cancelamentos: number } } | null>(null);
  const [taxaCartao, setTaxaCartao] = useState('');
  const [dominioInfo, setDominioInfo] = useState<{ dominio: string | null; tipo: string | null; vencimento: string | null; pendente: boolean; endereco_atual: string } | null>(null);
  const [dominioNome, setDominioNome] = useState('');
  const [dominioTipo, setDominioTipo] = useState<'plinweb' | 'proprio'>('plinweb');
  const [gastosCliente, setGastosCliente] = useState<{ total_gasto: number; visitas: number; ultima_visita: string | null } | null>(null);
  const [pixCrediario, setPixCrediario] = useState<{ titulo: string; valor: number; copia_cola: string; qr_code_url: string; reservaId: string; parcelaId?: string; integral: boolean } | null>(null);
  const [vendasCrediario, setVendasCrediario] = useState<Array<{ id: string; cliente_nome: string; cliente_telefone: string; total: number; status: string; produto_reserva_itens?: Array<{ nome: string; quantidade: number }>; produto_parcelas?: Array<{ id: string; numero: number; valor: number; vencimento: string; status: string; pago_em?: string | null }> }> | null>(null);
  async function recarregarCrediario() {
    const r = await api<{ vendas: typeof vendasCrediario }>(`/api/admin/${slug}/produto-parcelas`, {}, token);
    setVendasCrediario(r.vendas ?? []);
  }
  async function abrirPixParcela(venda: { id: string; cliente_nome: string }, p: { id: string; numero: number; valor: number }, totalParcelas: number) {
    const r = await api<{ valor: number; copia_cola: string; qr_code_url: string }>(`/api/admin/${slug}/produto-parcelas/${p.id}/pix`, { method: 'POST' }, token);
    setPixCrediario({ titulo: `${p.numero === 0 ? 'Entrada' : `Parcela ${p.numero}/${totalParcelas}`} de ${venda.cliente_nome}`, valor: r.valor, copia_cola: r.copia_cola, qr_code_url: r.qr_code_url, reservaId: venda.id, parcelaId: p.id, integral: false });
  }
  async function abrirPixIntegral(venda: { id: string; cliente_nome: string }) {
    const r = await api<{ valor: number; copia_cola: string; qr_code_url: string }>(`/api/admin/${slug}/produto-reservas/${venda.id}/pix-integral`, { method: 'POST' }, token);
    setPixCrediario({ titulo: `Quitar tudo de ${venda.cliente_nome}`, valor: r.valor, copia_cola: r.copia_cola, qr_code_url: r.qr_code_url, reservaId: venda.id, integral: true });
  }
  const [despesas, setDespesas] = useState<Array<{ id: string; descricao: string; categoria: string; valor: number; vencimento: string; pago: boolean; recorrente: boolean; origem_id?: string | null }> | null>(null);
  const [mesFinanceiro, setMesFinanceiro] = useState(() => new Date(Date.now() - 3 * 60 * 60_000).toISOString().slice(0, 7));
  const [novaDespesa, setNovaDespesa] = useState({ descricao: '', categoria: 'Aluguel', valor: '', vencimento: '', recorrente: false });
  const [demonstrativo, setDemonstrativo] = useState<{ receitas: Record<string, number>; receita_total: number; custos: Record<string, number>; custos_total: number; despesas_por_categoria: Record<string, number>; despesas_total: number; resultado: number; a_receber: number; a_pagar: number; servicos_concluidos: number; ticket_medio: number; taxa_cartao_pct?: number } | null>(null);

  const carregarDespesasEDemonstrativo = async (mes: string) => {
    const [d, dem] = await Promise.all([
      api<{ despesas: typeof despesas }>(`/api/admin/${slug}/despesas?mes=${mes}`, {}, token).catch(() => ({ despesas: [] })),
      api<typeof demonstrativo>(`/api/admin/${slug}/financeiro/demonstrativo?mes=${mes}`, {}, token).catch(() => null),
    ]);
    setDespesas(d.despesas ?? []);
    setDemonstrativo(dem);
  };
  const [mensalidades, setMensalidades] = useState<{ planos: Array<{ id: string; nome: string; valor: number; dia_vencimento: number }>; assinaturas: Array<{ id: string; status: string; proximo_vencimento: string; planos_mensalidade?: { nome: string; valor: number } | null; clientes?: { nome: string; telefone: string } | null }>; cobrancas: Array<{ id: string; competencia: string; valor: number; vencimento: string; status: string; assinaturas_mensalidade?: { clientes?: { nome: string } | null } | null }> } | null>(null);
  const [formMensalidade, setFormMensalidade] = useState({ nome: '', valor: '', dia_vencimento: '10' });
  const [vales, setVales] = useState<Array<{ id: string; codigo: string; valor: number; saldo: number; status: string; presenteado_nome?: string | null }>>([]);
  const [formVale, setFormVale] = useState({ valor: '', presenteado_nome: '' });
  const [suporteCategoria, setSuporteCategoria] = useState('');
  const [suporteAba, setSuporteAba] = useState('');
  const [suporteTopico, setSuporteTopico] = useState('');
  const [suporteTopicoOrigem, setSuporteTopicoOrigem] = useState('');
  const [suporteResposta, setSuporteResposta] = useState('');
  const [suporteDuvida, setSuporteDuvida] = useState('');
  const [horariosPico, setHorariosPico] = useState<Array<{ dia_semana: string; hora: string; total: number }> | null>(null);
  const [caixaDia, setCaixaDia] = useState<{ total: number; total_servicos?: number; total_produtos?: number; por_forma: Record<string, number>; comandas: Array<{ id: string; cliente_nome?: string | null; total: number; servicos?: number; produtos?: number; forma_pagamento?: string }>; vendas_dia?: { total: number; servicos: number; produtos: number; detalhes: { comandas_servicos: number; comandas_produtos: number; agendamentos_pagos: number; produtos_link: number; crediario: number } } } | null>(null);
  const [fichaCliente, setFichaCliente] = useState<{ id: string; nome: string; telefone?: string; observacoes: string; data_nascimento: string; fotos?: string[] } | null>(null);
  useEffect(() => {
    if (!fichaCliente?.id) { setGastosCliente(null); return; }
    void api<{ total_gasto: number; visitas: number; ultima_visita: string | null }>(`/api/admin/${slug}/clientes/${fichaCliente.id}/gastos`, {}, token).then(setGastosCliente).catch(() => setGastosCliente(null));
  }, [fichaCliente?.id]);
  const [pacotes, setPacotes] = useState<Array<{ id: string; nome: string; servico_id: string; sessoes_total: number; preco: number; validade_dias?: number | null; ativo: boolean; servicos?: { nome: string } | null; pacotes_clientes?: Array<{ count: number }> }>>([]);
  const [formPacote, setFormPacote] = useState({ nome: '', servico_id: '', sessoes_total: '10', preco: '', validade_dias: '' });
  const [pacotesCliente, setPacotesCliente] = useState<Array<{ id: string; sessoes_restantes: number; status: string; expira_em?: string | null; pacotes?: { nome: string; sessoes_total: number } | null }>>([]);
  const [listaClientes, setListaClientes] = useState<Array<{ id: string; nome: string; telefone: string; observacoes?: string | null; data_nascimento?: string | null }>>([]);
  const [buscaCliente, setBuscaCliente] = useState('');
  const [resumoClientes, setResumoClientes] = useState<{ aniversariantes: Array<{ id: string; nome: string; telefone: string; dia: number }>; sumidas: Array<{ id: string; nome: string; telefone: string; ultimo_atendimento?: string; ultimo_servico?: string }> } | null>(null);
  const [de, setDe] = useState(hojeISO());
  const [ate, setAte] = useState(hojeISO());
  const [perfil, setPerfil] = useState<Partial<Empresa> & { pix_qr_code_url?: string | null; pix_copia_cola?: string | null; pix_chave?: string | null; pix_nome_recebedor?: string | null; pix_cidade?: string | null; sinal_ativo?: boolean; atendente_ia_ativo?: boolean; sinal_tipo?: string; sinal_valor?: number; sinal_prazo_min?: number; sinal_devolucao_horas?: number; aniversario_ativo?: boolean; retorno_ativo?: boolean; retorno_dias?: number; avaliacao_ativo?: boolean; avaliacao_horas_apos?: number; google_avaliacao_url?: string | null; aniversario_frase?: string | null; retorno_frase?: string | null; endereco?: string | null }>({});
  const [mensagens, setMensagens] = useState<MensagemSuporte[]>([]);
  const [novaMensagem, setNovaMensagem] = useState('');
  const [whatsappInfo, setWhatsappInfo] = useState<WhatsappInfo | null>(null);
  const [conectandoWhatsapp, setConectandoWhatsapp] = useState(false);

  async function conectarWhatsappMeta() {
    setConectandoWhatsapp(true);
    try {
      const fb = await new Promise<{ login: (cb: (r: { authResponse?: { code?: string } }) => void, opts: Record<string, unknown>) => void }>((resolve, reject) => {
        const w = window as unknown as { FB?: unknown; fbAsyncInit?: () => void };
        if (w.FB) return resolve(w.FB as never);
        w.fbAsyncInit = () => {
          (w.FB as { init: (o: Record<string, unknown>) => void }).init({ appId: '4228934334073184', cookie: true, xfbml: false, version: 'v21.0' });
          resolve(w.FB as never);
        };
        const script = document.createElement('script');
        script.src = 'https://connect.facebook.net/pt_BR/sdk.js';
        script.async = true;
        script.onerror = () => reject(new Error('Não consegui carregar a janela da Meta. Confira sua internet e tente de novo.'));
        document.body.appendChild(script);
      });
      const sessao = await new Promise<{ phone_number_id?: string; waba_id?: string }>((resolve) => {
        const ouvir = (event: MessageEvent) => {
          if (!String(event.origin).endsWith('facebook.com')) return;
          try {
            const dados = JSON.parse(String(event.data)) as { type?: string; data?: { phone_number_id?: string; waba_id?: string } };
            if (dados.type === 'WA_EMBEDDED_SIGNUP') {
              window.removeEventListener('message', ouvir);
              resolve(dados.data ?? {});
            }
          } catch { /* ignora mensagens de outras origens */ }
        };
        window.addEventListener('message', ouvir);
        setTimeout(() => resolve({}), 10 * 60_000);
      });
      const codigo = await new Promise<string>((resolve, reject) => {
        fb.login(
          (resp) => {
            const code = resp.authResponse?.code;
            if (code) resolve(code);
            else reject(new Error('A conexão foi cancelada ou a Meta ainda não liberou esse recurso para a PlinWeb.'));
          },
          {
            config_id: '1088707940891949',
            response_type: 'code',
            override_default_response_type: true,
            extras: { setup: {}, featureType: 'whatsapp_business_app_onboarding', sessionInfoVersion: '3' },
          },
        );
      });
      const info = await sessao;
      if (!info.phone_number_id || !info.waba_id) throw new Error('A Meta não devolveu os dados do número. Tente conectar de novo.');
      await api(`/api/admin/${slug}/whatsapp/conectar`, {
        method: 'POST',
        body: JSON.stringify({ code: codigo, phone_number_id: info.phone_number_id, waba_id: info.waba_id }),
      }, token);
      setAviso('WhatsApp conectado! As confirmações e lembretes já podem sair pelo seu número.');
      await carregarExtras();
    } catch (err) {
      tratarErro(err);
    } finally {
      setConectandoWhatsapp(false);
    }
  }
  const [conversasIa, setConversasIa] = useState<Array<{ telefone: string; ultima_mensagem: string; atualizado_em: string; humano: boolean; pausado_ate: string | null }>>([]);
  const [usoIa, setUsoIa] = useState<{ mensagens: number; custo: number; incluso: number; excedente: number; excedente_mes_anterior: number } | null>(null);
  const [uso, setUso] = useState<UsoWhatsapp | null>(null);
  const [pagamento, setPagamento] = useState<PagamentoInfo | null>(null);
  const [comprovante, setComprovante] = useState<File | null>(null);
  const [notificacoes, setNotificacoes] = useState<Notificacao[]>([]);

  const [formProf, setFormProf] = useState({ nome: '', especialidade: '', descricao: '', foto_url: '' });
  const [formServ, setFormServ] = useState({
    nome: '',
    descricao: '',
    preco: '',
    duracao_minutos: '30',
    vagas: '1',
    aulaRegular: false,
    profissionais: {} as Record<string, { preco: string; duracao_minutos: string }>,
    produtos: {} as Record<string, string>,
    adicionarProduto: false,
  });
  const [produtoParaAdicionar, setProdutoParaAdicionar] = useState('');
  const [novoProduto, setNovoProduto] = useState({ nome: '', custo: '', preco_venda: '' });
  const [editandoServico, setEditandoServico] = useState<string | null>(null);
  const [subAbaServicos, setSubAbaServicos] = useState<'consulta' | 'cadastro' | 'pacotes' | 'mensalidades' | 'vales'>('consulta');
  const [subAbaTurmas, setSubAbaTurmas] = useState<'turmas' | 'cadastrar'>('turmas');
  const [subAbaEquipe, setSubAbaEquipe] = useState<'profissionais' | 'cadastro' | 'folgas'>('profissionais');
  const [profSelecionadoId, setProfSelecionadoId] = useState('');
  const [formEdicaoProf, setFormEdicaoProf] = useState({ nome: '', especialidade: '', descricao: '', foto_url: '' });
  const [filtroProfissionalServico, setFiltroProfissionalServico] = useState('');
  const [filtroProfissionalAgenda, setFiltroProfissionalAgenda] = useState('');
  const [filtroServicoAgenda, setFiltroServicoAgenda] = useState('');
  const [mostrarNovoAgendamento, setMostrarNovoAgendamento] = useState(false);
  const [formNovoAgendamento, setFormNovoAgendamento] = useState({ nome: '', telefone: '', profissional_id: '', servico_id: '', data: hojeISO(), horario: '', enviar_confirmacao: true, repeticao: '', data_nascimento: '' });
  const [horariosLivres, setHorariosLivres] = useState<{ inicio: string; fim: string }[]>([]);
  const [carregandoHorarios, setCarregandoHorarios] = useState(false);
  const [siteAtivo, setSiteAtivo] = useState(false);
  const [siteBloqueado, setSiteBloqueado] = useState(false);
  const [formSite, setFormSite] = useState({ titulo: '', sobre: '', foto_capa_url: '', fotos: [] as string[], instagram: '', endereco: '', tema: 'a' as 'a' | 'c' | 'd' | 'e', depoimentos: [] as { nome: string; texto: string; foto_url?: string }[], avaliacao: '',
    horarios_funcionamento: [1, 2, 3, 4, 5, 6, 0].map((d) => ({ dia_semana: d, aberto: d !== 0, abre: '09:00', fecha: d === 6 ? '13:00' : '18:00' })),
    facebook: '', tiktok: '', youtube: '', sobre_titulo: '', foto_fachada_url: '', email_contato: '',
    promocoes_ativo: false, combos_ativo: false, destaques_ativo: false });
  const [promocoesSite, setPromocoesSite] = useState<{ id: string; servico_id: string; servico_nome: string; titulo: string; descricao: string; preco_promocional: number }[]>([]);
  const [combosSite, setCombosSite] = useState<{ id: string; titulo: string; descricao: string; preco: number; servicos: { id: string; nome: string }[] }[]>([]);
  const [destaquesSite, setDestaquesSite] = useState<{ id: string; imagem_url: string; categoria: string; legenda: string; link: string }[]>([]);
  const [formPromocao, setFormPromocao] = useState({ servico_id: '', titulo: '', descricao: '', preco: '' });
  const [formCombo, setFormCombo] = useState({ titulo: '', descricao: '', preco: '', servico_ids: [] as string[] });
  const [formDestaque, setFormDestaque] = useState({ imagem_url: '', categoria: '', legenda: '', link: '' });
  const [siteCarregado, setSiteCarregado] = useState(false);
  const [secaoSiteAberta, setSecaoSiteAberta] = useState<string | null>(null);
  const [subAbaSite, setSubAbaSite] = useState<'editar' | 'dominio-modelo'>('editar');
  const [secaoServicosAberta, setSecaoServicosAberta] = useState<string | null>('planos');
  const [secaoEquipeAberta, setSecaoEquipeAberta] = useState<string | null>('horarios');
  const [secaoProdutosAberta, setSecaoProdutosAberta] = useState<string | null>('reservas');
  const [secaoFinanceiroAberta, setSecaoFinanceiroAberta] = useState<string | null>('despesas');
  const [secaoWhatsappAberta, setSecaoWhatsappAberta] = useState<string | null>('resposta');
  const [secaoPagamentoAberta, setSecaoPagamentoAberta] = useState<string | null>(null);
  const [secaoPerfilAberta, setSecaoPerfilAberta] = useState<string | null>(null);
  const [previewCapa, setPreviewCapa] = useState(false);
  const [previewSobre, setPreviewSobre] = useState(false);
  const [previewSecaoSite, setPreviewSecaoSite] = useState<string | null>(null);
  const [profissionalParaAdicionar, setProfissionalParaAdicionar] = useState('');
  const [formHorario, setFormHorario] = useState({ profissional_id: '', dia_semana: '1', hora_inicio: '09:00', hora_fim: '18:00' });
  const [formProduto, setFormProduto] = useState({ nome: '', custo: '' });
  const [formUsuario, setFormUsuario] = useState({ nome_usuario: '', email: '', senha: '', pode_ver_outros_profissionais: false, pode_ver_financeiro: false, abas_permitidas: [...ABAS_PADRAO_PROFISSIONAL] as string[] });
  const [usuariosProf, setUsuariosProf] = useState<{ id: string; nome_usuario: string; email: string; papel: string; pode_ver_outros_profissionais: boolean; pode_ver_financeiro: boolean; profissional_id?: string | null; abas_permitidas?: string[] }[]>([]);
  const [cadastroComLogin, setCadastroComLogin] = useState(true);
  const [modalTrocarSenha, setModalTrocarSenha] = useState(false);
  const [novaSenhaProf, setNovaSenhaProf] = useState('');
  const [confirmarSenhaProf, setConfirmarSenhaProf] = useState('');
  const [modalCriarLogin, setModalCriarLogin] = useState(false);
  const [modalSenha, setModalSenha] = useState(false);
  const [novoEmailAcesso, setNovoEmailAcesso] = useState('');
  const [senhaAtualEmail, setSenhaAtualEmail] = useState('');
  const [erroEmail, setErroEmail] = useState('');
  useEffect(() => { if (sessao?.usuario.email) setNovoEmailAcesso(sessao.usuario.email); }, [sessao?.usuario.email]);

  // Equipe: com uma única profissional (planos Básico/Intermediário),
  // ela já entra selecionada, sem precisar escolher.
  const profSelecionado = profissionais.find((p) => p.id === profSelecionadoId) ?? (profissionais.length === 1 ? profissionais[0] : undefined);
  useEffect(() => {
    if (profSelecionado) {
      setFormEdicaoProf({ nome: profSelecionado.nome, especialidade: profSelecionado.especialidade ?? '', descricao: profSelecionado.descricao ?? '', foto_url: profSelecionado.foto_url ?? '' });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profSelecionado?.id]);
  const [mostrarEsqueci, setMostrarEsqueci] = useState(false);
  const [emailEsqueci, setEmailEsqueci] = useState('');
  const [avisoEsqueci, setAvisoEsqueci] = useState('');

  const token = sessao?.token;
  const master = sessao?.usuario.papel === 'master';
  const abasUsuario: string[] = sessao?.usuario.abas ?? [...ABAS_PADRAO_PROFISSIONAL, ...(sessao?.usuario.pode_ver_financeiro ? ['financeiro'] : [])];
  const temAba = (a: Aba) => master || abasUsuario.includes(a);
  const assinatura = pagamento
    ? { situacao: pagamento.situacao ?? '', bloqueada: Boolean(pagamento.bloqueada), bloqueio_manual: Boolean(pagamento.bloqueio_manual), vencimento: pagamento.vencimento ?? null, tolerancia_ate: pagamento.tolerancia_ate ?? null, teste_ate: pagamento.teste_ate ?? null, primeiro_mes_pago: pagamento.primeiro_mes_pago ?? '' }
    : sessao?.assinatura;
  // Para o master, os avisos só aparecem depois que a situação
  // fresca chega da API; antes disso, o login salvo mostraria
  // a situação antiga por 1-2 segundos.
  const assinaturaPronta = sessao?.usuario.papel !== 'master' || pagamento !== null;
  const bloqueada = Boolean(assinatura?.bloqueada);
  const formatarDataCurta = (iso: string) => {
    const [ano, mes, dia] = iso.slice(0, 10).split('-');
    return `${dia}/${mes}/${ano}`;
  };

  const carregarBase = useCallback(async () => {
    if (!token) return;
    const [profs, servs, prods, hors, emp] = await Promise.all([
      api<Profissional[]>(`/api/admin/${slug}/profissionais`, {}, token),
      temAba('servicos') || temAba('agenda') ? api<Servico[]>(`/api/admin/${slug}/servicos`, {}, token).catch(() => [] as Servico[]) : Promise.resolve([] as Servico[]),
      master ? api<Produto[]>(`/api/admin/${slug}/produtos`, {}, token).catch(() => [] as Produto[]) : Promise.resolve([] as Produto[]),
      api<Horario[]>(`/api/admin/${slug}/horarios`, {}, token),
      api<Empresa & { pix_qr_code_url: string | null; pix_copia_cola: string | null }>(`/api/admin/${slug}/empresa`, {}, token),
    ]);
    setProfissionais(profs);
    setServicos(servs);
    setProdutos(prods);
    setHorarios(hors);
    setPerfil(emp);
    esconderSplash();
    salvarBrandingCache(slug, emp);
    if (sessao?.usuario.papel === 'master') {
      setUsuariosProf(await api<typeof usuariosProf>(`/api/admin/${slug}/usuarios-profissionais`, {}, token).catch(() => []));
    }
  }, [slug, token, sessao?.usuario.papel]);

  const [carregandoAgenda, setCarregandoAgenda] = useState(false);
  useEffect(() => {
    if (!token) return;
    if (subAbaServicos === 'mensalidades') void api(`/api/admin/${slug}/mensalidades`, {}, token).then((r) => setMensalidades(r as typeof mensalidades)).catch(() => undefined);
    if (subAbaServicos === 'vales') void api(`/api/admin/${slug}/vales`, {}, token).then((r) => setVales(r as typeof vales)).catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subAbaServicos, slug, token]);
  const [agenda15, setAgenda15] = useState<AgendaItem[]>([]);
  const carregarAgenda = useCallback(async () => {
    if (!token) return;
    setCarregandoAgenda(true);
    try {
      const itens = await api<AgendaItem[]>(`/api/admin/${slug}/agenda?data=${dataAgenda}`, {}, token);
      setAgenda(itens);
      try { localStorage.setItem(`plinweb-agenda-${slug}`, JSON.stringify({ data: dataAgenda, itens })); } catch { /* cache opcional */ }
    } finally {
      setCarregandoAgenda(false);
    }
    if (perfil?.plano === 'completo') {
      setListaEspera(await api<EntradaEspera[]>(`/api/admin/${slug}/lista-espera`, {}, token).catch(() => []));
    }
  }, [slug, token, dataAgenda, perfil?.plano]);

  // Agenda sempre fresca: atualiza ao voltar pra aba/app e a cada 60s com o painel aberto.
  useEffect(() => {
    if (!token) return;
    const atualizar = () => { if (!document.hidden) void carregarAgenda(); };
    const intervalo = setInterval(atualizar, 60000);
    document.addEventListener('visibilitychange', atualizar);
    window.addEventListener('focus', atualizar);
    return () => {
      clearInterval(intervalo);
      document.removeEventListener('visibilitychange', atualizar);
      window.removeEventListener('focus', atualizar);
    };
  }, [token, carregarAgenda]);

  const carregarExtras = useCallback(async () => {
    if (!token) return;
    setNotificacoes(await api<Notificacao[]>(`/api/admin/${slug}/notificacoes`, {}, token));
    if (temAba('whatsapp')) {
      const [info, usoMes, iaMes] = await Promise.all([
        api<WhatsappInfo>(`/api/admin/${slug}/whatsapp`, {}, token),
        api<UsoWhatsapp>(`/api/admin/${slug}/whatsapp/uso`, {}, token),
        api<{ mensagens: number; custo: number; incluso: number; excedente: number; excedente_mes_anterior: number }>(`/api/admin/${slug}/ia-uso`, {}, token).catch(() => null),
      ]);
      setWhatsappInfo(info);
      setUso(usoMes);
      setUsoIa(iaMes);
      setConversasIa(await api<Array<{ telefone: string; ultima_mensagem: string; atualizado_em: string; humano: boolean; pausado_ate: string | null }>>(`/api/admin/${slug}/ia-conversas`, {}, token).catch(() => []));
    }
    if (sessao?.usuario.papel === 'master') {
      setPagamento(await api<PagamentoInfo>(`/api/admin/${slug}/pagamento`, {}, token));
    }
  }, [slug, token, sessao?.usuario.papel]);

  useEffect(() => {
    if (aba === 'profissionais' && subAbaEquipe === 'folgas' && token) {
      api<{ folgas: Folga[] }>(`/api/admin/${slug}/folgas`, {}, token)
        .then((r) => { setFolgas(r.folgas); setFolgasErro(''); })
        .catch((err: Error) => setFolgasErro(err.message));
    }
  }, [aba, slug, token]);

  useEffect(() => {
    if (aba === 'financeiro' && token && master) {
      api<{ vendas: typeof vendasCrediario }>(`/api/admin/${slug}/produto-parcelas`, {}, token)
        .then((r) => setVendasCrediario(r.vendas ?? []))
        .catch(() => setVendasCrediario([]));
      void carregarDespesasEDemonstrativo(mesFinanceiro);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aba, slug, token, master]);

  useEffect(() => {
    if (aba === 'clientes' && token) {
      void api(`/api/admin/${slug}/clientes/resumo`, {}, token).then((r) => setResumoClientes(r as typeof resumoClientes)).catch(() => undefined);
      void api(`/api/admin/${slug}/clientes`, {}, token).then((r) => setListaClientes(r as typeof listaClientes)).catch(() => undefined);
    }
    if (aba === 'produtos' && token) {
      api(`/api/admin/${slug}/produto-reservas`, {}, token)
        .then((r) => setReservasProdutos(r as typeof reservasProdutos))
        .catch((err: Error) => setErro(err.message));
      api<{ formas: { pix: boolean; cartao: boolean; dinheiro: boolean; crediario: boolean }; max_parcelas: number; entrega?: { entrega_ativo: boolean; taxa_entrega: number; frete_gratis_acima: number | null } }>(`/api/${slug}/produtos`)
        .then((r) => setFormasVenda({ ...r.formas, max_parcelas: r.max_parcelas ?? 3, entrega_ativo: r.entrega?.entrega_ativo ?? false, taxa_entrega: r.entrega?.taxa_entrega ?? 0, frete_gratis_acima: r.entrega?.frete_gratis_acima ?? null }))
        .catch(() => undefined);
      api<Produto[]>(`/api/admin/${slug}/produtos`, {}, token).then(setProdutos).catch(() => undefined);
    }
  }, [aba, slug, token]);

  useEffect(() => {
    if (aba === 'site' && sessao && master) {
      void api<{ dominio: string | null; tipo: string | null; vencimento: string | null; pendente: boolean; endereco_atual: string }>(`/api/admin/${slug}/dominio`, {}, token).then(setDominioInfo).catch(() => setDominioInfo(null));
    }
    if (aba === 'site' && sessao && !siteCarregado) {
      api<{ site_ativo: boolean; site_bloqueado?: boolean; promocoes?: { id: string; servico_id: string; servico_nome: string; titulo: string; descricao: string; preco_promocional: number }[]; combos?: { id: string; titulo: string; descricao: string; preco: number; servicos: { id: string; nome: string }[] }[]; destaques?: { id: string; imagem_url: string; categoria: string; legenda: string; link: string }[]; conteudo: { titulo?: string; sobre?: string; foto_capa_url?: string; fotos?: string[]; instagram?: string; endereco?: string; tema?: string; depoimentos?: { nome: string; texto: string; foto_url?: string | null }[]; avaliacao?: string; promocoes_ativo?: boolean; combos_ativo?: boolean; destaques_ativo?: boolean; horarios_funcionamento?: { dia_semana: number; aberto: boolean; abre?: string | null; fecha?: string | null }[] | null; facebook?: string; tiktok?: string; youtube?: string; sobre_titulo?: string; foto_fachada_url?: string; email_contato?: string } | null }>(`/api/admin/${slug}/site`, {}, token)
        .then((r) => {
          setSiteAtivo(r.site_ativo);
          setSiteBloqueado(Boolean(r.site_bloqueado));
          setPromocoesSite(r.promocoes ?? []);
          setCombosSite(r.combos ?? []);
          setDestaquesSite(r.destaques ?? []);
          if (r.conteudo) setFormSite({
            titulo: r.conteudo.titulo ?? '', sobre: r.conteudo.sobre ?? '', foto_capa_url: r.conteudo.foto_capa_url ?? '',
            fotos: r.conteudo.fotos ?? [], instagram: r.conteudo.instagram ?? '', endereco: r.conteudo.endereco ?? '',
            tema: (r.conteudo.tema === 'c' || r.conteudo.tema === 'd' || r.conteudo.tema === 'e' ? r.conteudo.tema : 'a'), depoimentos: (r.conteudo.depoimentos ?? []).map((d) => ({ nome: d.nome, texto: d.texto, foto_url: d.foto_url ?? '' })), avaliacao: r.conteudo.avaliacao ?? '',
            horarios_funcionamento: [1, 2, 3, 4, 5, 6, 0].map((d) => { const h = r.conteudo?.horarios_funcionamento?.find((x) => x.dia_semana === d); return { dia_semana: d, aberto: h ? h.aberto : d !== 0, abre: h?.abre ?? '09:00', fecha: h?.fecha ?? (d === 6 ? '13:00' : '18:00') }; }),
            facebook: r.conteudo.facebook ?? '', tiktok: r.conteudo.tiktok ?? '', youtube: r.conteudo.youtube ?? '', sobre_titulo: r.conteudo.sobre_titulo ?? '', foto_fachada_url: r.conteudo.foto_fachada_url ?? '', email_contato: r.conteudo.email_contato ?? '',
            promocoes_ativo: Boolean(r.conteudo.promocoes_ativo), combos_ativo: Boolean(r.conteudo.combos_ativo), destaques_ativo: Boolean(r.conteudo.destaques_ativo),
          });
          setSiteCarregado(true);
        })
        .catch((err: Error) => setErro(err.message));
    }
  }, [aba, sessao, siteCarregado, slug, token]);

  useEffect(() => {
    if (bloqueada && !['pagamento', 'perfil', 'suporte'].includes(aba)) setAba(master ? 'pagamento' : 'perfil');
  }, [bloqueada, aba, master]);

  // Token expirado/inválido: volta ao login sem mostrar erro.
  function tratarErro(err: unknown) {
    if (err instanceof ApiError && err.status === 401) {
      localStorage.removeItem(chaveAdmin(slug));
      setSessao(null);
      setErro('');
      return;
    }
    setErro(err instanceof Error ? err.message : 'Algo deu errado. Tente de novo.');
  }

  useEffect(() => {
    if (!token) return;
    carregarBase().catch(tratarErro);
    carregarAgenda().catch(tratarErro);
    carregarExtras().catch(tratarErro);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, carregarBase, carregarAgenda, carregarExtras]);

  /* Horários livres do agendamento manual (mesma disponibilidade do link público). */
  useEffect(() => {
    const { profissional_id, servico_id, data } = formNovoAgendamento;
    if (!mostrarNovoAgendamento || !profissional_id || !servico_id || !data) { setHorariosLivres([]); return; }
    setCarregandoHorarios(true);
    api<{ horarios: { inicio: string; fim: string }[] }>(`/api/${slug}/disponibilidade?profissional_id=${profissional_id}&servico_id=${servico_id}&data=${data}`)
      .then((r) => setHorariosLivres(r.horarios))
      .catch(() => setHorariosLivres([]))
      .finally(() => setCarregandoHorarios(false));
  }, [mostrarNovoAgendamento, formNovoAgendamento.profissional_id, formNovoAgendamento.servico_id, formNovoAgendamento.data, slug]);

  function abrirNovoAgendamento(profissionalId?: string, hora?: string, data?: string) {
    const profissionalPadrao = profissionalId || (master ? (profissionais.length === 1 ? profissionais[0].id : '') : (sessao?.usuario.profissional_id ?? ''));
    setHoraDesejada(hora ?? '');
    setFormNovoAgendamento({ nome: '', telefone: '', profissional_id: profissionalPadrao, servico_id: '', data: data ?? dataAgenda, horario: '', enviar_confirmacao: true, repeticao: '', data_nascimento: '' });
    setMostrarNovoAgendamento(true);
  }

  // Grade de 15 dias: empresa com 1 profissional (ou filtro em 1) mostra
  // colunas por dia em vez de colunas por profissional.
  const profsGradeCount = profissionais.filter((p) => !filtroProfissionalAgenda || p.id === filtroProfissionalAgenda).length;
  useEffect(() => {
    if (!token || profsGradeCount !== 1) return;
    api<AgendaItem[]>(`/api/admin/${slug}/agenda?data=${dataAgenda}&dias=16`, {}, token).then(setAgenda15).catch(() => undefined);
  }, [token, slug, dataAgenda, profsGradeCount, agenda]);

  useEffect(() => {
    if (!horaDesejada || formNovoAgendamento.horario || horariosLivres.length === 0) return;
    const slot = horariosLivres.find((h) => {
      const d = new Date(h.inicio);
      return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}` === horaDesejada;
    });
    if (slot) setFormNovoAgendamento((f) => ({ ...f, horario: slot.inicio }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [horariosLivres, horaDesejada]);

  async function salvarNovoAgendamento() {
    setErro('');
    setAviso('');
    setOcupado(true);
    try {
      const r = await api<{ criados: number; pulados: { data_hora_inicio: string; motivo: string }[] }>(`/api/admin/${slug}/agenda`, {
        method: 'POST',
        body: JSON.stringify({
          cliente_nome: formNovoAgendamento.nome,
          cliente_telefone: formNovoAgendamento.telefone,
          profissional_id: formNovoAgendamento.profissional_id,
          servico_id: formNovoAgendamento.servico_id,
          data_hora_inicio: formNovoAgendamento.horario,
          enviar_confirmacao: formNovoAgendamento.enviar_confirmacao,
          ...(formNovoAgendamento.repeticao ? { repeticao: formNovoAgendamento.repeticao } : {}),
          ...(formNovoAgendamento.data_nascimento ? { data_nascimento: formNovoAgendamento.data_nascimento } : {}),
        }),
      }, token);
      setDataAgenda(formNovoAgendamento.data);
      setMostrarNovoAgendamento(false);
      const puladosTxt = r.pulados?.length ? ` ${r.pulados.length} data(s) pulada(s) por horário ocupado ou folga.` : '';
      setAviso(r.criados > 1 ? `Retorno criado: ${r.criados} agendamentos no ano.${puladosTxt}` : 'Agendamento criado.');
      await carregarAgenda();
    } catch (err) {
      tratarErro(err);
    } finally {
      setOcupado(false);
    }
  }

  async function recarregarComponentesSite() {
    const r = await api<{ promocoes?: typeof promocoesSite; combos?: typeof combosSite; destaques?: typeof destaquesSite }>(`/api/admin/${slug}/site`, {}, token);
    setPromocoesSite(r.promocoes ?? []);
    setCombosSite(r.combos ?? []);
    setDestaquesSite(r.destaques ?? []);
  }

  async function alternarComponenteSite(campo: 'promocoes_ativo' | 'combos_ativo' | 'destaques_ativo', valor: boolean) {
    setFormSite({ ...formSite, [campo]: valor });
    await acao(async () => { await api(`/api/admin/${slug}/site`, { method: 'PUT', body: JSON.stringify({ [campo]: valor }) }, token); }, valor ? 'Componente ligado no site.' : 'Componente desligado no site.');
  }

  // Reduz a foto no navegador antes de enviar: o site abre mais rápido.
  async function comprimirImagem(arquivo: File): Promise<File> {
    if (!arquivo.type.startsWith('image/') || arquivo.type === 'image/gif') return arquivo;
    try {
      const bitmap = await createImageBitmap(arquivo);
      const MAX = 1600;
      const escala = Math.min(1, MAX / Math.max(bitmap.width, bitmap.height));
      if (escala === 1 && arquivo.size < 400_000) return arquivo;
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(bitmap.width * escala);
      canvas.height = Math.round(bitmap.height * escala);
      const ctx = canvas.getContext('2d');
      if (!ctx) return arquivo;
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const ehPng = arquivo.type === 'image/png';
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, ehPng ? 'image/png' : 'image/jpeg', 0.82));
      if (!blob || blob.size >= arquivo.size) return arquivo;
      const nome = ehPng ? arquivo.name : arquivo.name.replace(/\.[^.]+$/, '') + '.jpg';
      return new File([blob], nome, { type: blob.type });
    } catch {
      return arquivo;
    }
  }

  async function enviarImagem(arquivoOriginal: File): Promise<string> {
    const arquivo = await comprimirImagem(arquivoOriginal);
    const form = new FormData();
    form.append('arquivo', arquivo);
    const r = await apiForm<{ url: string }>(`/api/admin/${slug}/upload-imagem`, form, token);
    return r.url;
  }

  async function login(ev: React.FormEvent) {
    ev.preventDefault();
    setErro('');
    setEnviandoLogin(true);
    try {
      const r = await api<Sessao>(`/api/admin/${slug}/login`, { method: 'POST', body: JSON.stringify({ nome_usuario: nomeUsuario, senha, permanente: manterConectado }) });
      localStorage.setItem(chaveAdmin(slug), JSON.stringify(r));
      localStorage.setItem(`plinweb-login-permanente-${slug}`, manterConectado ? '1' : '0');
      setSessao(r);
    } catch (err) {
      setErro((err as Error).message);
    } finally {
      setEnviandoLogin(false);
    }
  }

  function sair() {
    localStorage.removeItem(chaveAdmin(slug));
    setSessao(null);
  }

  const [empresaPublica, setEmpresaPublica] = useState<{ nome_exibicao: string; imagem_url: string | null; cor_primaria: string | null; cor_secundaria: string | null } | null>(() => lerBrandingCache(slug));

  useEffect(() => { acordarApi(); }, []);

  useEffect(() => {
    if (!sessao) {
      api<{ nome_exibicao: string; imagem_url: string | null; cor_primaria: string | null; cor_secundaria: string | null }>(`/api/empresas/${slug}`)
        .then((e) => { setEmpresaPublica(e); salvarBrandingCache(slug, e); esconderSplash(); })
        .catch(() => esconderSplash());
    }
  }, [sessao, slug]);

  const [ocupado, setOcupado] = useState(false);

  async function acao(fn: () => Promise<void>, okMsg: string) {
    setErro('');
    setAviso('');
    setOcupado(true);
    try {
      await fn();
      setAviso(okMsg);
      await carregarBase();
      await carregarAgenda();
      await carregarExtras();
    } catch (err) {
      tratarErro(err);
    } finally {
      setOcupado(false);
    }
  }

  const ehLoja = perfil?.tipo === 'loja';
  const extrasEmpresa = (perfil as { extras?: { produtos?: boolean; mensalidades?: boolean; turmas?: boolean } })?.extras;
  // Regra dos planos (Christopher, 2026-12-10): Básico = só o tipo principal;
  // Intermediário = principal + 1 módulo (turmas OU produtos, nunca os dois);
  // Completo = os três. O Master liga/desliga os extras dentro dessa regra.
  const turmasExtra = extrasEmpresa?.turmas === true;
  let moduloTurmas = perfil?.tipo === 'turmas';
  let extraProdutos = false;
  if (perfil?.plano === 'completo') {
    moduloTurmas = moduloTurmas || extrasEmpresa?.turmas !== false;
    extraProdutos = extrasEmpresa?.produtos !== false;
  } else if (perfil?.plano === 'intermediario') {
    if (perfil?.tipo === 'turmas') {
      extraProdutos = extrasEmpresa?.produtos !== false;
    } else if (turmasExtra) {
      moduloTurmas = true;
    } else {
      extraProdutos = extrasEmpresa?.produtos !== false;
    }
  }
  const ehTurmas = moduloTurmas;
  // Mensalidades faz parte do módulo de turmas (Christopher, 2026-12-11):
  // Intermediário com produtos como adicional não vê mensalidades.
  const extraMensalidades = moduloTurmas;
  const abasVisiveis = (bloqueada
    ? (master ? (['pagamento', 'perfil', 'suporte'] as Aba[]) : (['perfil', 'suporte'] as Aba[]))
    : master
      ? (ehLoja
        ? (['produtos', 'financeiro', 'whatsapp', 'site', 'pagamento', 'perfil', 'suporte'] as Aba[])
        : ehTurmas
          ? ((['turmas', 'alunos', 'agenda', 'profissionais', 'produtos', 'financeiro', 'whatsapp', 'site', 'pagamento', 'perfil', 'suporte'] as Aba[]).filter((a) => (a !== 'financeiro' || abasUsuario.includes('financeiro')) && (a !== 'produtos' || extraProdutos)))
          : ((['agenda', 'clientes', 'profissionais', 'servicos', 'produtos', 'financeiro', 'whatsapp', 'site', 'pagamento', 'perfil', 'suporte'] as Aba[]).filter((a) => (a !== 'financeiro' || abasUsuario.includes('financeiro')) && (a !== 'produtos' || extraProdutos))))
      : ABAS_PROFISSIONAL.map((a) => a.chave).filter((a) => abasUsuario.includes(a)));
  useEffect(() => {
    if (sessao && abasVisiveis.length > 0 && !abasVisiveis.includes(aba)) setAba(abasVisiveis[0]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessao, bloqueada, aba]);

  if (!sessao) {
    return (
      <div className="container login-pagina" style={{ '--cor-primaria': empresaPublica?.cor_primaria || '#7C3AED', '--cor-secundaria': empresaPublica?.cor_secundaria || '#6D28D9' } as React.CSSProperties}>
        <div className="card login-card">
          <div className="login-topo">
            {empresaPublica?.imagem_url ? (
              <img className="login-logo-img" src={empresaPublica.imagem_url} alt={empresaPublica.nome_exibicao} />
            ) : (
              <span className="login-logo" aria-hidden="true">
                <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="3" width="7" height="7" rx="1.5" /><rect x="14" y="3" width="7" height="7" rx="1.5" /><rect x="3" y="14" width="7" height="7" rx="1.5" /><rect x="14" y="14" width="7" height="7" rx="1.5" /></svg>
              </span>
            )}
            <h1>Admin{empresaPublica ? ` — ${empresaPublica.nome_exibicao}` : ` — ${slug}`}</h1>
          </div>
          <form onSubmit={login}>
            <label>Usuário ou e-mail</label>
            <input value={nomeUsuario} onChange={(e) => setNomeUsuario(e.target.value)} required />
            <label>Senha</label>
            <CampoSenha value={senha} onChange={setSenha} required autoComplete="current-password" />
            <label className="check-linha">
              <input type="checkbox" checked={manterConectado} onChange={(e) => setManterConectado(e.target.checked)} />
              Manter conectado neste aparelho
            </label>
            <p className="muted" style={{ margin: '2px 0 10px', fontSize: 13 }}>Marcado: você entra direto pelo link, sem logar de novo. Desmarcado: o login dura 24 horas.</p>
            {erro && <p className="erro">{erro}</p>}
            <button className="btn" type="submit" disabled={enviandoLogin}>{enviandoLogin ? <><span className="spinner" />Entrando…</> : 'Entrar'}</button>
          </form>
          {!mostrarEsqueci ? (
            <p className="login-esqueci"><button className="link-texto" type="button" onClick={() => setMostrarEsqueci(true)}>Esqueci minha senha</button></p>
          ) : (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                setErro('');
                setAvisoEsqueci('');
                void api<{ mensagem: string }>(`/api/admin/${slug}/esqueci-senha`, { method: 'POST', body: JSON.stringify({ email: emailEsqueci }) })
                  .then((r) => setAvisoEsqueci(r.mensagem))
                  .catch((err: Error) => setErro(err.message));
              }}
            >
              <label>Seu e-mail de acesso</label>
              <input type="email" value={emailEsqueci} onChange={(e) => setEmailEsqueci(e.target.value)} required />
              {avisoEsqueci && <p className="ok">{avisoEsqueci}</p>}
              <button className="btn" type="submit">Enviar link de redefinição</button>
            </form>
          )}
        </div>
      </div>
    );
  }

  const ICONES_ABA: Record<Aba, React.ReactNode> = {
    agenda: (<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="3" y="4" width="18" height="18" rx="2" /><path d="M16 2v4M8 2v4M3 10h18" /></svg>),
    turmas: (<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="3" y="4" width="18" height="18" rx="2" /><path d="M3 10h18M8 2v4M16 2v4" /></svg>),
    alunos: (<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M22 10L12 5 2 10l10 5 10-5z" /><path d="M6 12.5V16c0 1.7 2.7 3 6 3s6-1.3 6-3v-3.5" /></svg>),
    profissionais: (<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M23 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" /></svg>),
    servicos: (<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="6" cy="6" r="3" /><circle cx="6" cy="18" r="3" /><path d="M20 4 8.12 15.88M14.47 14.48 20 20M8.12 8.12 12 12" /></svg>),
    financeiro: (<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M3 3v18h18" /><path d="M7 15l4-6 4 3 5-7" /></svg>),
    whatsapp: (<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z" /></svg>),
    site: (<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="10" /><path d="M2 12h20M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z" /></svg>),
    pagamento: (<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="2" y="5" width="20" height="14" rx="2" /><path d="M2 10h20" /></svg>),
    perfil: (<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M3 21h18M5 21V7l7-4 7 4v14" /><path d="M9 21v-6h6v6" /></svg>),
    suporte: (<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="10" /><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3" /><path d="M12 17h.01" /></svg>),
    produtos: (<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z" /><path d="M3 6h18" /><path d="M16 10a4 4 0 0 1-8 0" /></svg>),
    clientes: (<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" /><circle cx="12" cy="7" r="4" /></svg>),
  };

  // ---- Preview das seções do site (mesmo padrão da Capa e do Sobre nós) ----
  const academiaPreview = formSite.tema === 'e';
  const estiloPreviewSecao = { '--cor-primaria': empresaPublica?.cor_primaria ?? perfil.cor_primaria ?? '#7C3AED', '--cor-secundaria': empresaPublica?.cor_secundaria ?? perfil.cor_secundaria ?? '#7C3AED' } as React.CSSProperties;
  const precoOriginalPreview = (servicoId: string) => {
    const sv = servicos.find((x) => x.id === servicoId);
    if (!sv) return null;
    const precos = (sv.profissional_servicos ?? []).filter((v) => v.preco != null).map((v) => Number(v.preco));
    return precos.length ? Math.min(...precos) : Number(sv.preco);
  };
  const DIAS_PREVIEW = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];
  const horariosAgrupadosPreview = (() => {
    const porDia = [1, 2, 3, 4, 5, 6, 0].map((d) => {
      const h = formSite.horarios_funcionamento.find((x) => x.dia_semana === d);
      return { dia: d, faixa: h?.aberto && h.abre && h.fecha ? `${h.abre}–${h.fecha}` : 'Fechado' };
    });
    const grupos: { dias: number[]; faixa: string }[] = [];
    for (const h of porDia) {
      const ultimo = grupos[grupos.length - 1];
      if (ultimo && ultimo.faixa === h.faixa) ultimo.dias.push(h.dia);
      else grupos.push({ dias: [h.dia], faixa: h.faixa });
    }
    return grupos.map((g) => ({
      rotulo: g.dias.length === 1 ? DIAS_PREVIEW[g.dias[0]] : g.dias.length === 2 ? `${DIAS_PREVIEW[g.dias[0]]} e ${DIAS_PREVIEW[g.dias[1]].toLowerCase()}` : `${DIAS_PREVIEW[g.dias[0]]} a ${DIAS_PREVIEW[g.dias[g.dias.length - 1]].toLowerCase()}`,
      faixa: g.faixa,
    }));
  })();
  const formatarTelefonePreview = (digitos: string) => {
    const d = digitos.replace(/\D/g, '');
    const nacional = d.startsWith('55') ? d.slice(2) : d;
    if (nacional.length === 11) return `(${nacional.slice(0, 2)}) ${nacional.slice(2, 7)}-${nacional.slice(7)}`;
    if (nacional.length === 10) return `(${nacional.slice(0, 2)}) ${nacional.slice(2, 6)}-${nacional.slice(6)}`;
    return digitos;
  };
  const whatsappPreview = (perfil.whatsapp_telefone ?? '').replace(/\D/g, '');
  const redesPreview = [
    formSite.instagram ? { nome: 'Instagram', url: formSite.instagram.startsWith('http') ? formSite.instagram : `https://instagram.com/${formSite.instagram.replace('@', '')}`, icone: <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="2" y="2" width="20" height="20" rx="5" /><circle cx="12" cy="12" r="4" /><circle cx="17.5" cy="6.5" r="1" fill="currentColor" stroke="none" /></svg> } : null,
    formSite.facebook ? { nome: 'Facebook', url: formSite.facebook.startsWith('http') ? formSite.facebook : `https://facebook.com/${formSite.facebook.replace('@', '')}`, icone: <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor"><path d="M14 9h3l-.5 3H14v9h-3.5v-9H8V9h2.5V7.1C10.5 4.6 12 3 14.6 3H17v3h-1.8c-.9 0-1.2.4-1.2 1.2V9Z" /></svg> } : null,
    formSite.tiktok ? { nome: 'TikTok', url: formSite.tiktok.startsWith('http') ? formSite.tiktok : `https://tiktok.com/@${formSite.tiktok.replace('@', '')}`, icone: <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor"><path d="M16.6 3c.4 2 1.8 3.6 3.9 3.9v3c-1.5 0-2.9-.5-3.9-1.3v6.6c0 3.4-2.4 5.8-5.6 5.8A5.5 5.5 0 0 1 5.5 15c0-3.2 2.6-5.6 5.9-5.4v3.1c-1.5-.3-2.8.7-2.8 2.3 0 1.4 1.1 2.5 2.5 2.5 1.5 0 2.5-1.1 2.5-2.8V3h3Z" /></svg> } : null,
    formSite.youtube ? { nome: 'YouTube', url: formSite.youtube.startsWith('http') ? formSite.youtube : `https://youtube.com/@${formSite.youtube.replace('@', '')}`, icone: <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor"><path d="M22 12s0-3.3-.4-4.8a2.5 2.5 0 0 0-1.8-1.8C18.3 5 12 5 12 5s-6.3 0-7.8.4A2.5 2.5 0 0 0 2.4 7.2C2 8.7 2 12 2 12s0 3.3.4 4.8c.2.9.9 1.6 1.8 1.8 1.5.4 7.8.4 7.8.4s6.3 0 7.8-.4a2.5 2.5 0 0 0 1.8-1.8c.4-1.5.4-4.8.4-4.8ZM10 15.5v-7l6 3.5-6 3.5Z" /></svg> } : null,
    whatsappPreview ? { nome: 'WhatsApp', url: `https://wa.me/${whatsappPreview}`, icone: <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor"><path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Zm5.2 14.2c-.2.6-1.3 1.2-1.8 1.2-.5.1-1 .2-3.4-.7-2.9-1.2-4.7-4.1-4.9-4.3-.1-.2-1.1-1.5-1.1-2.9s.7-2 1-2.3c.2-.3.5-.3.7-.3h.5c.2 0 .4 0 .6.5l.9 2.1c.1.2.1.4 0 .6l-.4.6-.4.5c-.1.1-.3.3-.1.6.2.3.8 1.4 1.8 2.2 1.2 1.1 2.3 1.5 2.6 1.6.3.1.5.1.7-.1l1-1.2c.2-.3.4-.2.7-.1l2.1 1c.3.2.5.3.6.4 0 .1 0 .7-.2 1.2Z" /></svg> } : null,
  ].filter(Boolean) as { nome: string; url: string; icone: React.ReactNode }[];
  const botaoPreviewSecao = (chave: string) => (
    <div className="preview-bloco">
      <button type="button" className="btn btn-secundario" onClick={() => setPreviewSecaoSite(chave)}>Ver preview</button>
      <p className="preview-legenda">Preview: veja como fica no site.</p>
    </div>
  );
  const conteudoPreviewSecao = (chave: string): { conteudo: React.ReactNode; vazio?: string } => {
    const escala = (interno: React.ReactNode) => (
      <div className={`preview-escala site-empresa site-tema-${formSite.tema}`} style={estiloPreviewSecao}>{interno}</div>
    );
    const corpo = (secao: React.ReactNode) => escala(<main className="site-corpo">{secao}</main>);
    if (chave === 'promocoes') {
      if (!formSite.promocoes_ativo) return { conteudo: null, vazio: 'Esta seção está desligada: ligue "Mostrar promoções no site" para ela aparecer.' };
      if (promocoesSite.length === 0) return { conteudo: null, vazio: 'Esta seção não aparece no site enquanto estiver vazia.' };
      return { conteudo: corpo(
        <section>
          <h2>{academiaPreview ? 'Planos e ofertas' : 'Promoções'}</h2>
          <div className="site-grade">
            {promocoesSite.map((p) => {
              const original = precoOriginalPreview(p.servico_id);
              return (
                <article className="site-card site-promocao" key={p.id}>
                  <span className="site-promo-selo">Promoção</span>
                  <h3>{p.titulo}</h3>
                  <p className="site-promo-servico">{p.servico_nome}</p>
                  {p.descricao && <p>{p.descricao}</p>}
                  <p className="site-preco">
                    {original != null && original > p.preco_promocional && <span className="site-preco-antigo">{formatarPreco(original)}</span>}
                    {formatarPreco(p.preco_promocional)}
                  </p>
                  <span className="btn">Agendar</span>
                </article>
              );
            })}
          </div>
        </section>
      ) };
    }
    if (chave === 'combos') {
      const planosPreview = academiaPreview ? (mensalidades?.planos ?? []) : [];
      if (!formSite.combos_ativo && planosPreview.length === 0) return { conteudo: null, vazio: 'Esta seção está desligada: ligue "Mostrar combos no site" para ela aparecer.' };
      if (combosSite.length === 0 && planosPreview.length === 0) return { conteudo: null, vazio: 'Esta seção não aparece no site enquanto estiver vazia.' };
      return { conteudo: corpo(
        <section>
          <h2>{academiaPreview ? 'Planos' : 'Combos especiais'}</h2>
          <div className="site-grade">
            {planosPreview.map((p) => (
              <article className="site-card site-combo" key={p.id}>
                <h3>{p.nome}</h3>
                <p className="site-preco">{formatarPreco(p.valor)}/mês</p>
                <span className="btn">Quero esse plano</span>
              </article>
            ))}
            {(formSite.combos_ativo ? combosSite : []).map((c) => (
              <article className="site-card site-combo" key={c.id}>
                <h3>{c.titulo}</h3>
                {c.descricao && <p>{c.descricao}</p>}
                <ul className="site-combo-servicos">
                  {c.servicos.map((sv) => <li key={sv.id}>{sv.nome}</li>)}
                </ul>
                <p className="site-preco">{formatarPreco(c.preco)}</p>
                <span className="btn">{whatsappPreview ? 'Agendar combo' : 'Agendar'}</span>
              </article>
            ))}
          </div>
        </section>
      ) };
    }
    if (chave === 'destaques') {
      if (!formSite.destaques_ativo) return { conteudo: null, vazio: 'Esta seção está desligada: ligue "Mostrar destaques do Instagram no site" para ela aparecer.' };
      if (destaquesSite.length === 0) return { conteudo: null, vazio: 'Esta seção não aparece no site enquanto estiver vazia.' };
      const categorias = [...new Set(destaquesSite.map((d) => d.categoria).filter(Boolean))];
      return { conteudo: corpo(
        <section>
          <h2>Destaques do Instagram</h2>
          {categorias.length > 1 && (
            <div className="site-filtros">
              <button type="button" className="site-filtro ativo">Todas</button>
              {categorias.map((c) => <button type="button" key={c} className="site-filtro">{c}</button>)}
            </div>
          )}
          <div className="site-destaques">
            {destaquesSite.map((d) => (
              <figure className="site-destaque" key={d.id}>
                <img src={d.imagem_url} alt={d.legenda || 'Publicação no Instagram'} />
                {d.legenda && <p>{d.legenda}</p>}
              </figure>
            ))}
          </div>
          {formSite.instagram && (
            <p className="site-seguir"><span className="btn">Seguir no Instagram</span></p>
          )}
        </section>
      ) };
    }
    if (chave === 'fotos') {
      const fotos = formSite.fotos.filter(Boolean);
      if (fotos.length === 0) return { conteudo: null, vazio: 'Esta seção não aparece no site enquanto estiver vazia.' };
      return { conteudo: corpo(
        <section>
          <h2>{academiaPreview ? 'O tatame' : 'Nosso trabalho'}</h2>
          <div className="site-fotos">
            {fotos.map((f, i) => <img key={i} src={f} alt={`Foto ${i + 1}`} />)}
          </div>
        </section>
      ) };
    }
    if (chave === 'depoimentos') {
      const deps = formSite.depoimentos.filter((d) => d.nome.trim() || d.texto.trim());
      if (deps.length === 0) return { conteudo: null, vazio: 'Esta seção não aparece no site enquanto estiver vazia.' };
      return { conteudo: corpo(
        <section>
          <h2>{academiaPreview ? 'Quem treina aqui' : 'O que dizem os clientes'}</h2>
          <div className="site-grade">
            {deps.map((d, i) => (
              <article className="site-card site-depoimento" key={i}>
                <p className="site-estrelas" aria-label="5 estrelas">★★★★★</p>
                <p>“{d.texto}”</p>
                <p className="site-depoimento-nome">
                  {d.foto_url && <img className="site-depoimento-foto" src={d.foto_url} alt={d.nome} />}
                  {d.nome}
                </p>
              </article>
            ))}
          </div>
        </section>
      ) };
    }
    if (chave === 'horario') {
      return { conteudo: escala(
        <footer className="site-rodape">
          <div className="site-rodape-colunas">
            <div>
              <strong>Horários de funcionamento</strong>
              <div className="site-horarios">
                {horariosAgrupadosPreview.map((h) => (
                  <p key={h.rotulo}><span>{h.rotulo}</span><strong>{h.faixa}</strong></p>
                ))}
              </div>
            </div>
          </div>
          <p className="site-credito">Desenvolvido por Plin Web</p>
        </footer>
      ) };
    }
    if (chave === 'redes') {
      const temAlgo = Boolean(formSite.endereco || redesPreview.length > 0 || whatsappPreview || formSite.email_contato);
      if (!temAlgo) return { conteudo: null, vazio: 'Esta seção não aparece no site enquanto estiver vazia.' };
      return { conteudo: escala(
        <footer className="site-rodape">
          <div className="site-rodape-colunas">
            {formSite.endereco && (
              <div className="site-rodape-contato">
                <strong>Endereço</strong>
                <p><span className="site-endereco-rodape site-endereco-mapa"><svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2a7 7 0 0 0-7 7c0 5.2 7 13 7 13s7-7.8 7-13a7 7 0 0 0-7-7Zm0 9.5A2.5 2.5 0 1 1 12 6.5a2.5 2.5 0 0 1 0 5Z" /></svg>{formSite.endereco}</span></p>
              </div>
            )}
            {redesPreview.length > 0 && (
              <div className="site-rodape-contato">
                <strong>Redes Sociais</strong>
                <div className="site-redes">
                  {redesPreview.map((r) => (
                    <a key={r.nome} href={r.url} target="_blank" rel="noreferrer" aria-label={r.nome} title={r.nome}>{r.icone}</a>
                  ))}
                </div>
              </div>
            )}
            <div className="site-rodape-contato">
              <strong>Contato</strong>
              {whatsappPreview && <p><span>Telefone</span><span className="site-endereco-rodape">{formatarTelefonePreview(whatsappPreview)}</span></p>}
              {formSite.email_contato && <p><span>E-mail</span><span className="site-endereco-rodape">{formSite.email_contato}</span></p>}
            </div>
          </div>
          <p className="site-credito">Desenvolvido por Plin Web</p>
        </footer>
      ) };
    }
    return { conteudo: null, vazio: 'Esta seção não aparece no site enquanto estiver vazia.' };
  };
  const modalPreviewSecao = () => {
    if (!previewSecaoSite) return null;
    const titulos: Record<string, string> = { promocoes: 'Preview das Promoções', combos: 'Preview dos Combos', destaques: 'Preview dos Destaques do Instagram', fotos: 'Preview das Fotos do trabalho', depoimentos: 'Preview dos Depoimentos', horario: 'Preview do Horário de atendimento', redes: 'Preview das Redes sociais e endereço' };
    const classes: Record<string, { desktop: string; celular: string }> = {
      promocoes: { desktop: 'preview-secao', celular: 'preview-secao-cel preview-secao-cel-alta' },
      combos: { desktop: 'preview-secao', celular: 'preview-secao-cel preview-secao-cel-alta' },
      destaques: { desktop: 'preview-secao preview-secao-alta', celular: 'preview-secao-cel preview-secao-cel-alta' },
      fotos: { desktop: 'preview-secao preview-secao-alta', celular: 'preview-secao-cel preview-secao-cel-alta' },
      depoimentos: { desktop: 'preview-secao', celular: 'preview-secao-cel preview-secao-cel-alta' },
      horario: { desktop: 'preview-secao preview-secao-baixa', celular: 'preview-secao-cel preview-secao-cel-baixa' },
      redes: { desktop: 'preview-secao preview-secao-baixa', celular: 'preview-secao-cel preview-secao-cel-baixa' },
    };
    const { conteudo, vazio } = conteudoPreviewSecao(previewSecaoSite);
    const cls = classes[previewSecaoSite] ?? classes.promocoes;
    return (
      <div className="modal-fundo" onClick={() => setPreviewSecaoSite(null)}>
        <div className="modal modal-preview-capa" onClick={(e) => e.stopPropagation()}>
          <h2>{titulos[previewSecaoSite] ?? 'Preview'}</h2>
          {vazio ? (
            <p className="muted">{vazio}</p>
          ) : (
            <>
              <h3>No computador</h3>
              <div className={`preview-desktop ${cls.desktop}`}>{conteudo}</div>
              <h3 style={{ marginTop: 16 }}>No celular</h3>
              <div className={`preview-celular ${cls.celular}`}>{conteudo}</div>
            </>
          )}
          <div className="acoes" style={{ marginTop: 16 }}>
            <button type="button" className="btn btn-secundario" onClick={() => setPreviewSecaoSite(null)}>Fechar</button>
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="container admin-container" style={{ '--cor-primaria': perfil.cor_primaria || empresaPublica?.cor_primaria || '#7C3AED', '--cor-secundaria': perfil.cor_secundaria || empresaPublica?.cor_secundaria || '#6D28D9' } as React.CSSProperties}>
      {ocupado && <div className="processando" role="status"><span className="spinner" />Processando…</div>}
      <header className="master-topo" style={{ background: `linear-gradient(135deg, ${perfil.cor_primaria || empresaPublica?.cor_primaria || '#7C3AED'}, ${perfil.cor_secundaria || empresaPublica?.cor_secundaria || '#6D28D9'})` }}>
        <div className="master-topo-info">
          {(perfil.imagem_url || empresaPublica?.imagem_url) ? (
            <img className="admin-logo" src={(perfil.imagem_url || empresaPublica?.imagem_url) as string} alt="" />
          ) : (
            <span className="master-logo" aria-hidden="true">
              <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="3" y="3" width="7" height="7" rx="1" /><rect x="14" y="3" width="7" height="7" rx="1" /><rect x="3" y="14" width="7" height="7" rx="1" /><rect x="14" y="14" width="7" height="7" rx="1" /></svg>
            </span>
          )}
          <div>
            <h1>Admin</h1>
            <p>{sessao.usuario.nome_usuario} ({sessao.usuario.papel})</p>
          </div>
        </div>
        {assinaturaPronta && assinatura?.situacao === 'teste' && (
          <div className="master-topo-centro">Você está no período de teste gratuito{assinatura.teste_ate ? `, que vai até ${formatarDataCurta(assinatura.teste_ate)}` : ''}.</div>
        )}
        <button className="master-sair" onClick={sair}>Sair</button>
      </header>
      <div style={{ display: 'flex', justifyContent: 'center', marginBottom: 16 }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, width: '100%', maxWidth: 560 }}>
          {assinaturaPronta && assinatura?.situacao === 'pendente' && (
            <div className="card" style={{ borderColor: '#F59E0B', background: '#FFFBEB', margin: 0, padding: '10px 14px', textAlign: 'center' }}>
              {assinatura.vencimento && new Date().toISOString().slice(0, 10) > assinatura.vencimento ? (
                <><strong>Mensalidade vencida.</strong> Pague para não bloquear o seu serviço.{' '}</>
              ) : (
                <><strong>Você tem pendências financeiras.</strong>{assinatura.vencimento ? ` Vencimento ${formatarDataCurta(assinatura.vencimento)}.` : ''}{' '}</>
              )}
              <div style={{ marginTop: 8 }}><button className="btn btn-secundario" onClick={() => setAba('pagamento')}>Ir para Pagamento</button></div>
            </div>
          )}
          {assinaturaPronta && bloqueada && assinatura?.bloqueio_manual ? (
            <div className="card" style={{ borderColor: '#DC2626', background: '#FEF2F2', margin: 0, padding: '10px 14px', textAlign: 'center' }}>
              <strong>Serviço pausado pela plataforma.</strong> A agenda e os novos agendamentos estão travados. Fale com o suporte para regularizar.
            </div>
          ) : bloqueada && assinatura?.situacao === 'aguardando_confirmacao' ? (
            <div className="card" style={{ borderColor: '#DC2626', background: '#FEF2F2', margin: 0, padding: '10px 14px', textAlign: 'center' }}>
              <strong>Comprovante em análise há mais de 7 dias.</strong> O serviço foi pausado até concluirmos a conferência. Se precisar de urgência, fale com o suporte.
            </div>
          ) : bloqueada ? (
            <div className="card" style={{ borderColor: '#DC2626', background: '#FEF2F2', margin: 0, padding: '10px 14px', textAlign: 'center' }}>
              <strong>Serviço bloqueado por pendência financeira.</strong> A agenda e os novos agendamentos estão travados. Pague a fatura na aba Pagamento e envie o comprovante para liberar o acesso.
            </div>
          ) : assinatura?.situacao === 'aguardando_confirmacao' ? (
            <div className="card" style={{ borderColor: '#7C3AED', background: '#F5F3FF', margin: 0, padding: '10px 14px', textAlign: 'center' }}>
              <strong>Comprovante recebido.</strong> Seu serviço segue liberado enquanto conferimos o pagamento{assinatura.tolerancia_ate ? ` (prazo de conferência até ${formatarDataCurta(assinatura.tolerancia_ate)})` : ''}. Você verá um aviso aqui quando for confirmado.
            </div>
          ) : null}


        </div>
      </div>
      {perfil?.demo && (
        <div className="card" style={{ borderColor: '#059669', background: '#ECFDF5', margin: '0 0 16px', padding: '10px 14px', textAlign: 'center', width: '100%' }}>
          <strong>Demonstração pública da PlinWeb.</strong> Pode mexer à vontade — é um ambiente de teste. Só a senha, o Pix e o WhatsApp ficam fixos, para todo mundo conseguir entrar.
        </div>
      )}
      <div className="abas abas-principal">
        {abasVisiveis.map((a) => (
          <button key={a} className={aba === a ? 'ativa' : ''} onClick={() => setAba(a)}>
            {{ agenda: 'Agenda', turmas: 'Turmas', alunos: 'Alunos', clientes: 'Clientes', profissionais: 'Equipe', servicos: 'Serviços', produtos: 'Produtos', financeiro: 'Financeiro', whatsapp: 'WhatsApp', site: 'Site', pagamento: 'Pagamento', perfil: 'Perfil da empresa', suporte: 'Suporte' }[a]}
          </button>
        ))}
      </div>
      <nav className="master-nav-inferior admin-nav-inferior" aria-label="Navegação do admin">
        {abasVisiveis.map((a) => (
          <button key={a} className={aba === a ? 'ativa' : ''} onClick={() => setAba(a)}>
            <span className="master-nav-icone">
              {ICONES_ABA[a]}
              {a === 'pagamento' && assinatura?.situacao === 'pendente' && <span className="master-nav-badge">!</span>}
            </span>
            <span>{{ agenda: 'Agenda', turmas: 'Turmas', alunos: 'Alunos', clientes: 'Clientes', profissionais: 'Equipe', servicos: 'Serviços', produtos: 'Produtos', financeiro: 'Financeiro', whatsapp: 'WhatsApp', site: 'Site', pagamento: 'Pagamento', perfil: 'Perfil', suporte: 'Suporte' }[a]}</span>
          </button>
        ))}
      </nav>
      <nav className="admin-lateral" aria-label="Navegação do admin">
        <div className="admin-lateral-empresa">{perfil.nome_exibicao}</div>
        {abasVisiveis.map((a) => {
          const subItens: Array<{ rotulo: string; ativa: boolean; aoClicar: () => void }> =
            a === 'agenda'
              ? [
                  { rotulo: 'Agenda', ativa: subAbaAgenda === 'agenda', aoClicar: () => setSubAbaAgenda('agenda') },
                  ...(perfil?.plano === 'completo' ? [{ rotulo: `Lista de espera${listaEspera.length > 0 ? ` (${listaEspera.length})` : ''}`, ativa: subAbaAgenda === 'espera', aoClicar: () => setSubAbaAgenda('espera') }] : []),
                  { rotulo: 'Cancelados', ativa: subAbaAgenda === 'cancelados', aoClicar: () => setSubAbaAgenda('cancelados') },
                ]
              : a === 'profissionais'
                ? [
                    { rotulo: `Profissionais (${profissionais.length})`, ativa: subAbaEquipe === 'profissionais', aoClicar: () => setSubAbaEquipe('profissionais') },
                    ...(master ? [{ rotulo: 'Cadastrar', ativa: subAbaEquipe === 'cadastro', aoClicar: () => setSubAbaEquipe('cadastro') }] : []),
                    { rotulo: 'Férias e folgas', ativa: subAbaEquipe === 'folgas', aoClicar: () => setSubAbaEquipe('folgas') },
                  ]
                : a === 'servicos'
                  ? [
                      { rotulo: `Consulta (${servicos.length})`, ativa: subAbaServicos === 'consulta', aoClicar: () => setSubAbaServicos('consulta') },
                      { rotulo: 'Cadastrar serviço', ativa: subAbaServicos === 'cadastro', aoClicar: () => setSubAbaServicos('cadastro') },
                      { rotulo: 'Pacotes', ativa: subAbaServicos === 'pacotes', aoClicar: () => setSubAbaServicos('pacotes') },
                      ...(extraMensalidades ? [{ rotulo: 'Mensalidades', ativa: subAbaServicos === 'mensalidades', aoClicar: () => setSubAbaServicos('mensalidades') }] : []),
                      { rotulo: 'Vale-presente', ativa: subAbaServicos === 'vales', aoClicar: () => setSubAbaServicos('vales') },
                    ]
                  : a === 'turmas'
                    ? [
                        { rotulo: 'Turmas cadastradas', ativa: subAbaTurmas === 'turmas', aoClicar: () => setSubAbaTurmas('turmas') },
                        { rotulo: 'Cadastrar turma', ativa: subAbaTurmas === 'cadastrar', aoClicar: () => setSubAbaTurmas('cadastrar') },
                      ]
                    : a === 'site'
                      ? [
                          { rotulo: 'Editar', ativa: subAbaSite === 'editar', aoClicar: () => setSubAbaSite('editar') },
                          { rotulo: 'Domínio e modelo', ativa: subAbaSite === 'dominio-modelo', aoClicar: () => setSubAbaSite('dominio-modelo') },
                        ]
                      : a === 'produtos'
                      ? [
                          { rotulo: 'Cadastrar produto', ativa: secaoProdutosAberta === 'cadastro', aoClicar: () => setSecaoProdutosAberta('cadastro') },
                          { rotulo: 'Estoque e preços', ativa: secaoProdutosAberta === 'estoque', aoClicar: () => setSecaoProdutosAberta('estoque') },
                          { rotulo: 'Reservas de produtos', ativa: secaoProdutosAberta === 'reservas', aoClicar: () => setSecaoProdutosAberta('reservas') },
                          { rotulo: 'Vendas no balcão', ativa: secaoProdutosAberta === 'balcao', aoClicar: () => setSecaoProdutosAberta('balcao') },
                        ]
                      : [];
          return (
            <div key={a}>
              <button className={aba === a ? 'ativa' : ''} onClick={() => setAba(a)}>
                <span className="master-nav-icone">{ICONES_ABA[a]}</span>
                <span>{{ agenda: 'Agenda', turmas: 'Turmas', alunos: 'Alunos', clientes: 'Clientes', profissionais: 'Equipe', servicos: 'Serviços', produtos: 'Produtos', financeiro: 'Financeiro', whatsapp: 'WhatsApp', site: 'Site', pagamento: 'Pagamento', perfil: 'Perfil', suporte: 'Suporte' }[a]}</span>
                {subItens.length > 0 && <span className="admin-lateral-seta">{aba === a ? '▾' : '▸'}</span>}
              </button>
              {aba === a && subItens.length > 0 && (
                <div className="admin-lateral-sub">
                  {subItens.map((sub) => (
                    <button key={sub.rotulo} className={sub.ativa ? 'ativa' : ''} onClick={sub.aoClicar}>{sub.rotulo}</button>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </nav>
      {notificacoes.filter((n) => !n.lida).slice(0, 1).map((n) => (
        <div className="modal-fundo" key={n.id}>
          <div className="modal">
            <h2>{n.titulo}</h2>
            <p>{n.mensagem}</p>
            <button
              className="btn"
              onClick={() =>
                acao(async () => {
                  await api(`/api/admin/${slug}/notificacoes/${n.id}/lida`, { method: 'POST' }, token);
                }, 'Notificação marcada como lida.')
              }
            >
              Entendi
            </button>
          </div>
        </div>
      ))}
      {erro && <p className="erro">{erro}</p>}
      {aviso && <p className="ok">{aviso}</p>}

      {aba === 'turmas' && <TurmasTab slug={slug ?? ''} token={token ?? ''} profissionais={profissionais} lembreteDias={(perfil as unknown as { lembrete_mensalidade_dias?: number | null })?.lembrete_mensalidade_dias ?? null} subAbaExterna={subAbaTurmas} aoMudarSubAba={setSubAbaTurmas} />}
      {aba === 'alunos' && <AlunosTab slug={slug ?? ''} token={token ?? ''} profissionais={profissionais} lembreteDias={(perfil as unknown as { lembrete_mensalidade_dias?: number | null })?.lembrete_mensalidade_dias ?? null} />}
      {aba === 'agenda' && (
        <div className="card">
          <div className="acoes subabas-conteudo" style={{ marginBottom: 12 }}>
            <button className={`btn ${subAbaAgenda === 'agenda' ? '' : 'btn-secundario'}`} onClick={() => setSubAbaAgenda('agenda')}>Agenda</button>
            {perfil?.plano === 'completo' && (
              <button className={`btn ${subAbaAgenda === 'espera' ? '' : 'btn-secundario'}`} onClick={() => setSubAbaAgenda('espera')}>Lista de espera{listaEspera.length > 0 ? ` (${listaEspera.length})` : ''}</button>
            )}
            <button className={`btn ${subAbaAgenda === 'cancelados' ? '' : 'btn-secundario'}`} onClick={() => setSubAbaAgenda('cancelados')}>Cancelados</button>
          </div>
          {subAbaAgenda !== 'espera' && (
          <div className="agenda-filtros">
            <div>
              <label>Dia</label>
              <input type="date" value={dataAgenda} onChange={(e) => setDataAgenda(e.target.value)} />
            </div>
            <div>
              <label>Serviço</label>
              <select value={filtroServicoAgenda} onChange={(e) => setFiltroServicoAgenda(e.target.value)}>
                <option value="">Todos</option>
                {servicos.map((sv) => <option key={sv.id} value={sv.id}>{sv.nome}</option>)}
              </select>
            </div>
            {profissionais.length > 1 && (
              <div>
                <label>Profissional</label>
                <select value={filtroProfissionalAgenda} onChange={(e) => setFiltroProfissionalAgenda(e.target.value)}>
                  <option value="">Todas</option>
                  {profissionais.map((p) => <option key={p.id} value={p.id}>{p.nome}</option>)}
                </select>
              </div>
            )}
          </div>
          )}
          {subAbaAgenda === 'agenda' && (
            <div className="acoes" style={{ margin: '12px 0' }}>
              <button className="btn" onClick={() => abrirNovoAgendamento()}>＋ Novo agendamento</button>
              {extraProdutos && (
                <button className="btn btn-secundario" onClick={() => acao(async () => { setComanda(await api(`/api/admin/${slug}/comandas`, { method: 'POST', body: JSON.stringify({}) }, token)); }, 'Venda aberta. Adicione os produtos.')}>Vender produto</button>
              )}
            </div>
          )}
          {subAbaAgenda === 'agenda' && carregandoAgenda && <p className="muted"><span className="spinner" /> Carregando agendamentos…</p>}
          {subAbaAgenda === 'agenda' && (
            <div className="grade-agenda-wrap">
              <div className="subabas-conteudo" style={{ marginBottom: 8 }}>
                <button className={`btn ${visaoAgenda === 'grade' ? '' : 'btn-secundario'}`} onClick={() => setVisaoAgenda('grade')}>Grade</button>
                <button className={`btn ${visaoAgenda === 'lista' ? '' : 'btn-secundario'}`} onClick={() => setVisaoAgenda('lista')}>Lista</button>
              </div>
              <p className="muted" style={{ margin: '0 0 8px' }}>Toque num horário livre para agendar; toque num agendamento para ver as ações.</p>
              {visaoAgenda === 'grade' && (() => {
                const profsGrade = profissionais.filter((p) => !filtroProfissionalAgenda || p.id === filtroProfissionalAgenda);
                const modoDias = profsGrade.length === 1;
                const itens = (modoDias ? agenda15 : agenda).filter((a) => a.status !== 'cancelado' && (!filtroServicoAgenda || a.servico_id === filtroServicoAgenda));
                const diaSemana = new Date(`${dataAgenda}T12:00:00`).getDay();
                const horariosDia = horarios.filter((h) => h.dia_semana === diaSemana);
                const horariosBase = modoDias ? horarios : horariosDia;
                const horaMin = horariosBase.length ? Math.min(...horariosBase.map((h) => Number(h.hora_inicio.slice(0, 2)))) : 8;
                const horaMax = horariosBase.length ? Math.max(...horariosBase.map((h) => Number(h.hora_fim.slice(0, 2)) + (h.hora_fim.slice(3, 5) === '00' ? 0 : 1))) : 20;
                const diasGrade = modoDias ? Array.from({ length: 16 }, (_, i) => { const d = new Date(`${dataAgenda}T12:00:00`); d.setDate(d.getDate() + i); return d; }) : [];
                const isoDia = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
                const rotuloDia = (d: Date) => `${['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'][d.getDay()]} ${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`;
                const ALTURA = 54;
                const CORES = ['#dbeafe', '#fce7f3', '#dcfce7', '#fef3c7', '#e0e7ff', '#ffe4e6', '#ccfbf1', '#f3e8ff'];
                const corServico = (id?: string) => CORES[Math.abs([...(id ?? '')].reduce((acc, c) => acc + c.charCodeAt(0), 0)) % CORES.length];
                const duracaoDe = (a: AgendaItem) => {
                  const sv = servicos.find((x) => x.id === a.servico_id);
                  const porProf = sv?.profissional_servicos?.find((x) => x.profissional_id === a.profissional_id);
                  return porProf?.duracao_minutos ?? sv?.duracao_minutos ?? 30;
                };
                const agora = new Date();
                const ehHoje = dataAgenda === hojeISO();
                const minutosAgora = agora.getHours() * 60 + agora.getMinutes();
                return (
                  <div className="grade-agenda">
                    <div className="grade-horas" style={{ height: (horaMax - horaMin) * ALTURA }}>
                      {Array.from({ length: horaMax - horaMin + 1 }, (_, i) => (
                        <div key={i} className="grade-hora-rotulo" style={{ top: i * ALTURA }}>{String(horaMin + i).padStart(2, '0')}:00</div>
                      ))}
                    </div>
                    {(modoDias ? diasGrade.map((d) => ({ chave: isoDia(d), cabecalho: rotuloDia(d), prof: profsGrade[0], dia: d })) : profsGrade.map((prof) => ({ chave: prof.id, cabecalho: prof.nome, prof, dia: null as Date | null }))).map(({ chave, cabecalho, prof, dia }) => (
                      <div key={chave} className="grade-coluna">
                        <div className={`grade-coluna-cabecalho${dia && isoDia(dia) === hojeISO() ? ' grade-hoje' : ''}`}>{cabecalho}{dia && !horarios.some((h) => h.dia_semana === dia.getDay()) ? ' · fechado' : ''}</div>
                        <div
                          className="grade-coluna-corpo"
                          style={{ height: (horaMax - horaMin) * ALTURA, backgroundSize: `100% ${ALTURA}px` }}
                          onClick={(ev) => {
                            const rect = (ev.currentTarget as HTMLDivElement).getBoundingClientRect();
                            const minutos = horaMin * 60 + Math.floor(((ev.clientY - rect.top) / ALTURA) * 2) * 30;
                            abrirNovoAgendamento(prof.id, `${String(Math.floor(minutos / 60)).padStart(2, '0')}:${String(minutos % 60).padStart(2, '0')}`, dia ? isoDia(dia) : undefined);
                          }}
                        >
                          {(dia ? isoDia(dia) === hojeISO() : ehHoje) && minutosAgora >= horaMin * 60 && minutosAgora <= horaMax * 60 && (
                            <div className="grade-agora" style={{ top: ((minutosAgora - horaMin * 60) / 60) * ALTURA }} />
                          )}
                          {itens.filter((a) => a.profissional_id === prof.id && (!dia || new Date(a.data_hora_inicio).toDateString() === dia.toDateString())).map((a) => {
                            const d = new Date(a.data_hora_inicio);
                            const inicioMin = d.getHours() * 60 + d.getMinutes();
                            const dur = duracaoDe(a);
                            return (
                              <button
                                key={a.id}
                                className={`grade-bloco${a.status === 'concluido' ? ' grade-bloco-concluido' : ''}${a.status === 'faltou' ? ' grade-bloco-faltou' : ''}`}
                                style={{ top: ((inicioMin - horaMin * 60) / 60) * ALTURA, height: Math.max(22, (dur / 60) * ALTURA - 3), background: corServico(a.servico_id) }}
                                onClick={(ev) => { ev.stopPropagation(); setAgendamentoDetalhe(a); }}
                                title={`${a.clientes?.nome ?? ''} · ${a.servicos?.nome ?? ''}`}
                              >
                                <strong>{a.clientes?.nome}{a.presenca_confirmada ? ' ✓' : ''}</strong>
                                <span>{String(d.getHours()).padStart(2, '0')}:{String(d.getMinutes()).padStart(2, '0')} · {a.servicos?.nome}</span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                  </div>
                );
              })()}
            </div>
          )}
          {subAbaAgenda === 'agenda' && !carregandoAgenda && agenda.filter((a) => a.status !== 'cancelado' && (!filtroProfissionalAgenda || a.profissional_id === filtroProfissionalAgenda) && (!filtroServicoAgenda || a.servico_id === filtroServicoAgenda)).length === 0 && <p className="muted">Nenhum agendamento neste dia.</p>}
          {subAbaAgenda === 'agenda' && (
          <div className={`lista-agenda${visaoAgenda === 'grade' ? ' oculta-mobile' : ''}`}>
          {agenda.filter((a) => a.status !== 'cancelado' && (!filtroProfissionalAgenda || a.profissional_id === filtroProfissionalAgenda) && (!filtroServicoAgenda || a.servico_id === filtroServicoAgenda)).map((a) => (
            <div className={`linha${agendamentoDestaque === a.id ? ' linha-destaque' : ''}`} key={a.id} id={`ag-${a.id}`} onClick={visaoAgenda === 'lista' ? () => setAgendamentoDetalhe(a) : undefined} style={visaoAgenda === 'lista' ? { cursor: 'pointer' } : undefined}>
              <div>
                <strong>{a.servicos?.nome}</strong> — {a.clientes?.nome} ({a.clientes?.telefone})
                {a.presenca_confirmada && a.status === 'agendado' && <> <span className="selo-status selo-ok" title="Confirmou presença" style={{ padding: '1px 8px' }}>✓</span></>}
                {a.status === 'agendado' && (a.whatsapp_confirmacao === 'falhou' || a.whatsapp_confirmacao === 'aguardando_janela') && (
                  <> <span className="selo-status selo-erro" style={{ padding: '1px 8px' }}>WhatsApp: confirmação não enviada</span></>
                )}
                {a.retorno_id && <span className="muted"> · Retorno</span>}
                {a.pago && <span className="ok"> · ✓ Pago</span>}
                {a.sinal_status === 'aguardando' && <span className="selo-status" style={{ padding: '1px 8px' }}>Aguardando sinal</span>}
                {a.sinal_status === 'pago' && <span className="ok"> · Sinal pago ({formatarPreco(Number(a.sinal_valor ?? 0))})</span>}
                {a.sinal_status === 'retido' && <span className="muted"> · Sinal retido</span>}
                {a.sinal_status === 'devolvido' && <span className="muted"> · Sinal devolvido</span>}
                {a.clientes?.observacoes && <div className="muted">📝 {a.clientes.observacoes}</div>}
                <div className="muted">{formatarDataHora(a.data_hora_inicio)} · {a.profissionais?.nome} · {a.status} · {formatarPreco(a.preco_cobrado)}</div>
                {a.status === 'cancelado' && a.cancelado_motivo === 'telefone_incorreto' && (
                  <div className="erro">Cancelado: o número informou que não fez este agendamento (telefone incorreto). Horário liberado.</div>
                )}
                {a.status === 'cancelado' && a.cancelado_motivo === 'cancelado_pelo_cliente' && (
                  <div className="muted">Cancelado pelo cliente no WhatsApp. Horário liberado.</div>
                )}
              </div>
              <div className="acoes" style={visaoAgenda === 'lista' ? { display: 'none' } : undefined}>
                {a.status === 'agendado' && (a.whatsapp_confirmacao === 'falhou' || a.whatsapp_confirmacao === 'aguardando_janela') && (
                  <button className="btn" onClick={() => acao(async () => { await api(`/api/admin/${slug}/agenda/${a.id}/reenviar-confirmacao`, { method: 'POST' }, token); await carregarAgenda(); }, 'Confirmação reenviada.')}>Reenviar confirmação</button>
                )}
                {a.status === 'agendado' && !a.presenca_confirmada && (
                  <button className="btn btn-secundario" onClick={() => acao(async () => { await api(`/api/admin/${slug}/agenda/${a.id}/presenca`, { method: 'PUT', body: JSON.stringify({ confirmada: true }) }, token); await carregarAgenda(); }, 'Presença confirmada.')}>Confirmar presença</button>
                )}
                {a.status === 'agendado' && a.presenca_confirmada && (
                  <button className="btn btn-secundario" onClick={() => acao(async () => { await api(`/api/admin/${slug}/agenda/${a.id}/presenca`, { method: 'PUT', body: JSON.stringify({ confirmada: false }) }, token); await carregarAgenda(); }, 'Confirmação desfeita.')}>Desfazer confirmação</button>
                )}
                {perfil?.plano !== 'basico' && a.status !== 'cancelado' && (
                  <button className="btn btn-secundario" onClick={() => acao(async () => { setComanda(await api(`/api/admin/${slug}/comandas`, { method: 'POST', body: JSON.stringify({ agendamento_id: a.id }) }, token)); }, 'Comanda aberta.')}>Comanda</button>
                )}
                {perfil?.plano !== 'basico' && a.status !== 'cancelado' && (
                  <button className="btn btn-secundario" onClick={async () => { if (produtosAg?.agendamentoId === a.id) { setProdutosAg(null); return; } try { const itens = await api<Array<{ produto_id: string; nome: string; quantidade: number; quantidade_padrao: number; estoque_qtd: number | null }>>(`/api/admin/${slug}/agenda/${a.id}/produtos`, {}, token); setProdutosAg({ agendamentoId: a.id, itens }); if (itens.length === 0) setAviso('Este serviço não tem produtos cadastrados. Cadastre em Serviços, no campo Adicionar produto.'); } catch (err) { tratarErro(err); } }}>Produtos usados</button>
                )}
                {a.cliente_id && (
                  <button className="btn btn-secundario" onClick={() => { setFichaCliente({ id: a.cliente_id as string, nome: a.clientes?.nome ?? 'Cliente', observacoes: a.clientes?.observacoes ?? '', data_nascimento: a.clientes?.data_nascimento ?? '' }); void api(`/api/admin/${slug}/clientes/${a.cliente_id}/pacotes`, {}, token).then((p) => setPacotesCliente(p as typeof pacotesCliente)).catch(() => setPacotesCliente([])); void api(`/api/admin/${slug}/pacotes`, {}, token).then((p) => setPacotes(p as typeof pacotes)).catch(() => undefined); }}>Ficha</button>
                )}
                {!a.pacote_cliente_id && (a.pacote_sessoes ?? 0) > 0 && a.status !== 'cancelado' && (
                  <button className="btn" onClick={() => acao(async () => { await api(`/api/admin/${slug}/agenda/${a.id}/usar-pacote`, { method: 'POST' }, token); await carregarAgenda(); }, 'Sessão do pacote usada.')}>Usar pacote ({a.pacote_sessoes} restantes)</button>
                )}
                {a.pacote_cliente_id && <span className="pill pill-ok">Pago com pacote</span>}
                {(() => { const turma = agenda.filter((x) => x.status !== 'cancelado' && x.profissional_id === a.profissional_id && x.servico_id === a.servico_id && x.data_hora_inicio === a.data_hora_inicio).length; const vagasTotal = (a.servicos as { vagas?: number } | null)?.vagas ?? 1; return vagasTotal > 1 ? <span className="pill">Turma {turma}/{vagasTotal}</span> : null; })()}
                {(a.servicos as { aula_regular?: boolean } | null)?.aula_regular && <span className="pill">Aula regular · mensalidade</span>}
                {(a as { mensalidade_atrasada?: boolean }).mensalidade_atrasada && <span className="pill" style={{ background: '#b91c1c', color: '#fff' }}>Mensalidade atrasada</span>}
                {(master || a.profissional_id === sessao.usuario.profissional_id) && a.status !== 'cancelado' && !(a.servicos as { aula_regular?: boolean } | null)?.aula_regular && (
                  <button className="btn btn-secundario" onClick={() => acao(async () => { await api(`/api/admin/${slug}/agenda/${a.id}/pago`, { method: 'PUT', body: JSON.stringify({ pago: !a.pago }) }, token); }, a.pago ? 'Pagamento desmarcado.' : 'Marcado como pago.')}>{a.pago ? 'Desfazer pago' : 'Marcar pago'}</button>
                )}
                {(master || a.profissional_id === sessao.usuario.profissional_id) && a.status === 'agendado' && (
                  <>
                    {a.sinal_status === 'pago' && (
                      <button className="btn btn-secundario" onClick={() => acao(async () => { await api(`/api/admin/${slug}/agenda/${a.id}/devolver-sinal`, { method: 'POST' }, token); }, 'Sinal devolvido para a cliente.')}>Devolver sinal</button>
                    )}
                    <button className="btn" onClick={async () => { setErro(''); setAviso(''); setOcupado(true); try { const r = await api<{ avisos_estoque?: Array<{ nome: string; necessario: number; disponivel: number }> }>(`/api/admin/${slug}/agenda/${a.id}/status`, { method: 'PUT', body: JSON.stringify({ status: 'concluido' }) }, token); const avisos = r.avisos_estoque ?? []; setAviso(avisos.length > 0 ? `Agendamento concluído. Atenção: estoque insuficiente — ${avisos.map((v) => `${v.nome} (precisa ${v.necessario}, tem ${v.disponivel})`).join('; ')}. Reponha na aba Estoque.` : 'Agendamento concluído.'); await carregarAgenda(); } catch (err) { tratarErro(err); } finally { setOcupado(false); } }}>Concluir</button>
                    <button className="btn btn-perigo" onClick={() => acao(async () => { await api(`/api/admin/${slug}/agenda/${a.id}/status`, { method: 'PUT', body: JSON.stringify({ status: 'cancelado' }) }, token); }, 'Agendamento cancelado.')}>Cancelar</button>
                    {a.retorno_id && (
                      <button className="btn btn-perigo" onClick={async () => {
                        if (!window.confirm(`Cancelar este e todos os próximos retornos de ${a.clientes?.nome ?? 'este cliente'}?`)) return;
                        setErro(''); setAviso(''); setOcupado(true);
                        try {
                          const r = await api<{ cancelados: number }>(`/api/admin/${slug}/agenda/${a.id}/cancelar-retorno`, { method: 'PUT' }, token);
                          setAviso(`Retorno cancelado: ${r.cancelados} agendamento(s) removido(s).`);
                          await carregarAgenda();
                        } catch (err) { tratarErro(err); } finally { setOcupado(false); }
                      }}>Cancelar retorno</button>
                    )}
                  </>
                )}
              </div>
              {extraProdutos && produtosAg?.agendamentoId === a.id && produtosAg.itens.length > 0 && (
                <div className="card" style={{ marginTop: 8 }}>
                  <strong>Produtos usados neste atendimento</strong>
                  <p className="muted">Ajuste a quantidade se usar mais ou menos que o padrão do serviço. Ao concluir, o estoque baixa por estas quantidades.</p>
                  {produtosAg.itens.map((item) => (
                    <div className="linha" key={item.produto_id}>
                      <div>
                        {item.nome}
                        <div className="muted">Padrão do serviço: {item.quantidade_padrao}{item.estoque_qtd === null ? ' · sem controle de estoque' : ` · ${item.estoque_qtd} em estoque`}</div>
                        {item.estoque_qtd !== null && item.estoque_qtd < item.quantidade && <div className="erro">Estoque insuficiente para este atendimento.</div>}
                      </div>
                      <input type="number" step="0.01" min={0} style={{ width: 90 }} defaultValue={item.quantidade} id={`ag-prod-${item.produto_id}`} />
                    </div>
                  ))}
                  <div className="acoes">
                    <button className="btn" onClick={async () => { setErro(''); setAviso(''); setOcupado(true); try { const r = await api<{ produtos: typeof produtosAg.itens; avisos_estoque?: Array<{ nome: string; necessario: number; disponivel: number }> }>(`/api/admin/${slug}/agenda/${a.id}/produtos`, { method: 'PUT', body: JSON.stringify({ produtos: produtosAg.itens.map((item) => ({ produto_id: item.produto_id, quantidade: Number((document.getElementById(`ag-prod-${item.produto_id}`) as HTMLInputElement).value) || 0 })) }) }, token); setProdutosAg({ agendamentoId: a.id, itens: r.produtos }); const avisos = r.avisos_estoque ?? []; setAviso(avisos.length > 0 ? `Quantidades salvas. Atenção: estoque insuficiente — ${avisos.map((v) => `${v.nome} (precisa ${v.necessario}, tem ${v.disponivel})`).join('; ')}.` : 'Quantidades salvas.'); } catch (err) { tratarErro(err); } finally { setOcupado(false); } }}>Salvar quantidades</button>
                    <button className="btn btn-secundario" onClick={() => setProdutosAg(null)}>Fechar</button>
                  </div>
                </div>
              )}
            </div>
          ))}
          </div>
          )}
          {agendamentoDetalhe && (
            <div className="modal-fundo" onClick={() => setAgendamentoDetalhe(null)}>
              <div className="modal" onClick={(e) => e.stopPropagation()}>
                <div className="modal-cabecalho">
                  <h2>{agendamentoDetalhe.clientes?.nome ?? 'Cliente'}</h2>
                  <button className="modal-fechar" aria-label="Fechar" onClick={() => setAgendamentoDetalhe(null)}>✕</button>
                </div>
                <p><strong>{agendamentoDetalhe.servicos?.nome}</strong> · {formatarPreco(agendamentoDetalhe.preco_cobrado)}</p>
                <p className="muted">{formatarDataHora(agendamentoDetalhe.data_hora_inicio)} · {agendamentoDetalhe.profissionais?.nome} · {agendamentoDetalhe.status}</p>
                <p className="muted">WhatsApp: {agendamentoDetalhe.clientes?.telefone}</p>
                {agendamentoDetalhe.presenca_confirmada && agendamentoDetalhe.status === 'agendado' && <p><span className="selo-status selo-ok" style={{ padding: '1px 8px' }}>✓ Presença confirmada</span></p>}
                {agendamentoDetalhe.status === 'agendado' && (agendamentoDetalhe.whatsapp_confirmacao === 'falhou' || agendamentoDetalhe.whatsapp_confirmacao === 'aguardando_janela') && <p><span className="selo-status selo-erro" style={{ padding: '1px 8px' }}>WhatsApp: confirmação não enviada</span></p>}
                {agendamentoDetalhe.pago && <p className="ok">✓ Pago</p>}
                {agendamentoDetalhe.sinal_status === 'pago' && <p className="ok">Sinal pago ({formatarPreco(Number(agendamentoDetalhe.sinal_valor ?? 0))})</p>}
                {agendamentoDetalhe.clientes?.observacoes && <p className="muted">📝 {agendamentoDetalhe.clientes.observacoes}</p>}
                <div className="acoes" style={{ flexWrap: 'wrap' }}>
                  {agendamentoDetalhe.status === 'agendado' && (
                    <button className="btn" onClick={async () => { setErro(''); setAviso(''); setOcupado(true); try { const r = await api<{ avisos_estoque?: Array<{ nome: string; necessario: number; disponivel: number }> }>(`/api/admin/${slug}/agenda/${agendamentoDetalhe.id}/status`, { method: 'PUT', body: JSON.stringify({ status: 'concluido' }) }, token); const avisos = r.avisos_estoque ?? []; setAviso(avisos.length > 0 ? `Agendamento concluído. Atenção: estoque insuficiente — ${avisos.map((v) => `${v.nome} (precisa ${v.necessario}, tem ${v.disponivel})`).join('; ')}.` : 'Agendamento concluído.'); setAgendamentoDetalhe(null); await carregarAgenda(); } catch (err) { tratarErro(err); } finally { setOcupado(false); } }}>Concluir</button>
                  )}
                  {perfil?.plano !== 'basico' && agendamentoDetalhe.status !== 'cancelado' && (
                    <button className="btn btn-secundario" onClick={() => { setAgendamentoDetalhe(null); void acao(async () => { setComanda(await api(`/api/admin/${slug}/comandas`, { method: 'POST', body: JSON.stringify({ agendamento_id: agendamentoDetalhe.id }) }, token)); }, 'Comanda aberta.'); }}>Comanda</button>
                  )}
                  {agendamentoDetalhe.status === 'agendado' && !agendamentoDetalhe.presenca_confirmada && (
                    <button className="btn btn-secundario" onClick={() => { setAgendamentoDetalhe(null); void acao(async () => { await api(`/api/admin/${slug}/agenda/${agendamentoDetalhe.id}/presenca`, { method: 'PUT', body: JSON.stringify({ confirmada: true }) }, token); await carregarAgenda(); }, 'Presença confirmada.'); }}>Confirmar presença</button>
                  )}
                  {agendamentoDetalhe.status === 'agendado' && agendamentoDetalhe.presenca_confirmada && (
                    <button className="btn btn-secundario" onClick={() => { setAgendamentoDetalhe(null); void acao(async () => { await api(`/api/admin/${slug}/agenda/${agendamentoDetalhe.id}/presenca`, { method: 'PUT', body: JSON.stringify({ confirmada: false }) }, token); await carregarAgenda(); }, 'Confirmação desfeita.'); }}>Desfazer confirmação</button>
                  )}
                  {agendamentoDetalhe.status === 'agendado' && (agendamentoDetalhe.whatsapp_confirmacao === 'falhou' || agendamentoDetalhe.whatsapp_confirmacao === 'aguardando_janela') && (
                    <button className="btn" onClick={() => { setAgendamentoDetalhe(null); void acao(async () => { await api(`/api/admin/${slug}/agenda/${agendamentoDetalhe.id}/reenviar-confirmacao`, { method: 'POST' }, token); await carregarAgenda(); }, 'Confirmação reenviada.'); }}>Reenviar confirmação</button>
                  )}
                  {(master || agendamentoDetalhe.profissional_id === sessao.usuario.profissional_id) && agendamentoDetalhe.status !== 'cancelado' && (
                    <button className="btn btn-secundario" onClick={() => { setAgendamentoDetalhe(null); void acao(async () => { await api(`/api/admin/${slug}/agenda/${agendamentoDetalhe.id}/pago`, { method: 'PUT', body: JSON.stringify({ pago: !agendamentoDetalhe.pago }) }, token); await carregarAgenda(); }, agendamentoDetalhe.pago ? 'Pagamento desmarcado.' : 'Marcado como pago.'); }}>{agendamentoDetalhe.pago ? 'Desfazer pago' : 'Marcar pago'}</button>
                  )}
                  {agendamentoDetalhe.cliente_id && (
                    <button className="btn btn-secundario" onClick={() => { const det = agendamentoDetalhe; setAgendamentoDetalhe(null); setFichaCliente({ id: det.cliente_id as string, nome: det.clientes?.nome ?? 'Cliente', observacoes: det.clientes?.observacoes ?? '', data_nascimento: det.clientes?.data_nascimento ?? '' }); void api(`/api/admin/${slug}/clientes/${det.cliente_id}/pacotes`, {}, token).then((pp) => setPacotesCliente(pp as typeof pacotesCliente)).catch(() => setPacotesCliente([])); void api(`/api/admin/${slug}/pacotes`, {}, token).then((pp) => setPacotes(pp as typeof pacotes)).catch(() => undefined); }}>Ficha</button>
                  )}
                  {agendamentoDetalhe.clientes?.telefone && (
                    <a className="btn btn-secundario" href={`https://wa.me/55${agendamentoDetalhe.clientes.telefone.replace(/\D/g, '')}`} target="_blank" rel="noreferrer">Chamar no WhatsApp</a>
                  )}
                  {perfil?.plano !== 'basico' && agendamentoDetalhe.status !== 'cancelado' && (
                    <button className="btn btn-secundario" onClick={async () => { const det = agendamentoDetalhe; if (produtosAg?.agendamentoId === det.id) { setProdutosAg(null); return; } try { const itens = await api<Array<{ produto_id: string; nome: string; quantidade: number; quantidade_padrao: number; estoque_qtd: number | null }>>(`/api/admin/${slug}/agenda/${det.id}/produtos`, {}, token); setProdutosAg({ agendamentoId: det.id, itens }); setAgendamentoDetalhe(null); setVisaoAgenda('lista'); if (itens.length === 0) setAviso('Este serviço não tem produtos cadastrados. Cadastre em Serviços, no campo Adicionar produto.'); } catch (err) { tratarErro(err); } }}>Produtos usados</button>
                  )}
                  {!agendamentoDetalhe.pacote_cliente_id && (agendamentoDetalhe.pacote_sessoes ?? 0) > 0 && agendamentoDetalhe.status !== 'cancelado' && (
                    <button className="btn" onClick={() => { const det = agendamentoDetalhe; setAgendamentoDetalhe(null); void acao(async () => { await api(`/api/admin/${slug}/agenda/${det.id}/usar-pacote`, { method: 'POST' }, token); await carregarAgenda(); }, 'Sessão do pacote usada.'); }}>Usar pacote ({agendamentoDetalhe.pacote_sessoes} restantes)</button>
                  )}
                  {agendamentoDetalhe.status === 'agendado' && agendamentoDetalhe.sinal_status === 'pago' && (
                    <button className="btn btn-secundario" onClick={() => { const det = agendamentoDetalhe; setAgendamentoDetalhe(null); void acao(async () => { await api(`/api/admin/${slug}/agenda/${det.id}/devolver-sinal`, { method: 'POST' }, token); await carregarAgenda(); }, 'Sinal devolvido para a cliente.'); }}>Devolver sinal</button>
                  )}
                  {agendamentoDetalhe.status === 'agendado' && agendamentoDetalhe.retorno_id && (
                    <button className="btn btn-perigo" onClick={async () => { const det = agendamentoDetalhe; if (!window.confirm(`Cancelar este e todos os próximos retornos de ${det.clientes?.nome ?? 'este cliente'}?`)) return; setAgendamentoDetalhe(null); setErro(''); setAviso(''); setOcupado(true); try { const r = await api<{ cancelados: number }>(`/api/admin/${slug}/agenda/${det.id}/cancelar-retorno`, { method: 'PUT' }, token); setAviso(`Retorno cancelado: ${r.cancelados} agendamento(s) removido(s).`); await carregarAgenda(); } catch (err) { tratarErro(err); } finally { setOcupado(false); } }}>Cancelar retorno</button>
                  )}
                  {agendamentoDetalhe.status === 'agendado' && (
                    <button className="btn btn-perigo" onClick={() => { setAgendamentoDetalhe(null); void acao(async () => { await api(`/api/admin/${slug}/agenda/${agendamentoDetalhe.id}/status`, { method: 'PUT', body: JSON.stringify({ status: 'cancelado' }) }, token); await carregarAgenda(); }, 'Agendamento cancelado.'); }}>Cancelar</button>
                  )}
                </div>
              </div>
            </div>
          )}
          {subAbaAgenda === 'cancelados' && agenda.filter((a) => a.status === 'cancelado' && (!filtroProfissionalAgenda || a.profissional_id === filtroProfissionalAgenda)).length === 0 && <p className="muted">Nenhum cancelamento neste dia.</p>}
          {subAbaAgenda === 'cancelados' && agenda.filter((a) => a.status === 'cancelado' && (!filtroProfissionalAgenda || a.profissional_id === filtroProfissionalAgenda)).length > 0 && (
            <>
              {agenda.filter((a) => a.status === 'cancelado' && (!filtroProfissionalAgenda || a.profissional_id === filtroProfissionalAgenda)).map((a) => (
                <div className="linha" key={a.id}>
                  <div>
                    <strong>{a.servicos?.nome}</strong> — {a.clientes?.nome} ({a.clientes?.telefone}) <span className="erro" style={{ fontWeight: 700 }}>Cancelado</span>
                    <div className="muted">{formatarDataHora(a.data_hora_inicio)} · {a.profissionais?.nome} · {formatarPreco(a.preco_cobrado)}</div>
                    {a.cancelado_motivo === 'telefone_incorreto' && (
                      <div className="erro">O número informou que não fez este agendamento (telefone incorreto). Horário liberado.</div>
                    )}
                    {a.cancelado_motivo === 'cancelado_pelo_cliente' && (
                      <div className="muted">Cancelado pelo cliente no WhatsApp. Horário liberado.</div>
                    )}
                  </div>
                </div>
              ))}
            </>
          )}
          {subAbaAgenda === 'espera' && perfil?.plano === 'completo' && (
            <div>
              <div className="linha">
                <h2>Lista de espera</h2>
                <button className="btn btn-secundario" onClick={() => { setFormListaEspera({ nome: '', telefone: '', profissional_id: master ? '' : (sessao.usuario.profissional_id ?? ''), servico_id: '', data: dataAgenda }); setMostrarListaEspera(true); }}>＋ Adicionar</button>
              </div>
              <p className="muted">Quando um horário é cancelado, o sistema oferece a vaga pelo WhatsApp ao primeiro da lista que cabe nela.</p>
              {listaEspera.length === 0 && <p className="muted">Ninguém esperando no momento.</p>}
              {listaEspera.map((e) => (
                <div key={e.id} className="linha">
                  <div>
                    <strong>{e.clientes?.nome}</strong> ({e.clientes?.telefone}) — {e.servicos?.nome} com {e.profissionais?.nome}
                    <div className="muted">Dia {e.data_desejada.split('-').reverse().join('/')}{e.status === 'ofertado' && e.oferta_inicio ? ` · vaga ofertada para ${formatarDataHora(e.oferta_inicio)}` : ''}</div>
                  </div>
                  <button className="btn btn-perigo" onClick={() => acao(async () => { await api(`/api/admin/${slug}/lista-espera/${e.id}`, { method: 'DELETE' }, token); }, 'Removido da lista de espera.')}>Remover</button>
                </div>
              ))}
            </div>
          )}
          {mostrarListaEspera && (
            <div className="modal-fundo">
              <div className="modal">
                <h2>Adicionar à lista de espera</h2>
                <label>Nome do cliente</label>
                <input value={formListaEspera.nome} onChange={(e) => setFormListaEspera({ ...formListaEspera, nome: e.target.value })} placeholder="Nome" />
                <label>WhatsApp do cliente</label>
                <input value={formListaEspera.telefone} onChange={(e) => setFormListaEspera({ ...formListaEspera, telefone: mascaraTelefone(e.target.value) })} placeholder="(51) 99999-9999" inputMode="tel" />
                {master && profissionais.length > 1 && (
                  <>
                    <label>Profissional</label>
                    <select value={formListaEspera.profissional_id} onChange={(e) => setFormListaEspera({ ...formListaEspera, profissional_id: e.target.value, servico_id: '' })}>
                      <option value="">Selecione</option>
                      {profissionais.map((p) => <option key={p.id} value={p.id}>{p.nome}</option>)}
                    </select>
                  </>
                )}
                <label>Serviço</label>
                <select value={formListaEspera.servico_id} onChange={(e) => setFormListaEspera({ ...formListaEspera, servico_id: e.target.value })} disabled={!formListaEspera.profissional_id}>
                  <option value="">Selecione</option>
                  {servicos.filter((s) => (s.profissional_servicos ?? []).some((v) => v.profissional_id === formListaEspera.profissional_id)).map((s) => <option key={s.id} value={s.id}>{s.nome}</option>)}
                </select>
                <label>Dia desejado</label>
                <input type="date" value={formListaEspera.data} onChange={(e) => setFormListaEspera({ ...formListaEspera, data: e.target.value })} />
                <div className="acoes">
                  <button className="btn btn-secundario" onClick={() => setMostrarListaEspera(false)}>Voltar</button>
                  <button className="btn" disabled={ocupado || !formListaEspera.nome || !formListaEspera.telefone || !formListaEspera.profissional_id || !formListaEspera.servico_id} onClick={() => acao(async () => { await api(`/api/admin/${slug}/lista-espera`, { method: 'POST', body: JSON.stringify({ cliente_nome: formListaEspera.nome, cliente_telefone: formListaEspera.telefone, profissional_id: formListaEspera.profissional_id, servico_id: formListaEspera.servico_id, data: formListaEspera.data }) }, token); setMostrarListaEspera(false); }, 'Cliente adicionado à lista de espera.')}>{ocupado ? <><span className="spinner" />Salvando…</> : 'Adicionar'}</button>
                </div>
              </div>
            </div>
          )}
          {mostrarNovoAgendamento && (
            <div className="modal-fundo">
              <div className="modal modal-largo">
                <div className="modal-cabecalho">
                  <h2>Novo agendamento</h2>
                  <button type="button" className="modal-fechar" aria-label="Fechar" onClick={() => setMostrarNovoAgendamento(false)}>✕</button>
                </div>
                <p className="muted">Para cliente que marcou pelo WhatsApp ou telefone.</p>
                <div className="grade-campos grade-2">
                  <div>
                    <label>Nome do cliente</label>
                    <input value={formNovoAgendamento.nome} onChange={(e) => setFormNovoAgendamento({ ...formNovoAgendamento, nome: e.target.value })} placeholder="Nome" />
                  </div>
                  <div>
                    <label>WhatsApp do cliente</label>
                    <input value={formNovoAgendamento.telefone} onChange={(e) => setFormNovoAgendamento({ ...formNovoAgendamento, telefone: mascaraTelefone(e.target.value) })} placeholder="(51) 99999-9999" inputMode="tel" />
                  </div>
                  <div>
                    <label>Aniversário do cliente (opcional)</label>
                    <input type="date" value={formNovoAgendamento.data_nascimento ?? ''} onChange={(e) => setFormNovoAgendamento({ ...formNovoAgendamento, data_nascimento: e.target.value })} />
                  </div>
                  {master && profissionais.length > 1 && (
                    <div>
                      <label>Profissional</label>
                      <select value={formNovoAgendamento.profissional_id} onChange={(e) => setFormNovoAgendamento({ ...formNovoAgendamento, profissional_id: e.target.value, servico_id: '', horario: '' })}>
                        <option value="">Selecione</option>
                        {profissionais.map((p) => <option key={p.id} value={p.id}>{p.nome}</option>)}
                      </select>
                    </div>
                  )}
                  <div>
                    <label>Serviço</label>
                    <select value={formNovoAgendamento.servico_id} onChange={(e) => setFormNovoAgendamento({ ...formNovoAgendamento, servico_id: e.target.value, horario: '' })} disabled={!formNovoAgendamento.profissional_id}>
                      <option value="">Selecione</option>
                      {servicos.filter((s) => (s.profissional_servicos ?? []).some((v) => v.profissional_id === formNovoAgendamento.profissional_id)).map((s) => {
                        const vinculo = (s.profissional_servicos ?? []).find((v) => v.profissional_id === formNovoAgendamento.profissional_id);
                        return <option key={s.id} value={s.id}>{s.nome} · {formatarPreco(vinculo?.preco ?? s.preco)}</option>;
                      })}
                    </select>
                  </div>
                  <div>
                    <label>Dia</label>
                    <input type="date" value={formNovoAgendamento.data} onChange={(e) => setFormNovoAgendamento({ ...formNovoAgendamento, data: e.target.value, horario: '' })} />
                  </div>
                  <div>
                    <label>Horário</label>
                    {carregandoHorarios ? <p className="muted">Buscando horários livres…</p> : (
                      <select value={formNovoAgendamento.horario} onChange={(e) => setFormNovoAgendamento({ ...formNovoAgendamento, horario: e.target.value })} disabled={!formNovoAgendamento.servico_id}>
                        <option value="">{formNovoAgendamento.servico_id ? (horariosLivres.length ? 'Selecione' : 'Nenhum horário livre neste dia') : 'Escolha o serviço primeiro'}</option>
                        {horariosLivres.map((h) => <option key={h.inicio} value={h.inicio}>{new Date(h.inicio).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</option>)}
                      </select>
                    )}
                  </div>
                  <div>
                    <label>Retorno</label>
                    <select value={formNovoAgendamento.repeticao} onChange={(e) => setFormNovoAgendamento({ ...formNovoAgendamento, repeticao: e.target.value })}>
                      <option value="">Não repetir</option>
                      <option value="semanal">Toda semana</option>
                      <option value="quinzenal">A cada 15 dias</option>
                      <option value="mensal">Todo mês</option>
                    </select>
                  </div>
                </div>
                {formNovoAgendamento.repeticao && (
                  <p className="muted">
                    Agenda {formNovoAgendamento.repeticao === 'semanal' ? '52 horários (1 ano)' : formNovoAgendamento.repeticao === 'quinzenal' ? '26 horários (1 ano)' : '12 horários (1 ano)'} de uma vez.
                    Datas ocupadas ou em folga são puladas, e o cliente recebe os lembretes de cada data.
                  </p>
                )}
                <label className="checkbox-linha">
                  <input type="checkbox" checked={formNovoAgendamento.enviar_confirmacao} onChange={(e) => setFormNovoAgendamento({ ...formNovoAgendamento, enviar_confirmacao: e.target.checked })} />
                  Enviar confirmação no WhatsApp do cliente
                </label>
                <div className="acoes" style={{ marginTop: 16 }}>
                  <button className="btn" disabled={!formNovoAgendamento.nome.trim() || !formNovoAgendamento.telefone || !formNovoAgendamento.horario} onClick={salvarNovoAgendamento}>Agendar</button>
                  <button className="btn btn-secundario" onClick={() => setMostrarNovoAgendamento(false)}>Voltar</button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

          {aba === 'clientes' && (
        <div className="card">
          <h2>Clientes</h2>
            <div>
              <input value={buscaCliente} onChange={(e) => setBuscaCliente(e.target.value)} placeholder="Buscar cliente pelo nome ou telefone" />
              {listaClientes.filter((c) => !buscaCliente.trim() || c.nome.toLowerCase().includes(buscaCliente.trim().toLowerCase()) || c.telefone.includes(buscaCliente.replace(/\D/g, ''))).slice(0, 100).map((c) => (
                <div className="linha" key={c.id}>
                  <div><strong>{c.nome}</strong> ({c.telefone})</div>
                  <div className="acoes">
                    <a className="btn btn-secundario" href={`https://wa.me/${c.telefone.startsWith('55') ? c.telefone : `55${c.telefone}`}`} target="_blank" rel="noreferrer">Chamar no WhatsApp</a>
                    <button className="btn btn-secundario" onClick={() => setFichaCliente({ id: c.id, nome: c.nome, observacoes: c.observacoes ?? '', data_nascimento: c.data_nascimento ?? '' })}>Ficha</button>
                  </div>
                </div>
              ))}
              {listaClientes.length === 0 && <p className="muted">Nenhuma cliente cadastrada ainda. As clientes entram aqui quando agendam pelo link ou pelo Novo agendamento.</p>}
              <h2 style={{ marginTop: 24 }}>Aniversariantes do mês</h2>
              {!resumoClientes && <p className="muted">Carregando…</p>}
              {resumoClientes && resumoClientes.aniversariantes.length === 0 && <p className="muted">Nenhuma aniversariante cadastrada neste mês. Cadastre o aniversário no botão Ficha de cada cliente.</p>}
              {resumoClientes?.aniversariantes.map((c) => (
                <div className="linha" key={c.id}>
                  <div><strong>{c.nome}</strong> ({c.telefone})<div className="muted">Aniversário dia {c.dia}</div></div>
                  <div className="acoes">
                    <a className="btn btn-secundario" href={`https://wa.me/${c.telefone.startsWith('55') ? c.telefone : `55${c.telefone}`}`} target="_blank" rel="noreferrer">Chamar no WhatsApp</a>
                    <button className="btn btn-secundario" onClick={() => setFichaCliente({ id: c.id, nome: c.nome, observacoes: '', data_nascimento: '' })}>Ficha</button>
                  </div>
                </div>
              ))}
              <h2 style={{ marginTop: 24 }}>Clientes que sumiram (45+ dias sem atender)</h2>
              {resumoClientes && resumoClientes.sumidas.length === 0 && <p className="muted">Nenhuma cliente sumida. Agenda em dia!</p>}
              {resumoClientes?.sumidas.map((c) => (
                <div className="linha" key={c.id}>
                  <div><strong>{c.nome}</strong> ({c.telefone})<div className="muted">Último atendimento: {c.ultimo_atendimento ? new Date(c.ultimo_atendimento).toLocaleDateString('pt-BR') : '—'}{c.ultimo_servico ? ` · ${c.ultimo_servico}` : ''}</div></div>
                  <div className="acoes">
                    <a className="btn btn-secundario" href={`https://wa.me/${c.telefone.startsWith('55') ? c.telefone : `55${c.telefone}`}`} target="_blank" rel="noreferrer">Chamar no WhatsApp</a>
                    <button className="btn btn-secundario" onClick={() => setFichaCliente({ id: c.id, nome: c.nome, observacoes: '', data_nascimento: '' })}>Ficha</button>
                  </div>
                </div>
              ))}
            </div>
        </div>
          )}
          {comanda && (
            <div className="modal-fundo" onClick={() => setComanda(null)}>
              <div className="modal" onClick={(ev) => ev.stopPropagation()}>
                <h2>Comanda{comanda.cliente_nome ? ` — ${comanda.cliente_nome}` : ''}</h2>
                {comanda.itens.map((item) => (
                  <div className="linha" key={item.id}>
                    <span>{item.descricao} ×{item.quantidade}</span>
                    <span>R$ {(Number(item.quantidade) * Number(item.valor_unitario)).toFixed(2).replace('.', ',')}
                      <button className="btn btn-perigo" style={{ marginLeft: 8 }} onClick={() => acao(async () => { await api(`/api/admin/${slug}/comandas/${comanda.id}/itens/${item.id}`, { method: 'DELETE' }, token); setComanda({ ...comanda, itens: comanda.itens.filter((i) => i.id !== item.id), total: dividirComandaUi(comanda.itens.filter((i) => i.id !== item.id), Number(comanda.desconto), Number(comanda.desconto_produtos ?? 0)).total }); }, 'Item removido.')}>Remover</button>
                    </span>
                  </div>
                ))}
                {extraProdutos && (<>
                <label>Adicionar produto vendido</label>
                <div className="linha">
                  <select id="comanda-produto" style={{ flex: 1 }}>
                    {produtos.map((prod) => <option key={prod.id} value={prod.id}>{prod.nome} — R$ {Number(prod.preco_venda ?? prod.custo).toFixed(2).replace('.', ',')}</option>)}
                  </select>
                  <button className="btn btn-secundario" onClick={() => acao(async () => { const sel = document.getElementById('comanda-produto') as HTMLSelectElement; const prod = produtos.find((x) => x.id === sel.value); if (!prod) return; const item = await api<ComandaItem>(`/api/admin/${slug}/comandas/${comanda.id}/itens`, { method: 'POST', body: JSON.stringify({ tipo: 'produto', descricao: prod.nome, quantidade: 1, valor_unitario: Number(prod.preco_venda ?? prod.custo), produto_id: prod.id }) }, token); const itens = [...comanda.itens, item]; setComanda({ ...comanda, itens, total: dividirComandaUi(itens, Number(comanda.desconto), Number(comanda.desconto_produtos ?? 0)).total }); }, 'Produto adicionado.')}>Adicionar</button>
                </div>
                </>)}
                <label>Item avulso</label>
                <div className="linha">
                  <input id="comanda-avulso-nome" placeholder="Ex.: Escova extra" style={{ flex: 1 }} />
                  <input id="comanda-avulso-valor" type="number" step="0.01" min={0} placeholder="R$" style={{ width: 90 }} />
                  <button className="btn btn-secundario" onClick={() => acao(async () => { const nome = (document.getElementById('comanda-avulso-nome') as HTMLInputElement).value; const valor = Number((document.getElementById('comanda-avulso-valor') as HTMLInputElement).value); const item = await api<ComandaItem>(`/api/admin/${slug}/comandas/${comanda.id}/itens`, { method: 'POST', body: JSON.stringify({ tipo: 'outro', descricao: nome, quantidade: 1, valor_unitario: valor }) }, token); const itens = [...comanda.itens, item]; setComanda({ ...comanda, itens, total: dividirComandaUi(itens, Number(comanda.desconto), Number(comanda.desconto_produtos ?? 0)).total }); }, 'Item adicionado.')}>Adicionar</button>
                </div>
                {(() => { const d = dividirComandaUi(comanda.itens, 0, 0); return (
                  <div className="grade-campos grade-2">
                    <div>
                      <label>Desconto nos serviços (R$)</label>
                      <input id="comanda-desconto" type="number" step="0.01" min={0} defaultValue={comanda.desconto} onChange={(e) => { const v = Number(e.target.value) || 0; setComanda({ ...comanda, desconto: v, total: dividirComandaUi(comanda.itens, v, Number(comanda.desconto_produtos ?? 0)).total }); }} />
                      <p className="muted">Serviços: R$ {d.servicos.toFixed(2).replace('.', ',')}</p>
                    </div>
                    <div>
                      <label>Desconto nos produtos (R$)</label>
                      <input id="comanda-desconto-produtos" type="number" step="0.01" min={0} defaultValue={comanda.desconto_produtos ?? 0} onChange={(e) => { const v = Number(e.target.value) || 0; setComanda({ ...comanda, desconto_produtos: v, total: dividirComandaUi(comanda.itens, Number(comanda.desconto), v).total }); }} />
                      <p className="muted">Produtos: R$ {d.produtos.toFixed(2).replace('.', ',')}</p>
                    </div>
                  </div>
                ); })()}
                <label>Forma de pagamento</label>
                <select id="comanda-forma">
                  <option value="pix">Pix</option>
                  <option value="cartao">Cartão</option>
                  <option value="dinheiro">Dinheiro</option>
                  {perfil?.plano === 'completo' && <option value="vale">Vale-presente</option>}
                  <option value="outro">Outro</option>
                </select>
                {perfil?.plano === 'completo' && (<><label>Código do vale (se pagar com vale)</label><input id="comanda-vale" placeholder="VALE-XXXX0000" /></>)}
                <p style={{ fontSize: 18 }}><strong>Total: R$ {Number(comanda.total).toFixed(2).replace('.', ',')}</strong></p>
                <div className="acoes">
                  <button className="btn" onClick={async () => { setErro(''); setAviso(''); setOcupado(true); try { const forma = (document.getElementById('comanda-forma') as HTMLSelectElement).value; const desconto = Number((document.getElementById('comanda-desconto') as HTMLInputElement).value) || 0; const descontoProdutos = Number((document.getElementById('comanda-desconto-produtos') as HTMLInputElement | null)?.value) || 0; const r = await api<{ avisos_estoque?: Array<{ nome: string; necessario: number; disponivel: number }> }>(`/api/admin/${slug}/comandas/${comanda.id}/fechar`, { method: 'POST', body: JSON.stringify({ forma_pagamento: forma, desconto_servicos: desconto, desconto_produtos: descontoProdutos, vale_codigo: (document.getElementById('comanda-vale') as HTMLInputElement | null)?.value || undefined }) }, token); setComanda(null); const avisos = r.avisos_estoque ?? []; setAviso(avisos.length > 0 ? `Comanda fechada. Atenção: estoque insuficiente — ${avisos.map((v) => `${v.nome} (precisa ${v.necessario}, tem ${v.disponivel})`).join('; ')}. Reponha na aba Estoque.` : 'Comanda fechada!'); await carregarAgenda(); } catch (err) { tratarErro(err); } finally { setOcupado(false); } }}>Fechar comanda</button>
                  <button className="btn btn-secundario" onClick={() => setComanda(null)}>Voltar</button>
                </div>
              </div>
            </div>
          )}
          {fichaCliente && (
            <div className="modal-fundo" onClick={() => setFichaCliente(null)}>
              <div className="modal" onClick={(ev) => ev.stopPropagation()}>
                <h2>Ficha de {fichaCliente.nome}</h2>
                {gastosCliente && <p className="muted">Já gastou {formatarPreco(gastosCliente.total_gasto)} · {gastosCliente.visitas} {gastosCliente.visitas === 1 ? 'visita' : 'visitas'}{gastosCliente.ultima_visita ? ` · última visita em ${new Date(gastosCliente.ultima_visita).toLocaleDateString('pt-BR')}` : ''}</p>}
                <label>Observações (preferências, alergias, recados)</label>
                <textarea value={fichaCliente.observacoes} onChange={(e) => setFichaCliente({ ...fichaCliente, observacoes: e.target.value })} placeholder="Ex.: alérgica a esmalte X, prefere a Maria, café sem açúcar" />
                <label>Aniversário</label>
                <input type="date" value={fichaCliente.data_nascimento} onChange={(e) => setFichaCliente({ ...fichaCliente, data_nascimento: e.target.value })} />
                {(pacotes.length > 0 || pacotesCliente.length > 0) && (
                  <>
                    <h3 style={{ marginTop: 20 }}>Pacotes</h3>
                    {pacotesCliente.length === 0 && <p className="muted">Nenhum pacote comprado.</p>}
                    {pacotesCliente.map((pc) => (
                      <div className="linha" key={pc.id}>
                        <span>{pc.pacotes?.nome ?? 'Pacote'} — {pc.sessoes_restantes} de {pc.pacotes?.sessoes_total ?? '?'} sessões{pc.expira_em ? ` · vence ${new Date(pc.expira_em).toLocaleDateString('pt-BR')}` : ''}</span>
                        <span className={pc.status === 'ativo' ? 'pill pill-ok' : 'muted'}>{pc.status}</span>
                      </div>
                    ))}
                    {pacotes.length > 0 && <><label>Vender pacote</label>
                    <div className="linha">
                      <select id="vender-pacote-select" style={{ flex: 1 }}>
                        {pacotes.filter((p) => p.ativo).map((p) => <option key={p.id} value={p.id}>{p.nome} — {p.sessoes_total} sessões · R$ {Number(p.preco).toFixed(2).replace('.', ',')}</option>)}
                      </select>
                      <button className="btn" onClick={() => acao(async () => { const sel = document.getElementById('vender-pacote-select') as HTMLSelectElement; await api(`/api/admin/${slug}/pacotes/${sel.value}/vender`, { method: 'POST', body: JSON.stringify({ cliente_id: fichaCliente.id }) }, token); setPacotesCliente(await api(`/api/admin/${slug}/clientes/${fichaCliente.id}/pacotes`, {}, token)); await carregarAgenda(); }, 'Pacote vendido! A receita já entrou no Financeiro.')}>Vender</button>
                    </div></>}
                  </>
                )}
                {perfil?.plano !== 'basico' && (
                  <>
                    <h3>Mensalidade</h3>
                    <div className="linha">
                      <select id="assinar-mensalidade-select" style={{ flex: 1 }} onFocus={() => { if (!mensalidades) void api(`/api/admin/${slug}/mensalidades`, {}, token).then((r) => setMensalidades(r as typeof mensalidades)).catch(() => undefined); }}>
                        {(mensalidades?.planos ?? []).map((p) => <option key={p.id} value={p.id}>{p.nome} — R$ {Number(p.valor).toFixed(2).replace('.', ',')}/mês</option>)}
                      </select>
                      <button className="btn btn-secundario" onClick={() => acao(async () => { const sel = document.getElementById('assinar-mensalidade-select') as HTMLSelectElement; await api(`/api/admin/${slug}/mensalidades/planos/${sel.value}/assinar`, { method: 'POST', body: JSON.stringify({ cliente_id: fichaCliente.id }) }, token); }, 'Mensalidade assinada! A cobrança chega no WhatsApp da cliente.')}>Assinar</button>
                    </div>
                  </>
                )}
                <h3>Fotos (antes/depois)</h3>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  {(fichaCliente.fotos ?? []).map((foto) => (
                    <div key={foto} style={{ position: 'relative' }}>
                      <img src={foto} alt="Foto da cliente" style={{ width: 84, height: 84, objectFit: 'cover', borderRadius: 10 }} />
                      <button className="btn btn-perigo" style={{ position: 'absolute', top: 2, right: 2, padding: '2px 7px' }} onClick={() => acao(async () => { const fotos = (fichaCliente.fotos ?? []).filter((f) => f !== foto); await api(`/api/admin/${slug}/clientes/${fichaCliente.id}`, { method: 'PUT', body: JSON.stringify({ fotos }) }, token); setFichaCliente({ ...fichaCliente, fotos }); }, 'Foto removida.')}>×</button>
                    </div>
                  ))}
                </div>
                <label className="btn btn-secundario" style={{ marginTop: 8, display: 'inline-block', cursor: 'pointer' }}>
                  Adicionar foto
                  <input type="file" accept="image/png,image/jpeg,image/webp" style={{ display: 'none' }} onChange={(e) => { const arquivo = e.target.files?.[0]; if (!arquivo) return; void acao(async () => { const url = await enviarImagem(arquivo); const fotos = [...(fichaCliente.fotos ?? []), url]; await api(`/api/admin/${slug}/clientes/${fichaCliente.id}`, { method: 'PUT', body: JSON.stringify({ fotos }) }, token); setFichaCliente({ ...fichaCliente, fotos }); }, 'Foto adicionada à ficha.'); }} />
                </label>
                <div className="acoes" style={{ marginTop: 16 }}>
                  <button className="btn" onClick={() => acao(async () => { await api(`/api/admin/${slug}/clientes/${fichaCliente.id}`, { method: 'PUT', body: JSON.stringify({ observacoes: fichaCliente.observacoes || null, data_nascimento: fichaCliente.data_nascimento || null }) }, token); setFichaCliente(null); await carregarAgenda(); }, 'Ficha salva.')}>Salvar ficha</button>
                  <button className="btn btn-secundario" onClick={() => setFichaCliente(null)}>Voltar</button>
                </div>
              </div>
            </div>
      )}

      {aba === 'profissionais' && (() => {
        const limiteProfissionais = perfil.plano === 'completo' ? null : perfil.plano === 'intermediario' ? 3 : 1;
        const noLimite = limiteProfissionais !== null && profissionais.length >= limiteProfissionais;
        const horariosDoProf = profSelecionado ? horarios.filter((h) => h.profissional_id === profSelecionado.id) : [];
        return (
        <>
          <div className="subabas subabas-conteudo">
            <button className={subAbaEquipe === 'profissionais' ? 'ativa' : ''} onClick={() => setSubAbaEquipe('profissionais')}>Profissionais ({profissionais.length})</button>
            {master && <button className={subAbaEquipe === 'cadastro' ? 'ativa' : ''} onClick={() => setSubAbaEquipe('cadastro')} >Cadastrar</button>}
            <button className={subAbaEquipe === 'folgas' ? 'ativa' : ''} onClick={() => setSubAbaEquipe('folgas')}>Férias e folgas</button>
          </div>

          {subAbaEquipe === 'profissionais' && (
            <>
              <div className="card">
                <h2>Profissionais</h2>
                {profissionais.length === 0 && <p className="muted">Nenhuma profissional cadastrada ainda.{master ? ' Use a aba Cadastrar.' : ''}</p>}
                {profissionais.length > 1 && (
                  <>
                    <label>Profissional</label>
                    <select value={profSelecionado?.id ?? ''} onChange={(e) => setProfSelecionadoId(e.target.value)}>
                      <option value="">Selecione a profissional</option>
                      {profissionais.map((p) => <option key={p.id} value={p.id}>{p.nome}{p.ativo === false ? ' (inativa)' : ''}</option>)}
                    </select>
                  </>
                )}
                {profissionais.length > 1 && !profSelecionado && <p className="muted">Selecione uma profissional para ver e editar os dados dela.</p>}
                {profSelecionado && (
                  <>
                    <h3 style={{ marginTop: 16 }}>{profSelecionado.nome}{profSelecionado.ativo === false ? ' · inativa' : ''}</h3>
                    {master ? (
                      <form onSubmit={(e) => { e.preventDefault(); void acao(async () => { await api(`/api/admin/${slug}/profissionais/${profSelecionado.id}`, { method: 'PUT', body: JSON.stringify({ nome: formEdicaoProf.nome, especialidade: formEdicaoProf.especialidade || null, descricao: formEdicaoProf.descricao || null, foto_url: formEdicaoProf.foto_url || null }) }, token); }, 'Profissional atualizado.'); }}>
                        <label>Nome</label><input value={formEdicaoProf.nome} onChange={(e) => setFormEdicaoProf({ ...formEdicaoProf, nome: e.target.value })} required />
                        <label>Especialidade</label><input value={formEdicaoProf.especialidade} onChange={(e) => setFormEdicaoProf({ ...formEdicaoProf, especialidade: e.target.value })} />
                        <label>Descrição (opcional, aparece no site do salão)</label><textarea value={formEdicaoProf.descricao} onChange={(e) => setFormEdicaoProf({ ...formEdicaoProf, descricao: e.target.value })} placeholder="Ex.: 10 anos de experiência com coloração e cortes modernos." rows={3} />
                        <CampoImagem rotulo="Foto do profissional (opcional)" valor={formEdicaoProf.foto_url} aoMudar={(url) => setFormEdicaoProf({ ...formEdicaoProf, foto_url: url })} aoEnviar={enviarImagem} />
                        <div className="acoes">
                          <button className="btn" type="submit">Salvar</button>
                          <button className="btn btn-secundario" type="button" onClick={() => acao(async () => { await api(`/api/admin/${slug}/profissionais/${profSelecionado.id}`, { method: 'PUT', body: JSON.stringify({ ativo: profSelecionado.ativo === false }) }, token); }, 'Profissional atualizado.')}>{profSelecionado.ativo === false ? 'Ativar' : 'Desativar'}</button>
                          <button className="btn btn-perigo" type="button" onClick={() => acao(async () => { await api(`/api/admin/${slug}/profissionais/${profSelecionado.id}`, { method: 'DELETE' }, token); setProfSelecionadoId(''); }, 'Profissional excluído.')}>Excluir</button>
                        </div>
                      </form>
                    ) : (
                      <p className="muted">{profSelecionado.especialidade ?? ''}</p>
                    )}
                  </>
                )}
              </div>

              {profSelecionado && (
                <SecaoSite titulo="Horários de trabalho" aberta={secaoEquipeAberta === 'horarios'} aoAlternar={() => setSecaoEquipeAberta(secaoEquipeAberta === 'horarios' ? null : 'horarios')}>
                  <p className="muted">Horários de {profSelecionado.nome}.</p>
                  {horariosDoProf.length === 0 && <p className="muted">Nenhum horário cadastrado.</p>}
                  {horariosDoProf.map((h) => (
                    <div className="linha" key={h.id}>
                      <span>{DIAS[h.dia_semana]} · {h.hora_inicio.slice(0, 5)}–{h.hora_fim.slice(0, 5)}</span>
                      {master && <button className="btn btn-perigo" onClick={() => acao(async () => { await api(`/api/admin/${slug}/horarios/${h.id}`, { method: 'DELETE' }, token); }, 'Horário excluído.')}>Excluir</button>}
                    </div>
                  ))}
                  {master && (
                    <form onSubmit={(e) => { e.preventDefault(); void acao(async () => { await api(`/api/admin/${slug}/horarios`, { method: 'POST', body: JSON.stringify({ profissional_id: profSelecionado.id, dia_semana: Number(formHorario.dia_semana), hora_inicio: formHorario.hora_inicio, hora_fim: formHorario.hora_fim }) }, token); }, 'Horário cadastrado.'); }}>
                      <label>Dia da semana</label>
                      <select value={formHorario.dia_semana} onChange={(e) => setFormHorario({ ...formHorario, dia_semana: e.target.value })}>
                        {DIAS.map((d, i) => <option key={d} value={i}>{d}</option>)}
                      </select>
                      <div className="grade-campos grade-2">
                        <div><label>Início</label><input type="time" value={formHorario.hora_inicio} onChange={(e) => setFormHorario({ ...formHorario, hora_inicio: e.target.value })} /></div>
                        <div><label>Fim</label><input type="time" value={formHorario.hora_fim} onChange={(e) => setFormHorario({ ...formHorario, hora_fim: e.target.value })} /></div>
                      </div>
                      <button className="btn" type="submit">Cadastrar horário</button>
                    </form>
                  )}
                </SecaoSite>
              )}

              {master && profSelecionado && (() => {
                const usuarioProf = usuariosProf.find((u) => u.profissional_id === profSelecionado.id);
                return (
                  <SecaoSite titulo="Acesso ao sistema" aberta={secaoEquipeAberta === 'acesso'} aoAlternar={() => setSecaoEquipeAberta(secaoEquipeAberta === 'acesso' ? null : 'acesso')}>
                    {usuarioProf ? (
                      <>
                        <p>Usuário: <strong>{usuarioProf.nome_usuario}</strong> ({usuarioProf.email})</p>
                        <p className="muted">Abas que {profSelecionado.nome} pode ver:</p>
                        {ABAS_PROFISSIONAL.map((a) => {
                          const abasAtuais = usuarioProf.abas_permitidas ?? [...ABAS_PADRAO_PROFISSIONAL, ...(usuarioProf.pode_ver_financeiro ? ['financeiro'] : [])];
                          return (
                            <label className="check-linha" key={a.chave}>
                              <input type="checkbox" checked={abasAtuais.includes(a.chave)} onChange={(e) => { const novas = e.target.checked ? [...abasAtuais, a.chave] : abasAtuais.filter((x) => x !== a.chave); void acao(async () => { await api(`/api/admin/${slug}/usuarios-profissionais/${usuarioProf.id}/permissoes`, { method: 'PUT', body: JSON.stringify({ pode_ver_outros_profissionais: usuarioProf.pode_ver_outros_profissionais, abas_permitidas: novas }) }, token); }, 'Permissão atualizada.'); }} />
                              {a.rotulo}
                            </label>
                          );
                        })}
                        <label className="check-linha">
                          <input type="checkbox" checked={usuarioProf.pode_ver_outros_profissionais} onChange={(e) => { const abasAtuais = usuarioProf.abas_permitidas ?? [...ABAS_PADRAO_PROFISSIONAL, ...(usuarioProf.pode_ver_financeiro ? ['financeiro'] : [])]; void acao(async () => { await api(`/api/admin/${slug}/usuarios-profissionais/${usuarioProf.id}/permissoes`, { method: 'PUT', body: JSON.stringify({ pode_ver_outros_profissionais: e.target.checked, abas_permitidas: abasAtuais }) }, token); }, 'Permissão atualizada.'); }} />
                          Pode ver outros profissionais (agenda e financeiro de todos)
                        </label>
                        <div style={{ marginTop: 12 }}>
                          <button className="btn btn-secundario" onClick={() => { setNovaSenhaProf(''); setConfirmarSenhaProf(''); setModalTrocarSenha(true); }}>Trocar senha</button>
                          <button className="btn btn-perigo" style={{ marginLeft: 8 }} onClick={() => { if (confirm(`Excluir o login de ${profSelecionado.nome}? Ela perde o acesso ao sistema.`)) void acao(async () => { await api(`/api/admin/${slug}/usuarios-profissionais/${usuarioProf.id}`, { method: 'DELETE' }, token); }, 'Login excluído.'); }}>Excluir login</button>
                        </div>
                      </>
                    ) : (
                      <>
                        <p className="muted">{profSelecionado.nome} ainda não tem login de acesso ao sistema.</p>
                        <button className="btn" onClick={() => { setFormUsuario({ nome_usuario: '', email: '', senha: '', pode_ver_outros_profissionais: false, pode_ver_financeiro: false, abas_permitidas: [...ABAS_PADRAO_PROFISSIONAL] }); setModalCriarLogin(true); }}>Criar login de acesso</button>
                      </>
                    )}
                  </SecaoSite>
                );
              })()}
            </>
          )}

          {subAbaEquipe === 'cadastro' && master && (
            <div className="card">
              <h2>Cadastrar profissional</h2>
              {noLimite ? (
                <p>Seu plano permite {limiteProfissionais} {limiteProfissionais === 1 ? 'profissional' : 'profissionais'}, e você já atingiu esse limite. Pra adicionar mais, mude de plano na aba Pagamento.</p>
              ) : (
                <form onSubmit={(e) => { e.preventDefault(); void acao(async () => { await api(`/api/admin/${slug}/profissionais`, { method: 'POST', body: JSON.stringify({ nome: formProf.nome, especialidade: formProf.especialidade || null, descricao: formProf.descricao || null, foto_url: formProf.foto_url || null, login: cadastroComLogin ? formUsuario : null }) }, token); setFormProf({ nome: '', especialidade: '', descricao: '', foto_url: '' }); setFormUsuario({ nome_usuario: '', email: '', senha: '', pode_ver_outros_profissionais: false, pode_ver_financeiro: false, abas_permitidas: [...ABAS_PADRAO_PROFISSIONAL] }); setSubAbaEquipe('profissionais'); }, 'Profissional cadastrado.'); }}>
                  <label>Nome</label><input value={formProf.nome} onChange={(e) => setFormProf({ ...formProf, nome: e.target.value })} required />
                  <label>Especialidade</label><input value={formProf.especialidade} onChange={(e) => setFormProf({ ...formProf, especialidade: e.target.value })} />
                  <label>Descrição (opcional, aparece no site do salão)</label><textarea value={formProf.descricao} onChange={(e) => setFormProf({ ...formProf, descricao: e.target.value })} placeholder="Ex.: 10 anos de experiência com coloração e cortes modernos." rows={3} />
                  <CampoImagem rotulo="Foto do profissional (opcional)" valor={formProf.foto_url} aoMudar={(url) => setFormProf({ ...formProf, foto_url: url })} aoEnviar={enviarImagem} />
                  <label className="check-linha">
                    <input type="checkbox" checked={cadastroComLogin} onChange={(e) => setCadastroComLogin(e.target.checked)} />
                    Criar login de acesso para esta profissional
                  </label>
                  {cadastroComLogin && (
                    <>
                      <label>Nome de usuário</label><input value={formUsuario.nome_usuario} onChange={(e) => setFormUsuario({ ...formUsuario, nome_usuario: e.target.value })} required />
                      <label>E-mail</label><input type="email" value={formUsuario.email} onChange={(e) => setFormUsuario({ ...formUsuario, email: e.target.value })} required />
                      <label>Senha inicial</label><CampoSenha value={formUsuario.senha} onChange={(v) => setFormUsuario({ ...formUsuario, senha: v })} required autoComplete="new-password" />
                      <p className="muted">Abas que ela pode ver:</p>
                      {ABAS_PROFISSIONAL.map((a) => (
                        <label className="check-linha" key={a.chave}><input type="checkbox" checked={formUsuario.abas_permitidas.includes(a.chave)} onChange={(e) => setFormUsuario({ ...formUsuario, abas_permitidas: e.target.checked ? [...formUsuario.abas_permitidas, a.chave] : formUsuario.abas_permitidas.filter((x) => x !== a.chave) })} /> {a.rotulo}</label>
                      ))}
                      <label className="check-linha"><input type="checkbox" checked={formUsuario.pode_ver_outros_profissionais} onChange={(e) => setFormUsuario({ ...formUsuario, pode_ver_outros_profissionais: e.target.checked })} /> Pode ver outros profissionais (agenda e financeiro de todos)</label>
                    </>
                  )}
                  <div style={{ marginTop: 12 }}><button className="btn" type="submit">Cadastrar profissional</button></div>
                </form>
              )}
            </div>
          )}
          {subAbaEquipe === 'folgas' && (
        <div>
          <div className="card">
            <h2>Férias e folgas</h2>
            <p className="muted">Marque os dias ou horários em que não quer receber agendamentos: férias, folga, sair mais cedo um dia. Nesses períodos, os horários somem da página de agendamento, sem precisar mexer nos horários de trabalho.</p>
            {folgasErro && <p className="erro">{folgasErro}</p>}
            {master && (
              <form onSubmit={(e) => { e.preventDefault(); void acao(async () => {
                const r = await api<{ agendamentos_no_periodo: number }>(`/api/admin/${slug}/folgas`, { method: 'POST', body: JSON.stringify({
                  profissional_id: formFolga.profissional_id || null,
                  data_inicio: formFolga.data_inicio,
                  data_fim: formFolga.parcial ? formFolga.data_inicio : formFolga.data_fim,
                  hora_inicio: formFolga.parcial ? formFolga.hora_inicio : null,
                  hora_fim: formFolga.parcial ? formFolga.hora_fim : null,
                  motivo: formFolga.motivo,
                }) }, token);
                const lista = await api<{ folgas: Folga[] }>(`/api/admin/${slug}/folgas`, {}, token);
                setFolgas(lista.folgas);
                if (r.agendamentos_no_periodo > 0) alert(`Folga marcada. Atenção: já existem ${r.agendamentos_no_periodo} agendamento(s) nesse período — eles não foram cancelados. Confira na Agenda e avise os clientes se precisar.`);
              }, 'Folga marcada.'); }}>
                <label>Para quem</label>
                <select value={formFolga.profissional_id} onChange={(e) => setFormFolga({ ...formFolga, profissional_id: e.target.value })}>
                  <option value="">Empresa inteira (ninguém atende)</option>
                  {profissionais.map((p) => <option key={p.id} value={p.id}>{p.nome}</option>)}
                </select>
                <label>Tipo</label>
                <select value={formFolga.parcial ? 'parcial' : 'dias'} onChange={(e) => setFormFolga({ ...formFolga, parcial: e.target.value === 'parcial' })}>
                  <option value="dias">Dias inteiros (férias / folga do dia todo)</option>
                  <option value="parcial">Um dia, só alguns horários (ex.: sair mais cedo)</option>
                </select>
                <div className="grade-2">
                  <div>
                    <label>{formFolga.parcial ? 'Dia' : 'Primeiro dia'}</label>
                    <input type="date" value={formFolga.data_inicio} onChange={(e) => setFormFolga({ ...formFolga, data_inicio: e.target.value, data_fim: formFolga.parcial ? e.target.value : formFolga.data_fim })} required />
                  </div>
                  {!formFolga.parcial && (
                    <div>
                      <label>Último dia</label>
                      <input type="date" value={formFolga.data_fim} min={formFolga.data_inicio} onChange={(e) => setFormFolga({ ...formFolga, data_fim: e.target.value })} required />
                    </div>
                  )}
                  {formFolga.parcial && (
                    <>
                      <div>
                        <label>Das</label>
                        <input type="time" value={formFolga.hora_inicio} onChange={(e) => setFormFolga({ ...formFolga, hora_inicio: e.target.value })} required />
                      </div>
                      <div>
                        <label>Até</label>
                        <input type="time" value={formFolga.hora_fim} onChange={(e) => setFormFolga({ ...formFolga, hora_fim: e.target.value })} required />
                      </div>
                    </>
                  )}
                </div>
                <label>Motivo (opcional)</label>
                <input value={formFolga.motivo} onChange={(e) => setFormFolga({ ...formFolga, motivo: e.target.value })} placeholder="Ex.: férias, folga, compromisso" />
                <button className="btn" type="submit">Marcar folga</button>
              </form>
            )}
          </div>
          <div className="card">
            <h3 style={{ marginTop: 0 }}>Folgas marcadas</h3>
            {folgas.length === 0 && <p className="muted">Nenhuma folga marcada.</p>}
            {folgas.map((f) => (
              <div className="linha" key={f.id}>
                <div>
                  <div><strong>{f.profissionais?.nome ?? 'Empresa inteira'}</strong>{f.motivo ? ` — ${f.motivo}` : ''}</div>
                  <div className="muted">
                    {f.hora_inicio
                      ? `${new Date(`${f.data_inicio}T12:00:00`).toLocaleDateString('pt-BR')} · das ${String(f.hora_inicio).slice(0, 5)} às ${String(f.hora_fim).slice(0, 5)}`
                      : f.data_inicio === f.data_fim
                        ? new Date(`${f.data_inicio}T12:00:00`).toLocaleDateString('pt-BR')
                        : `${new Date(`${f.data_inicio}T12:00:00`).toLocaleDateString('pt-BR')} até ${new Date(`${f.data_fim}T12:00:00`).toLocaleDateString('pt-BR')}`}
                  </div>
                </div>
                {master && <button className="btn btn-secundario" onClick={() => void acao(async () => { await api(`/api/admin/${slug}/folgas/${f.id}`, { method: 'DELETE' }, token); setFolgas(folgas.filter((x) => x.id !== f.id)); }, 'Folga removida.')}>Remover</button>}
              </div>
            ))}
          </div>
        </div>

      )}
        </>
        );
      })()}

      {aba === 'servicos' && (() => {
        const filtroEfetivoServico = (!master && !sessao.usuario.pode_ver_outros_profissionais)
          ? (sessao.usuario.profissional_id ?? '__sem_vinculo__')
          : filtroProfissionalServico;
        const servicosFiltrados = filtroEfetivoServico
          ? servicos.filter((s) => (s.profissional_servicos ?? []).some((v) => v.profissional_id === filtroEfetivoServico))
          : servicos;
        const camposServico = (
          <>
            <div className="grade-campos grade-2">
              <div><label>Nome</label><input value={formServ.nome} onChange={(e) => setFormServ({ ...formServ, nome: e.target.value })} required /></div>
              <div>
            <label>Profissional</label>
            <select
              value=""
              onChange={(e) => {
                const profId = e.target.value;
                if (!profId) return;
                const referencia = Object.values(formServ.profissionais)[0];
                setFormServ({ ...formServ, profissionais: { ...formServ.profissionais, [profId]: referencia ? { ...referencia } : { preco: '', duracao_minutos: '30' } } });
              }}
            >
              <option value="">Selecione a profissional</option>
              {profissionais.filter((p) => !formServ.profissionais[p.id]).map((p) => (
                <option key={p.id} value={p.id}>{p.nome}</option>
              ))}
            </select>
              </div>
            </div>
            <label>Descrição</label><input value={formServ.descricao} onChange={(e) => setFormServ({ ...formServ, descricao: e.target.value })} />
            <label>Vagas por horário</label>
            <input type="number" min={1} max={50} value={formServ.vagas} onChange={(e) => setFormServ({ ...formServ, vagas: e.target.value })} />
            <p className="muted">1 = atendimento individual. Mais de 1 = turma (pilates, yoga, funcional): várias clientes no mesmo horário, até encher as vagas.</p>
            <label>
{extraMensalidades && (<>
              <input type="checkbox" checked={formServ.aulaRegular} onChange={(e) => setFormServ({ ...formServ, aulaRegular: e.target.checked })} /> Aula regular (paga por mensalidade)
              </>)}
            </label>
            {extraMensalidades && <p className="muted">Para academias: a aula não tem preço por aula — o aluno paga a mensalidade e reserva a vaga. Combine com as vagas da turma e o Retorno semanal.</p>}
            {Object.entries(formServ.profissionais).map(([profId, v]) => {
              const prof = profissionais.find((p) => p.id === profId);
              if (!prof) return null;
              return (
                <div key={profId} className="grade-campos" style={{ alignItems: 'end' }}>
                  <div><strong>{prof.nome}</strong></div>
                  {!formServ.aulaRegular && <div><label>Preço (R$)</label><input type="number" step="0.01" min="0" required value={v.preco} onChange={(e) => setFormServ({ ...formServ, profissionais: { ...formServ.profissionais, [profId]: { ...v, preco: e.target.value } } })} /></div>}
                  <div><label>Duração (min)</label><input type="number" min="1" required value={v.duracao_minutos} onChange={(e) => setFormServ({ ...formServ, profissionais: { ...formServ.profissionais, [profId]: { ...v, duracao_minutos: e.target.value } } })} /></div>
                  <div><button className="btn btn-perigo" type="button" onClick={() => { const profs = { ...formServ.profissionais }; delete profs[profId]; setFormServ({ ...formServ, profissionais: profs }); }}>Remover</button></div>
                </div>
              );
            })}
            {Object.keys(formServ.profissionais).length === 0 && <p className="muted">Selecione pelo menos uma profissional acima.</p>}
            {perfil?.plano !== 'basico' && (<>
            <label>
              <input
                type="checkbox"
                style={{ width: 'auto' }}
                checked={formServ.adicionarProduto}
                onChange={(e) => setFormServ({ ...formServ, adicionarProduto: e.target.checked })}
              /> Adicionar produto (custo entra no financeiro)
            </label>
            {formServ.adicionarProduto && (
              <>
                {Object.entries(formServ.produtos).map(([prodId]) => {
                  const prod = produtos.find((x) => x.id === prodId);
                  if (!prod) return null;
                  return (
                    <div key={prodId} className="linha">
                      <span><strong>{prod.nome}</strong> · {formatarPreco(prod.custo)}</span>
                      <button className="btn btn-perigo" type="button" onClick={() => { const prods = { ...formServ.produtos }; delete prods[prodId]; setFormServ({ ...formServ, produtos: prods }); }}>Remover</button>
                    </div>
                  );
                })}
                <div className="grade-campos" style={{ alignItems: 'end' }}>
                  <div><label>Nome do produto</label><input value={novoProduto.nome} onChange={(e) => setNovoProduto({ ...novoProduto, nome: e.target.value })} placeholder="Ex.: Tintura" /></div>
                  <div><label>Valor (R$)</label><input type="number" step="0.01" min="0" value={novoProduto.custo} onChange={(e) => setNovoProduto({ ...novoProduto, custo: e.target.value })} /></div>
                  <div>
                    <button
                      className="btn btn-secundario"
                      type="button"
                      disabled={!novoProduto.nome || !novoProduto.custo}
                      onClick={() => void acao(async () => {
                        const existente = produtos.find((x) => x.nome.trim().toLowerCase() === novoProduto.nome.trim().toLowerCase());
                        let produtoId: string;
                        if (existente) {
                          produtoId = existente.id;
                          if (Number(existente.custo) !== Number(novoProduto.custo)) {
                            await api(`/api/admin/${slug}/produtos/${existente.id}`, { method: 'PUT', body: JSON.stringify({ nome: existente.nome, custo: Number(novoProduto.custo) }) }, token);
                          }
                        } else {
                          const criado = await api<{ id: string }>(`/api/admin/${slug}/produtos`, { method: 'POST', body: JSON.stringify({ nome: novoProduto.nome, custo: Number(novoProduto.custo) }) }, token);
                          produtoId = criado.id;
                        }
                        setFormServ({ ...formServ, produtos: { ...formServ.produtos, [produtoId]: '1' } });
                        setNovoProduto({ nome: '', custo: '', preco_venda: '' });
                      }, 'Produto cadastrado no serviço.')}
                    >
                      Cadastrar
                    </button>
                  </div>
                </div>
              </>
            )}
            </>)}
          </>
        );
        const salvarServico = async () => {
          const profissionaisPayload = Object.entries(formServ.profissionais).map(([profissional_id, v]) => ({
            profissional_id,
            preco: formServ.aulaRegular ? 0 : Number(v.preco),
            duracao_minutos: Number(v.duracao_minutos),
          }));
          if (profissionaisPayload.length === 0) throw new Error('Selecione pelo menos uma profissional que faz este serviço.');
          if (profissionaisPayload.some((p) => !(p.preco >= 0) || !(p.duracao_minutos > 0))) throw new Error('Preencha preço e duração de cada profissional.');
          const produtosPayload = formServ.adicionarProduto
            ? Object.entries(formServ.produtos).map(([produto_id, quantidade]) => ({ produto_id, quantidade: Number(quantidade) || 1 }))
            : [];
          const corpo = {
            nome: formServ.nome,
            descricao: formServ.descricao || null,
            preco: Math.min(...profissionaisPayload.map((p) => p.preco)),
            duracao_minutos: profissionaisPayload[0].duracao_minutos,
            vagas: Math.max(1, Number(formServ.vagas) || 1),
            aula_regular: formServ.aulaRegular,
            profissionais: profissionaisPayload,
            produtos: produtosPayload,
          };
          if (editandoServico) {
            await api(`/api/admin/${slug}/servicos/${editandoServico}`, { method: 'PUT', body: JSON.stringify(corpo) }, token);
          } else {
            await api(`/api/admin/${slug}/servicos`, { method: 'POST', body: JSON.stringify(corpo) }, token);
          }
          setFormServ({ nome: '', descricao: '', preco: '', duracao_minutos: '30', vagas: '1', aulaRegular: false, profissionais: {}, produtos: {}, adicionarProduto: false });
          setEditandoServico(null);
          setSubAbaServicos('consulta');
        };
        return (
        <>
          <div className="abas subabas-conteudo">
            <button className={subAbaServicos === 'consulta' ? 'ativa' : ''} onClick={() => setSubAbaServicos('consulta')}>Consulta ({servicos.length})</button>
            {master && <button className={subAbaServicos === 'cadastro' ? 'ativa' : ''} onClick={() => setSubAbaServicos('cadastro')}>Cadastrar serviço</button>}
            {master && perfil?.plano !== 'basico' && <button className={subAbaServicos === 'pacotes' ? 'ativa' : ''} onClick={() => { setSubAbaServicos('pacotes'); void api(`/api/admin/${slug}/pacotes`, {}, token).then((p) => setPacotes(p as typeof pacotes)).catch(() => undefined); }}>Pacotes ({pacotes.length})</button>}
            {master && extraMensalidades && <button className={subAbaServicos === 'mensalidades' ? 'ativa' : ''} onClick={() => { setSubAbaServicos('mensalidades'); void api(`/api/admin/${slug}/mensalidades`, {}, token).then((r) => setMensalidades(r as typeof mensalidades)).catch(() => undefined); }}>Mensalidades</button>}
            {master && perfil?.plano === 'completo' && <button className={subAbaServicos === 'vales' ? 'ativa' : ''} onClick={() => { setSubAbaServicos('vales'); void api(`/api/admin/${slug}/vales`, {}, token).then((r) => setVales(r as typeof vales)).catch(() => undefined); }}>Vale-presente</button>}
          </div>
          {subAbaServicos === 'mensalidades' && (
          <div className="card">
            <h2>Mensalidades das clientes</h2>
            <p className="muted">Planos mensais (pilates, estética): o sistema gera a cobrança e avisa a cliente no WhatsApp 3 dias antes do vencimento. Você marca pago quando o Pix cair.</p>
            <SecaoSite titulo="Planos" aberta={secaoServicosAberta === 'planos'} aoAlternar={() => setSecaoServicosAberta(secaoServicosAberta === 'planos' ? null : 'planos')}>
            {(mensalidades?.planos ?? []).map((p) => (
              <div className="linha" key={p.id}><span><strong>{p.nome}</strong> — R$ {Number(p.valor).toFixed(2).replace('.', ',')}/mês · vence dia {p.dia_vencimento}</span></div>
            ))}
            <div className="grade-campos grade-2">
              <div><label>Nome do plano</label><input value={formMensalidade.nome} onChange={(e) => setFormMensalidade({ ...formMensalidade, nome: e.target.value })} placeholder="Ex.: Pilates 2x por semana" /></div>
              <div><label>Valor mensal (R$)</label><input type="number" step="0.01" min={1} value={formMensalidade.valor} onChange={(e) => setFormMensalidade({ ...formMensalidade, valor: e.target.value })} /></div>
              <div><label>Dia do vencimento</label><input type="number" min={1} max={28} value={formMensalidade.dia_vencimento} onChange={(e) => setFormMensalidade({ ...formMensalidade, dia_vencimento: e.target.value })} /></div>
            </div>
            <button className="btn" style={{ marginTop: 12 }} onClick={() => acao(async () => { await api(`/api/admin/${slug}/mensalidades/planos`, { method: 'POST', body: JSON.stringify({ nome: formMensalidade.nome, valor: Number(formMensalidade.valor), dia_vencimento: Number(formMensalidade.dia_vencimento) }) }, token); setFormMensalidade({ nome: '', valor: '', dia_vencimento: '10' }); setMensalidades(await api(`/api/admin/${slug}/mensalidades`, {}, token)); }, 'Plano criado. Assine clientes pela Ficha, na Agenda.')}>Criar plano</button>
            </SecaoSite>
            <SecaoSite titulo="Assinantes" aberta={secaoServicosAberta === 'assinantes'} aoAlternar={() => setSecaoServicosAberta(secaoServicosAberta === 'assinantes' ? null : 'assinantes')}>
            {(mensalidades?.assinaturas ?? []).length === 0 && <p className="muted">Nenhuma assinante ainda. Assine pela Ficha da cliente, na Agenda.</p>}
            {(mensalidades?.assinaturas ?? []).map((a) => (
              <div className="linha" key={a.id}><span><strong>{a.clientes?.nome ?? 'Cliente'}</strong> — {a.planos_mensalidade?.nome ?? ''} · próximo vencimento {new Date(`${a.proximo_vencimento}T12:00:00`).toLocaleDateString('pt-BR')}</span><span className="pill pill-ok">{a.status}</span></div>
            ))}
            </SecaoSite>
            <SecaoSite titulo="Cobranças" aberta={secaoServicosAberta === 'cobrancas'} aoAlternar={() => setSecaoServicosAberta(secaoServicosAberta === 'cobrancas' ? null : 'cobrancas')}>
            {(mensalidades?.cobrancas ?? []).map((c) => (
              <div className="linha" key={c.id}>
                <span>{c.assinaturas_mensalidade?.clientes?.nome ?? 'Cliente'} — {c.competencia} · R$ {Number(c.valor).toFixed(2).replace('.', ',')} · vence {new Date(`${c.vencimento}T12:00:00`).toLocaleDateString('pt-BR')}</span>
                {c.status === 'pago' ? <span className="pill pill-ok">Pago</span> : <button className="btn btn-secundario" onClick={() => acao(async () => { await api(`/api/admin/${slug}/mensalidades/cobrancas/${c.id}/pago`, { method: 'PUT' }, token); setMensalidades(await api(`/api/admin/${slug}/mensalidades`, {}, token)); }, 'Mensalidade marcada como paga.')}>Marcar pago</button>}
              </div>
            ))}
            </SecaoSite>
          </div>
          )}
          {subAbaServicos === 'vales' && (
          <div className="card">
            <h2>Vale-presente</h2>
            <p className="muted">Crie o vale, passe o código para quem comprou e, na hora de pagar, feche a comanda com a forma "Vale-presente" informando o código. O saldo que sobrar continua valendo.</p>
            {vales.map((v) => (
              <div className="linha" key={v.id}><span><strong>{v.codigo}</strong>{v.presenteado_nome ? ` — para ${v.presenteado_nome}` : ''} · saldo R$ {Number(v.saldo).toFixed(2).replace('.', ',')} de R$ {Number(v.valor).toFixed(2).replace('.', ',')}</span><span className={v.status === 'ativo' ? 'pill pill-ok' : 'muted'}>{v.status}</span></div>
            ))}
            <div className="grade-campos grade-2">
              <div><label>Valor do vale (R$)</label><input type="number" step="0.01" min={1} value={formVale.valor} onChange={(e) => setFormVale({ ...formVale, valor: e.target.value })} /></div>
              <div><label>Para quem (opcional)</label><input value={formVale.presenteado_nome} onChange={(e) => setFormVale({ ...formVale, presenteado_nome: e.target.value })} /></div>
            </div>
            <button className="btn" style={{ marginTop: 12 }} onClick={() => acao(async () => { const v = await api<{ codigo: string }>(`/api/admin/${slug}/vales`, { method: 'POST', body: JSON.stringify({ valor: Number(formVale.valor), presenteado_nome: formVale.presenteado_nome || undefined }) }, token); setFormVale({ valor: '', presenteado_nome: '' }); setVales(await api(`/api/admin/${slug}/vales`, {}, token)); void v; }, 'Vale criado! Passe o código para a cliente.')}>Criar vale</button>
          </div>
          )}
          {subAbaServicos === 'pacotes' && (
          <div className="card">
            <h2>Pacotes de serviços</h2>
            <p className="muted">Venda pacotes (ex.: 10 sessões de massagem): a receita entra na venda e cada atendimento abate 1 sessão do saldo da cliente. Venda pela Ficha da cliente, na Agenda.</p>
            {pacotes.length === 0 && <p className="muted">Nenhum pacote criado.</p>}
            {pacotes.map((p) => (
              <div className="linha" key={p.id}>
                <div>
                  <strong>{p.nome}</strong>
                  <div className="muted">{p.servicos?.nome ?? ''} · {p.sessoes_total} sessões · R$ {Number(p.preco).toFixed(2).replace('.', ',')}{p.validade_dias ? ` · validade ${p.validade_dias} dias` : ''} · {p.pacotes_clientes?.[0]?.count ?? 0} vendidos</div>
                </div>
                <button className="btn btn-secundario" onClick={() => acao(async () => { await api(`/api/admin/${slug}/pacotes/${p.id}`, { method: 'PUT', body: JSON.stringify({ ativo: !p.ativo }) }, token); setPacotes(await api(`/api/admin/${slug}/pacotes`, {}, token)); }, p.ativo ? 'Pacote desativado.' : 'Pacote ativado.')}>{p.ativo ? 'Desativar' : 'Ativar'}</button>
              </div>
            ))}
            <SecaoSite titulo="Novo pacote" aberta={secaoServicosAberta === 'novo-pacote'} aoAlternar={() => setSecaoServicosAberta(secaoServicosAberta === 'novo-pacote' ? null : 'novo-pacote')}>
            <div className="grade-campos grade-2">
              <div><label>Nome</label><input value={formPacote.nome} onChange={(e) => setFormPacote({ ...formPacote, nome: e.target.value })} placeholder="Ex.: Pacote Massagem 10x" /></div>
              <div><label>Serviço</label>
                <select value={formPacote.servico_id} onChange={(e) => setFormPacote({ ...formPacote, servico_id: e.target.value })}>
                  <option value="">Selecione</option>
                  {servicos.map((sv) => <option key={sv.id} value={sv.id}>{sv.nome}</option>)}
                </select>
              </div>
              <div><label>Sessões</label><input type="number" min={2} max={100} value={formPacote.sessoes_total} onChange={(e) => setFormPacote({ ...formPacote, sessoes_total: e.target.value })} /></div>
              <div><label>Preço do pacote (R$)</label><input type="number" step="0.01" min={1} value={formPacote.preco} onChange={(e) => setFormPacote({ ...formPacote, preco: e.target.value })} placeholder="Ex.: 450,00" /></div>
              <div><label>Validade em dias (opcional)</label><input type="number" min={1} value={formPacote.validade_dias} onChange={(e) => setFormPacote({ ...formPacote, validade_dias: e.target.value })} placeholder="Sem validade" /></div>
            </div>
            <button className="btn" style={{ marginTop: 12 }} onClick={() => acao(async () => { await api(`/api/admin/${slug}/pacotes`, { method: 'POST', body: JSON.stringify({ nome: formPacote.nome, servico_id: formPacote.servico_id, sessoes_total: Number(formPacote.sessoes_total), preco: Number(formPacote.preco), validade_dias: formPacote.validade_dias ? Number(formPacote.validade_dias) : null }) }, token); setFormPacote({ nome: '', servico_id: '', sessoes_total: '10', preco: '', validade_dias: '' }); setPacotes(await api(`/api/admin/${slug}/pacotes`, {}, token)); }, 'Pacote criado.')}>Criar pacote</button>
            </SecaoSite>
          </div>
          )}
          {subAbaServicos === 'consulta' && (
          <div className="card">
            <h2>Serviços</h2>
            {profissionais.length > 1 && (
              <>
                <label>Profissional</label>
                <select value={filtroProfissionalServico} onChange={(e) => setFiltroProfissionalServico(e.target.value)}>
                  <option value="">Todas as profissionais</option>
                  {profissionais.map((p) => <option key={p.id} value={p.id}>{p.nome}</option>)}
                </select>
              </>
            )}
            {servicosFiltrados.length === 0 && <p className="muted">Nenhum serviço encontrado.</p>}
            {servicosFiltrados.map((s) => (
              <div className="linha" key={s.id}>
                <div>
                  <strong>{s.nome}</strong>
                  {s.ativo === false && <div className="muted">inativo</div>}
                  {(s.profissional_servicos ?? [])
                    .filter((v) => !filtroEfetivoServico || v.profissional_id === filtroEfetivoServico)
                    .map((v) => {
                      const prof = profissionais.find((p) => p.id === v.profissional_id);
                      if (!prof) return null;
                      return (
                        <div className="muted" key={v.profissional_id}>
                          {prof.nome} · {formatarPreco(v.preco ?? s.preco)} · {v.duracao_minutos ?? s.duracao_minutos} min
                        </div>
                      );
                    })}
                  {(s.profissional_servicos ?? []).length === 0 && <div className="muted">Nenhum profissional vinculado</div>}
                  {(s.servico_produtos ?? []).length > 0 && (
                    <div className="muted">
                      Produtos: {(s.servico_produtos ?? []).map((sp) => {
                        const prod = produtos.find((x) => x.id === sp.produto_id);
                        return prod ? `${prod.nome} ×${sp.quantidade} (${formatarPreco(prod.custo * sp.quantidade)})` : '';
                      }).filter(Boolean).join(' · ')}
                    </div>
                  )}
                </div>
                {master && (
                  <div className="acoes">
                    <button
                      className="btn btn-secundario"
                      onClick={() => {
                        const profs: Record<string, { preco: string; duracao_minutos: string }> = {};
                        for (const v of s.profissional_servicos ?? []) {
                          profs[v.profissional_id] = { preco: String(v.preco ?? s.preco), duracao_minutos: String(v.duracao_minutos ?? s.duracao_minutos) };
                        }
                        const prods: Record<string, string> = {};
                        for (const sp of s.servico_produtos ?? []) prods[sp.produto_id] = String(sp.quantidade);
                        setFormServ({ nome: s.nome, descricao: s.descricao ?? '', preco: String(s.preco), duracao_minutos: String(s.duracao_minutos), vagas: String((s as { vagas?: number }).vagas ?? 1), aulaRegular: Boolean((s as { aula_regular?: boolean }).aula_regular), profissionais: profs, produtos: prods, adicionarProduto: Object.keys(prods).length > 0 });
                        setEditandoServico(s.id);
                      }}
                    >
                      Editar
                    </button>
                    <button className="btn btn-perigo" onClick={() => acao(async () => { await api(`/api/admin/${slug}/servicos/${s.id}`, { method: 'DELETE' }, token); }, 'Serviço excluído.')}>Excluir</button>
                  </div>
                )}
              </div>
            ))}
          </div>
          )}
          {subAbaServicos === 'cadastro' && master && (
          <div className="card">
            <h2>Cadastrar serviço</h2>
            <form onSubmit={(e) => { e.preventDefault(); void acao(salvarServico, 'Serviço cadastrado.'); }}>
              {camposServico}
              <div style={{ marginTop: 12 }}><button className="btn" type="submit">Cadastrar serviço</button></div>
            </form>
          </div>
          )}
          {editandoServico && (
            <div className="modal-fundo" onClick={() => setEditandoServico(null)}>
              <div className="modal" style={{ maxWidth: 640, maxHeight: '90vh', overflowY: 'auto' }} onClick={(e) => e.stopPropagation()}>
                <h2>Editar serviço</h2>
                <form onSubmit={(e) => { e.preventDefault(); void acao(salvarServico, 'Serviço atualizado.'); }}>
                  {camposServico}
                  <div style={{ marginTop: 12 }} className="acoes">
                    <button className="btn" type="submit">Salvar alterações</button>
                    <button className="btn btn-secundario" type="button" onClick={() => setEditandoServico(null)}>Cancelar</button>
                  </div>
                </form>
              </div>
            </div>
          )}
        </>
        );
      })()}

      {aba === 'produtos' && (
        <div className="card produtos-subabas">
          <h2>Produtos</h2>
          <p className="muted">Cadastre os produtos, controle o estoque e marque quais aparecem para venda no link de agendamento. As formas de pagamento ficam na aba Financeiro.</p>
          <div className="subabas-conteudo" style={{ marginBottom: 12 }}>
            <button className={`btn ${secaoProdutosAberta === 'cadastro' ? '' : 'btn-secundario'}`} onClick={() => setSecaoProdutosAberta('cadastro')}>Cadastrar</button>
            <button className={`btn ${secaoProdutosAberta === 'estoque' ? '' : 'btn-secundario'}`} onClick={() => setSecaoProdutosAberta('estoque')}>Estoque e preços</button>
            <button className={`btn ${secaoProdutosAberta === 'reservas' ? '' : 'btn-secundario'}`} onClick={() => setSecaoProdutosAberta('reservas')}>Reservas</button>
            <button className={`btn ${secaoProdutosAberta === 'balcao' ? '' : 'btn-secundario'}`} onClick={() => setSecaoProdutosAberta('balcao')}>Vendas no balcão</button>
          </div>
          <SecaoSite titulo="Cadastrar produto" aberta={secaoProdutosAberta === 'cadastro'} aoAlternar={() => setSecaoProdutosAberta(secaoProdutosAberta === 'cadastro' ? null : 'cadastro')}>
          <label>Nome do produto</label>
          <input value={novoProduto.nome} onChange={(e) => setNovoProduto({ ...novoProduto, nome: e.target.value })} placeholder="Ex.: Shampoo 300ml" />
          <label>Custo (R$)</label>
          <input type="number" step="0.01" min={0} value={novoProduto.custo} onChange={(e) => setNovoProduto({ ...novoProduto, custo: e.target.value })} placeholder="0,00" />
          <label>Preço de venda (R$)</label>
          <input type="number" step="0.01" min={0} value={novoProduto.preco_venda} onChange={(e) => setNovoProduto({ ...novoProduto, preco_venda: e.target.value })} placeholder="0,00" />
          <div className="acoes">
            <button className="btn" disabled={!novoProduto.nome.trim()} onClick={() => acao(async () => { await api(`/api/admin/${slug}/produtos`, { method: 'POST', body: JSON.stringify({ nome: novoProduto.nome.trim(), custo: Number(novoProduto.custo.replace(',', '.')) || 0, preco_venda: novoProduto.preco_venda ? Number(novoProduto.preco_venda.replace(',', '.')) : null }) }, token); setNovoProduto({ nome: '', custo: '', preco_venda: '' }); setProdutos(await api<Produto[]>(`/api/admin/${slug}/produtos`, {}, token)); }, 'Produto cadastrado.')}>Cadastrar produto</button>
          </div>
          </SecaoSite>
          <SecaoSite titulo="Estoque e preços" aberta={secaoProdutosAberta === 'estoque'} aoAlternar={() => setSecaoProdutosAberta(secaoProdutosAberta === 'estoque' ? null : 'estoque')}>
          <div className="card">
            <h2>Estoque de produtos</h2>
            <p className="muted">Informe a quantidade em estoque de cada produto. Ao concluir um atendimento, o sistema abate automaticamente a quantidade usada no serviço. Produto sem quantidade não é controlado.</p>
            {produtos.length === 0 && <p className="muted">Nenhum produto cadastrado. Cadastre produtos dentro de um serviço (Adicionar produto).</p>}
            {produtos.map((prod) => {
              const baixo = prod.estoque_qtd !== null && prod.estoque_qtd !== undefined && Number(prod.estoque_qtd) <= Number(prod.estoque_minimo ?? 0);
              return (
              <div className="linha" key={prod.id}>
                <div>
                  <strong>{prod.nome}</strong>
                  <div className="muted">Custo R$ {Number(prod.custo).toFixed(2).replace('.', ',')}{prod.preco_venda !== null && prod.preco_venda !== undefined ? ` · venda R$ ${Number(prod.preco_venda).toFixed(2).replace('.', ',')}` : ''}{prod.estoque_qtd === null || prod.estoque_qtd === undefined ? ' · sem controle de estoque' : ` · ${prod.estoque_qtd} em estoque`}</div>
                  {baixo && <span className="pill" style={{ background: '#b91c1c', color: '#fff' }}>Estoque baixo</span>}
                  <label className="check-linha">
                    <input type="checkbox" checked={Boolean(prod.disponivel_venda)} onChange={(e) => acao(async () => { await api(`/api/admin/${slug}/produtos/${prod.id}`, { method: 'PUT', body: JSON.stringify({ disponivel_venda: e.target.checked }) }, token); setProdutos(await api<Produto[]>(`/api/admin/${slug}/produtos`, {}, token)); }, e.target.checked ? 'Produto disponível para venda no link.' : 'Produto retirado da venda no link.')} />
                    Vender no link de agendamento
                  </label>
                  <div className="acoes">
                    <input type="number" step="0.01" min={0} style={{ width: 110 }} placeholder="Preço de venda" defaultValue={prod.preco_venda ?? ''} id={`estoque-preco-${prod.id}`} />
                    <button className="btn btn-secundario" onClick={() => acao(async () => { const preco = (document.getElementById(`estoque-preco-${prod.id}`) as HTMLInputElement).value; await api(`/api/admin/${slug}/produtos/${prod.id}`, { method: 'PUT', body: JSON.stringify({ preco_venda: preco === '' ? null : Number(preco) }) }, token); setProdutos(await api<Produto[]>(`/api/admin/${slug}/produtos`, {}, token)); }, 'Preço de venda salvo.')}>Salvar preço</button>
                  </div>
                </div>
                <div className="acoes">
                  <label className="linha-switch" title="Ativo: o produto aparece para a cliente reservar no link de agendamento">
                    <input type="checkbox" checked={!!prod.disponivel_venda} onChange={(e) => acao(async () => { await api(`/api/admin/${slug}/produtos/${prod.id}`, { method: 'PUT', body: JSON.stringify({ disponivel_venda: e.target.checked }) }, token); setProdutos(await api<Produto[]>(`/api/admin/${slug}/produtos`, {}, token)); }, e.target.checked ? 'Produto ativado: já aparece para venda no link.' : 'Produto desativado do link.')} />
                    <span>Vender no link</span>
                  </label>
                  <input type="number" step="0.01" min={0} style={{ width: 90 }} placeholder="Qtd" defaultValue={prod.estoque_qtd ?? ''} id={`estoque-qtd-${prod.id}`} />
                  <input type="number" step="0.01" min={0} style={{ width: 90 }} placeholder="Mínimo" defaultValue={prod.estoque_minimo ?? 0} id={`estoque-min-${prod.id}`} />
                  <button className="btn btn-secundario" onClick={() => acao(async () => { const qtd = (document.getElementById(`estoque-qtd-${prod.id}`) as HTMLInputElement).value; const min = (document.getElementById(`estoque-min-${prod.id}`) as HTMLInputElement).value; await api(`/api/admin/${slug}/produtos/${prod.id}`, { method: 'PUT', body: JSON.stringify({ estoque_qtd: qtd === '' ? null : Number(qtd), estoque_minimo: Number(min) || 0 }) }, token); setProdutos(await api(`/api/admin/${slug}/produtos`, {}, token)); }, 'Estoque atualizado.')}>Salvar</button>
                </div>
              </div>
              );
            })}
          </div>
                    </SecaoSite>
          
          <SecaoSite titulo="Reservas de produtos" aberta={secaoProdutosAberta === 'reservas'} aoAlternar={() => setSecaoProdutosAberta(secaoProdutosAberta === 'reservas' ? null : 'reservas')}>
          {!reservasProdutos && <p className="muted">Carregando…</p>}
          {reservasProdutos && reservasProdutos.reservas.length === 0 && <p className="muted">Nenhuma reserva ainda. Quando uma cliente reservar um produto pelo link, aparece aqui.</p>}
          {reservasProdutos?.reservas.map((r) => (
            <div className="linha" key={r.id}>
              <div>
                <strong>{r.cliente_nome}</strong> ({r.cliente_telefone}) · R$ {Number(r.total).toFixed(2).replace('.', ',')}
                <div className="muted">
                  {(r.produto_reserva_itens ?? []).map((i) => `${i.quantidade}× ${i.nome}`).join(', ')} · {r.forma_pagamento === 'pix' ? 'Pix' : r.forma_pagamento === 'cartao' ? 'Cartão na retirada' : r.forma_pagamento === 'crediario' ? 'Crediário' : 'Dinheiro na retirada'}
                  {r.agendamentos ? ` · junto do agendamento de ${formatarDataHora(r.agendamentos.data_hora_inicio)}` : ' · só produto'}
                  {r.entrega_tipo === 'entrega' ? ` · Entrega: ${r.endereco ?? ''}${Number(r.taxa_entrega ?? 0) > 0 ? ` (taxa R$ ${Number(r.taxa_entrega).toFixed(2).replace('.', ',')})` : ' (frete grátis)'}` : ' · Retirada na loja'}
                </div>
                <span className={`selo-status ${r.status === 'pago' || r.status === 'entregue' ? 'selo-ok' : r.status === 'cancelado' ? 'selo-erro' : 'selo-teste'}`}>{r.status === 'reservado' ? 'Aguardando confirmação' : r.status === 'pago' ? 'Compra confirmada · pago' : r.status === 'entregue' ? 'Entregue' : 'Cancelado'}</span>
              </div>
              {r.status !== 'cancelado' && (
                <div className="acoes">
                  {r.status === 'reservado' && <button className="btn" onClick={() => acao(async () => { await api(`/api/admin/${slug}/produto-reservas/${r.id}`, { method: 'PUT', body: JSON.stringify({ status: 'confirmado' }) }, token); setReservasProdutos(await api(`/api/admin/${slug}/produto-reservas`, {}, token)); }, r.forma_pagamento === 'crediario' ? 'Compra confirmada! A entrada entrou no financeiro e as parcelas estão na aba Financeiro → Produtos parcelados.' : 'Compra confirmada e lançada no financeiro.')}>Confirmar compra</button>}
                  {r.status === 'pago' && <button className="btn btn-secundario" onClick={() => acao(async () => { await api(`/api/admin/${slug}/produto-reservas/${r.id}`, { method: 'PUT', body: JSON.stringify({ status: 'entregue' }) }, token); setReservasProdutos(await api(`/api/admin/${slug}/produto-reservas`, {}, token)); }, 'Produto entregue.')}>Entregue</button>}
                  <button className="btn btn-perigo" onClick={() => acao(async () => { await api(`/api/admin/${slug}/produto-reservas/${r.id}`, { method: 'PUT', body: JSON.stringify({ status: 'cancelado' }) }, token); setReservasProdutos(await api(`/api/admin/${slug}/produto-reservas`, {}, token)); }, 'Reserva cancelada e estoque devolvido.')}>Cancelar</button>
                </div>
              )}
            </div>
          ))}
          </SecaoSite>
          {reservasProdutos && reservasProdutos.balcao.length > 0 && (
            <>
              <SecaoSite titulo="Vendas no balcão (só produto)" aberta={secaoProdutosAberta === 'balcao'} aoAlternar={() => setSecaoProdutosAberta(secaoProdutosAberta === 'balcao' ? null : 'balcao')}>
              {reservasProdutos.balcao.map((c) => (
                <div className="linha" key={c.id}>
                  <div>
                    <strong>{c.cliente_nome || 'Venda no balcão'}</strong> · R$ {Number(c.total).toFixed(2).replace('.', ',')}
                    <div className="muted">{(c.comanda_itens ?? []).filter((i) => i.produto_id).map((i) => `${i.quantidade}× ${i.descricao}`).join(', ')}{c.fechado_em ? ` · ${formatarDataHora(c.fechado_em)}` : ''}</div>
                  </div>
                  <span className="selo-status selo-ok">Pago</span>
                </div>
              ))}
              </SecaoSite>
            </>
          )}
        </div>
      )}

      {aba === 'financeiro' && (
        <div className="card">
          <h2>Financeiro (só serviços concluídos)</h2>
          {ehTurmas && (
            <SecaoSite titulo="Mensalidades do mês" aberta={secaoFinanceiroAberta === 'mensalidades'} aoAlternar={() => setSecaoFinanceiroAberta(secaoFinanceiroAberta === 'mensalidades' ? null : 'mensalidades')}>
              <FinanceiroMensalTurmas slug={slug ?? ''} token={token ?? ''} />
            </SecaoSite>
          )}
          <SecaoSite titulo="Formas de pagamento aceitas" aberta={secaoFinanceiroAberta === 'formas'} aoAlternar={() => setSecaoFinanceiroAberta(secaoFinanceiroAberta === 'formas' ? null : 'formas')}>
          <label className="check-linha"><input type="checkbox" checked={formasVenda.pix} onChange={(e) => setFormasVenda({ ...formasVenda, pix: e.target.checked })} /> Pix (a cliente recebe o código para pagar)</label>
          <label className="check-linha"><input type="checkbox" checked={formasVenda.cartao} onChange={(e) => setFormasVenda({ ...formasVenda, cartao: e.target.checked })} /> Cartão na retirada</label>
          <label className="check-linha"><input type="checkbox" checked={formasVenda.dinheiro} onChange={(e) => setFormasVenda({ ...formasVenda, dinheiro: e.target.checked })} /> Dinheiro na retirada</label>
          <label className="check-linha"><input type="checkbox" checked={formasVenda.crediario} onChange={(e) => setFormasVenda({ ...formasVenda, crediario: e.target.checked })} /> Crediário (parcelado direto com você, sem cartão)</label>
          {formasVenda.crediario && (
            <>
              <label>Máximo de parcelas no crediário</label>
              <input type="number" min={1} max={24} value={formasVenda.max_parcelas} onChange={(e) => setFormasVenda({ ...formasVenda, max_parcelas: Number(e.target.value) || 1 })} />
              <p className="muted">A cliente escolhe as parcelas e a entrada (opcional). Um dia antes de cada vencimento, o sistema manda o Pix da parcela no WhatsApp dela.</p>
            </>
          )}
          <div className="acoes">
            <button className="btn" onClick={() => acao(async () => { await api(`/api/admin/${slug}/venda-config`, { method: 'PUT', body: JSON.stringify(formasVenda) }, token); }, 'Formas de pagamento salvas.')}>Salvar formas de pagamento</button>
          </div>
          </SecaoSite>

          <label>De</label><input type="date" value={de} onChange={(e) => setDe(e.target.value)} />
          <label>Até</label><input type="date" value={ate} onChange={(e) => setAte(e.target.value)} />
          <button className="btn" onClick={() => acao(async () => { setFinanceiro(await api<Financeiro>(`/api/admin/${slug}/financeiro?de=${de}&ate=${ate}`, {}, token)); }, 'Financeiro carregado.')}>Consultar</button>
          {financeiro && (
            <div style={{ marginTop: 16 }}>
              <p>Serviços concluídos: <strong>{financeiro.total.servicos_concluidos}</strong></p>
              <p>Receita: <strong>{formatarPreco(financeiro.total.receita)}</strong> · Custo de produtos: {formatarPreco(financeiro.total.custo_produtos)} · Comissão: {formatarPreco(financeiro.total.comissao)}</p>
              <p>WhatsApp (Meta): <strong>{formatarPreco(financeiro.total.custo_whatsapp ?? 0)}</strong> <span className="muted">(mensagens entregues no período; já descontado do lucro e repassado na mensalidade)</span></p>
              {(financeiro.total.custo_taxa_cartao ?? 0) > 0 && <p>Taxa de cartão: <strong>{formatarPreco(financeiro.total.custo_taxa_cartao ?? 0)}</strong> <span className="muted">({String(financeiro.total.taxa_cartao_pct ?? 0).replace('.', ',')}% sobre {formatarPreco(financeiro.total.receita_cartao ?? 0)} recebidos no cartão; já descontado do lucro)</span></p>}
              <p>Despesas pagas: <strong>{formatarPreco(financeiro.total.despesas ?? 0)}</strong> <span className="muted">(contas lançadas abaixo; já descontadas do lucro)</span></p>
              <p>Lucro: <strong>{formatarPreco(financeiro.total.lucro)}</strong></p>
              <div className="tabela-rolavel"><table>
                <thead><tr><th>Dia</th><th>Serviços</th><th>Receita</th><th>Lucro</th></tr></thead>
                <tbody>
                  {financeiro.por_dia.map((d) => (
                    <tr key={d.dia}><td>{d.dia}</td><td>{d.servicos}</td><td>{formatarPreco(d.receita)}</td><td>{formatarPreco(d.lucro)}</td></tr>
                  ))}
                </tbody>
              </table></div>
            </div>
          )}
          <SecaoSite titulo="Horários de pico" aberta={secaoFinanceiroAberta === 'pico'} aoAlternar={() => setSecaoFinanceiroAberta(secaoFinanceiroAberta === 'pico' ? null : 'pico')}>
          <p className="muted">Os horários que mais enchem nos últimos 90 dias — use para montar promoções nos horários vazios.</p>
          <div className="acoes">
            <button className="btn btn-secundario" onClick={() => acao(async () => { const r = await api<{ ranking: Array<{ dia_semana: string; hora: string; total: number }> }>(`/api/admin/${slug}/financeiro/horarios-pico`, {}, token); setHorariosPico(r.ranking); }, 'Horários de pico carregados.')}>Ver horários de pico</button>
          </div>
          {horariosPico && horariosPico.map((h, i) => (
            <div className="linha" key={`${h.dia_semana}-${h.hora}`}><span>{i + 1}. {h.dia_semana} às {h.hora}</span><span>{h.total} agendamentos</span></div>
          ))}
          </SecaoSite>
          <h3 style={{ marginTop: 24 }}>Vendas do dia</h3>
          <div className="acoes">
            <button className="btn btn-secundario" onClick={() => acao(async () => { const hoje = new Date(Date.now() - 3 * 60 * 60_000).toISOString().slice(0, 10); setCaixaDia(await api(`/api/admin/${slug}/financeiro/caixa?data=${hoje}`, {}, token)); }, 'Caixa carregado.')}>Ver caixa de hoje</button>
          </div>
          {caixaDia && (
            <div>
              {caixaDia.vendas_dia && (
                <div>
                  <p style={{ fontSize: 20 }}><strong>Total geral de hoje: R$ {Number(caixaDia.vendas_dia.total).toFixed(2).replace('.', ',')}</strong></p>
                  <p className="muted">Serviços: R$ {Number(caixaDia.vendas_dia.servicos).toFixed(2).replace('.', ',')} · Produtos: R$ {Number(caixaDia.vendas_dia.produtos).toFixed(2).replace('.', ',')}</p>
                  <div className="linha"><span>Serviços nas comandas</span><span>R$ {Number(caixaDia.vendas_dia.detalhes.comandas_servicos).toFixed(2).replace('.', ',')}</span></div>
                  <div className="linha"><span>Agendamentos pagos (sem comanda)</span><span>R$ {Number(caixaDia.vendas_dia.detalhes.agendamentos_pagos).toFixed(2).replace('.', ',')}</span></div>
                  <div className="linha"><span>Produtos nas comandas (balcão)</span><span>R$ {Number(caixaDia.vendas_dia.detalhes.comandas_produtos).toFixed(2).replace('.', ',')}</span></div>
                  <div className="linha"><span>Produtos pelo link</span><span>R$ {Number(caixaDia.vendas_dia.detalhes.produtos_link).toFixed(2).replace('.', ',')}</span></div>
                  <div className="linha"><span>Crediário recebido hoje</span><span>R$ {Number(caixaDia.vendas_dia.detalhes.crediario).toFixed(2).replace('.', ',')}</span></div>
                </div>
              )}
              <h4 style={{ marginTop: 16 }}>Caixa do dia (comandas)</h4>
              <p><strong>Total em comandas: R$ {Number(caixaDia.total).toFixed(2).replace('.', ',')}</strong> ({caixaDia.comandas.length} comandas)</p>
              <p className="muted">Serviços: R$ {Number(caixaDia.total_servicos ?? 0).toFixed(2).replace('.', ',')} · Produtos: R$ {Number(caixaDia.total_produtos ?? 0).toFixed(2).replace('.', ',')}</p>
              {Object.entries(caixaDia.por_forma).map(([forma, valor]) => (
                <div className="linha" key={forma}><span>{forma === 'pix' ? 'Pix' : forma === 'cartao' ? 'Cartão' : forma === 'dinheiro' ? 'Dinheiro' : forma}</span><span>R$ {Number(valor).toFixed(2).replace('.', ',')}</span></div>
              ))}
              {caixaDia.comandas.map((c) => (
                <div className="linha" key={c.id}><span>{c.cliente_nome ?? 'Cliente'} · {c.forma_pagamento ?? ''}</span><span>R$ {Number(c.total).toFixed(2).replace('.', ',')}</span></div>
              ))}
            </div>
          )}
          <SecaoSite titulo="Produtos parcelados (crediário)" aberta={secaoFinanceiroAberta === 'crediario'} aoAlternar={() => setSecaoFinanceiroAberta(secaoFinanceiroAberta === 'crediario' ? null : 'crediario')}>
          <p className="muted">Vendas no crediário: a entrada entra no financeiro no dia da compra; cada parcela entra quando é paga. Um dia antes do vencimento, a cliente recebe o Pix da parcela no WhatsApp.</p>
          {vendasCrediario === null && <p className="muted">Carregando…</p>}
          {vendasCrediario !== null && vendasCrediario.length === 0 && <p className="muted">Nenhuma venda no crediário ainda. Ative o crediário na aba Produtos.</p>}
          {vendasCrediario?.map((venda) => {
            const parcelas = [...(venda.produto_parcelas ?? [])].sort((a, b) => a.numero - b.numero);
            const pagas = parcelas.filter((p) => p.status === 'pago').length;
            const totalParcelas = parcelas.filter((p) => p.numero > 0).length;
            const entrada = parcelas.find((p) => p.numero === 0);
            return (
              <div className="card" key={venda.id} style={{ marginTop: 12 }}>
                <strong>{venda.cliente_nome}</strong> ({venda.cliente_telefone}) · {formatarPreco(venda.total)}
                <div className="muted">{(venda.produto_reserva_itens ?? []).map((i) => `${i.quantidade}× ${i.nome}`).join(', ')}{entrada ? ` · entrada ${formatarPreco(entrada.valor)} (${entrada.status === 'pago' ? 'paga' : 'pendente'})` : ' · sem entrada'} · {pagas - (entrada?.status === 'pago' ? 1 : 0)}/{totalParcelas} parcelas pagas</div>
                {parcelas.some((p) => p.status === 'pendente') && (
                  <div className="acoes" style={{ marginTop: 8 }}>
                    <button className="btn btn-secundario" onClick={() => acao(async () => { await abrirPixIntegral(venda); }, 'QR Code do valor integral gerado.')}>Pagar valor integral</button>
                    <span className="muted">Falta {formatarPreco(parcelas.filter((p) => p.status === 'pendente').reduce((soma, p) => soma + Number(p.valor), 0))}</span>
                  </div>
                )}
                {parcelas.map((p) => (
                  <div className="linha" key={p.id}>
                    <span>{p.numero === 0 ? 'Entrada' : `Parcela ${p.numero}/${totalParcelas}`} · {formatarPreco(p.valor)} · {p.status === 'pago' ? 'paga' : p.status === 'cancelado' ? 'cancelada' : 'pendente'}</span>
                    <span className="acoes">
                      <input type="date" defaultValue={p.vencimento} id={`parcela-venc-${p.id}`} disabled={p.status !== 'pendente'} />
                      {p.status === 'pendente' && <button className="btn btn-secundario" onClick={() => acao(async () => { const venc = (document.getElementById(`parcela-venc-${p.id}`) as HTMLInputElement).value; await api(`/api/admin/${slug}/produto-parcelas/${p.id}`, { method: 'PUT', body: JSON.stringify({ vencimento: venc }) }, token); const r = await api<{ vendas: typeof vendasCrediario }>(`/api/admin/${slug}/produto-parcelas`, {}, token); setVendasCrediario(r.vendas ?? []); }, 'Vencimento atualizado.')}>Salvar vencimento</button>}
                      {p.status === 'pendente' && <button className="btn" onClick={() => acao(async () => { await api(`/api/admin/${slug}/produto-parcelas/${p.id}`, { method: 'PUT', body: JSON.stringify({ status: 'pago' }) }, token); const r = await api<{ vendas: typeof vendasCrediario }>(`/api/admin/${slug}/produto-parcelas`, {}, token); setVendasCrediario(r.vendas ?? []); }, 'Parcela marcada como paga e lançada no financeiro.')}>Marcar pago</button>}
                      {p.status === 'pendente' && <button className="btn btn-secundario" onClick={() => acao(async () => { await abrirPixParcela(venda, p, totalParcelas); }, 'QR Code gerado.')}>QR Code</button>}
                      {p.status === 'pendente' && <button className="btn btn-secundario" onClick={() => acao(async () => { await api(`/api/admin/${slug}/produto-parcelas/${p.id}/enviar-whatsapp`, { method: 'POST' }, token); }, 'Pix enviado no WhatsApp da cliente.')}>Enviar no WhatsApp</button>}
                    </span>
                  </div>
                ))}
              </div>
            );
          })}
          {pixCrediario && (
            <div className="modal-fundo" onClick={() => setPixCrediario(null)}>
              <div className="modal" onClick={(e) => e.stopPropagation()}>
                <h3>{pixCrediario.titulo}</h3>
                <p><strong>{formatarPreco(pixCrediario.valor)}</strong></p>
                {pixCrediario.qr_code_url && <img className="qr" src={pixCrediario.qr_code_url} alt="QR Code Pix" />}
                <p className="muted">Pix copia e cola:</p>
                <p style={{ wordBreak: 'break-all', fontSize: 13 }}>{pixCrediario.copia_cola}</p>
                <div className="acoes">
                  <button className="btn btn-secundario" onClick={() => acao(async () => { await navigator.clipboard.writeText(pixCrediario.copia_cola); }, 'Pix copia e cola copiado.')}>Copiar Pix</button>
                  <button className="btn btn-secundario" onClick={() => acao(async () => { await api(`/api/admin/${slug}/${pixCrediario.integral ? `produto-reservas/${pixCrediario.reservaId}/enviar-whatsapp-integral` : `produto-parcelas/${pixCrediario.parcelaId}/enviar-whatsapp`}`, { method: 'POST' }, token); }, 'Pix enviado no WhatsApp da cliente.')}>Enviar no WhatsApp</button>
                  {pixCrediario.integral ? (
                    <button className="btn" onClick={() => acao(async () => { await api(`/api/admin/${slug}/produto-reservas/${pixCrediario.reservaId}/pagar-integral`, { method: 'POST' }, token); setPixCrediario(null); await recarregarCrediario(); }, 'Venda quitada e lançada no financeiro.')}>Marcar pago integral</button>
                  ) : (
                    <button className="btn" onClick={() => acao(async () => { await api(`/api/admin/${slug}/produto-parcelas/${pixCrediario.parcelaId}`, { method: 'PUT', body: JSON.stringify({ status: 'pago' }) }, token); setPixCrediario(null); await recarregarCrediario(); }, 'Parcela marcada como paga e lançada no financeiro.')}>Marcar pago</button>
                  )}
                  <button className="btn btn-secundario" onClick={() => setPixCrediario(null)}>Fechar</button>
                </div>
              </div>
            </div>
          )}
          </SecaoSite>
          <SecaoSite titulo="Indicadores do mês" aberta={secaoFinanceiroAberta === 'indicadores'} aoAlternar={() => setSecaoFinanceiroAberta(secaoFinanceiroAberta === 'indicadores' ? null : 'indicadores')}>
          <p className="muted">O que mais vende, os dias de mais movimento, quem mais fatura e quem mais gasta — do mês escolhido acima.</p>
          <div className="acoes">
            <button className="btn btn-secundario" onClick={() => acao(async () => { setIndicadores(await api(`/api/admin/${slug}/financeiro/indicadores?mes=${mesFinanceiro}`, {}, token)); }, 'Indicadores carregados.')}>Ver indicadores</button>
          </div>
          {indicadores && (
            <div>
              <div className="card" style={{ marginTop: 12 }}>
                <strong>Serviços que mais vendem</strong>
                {indicadores.servicos_top.length === 0 && <p className="muted">Nenhum atendimento concluído no mês.</p>}
                {indicadores.servicos_top.map((sv) => <div className="linha" key={sv.nome}><span>{sv.nome}</span><span>{sv.quantidade}× · {formatarPreco(sv.receita)}</span></div>)}
              </div>
              <div className="card" style={{ marginTop: 12 }}>
                <strong>Produtos que mais saem</strong>
                {indicadores.produtos_top.length === 0 && <p className="muted">Nenhum produto vendido no mês.</p>}
                {indicadores.produtos_top.map((pr) => <div className="linha" key={pr.nome}><span>{pr.nome}</span><span>{pr.quantidade}× · {formatarPreco(pr.receita)} · lucro {formatarPreco(pr.lucro)}</span></div>)}
              </div>
              <div className="card" style={{ marginTop: 12 }}>
                <strong>Dias de mais movimento</strong>
                {indicadores.dias_semana.map((d) => <div className="linha" key={d.nome}><span>{d.nome}</span><span>{d.atendimentos} atendimentos · {formatarPreco(d.receita)}</span></div>)}
              </div>
              <div className="card" style={{ marginTop: 12 }}>
                <strong>Faturamento por profissional</strong>
                {indicadores.profissionais.length === 0 && <p className="muted">Nenhum atendimento concluído no mês.</p>}
                {indicadores.profissionais.map((pf) => <div className="linha" key={pf.nome}><span>{pf.nome}</span><span>{pf.quantidade} atendimentos · {formatarPreco(pf.receita)}</span></div>)}
              </div>
              <div className="card" style={{ marginTop: 12 }}>
                <strong>Clientes que mais gastam</strong>
                {indicadores.clientes_top.length === 0 && <p className="muted">Nenhum atendimento concluído no mês.</p>}
                {indicadores.clientes_top.map((cl) => <div className="linha" key={cl.nome}><span>{cl.nome}</span><span>{cl.visitas} visitas · {formatarPreco(cl.gasto)}</span></div>)}
              </div>
              <div className="card" style={{ marginTop: 12 }}>
                <strong>Faltas e cancelamentos</strong>
                <div className="linha"><span>Faltas</span><span>{indicadores.faltas.faltas} de {indicadores.faltas.total} ({indicadores.faltas.taxa_faltas.toFixed(1).replace('.', ',')}%)</span></div>
                <div className="linha"><span>Cancelamentos</span><span>{indicadores.faltas.cancelamentos} de {indicadores.faltas.total} ({indicadores.faltas.taxa_cancelamentos.toFixed(1).replace('.', ',')}%)</span></div>
              </div>
            </div>
          )}
          </SecaoSite>
          <SecaoSite titulo="Taxa da maquininha" aberta={secaoFinanceiroAberta === 'taxa'} aoAlternar={() => setSecaoFinanceiroAberta(secaoFinanceiroAberta === 'taxa' ? null : 'taxa')}>
          <p className="muted">Informe a taxa que a maquininha cobra nas vendas no cartão (ex.: 3%). O Financeiro desconta essa taxa do lucro automaticamente. Deixe 0 se não quiser descontar.</p>
          <div className="acoes">
            <input type="number" min="0" max="30" step="0.1" placeholder="Ex.: 3" value={taxaCartao} onChange={(e) => setTaxaCartao(e.target.value)} style={{ maxWidth: 120 }} />
            <span>%</span>
            <button className="btn" onClick={() => acao(async () => { const valor = Number(taxaCartao.replace(',', '.')); if (Number.isNaN(valor) || valor < 0 || valor > 30) throw new Error('Informe uma taxa entre 0 e 30%.'); await api(`/api/admin/${slug}/taxa-cartao`, { method: 'PUT', body: JSON.stringify({ taxa_cartao_pct: valor }) }, token); await carregarDespesasEDemonstrativo(mesFinanceiro); }, 'Taxa salva. O lucro já considera a taxa da maquininha.')}>Salvar taxa</button>
            {demonstrativo && <span className="muted">Atual: {String(demonstrativo.taxa_cartao_pct ?? 0).replace('.', ',')}%</span>}
          </div>
          </SecaoSite>
          <SecaoSite titulo="Despesas e contas a pagar" aberta={secaoFinanceiroAberta === 'despesas'} aoAlternar={() => setSecaoFinanceiroAberta(secaoFinanceiroAberta === 'despesas' ? null : 'despesas')}>
          <p className="muted">Aluguel, luz, fornecedor… lance aqui e marque quando pagar. As despesas pagas entram no lucro e no demonstrativo do mês. Marque "repete todo mês" para o sistema criar a conta automaticamente nos próximos meses.</p>
          <div className="acoes">
            <label>Mês</label>
            <input type="month" value={mesFinanceiro} onChange={(e) => { setMesFinanceiro(e.target.value); void carregarDespesasEDemonstrativo(e.target.value); }} />
          </div>
          <div className="card" style={{ marginTop: 12 }}>
            <strong>Nova despesa</strong>
            <div className="grade-campos">
              <div>
                <label>Descrição</label>
                <input value={novaDespesa.descricao} onChange={(e) => setNovaDespesa({ ...novaDespesa, descricao: e.target.value })} placeholder="Ex.: Aluguel do salão" />
              </div>
              <div>
                <label>Categoria</label>
                <select value={novaDespesa.categoria} onChange={(e) => setNovaDespesa({ ...novaDespesa, categoria: e.target.value })}>
                  {['Aluguel', 'Luz, água e internet', 'Produtos e fornecedor', 'Pessoal', 'Impostos e taxas', 'Marketing', 'Outros'].map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
              </div>
              <div>
                <label>Valor (R$)</label>
                <input value={novaDespesa.valor} onChange={(e) => setNovaDespesa({ ...novaDespesa, valor: e.target.value })} placeholder="0,00" inputMode="decimal" />
              </div>
              <div>
                <label>Vencimento</label>
                <input type="date" value={novaDespesa.vencimento} onChange={(e) => setNovaDespesa({ ...novaDespesa, vencimento: e.target.value })} />
              </div>
            </div>
            <label className="check-linha"><input type="checkbox" checked={novaDespesa.recorrente} onChange={(e) => setNovaDespesa({ ...novaDespesa, recorrente: e.target.checked })} /> Repete todo mês</label>
            <div className="acoes">
              <button className="btn" disabled={!novaDespesa.descricao.trim() || !novaDespesa.vencimento || !(Number(novaDespesa.valor.replace(',', '.')) > 0)} onClick={() => acao(async () => { await api(`/api/admin/${slug}/despesas`, { method: 'POST', body: JSON.stringify({ descricao: novaDespesa.descricao.trim(), categoria: novaDespesa.categoria, valor: Number(novaDespesa.valor.replace(',', '.')), vencimento: novaDespesa.vencimento, recorrente: novaDespesa.recorrente }) }, token); setNovaDespesa({ descricao: '', categoria: 'Aluguel', valor: '', vencimento: '', recorrente: false }); await carregarDespesasEDemonstrativo(mesFinanceiro); }, 'Despesa lançada.')}>Lançar despesa</button>
            </div>
          </div>
          {despesas === null && <p className="muted">Carregando…</p>}
          {despesas !== null && despesas.length === 0 && <p className="muted">Nenhuma despesa neste mês.</p>}
          {despesas?.map((d) => {
            const hoje = new Date(Date.now() - 3 * 60 * 60_000).toISOString().slice(0, 10);
            const vencida = !d.pago && d.vencimento < hoje;
            return (
              <div className="linha" key={d.id}>
                <span>{d.descricao} · {d.categoria}{d.recorrente || d.origem_id ? ' · mensal' : ''} · vence {new Date(`${d.vencimento}T12:00:00`).toLocaleDateString('pt-BR')} · {formatarPreco(d.valor)} {d.pago ? <span className="selo-status selo-ok">Paga</span> : vencida ? <span className="selo-status selo-erro">Vencida</span> : <span className="selo-status selo-teste">A pagar</span>}</span>
                <span className="acoes">
                  {!d.pago && <button className="btn" onClick={() => acao(async () => { await api(`/api/admin/${slug}/despesas/${d.id}`, { method: 'PUT', body: JSON.stringify({ pago: true }) }, token); await carregarDespesasEDemonstrativo(mesFinanceiro); }, 'Despesa marcada como paga.')}>Marcar paga</button>}
                  <button className="btn btn-perigo" onClick={() => acao(async () => { await api(`/api/admin/${slug}/despesas/${d.id}`, { method: 'DELETE' }, token); await carregarDespesasEDemonstrativo(mesFinanceiro); }, 'Despesa excluída.')}>Excluir</button>
                </span>
              </div>
            );
          })}
          </SecaoSite>
          <SecaoSite titulo="Demonstrativo do mês" aberta={secaoFinanceiroAberta === 'demonstrativo'} aoAlternar={() => setSecaoFinanceiroAberta(secaoFinanceiroAberta === 'demonstrativo' ? null : 'demonstrativo')}>
          <p className="muted">O resultado do mês escolhido acima: tudo que entrou, os custos dos atendimentos e as despesas pagas.</p>
          {demonstrativo && (
            <div className="card demonstrativo">
              <strong>Receitas</strong>
              <div className="linha"><span>Serviços</span><span>{formatarPreco(demonstrativo.receitas.servicos ?? 0)}</span></div>
              <div className="linha"><span>Produtos (balcão + link + crediário)</span><span>{formatarPreco(demonstrativo.receitas.produtos ?? 0)}</span></div>
              <div className="linha"><span>Pacotes</span><span>{formatarPreco(demonstrativo.receitas.pacotes ?? 0)}</span></div>
              <div className="linha"><span>Mensalidades</span><span>{formatarPreco(demonstrativo.receitas.mensalidades ?? 0)}</span></div>
              <div className="linha"><span><strong>Total de receitas</strong></span><span><strong>{formatarPreco(demonstrativo.receita_total)}</strong></span></div>
              <strong style={{ display: 'block', marginTop: 12 }}>Custos dos atendimentos</strong>
              <div className="linha"><span>Produtos consumidos e vendidos</span><span>{formatarPreco(demonstrativo.custos.produtos ?? 0)}</span></div>
              <div className="linha"><span>Comissões</span><span>{formatarPreco(demonstrativo.custos.comissoes ?? 0)}</span></div>
              <div className="linha"><span>WhatsApp</span><span>{formatarPreco(demonstrativo.custos.whatsapp ?? 0)}</span></div>
              <div className="linha"><span>Taxa de cartão</span><span>{formatarPreco(demonstrativo.custos.taxa_cartao ?? 0)}</span></div>
              <strong style={{ display: 'block', marginTop: 12 }}>Despesas pagas</strong>
              {Object.entries(demonstrativo.despesas_por_categoria).length === 0 && <div className="linha"><span className="muted">Nenhuma despesa paga no mês</span><span>{formatarPreco(0)}</span></div>}
              {Object.entries(demonstrativo.despesas_por_categoria).map(([categoria, valor]) => (
                <div className="linha" key={categoria}><span>{categoria}</span><span>{formatarPreco(valor)}</span></div>
              ))}
              <div className="linha" style={{ marginTop: 12 }}><span><strong>Resultado do mês</strong></span><span><strong style={{ color: demonstrativo.resultado >= 0 ? '#15803d' : '#dc2626' }}>{formatarPreco(demonstrativo.resultado)}</strong></span></div>
              <div className="linha"><span>A receber (crediário e reservas)</span><span>{formatarPreco(demonstrativo.a_receber)}</span></div>
              <div className="linha"><span>A pagar no mês</span><span>{formatarPreco(demonstrativo.a_pagar)}</span></div>
              <div className="linha"><span>Atendimentos concluídos · ticket médio</span><span>{demonstrativo.servicos_concluidos} · {formatarPreco(demonstrativo.ticket_medio)}</span></div>
              <div className="acoes">
                <button className="btn btn-secundario" onClick={() => {
                  const linhas = [
                    ['Demonstrativo', mesFinanceiro],
                    ['Receitas - Serviços', demonstrativo.receitas.servicos ?? 0],
                    ['Receitas - Comandas', demonstrativo.receitas.comandas ?? 0],
                    ['Receitas - Produtos pelo link', demonstrativo.receitas.produtos_link ?? 0],
                    ['Receitas - Pacotes', demonstrativo.receitas.pacotes ?? 0],
                    ['Receitas - Mensalidades', demonstrativo.receitas.mensalidades ?? 0],
                    ['Receita total', demonstrativo.receita_total],
                    ['Custos - Produtos', demonstrativo.custos.produtos ?? 0],
                    ['Custos - Comissões', demonstrativo.custos.comissoes ?? 0],
                    ['Custos - WhatsApp', demonstrativo.custos.whatsapp ?? 0],
                    ['Custos - Taxa de cartão', demonstrativo.custos.taxa_cartao ?? 0],
                    ...Object.entries(demonstrativo.despesas_por_categoria).map(([c, v]) => [`Despesas - ${c}`, v]),
                    ['Despesas total', demonstrativo.despesas_total],
                    ['Resultado do mês', demonstrativo.resultado],
                    ['A receber', demonstrativo.a_receber],
                    ['A pagar', demonstrativo.a_pagar],
                  ];
                  const csv = linhas.map((l) => l.join(';')).join('\n');
                  const url = URL.createObjectURL(new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8' }));
                  const a = document.createElement('a');
                  a.href = url;
                  a.download = `demonstrativo-${mesFinanceiro}.csv`;
                  a.click();
                  URL.revokeObjectURL(url);
                }}>Baixar planilha (CSV)</button>
              </div>
            </div>
          )}
          </SecaoSite>
          <SecaoSite titulo="Sinais via Pix" aberta={secaoFinanceiroAberta === 'sinais'} aoAlternar={() => setSecaoFinanceiroAberta(secaoFinanceiroAberta === 'sinais' ? null : 'sinais')}>
          <p className="muted">Sinais pagos pelas clientes para confirmar agendamentos. O saldo é sacado automaticamente toda segunda para a sua chave Pix.</p>
          <div className="acoes">
            <button className="btn btn-secundario" onClick={() => acao(async () => { setSinais(await api<SinaisResumo>(`/api/admin/${slug}/financeiro/sinais`, {}, token)); }, 'Sinais carregados.')}>Ver sinais</button>
            {sinais && sinais.saldo_a_sacar > 0 && master && (
              <button className="btn" onClick={() => acao(async () => { await api<{ valor: number }>(`/api/admin/${slug}/financeiro/sinais/sacar`, { method: 'POST' }, token); setSinais(await api<SinaisResumo>(`/api/admin/${slug}/financeiro/sinais`, {}, token)); }, 'Saque enviado para a sua chave Pix.')}>Sacar {formatarPreco(sinais.saldo_a_sacar)} agora</button>
            )}
          </div>
          {sinais && (
            <div style={{ marginTop: 12 }}>
              <p>Saldo a sacar: <strong>{formatarPreco(sinais.saldo_a_sacar)}</strong></p>
              {sinais.itens.length === 0 && <p className="muted">Nenhum sinal ainda. Ligue o sinal no Perfil para começar.</p>}
              {sinais.itens.length > 0 && (
                <div className="tabela-rolavel"><table>
                  <thead><tr><th>Data</th><th>Cliente</th><th>Serviço</th><th>Valor</th><th>Status</th></tr></thead>
                  <tbody>
                    {sinais.itens.map((i) => (
                      <tr key={i.id}><td>{new Date(i.pago_em ?? i.criado_em).toLocaleDateString('pt-BR')}</td><td>{i.cliente_nome ?? '—'}</td><td>{i.servico_nome ?? '—'}</td><td>{formatarPreco(i.valor)}</td><td>{{ pago: 'Recebido', aguardando: 'Aguardando', expirado: 'Expirado', devolvido: 'Devolvido', falhou: 'Falhou' }[i.status] ?? i.status}</td></tr>
                    ))}
                  </tbody>
                </table></div>
              )}
            </div>
          )}
          </SecaoSite>
        </div>
      )}

      {aba === 'whatsapp' && (
        <div className="card">
          <h2>WhatsApp da empresa</h2>
          <p>
            As mensagens saem pelo <strong>seu número de WhatsApp</strong>
            {whatsappInfo?.whatsapp_telefone ? <> (<strong>{whatsappInfo.whatsapp_telefone}</strong>)</> : ' (cadastre o número no Perfil da empresa)'}
            {whatsappInfo?.conexao ? <> · conexão: {whatsappInfo.conexao.status}</> : ' · número ainda não conectado na Meta'}.
          </p>
          {whatsappInfo?.conexao?.status !== 'conectado' ? (
            <div className="card" style={{ margin: '12px 0' }}>
              <h3>Conectar meu WhatsApp</h3>
              <p>Conecte o número que suas clientes já conhecem. Ele <strong>continua funcionando no seu celular</strong> — o sistema passa a responder junto com você (confirmações, lembretes e, se quiser, o Atendente IA).</p>
              <p className="muted">Você vai entrar com seu Facebook e confirmar um código que chega no seu WhatsApp Business. Leva menos de 2 minutos.</p>
              <button className="btn" disabled={conectandoWhatsapp} onClick={() => void conectarWhatsappMeta()}>
                {conectandoWhatsapp ? <><span className="spinner" /> Conectando…</> : 'Conectar meu WhatsApp'}
              </button>
            </div>
          ) : (
            <p className="ok">✓ WhatsApp conectado — as mensagens saem pelo seu número.</p>
          )}
          <SecaoSite titulo="Como funcionam os custos" aberta={secaoWhatsappAberta === 'custos'} aoAlternar={() => setSecaoWhatsappAberta(secaoWhatsappAberta === 'custos' ? null : 'custos')}>
          <ul>
            <li><strong>Confirmação após agendar:</strong> resposta dentro da janela de 24h aberta pelo cliente. Cada número tem <strong>1.000 mensagens de serviço grátis por mês</strong>; depois disso, R$ 0,04 por mensagem.</li>
            <li><strong>Lembretes</strong> (1 dia antes e na manhã do dia): são enviados fora da janela, como template de utilidade aprovado pela Meta, e custam <strong>R$ 0,04 por mensagem entregue</strong>.</li>
            <li>O contador abaixo mostra o uso do mês e a partir de quando começa a gastar.</li>
          </ul>

          </SecaoSite>
          <SecaoSite titulo="Resposta automática" aberta={secaoWhatsappAberta === 'resposta'} aoAlternar={() => setSecaoWhatsappAberta(secaoWhatsappAberta === 'resposta' ? null : 'resposta')}>
          <div className="linha">
            <span>Perguntar se quer agendar antes de enviar o link</span>
            <label>
              <input
                type="checkbox"
                style={{ width: 'auto' }}
                disabled={!master}
                checked={whatsappInfo?.whatsapp_modo === 'perguntar'}
                onChange={(e) =>
                  acao(async () => {
                    await api(`/api/admin/${slug}/empresa`, { method: 'PUT', body: JSON.stringify({ whatsapp_modo: e.target.checked ? 'perguntar' : 'link' }) }, token);
                    if (whatsappInfo) setWhatsappInfo({ ...whatsappInfo, whatsapp_modo: e.target.checked ? 'perguntar' : 'link' });
                  }, e.target.checked ? 'Agora a conversa pergunta se a pessoa quer agendar antes de enviar o link.' : 'A conversa voltou a enviar o link de agendamento direto.')
                }
              /> Ativado
            </label>
          </div>
          <p className="muted">Desligado: quem chama no WhatsApp recebe o link de agendamento direto. Ligado: a conversa pergunta "Você quer agendar um horário?" com botões, e o link só vai se a pessoa aceitar.</p>

          </SecaoSite>
          <SecaoSite titulo="Lembretes automáticos" aberta={secaoWhatsappAberta === 'lembretes'} aoAlternar={() => setSecaoWhatsappAberta(secaoWhatsappAberta === 'lembretes' ? null : 'lembretes')}>
          {!whatsappInfo?.lembretes_permitidos && (
            <p className="erro">Seu plano ({whatsappInfo?.plano_nome ?? 'Básico'}) inclui só a confirmação após o agendamento. Os lembretes estão disponíveis nos planos Intermediário e Completo.</p>
          )}
          <div className="linha">
            <span>Lembrete 1 dia antes</span>
            <label>
              <input
                type="checkbox"
                style={{ width: 'auto' }}
                disabled={!master || !whatsappInfo?.lembretes_permitidos}
                checked={Boolean(whatsappInfo?.lembrete_1_dia_ativo)}
                onChange={(e) =>
                  acao(async () => {
                    await api(`/api/admin/${slug}/empresa`, { method: 'PUT', body: JSON.stringify({ lembrete_1_dia_ativo: e.target.checked }) }, token);
                  }, e.target.checked ? 'Lembrete de 1 dia antes ativado.' : 'Lembrete de 1 dia antes desativado.')
                }
              /> Ativado
            </label>
          </div>
          <div className="linha">
            <span>Lembrete na manhã do dia</span>
            <label>
              <input
                type="checkbox"
                style={{ width: 'auto' }}
                disabled={!master || !whatsappInfo?.lembretes_permitidos}
                checked={Boolean(whatsappInfo?.lembrete_manha_ativo)}
                onChange={(e) =>
                  acao(async () => {
                    await api(`/api/admin/${slug}/empresa`, { method: 'PUT', body: JSON.stringify({ lembrete_manha_ativo: e.target.checked }) }, token);
                  }, e.target.checked ? 'Lembrete da manhã ativado.' : 'Lembrete da manhã desativado.')
                }
              /> Ativado
            </label>
          </div>

          </SecaoSite>
          <SecaoSite titulo="Mensagens que trazem a cliente de volta" aberta={secaoWhatsappAberta === 'retorno'} aoAlternar={() => setSecaoWhatsappAberta(secaoWhatsappAberta === 'retorno' ? null : 'retorno')}>
          <div className="card" style={{ marginBottom: 16 }}>
            <h3>Atendente IA no seu WhatsApp</h3>
            {perfil?.atendente_ia_ativo ? (
              <>
                <p className="ok">Ativo: a atendente virtual responde suas clientes com preços, horários e agendamento pela conversa. Quando ela não sabe, avisa você aqui no painel.</p>
                {usoIa && (
                  <p className="muted">
                    Uso da IA neste mês: <strong>{usoIa.mensagens} atendimentos</strong> · custo estimado <strong>{formatarPreco(usoIa.custo)}</strong> de {formatarPreco(usoIa.incluso)} inclusos no adicional.
                    {usoIa.excedente > 0
                      ? <> Excedente até agora: <strong>{formatarPreco(usoIa.excedente)}</strong> (entra na fatura do mês que vem; a IA continua atendendo).</>
                      : <> Dentro do incluso — sem custo extra.</>}
                    {usoIa.excedente_mes_anterior > 0 && <> Na fatura deste mês entrou o excedente do mês passado: {formatarPreco(usoIa.excedente_mes_anterior)}.</>}
                  </p>
                )}
                {conversasIa.length > 0 && (
                  <div style={{ marginTop: 10 }}>
                    <p className="muted">Conversas recentes da IA. Quando você responde uma cliente pelo WhatsApp, a IA para sozinha naquela conversa. Se preferir, assuma ou devolva aqui:</p>
                    {conversasIa.map((c) => (
                      <div key={c.telefone} className="linha">
                        <span>
                          <strong>{c.telefone}</strong> · {c.humano ? `você está atendendo (IA pausada até ${c.pausado_ate ? new Date(c.pausado_ate).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : ''})` : 'IA atendendo'}
                          {c.ultima_mensagem && <span className="muted"> · "{c.ultima_mensagem}"</span>}
                        </span>
                        {c.humano ? (
                          <button className="btn btn-secundario" onClick={() => acao(async () => { await api(`/api/admin/${slug}/ia-conversas/${c.telefone}/retomar`, { method: 'POST' }, token); setConversasIa(await api(`/api/admin/${slug}/ia-conversas`, {}, token)); }, 'Conversa devolvida para a IA.')}>Devolver para a IA</button>
                        ) : (
                          <button className="btn btn-secundario" onClick={() => acao(async () => { await api(`/api/admin/${slug}/ia-conversas/${c.telefone}/pausar`, { method: 'POST' }, token); setConversasIa(await api(`/api/admin/${slug}/ia-conversas`, {}, token)); }, 'Você assumiu a conversa. A IA parou de responder esta cliente.')}>Assumir conversa</button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </>
            ) : (
              <p className="muted">Desligado. Com o Atendente IA (adicional de R$ 49,90/mês, com até R$ 20 de uso da IA inclusos — acima disso, só o excedente entra na fatura seguinte), suas clientes são respondidas na hora no WhatsApp — preços, horários e até agendamento pela conversa — sem você parar o atendimento. Fale com a PlinWeb no Suporte para ativar.</p>
            )}
          </div>
          <p className="muted">Mensagens automáticas de relacionamento (planos Intermediário e Completo). Cada uma custa R$ 0,04 quando entregue fora da janela de 24h, igual aos lembretes.</p>
          <div className="linha">
            <span>Aniversário da cliente (às 9h do dia)</span>
            <label>
              <input type="checkbox" style={{ width: 'auto' }} disabled={!master || !whatsappInfo?.lembretes_permitidos} checked={Boolean(perfil.aniversario_ativo)}
                onChange={(e) => acao(async () => { await api(`/api/admin/${slug}/empresa`, { method: 'PUT', body: JSON.stringify({ aniversario_ativo: e.target.checked }) }, token); setPerfil({ ...perfil, aniversario_ativo: e.target.checked }); }, e.target.checked ? 'Mensagem de aniversário ativada. Cadastre o aniversário das clientes no Novo agendamento.' : 'Mensagem de aniversário desativada.')} /> Ativado
            </label>
          </div>
          {perfil.aniversario_ativo && (
            <div className="linha">
              <span>Sua frase de aniversário (brinde, desconto…)</span>
              <input style={{ width: 320 }} maxLength={300} placeholder="Ex.: No seu mês, você ganha 20% off em qualquer serviço 🎁" value={perfil.aniversario_frase ?? ''}
                onChange={(e) => setPerfil({ ...perfil, aniversario_frase: e.target.value })}
                onBlur={(e) => acao(async () => { await api(`/api/admin/${slug}/empresa`, { method: 'PUT', body: JSON.stringify({ aniversario_frase: e.target.value || null }) }, token); }, 'Frase de aniversário salva.')} />
            </div>
          )}
          <div className="linha">
            <span>Cliente que sumiu (sem atender há {perfil.retorno_dias ?? 45} dias)</span>
            <label>
              <input type="checkbox" style={{ width: 'auto' }} disabled={!master || !whatsappInfo?.lembretes_permitidos} checked={Boolean(perfil.retorno_ativo)}
                onChange={(e) => acao(async () => { await api(`/api/admin/${slug}/empresa`, { method: 'PUT', body: JSON.stringify({ retorno_ativo: e.target.checked }) }, token); setPerfil({ ...perfil, retorno_ativo: e.target.checked }); }, e.target.checked ? 'Mensagem de retorno ativada.' : 'Mensagem de retorno desativada.')} /> Ativado
            </label>
          </div>
          {perfil.retorno_ativo && (
            <div className="linha">
              <span>Chamar de volta após (dias sem atendimento)</span>
              <input type="number" min={7} max={365} style={{ width: 90 }} value={perfil.retorno_dias ?? 45}
                onChange={(e) => setPerfil({ ...perfil, retorno_dias: Number(e.target.value) })}
                onBlur={(e) => acao(async () => { await api(`/api/admin/${slug}/empresa`, { method: 'PUT', body: JSON.stringify({ retorno_dias: Number(e.target.value) }) }, token); }, 'Prazo de retorno salvo.')} />
            </div>
          )}
          {perfil.retorno_ativo && (
            <div className="linha">
              <span>Sua frase de retorno (oferta, brinde…)</span>
              <input style={{ width: 320 }} maxLength={300} placeholder="Ex.: Voltando essa semana, a escova é por nossa conta 💜" value={perfil.retorno_frase ?? ''}
                onChange={(e) => setPerfil({ ...perfil, retorno_frase: e.target.value })}
                onBlur={(e) => acao(async () => { await api(`/api/admin/${slug}/empresa`, { method: 'PUT', body: JSON.stringify({ retorno_frase: e.target.value || null }) }, token); }, 'Frase de retorno salva.')} />
            </div>
          )}
          <div className="linha">
            <span>Pedir avaliação no Google após o atendimento</span>
            <label>
              <input type="checkbox" style={{ width: 'auto' }} disabled={!master || !whatsappInfo?.lembretes_permitidos} checked={Boolean(perfil.avaliacao_ativo)}
                onChange={(e) => acao(async () => { await api(`/api/admin/${slug}/empresa`, { method: 'PUT', body: JSON.stringify({ avaliacao_ativo: e.target.checked }) }, token); setPerfil({ ...perfil, avaliacao_ativo: e.target.checked }); }, e.target.checked ? 'Pedido de avaliação ativado. Confira o link do Google no Perfil.' : 'Pedido de avaliação desativado.')} /> Ativado
            </label>
          </div>

</SecaoSite>
          <SecaoSite titulo="Contador do mês" aberta={secaoWhatsappAberta === 'contador'} aoAlternar={() => setSecaoWhatsappAberta(secaoWhatsappAberta === 'contador' ? null : 'contador')}>
          {uso ? (
            <>
              <p>Mensagens enviadas: <strong>{uso.total_enviadas}</strong> (confirmações: {uso.por_tipo.confirmacao ?? 0} · lembretes: {(uso.por_tipo.lembrete_1_dia ?? 0) + (uso.por_tipo.lembrete_manha ?? 0)})</p>
              <p>Grátis estimadas: <strong>{uso.gratuitas_estimadas}</strong> de {uso.limite_gratis} mensagens de serviço do mês</p>
              <p>Pagas estimadas: <strong>{uso.pagas_estimadas}</strong> · Custo estimado do mês: <strong>{formatarPreco(uso.custo_estimado_total)}</strong></p>
              {uso.custo_real_total !== null && uso.custo_real_total !== undefined ? (
                <p>Custo real até agora (mensagens entregues e confirmadas pela Meta): <strong>{formatarPreco(uso.custo_real_total)}</strong> · entregues: {uso.entregues_total}</p>
              ) : (
                <p className="muted">Custo real: aguardando confirmações de entrega da Meta.</p>
              )}
              <p className="muted">O fechamento do mês (só mensagens entregues) entra na mensalidade do mês seguinte, na aba Pagamento, a R$ 0,04 por mensagem paga.</p>
              {uso.gratuitas_estimadas >= uso.limite_gratis
                ? <p className="erro">A franquia grátis de mensagens de serviço deste mês acabou: as próximas respostas custam R$ 0,04 cada.</p>
                : <p className="muted">Você ainda tem {uso.limite_gratis - uso.gratuitas_estimadas} mensagens de serviço grátis neste mês. Os lembretes (utilidade) custam R$ 0,04 desde a primeira.</p>}
            </>
          ) : (
            <p className="muted">Carregando contador…</p>
          )}
          </SecaoSite>
        </div>
      )}

      {aba === 'pagamento' && (
        <div className="card">
          <h2>Pagamento da mensalidade</h2>
          {pagamento ? (
            <>
            {pagamento.situacao === 'teste' && (
              <>
                <p>Plano: <strong>{pagamento.plano_nome}</strong> (grátis na cortesia)</p>
                <p className="ok">Você está no período de teste gratuito{pagamento.teste_ate ? `, que vai até ${formatarDataCurta(pagamento.teste_ate)}` : ''}.</p>
                <p className="muted">Durante o teste, o plano é grátis, mas o uso de WhatsApp é cobrado todo mês a R$ 0,04 por mensagem paga. Uso de até {formatarPreco(pagamento.limite_absorcao_whatsapp_teste ?? 5)} no mês é por nossa conta. A fatura abre no dia 1º com o uso do mês anterior e vence no dia 10, como as demais.</p>
              </>
            )}
            {pagamento.pagamento && (pagamento.valor_total > 0 || pagamento.pagamento.status === 'confirmado' || pagamento.pagamento.status === 'aguardando_confirmacao') ? (
            <>
              <p>Plano: <strong>{pagamento.plano_nome}</strong>{pagamento.situacao !== 'teste' && pagamento.vencimento ? ` · pague até ${formatarDataCurta(pagamento.vencimento)}` : ''}{pagamento.situacao === 'teste' ? ' · fatura do teste' : ''}</p>
              <div className="tabela-rolavel"><table>
                <tbody>
                  <tr><td>Plano {pagamento.plano_nome}</td><td><strong>{formatarPreco(pagamento.valor_plano ?? pagamento.pagamento?.valor_plano ?? pagamento.valor_mensal)}</strong></td></tr>
                  <tr>
                    <td>WhatsApp do mês anterior{pagamento.whatsapp_detalhes?.mes_referencia ? ` (${pagamento.whatsapp_detalhes.mes_referencia})` : ''} · {pagamento.whatsapp_detalhes?.mensagens_pagas ?? pagamento.whatsapp_detalhes?.total_pagas ?? 0} mensagens pagas</td>
                    <td><strong>{formatarPreco(pagamento.valor_whatsapp ?? pagamento.pagamento?.valor_whatsapp ?? 0)}</strong></td>
                  </tr>
                  {(pagamento.valor_site ?? 0) > 0 && (
                    <tr><td>Site do salão (adicional)</td><td><strong>{formatarPreco(pagamento.valor_site ?? 0)}</strong></td></tr>
                  )}
                  {(pagamento.valor_ia ?? 0) > 0 && (
                    <tr><td>Atendente IA (adicional{(pagamento.valor_ia ?? 0) > 49.9 ? ` R$ 49,90 + excedente ${formatarPreco((pagamento.valor_ia ?? 0) - 49.9)}` : ''})</td><td><strong>{formatarPreco(pagamento.valor_ia ?? 0)}</strong></td></tr>
                  )}
                  {(pagamento.valor_dominio ?? 0) > 0 && (
                    <tr><td>Domínio próprio (1 ano)</td><td><strong>{formatarPreco(pagamento.valor_dominio ?? 0)}</strong></td></tr>
                  )}
                  <tr><td><strong>Total do mês</strong></td><td><strong>{formatarPreco(pagamento.valor_total ?? pagamento.pagamento?.valor ?? pagamento.valor_mensal)}</strong></td></tr>
                </tbody>
              </table></div>
              <p className="muted">O valor de WhatsApp corresponde às mensagens pagas do mês anterior, a R$ 0,04 por mensagem entregue.</p>
              <p>
                Status: <strong>{pagamento.pagamento ? (ROTULO_STATUS_PAGAMENTO[pagamento.pagamento.status] ?? pagamento.pagamento.status) : ''}</strong>
                {pagamento.pagamento?.status === 'aguardando_confirmacao' && ' — recebemos seu comprovante e estamos conferindo.'}
                {pagamento.pagamento?.status === 'recusado' && pagamento.pagamento.observacao ? ` Motivo: ${pagamento.pagamento.observacao}` : ''}
              </p>
              {pagamento.recebedor.nome_recebedor && <p>Recebedor: {pagamento.recebedor.nome_recebedor}</p>}
              {pagamento.recebedor.valor_fixo && <p className="ok">Este QR Code já vem com o valor exato do mês preenchido.</p>}
              {pagamento.recebedor.pix_qr_code_url && <img className="qr" src={pagamento.recebedor.pix_qr_code_url} alt="QR Code Pix" />}
              {pagamento.recebedor.pix_copia_cola && (
                <>
                  <p className="codigo">{pagamento.recebedor.pix_copia_cola}</p>
                  <button
                    className="btn btn-secundario"
                    onClick={() => {
                      void navigator.clipboard?.writeText(pagamento.recebedor.pix_copia_cola ?? '');
                      setAviso('Pix copia e cola copiado.');
                    }}
                  >
                    Copiar Pix copia e cola
                  </button>
                </>
              )}
              {!pagamento.recebedor.pix_qr_code_url && !pagamento.recebedor.pix_copia_cola && (
                <p className="muted">Os dados de pagamento ainda não foram cadastrados pela plataforma. Fale com o suporte.</p>
              )}
              {pagamento.pagamento?.status === 'aguardando_confirmacao' ? (
                <p className="ok">Comprovante enviado{pagamento.pagamento.pago_em ? ` em ${formatarDataHora(pagamento.pagamento.pago_em)}` : ''} e aguardando conferência. Não é necessário enviar outro; se houver algum problema, a gente te avisa por aqui.</p>
              ) : pagamento.pagamento?.status === 'confirmado' ? (
                <p className="ok">✓ Mensalidade deste mês confirmada. Obrigado!</p>
              ) : (
              <>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!comprovante) return;
                  void acao(async () => {
                    const form = new FormData();
                    form.append('comprovante', comprovante);
                    await apiForm(`/api/admin/${slug}/pagamento/comprovante`, form, token);
                    setComprovante(null);
                  }, 'Comprovante enviado. Status: aguardando confirmação.');
                }}
              >
                <label>Comprovante de pagamento (imagem ou PDF, até 5MB)</label>
                <input type="file" accept="image/png,image/jpeg,image/webp,application/pdf" onChange={(e) => setComprovante(e.target.files?.[0] ?? null)} required />
                <button className="btn" type="submit" disabled={!comprovante}>Enviar comprovante</button>
              </form>
              <p className="muted">Depois do envio, seu serviço fica liberado por 7 dias enquanto conferimos o recebimento. Você verá um aviso aqui quando o pagamento for confirmado.</p>
              </>
              )}
            </>
            ) : pagamento.situacao !== 'teste' ? (
              <p className="muted">Carregando fatura…</p>
            ) : (
              <p className="ok">Nenhuma fatura de WhatsApp em aberto neste mês.</p>
            )}
            {(pagamento.meses?.length ?? 0) > 0 && (
              <>
                <SecaoSite titulo="Histórico de mensalidades" aberta={secaoPagamentoAberta === 'historico'} aoAlternar={() => setSecaoPagamentoAberta(secaoPagamentoAberta === 'historico' ? null : 'historico')}>
                {pagamento.meses!.map((m) => (
                  <div key={m.competencia} className="linha">
                    <div>
                      <strong>{formatarMesAno(m.mes)}</strong>
                      <div className="muted">
                        {m.status === 'confirmado' ? '✓ Pago' : m.status === 'aguardando_confirmacao' ? 'Aguardando conferência' : m.status === 'recusado' ? `Recusado${m.observacao ? `: ${m.observacao}` : ''}` : m.valor > 0 ? 'Em aberto' : 'Sem cobrança'}
                        {m.pago_em ? ` · comprovante em ${formatarDataHora(m.pago_em)}` : ''}
                      </div>
                    </div>
                    <div>{formatarPreco(m.valor)}</div>
                  </div>
                ))}
                </SecaoSite>
              </>
            )}
            </>
          ) : (
            <p className="muted">Carregando pagamento…</p>
          )}
        </div>
      )}

      {aba === 'perfil' && (
        <div className="card">
          {master && (<>
          <h2>Perfil da empresa</h2>
          <form onSubmit={(e) => { e.preventDefault(); void acao(async () => { await api(`/api/admin/${slug}/empresa`, { method: 'PUT', body: JSON.stringify({ nome_exibicao: perfil.nome_exibicao ?? '', imagem_url: perfil.imagem_url || null, cor_primaria: perfil.cor_primaria || null, cor_secundaria: perfil.cor_secundaria || null, pix_qr_code_url: perfil.pix_qr_code_url || null, pix_copia_cola: perfil.pix_copia_cola || null, pix_chave: perfil.pix_chave || null, pix_nome_recebedor: perfil.pix_nome_recebedor || null, pix_cidade: perfil.pix_cidade || null, whatsapp_telefone: perfil.whatsapp_telefone || null, sinal_ativo: Boolean(perfil.sinal_ativo), sinal_tipo: perfil.sinal_tipo === 'percentual' ? 'percentual' : 'fixo', sinal_valor: Number(perfil.sinal_valor ?? 15), sinal_prazo_min: Number(perfil.sinal_prazo_min ?? 15), sinal_devolucao_horas: Number(perfil.sinal_devolucao_horas ?? 24), google_avaliacao_url: perfil.google_avaliacao_url || null, endereco: perfil.endereco || null }) }, token); }, 'Perfil salvo.'); }}>
            <label>Nome de exibição</label><input value={perfil.nome_exibicao ?? ''} onChange={(e) => setPerfil({ ...perfil, nome_exibicao: e.target.value })} />
            <CampoImagem rotulo="Logo/imagem da empresa" valor={perfil.imagem_url ?? ''} aoMudar={(url) => setPerfil({ ...perfil, imagem_url: url })} aoEnviar={enviarImagem} ajuda="Aparece na tela de login da cliente." />
            <div className="grade-campos grade-2">
              <CampoCor rotulo="Cor primária" valor={perfil.cor_primaria ?? '#7C3AED'} aoMudar={(hex) => { setPerfil({ ...perfil, cor_primaria: hex }); salvarBrandingCache(slug, { nome_exibicao: perfil.nome_exibicao ?? '', imagem_url: perfil.imagem_url ?? null, cor_primaria: hex, cor_secundaria: perfil.cor_secundaria ?? null }); void acao(async () => { await api(`/api/admin/${slug}/empresa`, { method: 'PUT', body: JSON.stringify({ cor_primaria: hex }) }, token); }, 'Cor primária salva.'); }} />
              <CampoCor rotulo="Cor secundária" valor={perfil.cor_secundaria ?? '#EC4899'} aoMudar={(hex) => { setPerfil({ ...perfil, cor_secundaria: hex }); salvarBrandingCache(slug, { nome_exibicao: perfil.nome_exibicao ?? '', imagem_url: perfil.imagem_url ?? null, cor_primaria: perfil.cor_primaria ?? null, cor_secundaria: hex }); void acao(async () => { await api(`/api/admin/${slug}/empresa`, { method: 'PUT', body: JSON.stringify({ cor_secundaria: hex }) }, token); }, 'Cor secundária salva.'); }} />
            </div>
            <SecaoSite titulo="Pix com valor exato (recomendado)" aberta={secaoPerfilAberta === 'pix-exato'} aoAlternar={() => setSecaoPerfilAberta(secaoPerfilAberta === 'pix-exato' ? null : 'pix-exato')}>
            <p className="muted">Cadastre sua chave Pix e o sistema gera o QR Code já com o valor de cada agendamento, ou da soma de vários serviços. A cliente não digita valor nenhum. A confirmação do recebimento continua manual: marque "pago" na agenda quando o dinheiro cair.</p>
            <div className="grade-campos">
              <div><label>Chave Pix</label><input value={perfil.pix_chave ?? ''} onChange={(e) => setPerfil({ ...perfil, pix_chave: e.target.value })} placeholder="CPF, CNPJ, e-mail, telefone ou chave aleatória" /></div>
              <div><label>Cidade do recebedor</label><input value={perfil.pix_cidade ?? ''} onChange={(e) => setPerfil({ ...perfil, pix_cidade: e.target.value })} placeholder="Ex.: Rolante" /></div>
            </div>
            </SecaoSite>
            <SecaoSite titulo="Sinal via Pix (confirmação automática)" aberta={secaoPerfilAberta === 'sinal'} aoAlternar={() => setSecaoPerfilAberta(secaoPerfilAberta === 'sinal' ? null : 'sinal')}>
            <p className="muted">Com o sinal ligado, a cliente paga um valor via Pix para confirmar o agendamento — o sistema confirma sozinho quando o Pix cai, sem você precisar marcar nada. Se ela não pagar no prazo, o horário libera. O sinal cai na sua chave Pix acima (saque automático toda segunda; taxa de R$ 0,50 por sinal). Disponível nos planos Intermediário e Completo.</p>
            <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <input type="checkbox" checked={Boolean(perfil.sinal_ativo)} onChange={(e) => setPerfil({ ...perfil, sinal_ativo: e.target.checked })} /> Pedir sinal para confirmar agendamento
            </label>
            {perfil.sinal_ativo && (
              <div className="grade-campos">
                <div>
                  <label>Valor do sinal</label>
                  <select value={perfil.sinal_tipo ?? 'fixo'} onChange={(e) => setPerfil({ ...perfil, sinal_tipo: e.target.value })}>
                    <option value="fixo">Valor fixo (R$)</option>
                    <option value="percentual">Percentual do serviço (%)</option>
                  </select>
                </div>
                <div>
                  <label>{perfil.sinal_tipo === 'percentual' ? 'Percentual (%)' : 'Valor (R$)'}</label>
                  <input type="number" min={5} step={perfil.sinal_tipo === 'percentual' ? 1 : 0.5} value={perfil.sinal_valor ?? 15} onChange={(e) => setPerfil({ ...perfil, sinal_valor: Number(e.target.value) })} />
                </div>
                <div>
                  <label>Prazo para pagar (minutos)</label>
                  <input type="number" min={5} max={60} value={perfil.sinal_prazo_min ?? 15} onChange={(e) => setPerfil({ ...perfil, sinal_prazo_min: Number(e.target.value) })} />
                </div>
                <div>
                  <label>Devolve o sinal se cancelar até (horas antes)</label>
                  <input type="number" min={0} max={168} value={perfil.sinal_devolucao_horas ?? 24} onChange={(e) => setPerfil({ ...perfil, sinal_devolucao_horas: Number(e.target.value) })} />
                </div>
              </div>
            )}
            </SecaoSite>
            <SecaoSite titulo="Endereço do negócio" aberta={secaoPerfilAberta === 'endereco'} aoAlternar={() => setSecaoPerfilAberta(secaoPerfilAberta === 'endereco' ? null : 'endereco')}>
            <p className="muted">Com o endereço cadastrado, a confirmação e os lembretes no WhatsApp levam o link "Como chegar" no mapa — a cliente nova não se perde.</p>
            <label>Endereço (rua, número, bairro, cidade)</label>
            <input value={perfil.endereco ?? ''} onChange={(e) => setPerfil({ ...perfil, endereco: e.target.value })} placeholder="Ex.: Av. Bento Gonçalves, 1817, Rio Branco, Rolante/RS" />
            </SecaoSite>
            <SecaoSite titulo="Avaliação no Google" aberta={secaoPerfilAberta === 'avaliacao'} aoAlternar={() => setSecaoPerfilAberta(secaoPerfilAberta === 'avaliacao' ? null : 'avaliacao')}>
            <p className="muted">Cole o link de avaliação do seu negócio no Google (o que abre direto nas estrelinhas). Com a mensagem automática ligada na aba WhatsApp, a cliente recebe o pedido de avaliação depois do atendimento.</p>
            <label>Link de avaliação do Google</label>
            <input value={perfil.google_avaliacao_url ?? ''} onChange={(e) => setPerfil({ ...perfil, google_avaliacao_url: e.target.value })} placeholder="https://g.page/r/.../review" />
            </SecaoSite>
            <SecaoSite titulo="Pix geral (reserva, sem valor)" aberta={secaoPerfilAberta === 'pix-geral'} aoAlternar={() => setSecaoPerfilAberta(secaoPerfilAberta === 'pix-geral' ? null : 'pix-geral')}>
            <CampoImagem rotulo="QR Code Pix geral da empresa" valor={perfil.pix_qr_code_url ?? ''} aoMudar={(url) => setPerfil({ ...perfil, pix_qr_code_url: url })} aoEnviar={enviarImagem} ajuda="Só é usado se a chave Pix acima estiver vazia. Nesse QR geral, a cliente digita o valor no app do banco." />
            <label>Pix copia e cola</label><textarea value={perfil.pix_copia_cola ?? ''} onChange={(e) => setPerfil({ ...perfil, pix_copia_cola: e.target.value })} />
            <label>WhatsApp da empresa (confirmações e lembretes saem por este número)</label><input inputMode="tel" placeholder="(51) 99999-9999" value={perfil.whatsapp_telefone ?? ''} onChange={(e) => setPerfil({ ...perfil, whatsapp_telefone: e.target.value })} />
            </SecaoSite>
            <p className="muted">Depois de enviar as imagens, clique em Salvar perfil.</p>
            <button className="btn" type="submit" disabled={!master}>{ocupado ? <><span className="spinner" />Salvando…</> : 'Salvar perfil'}</button>
          </form>
          </>)}
          <SecaoSite titulo="Minha conta" aberta={secaoPerfilAberta === 'minha-conta'} aoAlternar={() => setSecaoPerfilAberta(secaoPerfilAberta === 'minha-conta' ? null : 'minha-conta')}>
          <p className="muted">Usuário: <strong>{sessao.usuario.nome_usuario}</strong>{sessao.usuario.email ? ` · E-mail: ${sessao.usuario.email}` : ''}</p>
          <label>Login neste aparelho</label>
          <label className="check-linha">
            <input type="radio" name="login-duracao" checked={manterConectado} onChange={() => { setManterConectado(true); localStorage.setItem(`plinweb-login-permanente-${slug}`, '1'); setAviso('Pronto! Modificação aplicada. Faça login novamente para validar.'); }} />
            Permanente — entra direto pelo link, sem logar de novo
          </label>
          <label className="check-linha">
            <input type="radio" name="login-duracao" checked={!manterConectado} onChange={() => { setManterConectado(false); localStorage.setItem(`plinweb-login-permanente-${slug}`, '0'); setAviso('Pronto! Modificação aplicada. Faça login novamente para validar.'); }} />
            A cada 24 horas — pede a senha uma vez por dia
          </label>
          <form onSubmit={(e) => { e.preventDefault(); if (!novoEmailAcesso.trim()) { setErroEmail('Informe o novo e-mail.'); return; } if (!senhaAtualEmail) { setErroEmail('Informe sua senha atual para redefinir o e-mail.'); return; } setErroEmail(''); void acao(async () => { const r = await api<{ usuario: { nome_usuario: string; email: string } }>(`/api/admin/${slug}/minha-senha`, { method: 'PUT', body: JSON.stringify({ senha_atual: senhaAtualEmail, email: novoEmailAcesso }) }, token); const novaSessao = { ...sessao, usuario: { ...sessao.usuario, nome_usuario: r.usuario.nome_usuario, email: r.usuario.email } }; setSessao(novaSessao); localStorage.setItem(chaveAdmin(slug), JSON.stringify(novaSessao)); setSenhaAtualEmail(''); }, 'E-mail de acesso atualizado.'); }}>
            <label>E-mail de acesso (para entrar e recuperar a senha)</label>
            <input type="email" value={novoEmailAcesso} onChange={(e) => setNovoEmailAcesso(e.target.value)} required />
            <label>Senha atual</label>
            <CampoSenha value={senhaAtualEmail} onChange={setSenhaAtualEmail} />
            {erroEmail && <p className="erro">{erroEmail}</p>}
            <button className="btn" type="submit">Salvar e-mail</button>
          </form>
          <button className="btn btn-secundario" type="button" onClick={() => setModalSenha(true)} style={{ marginTop: 8 }}>Redefinir senha</button>
          </SecaoSite>
        </div>
      )}
      {modalTrocarSenha && profSelecionado && (() => {
        const usuarioProf = usuariosProf.find((u) => u.profissional_id === profSelecionado.id);
        if (!usuarioProf) return null;
        const conferem = confirmarSenhaProf.length > 0 && novaSenhaProf === confirmarSenhaProf;
        return (
          <div className="modal-fundo" onClick={() => setModalTrocarSenha(false)}>
            <div className="modal" onClick={(ev) => ev.stopPropagation()}>
              <h2>Trocar senha de {profSelecionado.nome}</h2>
              <p className="muted">Escreva a senha nova e passe pra ela. A senha antiga para de funcionar na hora.</p>
              <form onSubmit={(e) => { e.preventDefault(); void acao(async () => { await api(`/api/admin/${slug}/usuarios-profissionais/${usuarioProf.id}/senha`, { method: 'PUT', body: JSON.stringify({ nova_senha: novaSenhaProf }) }, token); setModalTrocarSenha(false); }, `Senha de ${profSelecionado.nome} trocada.`); }}>
                <label>Nova senha</label>
                <CampoSenha value={novaSenhaProf} onChange={setNovaSenhaProf} required minLength={6} autoComplete="new-password" />
                <label>Confirmar nova senha</label>
                <CampoSenha value={confirmarSenhaProf} onChange={setConfirmarSenhaProf} required minLength={6} autoComplete="new-password" indicador={confirmarSenhaProf ? (conferem ? 'ok' : 'erro') : null} />
                {confirmarSenhaProf && <p className={conferem ? 'ok' : 'erro'}>{conferem ? 'As senhas conferem' : 'As senhas não conferem'}</p>}
                <div className="acoes" style={{ marginTop: 14 }}>
                  <button className="btn" type="submit" disabled={!conferem}>Salvar nova senha</button>
                  <button className="btn btn-secundario" type="button" onClick={() => setModalTrocarSenha(false)}>Cancelar</button>
                </div>
              </form>
            </div>
          </div>
        );
      })()}

      {modalCriarLogin && profSelecionado && (
        <div className="modal-fundo" onClick={() => setModalCriarLogin(false)}>
          <div className="modal" onClick={(ev) => ev.stopPropagation()}>
            <h2>Criar login de {profSelecionado.nome}</h2>
            <form onSubmit={(e) => { e.preventDefault(); void acao(async () => { await api(`/api/admin/${slug}/usuarios-profissionais`, { method: 'POST', body: JSON.stringify({ ...formUsuario, profissional_id: profSelecionado.id }) }, token); setModalCriarLogin(false); }, 'Login criado.'); }}>
              <label>Nome de usuário</label><input value={formUsuario.nome_usuario} onChange={(e) => setFormUsuario({ ...formUsuario, nome_usuario: e.target.value })} required />
              <label>E-mail</label><input type="email" value={formUsuario.email} onChange={(e) => setFormUsuario({ ...formUsuario, email: e.target.value })} required />
              <label>Senha inicial</label><CampoSenha value={formUsuario.senha} onChange={(v) => setFormUsuario({ ...formUsuario, senha: v })} required autoComplete="new-password" />
              <p className="muted">Abas que ela pode ver:</p>
              {ABAS_PROFISSIONAL.map((a) => (
                <label className="check-linha" key={a.chave}><input type="checkbox" checked={formUsuario.abas_permitidas.includes(a.chave)} onChange={(e) => setFormUsuario({ ...formUsuario, abas_permitidas: e.target.checked ? [...formUsuario.abas_permitidas, a.chave] : formUsuario.abas_permitidas.filter((x) => x !== a.chave) })} /> {a.rotulo}</label>
              ))}
              <label className="check-linha"><input type="checkbox" checked={formUsuario.pode_ver_outros_profissionais} onChange={(e) => setFormUsuario({ ...formUsuario, pode_ver_outros_profissionais: e.target.checked })} /> Pode ver outros profissionais (agenda e financeiro de todos)</label>
              <div className="acoes" style={{ marginTop: 14 }}>
                <button className="btn" type="submit">Criar login</button>
                <button className="btn btn-secundario" type="button" onClick={() => setModalCriarLogin(false)}>Cancelar</button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ModalRedefinirSenha
        aberto={modalSenha}
        aoFechar={() => setModalSenha(false)}
        nomeUsuarioAtual={sessao.usuario.nome_usuario}
        emailAtual={sessao.usuario.email ?? ''}
        aoSalvar={async (dados) => {
          const r = await api<{ usuario: { nome_usuario: string; email: string } }>(`/api/admin/${slug}/minha-senha`, { method: 'PUT', body: JSON.stringify(dados) }, token);
          const novaSessao = { ...sessao, usuario: { ...sessao.usuario, nome_usuario: r.usuario.nome_usuario, email: r.usuario.email } };
          localStorage.setItem(chaveAdmin(slug), JSON.stringify(novaSessao));
          setSessao(novaSessao);
          setAviso('Senha redefinida. Use a nova senha no próximo login.');
        }}
      />

      {aba === 'site' && !master && (
        <div className="card">
          <h2>Site do salão</h2>
          {!siteCarregado ? (
            <p className="muted">Carregando…</p>
          ) : !siteAtivo ? (
            <p className="muted">Este salão ainda não tem site ativo.</p>
          ) : (
            <>
              <p>Endereço do site: <strong>pw.tec.br/{slug}/site</strong> · <a href={`/${slug}/site`} target="_blank" rel="noreferrer">Ver o site</a></p>
              <p className="muted">Modelo atual: {formSite.tema === 'c' ? 'Minimalista' : formSite.tema === 'd' ? 'Preto moderno' : formSite.tema === 'e' ? 'Academia' : 'Elegante'}. A edição do site é feita pelo responsável do salão.</p>
            </>
          )}
        </div>
      )}

      {aba === 'site' && master && (
        <div className="card">
          {(() => {
            if (!dominioInfo?.dominio || dominioInfo.tipo !== 'plinweb' || dominioInfo.pendente || !dominioInfo.vencimento) return null;
            const dias = Math.ceil((Date.parse(`${dominioInfo.vencimento}T12:00:00`) - Date.now()) / 86_400_000);
            if (dias > 30) return null;
            const venc = new Date(`${dominioInfo.vencimento}T12:00:00`).toLocaleDateString('pt-BR');
            const urgente = dias <= 14;
            return (
              <div className="card" style={{ marginBottom: 16, borderColor: urgente ? '#DC2626' : '#F59E0B', background: urgente ? '#FEF2F2' : '#FFFBEB' }}>
                <strong style={{ color: urgente ? '#DC2626' : '#92400E' }}>
                  {dias <= 0 ? `Seu domínio ${dominioInfo.dominio} venceu! Renove agora para não perder o endereço do seu site.` : urgente ? `Faltam só ${dias} ${dias === 1 ? 'dia' : 'dias'} para vencer seu domínio ${dominioInfo.dominio} (${venc})! Renove para não perder.` : `Último mês antes de vencer seu domínio ${dominioInfo.dominio} (${venc}). Renove para não perder o endereço do seu site.`}
                </strong>
                <p className="muted">A renovação de 1 ano (R$ 40,00) já está na sua mensalidade deste mês.</p>
                <button className="btn" onClick={() => setAba('pagamento')}>Renovar agora</button>
              </div>
            );
          })()}
          <h2>Site do salão</h2>
          {!siteCarregado ? (
            <p className="muted">Carregando…</p>
          ) : !siteAtivo ? (
            <>
              <p>Seu salão ainda não tem site. Com o adicional de <strong>R$ 9,90/mês</strong>, você ganha uma página completa em <strong>pw.tec.br/{slug}/site</strong>, com suas fotos, serviços, preços e botão de agendar, ótima para colocar na bio do Instagram e aparecer nas buscas do Google.</p>
              <p className="muted">Para ativar, fale com o suporte na aba Suporte. O valor entra na sua mensalidade.</p>
            </>
          ) : (
            <>
            {siteBloqueado && (
              <div className="card" style={{ borderColor: '#DC2626', background: '#FEF2F2' }}>
                <strong>Site bloqueado por pendência de pagamento.</strong> Regularize na aba Pagamento para o site voltar ao ar. O agendamento das suas clientes segue funcionando normalmente.
              </div>
            )}
            <form onSubmit={(e) => { e.preventDefault(); void acao(async () => { await api(`/api/admin/${slug}/site`, { method: 'PUT', body: JSON.stringify(formSite) }, token); }, 'Site salvo.'); }}>
              <p className="muted">Endereço do seu site: <strong>pw.tec.br/{slug}/site</strong> · <a href={`/${slug}/site`} target="_blank" rel="noreferrer">Ver como ficou</a></p>
              <div className="subabas-conteudo">
                <button type="button" className={subAbaSite === 'editar' ? 'ativa' : ''} onClick={() => setSubAbaSite('editar')}>Editar</button>
                <button type="button" className={subAbaSite === 'dominio-modelo' ? 'ativa' : ''} onClick={() => setSubAbaSite('dominio-modelo')}>Domínio e modelo</button>
              </div>
              {subAbaSite === 'editar' && (
                <p className="muted">Toque numa seção para abrir e editar — cada seção tem seu botão <strong>Salvar</strong>. As seções marcadas como <strong>opcionais</strong> só aparecem no site quando têm conteúdo (foto, texto ou itens) — sem conteúdo, elas somem do site. As seções estão na mesma ordem em que aparecem no site.</p>
              )}
              {subAbaSite === 'dominio-modelo' && (<>
              <SecaoSite titulo="Domínio" aberta={secaoSiteAberta === 'dominio'} aoAlternar={() => setSecaoSiteAberta(secaoSiteAberta === 'dominio' ? null : 'dominio')}>
                <p className="muted">Domínio é o endereço do seu site na internet. Hoje ele é <strong>{dominioInfo?.endereco_atual ?? `pw.tec.br/${slug}/site`}</strong>. Com domínio próprio, ele fica com o seu nome (ex.: salaodamaria.com.br), mais profissional para divulgar.</p>
                {dominioInfo?.dominio ? (
                  <p>{dominioInfo.tipo === 'plinweb' ? (dominioInfo.pendente ? <>Domínio <strong>{dominioInfo.dominio}</strong> reservado — o registro de 1 ano (R$ 40,00) está na sua mensalidade. Assim que o pagamento for confirmado, registramos no seu nome.</> : <>Domínio <strong>{dominioInfo.dominio}</strong> ativo até {dominioInfo.vencimento ? new Date(`${dominioInfo.vencimento}T12:00:00`).toLocaleDateString('pt-BR') : ''}. Avisamos no WhatsApp antes de vencer para renovar.</>) : <>Domínio <strong>{dominioInfo.dominio}</strong> — a PlinWeb configura seu site nesse endereço.</>}</p>
                ) : (
                  <>
                    <label className="check-linha">
                      <input type="radio" name="dominio-tipo" checked={dominioTipo === 'plinweb'} onChange={() => setDominioTipo('plinweb')} />
                      Quero meu domínio — a PlinWeb registra para mim (+R$ 40,00/ano na mensalidade)
                    </label>
                    <label className="check-linha">
                      <input type="radio" name="dominio-tipo" checked={dominioTipo === 'proprio'} onChange={() => setDominioTipo('proprio')} />
                      Já tenho um domínio — a PlinWeb coloca meu site nele (sem custo)
                    </label>
                    <label>{dominioTipo === 'plinweb' ? 'Domínio que você quer' : 'Seu domínio'}</label>
                    <input value={dominioNome} onChange={(e) => setDominioNome(e.target.value)} placeholder="Ex.: salaodamaria.com.br" />
                    <div className="acoes" style={{ marginTop: 8 }}>
                      <button type="button" className="btn" onClick={() => acao(async () => { await api(`/api/admin/${slug}/dominio`, { method: 'POST', body: JSON.stringify({ dominio: dominioNome.trim().toLowerCase(), tipo: dominioTipo }) }, token); setDominioInfo(await api(`/api/admin/${slug}/dominio`, {}, token)); }, dominioTipo === 'plinweb' ? 'Domínio reservado! O registro de 1 ano entrou na sua mensalidade — enviamos os detalhes no seu WhatsApp.' : 'Domínio salvo! Vamos configurar seu site nesse endereço.')}>Salvar domínio</button>
                    </div>
                  </>
                )}
                            </SecaoSite>
              <SecaoSite titulo="Modelo do site" aberta={secaoSiteAberta === 'modelo-do-site'} aoAlternar={() => setSecaoSiteAberta(secaoSiteAberta === 'modelo-do-site' ? null : 'modelo-do-site')}>
              <div className="temas-site">
                {([['a', 'Elegante', 'Foto grande, visual de revista'], ['c', 'Minimalista', 'Limpo e suave, preços em cardápio'], ['d', 'Preto moderno', 'Estilo barbearia atual, fundo preto'], ['e', 'Academia', 'Artes marciais: modalidades, grade de horários e aula experimental']] as const).map(([valor, nome, desc]) => (
                  <button key={valor} type="button" className={`tema-site-opcao tema-${valor}${formSite.tema === valor ? ' selecionado' : ''}`} onClick={() => { setFormSite({ ...formSite, tema: valor }); void acao(async () => { await api(`/api/admin/${slug}/site`, { method: 'PUT', body: JSON.stringify({ tema: valor }) }, token); }, 'Modelo do site salvo.'); }}>
                    <span className="tema-site-amostra" aria-hidden="true" />
                    <strong>{nome}</strong>
                    <small>{desc}</small>
                  </button>
                ))}
              </div>
                            </SecaoSite>
              </>)}
              {subAbaSite === 'editar' && (<>
              <SecaoSite titulo="Capa" aberta={secaoSiteAberta === 'capa'} aoAlternar={() => setSecaoSiteAberta(secaoSiteAberta === 'capa' ? null : 'capa')} aoSalvar={() => void acao(async () => { await api(`/api/admin/${slug}/site`, { method: 'PUT', body: JSON.stringify(formSite) }, token); }, 'Salvo.')} salvando={ocupado}>
                <div className="capa-colunas">
                  <div className="capa-coluna">
                    <CampoImagem rotulo="Foto de capa" valor={formSite.foto_capa_url} aoMudar={(v) => setFormSite({ ...formSite, foto_capa_url: v })} aoEnviar={enviarImagem} />
                  </div>
                  <div className="capa-coluna capa-coluna-direita">
                    <div className="capa-campos">
                      <label>Frase da capa (abaixo do nome do salão)</label>
                      <input value={formSite.titulo} onChange={(e) => setFormSite({ ...formSite, titulo: e.target.value })} placeholder="Agende seu horário online, em menos de um minuto." />
                    </div>
                    <div className="preview-bloco">
                      <button type="button" className="btn btn-secundario" onClick={() => setPreviewCapa(true)}>Ver preview</button>
                      <p className="preview-legenda">Preview: veja como fica no site.</p>
                    </div>
                  </div>
                </div>
                {previewCapa && (() => {
                  const capasPadrao: Record<string, string> = { e: 'https://mvfrgywpmpwwblkxyrci.supabase.co/storage/v1/object/public/imagens/39acb681-dfaf-4021-9423-693b72e8fe4b/1796680713941-c11a8a53.jpg', a: 'https://mvfrgywpmpwwblkxyrci.supabase.co/storage/v1/object/public/imagens/39acb681-dfaf-4021-9423-693b72e8fe4b/1796680710441-f003b774.jpg', c: 'https://mvfrgywpmpwwblkxyrci.supabase.co/storage/v1/object/public/imagens/39acb681-dfaf-4021-9423-693b72e8fe4b/1796680712555-2f28a475.jpg', d: 'https://mvfrgywpmpwwblkxyrci.supabase.co/storage/v1/object/public/imagens/39acb681-dfaf-4021-9423-693b72e8fe4b/1796680713941-c11a8a53.jpg' };
                  const img = formSite.foto_capa_url || capasPadrao[formSite.tema];
                  const nome = empresaPublica?.nome_exibicao ?? perfil.nome_exibicao ?? slug;
                  const frase = formSite.titulo || (formSite.tema === 'e' ? 'Modalidades para todas as idades. Agende sua aula experimental e venha treinar com a gente.' : 'Agende seu horário online, em menos de um minuto.');
                  const corBotao = empresaPublica?.cor_primaria ?? perfil.cor_primaria ?? '#7C3AED';
                  const conteudo = (
                    <div className={`preview-escala site-tema-${formSite.tema}`} style={{ '--cor-primaria': corBotao, '--cor-secundaria': empresaPublica?.cor_secundaria ?? perfil.cor_secundaria ?? corBotao } as React.CSSProperties}>
                      <div className="site-topo"><strong>{nome}</strong></div>
                      <header className="site-capa">
                        <img className="site-capa-img" src={img} alt="" />
                        <div className="site-capa-conteudo">
                          {empresaPublica?.imagem_url && <img className="site-logo" src={empresaPublica.imagem_url} alt={nome} />}
                          <h1>{nome}</h1>
                          <p>{frase}</p>
                          {formSite.avaliacao && <p className="site-avaliacao">★ {formSite.avaliacao} · avaliação {formSite.tema === 'e' ? 'dos nossos alunos' : 'das nossas clientes'}</p>}
                          <span className="btn btn-grande">{formSite.tema === 'e' ? 'Agendar aula experimental' : 'Agendar agora'}</span>
                        </div>
                      </header>
                    </div>
                  );
                  return (
                    <div className="modal-fundo" onClick={() => setPreviewCapa(false)}>
                      <div className="modal modal-preview-capa" onClick={(e) => e.stopPropagation()}>
                        <h2>Preview da capa</h2>
                        <p className="muted">É assim que a foto aparece no site. Se cortar o rosto ou ficar estranha, feche e troque a imagem.</p>
                        <h3>No computador</h3>
                        <div className="preview-desktop">{conteudo}</div>
                        <h3 style={{ marginTop: 16 }}>No celular</h3>
                        <div className="preview-celular">{conteudo}</div>
                        <div className="acoes" style={{ marginTop: 16 }}>
                          <button type="button" className="btn" onClick={() => setPreviewCapa(false)}>Fechar</button>
                        </div>
                      </div>
                    </div>
                  );
                })()}
</SecaoSite>
              <SecaoSite titulo="Sobre nós" aberta={secaoSiteAberta === 'sobre-n-s'} aoAlternar={() => setSecaoSiteAberta(secaoSiteAberta === 'sobre-n-s' ? null : 'sobre-n-s')} aoSalvar={() => void acao(async () => { await api(`/api/admin/${slug}/site`, { method: 'PUT', body: JSON.stringify(formSite) }, token); }, 'Salvo.')} salvando={ocupado}>
<div className="capa-colunas">
                  <div className="capa-coluna">
                    <CampoImagem rotulo="Foto da fachada (seção Sobre nós)" valor={formSite.foto_fachada_url} aoMudar={(v) => setFormSite({ ...formSite, foto_fachada_url: v })} aoEnviar={enviarImagem} />
                  </div>
                  <div className="capa-coluna capa-coluna-direita">
                    <div className="capa-campos">
                      <label>Sobre nós: título</label>
                      <input value={formSite.sobre_titulo} onChange={(e) => setFormSite({ ...formSite, sobre_titulo: e.target.value })} placeholder="Ex.: Nossa história (se vazio, entra o texto do modelo)" />
                      <label>Sobre nós: texto</label>
                      <textarea value={formSite.sobre} onChange={(e) => setFormSite({ ...formSite, sobre: e.target.value })} rows={5} placeholder="Conte um pouco sobre seu salão, sua especialidade, seu diferencial… (se vazio, entra o texto do modelo)" />
                    </div>
                    <div className="preview-bloco">
                      <button type="button" className="btn btn-secundario" onClick={() => setPreviewSobre(true)}>Ver preview</button>
                      <p className="preview-legenda">Preview: veja como fica no site.</p>
                    </div>
                  </div>
                </div>
                {previewSobre && (() => {
                  const padrao: Record<string, { titulo: string; texto: string }> = {
                    a: { titulo: 'Nossa história', texto: 'Nascemos do desejo de cuidar da beleza de cada cliente com carinho, técnica e atenção aos detalhes. Aqui, cada atendimento é pensado para você se sentir bem, confiante e renovada. Venha nos conhecer: será um prazer receber você.' },
                    c: { titulo: 'Sobre nós', texto: 'Um espaço feito para você relaxar e se cuidar. Trabalhamos com produtos de qualidade e um atendimento próximo, do jeitinho que você merece. Agende seu horário e venha nos visitar.' },
                    d: { titulo: 'Quem somos', texto: 'Estilo, atitude e técnica. Somos apaixonadas pelo que fazemos e levamos cada detalhe a sério para entregar o resultado que você procura. Chega mais: seu próximo visual começa aqui.' },
                    e: { titulo: 'A academia', texto: 'Aqui o treino é sério e o ambiente é de família. Turmas para iniciantes e avançados, professores que acompanham sua evolução de perto e um tatame onde respeito vem antes de tudo. Agende sua aula experimental e venha sentir o clima.' },
                  };
                  const foto = formSite.foto_fachada_url || (formSite.tema === 'e' ? formSite.foto_capa_url : '');
                  const conteudo = (
                    <div className={`preview-escala site-tema-${formSite.tema}`} style={{ '--cor-primaria': empresaPublica?.cor_primaria ?? perfil.cor_primaria ?? '#7C3AED', '--cor-secundaria': empresaPublica?.cor_secundaria ?? perfil.cor_secundaria ?? '#7C3AED' } as React.CSSProperties}>
                      <main className="site-corpo">
                        <section>
                          <div className="site-sobre-nos">
                            {foto && <img src={foto} alt="" />}
                            <div className="site-sobre-texto">
                              <h2>{formSite.sobre_titulo || padrao[formSite.tema].titulo}</h2>
                              <p style={{ whiteSpace: 'pre-line' }}>{formSite.sobre || padrao[formSite.tema].texto}</p>
                            </div>
                          </div>
                        </section>
                      </main>
                    </div>
                  );
                  return (
                    <div className="modal-fundo" onClick={() => setPreviewSobre(false)}>
                      <div className="modal modal-preview-capa" onClick={(e) => e.stopPropagation()}>
                        <h2>Preview do Sobre nós</h2>
                        <h3>No computador</h3>
                        <div className="preview-desktop preview-sobre">{conteudo}</div>
                        <h3 style={{ marginTop: 16 }}>No celular</h3>
                        <div className="preview-celular preview-sobre-cel">{conteudo}</div>
                        <div className="acoes" style={{ marginTop: 16 }}>
                          <button type="button" className="btn btn-secundario" onClick={() => setPreviewSobre(false)}>Fechar</button>
                        </div>
                      </div>
                    </div>
                  );
                })()}
                            </SecaoSite>
              <SecaoSite titulo="Promoções" opcional aberta={secaoSiteAberta === 'promocoes'} aoAlternar={() => setSecaoSiteAberta(secaoSiteAberta === 'promocoes' ? null : 'promocoes')} aoSalvar={() => void acao(async () => { await api(`/api/admin/${slug}/site`, { method: 'PUT', body: JSON.stringify(formSite) }, token); }, 'Salvo.')} salvando={ocupado}>
              <label className="check-linha">
                <input type="checkbox" checked={formSite.promocoes_ativo} onChange={(e) => void alternarComponenteSite('promocoes_ativo', e.target.checked)} />
                Mostrar promoções no site
              </label>
              {promocoesSite.map((p) => (
                <div key={p.id} className="linha">
                  <div>
                    <div><strong>{p.titulo}</strong> · {p.servico_nome}</div>
                    <div className="muted">{p.descricao} · {formatarPreco(p.preco_promocional)}</div>
                  </div>
                  <button className="btn btn-perigo" type="button" onClick={() => void acao(async () => { await api(`/api/admin/${slug}/site/promocoes/${p.id}`, { method: 'DELETE' }, token); await recarregarComponentesSite(); }, 'Promoção removida.')}>Remover</button>
                </div>
              ))}
              <div className="grade-campos grade-2">
                <div>
                  <label>Serviço em promoção</label>
                  <select value={formPromocao.servico_id} onChange={(e) => setFormPromocao({ ...formPromocao, servico_id: e.target.value })}>
                    <option value="">Escolha o serviço…</option>
                    {servicos.map((s) => <option key={s.id} value={s.id}>{s.nome}</option>)}
                  </select>
                </div>
                <div><label>Preço especial (R$)</label><input inputMode="decimal" value={formPromocao.preco} onChange={(e) => setFormPromocao({ ...formPromocao, preco: e.target.value })} placeholder="Ex.: 35,00" /></div>
              </div>
              <label>Título da promoção</label>
              <input value={formPromocao.titulo} onChange={(e) => setFormPromocao({ ...formPromocao, titulo: e.target.value })} placeholder="Ex.: Terça da Escova" />
              <label>Descrição da promoção</label>
              <input value={formPromocao.descricao} onChange={(e) => setFormPromocao({ ...formPromocao, descricao: e.target.value })} placeholder="Ex.: Toda terça, preço especial para sair pronta para a semana." />
              <button className="btn btn-secundario" type="button" onClick={() => void acao(async () => {
                if (!formPromocao.servico_id || !formPromocao.titulo.trim()) throw new Error('Escolha o serviço e escreva o título da promoção.');
                const preco = Number(formPromocao.preco.replace(/\./g, '').replace(',', '.'));
                if (!Number.isFinite(preco) || preco < 0) throw new Error('Informe o preço especial da promoção.');
                await api(`/api/admin/${slug}/site/promocoes`, { method: 'POST', body: JSON.stringify({ servico_id: formPromocao.servico_id, titulo: formPromocao.titulo.trim(), descricao: formPromocao.descricao.trim(), preco_promocional: preco }) }, token);
                setFormPromocao({ servico_id: '', titulo: '', descricao: '', preco: '' });
                await recarregarComponentesSite();
              }, 'Promoção adicionada.')}>Adicionar promoção</button>
              {botaoPreviewSecao('promocoes')}

                            </SecaoSite>
              <SecaoSite titulo="Combos" opcional aberta={secaoSiteAberta === 'combos'} aoAlternar={() => setSecaoSiteAberta(secaoSiteAberta === 'combos' ? null : 'combos')} aoSalvar={() => void acao(async () => { await api(`/api/admin/${slug}/site`, { method: 'PUT', body: JSON.stringify(formSite) }, token); }, 'Salvo.')} salvando={ocupado}>
              <label className="check-linha">
                <input type="checkbox" checked={formSite.combos_ativo} onChange={(e) => void alternarComponenteSite('combos_ativo', e.target.checked)} />
                Mostrar combos no site
              </label>
              {combosSite.map((c) => (
                <div key={c.id} className="linha">
                  <div>
                    <div><strong>{c.titulo}</strong> · {formatarPreco(c.preco)}</div>
                    <div className="muted">{c.servicos.map((s) => s.nome).join(' + ')}{c.descricao ? ` · ${c.descricao}` : ''}</div>
                  </div>
                  <button className="btn btn-perigo" type="button" onClick={() => void acao(async () => { await api(`/api/admin/${slug}/site/combos/${c.id}`, { method: 'DELETE' }, token); await recarregarComponentesSite(); }, 'Combo removido.')}>Remover</button>
                </div>
              ))}
              <label>Título do combo</label>
              <input value={formCombo.titulo} onChange={(e) => setFormCombo({ ...formCombo, titulo: e.target.value })} placeholder="Ex.: Mãos e pés completos" />
              <label>Descrição do combo</label>
              <input value={formCombo.descricao} onChange={(e) => setFormCombo({ ...formCombo, descricao: e.target.value })} placeholder="Ex.: Manicure e pedicure no mesmo horário, com esmaltação incluída." />
              <label>Serviços do combo</label>
              <select value="" onChange={(e) => { const id = e.target.value; if (id && !formCombo.servico_ids.includes(id)) setFormCombo({ ...formCombo, servico_ids: [...formCombo.servico_ids, id] }); }}>
                <option value="">Adicionar serviço…</option>
                {servicos.filter((s) => !formCombo.servico_ids.includes(s.id)).map((s) => <option key={s.id} value={s.id}>{s.nome}</option>)}
              </select>
              {formCombo.servico_ids.length > 0 && (
                <div className="chips">
                  {formCombo.servico_ids.map((id) => (
                    <span key={id} className="chip">{servicos.find((s) => s.id === id)?.nome ?? 'Serviço'} <button type="button" aria-label="Tirar serviço do combo" onClick={() => setFormCombo({ ...formCombo, servico_ids: formCombo.servico_ids.filter((x) => x !== id) })}>×</button></span>
                  ))}
                </div>
              )}
              <label>Preço do combo (R$)</label>
              <input inputMode="decimal" value={formCombo.preco} onChange={(e) => setFormCombo({ ...formCombo, preco: e.target.value })} placeholder="Ex.: 65,00" />
              <button className="btn btn-secundario" type="button" onClick={() => void acao(async () => {
                if (!formCombo.titulo.trim() || formCombo.servico_ids.length === 0) throw new Error('Escreva o título e adicione pelo menos um serviço ao combo.');
                const preco = Number(formCombo.preco.replace(/\./g, '').replace(',', '.'));
                if (!Number.isFinite(preco) || preco < 0) throw new Error('Informe o preço do combo.');
                await api(`/api/admin/${slug}/site/combos`, { method: 'POST', body: JSON.stringify({ titulo: formCombo.titulo.trim(), descricao: formCombo.descricao.trim(), preco, servico_ids: formCombo.servico_ids }) }, token);
                setFormCombo({ titulo: '', descricao: '', preco: '', servico_ids: [] });
                await recarregarComponentesSite();
              }, 'Combo adicionado.')}>Adicionar combo</button>
              {botaoPreviewSecao('combos')}

                            </SecaoSite>
              <SecaoSite titulo="Destaques do Instagram" opcional aberta={secaoSiteAberta === 'destaques-do-instagram'} aoAlternar={() => setSecaoSiteAberta(secaoSiteAberta === 'destaques-do-instagram' ? null : 'destaques-do-instagram')} aoSalvar={() => void acao(async () => { await api(`/api/admin/${slug}/site`, { method: 'PUT', body: JSON.stringify(formSite) }, token); }, 'Salvo.')} salvando={ocupado}>
              <label className="check-linha">
                <input type="checkbox" checked={formSite.destaques_ativo} onChange={(e) => void alternarComponenteSite('destaques_ativo', e.target.checked)} />
                Mostrar destaques do Instagram no site
              </label>
              {destaquesSite.map((d) => (
                <div key={d.id} className="linha">
                  <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
                    <img src={d.imagem_url} alt="" style={{ width: 48, height: 48, objectFit: 'cover', borderRadius: 10 }} />
                    <div>
                      <div>{d.legenda || '(sem legenda)'}</div>
                      <div className="muted">{d.categoria || 'Sem categoria'}{d.link ? ' · com link do post' : ''}</div>
                    </div>
                  </div>
                  <button className="btn btn-perigo" type="button" onClick={() => void acao(async () => { await api(`/api/admin/${slug}/site/destaques/${d.id}`, { method: 'DELETE' }, token); await recarregarComponentesSite(); }, 'Destaque removido.')}>Remover</button>
                </div>
              ))}
              <div className="capa-colunas">
                <div className="capa-coluna">
                  <CampoImagem rotulo="Foto do destaque" valor={formDestaque.imagem_url} aoMudar={(v) => setFormDestaque({ ...formDestaque, imagem_url: v })} aoEnviar={enviarImagem} />
                </div>
                <div className="capa-coluna capa-coluna-direita">
                  <div className="capa-campos">
                    <div className="grade-campos grade-2">
                      <div><label>Categoria (vira filtro no site)</label><input value={formDestaque.categoria} onChange={(e) => setFormDestaque({ ...formDestaque, categoria: e.target.value })} placeholder="Ex.: Cabelos" list="categorias-destaques" /><datalist id="categorias-destaques">{[...new Set(destaquesSite.map((d) => d.categoria).filter(Boolean))].map((c) => <option key={c} value={c} />)}</datalist></div>
                      <div><label>Link da postagem no Instagram</label><input value={formDestaque.link} onChange={(e) => setFormDestaque({ ...formDestaque, link: e.target.value })} placeholder="https://instagram.com/p/…" /></div>
                    </div>
                    <label>Legenda</label>
                    <input value={formDestaque.legenda} onChange={(e) => setFormDestaque({ ...formDestaque, legenda: e.target.value })} placeholder="Ex.: Mechas iluminadas com acabamento natural" />
                    <button className="btn btn-secundario" type="button" style={{ marginTop: 10 }} onClick={() => void acao(async () => {
                      if (!formDestaque.imagem_url) throw new Error('Envie a foto do destaque.');
                      await api(`/api/admin/${slug}/site/destaques`, { method: 'POST', body: JSON.stringify({ imagem_url: formDestaque.imagem_url, categoria: formDestaque.categoria.trim(), legenda: formDestaque.legenda.trim(), link: formDestaque.link.trim() }) }, token);
                      setFormDestaque({ imagem_url: '', categoria: '', legenda: '', link: '' });
                      await recarregarComponentesSite();
                    }, 'Destaque adicionado.')}>Adicionar destaque</button>
                  </div>
                    {botaoPreviewSecao('destaques')}
                  </div>
                </div>

                            </SecaoSite>
              <SecaoSite titulo="Fotos do trabalho" opcional aberta={secaoSiteAberta === 'fotos-do-trabalho'} aoAlternar={() => setSecaoSiteAberta(secaoSiteAberta === 'fotos-do-trabalho' ? null : 'fotos-do-trabalho')} aoSalvar={() => void acao(async () => { await api(`/api/admin/${slug}/site`, { method: 'PUT', body: JSON.stringify(formSite) }, token); }, 'Salvo.')} salvando={ocupado}>
<div className="capa-colunas">
                <div className="capa-coluna">
                  <p className="muted">Até 8 fotos do seu trabalho.</p>
                  {formSite.fotos.map((f, i) => (
                    <div key={i}>
                      <CampoImagem rotulo={`Foto ${i + 1}`} valor={f} aoMudar={(v) => setFormSite({ ...formSite, fotos: v ? formSite.fotos.map((x, j) => (j === i ? v : x)) : formSite.fotos.filter((_, j) => j !== i) })} aoEnviar={enviarImagem} />
                    </div>
                  ))}
                  {formSite.fotos.length < 8 && (
                    <button className="btn btn-secundario" type="button" onClick={() => setFormSite({ ...formSite, fotos: [...formSite.fotos, ''] })}>Adicionar foto</button>
                  )}
                </div>
                <div className="capa-coluna capa-coluna-direita">
                  <div className="capa-campos">{botaoPreviewSecao('fotos')}</div>
                </div>
              </div>
                            </SecaoSite>
              <SecaoSite titulo="Depoimentos" opcional aberta={secaoSiteAberta === 'depoimentos'} aoAlternar={() => setSecaoSiteAberta(secaoSiteAberta === 'depoimentos' ? null : 'depoimentos')} aoSalvar={() => void acao(async () => { await api(`/api/admin/${slug}/site`, { method: 'PUT', body: JSON.stringify(formSite) }, token); }, 'Salvo.')} salvando={ocupado}>
<p className="muted">Até 6 depoimentos.</p>
              <div className="grade-campos grade-2">
                <div><label>Avaliação das clientes (ex.: 4,9)</label><input value={formSite.avaliacao} onChange={(e) => setFormSite({ ...formSite, avaliacao: e.target.value })} placeholder="Deixe vazio pra não mostrar" /></div>
              </div>
              {formSite.depoimentos.map((d, i) => (
                <div key={i} style={{ display: 'flex', gap: 8, alignItems: 'flex-end' }}>
                  <div style={{ flex: 1 }}>
                    <input value={d.nome} placeholder="Nome da cliente" onChange={(e) => setFormSite({ ...formSite, depoimentos: formSite.depoimentos.map((x, j) => (j === i ? { ...x, nome: e.target.value } : x)) })} />
                    <input value={d.texto} placeholder="O que ela disse" onChange={(e) => setFormSite({ ...formSite, depoimentos: formSite.depoimentos.map((x, j) => (j === i ? { ...x, texto: e.target.value } : x)) })} />
                    <CampoImagem rotulo="Foto da cliente (opcional)" valor={d.foto_url ?? ''} aoMudar={(v) => setFormSite({ ...formSite, depoimentos: formSite.depoimentos.map((x, j) => (j === i ? { ...x, foto_url: v } : x)) })} aoEnviar={enviarImagem} />
                  </div>
                  <button className="btn btn-perigo" type="button" onClick={() => setFormSite({ ...formSite, depoimentos: formSite.depoimentos.filter((_, j) => j !== i) })}>Remover</button>
                </div>
              ))}
              {formSite.depoimentos.length < 6 && (
                <button className="btn btn-secundario" type="button" onClick={() => setFormSite({ ...formSite, depoimentos: [...formSite.depoimentos, { nome: '', texto: '' }] })}>Adicionar depoimento</button>
              )}
              {botaoPreviewSecao('depoimentos')}
                            </SecaoSite>
              <SecaoSite titulo="Horário de atendimento" aberta={secaoSiteAberta === 'horario-de-atendimento'} aoAlternar={() => setSecaoSiteAberta(secaoSiteAberta === 'horario-de-atendimento' ? null : 'horario-de-atendimento')} aoSalvar={() => void acao(async () => { await api(`/api/admin/${slug}/site`, { method: 'PUT', body: JSON.stringify(formSite) }, token); }, 'Salvo.')} salvando={ocupado}>
<p className="muted">Aparece no rodapé do site. Quem manda nos horários de agendamento é o horário de cada profissional (aba Equipe).</p>
              {formSite.horarios_funcionamento.map((h, i) => (
                <div key={h.dia_semana} style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                  <label className="check-linha" style={{ minWidth: 150 }}>
                    <input type="checkbox" checked={h.aberto} onChange={(e) => setFormSite({ ...formSite, horarios_funcionamento: formSite.horarios_funcionamento.map((x, j) => (j === i ? { ...x, aberto: e.target.checked } : x)) })} />
                    {['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'][h.dia_semana]}
                  </label>
                  {h.aberto ? (
                    <>
                      <input type="time" value={h.abre} onChange={(e) => setFormSite({ ...formSite, horarios_funcionamento: formSite.horarios_funcionamento.map((x, j) => (j === i ? { ...x, abre: e.target.value } : x)) })} />
                      <span>às</span>
                      <input type="time" value={h.fecha} onChange={(e) => setFormSite({ ...formSite, horarios_funcionamento: formSite.horarios_funcionamento.map((x, j) => (j === i ? { ...x, fecha: e.target.value } : x)) })} />
                    </>
                  ) : <span className="muted">Fechado</span>}
                </div>
              ))}
              <p className="muted">Dias seguidos com o mesmo horário aparecem juntos no site, tipo "Segunda a sexta: 09:00–18:00".</p>
              {botaoPreviewSecao('horario')}
                            </SecaoSite>
              <SecaoSite titulo="Redes sociais e endereço" aberta={secaoSiteAberta === 'redes-sociais-e-endereco'} aoAlternar={() => setSecaoSiteAberta(secaoSiteAberta === 'redes-sociais-e-endereco' ? null : 'redes-sociais-e-endereco')} aoSalvar={() => void acao(async () => { await api(`/api/admin/${slug}/site`, { method: 'PUT', body: JSON.stringify(formSite) }, token); }, 'Salvo.')} salvando={ocupado}>
<p className="muted">Aparecem no rodapé do site, só as preenchidas.</p>
              <div className="grade-campos grade-2">
                <div><label>Instagram (ex.: @seusalao)</label><input value={formSite.instagram} onChange={(e) => setFormSite({ ...formSite, instagram: e.target.value })} /></div>
                <div><label>Facebook (ex.: @seusalao)</label><input value={formSite.facebook} onChange={(e) => setFormSite({ ...formSite, facebook: e.target.value })} /></div>
                <div><label>TikTok (ex.: @seusalao)</label><input value={formSite.tiktok} onChange={(e) => setFormSite({ ...formSite, tiktok: e.target.value })} /></div>
                <div><label>YouTube (ex.: @seusalao)</label><input value={formSite.youtube} onChange={(e) => setFormSite({ ...formSite, youtube: e.target.value })} /></div>
              </div>
              <div className="grade-campos grade-2">
                <div><label>Endereço (rodapé do site)</label><input value={formSite.endereco} onChange={(e) => setFormSite({ ...formSite, endereco: e.target.value })} /></div>
              </div>
              {botaoPreviewSecao('redes')}
                            </SecaoSite>
              {modalPreviewSecao()}
              <p className="muted">Os serviços, preços, profissionais e horários do site vêm automaticamente do que você já cadastrou aqui no admin. O modelo muda só o visual, o endereço do site continua o mesmo.</p>
              </>)}
            </form>
            </>
          )}
        </div>
      )}

      {aba === 'suporte' && (
        <div className="card">
          <h2>Suporte</h2>
          {!suporteCategoria && (
            <>
              <p className="muted">Vamos resolver juntos. Toque em <strong>Iniciar atendimento</strong> e escolha o tipo da sua dúvida — na maioria dos casos, um vídeo curtinho resolve na hora.</p>
              <div className="acoes" style={{ marginTop: 10 }}>
                <button className="btn" onClick={() => setSuporteCategoria('menu')}>Iniciar atendimento</button>
              </div>
            </>
          )}
          {suporteCategoria === 'menu' && (
            <>
              <p><strong>Sua dúvida é sobre o quê?</strong></p>
              <div className="abas" style={{ flexWrap: 'wrap' }}>
                <button onClick={() => setSuporteCategoria('painel')}>Como usar o painel (admin)</button>
                <button onClick={() => setSuporteCategoria('problema')}>Problema: algo não funciona</button>
                <button onClick={() => { setSuporteCategoria('painel'); setSuporteAba('pagamento'); setSuporteTopico(''); setSuporteResposta(''); }}>Pagamentos e mensalidade</button>
                <button onClick={() => { setSuporteCategoria('painel'); setSuporteAba('whatsapp'); setSuporteTopico(''); setSuporteResposta(''); }}>WhatsApp e mensagens</button>
                <button onClick={() => setSuporteCategoria('adicional')}>Adicionar serviço adicional</button>
                <button onClick={() => setSuporteCategoria('tecnico')}>Falar com o técnico</button>
              </div>
            </>
          )}
          {suporteCategoria === 'adicional' && (
            <div style={{ marginTop: 14 }}>
              <p><strong>Adicionar serviço adicional</strong></p>
              {perfil?.plano === 'basico' ? (
                <>
                  <p className="muted">No seu plano Básico entra só o serviço principal. Para adicionar produtos ou turmas, o Intermediário libera um serviço adicional e o Completo libera todos.</p>
                  <div className="acoes">
                    <button className="btn" onClick={() => setSuporteCategoria('tecnico')}>Falar com o técnico sobre o plano</button>
                    <button className="btn btn-secundario" onClick={() => setSuporteCategoria('menu')}>Voltar</button>
                  </div>
                </>
              ) : (
                <>
                  <p className="muted">{perfil?.plano === 'intermediario' ? 'No Intermediário você pode ter um serviço adicional além do principal. Ativar um desativa o outro.' : 'No Completo você pode ativar todos os serviços.'} A ativação é na hora, sem custo além do seu plano.</p>
                  {perfil?.tipo !== 'turmas' && (
                    <div className="linha">
                      <div><strong>Turmas</strong><div className="muted">Aulas em turma, alunos, chamada e mensalidades</div></div>
                      <button className="btn btn-secundario" onClick={() => acao(async () => { await api(`/api/admin/${slug}/suporte/extras`, { method: 'POST', body: JSON.stringify({ turmas: !moduloTurmas }) }, token); await carregarBase(); }, moduloTurmas ? 'Turmas desativado.' : 'Turmas ativado! A aba Turmas já está no seu painel.')}>{moduloTurmas ? 'Desativar' : 'Ativar'}</button>
                    </div>
                  )}
                  <div className="linha">
                    <div><strong>Produtos</strong><div className="muted">Estoque e venda de produtos</div></div>
                    <button className="btn btn-secundario" onClick={() => acao(async () => { await api(`/api/admin/${slug}/suporte/extras`, { method: 'POST', body: JSON.stringify({ produtos: !extraProdutos }) }, token); await carregarBase(); }, extraProdutos ? 'Produtos desativado.' : 'Produtos ativado! A aba Produtos já está no seu painel.')}>{extraProdutos ? 'Desativar' : 'Ativar'}</button>
                  </div>
                  <button className="btn btn-secundario" onClick={() => setSuporteCategoria('menu')}>Voltar</button>
                </>
              )}
            </div>
          )}
          {(suporteCategoria === 'problema' || suporteCategoria === 'tecnico') && suporteTopico !== 'nenhum' && (
            <div style={{ marginTop: 14 }}>
              <label>{suporteCategoria === 'problema' ? 'Conte o que não está funcionando' : 'Escreva sua mensagem para o técnico'}</label>
              <textarea value={suporteDuvida} onChange={(e) => setSuporteDuvida(e.target.value)} rows={3} placeholder={suporteCategoria === 'problema' ? 'Ex.: a cliente agendou mas não recebeu a confirmação no WhatsApp' : 'Ex.: queria conversar sobre um plano maior para a minha empresa'} />
              <div className="acoes" style={{ marginTop: 8 }}>
                <button className="btn" disabled={!suporteDuvida.trim()} onClick={() => acao(async () => {
                  if (suporteCategoria === 'tecnico') {
                    await api(`/api/admin/${slug}/suporte/escalar`, { method: 'POST', body: JSON.stringify({ aba: 'geral', duvida: suporteDuvida }) }, token);
                    setSuporteResposta('ESCALADO');
                  } else {
                    const contexto = Object.values(GUIAS).flatMap((g) => g.secoes.map((secao) => `### ${secao.titulo}\n${secao.texto}`)).join('\n\n').slice(0, 11000);
                    const r = await api<{ resposta: string | null }>(`/api/admin/${slug}/suporte/ia`, { method: 'POST', body: JSON.stringify({ aba: 'geral', aba_titulo: 'Suporte geral', mensagem: suporteDuvida, contexto }) }, token);
                    if (r.resposta) { setSuporteResposta(r.resposta); setSuporteTopico('nenhum'); setSuporteAba('comecando'); }
                    else {
                      await api(`/api/admin/${slug}/suporte/escalar`, { method: 'POST', body: JSON.stringify({ aba: 'geral', duvida: suporteDuvida }) }, token);
                      setSuporteResposta('ESCALADO');
                    }
                  }
                  setMensagens(await api<MensagemSuporte[]>(`/api/admin/${slug}/suporte`, {}, token));
                }, suporteCategoria === 'tecnico' ? 'Mensagem enviada para o técnico.' : 'Pronto!')}>{suporteCategoria === 'tecnico' ? 'Enviar mensagem' : 'Perguntar'}</button>
                <button className="btn btn-secundario" onClick={() => { setSuporteCategoria('menu'); setSuporteDuvida(''); setSuporteResposta(''); }}>Voltar</button>
              </div>
              {suporteResposta === 'ESCALADO' && <p className="ok">Sua mensagem foi enviada para a equipe PlinWeb. Respondemos em breve — e ela pode virar um vídeo novo no tutorial, para ajudar outras empresas também.</p>}
            </div>
          )}
          {suporteCategoria === 'painel' && (
          <>
          <p className="muted">Sobre <strong>qual parte do painel</strong> é a sua dúvida?</p>
          <div className="abas" style={{ flexWrap: 'wrap' }}>
            {Object.entries({ comecando: 'Começando', agenda: 'Agenda', equipe: 'Equipe', servicos: 'Serviços', financeiro: 'Financeiro', whatsapp: 'WhatsApp', site: 'Site', pagamento: 'Pagamento', perfil: 'Perfil', folgas: 'Férias e folgas' }).map(([chave, rotulo]) => (
              <button key={chave} className={suporteAba === chave ? 'ativa' : ''} onClick={() => { setSuporteAba(chave); setSuporteTopico(''); setSuporteResposta(''); }}>{rotulo}</button>
            ))}
            <button className="btn btn-secundario" onClick={() => { setSuporteCategoria('menu'); setSuporteAba(''); setSuporteTopico(''); setSuporteResposta(''); }}>Voltar</button>
          </div>
          </>
          )}
          {suporteAba && GUIAS[suporteAba] && (
            <>
              <p style={{ marginTop: 14 }}><strong>Sobre qual assunto?</strong></p>
              <div className="abas" style={{ flexWrap: 'wrap' }}>
                {GUIAS[suporteAba].secoes.map((secao) => (
                  <button key={secao.titulo} className={suporteTopico === secao.titulo ? 'ativa' : ''} onClick={() => { setSuporteTopico(secao.titulo); setSuporteTopicoOrigem(secao.titulo); setSuporteResposta(secao.texto); }}>{secao.titulo}</button>
                ))}
                <button className={suporteTopico === 'nenhum' ? 'ativa' : ''} onClick={() => { setSuporteTopico('nenhum'); setSuporteResposta(''); }}>Nenhum desses</button>
              </div>
            </>
          )}
          {suporteTopico && suporteTopico !== 'nenhum' && suporteResposta && (
            <div className="card" style={{ marginTop: 14 }}>
              <h3>{suporteTopico}</h3>
              <p>{suporteResposta}</p>
              <div className="acoes">
                <a className="btn" href={`/tutoriais/${suporteAba}#${slugTopico(suporteTopico)}`} target="_blank" rel="noreferrer">Ver o vídeo curto deste assunto</a>
              </div>
              <p className="muted">No link você assiste ao vídeo e já vê os outros assuntos da aba — às vezes a dúvida vizinha resolve também.</p>
              <p><strong>Esse vídeo foi útil? Tirou a sua dúvida?</strong></p>
              <div className="acoes">
                <button className="btn btn-secundario" onClick={() => { setSuporteCategoria(''); setSuporteAba(''); setSuporteTopico(''); setSuporteResposta(''); }}>Sim, foi útil!</button>
                <button className="btn btn-secundario" onClick={() => { setSuporteTopico('nenhum'); setSuporteResposta(''); }}>Não</button>
              </div>
              <p className="muted">Se não tirou, me conte o que ainda falta que eu tento resolver aqui mesmo antes de chamar a equipe.</p>
            </div>
          )}
          {suporteTopico === 'nenhum' && (
            <div style={{ marginTop: 14 }}>
              <label>Conte sua dúvida com suas palavras</label>
              <textarea value={suporteDuvida} onChange={(e) => setSuporteDuvida(e.target.value)} rows={3} placeholder="Ex.: a cliente agendou mas não recebeu a confirmação no WhatsApp" />
              <div className="acoes" style={{ marginTop: 8 }}>
                <button className="btn" disabled={!suporteDuvida.trim()} onClick={() => acao(async () => {
                  const contexto = GUIAS[suporteAba] ? GUIAS[suporteAba].secoes.map((secao) => `### ${secao.titulo}\n${secao.texto}`).join('\n\n') : '';
                  const r = await api<{ resposta: string | null }>(`/api/admin/${slug}/suporte/ia`, { method: 'POST', body: JSON.stringify({ aba: suporteAba, aba_titulo: suporteAba, mensagem: suporteDuvida, contexto }) }, token);
                  if (r.resposta) { setSuporteResposta(r.resposta); }
                  else {
                    await api(`/api/admin/${slug}/suporte/escalar`, { method: 'POST', body: JSON.stringify({ aba: suporteAba, topico: suporteTopicoOrigem || undefined, duvida: suporteDuvida }) }, token);
                    setSuporteResposta('ESCALADO');
                  }
                  setMensagens(await api<MensagemSuporte[]>(`/api/admin/${slug}/suporte`, {}, token));
                }, 'Pronto!')}>Perguntar</button>
              </div>
              {suporteResposta && suporteResposta !== 'ESCALADO' && (
                <div className="card" style={{ marginTop: 12 }}>
                  <p style={{ whiteSpace: 'pre-wrap' }}>{suporteResposta}</p>
                  <div className="acoes">
                    <a className="btn btn-secundario" href={`/tutoriais/${suporteAba}`} target="_blank" rel="noreferrer">Ver os vídeos desta aba</a>
                  </div>
                  <p><strong>Isso tirou a sua dúvida?</strong></p>
                  <div className="acoes">
                    <button className="btn btn-secundario" onClick={() => { setSuporteAba(''); setSuporteTopico(''); setSuporteResposta(''); setSuporteDuvida(''); }}>Sim, tirou!</button>
                    <button className="btn btn-secundario" onClick={() => acao(async () => {
                      const contexto = GUIAS[suporteAba] ? GUIAS[suporteAba].secoes.map((secao) => `### ${secao.titulo}\n${secao.texto}`).join('\n\n') : '';
                      const r = await api<{ resposta: string | null }>(`/api/admin/${slug}/suporte/ia`, { method: 'POST', body: JSON.stringify({ aba: suporteAba, aba_titulo: suporteAba, mensagem: `Minha dúvida é: ${suporteDuvida}. A resposta anterior não resolveu: "${suporteResposta}". Explique de outro jeito, mais detalhado e passo a passo.`, contexto }) }, token);
                      if (r.resposta) { setSuporteResposta(`${r.resposta}\n\nSe ainda não resolver, toque em "Não, falar com a equipe" que chamamos uma pessoa.`); }
                      else { await api(`/api/admin/${slug}/suporte/escalar`, { method: 'POST', body: JSON.stringify({ aba: suporteAba, topico: suporteTopicoOrigem || undefined, duvida: suporteDuvida, resposta_ia: suporteResposta }) }, token); setSuporteResposta('ESCALADO'); }
                    }, 'Tentando de outro jeito…')}>Não, tenta de outro jeito</button>
                    <button className="btn btn-secundario" onClick={() => acao(async () => { await api(`/api/admin/${slug}/suporte/escalar`, { method: 'POST', body: JSON.stringify({ aba: suporteAba, topico: suporteTopicoOrigem || undefined, duvida: suporteDuvida, resposta_ia: suporteResposta }) }, token); setSuporteResposta('ESCALADO'); }, 'Dúvida enviada para a equipe.')}>Não, falar com a equipe</button>
                  </div>
                </div>
              )}
              {suporteResposta === 'ESCALADO' && <p className="ok">Sua dúvida foi enviada para a equipe PlinWeb. Respondemos em breve — e ela pode virar um vídeo novo no tutorial, para ajudar outras empresas também.</p>}
            </div>
          )}
          <h3 style={{ marginTop: 24 }}>Histórico</h3>
          <button className="btn btn-secundario" onClick={() => acao(async () => { setMensagens(await api<MensagemSuporte[]>(`/api/admin/${slug}/suporte`, {}, token)); }, 'Histórico carregado.')}>Carregar histórico</button>
          {mensagens.map((m) => (
            <div className="linha" key={m.id}>
              <div>
                <div>{m.mensagem}</div>
                <div className="muted">{formatarDataHora(m.criado_em)}{m.resposta ? ` · Resposta: ${m.resposta}` : ' · aguardando resposta'}</div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
