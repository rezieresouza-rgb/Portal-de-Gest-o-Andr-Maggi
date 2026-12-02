
import React, { useState } from 'react';
import {
  Landmark,
  Users,
  GraduationCap,
  Briefcase,
  FileText,
  LayoutDashboard,
  ArrowLeft,
  ShieldCheck,
  Bell,
  Search,
  Plus,
  ChevronRight,
  Maximize2,
  CalendarDays,
  ClipboardList,
  ArrowLeftRight
} from 'lucide-react';
import SecretariatDashboard from '../components/SecretariatDashboard';
import SecretariatClassroomManager from '../components/SecretariatClassroomManager';
import SecretariatStaffManager from '../components/SecretariatStaffManager';
import SecretariatBulletinPrinter from '../components/SecretariatBulletinPrinter';
import SecretariatNotificationCenter from '../components/SecretariatNotificationCenter';
import UnifiedSchoolCalendar from '../components/UnifiedSchoolCalendar';
import SecretariatAttendanceHistory from '../components/SecretariatAttendanceHistory';
import SecretariatReports from '../components/SecretariatReports';
import OfficialOficiosManager from '../components/OfficialOficiosManager';
import OfficialAtasManager from '../components/OfficialAtasManager';
import AcademicYearSelector from '../components/AcademicYearSelector';
import { FileSpreadsheet, TrendingUp, BookOpenCheck } from 'lucide-react';
import CoordinationRiskRadar from '../components/CoordinationRiskRadar';
import SecretariatClassAssignment from '../components/SecretariatClassAssignment';

interface SecretariatModuleProps {
  user?: any;
  onExit: () => void;
}

const SecretariatModule: React.FC<SecretariatModuleProps> = ({ user, onExit }) => {
  const [activeTab, setActiveTab] = useState<'dashboard' | 'calendar' | 'classes' | 'class_assignment' | 'staff' | 'bulletins' | 'risk_radar' | 'attendance_history' | 'reports' | 'oficios' | 'atas'>('dashboard');
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);

  const menuItems = [
    { id: 'dashboard', label: 'Painel Geral', icon: LayoutDashboard },
    { id: 'calendar', label: 'Calendário Escolar', icon: CalendarDays },
    { id: 'oficios', label: 'Ofícios Expedidos', icon: FileText },
    { id: 'atas', label: 'Registro de Atas', icon: FileSpreadsheet },
    { id: 'attendance_history', label: 'Histórico de Chamadas', icon: ClipboardList },
    { id: 'classes', label: 'Gestão de Turmas', icon: Users },
    { id: 'risk_radar', label: 'Análise de Turmas & Risco', icon: TrendingUp },
    { id: 'class_assignment', label: 'Atribuição de Aulas e Cargos', icon: BookOpenCheck },
    { id: 'staff', label: 'Servidores / RH', icon: Briefcase },
    { id: 'bulletins', label: 'Emissão de Boletins', icon: FileText },
    { id: 'reports', label: 'Relatórios', icon: FileText },
  ];

  const toggleFullScreen = () => {
    if (!document.fullscreenElement) document.documentElement.requestFullscreen();
    else if (document.exitFullscreen) document.exitFullscreen();
  };

  return (
    <div className="flex h-screen bg-gray-50 overflow-hidden font-sans w-full min-w-0 relative">
      {/* Backdrop Mobile */}
      {isSidebarOpen && (
        <div
          onClick={() => setIsSidebarOpen(false)}
          className="fixed inset-0 bg-black/60 backdrop-blur-sm z-40 lg:hidden"
        />
      )}

      {/* Sidebar */}
      <aside className={`fixed lg:static inset-y-0 left-0 z-50 w-72 lg:w-64 shrink-0 bg-indigo-950 text-white flex flex-col no-print transition-transform duration-300 transform ${isSidebarOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'} shadow-2xl lg:shadow-none`}>
        <div className="p-6 flex items-center justify-between">
          <h1 className="text-xl font-bold flex items-center gap-2">
            <span className="bg-indigo-500 p-1.5 rounded-lg shadow-lg">🏢</span>
            Secretaria
          </h1>
          <button
            onClick={() => setIsSidebarOpen(false)}
            className="lg:hidden p-2 text-indigo-300 hover:text-white rounded-xl hover:bg-white/10"
          >
            <ArrowLeftRight size={20} />
          </button>
        </div>

        <nav className="flex-1 mt-2 px-4 space-y-1.5 overflow-y-auto custom-scrollbar">
          {menuItems.map((item) => (
            <button
              key={item.id}
              onClick={() => {
                setActiveTab(item.id as any);
                setIsSidebarOpen(false);
              }}
              className={`w-full flex items-center gap-3 px-4 py-3.5 rounded-xl text-sm font-bold transition-all ${activeTab === item.id
                ? 'bg-indigo-800 text-white shadow-lg'
                : 'text-indigo-100 hover:bg-indigo-800/50'
                }`}
            >
              <item.icon size={18} />
              {item.label}
            </button>
          ))}
        </nav>

        <div className="p-6 border-t border-indigo-900 space-y-3">
          <button
            onClick={onExit}
            className="w-full flex items-center gap-2 px-4 py-3 bg-white/10 hover:bg-white/20 rounded-xl text-xs font-black uppercase tracking-widest transition-all"
          >
            <ArrowLeft size={16} /> Hub Principal
          </button>
          <div className="bg-indigo-900/50 p-4 rounded-2xl border border-indigo-800/50">
            <p className="text-[10px] text-indigo-300 font-black uppercase tracking-widest mb-1.5 flex items-center gap-1.5">
              <ShieldCheck size={10} /> Sistema Seguro
            </p>
            <div className="text-xs font-black uppercase tracking-tight text-indigo-400">Escrituração Digital</div>
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 flex flex-col overflow-hidden min-w-0">
        <header className="h-20 bg-white border-b border-gray-100 flex items-center justify-between px-4 md:px-8 shrink-0 no-print min-w-0 gap-2">
          <div className="flex items-center gap-2 md:gap-4 min-w-0">
            <button
              onClick={() => setIsSidebarOpen(true)}
              className="lg:hidden p-2.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 rounded-xl transition-all shrink-0"
              title="Abrir Menu da Secretaria"
            >
              <LayoutDashboard size={20} />
            </button>
            <div className="p-2 bg-indigo-50 text-indigo-600 rounded-lg shrink-0 hidden sm:block">
              <Landmark size={20} />
            </div>
            <div className="min-w-0">
              <h2 className="text-xs md:text-sm font-black text-gray-900 uppercase truncate">Módulo Administrativo Escolar</h2>
              <p className="text-[10px] text-indigo-600 font-bold uppercase tracking-widest leading-none mt-1 truncate">André Antônio Maggi</p>
            </div>
          </div>

          <div className="flex items-center gap-2 md:gap-4 shrink-0 min-w-0 max-w-[60%] justify-end">
            <AcademicYearSelector />
            <button onClick={toggleFullScreen} className="p-2.5 text-gray-400 hover:bg-gray-50 rounded-xl transition-colors shrink-0">
              <Maximize2 size={18} />
            </button>
            <div className="hidden lg:flex items-center gap-2 bg-indigo-50 px-3 py-1.5 rounded-full border border-indigo-100 shrink-0">
              <div className="w-2 h-2 bg-indigo-500 rounded-full animate-ping"></div>
              <span className="text-[10px] font-black text-indigo-700 uppercase tracking-widest">Base Ativa</span>
            </div>
            <div className="flex items-center gap-2 md:gap-3 shrink-0 min-w-0">
              <div className="text-right hidden sm:block min-w-0 flex-1">
                <p className="text-xs font-black text-gray-900 truncate max-w-[100px] md:max-w-[140px]">{user?.name || 'Secretário André'}</p>
                <p className="text-[9px] text-indigo-600 font-black uppercase tracking-widest truncate max-w-[100px] md:max-w-[140px]">{user?.role || 'Administrador'}</p>
              </div>
              <div className="w-8 h-8 md:w-10 md:h-10 rounded-xl bg-indigo-500 flex items-center justify-center text-white font-black text-xs md:text-sm uppercase shrink-0">
                {user?.name ? user.name.substring(0, 2) : 'SA'}
              </div>
            </div>
          </div>
        </header>

        <div className="flex-1 overflow-y-auto overflow-x-hidden p-4 md:p-8 custom-scrollbar min-w-0">
          {activeTab === 'dashboard' && <SecretariatDashboard />}
          {activeTab === 'calendar' && <UnifiedSchoolCalendar />}
          {activeTab === 'oficios' && <OfficialOficiosManager moduleSource="SECRETARIA" user={user} />}
          {activeTab === 'atas' && <OfficialAtasManager moduleSource="SECRETARIA" user={user} />}
          {activeTab === 'attendance_history' && <SecretariatAttendanceHistory />}
          {activeTab === 'classes' && <SecretariatClassroomManager />}
          {activeTab === 'risk_radar' && <CoordinationRiskRadar user={user} />}
          {activeTab === 'class_assignment' && <SecretariatClassAssignment user={user} />}
          {activeTab === 'staff' && <SecretariatStaffManager user={user} />}
          {activeTab === 'bulletins' && <SecretariatBulletinPrinter />}
          {activeTab === 'reports' && <SecretariatReports />}
        </div>

        {/* Centro de Notificações Integrado (Flutuante) */}
        <SecretariatNotificationCenter />
      </main>
    </div>
  );
};

export default SecretariatModule;
