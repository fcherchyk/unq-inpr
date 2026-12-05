import { useState, type FormEvent } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { post, type Usuario } from '../api.ts';
import { useAuth } from '../auth.tsx';
import { Logo } from '../components/Logo.tsx';
import { TituloTerminal } from '../components/TituloTerminal.tsx';

export function Login() {
  const { usuario, setUsuario } = useAuth();
  const nav = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [enviando, setEnviando] = useState(false);
  if (usuario && !usuario.password_temporal) return <Navigate to="/" replace />;

  const enviar = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setEnviando(true);
    try {
      const r = await post<{ usuario: Usuario }>('/api/auth/login', { email, password });
      setUsuario(r.usuario);
      nav(r.usuario.password_temporal ? '/cambiar-password' : '/');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setEnviando(false);
    }
  };

  return (
    <div className="auth">
      <form onSubmit={enviar} className="card">
        <div className="auth-logo"><Logo size={56} /></div>
        <TituloTerminal como="h1" texto="Introducción a la Programación" className="auth-titulo" />
        <p className="muted centrado">Entrá con tu email y la contraseña que te llegó por mail.</p>
        <label>
          Email
          <input type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required autoFocus />
        </label>
        <label>
          Contraseña
          <input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
        </label>
        {error && <p className="error">{error}</p>}
        <button className="primary" disabled={enviando}>{enviando ? 'Entrando…' : 'Entrar'}</button>
        <p className="centrado small"><Link to="/olvide">Olvidé mi contraseña</Link></p>
      </form>
    </div>
  );
}
