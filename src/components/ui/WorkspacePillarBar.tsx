import { Compass, FlaskConical, Globe2, KeyRound, Lock, Microscope, ShieldCheck, Users } from 'lucide-react';
import type { AppRoute } from '../TopNav';

interface WorkspacePillarBarProps {
  currentRoute: AppRoute;
  onNavigate: (route: AppRoute) => void;
}

const SPECIALIZED_WORKSPACES: Array<{
  route: AppRoute;
  pillar: string;
  label: string;
  icon: typeof Compass;
}> = [
  { route: 'command', pillar: 'Observatory', label: 'Command Center', icon: Compass },
  { route: 'omniverse', pillar: 'Ascendant', label: 'Omniverse Studio', icon: Globe2 },
  { route: 'labs', pillar: 'Simulate', label: 'Science & Code Labs', icon: FlaskConical },
  { route: 'peer_study', pillar: 'Collaborate', label: 'Peer Study Hub', icon: Users },
  { route: 'research', pillar: 'Intelligence', label: 'Psychometrics', icon: Microscope },
  { route: 'developer', pillar: 'Platform', label: 'Developer Console', icon: KeyRound },
  { route: 'governance', pillar: 'Command', label: 'Cohorts & Admin', icon: ShieldCheck },
  { route: 'privacy', pillar: 'Trust', label: 'Privacy Center', icon: Lock },
];

export function WorkspacePillarBar({ currentRoute, onNavigate }: WorkspacePillarBarProps) {
  return (
    <nav
      aria-label="Specialized workspaces navigation"
      className="flex flex-wrap items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-1.5"
    >
      {SPECIALIZED_WORKSPACES.map((item) => {
        const Icon = item.icon;
        const active = currentRoute === item.route;
        return (
          <button
            key={item.route}
            type="button"
            onClick={() => onNavigate(item.route)}
            aria-current={active ? 'page' : undefined}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
              active
                ? 'bg-blue-600 text-white font-semibold'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800/70'
            }`}
          >
            <Icon className="w-3.5 h-3.5" />
            <span>{item.label}</span>
          </button>
        );
      })}
    </nav>
  );
}
