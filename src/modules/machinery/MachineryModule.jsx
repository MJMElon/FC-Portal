import { Navigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext.jsx';
import { useLang } from '../../context/LanguageContext.jsx';
import TopNav from '../../components/TopNav.jsx';
import { ModuleGrid } from '../../components/Dashboard.jsx';
import { machineryTiles, machineryUrl } from '../../lib/machinery.js';
import { useEffect, useState } from 'react';
import { prepareMachinery, takeMachineryHandover, useWorkerCmms } from '../../lib/workerCmmsAccess.js';

/* The Machinery page: the dashboard has ONE Machinery tile, and this is what
   it opens. The three modules (Diesel Usage Record, Machine Service &
   Maintenance, Machinery breakdown) are tiles here, each opening its screen
   in CMMS 2 (Worker CMMS). Which ones is the same rule the dashboard tile
   asks (machineryModules below): CMMS 2 gives this person Worker CMMS, and
   the FC Portal column of System Setting, Portal View & Function leaves the
   module on. Nothing left means no page: back to the dashboard. */
export function useMachineryModules() {
  const { session, company } = useAuth();
  const cmms = useWorkerCmms(session);
  return { access: cmms.access, modules: cmms.access ? machineryTiles(company, cmms.modules) : [] };
}

export default function MachineryModule() {
  const { staffName, session } = useAuth();
  const { t, lang } = useLang();
  const { access, modules } = useMachineryModules();
  const [opening, setOpening] = useState('');
  // The sign-in is asked for now, so a tap opens the module at once
  useEffect(() => { if (access) prepareMachinery(session, lang); }, [access, session, lang]);
  // Pressed: ask CMMS 2 for a one-time sign-in first, so Worker CMMS opens
  // signed in as this person (lib/workerCmmsAccess.js). The plain link without.
  async function open(e, href) {
    if (e.metaKey || e.ctrlKey || e.shiftKey) return; // a new tab: the plain link
    e.preventDefault();
    if (opening) return;
    const ready = takeMachineryHandover(session, lang);
    if (typeof ready === 'string') { window.location.href = ready ? `${href}?${ready}` : href; return; }
    setOpening(href);
    const extra = await ready;
    window.location.href = extra ? `${href}?${extra}` : href;
  }
  if (access === false || (access === true && modules.length === 0)) {
    return <Navigate to="/dashboard" replace />;
  }
  const items = modules.map((m) => ({
    href: machineryUrl(m.path), icon: m.icon, fg: m.fg, tint: m.tint, title: t(m.titleKey),
    onClick: (e) => open(e, machineryUrl(m.path)), busy: opening === machineryUrl(m.path),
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
