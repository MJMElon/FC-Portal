import { Navigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext.jsx';
import { useLang } from '../../context/LanguageContext.jsx';
import TopNav from '../../components/TopNav.jsx';
import { ModuleGrid } from '../../components/Dashboard.jsx';
import { machineryTiles, machineryUrl } from '../../lib/machinery.js';
import { useWorkerCmmsAccess } from '../../lib/workerCmmsAccess.js';

/* The Machinery page: the dashboard has ONE Machinery tile, and this is what
   it opens. The three modules (Diesel Usage Record, Machine Service &
   Maintenance, Machinery breakdown) are tiles here, each opening its screen
   in CMMS 2 (Worker CMMS). Which ones is the same rule the dashboard tile
   asks (machineryModules below): CMMS 2 gives this person Worker CMMS, and
   the FC Portal column of System Setting, Portal View & Function leaves the
   module on. Nothing left means no page: back to the dashboard. */
export function useMachineryModules() {
  const { session, company } = useAuth();
  const access = useWorkerCmmsAccess(session);
  return { access, modules: access ? machineryTiles(company) : [] };
}

export default function MachineryModule() {
  const { staffName } = useAuth();
  const { t } = useLang();
  const { access, modules } = useMachineryModules();
  if (access === false || (access === true && modules.length === 0)) {
    return <Navigate to="/dashboard" replace />;
  }
  const items = modules.map((m) => ({
    href: machineryUrl(m.path), icon: m.icon, fg: m.fg, tint: m.tint, title: t(m.titleKey),
  }));
  return (
    <div className="min-h-screen bg-slate-100 fade-enter" data-testid="machinery-page">
      <TopNav title={t('dash.machineryTitle')} back="/dashboard" user={staffName} />
      <div className="max-w-[900px] mx-auto px-3 sm:px-6 py-4 sm:py-6">
        {access === null
          ? <p className="text-center text-xs text-slate-400 font-bold uppercase tracking-widest py-10">{t('common.loading')}</p>
          : <ModuleGrid items={items} />}
      </div>
    </div>
  );
}
