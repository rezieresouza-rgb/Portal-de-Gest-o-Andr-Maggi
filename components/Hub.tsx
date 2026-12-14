
import React, { useState, useEffect } from 'react';
import {
  CookingPot,
  Calculator,
  Globe,
  Users,
  CalendarDays,
  Library,
  HardHat,
  Hammer,
  Brush,
  ShieldCheck,
  PhoneCall,
  HeartHandshake,
  Landmark,
  LogOut,
  User as UserIcon,
  Settings,
  GraduationCap,
  Scale,
  Music,
  Trophy,
  Layers,
  BookOpenCheck
} from 'lucide-react';
import { ModuleTypeExtended } from '../App';
import { User, AccessLog } from '../types';
import WelcomeDashboard from './WelcomeDashboard';
import ProfileModal from './ProfileModal';

interface HubProps {
  user: User | null;
  onLogout: () => void;
  onModuleSelect: (mod: ModuleTypeExtended) => void;
  onUserUpdate?: (updatedUser: User) => void;
}

const DEFAULT_PERMISSIONS: Record<string, string[]> = {
  'GESTAO': ['secretariat', 'merenda', 'finance', 'busca_ativa', 'psychosocial', 'mediacao', 'pedagogical', 'teacher', 'scheduling', 'library', 'almoxarifado', 'limpeza', 'infraestrutura', 'patrimonio', 'sala_recursos', 'projeto_apa', 'civico_militar', 'training', 'educarte', 'settings', 'gamification'],
  'ADMINISTRADOR': ['secretariat', 'merenda', 'finance', 'busca_ativa', 'psychosocial', 'mediacao', 'pedagogical', 'teacher', 'scheduling', 'library', 'almoxarifado', 'limpeza', 'infraestrutura', 'patrimonio', 'sala_recursos', 'projeto_apa', 'civico_militar', 'training', 'educarte', 'settings', 'gamification'],
  'DIRETOR': ['secretariat', 'merenda', 'finance', 'busca_ativa', 'psychosocial', 'mediacao', 'pedagogical', 'teacher', 'scheduling', 'library', 'almoxarifado', 'limpeza', 'infraestrutura', 'patrimonio', 'sala_recursos', 'projeto_apa', 'civico_militar', 'training', 'educarte', 'settings', 'gamification'],
  'COORDENADOR PEDAGÓGICO': ['secretariat', 'merenda', 'finance', 'busca_ativa', 'psychosocial', 'mediacao', 'pedagogical', 'teacher', 'scheduling', 'library', 'almoxarifado', 'limpeza', 'infraestrutura', 'patrimonio', 'sala_recursos', 'projeto_apa', 'civico_militar', 'training', 'educarte', 'gamification'],
  'SECRETÁRIO': ['secretariat', 'merenda', 'finance', 'busca_ativa', 'pedagogical', 'scheduling', 'library', 'patrimonio', 'limpeza', 'infraestrutura', 'sala_recursos', 'projeto_apa', 'civico_militar', 'training', 'educarte', 'gamification'],
  'SECRETARIA': ['secretariat', 'merenda', 'finance', 'busca_ativa', 'pedagogical', 'scheduling', 'library', 'patrimonio', 'limpeza', 'infraestrutura', 'sala_recursos', 'projeto_apa', 'civico_militar', 'training', 'educarte', 'gamification'],
  'PROFESSOR': ['teacher', 'scheduling', 'training', 'gamification'],
  'REGÊNCIA': ['teacher', 'scheduling', 'training', 'gamification'],
  'REGENCIA': ['teacher', 'scheduling', 'training', 'gamification'],
  'PSICOSSOCIAL': ['psychosocial', 'mediacao', 'busca_ativa', 'scheduling', 'sala_recursos', 'projeto_apa', 'teacher', 'training', 'educarte', 'gamification'],
  'MEDIADOR': ['psychosocial', 'mediacao', 'busca_ativa', 'scheduling', 'sala_recursos', 'projeto_apa', 'teacher', 'training', 'educarte', 'gamification'],
  'OFICIAL DE GESTÃO CIVICO-MILITAR': ['civico_militar', 'scheduling', 'training', 'educarte'],
  'GESTOR EDUCACIONAL MILITAR': ['civico_militar', 'scheduling', 'training', 'educarte'],
  'MONITOR': ['civico_militar', 'scheduling', 'training', 'educarte'],
  'BUSCA ATIVA': ['busca_ativa', 'secretariat', 'educarte'],
  'BIBLIOTECA': ['library', 'scheduling'],
  'LIMPEZA': ['limpeza', 'training'],
  'MANUTENCAO': ['infraestrutura', 'limpeza', 'training'],
  'AAE': ['merenda', 'limpeza', 'almoxarifado', 'training'],
  'AAE_LIMPEZA': ['limpeza', 'almoxarifado', 'training'],
  'AEE_NUTRICAO': ['merenda', 'almoxarifado', 'limpeza', 'scheduling', 'training'],
  'NUTRIÇÃO': ['merenda', 'almoxarifado', 'limpeza', 'scheduling', 'training'],
  'ADMINISTRATIVO EDUCACIONAL/NUTRIÇÃO APOIO ADMINISTRATIVO': ['merenda', 'almoxarifado', 'limpeza', 'scheduling', 'training'],
  'TAE': ['secretariat', 'merenda', 'finance', 'busca_ativa', 'pedagogical', 'scheduling', 'library', 'patrimonio', 'limpeza', 'infraestrutura', 'sala_recursos', 'projeto_apa', 'civico_militar', 'training', 'educarte'],
  'AUXILIAR DE PÁTIO': ['training', 'educarte'],
  'AUXILIAR DE COORDENAÇÃO PEDAGÓGICA': ['pedagogical', 'scheduling', 'training', 'educarte'],
  'ASSISTENTE DE EDUCAÇÃO ESPECIAL': ['sala_recursos', 'projeto_apa', 'training'],
  'APA': ['projeto_apa', 'training'],
  'SALA DE RECURSOS': ['sala_recursos', 'training'],
  'LABORATÓRIO DE CIÊNCIAS': ['scheduling', 'training'],
  'VIGIA': ['training']
};

const Hub: React.FC<HubProps> = ({ user, onLogout, onModuleSelect, onUserUpdate }) => {
  const [dynamicPermissions, setDynamicPermissions] = useState<Record<string, string[]>>(() => {
    try {
      localStorage.removeItem('portal_module_permissions_v8');
      const saved = localStorage.getItem('portal_module_permissions_v9');
      const parsed = saved ? JSON.parse(saved) : null;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return { ...DEFAULT_PERMISSIONS, ...parsed };
      }
    } catch (e) {
      console.error("Error loading permissions:", e);
    }
    return DEFAULT_PERMISSIONS;
  });
  const [isProfileOpen, setIsProfileOpen] = useState(false);

  useEffect(() => {
    const loadPermissions = () => {
      try {
        localStorage.removeItem('portal_module_permissions_v8');
        const saved = localStorage.getItem('portal_module_permissions_v9');
        const parsed = saved ? JSON.parse(saved) : null;
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          setDynamicPermissions({ ...DEFAULT_PERMISSIONS, ...parsed });
          return;
        }
      } catch (e) {
        console.error("Error loading permissions:", e);
      }

      localStorage.setItem('portal_module_permissions_v9', JSON.stringify(DEFAULT_PERMISSIONS));
      setDynamicPermissions(DEFAULT_PERMISSIONS);
    };

    loadPermissions();
    window.addEventListener('storage', loadPermissions);
    return () => window.removeEventListener('storage', loadPermissions);
  }, []);

  const allModules = [
    { id: 'atribuicao', title: 'Quadros de Atribuição', status: 'Consulta', statusColor: 'indigo', icon: <BookOpenCheck size={20} />, allStaff: true },
    { id: 'secretariat', title: 'Secretaria', status: 'Processos OK', statusColor: 'indigo', icon: <Landmark size={20} /> },
    { id: 'merenda', title: 'Merenda Escolar', status: 'Estoque OK', statusColor: 'emerald', icon: <CookingPot size={20} /> },
    { id: 'finance', title: 'Financeiro', status: 'Saldo Ativo', statusColor: 'blue', icon: <Calculator size={20} /> },
    { id: 'busca_ativa', title: 'Busca Ativa', status: 'Alertas', statusColor: 'red', icon: <PhoneCall size={20} /> },
    { id: 'mediacao', title: 'Mediação Escolar', status: 'Justiça Restaurativa', statusColor: 'indigo', icon: <Scale size={20} /> },
    { id: 'psychosocial', title: 'Equipe Psicossocial', status: 'Proteção Discente', statusColor: 'rose', icon: <HeartHandshake size={20} /> },
    { id: 'pedagogical', title: 'Gestão', status: 'Gestão', statusColor: 'purple', icon: <Globe size={20} /> },
    { id: 'teacher', title: 'Área do Professor', status: 'Diário', statusColor: 'emerald', icon: <Users size={20} /> },
    { id: 'scheduling', title: 'Agendas', status: 'Reservas', statusColor: 'fuchsia', icon: <CalendarDays size={20} /> },
    { id: 'library', title: 'Biblioteca', status: 'Acervo', statusColor: 'indigo', icon: <Library size={20} /> },
    { id: 'almoxarifado', title: 'Almoxarifado', status: 'Materiais', statusColor: 'orange', icon: <HardHat size={20} /> },
    { id: 'limpeza', title: 'Limpeza & Higienização', status: 'Operacional', statusColor: 'emerald', icon: <Brush size={20} /> },
    { id: 'infraestrutura', title: 'Manutenção Predial', status: 'Ativo', statusColor: 'amber', icon: <Hammer size={20} /> },
    { id: 'patrimonio', title: 'Patrimônio', status: 'Auditado', statusColor: 'blue', icon: <ShieldCheck size={20} /> },
    { id: 'sala_recursos', title: 'Sala de Recursos (AEE)', status: 'AEE', statusColor: 'pink', icon: <UserIcon size={20} /> },
    { id: 'projeto_apa', title: 'Projeto APA (SEDUC)', status: 'Laboratório APA', statusColor: 'orange', icon: <Layers size={20} /> },
    { id: 'civico_militar', title: 'Cívico-Militar', status: 'Rotina OK', statusColor: 'blue', icon: <ShieldCheck size={20} /> },
    { id: 'educarte', title: 'Projeto Educarte', status: 'Banda & Fanfarra', statusColor: 'amber', icon: <Music size={20} /> },
    { id: 'training', title: 'Formação & Cursos', status: 'Capacitação', statusColor: 'violet', icon: <GraduationCap size={20} /> },
    { id: 'gamification', title: 'Gamificação das Turmas', status: 'Ranking', statusColor: 'amber', icon: <Trophy size={20} /> },
    { id: 'settings', title: 'Configurações', status: 'Administração', statusColor: 'indigo', icon: <Settings size={20} />, adminOnly: true },
  ];

  // Regra de Ouro: GESTAO e ADMINISTRADOR sempre veem tudo.
  // Outros cargos seguem o mapeamento dinâmico baseado na Função Atual.
  const isAdmin = user?.role === 'GESTAO' || user?.role === 'ADMINISTRADOR';
  const allowedModules = allModules.filter(mod => {
    if (!user) return false;
    if ((mod as any).allStaff) return true;

    // Restrição específica para a servidora Luzia conforme solicitado
    const isLuzia = user.name?.toUpperCase().includes('LUZIA') || 
                    user.login?.toUpperCase().includes('LUZIA');
    
    if (isLuzia) {
      return ['scheduling', 'library'].includes(mod.id);
    }

    // Restrição específica para a professora Kamila da Silva Santos
    const isKamila = user.name?.toUpperCase().includes('KAMILA DA SILVA SANTOS') || 
                     user.login === '04713754110';
    
    if (isKamila) {
      return ['teacher', 'scheduling'].includes(mod.id);
    }

    // Restrição específica para a servidora Bruna da Cruz Andrade (CPF 061.852.501-79)
    const isBruna = user.name?.toUpperCase().includes('BRUNA DA CRUZ ANDRADE') || 
                    user.name?.toUpperCase().includes('BRUNA') ||
                    user.login?.replace(/\D/g, '') === '06185250179' ||
                    user.cpf?.replace(/\D/g, '') === '06185250179';
    
    if (isBruna) {
      return ['teacher', 'scheduling', 'training', 'gamification'].includes(mod.id);
    }

    // Restrição específica para a servidora de login 63148480163 (Edna da Matta Tirolti)
    const isEdna = user.name?.toUpperCase().includes('EDNA DA MATTA TIROLTI') || 
                   user.login?.replace(/\D/g, '') === '63148480163' ||
                   user.cpf?.replace(/\D/g, '') === '63148480163';
    
    if (isEdna) {
      return ['teacher', 'scheduling', 'training', 'gamification'].includes(mod.id);
    }

    // Restrição específica para o servidor Genivaldo conforme solicitado (Manutenção, Formação e Patrimônio)
    const isGenivaldo = user.name?.toUpperCase().includes('GENIVALDO') || 
                        user.login?.toUpperCase().includes('GENIVALDO') ||
                        user.login?.replace(/\D/g, '') === '89436296134' ||
                        user.cpf?.replace(/\D/g, '') === '89436296134';
    
    if (isGenivaldo) {
      return ['training', 'patrimonio'].includes(mod.id);
    }

    const isDanubia = user.name?.toUpperCase().includes('DANUBIA') || 
                      user.name?.toUpperCase().includes('DANÚBIA') ||
                      user.login?.toUpperCase().includes('DANUBIA');
                      
    const isVeraLucia = user.name?.toUpperCase().includes('VERA LUCIA ARQUINO') || 
                        user.name?.toUpperCase().includes('VERA LÚCIA ARQUINO');

    const isAnaiaraOrRafael = user.name?.toUpperCase().includes('ANAIARA') || 
                              user.login?.replace(/\D/g, '') === '04589046199' ||
                              user.cpf?.replace(/\D/g, '') === '04589046199' ||
                              user.name?.toUpperCase().includes('RAFAEL DOS SANTOS') ||
                              user.login?.replace(/\D/g, '') === '86238270586' ||
                              user.cpf?.replace(/\D/g, '') === '86238270586';

    const isAngelaOrZenir = user.name?.toUpperCase().includes('ANGELA MARIA TRAMARIN') || 
                            user.login?.replace(/\D/g, '') === '57004641104' ||
                            user.cpf?.replace(/\D/g, '') === '57004641104' ||
                            user.name?.toUpperCase().includes('ZENIR RODRIGUES') ||
                            user.login?.replace(/\D/g, '') === '46572740153' ||
                            user.cpf?.replace(/\D/g, '') === '46572740153';

    if (mod.adminOnly && !isAdmin) return false;
    if (isAdmin) return true;

    if (isAnaiaraOrRafael) {
      return ['scheduling', 'psychosocial', 'training'].includes(mod.id);
    }

    if (isAngelaOrZenir) {
      return ['busca_ativa', 'scheduling', 'training'].includes(mod.id);
    }

    const isCleaningTeam = user.login?.replace(/\D/g, '') === '93070497187' || // Maria Aparecida
                           user.cpf?.replace(/\D/g, '') === '93070497187' ||
                           user.login?.replace(/\D/g, '') === '53788249153' || // Marli
                           user.cpf?.replace(/\D/g, '') === '53788249153' ||
                           user.login?.replace(/\D/g, '') === '04908771170' || // Jhenifa
                           user.cpf?.replace(/\D/g, '') === '04908771170' ||
                           user.login?.replace(/\D/g, '') === '07794468108' || // Nadija
                           user.cpf?.replace(/\D/g, '') === '07794468108' ||
                           user.login?.replace(/\D/g, '') === '03560590140' || // Adriana
                           user.cpf?.replace(/\D/g, '') === '03560590140';

    if (isCleaningTeam) {
      return ['scheduling', 'limpeza', 'training'].includes(mod.id);
    }

    // Permissões específicas para a servidora Zilfa (Nutrição / Merenda / Apoio)
    const isZilfa = user.name?.toUpperCase().includes('ZILFA') || 
                    user.login?.replace(/\D/g, '') === '06168439846' ||
                    user.cpf?.replace(/\D/g, '') === '06168439846';

    if (isZilfa) {
      return ['merenda', 'almoxarifado', 'limpeza', 'scheduling', 'training'].includes(mod.id);
    }

    if (isDanubia) {
      return ['scheduling', 'training', 'gamification', 'mediacao', 'teacher'].includes(mod.id);
    }
    
    if (isVeraLucia && ['library', 'scheduling'].includes(mod.id)) {
      return true;
    }

    if (isVeraLucia && ['almoxarifado', 'limpeza', 'infraestrutura'].includes(mod.id)) {
      return false;
    }

    const isCelio = user.name?.toUpperCase().includes('CELIO RICARDO');
    if (isCelio) {
      return ['secretariat', 'patrimonio', 'training'].includes(mod.id);
    }

    const isLucileia = user.name?.toUpperCase().includes('LUCILEIA');
    if (isLucileia && mod.id === 'secretariat') {
      return true;
    }

    const isAdenes = user.name?.toUpperCase().includes('ADENES BATISTA BARBOSA') || 
                     user.login?.replace(/\D/g, '') === '43915324841' ||
                     user.cpf?.replace(/\D/g, '') === '43915324841';

    if (isAdenes) {
      return ['scheduling', 'educarte', 'training'].includes(mod.id);
    }

    const isEliezer = user.name?.toUpperCase().includes('ELIEZER');
    if (isEliezer) {
      return ['civico_militar', 'scheduling', 'training'].includes(mod.id);
    }

    // Restrição específica para Herika e Lucineia conforme solicitado
    const isHerikaOrLucineia = user.name?.toUpperCase().includes('HERIKA') || 
                               user.name?.toUpperCase().includes('LUCINEIA') ||
                               user.login?.replace(/\D/g, '') === '04987878186' ||
                               user.login?.replace(/\D/g, '') === '01190587157';

    if (isHerikaOrLucineia) {
      return ['scheduling', 'projeto_apa', 'training'].includes(mod.id);
    }

    const isCivicoTeam = user.name?.toUpperCase().includes('RAUL') || 
                         user.name?.toUpperCase().includes('JOÃO VITOR') ||
                         user.name?.toUpperCase().includes('JOAO VITOR') ||
                         user.name?.toUpperCase().includes('MARCELO');

    if (isCivicoTeam && ['civico_militar', 'scheduling', 'training'].includes(mod.id)) {
      return true;
    }

    // Prioriza a Função para permissões dinâmicas, fallback para Role
    const stripAccents = (v: string) =>
      v.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toUpperCase();

    const rawKey = user.jobFunction || user.role || '';
    const permissionKey = rawKey.trim().toUpperCase();
    const normKey = stripAccents(rawKey);
    const effectiveKey = normKey.includes('REGENC') ? 'REGÊNCIA' : permissionKey;

    let rolePermissions =
      (dynamicPermissions && (dynamicPermissions[effectiveKey] || dynamicPermissions[permissionKey] || dynamicPermissions[rawKey])) ||
      DEFAULT_PERMISSIONS[effectiveKey] ||
      DEFAULT_PERMISSIONS[permissionKey] ||
      DEFAULT_PERMISSIONS[rawKey];
    
    // Fallback para Role caso a Função específica não possua mapeamento
    if (!rolePermissions || rolePermissions.length === 0) {
      const roleKey = (user.role || '').trim().toUpperCase();
      rolePermissions = (dynamicPermissions && dynamicPermissions[roleKey]) || DEFAULT_PERMISSIONS[roleKey] || [];
    }

    return rolePermissions.includes(mod.id);
  });

  const recordAccessLog = (moduleId: string, moduleTitle: string) => {
    try {
      const logs: AccessLog[] = JSON.parse(localStorage.getItem('access_logs_v1') || '[]');
      logs.unshift({
        id: `log-${Date.now()}`,
        userId: user.id,
        userName: user.name || 'Usuário',
        role: user.role,
        module: moduleTitle,
        timestamp: Date.now(),
        action: 'ACCESS_MODULE'
      });
      localStorage.setItem('access_logs_v1', JSON.stringify(logs.slice(0, 100)));
    } catch (e) {
      console.error("Error recording access log:", e);
    }
  };

  const handleModuleClick = (module: typeof allModules[0]) => {
    try {
      recordAccessLog(module.id, module.title);
      onModuleSelect(module.id as ModuleTypeExtended);
    } catch (e) {
      console.error("Error handling module click:", e);
    }
  };

  const toggleFullScreen = () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen().catch((e) => {
        console.error(`Erro ao tentar ativar modo tela cheia: ${e.message}`);
      });
    } else {
      if (document.exitFullscreen) {
        document.exitFullscreen();
      }
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 font-sans relative w-full overflow-x-hidden">
      <div className="absolute inset-0 z-0">
        <div className="absolute inset-0 bg-gradient-to-br from-slate-50 via-indigo-50/30 to-purple-50/20 fixed"></div>
        <div className="absolute top-[-20%] left-[-10%] w-[50%] h-[50%] bg-indigo-200/10 rounded-full blur-[120px] animate-[pulse_8s_ease-in-out_infinite] fixed"></div>
        <div className="absolute bottom-[-20%] right-[-10%] w-[50%] h-[50%] bg-purple-200/10 rounded-full blur-[120px] animate-[pulse_10s_ease-in-out_infinite] fixed"></div>
      </div>

      <div className="relative z-10 flex min-h-screen w-full min-w-0">
        {/* SIDEBAR NAVEGAÇÃO HUB (Glass) - Escondido em mobile, visível em lg */}
        <aside className="hidden lg:flex fixed left-0 top-0 bottom-0 w-24 bg-white/80 backdrop-blur-xl border-r border-slate-200/80 flex-col items-center py-10 gap-8 no-print z-50 shadow-sm">
          <div className="w-12 h-12 bg-gradient-to-br from-indigo-500 to-purple-600 rounded-2xl shadow-lg shadow-indigo-500/20 flex items-center justify-center text-white font-black border border-white/20">AM-v2</div>

          <nav className="flex-1 flex flex-col gap-4">
            {/* Navegação removida pois agora é tudo em uma tela só */}
          </nav>

          <div className="flex flex-col gap-4">
            <button
              onClick={() => setIsProfileOpen(true)}
              className="p-4 rounded-2xl text-slate-400 hover:text-indigo-600 hover:bg-slate-100/55 transition-all"
              title="Meu Perfil"
            >
              <UserIcon size={24} />
            </button>
            {isAdmin && (
              <button
                onClick={() => onModuleSelect('settings')}
                className="p-4 rounded-2xl text-slate-400 hover:text-indigo-600 hover:bg-slate-100/55 transition-all"
                title="Configurações Gerais"
              >
                <Settings size={24} />
              </button>
            )}
            <button
              onClick={onLogout}
              className="p-4 rounded-2xl text-slate-400 hover:text-red-600 hover:bg-red-50 transition-all"
              title="Sair do Sistema"
            >
              <LogOut size={24} />
            </button>
          </div>
        </aside>

        <main className="lg:pl-24 flex-1 min-h-screen p-3 md:p-8 lg:p-12 overflow-x-hidden w-full min-w-0">
          <div className="max-w-7xl mx-auto animate-in fade-in slide-in-from-bottom-4 duration-700 w-full">
            <WelcomeDashboard
              user={user}
              onLogout={onLogout}
              onModuleSelect={(moduleId) => {
                const module = allowedModules.find(m => m.id === moduleId);
                if (module) handleModuleClick(module);
              }}
              modules={allowedModules}
              onProfileOpen={() => setIsProfileOpen(true)}
            />
          </div>
        </main>
      </div>

      <ProfileModal
        user={user}
        isOpen={isProfileOpen}
        onClose={() => setIsProfileOpen(false)}
        onUpdate={onUserUpdate}
      />
    </div>
  );
};

export default Hub;
