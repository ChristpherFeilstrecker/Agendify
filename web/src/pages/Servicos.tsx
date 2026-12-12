import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { esconderSplash } from '../splash';
import { api, aplicarCores, preCarregarAbasCliente, preCarregarServicos, chaveCliente, chaveSelecao, formatarPreco, lerBrandingCache, lerCacheAba, salvarBrandingCache, salvarCacheAba, type Empresa, type Profissional, type Servico } from '../api';

export default function Servicos() {
  const { empresa: slug = '' } = useParams();
  const navigate = useNavigate();
  const [busca] = useSearchParams();
  const servicoPre = busca.get('servico');
  const promocaoPre = busca.get('promocao');
  const [empresa, setEmpresa] = useState<Empresa | null>(() => lerCacheAba<{ empresa: Empresa }>(slug, 'agendar')?.empresa ?? null);
  const [profissionais, setProfissionais] = useState<Profissional[]>(() => lerCacheAba<{ profissionais: Profissional[] }>(slug, 'agendar')?.profissionais ?? []);
  const [profissional, setProfissional] = useState<Profissional | null>(null);
  const [servicos, setServicos] = useState<Servico[]>([]);
  const [servico, setServico] = useState<Servico | null>(null);
  const [erro, setErro] = useState('');
  const [carregando, setCarregando] = useState(() => !lerCacheAba(slug, 'agendar'));
  const [carregandoServicos, setCarregandoServicos] = useState(false);
  const [temProdutos, setTemProdutos] = useState(() => (lerCacheAba<{ produtos: unknown[] }>(slug, 'produtos')?.produtos?.length ?? 0) > 0);

  useEffect(() => {
    api<{ produtos: unknown[] }>(`/api/${slug}/produtos`)
      .then((r) => { salvarCacheAba(slug, 'produtos', r); setTemProdutos((r.produtos ?? []).length > 0); })
      .catch(() => undefined);
  }, [slug]);

  useEffect(() => {
    const cache = lerBrandingCache(slug);
    if (cache) aplicarCores(cache);
    if (!localStorage.getItem(chaveCliente(slug))) {
      const destino = new URLSearchParams();
      if (servicoPre) destino.set('servico', servicoPre);
      if (promocaoPre) destino.set('promocao', promocaoPre);
      navigate(`/${slug}${destino.toString() ? `?${destino.toString()}` : ''}`);
      return;
    }
    Promise.all([api<Empresa>(`/api/empresas/${slug}`), api<Profissional[]>(`/api/${slug}/profissionais`)])
      .then(async ([e, profs]) => {
        setEmpresa(e);
        aplicarCores(e);
        salvarCacheAba(slug, 'agendar', { empresa: e, profissionais: profs });
        salvarBrandingCache(slug, e);
        preCarregarAbasCliente(slug);
        preCarregarServicos(slug, profs);
        setProfissionais(profs);
        // Veio de uma promoção do site: pré-seleciona o serviço e a profissional.
        if (servicoPre) {
          for (const p of profs) {
            const lista = await api<Servico[]>(`/api/${slug}/servicos?profissional_id=${p.id}`).catch(() => [] as Servico[]);
            const alvo = lista.find((s) => s.id === servicoPre);
            if (alvo) {
              setProfissional(p);
              setServicos(lista);
              setServico(alvo);
              break;
            }
          }
        }
      })
      .catch((err: Error) => setErro(err.message))
      .finally(() => { setCarregando(false); esconderSplash(); });
  }, [slug, navigate]);

  async function escolherProfissional(p: Profissional) {
    setProfissional(p);
    setServico(null);
    setErro('');
    const doCache = lerCacheAba<Servico[]>(slug, `servicos-${p.id}`);
    if (doCache) setServicos(doCache);
    setCarregandoServicos(!doCache);
    try {
      const lista = await api<Servico[]>(`/api/${slug}/servicos?profissional_id=${p.id}`);
      salvarCacheAba(slug, `servicos-${p.id}`, lista);
      setServicos(lista);
    } catch (err) {
      setErro((err as Error).message);
    } finally {
      setCarregandoServicos(false);
    }
  }

  function continuar() {
    if (!profissional || !servico) return;
    localStorage.setItem(chaveSelecao(slug), JSON.stringify({ profissional, servico, promocao_id: servico.id === servicoPre ? promocaoPre : null }));
    navigate(`/agendamento/${slug}`);
  }

  return (
    <div className="container" style={{ '--cor-primaria': empresa?.cor_primaria || '#7C3AED', '--cor-secundaria': empresa?.cor_secundaria || '#6D28D9' } as React.CSSProperties}>
      <div className="topo">
        {empresa?.imagem_url && <img src={empresa.imagem_url} alt={empresa.nome_exibicao} />}
        <div>
          <h1 style={{ margin: 0 }}>{empresa?.nome_exibicao ?? 'Agendamento'}</h1>
          <p className="muted">Escolha o profissional e o serviço.</p>
        </div>
      </div>
      {erro && <p className="erro">{erro}</p>}

      <nav className="abas-cliente">
        <Link className="ativa" to={`/servicos/${slug}`}>Agendar</Link>
        {temProdutos && <Link to={`/produtos/${slug}`}>Produtos</Link>}
        <Link to={`/meus-agendamentos/${slug}`}>Agendamentos</Link>
      </nav>

      <div className="card">
        <h2>1. Profissional</h2>
        {carregando && <p className="muted">Carregando…</p>}
        {!carregando && profissionais.length === 0 && <p className="muted">Nenhum profissional ativo no momento.</p>}
        <div className="grid">
          {profissionais.map((p) => (
            <button key={p.id} className={`opcao opcao-prof ${profissional?.id === p.id ? 'selecionada' : ''}`} onClick={() => escolherProfissional(p)}>
              {p.foto_url && <img className="prof-foto" src={p.foto_url} alt={p.nome} loading="lazy" />}
              <span>
                <strong>{p.nome}</strong>
                {p.especialidade && <div className="muted">{p.especialidade}</div>}
              </span>
            </button>
          ))}
        </div>
      </div>

      {profissional && (
        <div className="card">
          <h2>2. Serviço com {profissional.nome}</h2>
          {carregandoServicos && <p>Carregando serviços…</p>}
          {!carregandoServicos && servicos.length === 0 && <p className="muted">Este profissional ainda não tem serviços cadastrados.</p>}
          <div className="grid">
            {servicos.map((s) => (
              <button key={s.id} className={`opcao ${servico?.id === s.id ? 'selecionada' : ''}`} onClick={() => setServico(s)}>
                <strong>{s.nome}</strong>
                <div className="muted">{s.aula_regular ? 'Mensalidade' : formatarPreco(s.preco)} · {s.duracao_minutos} min</div>
                {s.descricao && <div className="muted">{s.descricao}</div>}
              </button>
            ))}
          </div>
          <div style={{ marginTop: 16 }}>
            <button className="btn" disabled={!servico} onClick={continuar}>Escolher horário</button>
          </div>
        </div>
      )}

    </div>
  );
}
