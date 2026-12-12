import { useCallback, useEffect, useState } from 'react';
import { GUIAS, slugTopico } from '../tutoriaisConteudo';
import { api, acordarApi, ApiError, apiForm, chaveMaster, formatarDataHora, formatarPreco, mascaraTelefone, ROTULO_STATUS_PAGAMENTO } from '../api';

/** Telefone de celular com o 9 na frente (adiciona se faltar) e máscara. */
function telefoneCom9(valor: string): string {
  let d = valor.replace(/\D/g, '');
  if (d.startsWith('55') && d.length >= 12) d = d.slice(2);
  if (d.length === 10 && /[6-9]/.test(d[2])) d = d.slice(0, 2) + '9' + d.slice(2);
  return mascaraTelefone(d);
}
import ModalRedefinirSenha from '../components/ModalRedefinirSenha';
import CampoSenha from '../components/CampoSenha';
import CampoImagem from '../components/CampoImagem';

interface SessaoMaster {
  token: string;
  usuario: { nome_usuario: string; email: string; papel: string };
}
interface EmpresaMaster {
  id: string;
  slug: string;
  nome_exibicao: string;
  plano: string;
  plano_nome: string;
  plano_preco: number;
  site_adicional_ativo?: boolean;
  dominio?: string | null;
  dominio_tipo?: string | null;
  dominio_vencimento?: string | null;
  dominio_pendente?: boolean | null;
  site_cobrar_no_teste?: boolean;
  whatsapp_telefone: string | null;
  master?: { nome_usuario: string; email: string } | null;
  pagamento_mes: { id: string; status: string; valor: number; competencia: string };
  teste_meses?: number;
  primeiro_mes_pago?: string;
  teste_ate?: string | null;
  vencimento?: string | null;
  tolerancia_ate?: string | null;
  situacao?: string;
  bloqueada?: boolean;
  bloqueio_manual?: boolean;
  pagamento_id?: string | null;
}

const ROTULO_SITUACAO: Record<string, string> = {
  teste: 'Em teste (cortesia)',
  em_dia: 'Em dia',
  pendente: 'Pendente',
  aguardando_confirmacao: 'Aguardando confirmação',
  bloqueada: 'Bloqueada',
};

function formatarMesAno(anoMes: string): string {
  const [ano, mes] = anoMes.split('-').map(Number);
  const nomes = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
  return `${nomes[mes - 1]}/${ano}`;
}

function formatarDataCurta(iso: string): string {
  const [ano, mes, dia] = iso.slice(0, 10).split('-');
  return `${dia}/${mes}/${ano}`;
}

const PLANOS_OPCOES = [
  { valor: 'basico', rotulo: 'Básico — R$ 19,90/mês' },
  { valor: 'intermediario', rotulo: 'Intermediário — R$ 29,90/mês' },
  { valor: 'completo', rotulo: 'Completo — R$ 49,00/mês' },
];

function gerarSlugWeb(nome: string): string {
  return nome
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
}
interface PagamentoMaster {
  id: string;
  empresa_id: string;
  competencia: string;
  valor: number;
  valor_plano: number | null;
  valor_whatsapp: number;
  status: string;
  comprovante_path: string | null;
  pago_em: string | null;
  confirmado_em: string | null;
  observacao: string | null;
  criado_em: string;
  empresas?: { slug: string; nome_exibicao: string; plano: string } | null;
}
interface ConfigPlataforma {
  nome_recebedor: string | null;
  email: string | null;
  whatsapp_telefone: string | null;
  pix_qr_code_url: string | null;
  pix_copia_cola: string | null;
  pix_chave?: string | null;
  pix_nome_recebedor?: string | null;
  pix_cidade?: string | null;
  limite_absorcao_whatsapp_teste?: number | string | null;
  demo_acesso_texto?: string | null;
  lia_modo?: 'desativado' | 'figurix' | 'agendamento' | null;
  vendas_no_meu_numero?: boolean | null;
}
interface RelatorioWhatsapp {
  mes: string;
  empresas: Array<{
    empresa: { id: string; slug: string; nome_exibicao: string };
    plano: string;
    plano_nome: string;
    servico_total: number;
    servico_gratis: number;
    servico_pagas: number;
    utilidade_total: number;
    total_pagas: number;
    custo_whatsapp: number;
    valor_plano: number;
    total_a_receber: number;
  }>;
  totais: { custo_meta_total: number; total_a_receber: number; margem_mensalidades: number };
}

type Aba = 'empresas' | 'pagamentos' | 'dominios' | 'tutoriais' | 'suporte' | 'representantes' | 'config' | 'botmaster' | 'botempresas' | 'metas';

export default function Master() {
  const [sessao, setSessao] = useState<SessaoMaster | null>(() => {
    const s = localStorage.getItem(chaveMaster());
    return s ? (JSON.parse(s) as SessaoMaster) : null;
  });
  const [nomeUsuario, setNomeUsuario] = useState('');
  const [senha, setSenha] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [aba, setAba] = useState<Aba>('empresas');
  const [excluirConfirmando, setExcluirConfirmando] = useState<string | null>(null);
  const [editandoWhats, setEditandoWhats] = useState<{ id: string; valor: string } | null>(null);
  const [empresaAbertaId, setEmpresaAbertaId] = useState<string | null>(null);
  const [representantes, setRepresentantes] = useState<Array<{ id: string; nome: string; codigo: string; whatsapp: string | null; pix_chave: string | null; ativo: boolean; total_empresas: number; total_a_receber: number; total_pago: number }>>([]);
  const [novoRep, setNovoRep] = useState({ nome: '', codigo: '', whatsapp: '', pix_chave: '', senha: '' });
  const [repDetalhe, setRepDetalhe] = useState<null | { representante: { id: string; nome: string; codigo: string }; empresas: Array<{ id: string; nome_exibicao: string; situacao: string; base_mensal: number; comissao_mensal_prevista: number }>; financeiro: { total_a_receber: number; total_recebido: number; comissoes: Array<{ id: string; empresa_nome: string; competencia: string; tipo: string; valor: number; status: string }> } }>(null);
  const [tutoriais, setTutoriais] = useState<{ chave: string; titulo: string; descricao: string; video_url: string | null; atualizado_em: string }[]>([]);
  const [tutoriaisErro, setTutoriaisErro] = useState('');
  const [dominios, setDominios] = useState<Array<{ empresa_id: string; slug: string; empresa: string; whatsapp: string | null; dominio: string; tipo: string | null; contratado_em: string; vencimento: string | null; dias_restantes: number | null; pago: boolean | null; pendente: boolean }>>([]);
  const [pixDominio, setPixDominio] = useState<{ dominio: string; empresa: string; valor: number; copia_cola: string; qr_code_url: string } | null>(null);
  const [diagLia, setDiagLia] = useState<Record<string, unknown> | null>(null);
  const [testeIaLia, setTesteIaLia] = useState('');
  const [respostaIaLia, setRespostaIaLia] = useState('');
  const [usoIaMaster, setUsoIaMaster] = useState<Array<{ empresa_id: string; mensagens: number; custo_estimado: number; empresas?: { nome_exibicao: string } }> | null>(null);
  const [codigoLia, setCodigoLia] = useState('');
  const [resultadoLia, setResultadoLia] = useState<Record<string, unknown> | null>(null);
  const [videosTopicos, setVideosTopicos] = useState<Array<{ chave: string; topico: string; video_url: string }>>([]);
  type ContatoLia = { id: string; nome: string; telefone: string; tipo: string; roteiro: string; cidade?: string | null; endereco?: string | null; situacao: string; observacoes?: string | null };
  const [contatosLia, setContatosLia] = useState<ContatoLia[]>([]);
  const [buscaContato, setBuscaContato] = useState('');
  const [copiadoContato, setCopiadoContato] = useState('');
  const [novoContato, setNovoContato] = useState({ nome: '', telefone: '', tipo: 'Salão de beleza', roteiro: 'v1', cidade: 'Rolante/RS', endereco: '', observacoes: '' });
  const SEGMENTOS_LIA: Array<{ tipo: string; roteiro: string }> = [
    { tipo: 'Salão de beleza', roteiro: 'v1' },
    { tipo: 'Barbearia', roteiro: 'v1' },
    { tipo: 'Manicure / pedicure', roteiro: 'v1' },
    { tipo: 'Estética', roteiro: 'v1' },
    { tipo: 'Cílios / sobrancelhas', roteiro: 'v1' },
    { tipo: 'Pilates / massagem', roteiro: 'v1' },
    { tipo: 'Clínica / saúde', roteiro: 'v1' },
    { tipo: 'Tatuagem', roteiro: 'v1' },
    { tipo: 'Pet shop / veterinária', roteiro: 'v1' },
    { tipo: 'Comércio', roteiro: 'v2' },
    { tipo: 'Fruteira', roteiro: 'v2' },
    { tipo: 'Ferragem', roteiro: 'v2' },
    { tipo: 'Padaria', roteiro: 'v2' },
    { tipo: 'Bar', roteiro: 'v2' },
    { tipo: 'Academia', roteiro: 'v3' },
    { tipo: 'Igreja', roteiro: 'livrinho' },
    { tipo: 'Outro', roteiro: 'v1' },
  ];
  const ROTULO_ROTEIRO: Record<string, string> = { v1: 'Salões e agendamento', v2: 'Comércios', v3: 'Mensalidades', livrinho: 'Livrinho gospel' };
  const [subAbaContatos, setSubAbaContatos] = useState<'consulta' | 'cadastro'>('consulta');
  const [cadastrandoContato, setCadastrandoContato] = useState(false);
  const [contatoEditando, setContatoEditando] = useState<{ id: string; nome: string; telefone: string; tipo: string; roteiro: string; cidade: string; endereco: string; observacoes: string } | null>(null);
  const [contatoComandos, setContatoComandos] = useState<{ id: string; nome: string; telefone: string; tipo: string; roteiro: string; cidade?: string | null; endereco?: string | null; observacoes?: string | null } | null>(null);
  const [contatoConversa, setContatoConversa] = useState<ContatoLia | null>(null);
  const [copiadaConversa, setCopiadaConversa] = useState('');
  const TEXTOS_CONVERSA: Record<string, Array<{ titulo: string; texto: string }>> = {
    v1: [
      { titulo: 'Opção 1 — Direta e curta', texto: 'Oi, {nome}! Aqui é a Lia, da PlinWeb, aqui de Rolante 😊 A gente ajuda salões a receber agendamento online pelo WhatsApp: a cliente marca sozinha pelo link e recebe a confirmação na hora. Posso te mandar um vídeo rapidinho mostrando como funciona? É só responder SIM.' },
      { titulo: 'Opção 2 — Começando pela dor', texto: 'Oi, {nome}! Aqui é a Lia, da PlinWeb, de Rolante. Cansada de parar o atendimento pra responder WhatsApp e marcar horário no caderno? A PlinWeb organiza isso: a cliente agenda sozinha pelo link do teu salão e ainda recebe lembrete pra não faltar. Quer que eu te mostre como funciona? Responde SIM que eu te mando 😊' },
      { titulo: 'Opção 3 — Oferecendo a demonstração', texto: 'Oi, {nome}! Aqui é a Lia, da PlinWeb, aqui de Rolante 😊 Posso te mandar o link de uma demonstração pra tu mexer e ver como tuas clientes agendariam no teu salão? É um salão de mentira, pode testar à vontade. Responde SIM que eu mando.' },
    ],
    v3: [
      { titulo: 'Opção 1 — Direta e curta', texto: 'Oi, {nome}! Aqui é a Lia, da PlinWeb, aqui de Rolante 😊 A gente ajuda academias a organizar turmas e mensalidades: o aluno agenda a aula experimental pelo site da academia e o sistema avisa quem está com a mensalidade atrasada. Posso te mandar um vídeo rapidinho mostrando como funciona? É só responder SIM.' },
      { titulo: 'Opção 2 — Começando pela dor', texto: 'Oi, {nome}! Aqui é a Lia, da PlinWeb, de Rolante. Controlar turma e mensalidade no caderno ou na planilha dá trabalho, né? A PlinWeb organiza isso: turmas com vagas, ficha do aluno, aviso de mensalidade atrasada e aula experimental agendada pelo site. Quer que eu te mostre? Responde SIM 😊' },
      { titulo: 'Opção 3 — Oferecendo a demonstração', texto: 'Oi, {nome}! Aqui é a Lia, da PlinWeb, aqui de Rolante 😊 Posso te mandar o link de uma demonstração pra tu mexer e ver como ficaria o site da tua academia, com modalidades, horários e agendamento de aula experimental? É uma academia de mentira, pode testar à vontade. Responde SIM que eu mando.' },
    ],
    v2: [
      { titulo: 'Opção 1 — Direta e curta', texto: 'Oi, {nome}! Aqui é a Lia, da PlinWeb, aqui de Rolante 😊 A gente tem um sistema de vendas pra pequenos comércios: venda com Pix de valor exato na tela, estoque e financeiro do dia. Posso te mandar um vídeo rapidinho mostrando como funciona? É só responder SIM.' },
      { titulo: 'Opção 2 — Começando pela dor', texto: 'Oi, {nome}! Aqui é a Lia, da PlinWeb, de Rolante. Fechar o caixa no fim do dia e controlar o estoque na mão dá trabalho, né? A PlinWeb organiza isso: cada venda baixa o estoque sozinha, o Pix já sai com o valor exato e o financeiro do dia fica pronto. Quer que eu te mostre? Responde SIM 😊' },
      { titulo: 'Opção 3 — Oferecendo a demonstração', texto: 'Oi, {nome}! Aqui é a Lia, da PlinWeb, aqui de Rolante 😊 Posso te mostrar como funciona nosso sistema de vendas pra comércios — inclusive venda por peso, por metro e por dose, com o lucro de cada garrafa calculado? Responde SIM que eu te mostro.' },
    ],
    livrinho: [
      { titulo: 'Opção 1 — Direta e curta', texto: 'Oi, {nome}! Aqui é a Lia, da PlinWeb, aqui de Rolante 😊 A gente preparou um livrinho de figurinhas gospel para igrejas, pensado pra envolver as crianças e as famílias. Posso te mostrar os modelos e como funciona? É só responder SIM 🙏' },
      { titulo: 'Opção 2 — Começando pela dor', texto: 'Oi, {nome}! Aqui é a Lia, da PlinWeb, de Rolante. Que tal uma atividade que empolga as crianças da igreja e ainda aproxima as famílias? A gente preparou um livrinho de figurinhas gospel para igrejas. Quer que eu te mostre os modelos? Responde SIM 🙏' },
      { titulo: 'Opção 3 — Oferecendo a demonstração', texto: 'Oi, {nome}! Aqui é a Lia, da PlinWeb, aqui de Rolante 😊 Posso te mandar fotos do livrinho de figurinhas gospel que preparamos para igrejas, pra tu ver como ele é? Responde SIM que eu mando 🙏' },
    ],
  };
  const [editandoContato, setEditandoContato] = useState<string | null>(null);
  const [fluxos, setFluxos] = useState<Array<{ chave: string; nome: string; grupo?: string; instrucoes_ia?: string | null; passos: Array<{ id: string; nome: string; texto: string; tipo?: string; botoes: Array<{ titulo: string; destino: string }> }> }>>([]);
  const [fluxoSel, setFluxoSel] = useState(0);
  const [passoSel, setPassoSel] = useState(0);
  const [simPasso, setSimPasso] = useState<string | null>(null);
  const [simHistorico, setSimHistorico] = useState<Array<{ de: 'lia' | 'cliente' | 'sistema'; texto: string }>>([]);
  const [simQtd, setSimQtd] = useState('');
  const [casosFila, setCasosFila] = useState<Array<{ id: string; telefone: string; nome?: string | null; origem: string; pergunta: string; criado_em: string }>>([]);
  const [visitas, setVisitas] = useState<Array<{ id: string; telefone: string; nome?: string | null; pergunta: string; status: string; contexto?: { data_hora?: string; dia_sugerido?: string | null } | null; criado_em: string }>>([]);
  const [visitaData, setVisitaData] = useState<Record<string, string>>({});
  const [modalVisitas, setModalVisitas] = useState(false);
  const [pedidos, setPedidos] = useState<Array<{ id: string; telefone: string; nome?: string | null; pergunta: string; status: string; contexto?: { qtd?: number; total?: number; forma?: string; dados?: string } | null; criado_em: string }>>([]);
  const [qrPedido, setQrPedido] = useState<{ id: string; copiaCola: string; qrDataUrl: string; valor: number } | null>(null);
  const [casosSuporte, setCasosSuporte] = useState<Array<{ id: string; aba?: string | null; topico?: string | null; duvida: string; resposta_ia?: string | null; status: string; resposta?: string | null; criado_em: string; empresas?: { nome_exibicao: string; slug: string } | null }>>([]);
  const [erro, setErro] = useState('');
  const [aviso, setAviso] = useState('');
  const [empresas, setEmpresas] = useState<EmpresaMaster[]>([]);
  const [carregandoEmpresas, setCarregandoEmpresas] = useState(true);
  const [pagamentos, setPagamentos] = useState<PagamentoMaster[]>([]);
  const [pendentes, setPendentes] = useState<PagamentoMaster[]>([]);
  const [filtroStatus, setFiltroStatus] = useState('aguardando_confirmacao');
  const [config, setConfig] = useState<ConfigPlataforma>({ nome_recebedor: '', email: '', whatsapp_telefone: '', pix_qr_code_url: '', pix_copia_cola: '' });
  const [observacoes, setObservacoes] = useState<Record<string, string>>({});
  const [mesRelatorio, setMesRelatorio] = useState(() => new Date().toISOString().slice(0, 7));
  const [falhas24h, setFalhas24h] = useState<{ total: number; falhou: number; aguardando_janela: number } | null>(null);
  const [numeroPlataforma, setNumeroPlataforma] = useState<Array<{ id: string; slug: string; nome_exibicao: string; tipo?: string | null; demo?: boolean; atendente_ia_ativo?: boolean; atende_no_numero: boolean; no_numero?: boolean }>>([]);
  const [conversasNumero, setConversasNumero] = useState<Array<{ telefone_cliente: string; estado: string; ultima_mensagem_cliente_em?: string | null }>>([]);
  const [relatorio, setRelatorio] = useState<RelatorioWhatsapp | null>(null);
  const [novaEmpresa, setNovaEmpresa] = useState({
    nome_exibicao: '',
    slug: '',
    slugEditado: false,
    plano: 'basico',
    tipo: 'agendamento',
    whatsapp_telefone: '',
    teste_meses: '1',
    master_usuario: '',
    master_email: '',
    master_senha: '',
    extra_produtos: false,
    extra_turmas: false,
  });
  const [empresaCriada, setEmpresaCriada] = useState<{ slug: string; nome_exibicao: string } | null>(null);
  const [modalSenha, setModalSenha] = useState(false);
  const [subAbaEmpresas, setSubAbaEmpresas] = useState<'consulta' | 'cadastro'>('consulta');
  const [subAbaPagamentos, setSubAbaPagamentos] = useState<'comprovantes' | 'mensalidades' | 'historico' | 'whatsapp'>('mensalidades');
  const [subAbaBotMaster, setSubAbaBotMaster] = useState<'conversas' | 'modo' | 'contatos'>('contatos');
  const [subAbaBotEmpresas, setSubAbaBotEmpresas] = useState<'inicio' | 'cliente'>('cliente');
  const [subAbaEditorMaster, setSubAbaEditorMaster] = useState<'prospeccao' | 'cliente'>('prospeccao');
  const [subAbaProspeccao, setSubAbaProspeccao] = useState<'conversas' | 'modo'>('conversas');
  const [segmentoContatos, setSegmentoContatos] = useState<'igrejas' | 'agendamento' | 'turmas' | 'comercios'>('agendamento');
  const [linksCopiados, setLinksCopiados] = useState('');
  const [empresaLinks, setEmpresaLinks] = useState<EmpresaMaster | null>(null);
  const [buscaEmpresa, setBuscaEmpresa] = useState('');
  const [mostrarEsqueci, setMostrarEsqueci] = useState(false);
  const [emailEsqueci, setEmailEsqueci] = useState('');
  const [avisoEsqueci, setAvisoEsqueci] = useState('');

  const token = sessao?.token;

  const carregar = useCallback(async () => {
    if (!token) return;
    const [emps, pags, pends, cfg, rel, falhas] = await Promise.all([
      api<EmpresaMaster[]>('/api/master/empresas', {}, token),
      api<PagamentoMaster[]>(`/api/master/pagamentos${filtroStatus ? `?status=${filtroStatus}` : ''}`, {}, token),
      api<PagamentoMaster[]>('/api/master/pagamentos?status=aguardando_confirmacao', {}, token),
      api<ConfigPlataforma>('/api/master/config', {}, token),
      api<RelatorioWhatsapp>(`/api/master/relatorio-whatsapp?mes=${mesRelatorio}`, {}, token),
      api<{ total: number; falhou: number; aguardando_janela: number }>('/api/master/whatsapp/falhas-24h', {}, token).catch(() => null),
    ]);
    api<{ empresas: Array<{ id: string; slug: string; nome_exibicao: string; tipo?: string | null; demo?: boolean; atendente_ia_ativo?: boolean; atende_no_numero: boolean; no_numero?: boolean }> }>('/api/master/numero-plataforma', {}, token)
      .then((r) => setNumeroPlataforma(r.empresas ?? []))
      .catch(() => undefined);
    api<{ conversas: Array<{ telefone_cliente: string; estado: string; ultima_mensagem_cliente_em?: string | null }> }>('/api/master/numero-plataforma/conversas', {}, token)
      .then((r) => setConversasNumero(r.conversas ?? []))
      .catch(() => undefined);
    setEmpresas(emps);
    setCarregandoEmpresas(false);
    setPagamentos(pags);
    setPendentes(pends);
    setRelatorio(rel);
    setFalhas24h(falhas);
    setConfig({
      nome_recebedor: cfg.nome_recebedor ?? '',
      email: cfg.email ?? '',
      whatsapp_telefone: cfg.whatsapp_telefone ?? '',
      pix_qr_code_url: cfg.pix_qr_code_url ?? '',
      pix_copia_cola: cfg.pix_copia_cola ?? '',
      pix_chave: cfg.pix_chave ?? '',
      pix_nome_recebedor: cfg.pix_nome_recebedor ?? '',
      pix_cidade: cfg.pix_cidade ?? '',
      limite_absorcao_whatsapp_teste: cfg.limite_absorcao_whatsapp_teste ?? 5,
      lia_modo: cfg.lia_modo ?? 'agendamento',
      vendas_no_meu_numero: Boolean(cfg.vendas_no_meu_numero),
    });
  }, [token, filtroStatus, mesRelatorio]);

  // Token expirado/inválido: volta ao login sem mostrar erro.
  function tratarErro(err: unknown) {
    if (err instanceof ApiError && err.status === 401) {
      localStorage.removeItem(chaveMaster());
      setSessao(null);
      setErro('');
      return;
    }
    setErro((err as Error).message);
  }

  useEffect(() => { acordarApi();
    if (!token) return;
    carregar().catch(tratarErro);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, carregar]);

  useEffect(() => {
    if (aba === 'pagamentos') setSubAbaPagamentos(pendentes.length > 0 ? 'comprovantes' : 'mensalidades');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aba]);

  async function login(ev: React.FormEvent) {
    ev.preventDefault();
    setErro('');
    setEnviando(true);
    try {
      const r = await api<SessaoMaster>('/api/master/login', { method: 'POST', body: JSON.stringify({ nome_usuario: nomeUsuario, senha }) });
      localStorage.setItem(chaveMaster(), JSON.stringify(r));
      setSessao(r);
    } catch (err) {
      setErro((err as Error).message);
    } finally {
      setEnviando(false);
    }
  }

  function sair() {
    localStorage.removeItem(chaveMaster());
    setSessao(null);
  }

  const [ocupado, setOcupado] = useState(false);

  async function acao(fn: () => Promise<void>, okMsg: string) {
    setErro('');
    setAviso('');
    setOcupado(true);
    try {
      await fn();
      setAviso(okMsg);
      await carregar();
    } catch (err) {
      tratarErro(err);
    } finally {
      setOcupado(false);
    }
  }

  function linhaPagamento(p: PagamentoMaster) {
    return (
      <div className="linha" key={p.id}>
        <div>
          <strong>{p.empresas?.nome_exibicao ?? p.empresa_id}</strong> · {formatarPreco(p.valor)} · competência {p.competencia}
          <div className="muted">
            Plano: {formatarPreco(p.valor_plano ?? p.valor)} · WhatsApp mês anterior: {formatarPreco(p.valor_whatsapp ?? 0)} · Total: {formatarPreco(p.valor)}
          </div>
          <div className="muted">
            {ROTULO_STATUS_PAGAMENTO[p.status] ?? p.status}
            {p.pago_em ? ` · comprovante enviado em ${formatarDataHora(p.pago_em)}` : ''}
            {p.status === 'aguardando_confirmacao' && p.pago_em
              ? ` · conferir até ${formatarDataCurta(new Date(new Date(p.pago_em).getTime() + 6 * 24 * 60 * 60 * 1000).toISOString())} (depois disso o serviço dela pausa até você confirmar)`
              : ''}
            {p.observacao ? ` · ${p.observacao}` : ''}
          </div>
          {p.status === 'aguardando_confirmacao' && (
            <div style={{ marginTop: 8 }}>
              <input
                placeholder="Motivo (só para recusar)"
                value={observacoes[p.id] ?? ''}
                onChange={(e) => setObservacoes({ ...observacoes, [p.id]: e.target.value })}
              />
            </div>
          )}
        </div>
        <div className="acoes">
          {p.comprovante_path && (
            <button
              className="btn btn-secundario"
              onClick={() =>
                acao(async () => {
                  const r = await api<{ url: string }>(`/api/master/pagamentos/${p.id}/comprovante`, {}, token);
                  window.open(r.url, '_blank', 'noopener');
                }, 'Comprovante aberto em nova aba (link válido por 5 minutos).')
              }
            >
              Ver comprovante
            </button>
          )}
          {p.status !== 'confirmado' && (
            <button
              className="btn"
              onClick={() =>
                acao(async () => {
                  await api(`/api/master/pagamentos/${p.id}/confirmar`, { method: 'POST' }, token);
                }, 'Pagamento confirmado. A empresa verá o aviso no admin e o serviço fica liberado.')
              }
            >
              Confirmar recebimento
            </button>
          )}
          {p.status === 'aguardando_confirmacao' && (
            <>
              <button
                className="btn btn-perigo"
                onClick={() =>
                  acao(async () => {
                    await api(`/api/master/pagamentos/${p.id}/recusar`, { method: 'POST', body: JSON.stringify({ observacao: observacoes[p.id] ?? '' }) }, token);
                  }, 'Comprovante recusado. A empresa foi avisada e pode enviar um novo.')
                }
              >
                Recusar e pedir novo comprovante
              </button>
              <button
                className="btn btn-perigo"
                onClick={() =>
                  acao(async () => {
                    await api(`/api/master/pagamentos/${p.id}/recusar`, { method: 'POST', body: JSON.stringify({ observacao: observacoes[p.id] ?? '', bloquear: true }) }, token);
                  }, 'Comprovante recusado e serviço bloqueado na hora.')
                }
              >
                Recusar e bloquear serviço
              </button>
            </>
          )}
        </div>
      </div>
    );
  }

  async function cadastrarEmpresa(ev: React.FormEvent) {
    ev.preventDefault();
    setErro('');
    setAviso('');
    setEmpresaCriada(null);
    try {
      const r = await api<{ empresa: { slug: string; nome_exibicao: string } }>(
        '/api/master/empresas',
        {
          method: 'POST',
          body: JSON.stringify({
            nome_exibicao: novaEmpresa.nome_exibicao,
            slug: novaEmpresa.slug || undefined,
            plano: novaEmpresa.plano,
            tipo: novaEmpresa.tipo,
            extras: novaEmpresa.plano === 'basico' ? {} : { produtos: novaEmpresa.extra_produtos, turmas: novaEmpresa.extra_turmas },
            whatsapp_telefone: novaEmpresa.whatsapp_telefone || null,
            teste_meses: Math.max(0, Math.min(12, Number(novaEmpresa.teste_meses) || 0)),
            master: {
              nome_usuario: novaEmpresa.master_usuario,
              email: novaEmpresa.master_email,
              senha: novaEmpresa.master_senha,
            },
          }),
        },
        token,
      );
      setEmpresaCriada(r.empresa);
      setSubAbaEmpresas('consulta');
      setNovaEmpresa({ nome_exibicao: '', slug: '', slugEditado: false, plano: 'basico', tipo: 'agendamento', whatsapp_telefone: '', teste_meses: '1', master_usuario: '', master_email: '', master_senha: '', extra_produtos: false, extra_turmas: false });
      await carregar();
    } catch (err) {
      tratarErro(err);
    }
  }


  async function carregarTutoriais() {
    try {
      if (!sessao) return;
      const r = await api<{ tutoriais: typeof tutoriais; videos?: typeof videosTopicos }>('/api/master/tutoriais', {}, sessao.token);
      setTutoriais(r.tutoriais);
      setVideosTopicos(r.videos ?? []);
      setTutoriaisErro('');
    } catch (e) {
      setTutoriaisErro(e instanceof Error ? e.message : 'Não foi possível carregar os tutoriais.');
    }
  }

  useEffect(() => {
    if (aba === 'tutoriais') void carregarTutoriais();
    if (aba === 'dominios' && sessao) void api<{ dominios: typeof dominios }>('/api/master/dominios', {}, sessao.token).then((r) => setDominios(r.dominios)).catch(() => undefined);
    if ((aba === 'botmaster' || aba === 'botempresas') && sessao) void api<typeof fluxos>('/api/master/fluxos', {}, sessao.token).then((f) => { setFluxos(f); setFluxoSel(0); setPassoSel(0); setSimPasso(null); setSimHistorico([]); }).catch(() => undefined);
    if (aba === 'suporte' && sessao) void api<typeof casosSuporte>('/api/master/suporte-casos', {}, sessao.token).then(setCasosSuporte).catch(() => undefined);
    if (aba === 'suporte' && sessao) void api<typeof casosFila>('/api/master/fila', {}, sessao.token).then(setCasosFila).catch(() => undefined);
    if (sessao) void api<typeof pedidos>('/api/master/pedidos', {}, sessao.token).then(setPedidos).catch(() => undefined);
    if (sessao) void api<typeof visitas>('/api/master/visitas', {}, sessao.token).then((vs) => {
      setVisitas(vs);
      const pendentes = vs.filter((v) => v.status === 'visita_pendente');
      if (pendentes.length > 0) {
        const chave = `visitas-vistas-${pendentes.map((v) => v.id).join(',')}`;
        if (!sessionStorage.getItem(chave)) { sessionStorage.setItem(chave, '1'); setModalVisitas(true); }
      }
    }).catch(() => undefined);
    if (aba === 'botmaster' && subAbaBotMaster === 'contatos' && sessao) void api<ContatoLia[]>('/api/master/lia-contatos', {}, sessao.token).then(setContatosLia).catch(() => undefined);
    if (aba === 'representantes' && sessao) void api<typeof representantes>('/api/master/representantes', {}, sessao.token).then(setRepresentantes).catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aba]);

  if (!sessao) {
    return (
      <div className="container login-pagina">
        <div className="card login-card">
          <div className="login-topo">
            <span className="login-logo" aria-hidden="true">
              <img src="https://mvfrgywpmpwwblkxyrci.supabase.co/storage/v1/object/public/imagens/39acb681-dfaf-4021-9423-693b72e8fe4b/1796675333659-cd5dad36.png" alt="" />
            </span>
            <h1>Master — PlinWeb</h1>
          </div>
          <form onSubmit={login}>
            <label>Usuário ou e-mail</label>
            <input value={nomeUsuario} onChange={(e) => setNomeUsuario(e.target.value)} required />
            <label>Senha</label>
            <CampoSenha value={senha} onChange={setSenha} required autoComplete="current-password" />
            {empresaLinks && (
        <div className="modal-fundo modal-frente" onClick={() => setEmpresaLinks(null)}>
          <div className="modal" onClick={(ev) => ev.stopPropagation()}>
            <h2>Links de acesso</h2>
            <p className="muted">{empresaLinks.nome_exibicao} (/{empresaLinks.slug})</p>
            <div className="links-empresa">
              {([
                ['agendamento', 'Agendamento (para as clientes)', `${window.location.origin}/${empresaLinks.slug}`],
                ['admin', 'Admin (painel da empresa)', `${window.location.origin}/admin/${empresaLinks.slug}`],
                ...(empresaLinks.site_adicional_ativo ? [['site', 'Site do salão', `${window.location.origin}/${empresaLinks.slug}/site`] as const] : []),
              ] as const).map(([chave, rotulo, url]) => (
                <div key={chave}>
                  <strong>{rotulo}</strong>
                  <div className="link-linha">
                    <span><a href={url} target="_blank" rel="noreferrer">{url}</a></span>
                    <button
                      className="btn btn-secundario btn-copiar"
                      onClick={() => {
                        void navigator.clipboard.writeText(url).then(() => {
                          const id = `${empresaLinks.id}:${chave}`;
                          setLinksCopiados(id);
                          setTimeout(() => setLinksCopiados((atual) => (atual === id ? '' : atual)), 2500);
                        });
                      }}
                    >
                      {linksCopiados === `${empresaLinks.id}:${chave}` ? 'Copiado!' : 'Copiar'}
                    </button>
                  </div>
                </div>
              ))}
            </div>
            <div className="acoes" style={{ marginTop: 14 }}>
              <button
                className="btn"
                onClick={() => {
                  const texto = [
                    `Olá! Seu PlinWeb está pronto.`,
                    ``,
                    `Link de agendamento (para suas clientes):`,
                    `${window.location.origin}/${empresaLinks.slug}`,
                    ``,
                    `Link do painel (admin):`,
                    `${window.location.origin}/admin/${empresaLinks.slug}`,
                  ].join('\n');
                  void navigator.clipboard.writeText(texto).then(() => {
                    const id = `${empresaLinks.id}:mensagem`;
                    setLinksCopiados(id);
                    setTimeout(() => setLinksCopiados((atual) => (atual === id ? '' : atual)), 2500);
                  });
                }}
              >
                {linksCopiados === `${empresaLinks.id}:mensagem` ? 'Copiado!' : 'Copiar mensagem pronta'}
              </button>
              <button className="btn btn-secundario" onClick={() => setEmpresaLinks(null)}>Fechar</button>
            </div>
          </div>
        </div>
      )}
      {erro && <p className="erro">{erro}</p>}
            <button className="btn" type="submit" disabled={enviando}>{enviando ? <><span className="spinner" />Entrando…</> : 'Entrar'}</button>
          </form>
          {!mostrarEsqueci ? (
            <p className="login-esqueci"><button className="link-texto" type="button" onClick={() => setMostrarEsqueci(true)}>Esqueci minha senha</button></p>
          ) : (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                setErro('');
                setAvisoEsqueci('');
                void api<{ mensagem: string }>('/api/master/esqueci-senha', { method: 'POST', body: JSON.stringify({ email: emailEsqueci }) })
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



  async function enviarVideoTutorial(chave: string, arquivo: File, topico = 'principal') {
    setOcupado(true);
    try {
      const form = new FormData();
      form.append('arquivo', arquivo);
      form.append('topico', topico);
      if (!sessao) return;
      await apiForm(`/api/master/tutoriais/${chave}/video`, form, sessao.token);
      await carregarTutoriais();
    } catch (e) {
      alert(e instanceof Error ? e.message : 'Não foi possível enviar o vídeo.');
    } finally {
      setOcupado(false);
    }
  }

  async function removerVideoTutorial(chave: string, topico = 'principal') {
    if (!confirm('Remover o vídeo deste tópico? A página pública volta a mostrar "Vídeo em breve".')) return;
    setOcupado(true);
    try {
      if (!sessao) return;
      await api(`/api/master/tutoriais/${chave}/video?topico=${encodeURIComponent(topico)}`, { method: 'DELETE' }, sessao.token);
      await carregarTutoriais();
    } catch (e) {
      alert(e instanceof Error ? e.message : 'Não foi possível remover o vídeo.');
    } finally {
      setOcupado(false);
    }
  }

  const NAV = [
    { id: 'empresas' as Aba, rotulo: 'Empresas', icone: (<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="4" y="3" width="16" height="18" rx="1" /><path d="M9 21v-4h6v4M8 7h2m4 0h2M8 11h2m4 0h2" /></svg>) },
    { id: 'pagamentos' as Aba, rotulo: 'Pagamentos', icone: (<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="2" y="5" width="20" height="14" rx="2" /><path d="M2 10h20" /></svg>) },
    { id: 'dominios' as Aba, rotulo: 'Domínios', icone: (<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="10" /><path d="M2 12h20M12 2a15.3 15.3 0 0 1 0 20 15.3 15.3 0 0 1 0-20z" /></svg>) },
    { id: 'tutoriais' as Aba, rotulo: 'Tutoriais', icone: (<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="2" y="5" width="20" height="14" rx="2" /><path d="m10 9 5 3-5 3z" /></svg>) },
    { id: 'representantes' as Aba, rotulo: 'Representantes', icone: (<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M12 2v20M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6" /></svg>) },
    { id: 'botmaster' as Aba, rotulo: 'Bot Master', icone: (<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M8 12h.01M12 12h.01M16 12h.01" /><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z" /></svg>) },
    { id: 'botempresas' as Aba, rotulo: 'Bot Empresas', icone: (<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="3" y="4" width="18" height="18" rx="2" /><path d="M16 2v4M8 2v4M3 10h18" /></svg>) },
    { id: 'suporte' as Aba, rotulo: 'Suporte', icone: (<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z" /></svg>) },
    { id: 'metas' as Aba, rotulo: 'Metas', icone: (<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="10" /><circle cx="12" cy="12" r="6" /><circle cx="12" cy="12" r="2" /></svg>) },
    { id: 'config' as Aba, rotulo: 'Configuração', icone: (<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" /></svg>) },
  ];

  return (
    <div className="container master-container">
      {ocupado && <div className="processando" role="status"><span className="spinner" />Processando…</div>}
      <header className="master-topo">
        <div className="master-topo-info">
          <span className="master-logo" aria-hidden="true">
            <img src="https://mvfrgywpmpwwblkxyrci.supabase.co/storage/v1/object/public/imagens/39acb681-dfaf-4021-9423-693b72e8fe4b/1796675333659-cd5dad36.png" alt="" />
          </span>
          <div>
            <h1>Master — PlinWeb</h1>
            <p>{sessao.usuario.nome_usuario} (plataforma)</p>
          </div>
        </div>
        <button className="master-sair" onClick={sair}>Sair</button>
      </header>
      <div className="abas abas-principal">
        {NAV.map((item) => (
          <button key={item.id} className={aba === item.id ? 'ativa' : ''} onClick={() => setAba(item.id)}>
            {item.id === 'pagamentos' && pendentes.length > 0 ? `Pagamentos (${pendentes.length})` : item.rotulo}
          </button>
        ))}
      </div>
      <nav className="master-nav-inferior" aria-label="Navegação principal">
        {NAV.map((item) => (
          <button key={item.id} className={aba === item.id ? 'ativa' : ''} onClick={() => setAba(item.id)}>
            <span className="master-nav-icone">
              {item.icone}
              {item.id === 'pagamentos' && pendentes.length > 0 && <span className="master-nav-badge">{pendentes.length}</span>}
            </span>
            <span>{item.rotulo}</span>
          </button>
        ))}
      </nav>
      {empresaLinks && (
        <div className="modal-fundo modal-frente" onClick={() => setEmpresaLinks(null)}>
          <div className="modal" onClick={(ev) => ev.stopPropagation()}>
            <h2>Links de acesso</h2>
            <p className="muted">{empresaLinks.nome_exibicao} (/{empresaLinks.slug})</p>
            <div className="links-empresa">
              {([
                ['agendamento', 'Agendamento (para as clientes)', `${window.location.origin}/${empresaLinks.slug}`],
                ['admin', 'Admin (painel da empresa)', `${window.location.origin}/admin/${empresaLinks.slug}`],
                ...(empresaLinks.site_adicional_ativo ? [['site', 'Site do salão', `${window.location.origin}/${empresaLinks.slug}/site`] as const] : []),
              ] as const).map(([chave, rotulo, url]) => (
                <div key={chave}>
                  <strong>{rotulo}</strong>
                  <div className="link-linha">
                    <span><a href={url} target="_blank" rel="noreferrer">{url}</a></span>
                    <button
                      className="btn btn-secundario btn-copiar"
                      onClick={() => {
                        void navigator.clipboard.writeText(url).then(() => {
                          const id = `${empresaLinks.id}:${chave}`;
                          setLinksCopiados(id);
                          setTimeout(() => setLinksCopiados((atual) => (atual === id ? '' : atual)), 2500);
                        });
                      }}
                    >
                      {linksCopiados === `${empresaLinks.id}:${chave}` ? 'Copiado!' : 'Copiar'}
                    </button>
                  </div>
                </div>
              ))}
            </div>
            <div className="acoes" style={{ marginTop: 14 }}>
              <button
                className="btn"
                onClick={() => {
                  const texto = [
                    `Olá! Seu PlinWeb está pronto.`,
                    ``,
                    `Link de agendamento (para suas clientes):`,
                    `${window.location.origin}/${empresaLinks.slug}`,
                    ``,
                    `Link do painel (admin):`,
                    `${window.location.origin}/admin/${empresaLinks.slug}`,
                  ].join('\n');
                  void navigator.clipboard.writeText(texto).then(() => {
                    const id = `${empresaLinks.id}:mensagem`;
                    setLinksCopiados(id);
                    setTimeout(() => setLinksCopiados((atual) => (atual === id ? '' : atual)), 2500);
                  });
                }}
              >
                {linksCopiados === `${empresaLinks.id}:mensagem` ? 'Copiado!' : 'Copiar mensagem pronta'}
              </button>
              <button className="btn btn-secundario" onClick={() => setEmpresaLinks(null)}>Fechar</button>
            </div>
          </div>
        </div>
      )}
      {erro && <p className="erro">{erro}</p>}
      {aviso && <p className="ok">{aviso}</p>}

      {modalVisitas && (visitas.some((v) => v.status === 'visita_pendente') || pedidos.some((pd) => pd.status === 'pedido_produzir')) && (
        <div className="modal-fundo" onClick={() => setModalVisitas(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h3>🚗 Visita pra agendar</h3>
            {pedidos.filter((pd) => pd.status === 'pedido_produzir').map((pd) => (
              <p key={pd.id}>📦 <strong>{pd.nome ?? pd.telefone}</strong>: pedido de {pd.contexto?.qtd ?? '?'} álbuns pra produzir (R$ {(pd.contexto?.total ?? 0).toFixed(2).replace('.', ',')}).</p>
            ))}
            {visitas.filter((v) => v.status === 'visita_pendente').map((v) => (
              <p key={v.id}><strong>{v.nome ?? v.telefone}</strong> topou uma visita sem compromisso. {v.pergunta}</p>
            ))}
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button className="btn" onClick={() => { setModalVisitas(false); setAba('metas'); }}>Agendar agora</button>
              <button className="btn btn-secundario" onClick={() => setModalVisitas(false)}>Depois</button>
            </div>
          </div>
        </div>
      )}

      {qrPedido && (
        <div className="modal-fundo" onClick={() => setQrPedido(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()} style={{ textAlign: 'center' }}>
            <h3>Pix de R$ {qrPedido.valor.toFixed(2).replace('.', ',')}</h3>
            <img src={qrPedido.qrDataUrl} alt="QR Code Pix" style={{ width: 260, height: 260 }} />
            <p className="muted">Mostra pro cliente escanear, ou manda no WhatsApp dele.</p>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'center' }}>
              <button className="btn" onClick={() => void acao(async () => { await api(`/api/master/pedidos/${qrPedido.id}/enviar-qr`, { method: 'POST' }, token); }, 'QR enviado no WhatsApp do cliente.')}>Enviar no WhatsApp</button>
              <button className="btn btn-secundario" onClick={() => { void navigator.clipboard?.writeText(qrPedido.copiaCola); }}>Copiar código</button>
              <button className="btn btn-secundario" onClick={() => setQrPedido(null)}>Fechar</button>
            </div>
          </div>
        </div>
      )}

      {aba === 'metas' && (
        <section className="card">
          <h2>Metas — visitas</h2>
          <h3>Aguardando agendamento</h3>
          {visitas.filter((v) => v.status === 'visita_pendente' || v.status === 'visita_proposta').length === 0 && <p className="muted">Nenhuma visita aguardando. Quando um cliente topar uma visita sem compromisso, ela aparece aqui com o dia que ele sugeriu.</p>}
          {visitas.filter((v) => v.status === 'visita_pendente' || v.status === 'visita_proposta').map((v) => (
            <div key={v.id} className="linha-lista" style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginBottom: 8 }}>
              <span style={{ flex: 1 }}><strong>{v.nome ?? v.telefone}</strong> · {v.telefone}<br />
                <span className="muted">{v.status === 'visita_proposta' ? 'Proposta enviada — aguardando o cliente confirmar.' : (v.contexto?.dia_sugerido ? `Cliente sugeriu: "${v.contexto.dia_sugerido}"` : 'Aguardando o cliente dizer o dia.')}</span>
              </span>
              {v.status === 'visita_pendente' && (
                <>
                  <button className="btn" disabled={!v.contexto?.dia_sugerido} onClick={() => void acao(async () => { await api(`/api/master/visitas/${v.id}/confirmar`, { method: 'POST' }, token); setVisitas(await api<typeof visitas>('/api/master/visitas', {}, token)); }, 'Confirmação enviada — a Lia voltou a falar com o cliente.')}>Confirmar esse dia</button>
                  <button className="btn btn-secundario" disabled={!v.contexto?.dia_sugerido} onClick={() => void acao(async () => { await api(`/api/master/visitas/${v.id}/pedir-outro-dia`, { method: 'POST' }, token); setVisitas(await api<typeof visitas>('/api/master/visitas', {}, token)); }, 'A Lia pediu outro dia ao cliente.')}>Pedir outro dia</button>
                  <input type="datetime-local" value={visitaData[v.id] ?? ''} onChange={(e) => setVisitaData({ ...visitaData, [v.id]: e.target.value })} />
                  <button className="btn btn-secundario" disabled={!visitaData[v.id]} onClick={() => void acao(async () => { await api(`/api/master/visitas/${v.id}/propor`, { method: 'POST', body: JSON.stringify({ data_hora: visitaData[v.id] }) }, token); setVisitas(await api<typeof visitas>('/api/master/visitas', {}, token)); }, 'Proposta enviada ao cliente.')}>Propor esse dia</button>
                </>
              )}
              <button className="btn btn-secundario" onClick={() => void acao(async () => { await api(`/api/master/visitas/${v.id}/concluir`, { method: 'POST', body: JSON.stringify({ status: 'visita_cancelada' }) }, token); setVisitas(await api<typeof visitas>('/api/master/visitas', {}, token)); }, 'Visita cancelada.')}>Cancelar</button>
            </div>
          ))}
          <h3>Pedidos pra produzir</h3>
          {pedidos.length === 0 && <p className="muted">Nenhum pedido. Quando um cliente fechar, o pedido aparece aqui com a quantidade pra produzir.</p>}
          {pedidos.map((pd) => (
            <div key={pd.id} className="linha-lista" style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginBottom: 8 }}>
              <span style={{ flex: 1 }}><strong>{pd.nome ?? pd.telefone}</strong> · {pd.telefone}<br />
                <span className="muted">{pd.contexto?.qtd ?? '?'} álbuns · R$ {(pd.contexto?.total ?? 0).toFixed(2).replace('.', ',')} · {pd.contexto?.forma === 'pix_antes' ? 'Pix antes' : pd.contexto?.forma === 'cartao_retirada' ? 'Cartão na retirada' : 'Pix na retirada'} · {pd.status === 'pedido_pronto' ? 'Pronto' : 'Produzir'}{pd.contexto?.dados ? ` · ${pd.contexto.dados}` : ''}</span>
              </span>
              <button className="btn btn-secundario" onClick={() => void acao(async () => { const qr = await api<{ copiaCola: string; qrDataUrl: string; valor: number }>(`/api/master/pedidos/${pd.id}/qr`, { method: 'POST' }, token); setQrPedido({ id: pd.id, ...qr }); }, 'QR gerado — mostra pro cliente escanear.')}>Gerar QR Pix</button>
              {pd.status === 'pedido_produzir' && <button className="btn" onClick={() => void acao(async () => { await api(`/api/master/pedidos/${pd.id}/status`, { method: 'POST', body: JSON.stringify({ status: 'pedido_pronto' }) }, token); setPedidos(await api<typeof pedidos>('/api/master/pedidos', {}, token)); }, 'Pedido pronto — cliente avisado no WhatsApp.')}>Marcar pronto</button>}
              {pd.status === 'pedido_pronto' && <button className="btn" onClick={() => void acao(async () => { await api(`/api/master/pedidos/${pd.id}/status`, { method: 'POST', body: JSON.stringify({ status: 'pedido_entregue' }) }, token); setPedidos(await api<typeof pedidos>('/api/master/pedidos', {}, token)); }, 'Pedido entregue. 🎉')}>Entregue</button>}
              <button className="btn btn-secundario" onClick={() => void acao(async () => { await api(`/api/master/pedidos/${pd.id}/status`, { method: 'POST', body: JSON.stringify({ status: 'pedido_cancelado' }) }, token); setPedidos(await api<typeof pedidos>('/api/master/pedidos', {}, token)); }, 'Pedido cancelado.')}>Cancelar</button>
            </div>
          ))}
          <h3>Visitas agendadas</h3>
          {visitas.filter((v) => v.status === 'visita_agendada').length === 0 && <p className="muted">Nenhuma visita agendada.</p>}
          {visitas.filter((v) => v.status === 'visita_agendada').map((v) => (
            <div key={v.id} className="linha-lista" style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginBottom: 8 }}>
              <span style={{ flex: 1 }}><strong>{v.nome ?? v.telefone}</strong> · {v.telefone}<br /><span className="muted">{v.contexto?.data_hora ? new Date(v.contexto.data_hora).toLocaleString('pt-BR') : (v.contexto?.dia_sugerido ?? '')}</span></span>
              <button className="btn" onClick={() => void acao(async () => { await api(`/api/master/visitas/${v.id}/concluir`, { method: 'POST', body: JSON.stringify({ status: 'visita_concluida' }) }, token); setVisitas(await api<typeof visitas>('/api/master/visitas', {}, token)); }, 'Visita marcada como feita. 💪')}>Visita feita</button>
              <button className="btn btn-secundario" onClick={() => void acao(async () => { await api(`/api/master/visitas/${v.id}/concluir`, { method: 'POST', body: JSON.stringify({ status: 'visita_cancelada' }) }, token); setVisitas(await api<typeof visitas>('/api/master/visitas', {}, token)); }, 'Visita cancelada.')}>Cancelar</button>
            </div>
          ))}
        </section>
      )}

      {aba === 'empresas' && (
        <>
          <div className="subabas">
            <button className={subAbaEmpresas === 'consulta' ? 'ativa' : ''} onClick={() => setSubAbaEmpresas('consulta')}>
              Consulta ({empresas.length})
            </button>
            <button className={subAbaEmpresas === 'cadastro' ? 'ativa' : ''} onClick={() => setSubAbaEmpresas('cadastro')}>
              Cadastro
            </button>
          </div>
          {subAbaEmpresas === 'cadastro' && (
          <div className="card">
            <h2>Cadastrar empresa</h2>
            <form onSubmit={cadastrarEmpresa}>
              <label>Nome da empresa (como aparece pro cliente)</label>
              <input
                value={novaEmpresa.nome_exibicao}
                onChange={(e) => {
                  const nome = e.target.value;
                  setNovaEmpresa((n) => ({ ...n, nome_exibicao: nome, slug: n.slugEditado ? n.slug : gerarSlugWeb(nome) }));
                }}
                placeholder="Ex.: Salão da Maria"
                required
              />
              <label>Endereço no site (link da empresa)</label>
              <input
                value={novaEmpresa.slug}
                onChange={(e) => setNovaEmpresa((n) => ({ ...n, slug: gerarSlugWeb(e.target.value), slugEditado: true }))}
                placeholder="salao-da-maria"
                required
              />
              <label>Tipo de negócio</label>
              <select value={novaEmpresa.tipo} onChange={(e) => setNovaEmpresa((n) => ({ ...n, tipo: e.target.value }))}>
                <option value="agendamento">Agendamento (salões, barbearias, estética)</option>
                <option value="turmas">Turmas (academias, aulas em turma)</option>
                <option value="comercio">Produtos / comércio (fruteiras, ferragens, padarias, bares)</option>
              </select>
              <label>Plano</label>
              <select value={novaEmpresa.plano} onChange={(e) => setNovaEmpresa((n) => ({ ...n, plano: e.target.value, extra_produtos: e.target.value === 'basico' ? false : n.extra_produtos, extra_turmas: e.target.value === 'basico' ? false : e.target.value === 'intermediario' && n.extra_produtos && n.extra_turmas ? false : n.extra_turmas }))}>
                {PLANOS_OPCOES.map((p) => (
                  <option key={p.valor} value={p.valor}>{p.rotulo}</option>
                ))}
              </select>
              {novaEmpresa.plano === 'basico' && <p className="muted">Básico: só o serviço principal, sem serviços adicionais.</p>}
              {novaEmpresa.plano !== 'basico' && (
                <>
                  <label>Serviço adicional (opcional)</label>
                  <p className="muted">{novaEmpresa.plano === 'intermediario' ? 'Intermediário: um adicional além do principal.' : 'Completo: pode ativar os dois.'} Sem marcar, entra só o principal.</p>
                  {novaEmpresa.tipo !== 'turmas' && (
                    <label className="check-linha">
                      <input type="checkbox" checked={novaEmpresa.extra_turmas} onChange={(e) => setNovaEmpresa((n) => ({ ...n, extra_turmas: e.target.checked, extra_produtos: n.plano === 'intermediario' ? false : n.extra_produtos }))} />
                      Turmas — aulas em turma, alunos e mensalidades
                    </label>
                  )}
                  {(novaEmpresa.tipo === 'agendamento' || novaEmpresa.tipo === 'turmas') && (
                    <label className="check-linha">
                      <input type="checkbox" checked={novaEmpresa.extra_produtos} onChange={(e) => setNovaEmpresa((n) => ({ ...n, extra_produtos: e.target.checked, extra_turmas: n.plano === 'intermediario' ? false : n.extra_turmas }))} />
                      Produtos — estoque e venda de produtos
                    </label>
                  )}
                </>
              )}
              <label>WhatsApp da empresa (opcional, DDD + número)</label>
              <input value={novaEmpresa.whatsapp_telefone} onChange={(e) => setNovaEmpresa((n) => ({ ...n, whatsapp_telefone: e.target.value }))} placeholder="(51) 99999-9999" />
              <label>Meses de cortesia (período de teste grátis)</label>
              <input
                type="number"
                min={0}
                max={12}
                value={novaEmpresa.teste_meses}
                onChange={(e) => setNovaEmpresa((n) => ({ ...n, teste_meses: e.target.value }))}
              />

              <label>Usuário master da empresa</label>
              <input value={novaEmpresa.master_usuario} onChange={(e) => setNovaEmpresa((n) => ({ ...n, master_usuario: e.target.value }))} placeholder="Ex.: maria" required />
              <label>E-mail do master (pra recuperar a senha)</label>
              <input type="email" value={novaEmpresa.master_email} onChange={(e) => setNovaEmpresa((n) => ({ ...n, master_email: e.target.value }))} required />
              <label>Senha inicial do master</label>
              <CampoSenha value={novaEmpresa.master_senha} onChange={(v) => setNovaEmpresa((n) => ({ ...n, master_senha: v }))} required minLength={6} autoComplete="new-password" />
              <button className="btn" type="submit">Cadastrar empresa</button>
            </form>
          </div>
          )}
          {subAbaEmpresas === 'consulta' && (
          <>
          <div className="card">
            <h2>Empresas cadastradas</h2>
            {empresaCriada && (
              <p className="ok">
                Empresa {empresaCriada.nome_exibicao} cadastrada. Link de agendamento: {window.location.origin}/{empresaCriada.slug} · Admin: {window.location.origin}/admin/{empresaCriada.slug}
              </p>
            )}
            <input
              value={buscaEmpresa}
              onChange={(e) => setBuscaEmpresa(e.target.value)}
              placeholder="Buscar por nome ou endereço (slug)…"
              aria-label="Buscar empresa"
            />
            {carregandoEmpresas && empresas.length === 0 && (
              <p className="carregando"><span className="spinner" aria-hidden="true" /> Carregando empresas…</p>
            )}
            {!carregandoEmpresas && empresas.length === 0 && <p className="muted">Nenhuma empresa cadastrada ainda. Use a subaba Cadastro.</p>}
            {empresas.length > 0 && empresas.filter((e) => `${e.nome_exibicao} ${e.slug}`.toLowerCase().includes(buscaEmpresa.trim().toLowerCase())).length === 0 && (
              <p className="muted">Nenhuma empresa encontrada para "{buscaEmpresa}".</p>
            )}
          </div>
            {empresas
              .filter((e) => `${e.nome_exibicao} ${e.slug}`.toLowerCase().includes(buscaEmpresa.trim().toLowerCase()))
              .map((e) => (
              <button key={e.id} className="card" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, width: '100%', textAlign: 'left', cursor: 'pointer' }} onClick={() => setEmpresaAbertaId(e.id)}>
                <span><strong>{e.nome_exibicao}</strong></span>
                <span className="muted">{({ agendamento: 'Agendamento', turmas: 'Turmas', loja: 'Loja', comercio: 'Comércio' } as Record<string, string>)[(e as { tipo?: string | null }).tipo ?? ''] ?? 'Agendamento'} · {e.plano_nome ?? e.plano} · {e.situacao === 'teste' ? `Teste${e.teste_ate ? ` até ${formatarDataCurta(e.teste_ate)}` : ''}` : e.situacao === 'aguardando_confirmacao' ? <span style={{ color: '#D97706', fontWeight: 700 }}>Aguarda</span> : (e.situacao === 'pendente' || e.situacao === 'bloqueada' || e.bloqueada) ? <span style={{ color: '#DC2626', fontWeight: 700 }}>Atrasado</span> : <span style={{ color: '#16A34A', fontWeight: 700 }}>Em dia</span>}</span>
              </button>
            ))}
            {empresaAbertaId && (() => {
              const e = empresas.find((x) => x.id === empresaAbertaId);
              if (!e) return null;
              return (
              <div className="modal-fundo" onClick={() => setEmpresaAbertaId(null)}>
              <div className="modal modal-largo" onClick={(ev) => ev.stopPropagation()}>
              <div className="modal-cabecalho">
                <h2>{e.nome_exibicao}</h2>
                <button className="modal-fechar" aria-label="Fechar" onClick={() => setEmpresaAbertaId(null)}>×</button>
              </div>
              <div className="linha" style={{ borderBottom: 'none', padding: 0 }}>
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
                    <span>
                      <strong>{e.nome_exibicao}</strong>
                      {e.situacao === 'teste' && (
                        <span className="selo-status selo-teste" style={{ marginLeft: 8 }}>
                          Em teste{e.teste_ate ? ` (${formatarDataCurta(e.teste_ate)})` : ''}
                        </span>
                      )}
                    </span>
                    <button className="btn btn-secundario btn-copiar" onClick={() => setEmpresaLinks(e)}>
                      Links
                    </button>
                  </div>
                  <div className="muted">
                    <div>WhatsApp: {e.whatsapp_telefone ?? 'não cadastrado'}</div>
                    {e.master && <div>E-mail: {e.master.email}</div>}
                  </div>
                  {e.situacao !== 'teste' && (
                    <div className={e.bloqueada ? 'erro' : 'muted'}>
                      {e.bloqueio_manual ? 'Bloqueada manualmente por você' : (ROTULO_SITUACAO[e.situacao ?? ''] ?? e.situacao)}
                      {(e.situacao === 'pendente' || e.situacao === 'bloqueada') && e.vencimento ? ` · venceu/vence em ${formatarDataCurta(e.vencimento)} · tolerância até ${e.tolerancia_ate ? formatarDataCurta(e.tolerancia_ate) : ''}` : ''}
                    </div>
                  )}
                  <div className="acoes" style={{ marginTop: 6 }}>
                    <button
                      className="btn btn-secundario"
                      onClick={() =>
                        void acao(
                          () => api(`/api/master/empresas/${e.id}/site`, { method: 'PUT', body: JSON.stringify({ ativo: !e.site_adicional_ativo }) }, token).then(() => undefined),
                          e.site_adicional_ativo ? `Site de ${e.nome_exibicao} desativado.` : `Site de ${e.nome_exibicao} ativado (+R$ 9,90/mês).`,
                        )
                      }
                    >
                      {e.site_adicional_ativo ? 'Site: ligado' : 'Site: desligado'}
                    </button>
                    {(['produtos', 'mensalidades', 'turmas'] as const).map((extra) => {
                      const ativo = Boolean((e as { extras?: Record<string, boolean> }).extras?.[extra]);
                      return (
                        <button
                          key={extra}
                          className="btn btn-secundario"
                          onClick={() =>
                            void acao(
                              () => api(`/api/master/empresas/${e.id}/extras`, { method: 'PUT', body: JSON.stringify({ [extra]: !ativo }) }, token).then(() => undefined),
                              ativo ? `Extra ${extra} desligado em ${e.nome_exibicao}.` : `Extra ${extra} ligado em ${e.nome_exibicao}.`,
                            )
                          }
                        >
                          {extra === 'produtos' ? 'Produtos' : extra === 'mensalidades' ? 'Mensalidades' : 'Turmas'}: {ativo ? 'ligado' : 'desligado'}
                        </button>
                      );
                    })}
                    {editandoWhats?.id === e.id ? (
                      <>
                        <input
                          value={editandoWhats.valor}
                          onChange={(ev) => setEditandoWhats({ id: e.id, valor: ev.target.value })}
                          placeholder="(51) 99999-9999"
                          style={{ maxWidth: 170 }}
                        />
                        <button
                          className="btn"
                          onClick={() => {
                            const valor = editandoWhats.valor;
                            setEditandoWhats(null);
                            void acao(
                              () => api(`/api/master/empresas/${e.id}/whatsapp`, { method: 'PUT', body: JSON.stringify({ whatsapp_telefone: valor }) }, token).then(() => undefined),
                              `WhatsApp de ${e.nome_exibicao} atualizado.`,
                            );
                          }}
                        >
                          Salvar WhatsApp
                        </button>
                        <button className="btn btn-secundario" onClick={() => setEditandoWhats(null)}>
                          Cancelar
                        </button>
                      </>
                    ) : (
                      <button className="btn btn-secundario" onClick={() => setEditandoWhats({ id: e.id, valor: (e as { whatsapp_telefone?: string | null }).whatsapp_telefone ?? '' })}>
                        WhatsApp: {(e as { whatsapp_telefone?: string | null }).whatsapp_telefone ?? 'sem número'} — editar
                      </button>
                    )}
                    {excluirConfirmando === e.id ? (
                      <>
                        <span className="muted">Excluir {e.nome_exibicao} ({e.slug}) e todos os dados? Não tem volta.</span>
                        <button
                          className="btn btn-perigo"
                          onClick={() => {
                            setExcluirConfirmando(null);
                            void acao(
                              () => api(`/api/master/empresas/${e.id}`, { method: 'DELETE' }, token).then(() => undefined),
                              `Empresa ${e.nome_exibicao} excluída.`,
                            );
                          }}
                        >
                          Confirmar exclusão
                        </button>
                        <button className="btn btn-secundario" onClick={() => setExcluirConfirmando(null)}>
                          Cancelar
                        </button>
                      </>
                    ) : (
                      <button className="btn btn-secundario" onClick={() => setExcluirConfirmando(e.id)}>
                        Excluir
                      </button>
                    )}
                    <button
                      className="btn btn-secundario"
                      onClick={() =>
                        void acao(
                          () => api(`/api/master/empresas/${e.id}/atendente-ia`, { method: 'PUT', body: JSON.stringify({ ativo: !(e as { atendente_ia_ativo?: boolean }).atendente_ia_ativo }) }, token).then(() => undefined),
                          (e as { atendente_ia_ativo?: boolean }).atendente_ia_ativo ? `Atendente IA de ${e.nome_exibicao} desligado.` : `Atendente IA de ${e.nome_exibicao} ligado (+R$ 49,90/mês).`,
                        )
                      }
                    >
                      {(e as { atendente_ia_ativo?: boolean }).atendente_ia_ativo ? 'Atendente IA: ligado (+R$ 49,90/mês)' : 'Atendente IA: desligado (+R$ 49,90/mês)'}
                    </button>
                    <span style={{ alignSelf: 'center', fontWeight: 600 }}>Mês cortesia:</span>
                    <button
                      className="btn btn-secundario"
                      onClick={() =>
                        void acao(
                          () => api(`/api/master/empresas/${e.id}/cortesia`, { method: 'PUT', body: JSON.stringify({ meses_adicionais: 1 }) }, token).then(() => undefined),
                          `Cortesia de ${e.nome_exibicao} estendida em 1 mês.`,
                        )
                      }
                    >
                      +1
                    </button>
                    <button
                      className="btn btn-secundario"
                      onClick={() =>
                        void acao(
                          () => api(`/api/master/empresas/${e.id}/cortesia`, { method: 'PUT', body: JSON.stringify({ meses_adicionais: -1 }) }, token).then(() => undefined),
                          `Cortesia de ${e.nome_exibicao} reduzida em 1 mês.`,
                        )
                      }
                    >
                      -1
                    </button>
                  </div>
                </div>
                <div>
                  <select
                    value={e.plano}
                    onChange={(ev) =>
                      void acao(
                        () => api(`/api/master/empresas/${e.id}/plano`, { method: 'PUT', body: JSON.stringify({ plano: ev.target.value }) }, token).then(() => undefined),
                        `Plano de ${e.nome_exibicao} atualizado.`,
                      )
                    }
                  >
                    {PLANOS_OPCOES.map((p) => (
                      <option key={p.valor} value={p.valor}>{p.rotulo}</option>
                    ))}
                  </select>
                  <div>{ROTULO_STATUS_PAGAMENTO[e.pagamento_mes.status] ?? e.pagamento_mes.status}</div>
                </div>
              </div>
              </div>
              </div>
              );
            })()}
          </>
          )}
        </>
      )}

      {aba === 'pagamentos' && (
        <>
          <div className="subabas">
            <button className={subAbaPagamentos === 'comprovantes' ? 'ativa' : ''} onClick={() => setSubAbaPagamentos('comprovantes')}>
              Comprovantes{pendentes.length > 0 ? ` (${pendentes.length})` : ''}
            </button>
            <button className={subAbaPagamentos === 'mensalidades' ? 'ativa' : ''} onClick={() => setSubAbaPagamentos('mensalidades')}>
              Mensalidades{empresas.filter((e) => e.situacao === 'pendente' || e.situacao === 'bloqueada').length > 0 ? ` (${empresas.filter((e) => e.situacao === 'pendente' || e.situacao === 'bloqueada').length})` : ''}
            </button>
            <button className={subAbaPagamentos === 'historico' ? 'ativa' : ''} onClick={() => setSubAbaPagamentos('historico')}>
              Histórico
            </button>
            <button className={subAbaPagamentos === 'whatsapp' ? 'ativa' : ''} onClick={() => setSubAbaPagamentos('whatsapp')}>
              WhatsApp
            </button>
          </div>
          {subAbaPagamentos === 'comprovantes' && (
          <div className="card">
            <h2>Conferir comprovantes ({pendentes.length})</h2>
            <p className="muted">Empresas que pagaram e enviaram o comprovante. Abra o comprovante, confira se o dinheiro caiu na sua conta e confirme o recebimento para manter o serviço liberado.</p>
            {pendentes.length === 0 && <p className="muted">Nenhum comprovante aguardando conferência.</p>}
            {pendentes.map((p) => linhaPagamento(p))}
          </div>
          )}
          {subAbaPagamentos === 'mensalidades' && (
          <>
          <div className="card">
            <h2>Mensalidades do mês</h2>
            <p className="muted">Situação de cada empresa neste mês. Se o pagamento caiu direto na sua conta (sem comprovante no sistema), confirme aqui mesmo.</p>
            {carregandoEmpresas && empresas.length === 0 && (
              <p className="carregando"><span className="spinner" aria-hidden="true" /> Carregando empresas…</p>
            )}
            {!carregandoEmpresas && empresas.length === 0 && <p className="muted">Nenhuma empresa cadastrada.</p>}
          </div>
            {empresas.map((e) => (
              <div className="card" key={e.id}>
              <div className="linha" style={{ borderBottom: 'none', padding: 0 }}>
                <div>
                  <div className="nome-com-selo">
                    <strong>{e.nome_exibicao}</strong>
                    <span className={`selo-status ${e.bloqueada || e.bloqueio_manual ? 'selo-bloqueada' : e.situacao === 'teste' ? 'selo-teste' : e.situacao === 'em_dia' ? 'selo-ok' : 'selo-pendente'}`}>
                      {e.bloqueio_manual ? 'Bloqueada manualmente' : e.situacao === 'teste' ? `Em teste${e.teste_ate ? ` (${formatarDataCurta(e.teste_ate)})` : ''}` : (ROTULO_SITUACAO[e.situacao ?? ''] ?? e.situacao)}
                    </span>
                  </div>
                  {e.dominio && (
                    <div className="muted">
                      Domínio: {e.dominio} ({e.dominio_tipo === 'plinweb' ? (e.dominio_pendente ? 'aguardando pagamento para registrar' : `ativo até ${e.dominio_vencimento ? formatarDataCurta(e.dominio_vencimento) : ''}`) : 'próprio da cliente, configurar'})
                    </div>
                  )}
                  {e.situacao !== 'teste' && (
                    <div className="muted">
                      {formatarPreco(e.pagamento_mes.valor)}
                      {(e.situacao === 'pendente' || e.situacao === 'bloqueada') && e.vencimento ? ` · vencimento ${formatarDataCurta(e.vencimento)}` : ''}
                    </div>
                  )}
                </div>
                <div className="acoes">
                  {e.situacao === 'em_dia' && <span className="ok">✓ Pago</span>}
                  {e.situacao === 'teste' && (
                    <>
                      {e.pagamento_mes && Number(e.pagamento_mes.valor) > 0 && e.pagamento_mes.status !== 'confirmado' ? (
                        <>
                          <span className="muted">WhatsApp do teste: {formatarPreco(Number(e.pagamento_mes.valor))}</span>
                          <button
                            className="btn"
                            onClick={() =>
                              acao(async () => {
                                await api(`/api/master/pagamentos/${e.pagamento_mes!.id}/confirmar`, { method: 'POST' }, token);
                              }, `WhatsApp de ${e.nome_exibicao} confirmado.`)
                            }
                          >
                            Confirmar pagamento
                          </button>
                        </>
                      ) : null}
                      <button
                        className="btn btn-secundario"
                        onClick={() =>
                          acao(async () => {
                            const agora = new Date();
                            const venc = new Date(agora.getFullYear(), agora.getMonth(), 10, 23, 59, 59);
                            if (venc.getTime() <= agora.getTime()) venc.setMonth(venc.getMonth() + 1);
                            const mesAtual = `${venc.getFullYear()}-${String(venc.getMonth() + 1).padStart(2, '0')}`;
                            await api(`/api/master/empresas/${e.id}/cortesia`, { method: 'PUT', body: JSON.stringify({ primeiro_mes_pago: mesAtual }) }, token);
                          }, `Cortesia de ${e.nome_exibicao} encerrada. A mensalidade já pode ser confirmada aqui.`)
                        }
                      >
                        Encerrar cortesia
                      </button>
                      {e.site_adicional_ativo && (
                        <button
                          className="btn btn-secundario"
                          onClick={() =>
                            void acao(
                              () => api(`/api/master/empresas/${e.id}/site`, { method: 'PUT', body: JSON.stringify({ cobrar_no_teste: !e.site_cobrar_no_teste }) }, token).then(() => undefined),
                              e.site_cobrar_no_teste ? `Site de ${e.nome_exibicao} volta a ser grátis no teste.` : `Site de ${e.nome_exibicao} passa a ser cobrado no teste (R$ 9,90, vence dia 10).`,
                            )
                          }
                        >
                          {e.site_cobrar_no_teste ? 'Site no teste: cobrando' : 'Site no teste: grátis'}
                        </button>
                      )}
                    </>
                  )}
                  {e.situacao !== 'teste' && e.situacao !== 'em_dia' && e.pagamento_id && (
                    <button
                      className="btn"
                      onClick={() =>
                        acao(async () => {
                          await api(`/api/master/pagamentos/${e.pagamento_id}/confirmar`, { method: 'POST' }, token);
                        }, `Pagamento de ${e.nome_exibicao} confirmado. Serviço liberado.`)
                      }
                    >
                      Confirmar pagamento
                    </button>
                  )}
                  {e.bloqueio_manual ? (
                    <button
                      className="btn btn-secundario"
                      onClick={() =>
                        acao(async () => {
                          await api(`/api/master/empresas/${e.id}/bloqueio`, { method: 'PUT', body: JSON.stringify({ bloqueado: false }) }, token);
                        }, `${e.nome_exibicao} desbloqueada.`)
                      }
                    >
                      Desbloquear
                    </button>
                  ) : (
                    <button
                      className="btn btn-perigo"
                      onClick={() =>
                        acao(async () => {
                          await api(`/api/master/empresas/${e.id}/bloqueio`, { method: 'PUT', body: JSON.stringify({ bloqueado: true }) }, token);
                        }, `${e.nome_exibicao} bloqueada na hora.`)
                      }
                    >
                      Bloquear serviço
                    </button>
                  )}
                </div>
              </div>
              </div>
            ))}
          </>
          )}
          {subAbaPagamentos === 'historico' && (
          <div className="card">
            <h2>Histórico de pagamentos</h2>
            <label>Filtrar por status</label>
            <select value={filtroStatus} onChange={(e) => setFiltroStatus(e.target.value)}>
              <option value="aguardando_confirmacao">Aguardando confirmação</option>
              <option value="aguardando_pagamento">Aguardando pagamento</option>
              <option value="confirmado">Confirmado</option>
              <option value="recusado">Recusado</option>
              <option value="">Todos</option>
            </select>
            {pagamentos.length === 0 && <p className="muted">Nenhum pagamento neste filtro.</p>}
            {pagamentos.map((p) => linhaPagamento(p))}
          </div>
          )}
          {subAbaPagamentos === 'whatsapp' && (
          <div className="card">
          <h2>Relatório de WhatsApp do mês</h2>
          <p className="muted">Você paga a Meta centralizado; cada empresa reembolsa o uso junto com a mensalidade do mês seguinte, sem margem. O fechamento conta só mensagens entregues.</p>
          <label>Mês do fechamento</label>
          <input type="month" value={mesRelatorio} onChange={(e) => setMesRelatorio(e.target.value)} />
          {relatorio ? (
            <>
              <p>Custo Meta total: <strong>{formatarPreco(relatorio.totais.custo_meta_total)}</strong> · Total a receber (mensalidades + WhatsApp): <strong>{formatarPreco(relatorio.totais.total_a_receber)}</strong> · Margem das mensalidades: <strong>{formatarPreco(relatorio.totais.margem_mensalidades)}</strong></p>
              <div className="tabela-rolavel"><table>
                <thead><tr><th>Empresa</th><th>Plano</th><th>Serviço (grátis/pagas)</th><th>Utilidade</th><th>WhatsApp</th><th>Total a receber</th></tr></thead>
                <tbody>
                  {relatorio.empresas.map((l) => (
                    <tr key={l.empresa.id}>
                      <td>{l.empresa.nome_exibicao}</td>
                      <td>{l.plano_nome} · {formatarPreco(l.valor_plano)}</td>
                      <td>{l.servico_total} ({l.servico_gratis}/{l.servico_pagas})</td>
                      <td>{l.utilidade_total}</td>
                      <td>{formatarPreco(l.custo_whatsapp)}</td>
                      <td><strong>{formatarPreco(l.total_a_receber)}</strong></td>
                    </tr>
                  ))}
                </tbody>
              </table></div>
              {relatorio.empresas.length === 0 && <p className="muted">Nenhuma empresa cadastrada.</p>}
            </>
          ) : (
            <p className="muted">Carregando relatório…</p>
          )}
          </div>
          )}
          {subAbaPagamentos === 'whatsapp' && falhas24h && (
            <div className="card" style={{ marginTop: 16 }}>
              <h2>Confirmações com problema (últimas 24h)</h2>
              <p><strong>{falhas24h.total}</strong> no total — {falhas24h.falhou} falharam e {falhas24h.aguardando_janela} aguardando a janela de 24h abrir (saem sozinhas quando a cliente mandar mensagem).</p>
            </div>
          )}
          {subAbaPagamentos === 'whatsapp' && (() => {
            const studioBella = empresas.find((e) => e.slug === 'studio-bella');
            const iaLigada = Boolean((studioBella as { atendente_ia_ativo?: boolean } | undefined)?.atendente_ia_ativo);
            return (
              <div className="card" style={{ marginTop: 16 }}>
                <h2>Empresa de teste do chat IA — Studio Bella</h2>
                <p className="muted">Demonstração do Atendente IA: com a IA ativa, quem mandar mensagem para o seu WhatsApp (51) 98947-7910 escolhe a Studio Bella e a IA responde e agenda pela conversa. Desative para parar de responder.</p>
                <p className="muted">Painel da demonstração: pw.tec.br/admin/studio-bella · usuário <strong>admin</strong> · senha <strong>admin123</strong></p>
                <div className="linha">
                  <span>Status da IA na Studio Bella: <strong>{iaLigada ? 'ativa — respondendo no WhatsApp' : 'desativada'}</strong></span>
                  <button
                    className="btn"
                    disabled={!studioBella}
                    onClick={() =>
                      studioBella &&
                      acao(
                        async () => {
                          await api(`/api/master/empresas/${studioBella.id}/atendente-ia`, { method: 'PUT', body: JSON.stringify({ ativo: !iaLigada }) }, token);
                        },
                        iaLigada ? 'IA da Studio Bella desativada. Ela parou de responder.' : 'IA da Studio Bella ativada. Mande um oi para o seu WhatsApp e escolha Studio Bella para testar.',
                      )
                    }
                  >
                    {iaLigada ? 'Desativar IA' : 'Ativar IA'}
                  </button>
                </div>
              </div>
            );
          })()}
          {subAbaPagamentos === 'whatsapp' && (
            <div className="card" style={{ marginTop: 16 }}>
              <h2>Quem atende no meu número (51) 98947-7910</h2>
              <p className="muted">Empresas ligadas ao teu WhatsApp da plataforma. Desativar tira a empresa da conversa do número sem apagar nada — reativa quando quiser. A Figurix conversa pelo roteiro do álbum: quem fala de álbum ou igreja cai direto nela.</p>
              {numeroPlataforma.length === 0 && <p className="muted">Nenhuma empresa ligada ao número ainda.</p>}
              {numeroPlataforma.map((e) => (
                <div className="linha" key={e.id} style={{ justifyContent: 'space-between' }}>
                  <span>
                    <strong>{e.nome_exibicao}</strong> <span className="muted">/{e.slug}{e.demo ? ' · demonstração' : ''}{e.slug === 'figurix' ? ' · álbum' : ''}{e.atendente_ia_ativo ? ' · IA ligada' : ''}</span>
                  </span>
                  <button
                    className="btn"
                    onClick={() =>
                      acao(
                        async () => {
                          await api(`/api/master/numero-plataforma/${e.id}`, { method: 'PUT', body: JSON.stringify({ ativo: !e.atende_no_numero }) }, token);
                        },
                        e.atende_no_numero ? `${e.nome_exibicao} saiu do teu número.` : `${e.nome_exibicao} agora atende no teu número.`,
                      )
                    }
                  >
                    {e.atende_no_numero ? 'Atende — desativar' : e.no_numero ? 'Desativada — ativar' : 'Adicionar ao número'}
                  </button>
                </div>
              ))}
              {conversasNumero.length > 0 && (
                <>
                  <h3 style={{ marginTop: 16 }}>Conversas recentes neste número</h3>
                  <p className="muted">Se tu responderes pelo aplicativo, o robô pausa por 12h naquela conversa. "Reativar robô" devolve a conversa pra automação na hora.</p>
                  {conversasNumero.map((c) => (
                    <div className="linha" key={c.telefone_cliente} style={{ justifyContent: 'space-between' }}>
                      <span><strong>{c.telefone_cliente}</strong> <span className="muted">· {c.estado === 'humano' ? 'tu estás atendendo (robô pausado)' : c.estado.startsWith('figurix') ? 'roteiro do álbum' : 'robô ativo'}</span></span>
                      {c.estado === 'humano' && (
                        <button className="btn" onClick={() => acao(async () => { await api(`/api/master/numero-plataforma/conversas/${c.telefone_cliente}/reativar`, { method: 'PUT' }, token); }, 'Robô reativado nesta conversa.')}>Reativar robô</button>
                      )}
                    </div>
                  ))}
                </>
              )}
            </div>
          )}
        </>
      )}

      {aba === 'dominios' && (
        <div className="card">
          <h2>Controle de domínios</h2>
          <p className="muted">Domínios contratados pelas empresas. O registro/renovação no registro.br é feito por você após o pagamento confirmado (pela mensalidade ou pelo QR Code manual abaixo).</p>
          {dominios.length === 0 && <p className="muted">Nenhum domínio contratado ainda.</p>}
          {dominios.map((d) => (
            <div className="card" key={d.empresa_id} style={{ marginTop: 12 }}>
              <strong>{d.dominio}</strong> — {d.empresa} (/{d.slug})
              <div className="muted">
                {d.tipo === 'plinweb' ? 'Registrado pela PlinWeb (R$ 40,00/ano)' : 'Domínio próprio da cliente (só configurar)'} · contratado em {new Date(d.contratado_em).toLocaleDateString('pt-BR')}
                {d.tipo === 'plinweb' && (d.pendente ? ' · aguardando pagamento para registrar' : ` · pago · vence em ${d.vencimento ? new Date(`${d.vencimento}T12:00:00`).toLocaleDateString('pt-BR') : ''} (${d.dias_restantes !== null ? `${d.dias_restantes} dias restantes` : ''})`)}
              </div>
              {d.tipo === 'plinweb' && (
                <div className="acoes" style={{ marginTop: 8 }}>
                  <button className="btn btn-secundario" onClick={() => acao(async () => { setPixDominio(await api(`/api/master/dominios/${d.empresa_id}/pix`, { method: 'POST' }, sessao!.token)); }, 'QR Code gerado.')}>QR Code</button>
                  <button className="btn btn-secundario" onClick={() => acao(async () => { await api(`/api/master/dominios/${d.empresa_id}/enviar-whatsapp`, { method: 'POST' }, sessao!.token); }, `Cobrança do domínio enviada no WhatsApp de ${d.empresa}.`)}>Enviar no WhatsApp</button>
                  <button className="btn" onClick={() => acao(async () => { await api(`/api/master/dominios/${d.empresa_id}/renovar`, { method: 'POST' }, sessao!.token); const r = await api<{ dominios: typeof dominios }>('/api/master/dominios', {}, sessao!.token); setDominios(r.dominios); }, `Domínio ${d.dominio} marcado como pago e renovado por 1 ano.`)}>Marcar pago / renovar</button>
                </div>
              )}
            </div>
          ))}
          {pixDominio && (
            <div className="modal-fundo" onClick={() => setPixDominio(null)}>
              <div className="modal" onClick={(ev) => ev.stopPropagation()}>
                <h3>Domínio {pixDominio.dominio}</h3>
                <p>{pixDominio.empresa} · <strong>{formatarPreco(pixDominio.valor)}</strong> (1 ano)</p>
                {pixDominio.qr_code_url && <img className="qr" src={pixDominio.qr_code_url} alt="QR Code Pix" />}
                <p className="muted">Pix copia e cola:</p>
                <p style={{ wordBreak: 'break-all', fontSize: 13 }}>{pixDominio.copia_cola}</p>
                <div className="acoes">
                  <button className="btn btn-secundario" onClick={() => acao(async () => { await navigator.clipboard.writeText(pixDominio.copia_cola); }, 'Pix copia e cola copiado.')}>Copiar Pix</button>
                  <button className="btn btn-secundario" onClick={() => setPixDominio(null)}>Fechar</button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}
      {aba === 'tutoriais' && (
        <section>
          <div className="card">
            <h2>Vídeos de tutorial</h2>
            <p className="muted">Cada aba do painel é dividida em assuntos, e cada assunto tem seu vídeo curto (MP4, WEBM ou MOV, até 100MB). Grave um vídeo por assunto, sem pressa: aba complexa, mais vídeos.</p>
            {tutoriaisErro && <p className="erro">{tutoriaisErro}</p>}
          </div>
          {tutoriais.map((t) => (
            <div className="card" key={t.chave}>
              <h3 style={{ marginTop: 0 }}>{t.titulo}</h3>
              <p className="muted">{t.descricao}</p>
              {(GUIAS[t.chave]?.secoes ?? []).map((secao) => {
                const slug = slugTopico(secao.titulo);
                const video = videosTopicos.find((v) => v.chave === t.chave && v.topico === slug)?.video_url;
                return (
                  <div key={slug} style={{ borderTop: '1px solid var(--borda, #e5e7eb)', padding: '10px 0' }}>
                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between' }}>
                      <strong>{secao.titulo}</strong>
                      <span className={video ? 'pill pill-ok' : 'muted'}>{video ? 'Vídeo no ar' : 'Vídeo em breve'}</span>
                    </div>
                    {video && <video src={video} controls playsInline preload="metadata" style={{ width: '100%', maxWidth: 360, borderRadius: 12, background: '#000', aspectRatio: '16/9', marginTop: 8 }} />}
                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 8 }}>
                      <label className="btn btn-secundario" style={{ cursor: 'pointer' }}>
                        {video ? 'Trocar vídeo' : 'Enviar vídeo curto'}
                        <input type="file" accept="video/mp4,video/webm,video/quicktime" style={{ display: 'none' }} onChange={(e) => { const f = e.target.files?.[0]; if (f) void enviarVideoTutorial(t.chave, f, slug); e.target.value = ''; }} />
                      </label>
                      {video && <button className="btn btn-perigo" onClick={() => void removerVideoTutorial(t.chave, slug)}>Remover</button>}
                    </div>
                  </div>
                );
              })}
            </div>
          ))}
        </section>
      )}

      {aba === 'botmaster' && (
        <section>
          <div className="card">
            <h2>Bot Master</h2>
            <p className="muted">Tudo da Lia num lugar só: as conversas dela, o modo de venda e os contatos que ela conhece.</p>
            <div className="subabas">
              <button className={subAbaBotMaster === 'contatos' ? 'ativa' : ''} onClick={() => setSubAbaBotMaster('contatos')}>Contatos</button>
              <button className={subAbaBotMaster === 'conversas' ? 'ativa' : ''} onClick={() => setSubAbaBotMaster('conversas')}>Editor de Conversa</button>
            </div>
          </div>
        </section>
      )}

      {aba === 'botmaster' && subAbaBotMaster === 'contatos' && (
        <section>
          <div className="card">
            <h2>Contatos da Lia</h2>
            <p className="muted">Empresas que a Lia conhece. Quando o SIM chega, ela identifica o contato pelo telefone e assume a conversa certa para o segmento dele: salões e agendamento, comércios, mensalidades ou o livrinho gospel. Cadastre em lote pedindo a query ao Dovakin, ou um a um aqui.</p>
            <div className="subabas">
              {([['igrejas', 'Igrejas', 'livrinho'], ['agendamento', 'Agendamento', 'v1'], ['turmas', 'Turmas', 'v3'], ['comercios', 'Comércios', 'v2']] as const).map(([seg, rotulo, roteiroSeg]) => (
                <button key={seg} className={segmentoContatos === seg ? 'ativa' : ''} onClick={() => { setSegmentoContatos(seg); setSubAbaContatos('consulta'); }}>{rotulo} ({contatosLia.filter((ct) => ct.roteiro === roteiroSeg).length})</button>
              ))}
            </div>
            <div className="subabas">
              <button className={subAbaContatos === 'consulta' ? 'ativa' : ''} onClick={() => setSubAbaContatos('consulta')}>Consulta</button>
              <button className={subAbaContatos === 'cadastro' ? 'ativa' : ''} onClick={() => { setSubAbaContatos('cadastro'); setEditandoContato(null); const roteiroSeg = { igrejas: 'livrinho', agendamento: 'v1', turmas: 'v3', comercios: 'v2' }[segmentoContatos]; const tipoSeg = { igrejas: 'Igreja', agendamento: 'Salão de beleza', turmas: 'Academia', comercios: 'Comércio' }[segmentoContatos]; setNovoContato({ nome: '', telefone: '', tipo: tipoSeg, roteiro: roteiroSeg, cidade: 'Rolante/RS', endereco: '', observacoes: '' }); }}>Cadastro</button>
            </div>
          </div>

          

          {subAbaContatos === 'cadastro' && (
            <div className="card">
              <h3>{editandoContato ? 'Editar contato' : 'Cadastrar contato'}</h3>
              <div className="form-grid">
                <label>Nome da empresa<input value={novoContato.nome} onChange={(e) => setNovoContato({ ...novoContato, nome: e.target.value })} placeholder="Ex.: Salão da Maria" /></label>
                <label>WhatsApp (com DDD)<input value={novoContato.telefone} onChange={(e) => setNovoContato({ ...novoContato, telefone: mascaraTelefone(e.target.value) })} onBlur={(e) => setNovoContato({ ...novoContato, telefone: telefoneCom9(e.target.value) })} placeholder="(51) 99999-0000" /></label>
                <label>Segmento
                  <select value={novoContato.tipo} onChange={(e) => { const seg = SEGMENTOS_LIA.find((x) => x.tipo === e.target.value); setNovoContato({ ...novoContato, tipo: e.target.value, roteiro: seg?.roteiro ?? novoContato.roteiro }); }}>
                    {SEGMENTOS_LIA.map((seg) => <option key={seg.tipo} value={seg.tipo}>{seg.tipo}</option>)}
                  </select>
                </label>
                <label>A Lia vende
                  <select value={novoContato.roteiro} onChange={(e) => setNovoContato({ ...novoContato, roteiro: e.target.value })}>
                    <option value="v1">Salões e agendamento</option>
                    <option value="v2">Comércios</option>
                    <option value="v3">Mensalidades</option>
                    <option value="livrinho">Livrinho gospel</option>
                  </select>
                </label>
                <label>Cidade<input value={novoContato.cidade} onChange={(e) => setNovoContato({ ...novoContato, cidade: e.target.value })} /></label>
                <label>Endereço<input value={novoContato.endereco} onChange={(e) => setNovoContato({ ...novoContato, endereco: e.target.value })} placeholder="Rua, número, bairro" /></label>
                <label>Observações<input value={novoContato.observacoes} onChange={(e) => setNovoContato({ ...novoContato, observacoes: e.target.value })} placeholder="Opcional" /></label>
              </div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button className="btn" disabled={!novoContato.nome.trim() || novoContato.telefone.replace(/\D/g, '').length < 10} onClick={() => void acao(async () => {
                  if (editandoContato) await api(`/api/master/lia-contatos/${editandoContato}`, { method: 'PUT', body: JSON.stringify(novoContato) }, sessao!.token);
                  else await api('/api/master/lia-contatos', { method: 'POST', body: JSON.stringify(novoContato) }, sessao!.token);
                  setEditandoContato(null);
                  setNovoContato({ nome: '', telefone: '', tipo: 'Salão de beleza', roteiro: 'v1', cidade: 'Rolante/RS', endereco: '', observacoes: '' });
                  setContatosLia(await api('/api/master/lia-contatos', {}, sessao!.token));
                  setSubAbaContatos('consulta');
                }, editandoContato ? 'Contato atualizado.' : 'Contato cadastrado.')}>{editandoContato ? 'Salvar alterações' : 'Cadastrar contato'}</button>
                {editandoContato && <button className="btn btn-secundario" onClick={() => { setEditandoContato(null); setSubAbaContatos('consulta'); }}>Cancelar</button>}
              </div>
            </div>
          )}

          {subAbaContatos === 'consulta' && (
            <>
              <div className="card">
                <label>Buscar<input value={buscaContato} onChange={(e) => setBuscaContato(e.target.value)} placeholder="Nome, telefone, tipo ou cidade" /></label>
                <p className="muted">{contatosLia.filter((ct) => ct.roteiro === { igrejas: 'livrinho', agendamento: 'v1', turmas: 'v3', comercios: 'v2' }[segmentoContatos]).length} contato(s) neste segmento · {contatosLia.length} no total.</p>
                <button className="btn" onClick={() => { const roteiroSeg = { igrejas: 'livrinho', agendamento: 'v1', turmas: 'v3', comercios: 'v2' }[segmentoContatos]; const tipoSeg = { igrejas: 'Igreja', agendamento: 'Salão de beleza', turmas: 'Academia', comercios: 'Comércio' }[segmentoContatos]; setNovoContato({ nome: '', telefone: '', tipo: tipoSeg, roteiro: roteiroSeg, cidade: 'Rolante/RS', endereco: '', observacoes: '' }); setCadastrandoContato(true); }}>Cadastrar contato</button>
              </div>
              {contatosLia.filter((ct) => ct.roteiro === { igrejas: 'livrinho', agendamento: 'v1', turmas: 'v3', comercios: 'v2' }[segmentoContatos]).filter((ct) => `${ct.nome} ${ct.telefone} ${ct.tipo} ${ct.cidade ?? ''}`.toLowerCase().includes(buscaContato.toLowerCase())).map((ct) => {
                const destinoMaps = encodeURIComponent([ct.endereco, ct.cidade].filter(Boolean).join(', ') || `${ct.nome}, ${ct.cidade ?? ''}`);
                return (
                <div className="card" key={ct.id}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
                    <strong>{ct.nome}</strong>
                    <button className="btn btn-secundario" onClick={() => setContatoComandos(ct)}>Comandos</button>
                  </div>
                  <p className="muted" style={{ margin: '2px 0' }}>{ct.tipo} · Lia: {ROTULO_ROTEIRO[ct.roteiro] ?? ct.roteiro}</p>
                  <p className="muted" style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <span>{telefoneCom9(ct.telefone)}</span>
                    <button className="btn btn-secundario" style={{ padding: '2px 10px' }} onClick={() => { void navigator.clipboard.writeText(telefoneCom9(ct.telefone)).then(() => setCopiadoContato(ct.id)).catch(() => undefined); }}>{copiadoContato === ct.id ? 'Copiado!' : 'Copiar'}</button>
                    <span>{ct.cidade ? ` · ${ct.cidade}` : ''}{ct.endereco ? ` · ${ct.endereco}` : ''}{ct.observacoes ? ` · ${ct.observacoes}` : ''}</span>
                  </p>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                    <select value={ct.situacao} onChange={(e) => void acao(async () => { await api(`/api/master/lia-contatos/${ct.id}`, { method: 'PUT', body: JSON.stringify({ situacao: e.target.value }) }, sessao!.token); setContatosLia(await api('/api/master/lia-contatos', {}, sessao!.token)); }, 'Situação atualizada.')}>
                      <option value="aguardando_sim">Aguardando SIM</option>
                      <option value="conversando">Conversando</option>
                      <option value="virou_cliente">Virou cliente</option>
                      <option value="nao_quer">Não quer</option>
                      <option value="pausado">Pausado</option>
                    </select>
                  </div>
                </div>
                );
              })}
            </>
          )}

          {contatoComandos && (
            <div className="modal-fundo" onClick={() => setContatoComandos(null)}>
              <div className="modal" onClick={(e) => e.stopPropagation()}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                  <strong>{contatoComandos.nome}</strong>
                  <button className="btn btn-secundario" onClick={() => setContatoComandos(null)}>Fechar</button>
                </div>
                <p className="muted">{contatoComandos.tipo} · {telefoneCom9(contatoComandos.telefone)}{contatoComandos.cidade ? ` · ${contatoComandos.cidade}` : ''}</p>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <button className="btn" onClick={() => { setContatoConversa(contatoComandos as typeof contatoConversa); setCopiadaConversa(''); setContatoComandos(null); }}>Conversa</button>
                  <a className="btn btn-secundario" href={`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent([contatoComandos.endereco, contatoComandos.cidade].filter(Boolean).join(', ') || `${contatoComandos.nome}, ${contatoComandos.cidade ?? ''}`)}`} target="_blank" rel="noreferrer">Maps</a>
                  <button className="btn btn-secundario" onClick={() => void acao(async () => { await api(`/api/master/vendas/conversas/${contatoComandos.telefone}/resetar`, { method: 'POST' }, token); setContatoComandos(null); }, 'Conversa reiniciada — a Lia trata a próxima mensagem como conversa nova.')}>Reiniciar conversa</button>
                  <button className="btn btn-secundario" onClick={() => { setContatoEditando({ id: contatoComandos.id, nome: contatoComandos.nome, telefone: contatoComandos.telefone, tipo: contatoComandos.tipo, roteiro: contatoComandos.roteiro, cidade: contatoComandos.cidade ?? '', endereco: contatoComandos.endereco ?? '', observacoes: contatoComandos.observacoes ?? '' }); setContatoComandos(null); }}>Editar</button>
                  <button className="btn btn-secundario" onClick={() => void acao(async () => { await api(`/api/master/lia-contatos/${contatoComandos.id}`, { method: 'DELETE' }, sessao!.token); setContatosLia(await api('/api/master/lia-contatos', {}, sessao!.token)); setContatoComandos(null); }, 'Contato excluído.')}>Excluir</button>
                </div>
              </div>
            </div>
          )}

          {cadastrandoContato && (
            <div className="modal-fundo" onClick={() => setCadastrandoContato(false)}>
              <div className="modal" onClick={(e) => e.stopPropagation()}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                  <strong>Cadastrar contato</strong>
                  <button className="btn btn-secundario" onClick={() => setCadastrandoContato(false)}>Fechar</button>
                </div>
                <label>Nome<input value={novoContato.nome} onChange={(e) => setNovoContato({ ...novoContato, nome: e.target.value })} /></label>
                <label>Telefone (WhatsApp)<input value={novoContato.telefone} onChange={(e) => setNovoContato({ ...novoContato, telefone: e.target.value })} placeholder="(51) 9xxxx-xxxx" /></label>
                <label>Tipo<input value={novoContato.tipo} onChange={(e) => setNovoContato({ ...novoContato, tipo: e.target.value })} /></label>
                <label>Segmento
                  <select value={novoContato.roteiro} onChange={(e) => setNovoContato({ ...novoContato, roteiro: e.target.value })}>
                    <option value="livrinho">Igrejas</option>
                    <option value="v1">Agendamento</option>
                    <option value="v3">Turmas</option>
                    <option value="v2">Comércios</option>
                  </select>
                </label>
                <label>Cidade<input value={novoContato.cidade} onChange={(e) => setNovoContato({ ...novoContato, cidade: e.target.value })} /></label>
                <label>Endereço<input value={novoContato.endereco} onChange={(e) => setNovoContato({ ...novoContato, endereco: e.target.value })} /></label>
                <label>Observações<input value={novoContato.observacoes} onChange={(e) => setNovoContato({ ...novoContato, observacoes: e.target.value })} /></label>
                <button className="btn" onClick={() => void acao(async () => { await api('/api/master/lia-contatos', { method: 'POST', body: JSON.stringify(novoContato) }, sessao!.token); setContatosLia(await api('/api/master/lia-contatos', {}, sessao!.token)); setCadastrandoContato(false); }, 'Contato cadastrado.')}>Salvar</button>
              </div>
            </div>
          )}

          {contatoEditando && (
            <div className="modal-fundo" onClick={() => setContatoEditando(null)}>
              <div className="modal" onClick={(e) => e.stopPropagation()}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                  <strong>Editar contato</strong>
                  <button className="btn btn-secundario" onClick={() => setContatoEditando(null)}>Fechar</button>
                </div>
                <label>Nome<input value={contatoEditando.nome} onChange={(e) => setContatoEditando({ ...contatoEditando, nome: e.target.value })} /></label>
                <label>Telefone (WhatsApp)<input value={contatoEditando.telefone} onChange={(e) => setContatoEditando({ ...contatoEditando, telefone: e.target.value })} /></label>
                <label>Tipo<input value={contatoEditando.tipo} onChange={(e) => setContatoEditando({ ...contatoEditando, tipo: e.target.value })} /></label>
                <label>Segmento
                  <select value={contatoEditando.roteiro} onChange={(e) => setContatoEditando({ ...contatoEditando, roteiro: e.target.value })}>
                    <option value="livrinho">Igrejas</option>
                    <option value="v1">Agendamento</option>
                    <option value="v3">Turmas</option>
                    <option value="v2">Comércios</option>
                  </select>
                </label>
                <label>Cidade<input value={contatoEditando.cidade} onChange={(e) => setContatoEditando({ ...contatoEditando, cidade: e.target.value })} /></label>
                <label>Endereço<input value={contatoEditando.endereco} onChange={(e) => setContatoEditando({ ...contatoEditando, endereco: e.target.value })} /></label>
                <label>Observações<input value={contatoEditando.observacoes} onChange={(e) => setContatoEditando({ ...contatoEditando, observacoes: e.target.value })} /></label>
                <button className="btn" onClick={() => void acao(async () => { await api(`/api/master/lia-contatos/${contatoEditando.id}`, { method: 'PUT', body: JSON.stringify({ nome: contatoEditando.nome, telefone: contatoEditando.telefone, tipo: contatoEditando.tipo, roteiro: contatoEditando.roteiro, cidade: contatoEditando.cidade, endereco: contatoEditando.endereco, observacoes: contatoEditando.observacoes }) }, sessao!.token); setContatosLia(await api('/api/master/lia-contatos', {}, sessao!.token)); setContatoEditando(null); }, 'Contato atualizado.')}>Salvar</button>
              </div>
            </div>
          )}

          {contatoConversa && (
            <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.55)', zIndex: 60, display: 'flex', alignItems: 'flex-end', justifyContent: 'center' }} onClick={() => setContatoConversa(null)}>
              <div className="card" style={{ width: 'min(640px, 100%)', maxHeight: '88vh', overflowY: 'auto', margin: 0, borderRadius: '16px 16px 0 0' }} onClick={(e) => e.stopPropagation()}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                  <strong>Conversa com {contatoConversa.nome}</strong>
                  <button className="btn btn-secundario" onClick={() => setContatoConversa(null)}>Fechar</button>
                </div>
                <p className="muted">{ROTULO_ROTEIRO[contatoConversa.roteiro] ?? contatoConversa.roteiro} · {telefoneCom9(contatoConversa.telefone)} — copie, cole no WhatsApp e, quando responder SIM, a Lia assume.</p>
                {(TEXTOS_CONVERSA[contatoConversa.roteiro] ?? TEXTOS_CONVERSA.v1).map((op, i) => {
                  const textoFinal = op.texto.replace('{nome}', contatoConversa.nome);
                  const chave = `modal-${i}`;
                  return (
                    <div key={chave} style={{ borderTop: '1px solid var(--borda, #e5e7eb)', paddingTop: 12, marginTop: 12 }}>
                      <strong>{op.titulo}</strong>
                      <p style={{ whiteSpace: 'pre-wrap' }}>{textoFinal}</p>
                      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                        <button className="btn" onClick={() => { void navigator.clipboard.writeText(textoFinal).then(() => setCopiadaConversa(chave)).catch(() => undefined); }}>{copiadaConversa === chave ? 'Copiado!' : 'Copiar mensagem'}</button>
                        <a className="btn btn-secundario" href={`https://wa.me/55${contatoConversa.telefone.replace(/\D/g, '').replace(/^55/, '')}?text=${encodeURIComponent(textoFinal)}`} target="_blank" rel="noreferrer">Abrir no WhatsApp</a>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </section>
      )}

      {((aba === 'botmaster' && subAbaBotMaster === 'conversas') || aba === 'botempresas') && (() => {
        const grupoAtual = aba === 'botempresas' ? 'empresas' : 'master';
        const fluxosGrupo = fluxos.filter((f) => (f.grupo ?? 'master') === grupoAtual && (grupoAtual === 'empresas' ? (subAbaBotEmpresas === 'inicio' ? f.chave === 'empresas_inicio' : f.chave === 'empresas') : (subAbaEditorMaster === 'prospeccao' ? ['vendas', 'figurix'].includes(f.chave) : ['saudacao', 'figurix'].includes(f.chave))));
        const fluxo = fluxosGrupo[fluxoSel] ?? fluxosGrupo[0];
        if (!fluxo) return <section><div className="card"><p className="muted">Carregando conversas…</p></div></section>;
        const passo = fluxo.passos[passoSel] ?? fluxo.passos[0];
        const destinos = [...fluxo.passos.map((p) => ({ valor: p.id, rotulo: `Passo: ${p.nome}` })), { valor: 'ia', rotulo: 'IA assume (sem botões)' }, { valor: 'humano', rotulo: 'Chamar o Christopher' }, { valor: 'vendas', rotulo: 'Roteiro de vendas (planos)' }, { valor: 'figurix', rotulo: 'Fluxo Figurix' }, { valor: 'agendar', rotulo: 'Agendar (escolher profissional/serviço)' }, { valor: 'duvida', rotulo: 'Tirar dúvida (IA)' }, { valor: 'equipe', rotulo: 'Falar com a equipe da empresa' }, { valor: 'qualificacao', rotulo: 'Qualificação (perguntas do roteiro)' }, { valor: 'visita', rotulo: 'Combinar visita sem compromisso (aba Metas)' }, { valor: 'fim', rotulo: 'Encerrar (silêncio)' }];
        const atualizarFluxo = (novo: typeof fluxo) => setFluxos(fluxos.map((f) => (f.chave === novo.chave ? novo : f)));
        const atualizarPasso = (novoPasso: typeof passo) => atualizarFluxo({ ...fluxo, passos: fluxo.passos.map((p, i) => (i === passoSel ? novoPasso : p)) });
        const nomeDestino = (d: string) => destinos.find((x) => x.valor === d)?.rotulo ?? d;
        const simAtual = simPasso ? fluxo.passos.find((p) => p.id === simPasso) : null;
        const simSeguir = (destino: string, rotuloCliente: string) => {
          const historico = [...simHistorico, { de: 'cliente' as const, texto: rotuloCliente }];
          if (destino === 'ia') { setSimHistorico([...historico, { de: 'sistema', texto: 'A partir daqui a IA assume a conversa (sem botões), seguindo as instruções da IA deste fluxo.' }]); setSimPasso(null); return; }
          if (destino === 'humano') { setSimHistorico([...historico, { de: 'sistema', texto: 'O Christopher é avisado e continua a conversa. A Lia silencia por 8h.' }]); setSimPasso(null); return; }
          if (destino === 'vendas') { setSimHistorico([...historico, { de: 'sistema', texto: 'Segue para o roteiro de vendas dos planos (qualificação e apresentação).' }]); setSimPasso(null); return; }
          if (destino === 'figurix') { setSimHistorico([...historico, { de: 'sistema', texto: 'Segue para o fluxo Figurix (produtos gospel).' }]); setSimPasso(null); return; }
          if (destino === 'fim') { setSimHistorico([...historico, { de: 'sistema', texto: 'Conversa encerrada em silêncio.' }]); setSimPasso(null); return; }
          const alvo = fluxo.passos.find((p) => p.id === destino);
          if (alvo) { setSimHistorico([...historico, { de: 'lia', texto: alvo.texto }]); setSimPasso(alvo.id); }
        };
        return (
          <section>
            <div className="card">
              <h2>{grupoAtual === 'empresas' ? 'Bot Empresas' : 'Conversas da Lia'}</h2>
              {grupoAtual === 'master' && (
                <div className="subabas">
                  <button className={subAbaEditorMaster === 'prospeccao' ? 'ativa' : ''} onClick={() => { setSubAbaEditorMaster('prospeccao'); setFluxoSel(0); setPassoSel(0); setSimPasso(null); setSimHistorico([]); }}>Prospecção (eu inicio)</button>
                  <button className={subAbaEditorMaster === 'cliente' ? 'ativa' : ''} onClick={() => { setSubAbaEditorMaster('cliente'); setFluxoSel(0); setPassoSel(0); setSimPasso(null); setSimHistorico([]); }}>Cliente chama a Lia</button>
                </div>
              )}
              {grupoAtual === 'master' && subAbaEditorMaster === 'prospeccao' && (
                <div className="subabas">
                  <button className={subAbaProspeccao === 'conversas' ? 'ativa' : ''} onClick={() => setSubAbaProspeccao('conversas')}>Conversas</button>
                  <button className={subAbaProspeccao === 'modo' ? 'ativa' : ''} onClick={() => setSubAbaProspeccao('modo')}>Modo Lia</button>
                </div>
              )}
              {grupoAtual === 'empresas' && (
                <div className="subabas">
                  <button className={subAbaBotEmpresas === 'inicio' ? 'ativa' : ''} onClick={() => { setSubAbaBotEmpresas('inicio'); setFluxoSel(0); setPassoSel(0); setSimPasso(null); setSimHistorico([]); }}>Empresa inicia</button>
                  <button className={subAbaBotEmpresas === 'cliente' ? 'ativa' : ''} onClick={() => { setSubAbaBotEmpresas('cliente'); setFluxoSel(0); setPassoSel(0); setSimPasso(null); setSimHistorico([]); }}>Cliente chama</button>
                </div>
              )}
              {grupoAtual === 'master' && subAbaEditorMaster === 'prospeccao' && subAbaProspeccao === 'modo' ? (
                <>
                  <p className="muted">O Modo Lia define qual conversa ela segue quando <strong>tu inicias</strong> e a pessoa responde. Só um modo por vez: <strong>Figurix</strong> continua vendendo o Álbum Bíblia Kids; <strong>Agendamento</strong> continua a prospecção dos planos da PlinWeb; <strong>Desativado</strong> ela não continua nada — a conversa fica só contigo. Quando alguém chama a Lia primeiro, o modo não interfere: ela saúda e pergunta o que a pessoa quer.</p>
                  <div className="linha" style={{ gap: 8, flexWrap: 'wrap' }}>
                    {([
                      ['figurix', 'Figurix'],
                      ['agendamento', 'Agendamento'],
                      ['desativado', 'Desativado'],
                    ] as const).map(([modo, rotulo]) => (
                      <button
                        key={modo}
                        className={(config.lia_modo ?? 'agendamento') === modo ? 'btn btn-primario' : 'btn'}
                        onClick={() =>
                          acao(
                            async () => {
                              await api('/api/master/config', { method: 'PUT', body: JSON.stringify({ lia_modo: modo }) }, token);
                              setConfig({ ...config, lia_modo: modo });
                            },
                            `Modo da Lia: ${rotulo}.`,
                          )
                        }
                      >
                        {(config.lia_modo ?? 'agendamento') === modo ? `● ${rotulo}` : rotulo}
                      </button>
                    ))}
                  </div>
                  <div style={{ marginTop: 16 }}>
                    <button
                      className={config.vendas_no_meu_numero ? 'btn btn-primario' : 'btn'}
                      onClick={() =>
                        acao(
                          async () => {
                            const novo = !config.vendas_no_meu_numero;
                            await api('/api/master/config', { method: 'PUT', body: JSON.stringify({ vendas_no_meu_numero: novo }) }, token);
                            setConfig({ ...config, vendas_no_meu_numero: novo });
                          },
                          config.vendas_no_meu_numero ? 'Vendas voltaram pro número da Lia.' : 'Vendas usando teu número (só contatos da Lia que tu iniciares).',
                        )
                      }
                    >
                      {config.vendas_no_meu_numero ? '● Usando meu número' : 'Usar meu número enquanto a Lia não libera'}
                    </button>
                    <p className="muted" style={{ marginTop: 8 }}>Com isto ligado, o robô continua as conversas no <strong>teu número pessoal</strong> — mas só com contatos da Lia e só nas conversas que <strong>tu iniciares</strong>. Qualquer outra pessoa continua no silêncio. Com o modo Desativado, ele não responde nada. Quando a Meta aprovar a Lia, desliga aqui e tudo volta pro número dela.</p>
                  </div>
                </>
              ) : (
              <>
              <p className="muted">{grupoAtual === 'empresas' ? (subAbaBotEmpresas === 'inicio' ? 'Quando a empresa chama a cliente primeiro e ela responde, o bot continua a conversa por aqui: a abertura traz o comando de segmento (agendamento, turmas ou produtos) que define como ele segue respondendo. Se a equipe responder no meio de uma conversa, o bot silencia por 8h como sempre. Salvou, já vale.' : 'A conversa de quando os clientes chamam o telefone da empresa querendo agendar: saudação, botões e perguntas. Os serviços, profissionais e horários vêm de cada empresa automaticamente. A ordem é sempre: botões primeiro, IA depois, Dovakin revisa o que a IA não resolve, e só então o Christopher. Salvou, já vale.') : (subAbaEditorMaster === 'prospeccao' ? 'Prospecção: tu mandas a primeira mensagem pros contatos e, quando eles respondem, a Lia continua a conversa vendendo. Aqui tu defines como ela fala nessa continuação — abertura, apresentação e fechamento. O Modo Lia define o segmento (Figurix ou Agendamento). Salvou, já vale.' : 'Quando alguém chama a Lia primeiro: ela saúda, pergunta o que a pessoa quer (sistema, produtos gospel ou outros assuntos) e segue o caminho. Cada passo é uma mensagem, e cada botão leva a um próximo passo. Quando chega em "IA assume", não há mais botões — a IA conversa em texto livre seguindo as instruções que tu defines. Salvou, já vale.')}</p>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                {fluxosGrupo.map((f, i) => (
                  <button key={f.chave} className={i === fluxoSel ? 'btn' : 'btn btn-secundario'} onClick={() => { setFluxoSel(i); setPassoSel(0); setSimPasso(null); setSimHistorico([]); }}>{f.nome}</button>
                ))}
              </div>
              </>
              )}
            </div>
            {!(grupoAtual === 'master' && subAbaEditorMaster === 'prospeccao' && subAbaProspeccao === 'modo') && (
            <>
            <div className="card">
              <h3>Sequência da conversa</h3>
              <p className="muted">Toca num passo pra editar. As setas mostram pra onde cada botão leva.</p>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {fluxo.passos.map((p, i) => (
                  <button key={p.id} className={i === passoSel ? 'btn' : 'btn btn-secundario'} style={{ textAlign: 'left', justifyContent: 'flex-start' }} onClick={() => setPassoSel(i)}>
                    <span>{i + 1}. {p.nome}{p.tipo === 'pergunta_qtd' ? ' (pergunta quantidade)' : ''}{p.botoes.length > 0 ? ` → ${p.botoes.map((b) => `${b.titulo} → ${nomeDestino(b.destino)}`).join(' · ')}` : ' (sem botões)'}</span>
                  </button>
                ))}
              </div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 10 }}>
                <button className="btn btn-secundario" onClick={() => { const id = `passo-${Date.now().toString(36)}`; atualizarFluxo({ ...fluxo, passos: [...fluxo.passos, { id, nome: 'Novo passo', texto: '', botoes: [] }] }); setPassoSel(fluxo.passos.length); }}>+ Adicionar passo</button>
                <button className="btn btn-secundario" onClick={() => { if (fluxo.passos.length <= 1) return; atualizarFluxo({ ...fluxo, passos: fluxo.passos.filter((_, i) => i !== passoSel) }); setPassoSel(0); }}>Remover passo selecionado</button>
              </div>
            </div>
            {passo && (
              <div className="card">
                <h3>Editar passo: {passo.nome}</h3>
                <label>Nome do passo<input value={passo.nome} onChange={(e) => atualizarPasso({ ...passo, nome: e.target.value })} /></label>
                <label>Mensagem da Lia<textarea rows={5} style={{ width: '100%' }} value={passo.texto} onChange={(e) => atualizarPasso({ ...passo, texto: e.target.value })} /></label>
                <label>Tipo do passo
                  <select value={passo.tipo ?? 'normal'} onChange={(e) => atualizarPasso({ ...passo, tipo: e.target.value })}>
                    <option value="normal">Normal (botões ou texto)</option>
                    <option value="pergunta_qtd">Pergunta quantidade (espera um número)</option>
                    <option value="foto">Foto do álbum (envia a foto + botões)</option>
                  </select>
                </label>
                <h4>Botões deste passo</h4>
                {passo.botoes.map((b, bi) => (
                  <div key={bi} style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginBottom: 6 }}>
                    <input value={b.titulo} maxLength={24} placeholder="Texto do botão" onChange={(e) => atualizarPasso({ ...passo, botoes: passo.botoes.map((x, xi) => (xi === bi ? { ...x, titulo: e.target.value } : x)) })} />
                    <span>→</span>
                    <select value={b.destino} onChange={(e) => atualizarPasso({ ...passo, botoes: passo.botoes.map((x, xi) => (xi === bi ? { ...x, destino: e.target.value } : x)) })}>
                      {destinos.map((d) => <option key={d.valor} value={d.valor}>{d.rotulo}</option>)}
                    </select>
                    <button className="btn btn-secundario" onClick={() => atualizarPasso({ ...passo, botoes: passo.botoes.filter((_, xi) => xi !== bi) })}>Remover</button>
                  </div>
                ))}
                {passo.botoes.length < 6 && <button className="btn btn-secundario" onClick={() => atualizarPasso({ ...passo, botoes: [...passo.botoes, { titulo: 'Novo botão', destino: 'fim' }] })}>+ Adicionar botão</button>}
                <p className="muted">No WhatsApp, até 3 botões aparecem como botões; mais que isso viram lista. Nos textos, {"{qtd}"} e {"{total}"} são trocados pela quantidade e pelo valor calculado.</p>
              </div>
            )}
            <div className="card">
              <h3>Quando a IA assume</h3>
              <p className="muted">Sem botões: a IA responde em texto livre. Define aqui o tom e o foco dela neste fluxo (preços e fatos continuam travados pelo sistema — ela nunca inventa valor).</p>
              <textarea rows={4} style={{ width: '100%' }} value={fluxo.instrucoes_ia ?? ''} onChange={(e) => atualizarFluxo({ ...fluxo, instrucoes_ia: e.target.value })} />
            </div>
            <div className="card">
              <button className="btn" onClick={() => void acao(async () => { await api(`/api/master/fluxos/${fluxo.chave}`, { method: 'PUT', body: JSON.stringify({ nome: fluxo.nome, instrucoes_ia: fluxo.instrucoes_ia ?? null, passos: fluxo.passos }) }, sessao!.token); }, 'Conversa salva — a Lia já usa a versão nova.')}>Salvar conversa</button>
            </div>
            <div className="card">
              <h3>Testar a conversa</h3>
              <p className="muted">Simula o caminho clicando nos botões, do jeito que o cliente vê.</p>
              <button className="btn btn-secundario" onClick={() => { const primeiro = fluxo.passos[0]; if (primeiro) { setSimHistorico([{ de: 'lia', texto: primeiro.texto }]); setSimPasso(primeiro.id); } }}>Começar do início</button>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 10 }}>
                {simHistorico.map((m, i) => (
                  <div key={i} style={{ alignSelf: m.de === 'cliente' ? 'flex-end' : 'flex-start', maxWidth: '85%', background: m.de === 'sistema' ? 'transparent' : undefined, border: m.de === 'sistema' ? '1px dashed currentColor' : undefined, borderRadius: 10, padding: '6px 10px' }}>
                    <span className="muted">{m.de === 'lia' ? 'Lia: ' : m.de === 'cliente' ? 'Cliente: ' : ''}</span>{m.texto}
                  </div>
                ))}
              </div>
              {simAtual && (
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 10 }}>
                  {simAtual.tipo === 'pergunta_qtd' ? (
                    <>
                      <input value={simQtd} onChange={(e) => setSimQtd(e.target.value)} placeholder="Quantidade (ex.: 25)" style={{ maxWidth: 180 }} />
                      <button className="btn" onClick={() => { const qtd = parseInt(simQtd.replace(/\D/g, ''), 10); if (!qtd) return; const alvo = fluxo.passos.find((p) => p.id === (qtd >= 20 ? 'qtd_ok' : 'qtd_menor')); const total = (qtd >= 20 ? qtd * 12.9 : qtd * 19.9).toFixed(2).replace('.', ','); if (alvo) { setSimHistorico([...simHistorico, { de: 'cliente', texto: String(qtd) }, { de: 'lia', texto: alvo.texto.replace('{qtd}', String(qtd)).replace('{total}', total) }]); setSimPasso(alvo.id); } }}>Enviar quantidade</button>
                    </>
                  ) : simAtual.botoes.map((b, bi) => (
                    <button key={bi} className="btn btn-secundario" onClick={() => simSeguir(b.destino, b.titulo)}>{b.titulo}</button>
                  ))}
                </div>
              )}
            </div>
            </>
            )}
          </section>
        );
      })()}

      {aba === 'suporte' && (
        <section>
          <div className="card">
            <h2>Fila do Dovakin</h2>
            <p className="muted">Perguntas que a IA da Lia não soube responder. O Dovakin revisa a fila a cada 15 minutos: responde pelo número da Lia se conseguir resolver, e só escala para você se não conseguir. Caso parado há mais de 1 hora escala sozinho.</p>
          </div>
          {casosFila.length === 0 && <div className="card"><p className="muted">Fila vazia. 🎉</p></div>}
          {casosFila.map((caso) => (
            <div className="card" key={caso.id}>
              <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                <strong>{caso.nome ?? caso.telefone}</strong>
                <span className="pill">Aguardando revisão</span>
              </div>
              <p className="muted">{new Date(caso.criado_em).toLocaleString('pt-BR')} · {caso.telefone} · origem: {caso.origem}</p>
              <p><strong>Pergunta:</strong> {caso.pergunta}</p>
              <label>Resposta (vai pelo WhatsApp da Lia)</label>
              <textarea id={`fila-resposta-${caso.id}`} rows={3} style={{ width: '100%' }} />
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 8 }}>
                <button className="btn" onClick={() => void acao(async () => { const texto = (document.getElementById(`fila-resposta-${caso.id}`) as HTMLTextAreaElement).value; await api(`/api/master/fila/${caso.id}/responder`, { method: 'POST', body: JSON.stringify({ texto }) }, sessao!.token); setCasosFila(await api('/api/master/fila', {}, sessao!.token)); }, 'Resposta enviada pela Lia.')}>Responder pela Lia</button>
                <button className="btn btn-secundario" onClick={() => void acao(async () => { await api(`/api/master/fila/${caso.id}/escalar`, { method: 'POST', body: JSON.stringify({}) }, sessao!.token); setCasosFila(await api('/api/master/fila', {}, sessao!.token)); }, 'Caso escalado para você.')}>Escalar para mim</button>
              </div>
            </div>
          ))}
          <div className="card">
            <h2>Casos de suporte</h2>
            <p className="muted">Dúvidas que a IA de suporte não resolveu. Responda o salão, marque como resolvido — e quando gravar o vídeo do assunto, marque "Vídeo criado" para a IA passar a resolver sozinha.</p>
          </div>
          {casosSuporte.length === 0 && <div className="card"><p className="muted">Nenhum caso aberto. 🎉</p></div>}
          {casosSuporte.map((caso) => (
            <div className="card" key={caso.id}>
              <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                <strong>{caso.empresas?.nome_exibicao ?? 'Empresa'}</strong>
                <span className={caso.status === 'aberto' ? 'pill' : 'pill pill-ok'}>{caso.status === 'aberto' ? 'Aberto' : caso.status === 'resolvido' ? 'Resolvido' : 'Vídeo criado'}</span>
              </div>
              <p className="muted">{new Date(caso.criado_em).toLocaleString('pt-BR')} · Aba: {caso.aba ?? '-'} · Tópico: {caso.topico ?? '-'}</p>
              <p><strong>Dúvida:</strong> {caso.duvida}</p>
              {caso.resposta_ia && <p className="muted"><strong>IA tentou:</strong> {caso.resposta_ia}</p>}
              <label>Sua resposta / observação</label>
              <textarea id={`caso-resposta-${caso.id}`} rows={2} defaultValue={caso.resposta ?? ''} style={{ width: '100%' }} />
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 8 }}>
                <button className="btn btn-secundario" onClick={() => void acao(async () => { const resposta = (document.getElementById(`caso-resposta-${caso.id}`) as HTMLTextAreaElement).value; await api(`/api/master/suporte-casos/${caso.id}`, { method: 'PUT', body: JSON.stringify({ status: 'resolvido', resposta }) }, sessao!.token); setCasosSuporte(await api('/api/master/suporte-casos', {}, sessao!.token)); }, 'Caso marcado como resolvido.')}>Marcar resolvido</button>
                <button className="btn btn-secundario" onClick={() => void acao(async () => { const resposta = (document.getElementById(`caso-resposta-${caso.id}`) as HTMLTextAreaElement).value; await api(`/api/master/suporte-casos/${caso.id}`, { method: 'PUT', body: JSON.stringify({ status: 'video_criado', resposta }) }, sessao!.token); setCasosSuporte(await api('/api/master/suporte-casos', {}, sessao!.token)); }, 'Marcado: vídeo criado para este caso.')}>Vídeo criado</button>
              </div>
            </div>
          ))}
        </section>
      )}

      {aba === 'representantes' && (
        <section>
          <div className="card">
            <h2>Representantes</h2>
            <p className="muted">Vendedores comissionados: cada um tem um link próprio (pw.tec.br/codigo/cadastro), cadastra o cliente por lá e ganha os meses inteiros da cortesia escolhida, depois 20% por 12 meses e 10% para sempre. A comissão só nasce com a mensalidade confirmada; pague via Pix e marque como paga aqui.</p>
            <div className="form-grid">
              <label>Nome<input value={novoRep.nome} onChange={(e) => setNovoRep({ ...novoRep, nome: e.target.value })} placeholder="Ex.: João Representante" /></label>
              <label>Código do link<input value={novoRep.codigo} onChange={(e) => setNovoRep({ ...novoRep, codigo: e.target.value })} placeholder="Ex.: joao-rep" /></label>
              <label>WhatsApp<input value={novoRep.whatsapp} onChange={(e) => setNovoRep({ ...novoRep, whatsapp: e.target.value })} placeholder="(51) 99999-0000" /></label>
              <label>Chave Pix<input value={novoRep.pix_chave} onChange={(e) => setNovoRep({ ...novoRep, pix_chave: e.target.value })} placeholder="Para pagar a comissão" /></label>
              <label>Senha do representante<input value={novoRep.senha} onChange={(e) => setNovoRep({ ...novoRep, senha: e.target.value })} placeholder="Mínimo 6 caracteres" /></label>
            </div>
            <button className="btn" disabled={!novoRep.nome.trim() || novoRep.codigo.trim().length < 3 || novoRep.senha.length < 6} onClick={() => void acao(async () => {
              await api('/api/master/representantes', { method: 'POST', body: JSON.stringify(novoRep) }, sessao!.token);
              setNovoRep({ nome: '', codigo: '', whatsapp: '', pix_chave: '', senha: '' });
              setRepresentantes(await api('/api/master/representantes', {}, sessao!.token));
            }, 'Representante cadastrado.')}>Cadastrar representante</button>
          </div>
          <div className="card">
            <h3>Representantes cadastrados</h3>
            {representantes.length === 0 && <p className="muted">Nenhum representante ainda.</p>}
            {representantes.map((r) => (
              <div key={r.id} className="linha">
                <span>
                  <strong>{r.nome}</strong>{r.ativo ? '' : ' (desativado)'}
                  <br />
                  <span className="muted">pw.tec.br/{r.codigo}/cadastro · {r.total_empresas} empresa(s) · a receber {formatarPreco(r.total_a_receber)} · já pago {formatarPreco(r.total_pago)}{r.pix_chave ? ` · Pix: ${r.pix_chave}` : ''}</span>
                </span>
                <span className="acoes">
                  <button className="btn btn-secundario" onClick={() => void acao(async () => setRepDetalhe(await api(`/api/master/representantes/${r.id}`, {}, sessao!.token)), 'Detalhe carregado.')}>Ver detalhe</button>
                  <button className="btn btn-secundario" disabled={r.total_a_receber <= 0} onClick={() => void acao(async () => {
                    await api(`/api/master/representantes/${r.id}/comissoes/pagar`, { method: 'POST', body: JSON.stringify({}) }, sessao!.token);
                    setRepresentantes(await api('/api/master/representantes', {}, sessao!.token));
                  }, 'Comissões marcadas como pagas.')}>Marcar comissões pagas</button>
                  <button className="btn btn-secundario" onClick={() => void acao(async () => {
                    await api(`/api/master/representantes/${r.id}`, { method: 'PUT', body: JSON.stringify({ ativo: !r.ativo }) }, sessao!.token);
                    setRepresentantes(await api('/api/master/representantes', {}, sessao!.token));
                  }, 'Representante atualizado.')}>{r.ativo ? 'Desativar' : 'Ativar'}</button>
                  <button className="btn btn-perigo" onClick={() => void acao(async () => {
                    await api(`/api/master/representantes/${r.id}`, { method: 'DELETE' }, sessao!.token);
                    setRepresentantes(await api('/api/master/representantes', {}, sessao!.token));
                  }, 'Representante excluído.')}>Excluir</button>
                </span>
              </div>
            ))}
          </div>
          {repDetalhe && (
            <div className="card">
              <h3>{repDetalhe.representante.nome} — detalhe</h3>
              <p className="muted">A receber: {formatarPreco(repDetalhe.financeiro.total_a_receber)} · Já recebido: {formatarPreco(repDetalhe.financeiro.total_recebido)}</p>
              {repDetalhe.empresas.map((e) => (
                <div key={e.id} className="linha">
                  <span><strong>{e.nome_exibicao}</strong> <span className="muted">· mensalidade {formatarPreco(e.base_mensal)} · comissão {formatarPreco(e.comissao_mensal_prevista)}/mês</span></span>
                  <span className="muted">{e.situacao === 'em_teste' ? 'Em teste' : e.situacao === 'pagante' ? 'Pagante' : 'Atrasada'}</span>
                </div>
              ))}
              {repDetalhe.financeiro.comissoes.map((c) => (
                <div key={c.id} className="linha">
                  <span>{c.empresa_nome} <span className="muted">· {c.competencia.slice(0, 7)} · {c.tipo === 'inteira' ? 'mês inteiro' : 'percentual'}</span></span>
                  <span>{formatarPreco(c.valor)} · {c.status === 'paga' ? 'paga' : 'a receber'}</span>
                </div>
              ))}
              <button className="btn btn-secundario" onClick={() => setRepDetalhe(null)}>Fechar detalhe</button>
            </div>
          )}
        </section>
      )}

      {aba === 'config' && (
        <>
        <div className="card" style={{ marginBottom: 16 }}>
          <h2>Diagnóstico da Lia</h2>
          <p className="muted">Estado da conexão do número de vendas (Lia) com a Meta.</p>
          <button className="btn btn-secundario" onClick={() => acao(async () => { setDiagLia(await api('/api/master/vendas/diag', {}, sessao!.token)); }, 'Diagnóstico atualizado.')}>Verificar agora</button>
          
          {diagLia && <pre style={{ whiteSpace: 'pre-wrap', fontSize: 13, marginTop: 12 }}>{JSON.stringify(diagLia, null, 2)}</pre>}
          <div style={{ marginTop: 16 }}>
            <h3>Testar a IA de reserva da Lia</h3>
            <p className="muted">Escreve uma pergunta como se fosses um salão interessado. A IA só responde com os fatos da PlinWeb; se não souber com segurança, ela escala para ti em vez de inventar.</p>
            <div className="linha">
              <input value={testeIaLia} onChange={(e) => setTesteIaLia(e.target.value)} placeholder="Ex.: vocês têm controle de estoque? e nota fiscal?" style={{ flex: 1 }} />
              <button className="btn" onClick={() => acao(async () => { const r = await api<{ resposta: string | null; escalaria: boolean }>('/api/master/vendas/testar-ia', { method: 'POST', body: JSON.stringify({ mensagem: testeIaLia }) }, sessao!.token); setRespostaIaLia(r.escalaria ? 'A IA escalaria para ti (não respondeu por segurança).' : (r.resposta ?? '')); }, 'Teste da IA concluído.')}>Testar</button>
            </div>
            {respostaIaLia && <p className="ok" style={{ marginTop: 8 }}>Lia (IA): {respostaIaLia}</p>}
          </div>
        </div>

        <div className="card" style={{ marginBottom: 16 }}>
          <h2>Uso do Atendente IA no mês</h2>
          <p className="muted">Custo estimado por empresa. O adicional de R$ 49,90 inclui até R$ 20 de uso; acima disso, o excedente entra na fatura seguinte da empresa.</p>
          <button className="btn btn-secundario" onClick={() => acao(async () => { setUsoIaMaster(await api('/api/master/ia-uso', {}, sessao!.token)); }, 'Uso da IA atualizado.')}>Verificar agora</button>
          {usoIaMaster && (usoIaMaster.length === 0 ? <p className="muted" style={{ marginTop: 12 }}>Nenhum uso de IA neste mês ainda.</p> : (
            <div style={{ marginTop: 12 }}>
              {usoIaMaster.map((u) => (
                <div key={u.empresa_id} className="linha">
                  <span>{u.empresas?.nome_exibicao ?? u.empresa_id} · {u.mensagens} atendimentos</span>
                  <strong>{Number(u.custo_estimado).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}{Number(u.custo_estimado) > 20 ? ` (excedente ${(Number(u.custo_estimado) - 20).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })})` : ''}</strong>
                </div>
              ))}
            </div>
          ))}
        </div>

        <div className="card">
          <h2>Meus dados de recebimento</h2>
          <p className="muted">É este QR Pix e copia e cola que as empresas veem na aba Pagamento do admin delas.</p>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void acao(async () => {
                await api('/api/master/config', {
                  method: 'PUT',
                  body: JSON.stringify({
                    nome_recebedor: config.nome_recebedor || null,
                    email: config.email || null,
                    whatsapp_telefone: config.whatsapp_telefone || null,
                    pix_qr_code_url: config.pix_qr_code_url || null,
                    pix_copia_cola: config.pix_copia_cola || null,
                    pix_chave: config.pix_chave || null,
                    pix_nome_recebedor: config.pix_nome_recebedor || null,
                    pix_cidade: config.pix_cidade || null,
                    limite_absorcao_whatsapp_teste: Number(config.limite_absorcao_whatsapp_teste ?? 5),
                  }),
                }, token);
              }, 'Configuração salva.');
            }}
          >
            <div className="grade-campos">
              <div>
                <label>Nome do recebedor</label>
                <input value={config.nome_recebedor ?? ''} onChange={(e) => setConfig({ ...config, nome_recebedor: e.target.value })} />
              </div>
              <div>
                <label>E-mail</label>
                <input type="email" value={config.email ?? ''} onChange={(e) => setConfig({ ...config, email: e.target.value })} />
              </div>
              <div>
                <label>Meu WhatsApp</label>
                <input inputMode="tel" placeholder="(51) 99999-9999" value={config.whatsapp_telefone ?? ''} onChange={(e) => setConfig({ ...config, whatsapp_telefone: e.target.value })} />
              </div>
            </div>
            <h3 style={{ marginTop: 24 }}>Pix com valor exato (recomendado)</h3>
            <p className="muted">Cadastre sua chave Pix e cada empresa recebe o QR da mensalidade já com o valor exato do mês, incluindo o WhatsApp. Sem a chave, vale o QR geral abaixo e a empresa digita o valor.</p>
            <div className="grade-campos">
              <div>
                <label>Minha chave Pix</label>
                <input value={config.pix_chave ?? ''} onChange={(e) => setConfig({ ...config, pix_chave: e.target.value })} placeholder="CPF, CNPJ, e-mail, telefone ou chave aleatória" />
              </div>
              <div>
                <label>Cidade do recebedor</label>
                <input value={config.pix_cidade ?? ''} onChange={(e) => setConfig({ ...config, pix_cidade: e.target.value })} placeholder="Ex.: Rolante" />
              </div>
            </div>
            <h3 style={{ marginTop: 24 }}>Cortesia (período de teste)</h3>
            <div className="grade-campos grade-2">
              <div>
                <label>WhatsApp absorvido por você no teste (R$/mês)</label>
                <input
                  type="number"
                  min={0}
                  step="0.50"
                  value={config.limite_absorcao_whatsapp_teste ?? 5}
                  onChange={(e) => setConfig({ ...config, limite_absorcao_whatsapp_teste: e.target.value })}
                />
              </div>
            </div>
            <p className="muted">Durante a cortesia, o uso de WhatsApp até esse valor no mês é por sua conta. Passou disso, a empresa paga o uso integral do mês, na fatura do dia 1º com vencimento dia 10. Coloque 0 para cobrar qualquer uso desde o primeiro centavo.</p>
            <h3 style={{ marginTop: 24 }}>Demonstração pública</h3>
            <label>Texto do acesso demo que a Lia envia</label>
            <textarea
              rows={3}
              placeholder="Ex.: pw.tec.br/admin/studio-bella — usuário: admin · senha: admin123 (o mesmo acesso vale para pw.tec.br/admin/academia-teste)"
              value={config.demo_acesso_texto ?? ''}
              onChange={(e) => setConfig({ ...config, demo_acesso_texto: e.target.value })}
            />
            <p className="muted">A Lia inclui esse texto na apresentação, para o interessado entrar no painel do Salão Teste ou da Academia Teste e mexer à vontade. Nessas empresas, senha, Pix e WhatsApp ficam travados. Deixe vazio para a Lia não oferecer o acesso.</p>
            <h3 style={{ marginTop: 24 }}>Pix geral (reserva, sem valor)</h3>
            <CampoImagem
              rotulo="Meu QR Code Pix geral"
              valor={config.pix_qr_code_url ?? ''}
              aoMudar={(url) => setConfig({ ...config, pix_qr_code_url: url })}
              aoEnviar={async (arquivo) => {
                const form = new FormData();
                form.append('arquivo', arquivo);
                const r = await apiForm<{ url: string }>('/api/master/upload-imagem', form, token);
                return r.url;
              }}
              ajuda="Só é usado se a chave Pix acima estiver vazia. Gere o QR estático no app do banco, salve a imagem e envie aqui. Depois clique em Salvar."
            />
            <label>Meu Pix copia e cola</label>
            <textarea value={config.pix_copia_cola ?? ''} onChange={(e) => setConfig({ ...config, pix_copia_cola: e.target.value })} />
            <button className="btn" type="submit">Salvar</button>
          </form>
          <h2 style={{ marginTop: 32 }}>Minha conta</h2>
          <p className="muted">Usuário: <strong>{sessao.usuario.nome_usuario}</strong> · E-mail: {sessao.usuario.email}</p>
          <button className="btn" type="button" onClick={() => setModalSenha(true)}>Redefinir senha</button>
        </div>
        </>
      )}
      <ModalRedefinirSenha
        aberto={modalSenha}
        aoFechar={() => setModalSenha(false)}
        nomeUsuarioAtual={sessao.usuario.nome_usuario}
        emailAtual={sessao.usuario.email}
        aoSalvar={async (dados) => {
          const r = await api<{ usuario: { nome_usuario: string; email: string } }>('/api/master/senha', { method: 'PUT', body: JSON.stringify(dados) }, token);
          const novaSessao = { ...sessao, usuario: { ...sessao.usuario, nome_usuario: r.usuario.nome_usuario, email: r.usuario.email } };
          localStorage.setItem(chaveMaster(), JSON.stringify(novaSessao));
          setSessao(novaSessao);
          setAviso('Senha redefinida. Use a nova senha no próximo login.');
        }}
      />
    </div>
  );
}
