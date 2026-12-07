import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../api';

type Tutorial = { chave: string; titulo: string; descricao: string; video_url: string | null; ordem: number };

export default function Tutoriais() {
  const { chave: chaveUrl } = useParams();
  const navigate = useNavigate();
  const [tutoriais, setTutoriais] = useState<Tutorial[]>([]);
  const [ativo, setAtivo] = useState<string>('');
  const [carregando, setCarregando] = useState(true);

  useEffect(() => {
    api<{ tutoriais: Tutorial[] }>('/api/tutoriais')
      .then((r) => {
        setTutoriais(r.tutoriais);
        const inicial = r.tutoriais.find((t) => t.chave === chaveUrl) ?? r.tutoriais[0];
        if (inicial) setAtivo(inicial.chave);
      })
      .catch(() => setTutoriais([]))
      .finally(() => setCarregando(false));
    }, [chaveUrl]);

  function trocarAba(chave: string) {
    setAtivo(chave);
    navigate(`/tutoriais/${chave}`, { replace: true });
  }

  const atual = tutoriais.find((t) => t.chave === ativo);

  return (
    <div className="landing">
      <header className="landing-topo">
        <a className="landing-logo" href="/"><img src="https://mvfrgywpmpwwblkxyrci.supabase.co/storage/v1/object/public/imagens/39acb681-dfaf-4021-9423-693b72e8fe4b/1796675331297-5cf89d73.png" alt="PlinWeb" /></a>
        <nav className="landing-nav">
          <a href="/">Início</a>
          <a href="/#planos">Planos</a>
          <a href="/#perguntas">Perguntas</a>
        </nav>
        <Link className="btn" to="/cadastro">Cadastrar minha empresa</Link>
      </header>

      <main className="tutoriais-main">
        <p className="landing-eyebrow">Aprenda a usar</p>
        <h1 className="tutoriais-titulo">Tutoriais em vídeo</h1>
        <p className="tutoriais-sub">Um vídeo curto para cada parte do painel. Escolha o assunto e assista com calma, no seu ritmo.</p>

        {carregando ? (
          <p className="muted" style={{ textAlign: 'center' }}>Carregando tutoriais…</p>
        ) : tutoriais.length === 0 ? (
          <div className="card" style={{ textAlign: 'center' }}>
            <p>Os vídeos de tutorial estão sendo preparados. Volte em breve!</p>
          </div>
        ) : (
          <>
            <div className="abas tutoriais-abas">
              {tutoriais.map((t) => (
                <button key={t.chave} className={ativo === t.chave ? 'ativa' : ''} onClick={() => trocarAba(t.chave)}>
                  {t.titulo}
                </button>
              ))}
            </div>
            {atual && (
              <section className="card tutoriais-cartao">
                <h2>{atual.titulo}</h2>
                <p className="muted">{atual.descricao}</p>
                {atual.video_url ? (
                  <video key={atual.video_url} className="tutoriais-video" src={atual.video_url} controls playsInline preload="metadata" />
                ) : (
                  <div className="tutoriais-em-breve">
                    <span className="tutoriais-play">▶</span>
                    <p><strong>Vídeo em breve</strong></p>
                    <p className="muted">Este tutorial está sendo gravado. Enquanto isso, qualquer dúvida é só chamar no suporte dentro do painel.</p>
                  </div>
                )}
              </section>
            )}
          </>
        )}
      </main>

      <footer className="landing-rodape">
        <p><strong>PlinWeb</strong> — sistema de agendamento online para negócios que trabalham com horário marcado.</p>
        <p className="muted">Plin Web · pw.tec.br</p>
      </footer>
    </div>
  );
}
