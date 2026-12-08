import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api, aplicarCores, lerBrandingCache, chaveCliente, chaveSelecao, formatarDataHora, formatarHora, formatarPreco, type Cliente, type Profissional, type Servico } from '../api';

interface Slot { inicio: string; fim: string }
interface AgendamentoCriado { id: string; data_hora_inicio: string; data_hora_fim: string; preco_cobrado: number }

function hojeISO(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export default function Agendamento() {
  const { empresa: slug = '' } = useParams();
  const navigate = useNavigate();
  const [cliente, setCliente] = useState<Cliente | null>(null);
  const [profissional, setProfissional] = useState<Profissional | null>(null);
  const [servico, setServico] = useState<Servico | null>(null);
  const [data, setData] = useState(hojeISO());
  const [horarios, setHorarios] = useState<Slot[]>([]);
  const [horario, setHorario] = useState<Slot | null>(null);
  const [erro, setErro] = useState('');
  const [confirmado, setConfirmado] = useState<AgendamentoCriado | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [promocao, setPromocao] = useState<{ id: string; titulo: string; preco_promocional: number } | null>(null);
  const [listaEsperaDisponivel, setListaEsperaDisponivel] = useState(false);
  const [naListaEspera, setNaListaEspera] = useState(false);

  useEffect(() => {
    const cache = lerBrandingCache(slug);
    if (cache) aplicarCores(cache);
  }, [slug]);

  useEffect(() => {
    const c = localStorage.getItem(chaveCliente(slug));
    const s = localStorage.getItem(chaveSelecao(slug));
    if (!c || !s) {
      navigate(`/${slug}`);
      return;
    }
    setCliente(JSON.parse(c) as Cliente);
    const selecao = JSON.parse(s) as { profissional: Profissional; servico: Servico; promocao_id?: string | null };
    setProfissional(selecao.profissional);
    setServico(selecao.servico);
    // Veio de uma promoção do site: confirma que ela ainda vale e mostra o preço especial.
    if (selecao.promocao_id) {
      api<{ promocoes?: { id: string; servico_id: string; titulo: string; preco_promocional: number }[] }>(`/api/${slug}/site`)
        .then((r) => {
          const achada = (r.promocoes ?? []).find((p) => p.id === selecao.promocao_id && p.servico_id === selecao.servico.id);
          if (achada) setPromocao(achada);
        })
        .catch(() => { /* sem promoção, segue pelo preço normal */ });
    }
  }, [slug, navigate]);

  useEffect(() => {
    if (!profissional || !servico || !data) return;
    setHorario(null);
    setErro('');
    setNaListaEspera(false);
    api<{ horarios: Slot[]; lista_espera_disponivel?: boolean }>(`/api/${slug}/disponibilidade?profissional_id=${profissional.id}&servico_id=${servico.id}&data=${data}`)
      .then((r) => { setHorarios(r.horarios); setListaEsperaDisponivel(Boolean(r.lista_espera_disponivel)); })
      .catch((err: Error) => setErro(err.message));
  }, [slug, profissional, servico, data]);

  async function entrarListaEspera() {
    if (!cliente || !profissional || !servico) return;
    setEnviando(true);
    setErro('');
    try {
      await api(`/api/${slug}/lista-espera`, {
        method: 'POST',
        body: JSON.stringify({ cliente_id: cliente.id, profissional_id: profissional.id, servico_id: servico.id, data }),
      });
      setNaListaEspera(true);
    } catch (err) {
      setErro((err as Error).message);
    } finally {
      setEnviando(false);
    }
  }

  async function confirmar() {
    if (!cliente || !profissional || !servico || !horario) return;
    setEnviando(true);
    setErro('');
    try {
      const criado = await api<AgendamentoCriado>(`/api/${slug}/agendamentos`, {
        method: 'POST',
        body: JSON.stringify({ cliente_id: cliente.id, profissional_id: profissional.id, servico_id: servico.id, data_hora_inicio: horario.inicio, ...(promocao ? { promocao_id: promocao.id } : {}) }),
      });
      setConfirmado(criado);
    } catch (err) {
      setErro((err as Error).message);
    } finally {
      setEnviando(false);
    }
  }

  if (confirmado) {
    return (
      <div className="container">
        <div className="card">
          <h1>Agendamento confirmado</h1>
          <p className="ok">{servico?.nome} com {profissional?.nome}</p>
          <p>{formatarDataHora(confirmado.data_hora_inicio)} · {formatarPreco(confirmado.preco_cobrado)}</p>
          <div className="acoes">
            <Link className="btn" to={`/meus-agendamentos/${slug}`}>Ver meus agendamentos</Link>
            <Link className="btn btn-secundario" to={`/servicos/${slug}`}>Agendar outro</Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="container">
      <div className="card">
        <h1>Escolher horário</h1>
        <p className="muted">
          {servico?.nome} com {profissional?.nome} · {promocao && servico ? <><span style={{ textDecoration: 'line-through' }}>{formatarPreco(servico.preco)}</span> {formatarPreco(promocao.preco_promocional)}</> : servico ? formatarPreco(servico.preco) : ''} · {servico?.duracao_minutos} min
        </p>
        {promocao && <p className="ok">Promoção aplicada: {promocao.titulo}</p>}
        <label htmlFor="data">Dia</label>
        <input id="data" type="date" value={data} min={hojeISO()} onChange={(e) => setData(e.target.value)} />
        {erro && <p className="erro">{erro}</p>}
        {horarios.length === 0 && !erro && !naListaEspera && <p className="muted">Sem horários livres neste dia. Tente outro dia{listaEsperaDisponivel ? ' ou entre na lista de espera: se alguém cancelar, te chamamos no WhatsApp.' : '.'}</p>}
        {naListaEspera && <p className="ok">Você entrou na lista de espera deste dia. Se abrir um horário, te chamamos no WhatsApp.</p>}
        {horarios.length === 0 && listaEsperaDisponivel && !naListaEspera && (
          <div className="acoes">
            <button className="btn" disabled={enviando} onClick={entrarListaEspera}>{enviando ? <><span className="spinner" />Entrando…</> : 'Entrar na lista de espera'}</button>
          </div>
        )}
        <div className="horarios">
          {horarios.map((h) => (
            <button key={h.inicio} className={`horario ${horario?.inicio === h.inicio ? 'selecionado' : ''}`} onClick={() => setHorario(h)}>
              {formatarHora(h.inicio)}
            </button>
          ))}
        </div>
        <div style={{ marginTop: 18 }} className="acoes">
          <button className="btn" disabled={!horario || enviando} onClick={confirmar}>{enviando ? <><span className="spinner" />Confirmando…</> : 'Confirmar agendamento'}</button>
          <Link className="btn btn-secundario" to={`/servicos/${slug}`}>Voltar</Link>
        </div>
      </div>
    </div>
  );
}
