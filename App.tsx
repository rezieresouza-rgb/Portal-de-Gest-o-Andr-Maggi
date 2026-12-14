import React, { useState, useEffect, Suspense, useTransition, useCallback } from 'react';
import ErrorBoundary from './components/ErrorBoundary';
import MerendaModule from './modules/MerendaModule';
import FinanceModule from './modules/FinanceModule';
import LibraryModule from './modules/LibraryModule';
import SchedulingModule from './modules/SchedulingModule';
import TeacherModule from './modules/TeacherModule';
import PedagogicalModule from './modules/PedagogicalModule';
import AlmoxarifeModule from './modules/AlmoxarifeModule';
import AssetInventoryModule from './modules/AssetInventoryModule';
import CleaningModule from './modules/CleaningModule';
import InfrastructureModule from './modules/InfrastructureModule';
import BuscaAtivaModule from './modules/BuscaAtivaModule';
import PsychosocialModule from './modules/PsychosocialModule';
import MediationModule from './modules/MediationModule';
import SecretariatModule from './modules/SecretariatModule';
import ClassAssignmentViewerModule from './modules/ClassAssignmentViewerModule';
import SalaRecursosModule from './modules/SalaRecursosModule';
import ProjetoApaModule from './modules/ProjetoApaModule';
import CivicoMilitarModule from './modules/CivicoMilitarModule';
import TrainingModule from './modules/TrainingModule';
import EducarteModule from './modules/EducarteModule';
import Settings from './components/Settings';
import Hub from './components/Hub';
import Login from './components/Login';
import PublicEnvironmentView from './components/PublicEnvironmentView';
import PublicDocumentVerifier from './components/PublicDocumentVerifier';
import StudentParentPortal from './components/StudentParentPortal';
import { User } from './types';
import { ArrowLeft, Settings as SettingsIcon } from 'lucide-react';
import { ToastProvider } from './components/Toast';
import { AcademicYearProvider } from './contexts/AcademicYearContext';
import { INITIAL_STUDENTS } from './constants/initialData';
import { resolveOfficialStaffRole } from './utils/signatureService';
import { supabase } from './supabaseClient';

const GamificationModule = React.lazy(() => import('./modules/GamificationModule'));

export type ModuleTypeExtended = 'hub' | 'merenda' | 'finance' | 'library' | 'scheduling' | 'teacher' | 'pedagogical' | 'almoxarifado' | 'patrimonio' | 'limpeza' | 'infraestrutura' | 'busca_ativa' | 'psychosocial' | 'mediacao' | 'secretariat' | 'atribuicao' | 'sala_recursos' | 'projeto_apa' | 'civico_militar' | 'training' | 'educarte' | 'settings' | 'gamification';

const App: React.FC = () => {
  const [isPending, startTransition] = useTransition();
  const [user, setUser] = useState<User | null>(() => {
    try {
      // SANEAMENTO DE LEGADO: Limpar chaves antigas que podem causar crash
      const legacyKeys = ['active_session', 'access_logs', 'school_announcements', 'portal_module_permissions', 'portal_module_permissions_v8'];
      legacyKeys.forEach(key => {
        if (localStorage.getItem(key)) localStorage.removeItem(key);
      });

      const saved = localStorage.getItem('active_session_v1');
      if (!saved) return null;
      const parsed = JSON.parse(saved);
      // Validação rigorosa de integridade da sessão
      if (parsed && typeof parsed === 'object' && parsed.id && parsed.role) {
        parsed.jobFunction = resolveOfficialStaffRole(parsed.name, parsed.jobFunction || parsed.role);
        return parsed;
      }
      localStorage.removeItem('active_session_v1'); // Limpar se estiver inválido
      return null;
    } catch (e) {
      console.error("Error parsing session:", e);
      localStorage.removeItem('active_session_v1');
      return null;
    }
  });

  const [activeModule, setActiveModule] = useState<ModuleTypeExtended>(() => {
    try {
      const saved = localStorage.getItem('active_portal_module');
      const validModules: ModuleTypeExtended[] = [
        'hub', 'merenda', 'finance', 'library', 'scheduling', 'teacher',
        'pedagogical', 'almoxarifado', 'patrimonio', 'limpeza', 'infraestrutura',
        'busca_ativa', 'psychosocial', 'mediacao', 'secretariat', 'atribuicao', 'sala_recursos', 'projeto_apa', 'civico_militar', 'training', 'educarte', 'settings', 'gamification'
      ];
      if (validModules.includes(saved as ModuleTypeExtended)) {
        return saved as ModuleTypeExtended;
      }
      return 'hub';
    } catch (e) {
      return 'hub';
    }
  });

  // Aumentado o limite de inatividade para 12 horas a pedido do usuário
  const INACTIVITY_LIMIT = 12 * 60 * 60 * 1000;
  const logout = useCallback(() => {
    localStorage.removeItem('active_session_v1');
    setActiveModule('hub');
    setUser(null);
  }, []);

  useEffect(() => {
    if (!user) return;

    let timeout: number;
    const resetTimer = () => {
      clearTimeout(timeout);
      timeout = window.setTimeout(logout, INACTIVITY_LIMIT);
    };

    window.addEventListener('mousemove', resetTimer);
    window.addEventListener('keydown', resetTimer);
    resetTimer();

    return () => {
      window.removeEventListener('mousemove', resetTimer);
      window.removeEventListener('keydown', resetTimer);
      clearTimeout(timeout);
    };
  }, [user, logout]);

  // Re-sincroniza role e função (RH) da sessão ativa ao abrir/atualizar o portal
  useEffect(() => {
    if (!user?.id) return;
    let cancelled = false;

    const syncSessionStaffRole = async () => {
      try {
        const { data: userRow } = await supabase
          .from('users')
          .select('role, name, cpf, login')
          .eq('id', user.id)
          .maybeSingle();

        const resolvedRole = (userRow?.role || user.role) as User['role'];
        const resolvedName = userRow?.name || user.name;
        const cpfRaw = (userRow?.cpf || (user as any).cpf || userRow?.login || user.login || '').replace(/\D/g, '');

        let staffJobFunction: string | null = null;
        if (cpfRaw.length === 11) {
          const res = await supabase
            .from('staff')
            .select('job_function')
            .or(`cpf.eq.${cpfRaw},cpf.ilike.%${cpfRaw}%`)
            .limit(1);
          if (res.data && res.data.length > 0 && res.data[0].job_function) {
            staffJobFunction = res.data[0].job_function;
          }
        }
        if (!staffJobFunction && resolvedName) {
          const res = await supabase
            .from('staff')
            .select('job_function')
            .ilike('name', `%${resolvedName}%`)
            .limit(1);
          if (res.data && res.data.length > 0 && res.data[0].job_function) {
            staffJobFunction = res.data[0].job_function;
          }
        }

        const nextJobFunction = resolveOfficialStaffRole(
          resolvedName,
          staffJobFunction || user.jobFunction || resolvedRole
        );

        if (cancelled) return;
        if (nextJobFunction !== user.jobFunction || resolvedRole !== user.role) {
          const updated: User = {
            ...user,
            role: resolvedRole,
            jobFunction: nextJobFunction
          };
          localStorage.setItem('active_session_v1', JSON.stringify(updated));
          setUser(updated);
        }
      } catch (err) {
        console.warn('Erro ao re-sincronizar função da sessão:', err);
      }
    };

    syncSessionStaffRole();
    return () => {
      cancelled = true;
    };
  }, [user?.id]);

  const [publicLocation, setPublicLocation] = useState<string | null>(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      return params.get('location') || params.get('public_ambiente') || null;
    } catch (e) {
      return null;
    }
  });

  const [verifierCode, setVerifierCode] = useState<string | null>(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      return params.get('verificar') || params.get('codigo') || null;
    } catch (e) {
      return null;
    }
  });
  const [isVerifierOpen, setIsVerifierOpen] = useState<boolean>(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      return Boolean(params.get('verificar') || params.get('codigo'));
    } catch (e) {
      return false;
    }
  });

  const checkIsStudentPortalUrl = () => {
    try {
      const path = window.location.pathname.replace(/\/+$/, '').toLowerCase();
      if (path === '/aluno' || path === '/boletim' || path === '/portal-aluno') {
        return true;
      }
      const params = new URLSearchParams(window.location.search);
      const portalParam = (params.get('portal') || '').toLowerCase();
      return portalParam === 'aluno' || portalParam === 'familia' || params.get('boletim') === '1';
    } catch {
      return false;
    }
  };

  const [isStudentPortalOpen, setIsStudentPortalOpen] = useState<boolean>(checkIsStudentPortalUrl);

  const openStudentPortal = useCallback(() => {
    setIsStudentPortalOpen(true);
    try {
      window.history.pushState({}, '', '/aluno');
    } catch {}
  }, []);

  const closeStudentPortal = useCallback(() => {
    setIsStudentPortalOpen(false);
    try {
      window.history.pushState({}, '', '/');
    } catch {}
  }, []);

  useEffect(() => {
    const onPopState = () => {
      setIsStudentPortalOpen(checkIsStudentPortalUrl());
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  // Escuta query parameters para ler redirecionamentos de QR Code
  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const queryLocation = params.get('location') || params.get('public_ambiente');
      const queryPatrimonio = params.get('patrimonio');
      const queryVerificar = params.get('verificar') || params.get('codigo');

      if (queryVerificar) {
        setVerifierCode(queryVerificar);
        setIsVerifierOpen(true);
      } else if (queryLocation) {
        setPublicLocation(queryLocation);
      } else if (queryPatrimonio) {
        localStorage.setItem('qr_patrimonio_filter', queryPatrimonio);
        setActiveModule('patrimonio');
      }
    } catch (e) {
      console.error("Erro ao ler QR Code da URL:", e);
    }
  }, []);

  useEffect(() => {
    localStorage.setItem('active_portal_module', activeModule);
  }, [activeModule]);

  // Sincronização forçada dos alunos de algumas turmas (6º ANO A, B, D, E ; 7º ANO A, B, D, E ; 8º Ano A) no localStorage
  useEffect(() => {
    try {
      const saved = localStorage.getItem('secretariat_detailed_students_v1');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          // Remover os antigos
          const filtered = parsed.filter(s => s.Turma !== '6º ANO A' && s.Turma !== '6º ANO B' && s.Turma !== '6º ANO D' && s.Turma !== '6º ANO E' && s.Turma !== '7º ANO A' && s.Turma !== '7º ANO B' && s.Turma !== '7º ANO D' && s.Turma !== '7º ANO E' && s.Turma !== '8º ANO A');
          
          // Novos alunos
          const novos6A = INITIAL_STUDENTS.filter(s => s.Turma === '6º ANO A');
          const novos6B = INITIAL_STUDENTS.filter(s => s.Turma === '6º ANO B');
          const novos6D = INITIAL_STUDENTS.filter(s => s.Turma === '6º ANO D');
          const novos6E = INITIAL_STUDENTS.filter(s => s.Turma === '6º ANO E');
          const novos7A = INITIAL_STUDENTS.filter(s => s.Turma === '7º ANO A');
          const novos7B = INITIAL_STUDENTS.filter(s => s.Turma === '7º ANO B');
          const novos7D = INITIAL_STUDENTS.filter(s => s.Turma === '7º ANO D');
          const novos7E = INITIAL_STUDENTS.filter(s => s.Turma === '7º ANO E');
          const novos8A = INITIAL_STUDENTS.filter(s => s.Turma === '8º ANO A');
          
          const current6A = parsed.filter(s => s.Turma === '6º ANO A');
          const current6B = parsed.filter(s => s.Turma === '6º ANO B');
          const current6D = parsed.filter(s => s.Turma === '6º ANO D');
          const current6E = parsed.filter(s => s.Turma === '6º ANO E');
          const current7A = parsed.filter(s => s.Turma === '7º ANO A');
          const current7B = parsed.filter(s => s.Turma === '7º ANO B');
          const current7D = parsed.filter(s => s.Turma === '7º ANO D');
          const current7E = parsed.filter(s => s.Turma === '7º ANO E');
          const current8A = parsed.filter(s => s.Turma === '8º ANO A');
          
          // Verifica se precisa atualizar
          const checkUpdate = (current: any[], novos: any[]) => current.length !== novos.length || current.some((c, i) => !novos.find(n => n.CodigoAluno === c.CodigoAluno || n.Nome !== c.Nome));
          
          const needsUpdateA = checkUpdate(current6A, novos6A);
          const needsUpdateB = checkUpdate(current6B, novos6B);
          const needsUpdateD = checkUpdate(current6D, novos6D);
          const needsUpdateE = checkUpdate(current6E, novos6E);
          const needsUpdate7A = checkUpdate(current7A, novos7A);
          const needsUpdate7B = checkUpdate(current7B, novos7B);
          const needsUpdate7D = checkUpdate(current7D, novos7D);
          const needsUpdate7E = checkUpdate(current7E, novos7E);
          const needsUpdate8A = checkUpdate(current8A, novos8A);
          
          if (needsUpdateA || needsUpdateB || needsUpdateD || needsUpdateE || needsUpdate7A || needsUpdate7B || needsUpdate7D || needsUpdate7E || needsUpdate8A) {
            const updated = [...filtered, ...novos6A, ...novos6B, ...novos6D, ...novos6E, ...novos7A, ...novos7B, ...novos7D, ...novos7E, ...novos8A];
            localStorage.setItem('secretariat_detailed_students_v1', JSON.stringify(updated));
            console.log("Alunos sincronizados com sucesso no localStorage.");
          }
        }
      }
    } catch (e) {
      console.error("Erro ao sincronizar alunos:", e);
    }
  }, []);

  const handleLogin = (loggedUser: User) => {
    localStorage.setItem('active_session_v1', JSON.stringify(loggedUser));
    setUser(loggedUser);
  };

  const handleUserUpdate = (updatedUser: User) => {
    localStorage.setItem('active_session_v1', JSON.stringify(updatedUser));
    setUser(updatedUser);
  };

  const handleModuleChange = (module: ModuleTypeExtended) => {
    startTransition(() => {
      setActiveModule(module);
    });
  };

  if (publicLocation) {
    return (
      <ErrorBoundary>
        <PublicEnvironmentView
          location={publicLocation}
          user={user}
          onClose={() => setPublicLocation(null)}
          onOpenLogin={() => setPublicLocation(null)}
          onNavigateToModule={() => {
            localStorage.setItem('qr_location_filter', publicLocation);
            setActiveModule('patrimonio');
            setPublicLocation(null);
          }}
        />
      </ErrorBoundary>
    );
  }

  if (isStudentPortalOpen) {
    return (
      <ErrorBoundary>
        <StudentParentPortal onBackToStaffLogin={closeStudentPortal} />
      </ErrorBoundary>
    );
  }

  if (!user) {
    return (
      <ErrorBoundary>
        <AcademicYearProvider>
          <ToastProvider>
          <Login onLogin={handleLogin} onOpenStudentPortal={openStudentPortal} />
        </ToastProvider>
        </AcademicYearProvider>
      </ErrorBoundary>
    );
  }

  const renderActiveModule = () => {
    switch (activeModule) {
      case 'hub': return <Hub user={user} onLogout={logout} onModuleSelect={handleModuleChange} onUserUpdate={handleUserUpdate} />;
      case 'merenda': return <MerendaModule user={user} onExit={() => handleModuleChange('hub')} />;
      case 'finance': return <FinanceModule user={user} onExit={() => handleModuleChange('hub')} />;
      case 'library': return <LibraryModule user={user} onExit={() => handleModuleChange('hub')} />;
      case 'scheduling': return <SchedulingModule user={user} onExit={() => handleModuleChange('hub')} />;
      case 'teacher': return <TeacherModule user={user} onExit={() => handleModuleChange('hub')} />;
      case 'pedagogical': return <PedagogicalModule user={user} onExit={() => handleModuleChange('hub')} />;
      case 'almoxarifado': return <AlmoxarifeModule user={user} onExit={() => handleModuleChange('hub')} />;
      case 'patrimonio': return <AssetInventoryModule user={user} onExit={() => handleModuleChange('hub')} />;
      case 'limpeza': return <CleaningModule user={user} onExit={() => handleModuleChange('hub')} />;
      case 'infraestrutura': return <InfrastructureModule user={user} onExit={() => handleModuleChange('hub')} />;
      case 'busca_ativa': return <BuscaAtivaModule user={user} onExit={() => handleModuleChange('hub')} />;
      case 'psychosocial': return <PsychosocialModule user={user} onExit={() => handleModuleChange('hub')} />;
      case 'mediacao': return <MediationModule user={user} onExit={() => handleModuleChange('hub')} />;
      case 'secretariat': return <SecretariatModule user={user} onExit={() => handleModuleChange('hub')} />;
      case 'atribuicao': return <ClassAssignmentViewerModule user={user} onExit={() => handleModuleChange('hub')} />;
      case 'sala_recursos': return <SalaRecursosModule user={user} onExit={() => handleModuleChange('hub')} />;
      case 'projeto_apa': return <ProjetoApaModule user={user} onExit={() => handleModuleChange('hub')} onNavigateToLibraryApa={() => { localStorage.setItem('library_force_tab', 'apa'); handleModuleChange('library'); }} />;
      case 'civico_militar': return <CivicoMilitarModule user={user} onExit={() => handleModuleChange('hub')} />;
      case 'training': return <TrainingModule user={user} onExit={() => handleModuleChange('hub')} />;
      case 'educarte': return <EducarteModule user={user} onExit={() => handleModuleChange('hub')} />;
      case 'gamification': {
        // GamificationModule declarado no escopo de módulo para evitar remontagem desnecessária
        return (
          <Suspense fallback={<div className="min-h-screen flex items-center justify-center"><div className="animate-spin rounded-full h-12 w-12 border-b-2 border-indigo-600"></div></div>}>
            <GamificationModule user={user} onExit={() => handleModuleChange('hub')} />
          </Suspense>
        );
      }
      case 'settings': return (
        <div className="min-h-screen bg-gray-50 p-8 lg:p-12">
          <div className="max-w-7xl mx-auto space-y-8">
            <header className="flex items-center justify-between">
              <div className="flex items-center gap-6">
                <button onClick={() => handleModuleChange('hub')} className="p-3 bg-white border border-gray-100 rounded-2xl text-gray-400 hover:text-indigo-600 shadow-sm transition-all"><ArrowLeft size={24} /></button>
                <div>
                  <h1 className="text-3xl font-black text-gray-900 uppercase tracking-tighter">Painel de Controle do Sistema</h1>
                  <p className="text-gray-400 font-bold uppercase text-[10px] tracking-widest mt-1">Gestão de Permissões e Segurança</p>
                </div>
              </div>
              <div className="p-4 bg-indigo-600 text-white rounded-3xl shadow-xl"><SettingsIcon size={32} /></div>
            </header>
            <Settings />
          </div>
        </div>
      );
      default: return <Hub user={user} onLogout={logout} onModuleSelect={handleModuleChange} />;
    }
  };

  return (
    <ErrorBoundary>
      <Suspense fallback={
        <div className="min-h-screen flex items-center justify-center bg-gray-50">
          <div className="flex flex-col items-center gap-4">
            <div className="w-12 h-12 border-4 border-indigo-100 border-t-indigo-600 rounded-full animate-spin"></div>
            <p className="text-xs font-black text-gray-400 uppercase tracking-widest">Iniciando Portal...</p>
          </div>
        </div>
      }>
        <AcademicYearProvider>
          <ToastProvider>
          <div className={`bg-gray-50 w-full min-w-0 ${(!user || activeModule === 'hub' || activeModule === 'settings') ? 'min-h-screen overflow-x-hidden' : 'h-screen overflow-hidden print:h-auto print:overflow-visible'}`}>
            {renderActiveModule()}
          </div>

          {/* MODAL PÚBLICO DE VERIFICAÇÃO DE AUTENTICIDADE (LEI Nº 14.063/2020) */}
          <PublicDocumentVerifier
            isOpen={isVerifierOpen}
            initialCode={verifierCode || ''}
            onClose={() => {
              setIsVerifierOpen(false);
              setVerifierCode(null);
            }}
          />
        </ToastProvider>
        </AcademicYearProvider>
      </Suspense>
    </ErrorBoundary>
  );
};

export default App;
