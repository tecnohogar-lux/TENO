import { useState } from 'react';
import Layout from '../components/Layout';
import Dashboard from '../components/Dashboard';
import NoticiasFeed from '../components/NoticiasFeed';
import DeadlineBanner from '../components/DeadlineBanner';
import AccesosRapidos from '../components/AccesosRapidos';
import useFetch from '../hooks/useFetch';
import useAuth from '../hooks/useAuth';
import { formatDiaLargo } from '../utils/format';

export default function DashboardPage() {
  const { user } = useAuth();
  const { data, loading, error } = useFetch('/api/dashboard');
  const [period, setPeriod] = useState('week');
  const { data: comparison } = useFetch(`/api/dashboard/comparison?period=${period}`, { deps: [period] });

  return (
    <Layout>
      <div className="tablero">
        <header className="tablero__cabecera">
          <h1 className="tablero__titulo">Hola, {user?.name}</h1>
          <p className="tablero__fecha">{formatDiaLargo()}</p>
        </header>

        <DeadlineBanner />
        <AccesosRapidos />
        <NoticiasFeed />

        {loading && (
          <div className="page-loading">
            <div className="spinner" />
          </div>
        )}

        {error && <div className="alert alert-error">{error}</div>}

        {data && <Dashboard data={data} comparison={comparison} period={period} onPeriodChange={setPeriod} />}
      </div>
    </Layout>
  );
}
