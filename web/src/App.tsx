import { useEffect } from 'react';
import { BrowserRouter, Link, Route, Routes } from 'react-router-dom';
import { esconderSplash } from './splash';
import LoginEmpresa from './pages/LoginEmpresa';
import Servicos from './pages/Servicos';
import Agendamento from './pages/Agendamento';
import MeusAgendamentos from './pages/MeusAgendamentos';
import Admin from './pages/Admin';
import Master from './pages/Master';
import RedefinirSenha from './pages/RedefinirSenha';
import Landing from './pages/Landing';
import Tutoriais from './pages/Tutoriais';
import Cadastro from './pages/Cadastro';
import RepresentanteArea from './pages/RepresentanteArea';
import Representantes from './pages/Representantes';
import ComercioApp from './pages/ComercioApp';
import SiteEmpresa from './pages/SiteEmpresa';
import ProdutosEmpresa from './pages/ProdutosEmpresa';
import ComprasEmpresa from './pages/ComprasEmpresa';
import Privacidade from './pages/Privacidade';

function NaoEncontrado() {
  return (
    <div className="container">
      <div className="card">
        <h1>Página não encontrada</h1>
        <p><Link to="/">Voltar para o início</Link></p>
      </div>
    </div>
  );
}

export default function App() {
  useEffect(() => {
    // Paginas da propria PlinWeb (sem empresa): splash sai logo.
    // Paginas de empresa escondem quando as cores dela carregam.
    const proprias = ['/', '/cadastro', '/representantes', '/master', '/tutoriais', '/privacidade'];
    if (proprias.includes(window.location.pathname)) esconderSplash();
  }, []);
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<Landing />} />
        <Route path="/master" element={<Master />} />
        <Route path="/cadastro" element={<Cadastro />} />
        <Route path="/representantes" element={<Representantes />} />
        <Route path="/v2/:slug" element={<ComercioApp />} />
        <Route path="/tutoriais" element={<Tutoriais />} />
        <Route path="/tutoriais/:chave" element={<Tutoriais />} />
        <Route path="/tutorial/:chave" element={<Tutoriais />} />
        <Route path="/redefinir-senha" element={<RedefinirSenha />} />
        <Route path="/privacidade" element={<Privacidade />} />
        <Route path="/admin/:empresa" element={<Admin />} />
        <Route path="/servicos/:empresa" element={<Servicos />} />
        <Route path="/agendamento/:empresa" element={<Agendamento />} />
        <Route path="/meus-agendamentos/:empresa" element={<MeusAgendamentos />} />
        <Route path="/produtos/:empresa" element={<ProdutosEmpresa />} />
        <Route path="/compras/:empresa" element={<ComprasEmpresa />} />
        <Route path="/:empresa/site" element={<SiteEmpresa />} />
        <Route path="/:codigo/cadastro" element={<RepresentanteArea />} />
        <Route path="/:empresa" element={<LoginEmpresa />} />
        <Route path="*" element={<NaoEncontrado />} />
      </Routes>
    </BrowserRouter>
  );
}
