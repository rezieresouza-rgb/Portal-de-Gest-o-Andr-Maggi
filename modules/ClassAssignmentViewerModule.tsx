import React from 'react';
import { ArrowLeft, BookOpenCheck, Lock, Maximize2 } from 'lucide-react';
import { User } from '../types';
import SecretariatClassAssignment from '../components/SecretariatClassAssignment';

interface ClassAssignmentViewerModuleProps {
  user: User;
  onExit: () => void;
}

const ClassAssignmentViewerModule: React.FC<ClassAssignmentViewerModuleProps> = ({ user, onExit }) => {
  const toggleFullScreen = () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen().catch(() => {});
    } else if (document.exitFullscreen) {
      document.exitFullscreen().catch(() => {});
    }
  };

  return (
    <div className="flex flex-col h-screen bg-slate-50 overflow-hidden font-sans w-full min-w-0">
      <header className="h-20 bg-white border-b border-slate-100 flex items-center justify-between px-4 md:px-8 shrink-0 gap-3 min-w-0">
        <div className="flex items-center gap-3 md:gap-4 min-w-0">
          <button
            type="button"
            onClick={onExit}
            className="flex items-center gap-2 px-3.5 py-2.5 bg-slate-100 hover:bg-indigo-50 text-slate-700 hover:text-indigo-700 rounded-xl text-xs font-black uppercase tracking-wider transition-all shrink-0"
            title="Voltar ao Hub Principal"
          >
            <ArrowLeft size={16} />
            <span className="hidden sm:inline">Hub Principal</span>
          </button>

          <div className="p-2 bg-indigo-50 text-indigo-600 rounded-xl shrink-0 hidden sm:block">
            <BookOpenCheck size={20} />
          </div>

          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h2 className="text-xs md:text-sm font-black text-slate-900 uppercase truncate">
                Quadros de Atribuição
              </h2>
              <span className="hidden md:inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-amber-50 border border-amber-200 text-amber-800 text-[9px] font-black uppercase tracking-wider shrink-0">
                <Lock size={10} /> Somente Leitura
              </span>
            </div>
            <p className="text-[10px] text-indigo-600 font-bold uppercase tracking-widest leading-none mt-1 truncate">
              EE Cívico-Militar André Antônio Maggi
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 md:gap-4 shrink-0">
          <button
            type="button"
            onClick={toggleFullScreen}
            className="p-2.5 text-slate-400 hover:bg-slate-50 rounded-xl transition-colors hidden sm:block"
            title="Tela Cheia"
          >
            <Maximize2 size={18} />
          </button>
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="text-right hidden sm:block min-w-0">
              <p className="text-xs font-black text-slate-900 truncate max-w-[140px]">
                {user?.name || 'Servidor'}
              </p>
              <p className="text-[9px] text-indigo-600 font-black uppercase tracking-widest truncate max-w-[140px]">
                {user?.jobFunction || user?.role || 'Servidor'}
              </p>
            </div>
            <div className="w-9 h-9 md:w-10 md:h-10 rounded-xl bg-indigo-600 flex items-center justify-center text-white font-black text-xs md:text-sm uppercase shrink-0">
              {user?.name ? user.name.substring(0, 2) : 'SV'}
            </div>
          </div>
        </div>
      </header>

      <main className="flex-1 overflow-y-auto overflow-x-hidden p-4 md:p-8 custom-scrollbar min-w-0">
        <div className="max-w-[1440px] mx-auto">
          <SecretariatClassAssignment user={user} readOnly={true} />
        </div>
      </main>
    </div>
  );
};

export default ClassAssignmentViewerModule;
