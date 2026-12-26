import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';

import { Layout } from './components/Layout';
import { useAuth } from './lib/auth';
import { AcceptInvite } from './pages/AcceptInvite';
import { Admins } from './pages/Admins';
import { CoachDetail } from './pages/CoachDetail';
import { Coaches } from './pages/Coaches';
import { DietItems } from './pages/DietItems';
import { EarlyAccess } from './pages/EarlyAccess';
import { Exercises } from './pages/Exercises';
import { Login } from './pages/Login';
import { Plans } from './pages/Plans';

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        {/* Outside the dashboard: whoever opens an invite has no account yet. */}
        <Route path="/accept-invite" element={<AcceptInvite />} />
        <Route path="*" element={<Dashboard />} />
      </Routes>
    </BrowserRouter>
  );
}

function Dashboard() {
  const { user, isLoading } = useAuth();

  if (isLoading) {
    return (
      <div className="page">
        <p className="muted">Loading…</p>
      </div>
    );
  }

  // Only an admin session reaches the dashboard; everything else is the login
  // screen, including a signed-in coach or client whose token is perfectly
  // valid but useless here.
  if (!user) {
    return <Login />;
  }

  return (
    <Routes>
      <Route element={<Layout />}>
        <Route path="/coaches" element={<Coaches />} />
        <Route path="/coaches/:id" element={<CoachDetail />} />
        <Route path="/plans" element={<Plans />} />
        <Route path="/exercises" element={<Exercises />} />
        <Route path="/diet-items" element={<DietItems />} />
        <Route path="/early-access" element={<EarlyAccess />} />
        {user.isSuperAdmin ? <Route path="/admins" element={<Admins />} /> : null}
        <Route path="*" element={<Navigate to="/coaches" replace />} />
      </Route>
    </Routes>
  );
}
