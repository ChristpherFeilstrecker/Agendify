import { BrowserRouter, Link, Route, Routes } from 'react-router-dom';
import LoginEmpresa from './pages/LoginEmpresa';
import Servicos from './pages/Servicos';
import Agendamento from './pages/Agendamento';
import MeusAgendamentos from './pages/MeusAgendamentos';
import Admin from './pages/Admin';
import Master from './pages/Master';
import RedefinirSenha from './pages/RedefinirSenha';

function Home() {
  return (
    <div className="container">
      <div className="card">
        <h1>Agendify</h1>
        <p>Agendamento online para salões de beleza. Cada empresa tem seu link próprio:</p>
        <p className="codigo">/nome-da-empresa</p>
        <p className="muted">Use o link que a empresa te enviou no WhatsApp para agendar.</p>
      </div>
    </div>
  );
}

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
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/master" element={<Master />} />
        <Route path="/redefinir-senha" element={<RedefinirSenha />} />
        <Route path="/admin/:empresa" element={<Admin />} />
        <Route path="/servicos/:empresa" element={<Servicos />} />
        <Route path="/agendamento/:empresa" element={<Agendamento />} />
        <Route path="/meus-agendamentos/:empresa" element={<MeusAgendamentos />} />
        <Route path="/:empresa" element={<LoginEmpresa />} />
        <Route path="*" element={<NaoEncontrado />} />
      </Routes>
    </BrowserRouter>
  );
}
