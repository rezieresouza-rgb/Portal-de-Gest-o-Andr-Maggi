import React, { useState, useMemo, useRef } from 'react';
import {
  GraduationCap,
  Calendar,
  Hash,
  Search,
  Loader2,
  AlertCircle,
  ArrowLeft,
  Download,
  Printer,
  LogOut,
  ShieldCheck,
  CheckCircle2,
  Award,
  BookOpen,
  Clock,
  User,
  Star
} from 'lucide-react';
import {
  ALL_BIMESTRES,
  StudentBulletinData,
  computeSubjectForBimestres,
  fetchStudentBulletin,
  formatDateInputMask,
  formatIsoDateToBr
} from '../utils/studentBulletinService';
import { roundHalfUp2 } from '../utils/seducGrades';

interface StudentParentPortalProps {
  onBackToStaffLogin: () => void;
}

const formatScore = (val: number | null | undefined): string => {
  if (val === null || val === undefined || Number.isNaN(val)) return '—';
  return val.toFixed(1).replace('.', ',');
};

const formatScore2 = (val: number | null | undefined): string => {
  if (val === null || val === undefined || Number.isNaN(val)) return '—';
  return val.toFixed(2).replace('.', ',');
};

const getScoreColorClass = (val: number | null | undefined): string => {
  if (val === null || val === undefined) return 'text-gray-400';
  if (val >= 7.0) return 'text-emerald-700';
  if (val >= 6.0) return 'text-blue-700';
  return 'text-rose-600';
};

const getStatusBadge = (status: string, mf?: number | null) => {
  if (status === 'PENDENTE' || mf === null || mf === undefined) {
    return {
      label: 'Pendente',
      className: 'bg-gray-50 text-gray-500 border-gray-200'
    };
  }
  if (mf < 6.0 || status === 'PROVA_FINAL') {
    return {
      label: 'Em Recuperação',
      className: 'bg-rose-50 text-rose-700 border-rose-200'
    };
  }
  return {
    label: 'Aprovado',
    className: 'bg-emerald-50 text-emerald-700 border-emerald-200'
  };
};

const getBehaviorColorClass = (score: number): string => {
  if (score >= 9.0) return 'text-emerald-700';
  if (score >= 7.0) return 'text-blue-700';
  if (score >= 5.0) return 'text-amber-700';
  return 'text-rose-700';
};

const StudentParentPortal: React.FC<StudentParentPortalProps> = ({ onBackToStaffLogin }) => {
  const [registrationNumber, setRegistrationNumber] = useState('');
  const [birthDateInput, setBirthDateInput] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [bulletin, setBulletin] = useState<StudentBulletinData | null>(null);
  const [maxBimestreIndex, setMaxBimestreIndex] = useState<number>(3);

  const pdfAreaRef = useRef<HTMLDivElement>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setIsLoading(true);
    try {
      const data = await fetchStudentBulletin(registrationNumber, birthDateInput);
      setBulletin(data);
      setMaxBimestreIndex(data.summary.lastBimestreIndex ?? 3);
    } catch (err: any) {
      setError(err?.message || 'Não foi possível localizar o boletim.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleLogoutStudent = () => {
    setBulletin(null);
    setRegistrationNumber('');
    setBirthDateInput('');
    setError(null);
  };

  const activeBimestres = useMemo(
    () => ALL_BIMESTRES.slice(0, maxBimestreIndex + 1),
    [maxBimestreIndex]
  );

  const computedSubjects = useMemo(() => {
    if (!bulletin) return [];
    return bulletin.subjects.map((subj) => computeSubjectForBimestres(subj, activeBimestres));
  }, [bulletin, activeBimestres]);

  const computedSummary = useMemo(() => {
    if (!bulletin) return null;
    const evaluated = computedSubjects.filter((s) => s.ma !== null);
    const generalAverage =
      evaluated.length > 0
        ? roundHalfUp2(evaluated.reduce((acc, s) => acc + (s.ma || 0), 0) / evaluated.length)
        : null;
    const recoverySubjects = computedSubjects
      .filter((s) => s.mf !== null && s.mf < 6.0)
      .map((s) => s.subject);
    const has4thBimestre =
      maxBimestreIndex === 3 &&
      computedSubjects.some((s) => s.bimestres['4º BIMESTRE'] !== null);

    let overallStatus: 'PENDENTE' | 'APROVADO' | 'APROVADO_PARCIAL' | 'EM_RECUPERACAO' = 'PENDENTE';
    let overallLabel = 'Em Lançamento';

    if (evaluated.length > 0) {
      if (recoverySubjects.length > 0) {
        overallStatus = 'EM_RECUPERACAO';
        overallLabel = 'Em Recuperação';
      } else if (has4thBimestre) {
        overallStatus = 'APROVADO';
        overallLabel = 'Aprovado';
      } else {
        overallStatus = 'APROVADO_PARCIAL';
        overallLabel = 'Aprovado (Parcial)';
      }
    }

    return {
      generalAverage,
      evaluatedCount: evaluated.length,
      recoveryCount: recoverySubjects.length,
      recoverySubjects,
      has4thBimestre,
      overallStatus,
      overallLabel
    };
  }, [bulletin, computedSubjects, maxBimestreIndex]);

  const handleDownloadPdf = async () => {
    if (!bulletin) return;
    const html2pdfFn = (window as any).html2pdf;
    if (!html2pdfFn || !pdfAreaRef.current) {
      window.print();
      return;
    }

    setIsExportingPdf(true);
    const el = pdfAreaRef.current;
    const previousDisplay = el.style.display;
    try {
      el.style.display = 'block';
      const safeName = bulletin.student.name
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^A-Za-z0-9]+/g, '_')
        .replace(/^_|_$/g, '');

      await html2pdfFn()
        .set({
          margin: [8, 8, 8, 8],
          filename: `Boletim_${safeName}_${bulletin.student.academicYear}.pdf`,
          image: { type: 'jpeg', quality: 0.98 },
          html2canvas: { scale: 2, useCORS: true, letterRendering: true },
          jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait' }
        })
        .from(el)
        .save();
    } catch (err) {
      console.error('Erro ao gerar PDF do boletim:', err);
      window.print();
    } finally {
      el.style.display = previousDisplay;
      setIsExportingPdf(false);
    }
  };

  // =========================================================================
  // TELA 1: ACESSO DO ALUNO / FAMÍLIA
  // =========================================================================
  if (!bulletin) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-emerald-950 via-slate-900 to-indigo-950 flex flex-col justify-between p-4 sm:p-6 relative overflow-hidden">
        {/* Efeitos de fundo suaves */}
        <div className="pointer-events-none fixed inset-0 overflow-hidden">
          <div className="absolute -top-24 -left-24 w-96 h-96 bg-emerald-500/15 rounded-full blur-3xl" />
          <div className="absolute -bottom-24 -right-24 w-96 h-96 bg-indigo-500/20 rounded-full blur-3xl" />
        </div>

        <div className="relative z-10 w-full max-w-md mx-auto my-auto py-6">
          {/* Cabeçalho da Escola */}
          <div className="text-center mb-6 space-y-3">
            <div className="inline-flex items-center justify-center p-3 bg-white rounded-3xl shadow-2xl border border-white/20">
              <img
                src="/logo-escola-oficial.png"
                alt="Escola Estadual André Antônio Maggi"
                className="h-16 w-16 object-contain"
              />
            </div>
            <div>
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-500/20 border border-emerald-400/30 text-emerald-300 text-[10px] font-black uppercase tracking-[0.2em]">
                <GraduationCap size={12} /> Portal do Aluno e da Família
              </span>
              <h1 className="text-2xl sm:text-3xl font-black text-white tracking-tight mt-2">
                E.E. André Antônio Maggi
              </h1>
              <p className="text-xs font-bold text-slate-300/80 uppercase tracking-widest mt-1">
                Consulta Oficial de Boletim Escolar • Colíder - MT
              </p>
            </div>
          </div>

          {/* Cartão do Formulário */}
          <div className="bg-white rounded-[2rem] shadow-2xl p-6 sm:p-8 border border-white/10">
            <div className="mb-6">
              <h2 className="text-lg font-black text-gray-900 uppercase tracking-tight">
                Consultar Boletim
              </h2>
              <p className="text-xs text-gray-500 font-medium mt-1">
                Informe os dados do estudante para visualizar notas, médias e frequência.
              </p>
            </div>

            {error && (
              <div className="mb-5 p-3.5 bg-rose-50 border border-rose-200 rounded-2xl flex items-start gap-2.5 text-rose-700 animate-in fade-in duration-200">
                <AlertCircle size={18} className="shrink-0 mt-0.5" />
                <p className="text-xs font-bold leading-relaxed">{error}</p>
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="space-y-1.5">
                <label className="text-[11px] font-black text-gray-600 uppercase tracking-wider block">
                  Código do Aluno (Sigeduca)
                </label>
                <div className="relative">
                  <Hash size={17} className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-400" />
                  <input
                    type="text"
                    inputMode="numeric"
                    autoComplete="off"
                    required
                    disabled={isLoading}
                    value={registrationNumber}
                    onChange={(e) => setRegistrationNumber(e.target.value.replace(/\D/g, ''))}
                    placeholder="Ex.: 2674904"
                    className="w-full pl-11 pr-4 py-3.5 bg-gray-50 border border-gray-200 rounded-2xl font-bold text-sm text-gray-900 placeholder-gray-400 outline-none focus:bg-white focus:border-emerald-500 focus:ring-4 focus:ring-emerald-500/10 transition-all"
                  />
                </div>
                <p className="text-[10px] text-gray-400 font-medium">
                  Número de matrícula do aluno (consta no boletim ou ficha escolar).
                </p>
              </div>

              <div className="space-y-1.5">
                <label className="text-[11px] font-black text-gray-600 uppercase tracking-wider block">
                  Data de Nascimento do Aluno
                </label>
                <div className="relative">
                  <Calendar size={17} className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-400" />
                  <input
                    type="text"
                    inputMode="numeric"
                    autoComplete="bday"
                    required
                    disabled={isLoading}
                    value={birthDateInput}
                    onChange={(e) => setBirthDateInput(formatDateInputMask(e.target.value))}
                    placeholder="DD/MM/AAAA"
                    maxLength={10}
                    className="w-full pl-11 pr-4 py-3.5 bg-gray-50 border border-gray-200 rounded-2xl font-bold text-sm text-gray-900 placeholder-gray-400 outline-none focus:bg-white focus:border-emerald-500 focus:ring-4 focus:ring-emerald-500/10 transition-all"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={isLoading}
                className="w-full py-4 mt-2 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 text-white rounded-2xl font-black uppercase text-xs tracking-[0.15em] shadow-lg shadow-emerald-600/25 active:scale-[0.98] transition-all flex items-center justify-center gap-2 disabled:opacity-50"
              >
                {isLoading ? (
                  <>
                    <Loader2 size={18} className="animate-spin" /> Consultando Boletim...
                  </>
                ) : (
                  <>
                    <Search size={17} /> Consultar Boletim Escolar
                  </>
                )}
              </button>
            </form>

            {/* Aviso de Privacidade e Ajuda */}
            <div className="mt-6 pt-5 border-t border-gray-100 space-y-3">
              <div className="flex items-start gap-2.5 bg-emerald-50/70 border border-emerald-100 rounded-2xl p-3">
                <ShieldCheck size={16} className="text-emerald-600 shrink-0 mt-0.5" />
                <p className="text-[11px] text-emerald-900/80 font-medium leading-relaxed">
                  <strong>Acesso individual e protegido (LGPD):</strong> exibe exclusivamente as notas e a frequência do estudante informado. Caso não saiba o código do aluno, solicite na Secretaria Escolar.
                </p>
              </div>
            </div>
          </div>

          {/* Voltar ao Login de Servidores */}
          <div className="mt-6 text-center">
            <button
              type="button"
              onClick={onBackToStaffLogin}
              className="inline-flex items-center gap-1.5 text-[11px] font-bold text-white/60 hover:text-white uppercase tracking-widest transition-colors"
            >
              <ArrowLeft size={14} /> Sou servidor da escola — Login Administrativo
            </button>
          </div>
        </div>
      </div>
    );
  }

  // =========================================================================
  // TELA 2: BOLETIM ESCOLAR DO ESTUDANTE
  // =========================================================================
  const consultDateStr = new Date(bulletin.generatedAt).toLocaleString('pt-BR', {
    dateStyle: 'short',
    timeStyle: 'short'
  });

  return (
    <div className="min-h-screen bg-slate-50 pb-16 print:bg-white print:pb-0">
      {/* Barra Superior Fixa (oculta na impressão) */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur border-b border-gray-200 no-print">
        <div className="max-w-5xl mx-auto px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <img
              src="/logo-escola-oficial.png"
              alt="Logo"
              className="h-9 w-9 object-contain shrink-0"
            />
            <div className="min-w-0">
              <p className="text-[10px] font-black text-emerald-600 uppercase tracking-widest truncate">
                Portal do Aluno e da Família
              </p>
              <h1 className="text-xs sm:text-sm font-black text-gray-900 uppercase truncate">
                E.E. André Antônio Maggi
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleDownloadPdf}
              disabled={isExportingPdf}
              className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-[11px] font-black uppercase tracking-wider flex items-center gap-1.5 shadow-sm transition-all disabled:opacity-50"
            >
              {isExportingPdf ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />}
              <span>{isExportingPdf ? 'Gerando...' : 'Baixar PDF'}</span>
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="hidden sm:flex px-3.5 py-2 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-xl text-[11px] font-black uppercase tracking-wider items-center gap-1.5 transition-all"
            >
              <Printer size={14} /> Imprimir
            </button>
            <button
              type="button"
              onClick={handleLogoutStudent}
              className="px-3.5 py-2 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-xl text-[11px] font-black uppercase tracking-wider flex items-center gap-1.5 transition-all"
              title="Consultar outro aluno ou sair"
            >
              <LogOut size={14} /> <span className="hidden xs:inline">Nova Consulta</span>
            </button>
          </div>
        </div>
      </header>

      {/* CONTEÚDO INTERATIVO NA TELA */}
      <main className="max-w-5xl mx-auto px-4 pt-6 space-y-6 no-print">
        {/* Cartão de Identificação do Aluno */}
        <section className="bg-gradient-to-r from-emerald-800 via-teal-800 to-slate-900 text-white rounded-[2rem] p-6 sm:p-8 shadow-xl relative overflow-hidden">
          <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="px-2.5 py-0.5 rounded-full bg-white/15 border border-white/20 text-[10px] font-black uppercase tracking-widest">
                  Ano Letivo {bulletin.student.academicYear}
                </span>
                <span className="px-2.5 py-0.5 rounded-full bg-emerald-400/20 border border-emerald-300/30 text-emerald-200 text-[10px] font-black uppercase tracking-widest">
                  {bulletin.student.status}
                </span>
              </div>
              <h2 className="text-xl sm:text-2xl font-black uppercase tracking-tight leading-tight">
                {bulletin.student.name}
              </h2>
              <div className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-emerald-100/90 font-semibold">
                <span className="flex items-center gap-1.5">
                  <Hash size={13} /> Código: <strong className="text-white">{bulletin.student.registrationNumber}</strong>
                </span>
                <span className="flex items-center gap-1.5">
                  <BookOpen size={13} /> Turma: <strong className="text-white">{bulletin.student.classroomName}</strong>
                </span>
                <span className="flex items-center gap-1.5">
                  <Clock size={13} /> Turno: <strong className="text-white">{bulletin.student.shift}</strong>
                </span>
                <span className="flex items-center gap-1.5">
                  <User size={13} /> Nasc.: <strong className="text-white">{formatIsoDateToBr(bulletin.student.birthDate)}</strong>
                </span>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              {bulletin.behavior.isClassLeader && (
                <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-400/20 border border-amber-300/40 text-amber-200 text-[10px] font-black uppercase">
                  <Star size={13} /> Líder de Turma
                </span>
              )}
              {bulletin.behavior.isCivicHighlight && (
                <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-sky-400/20 border border-sky-300/40 text-sky-200 text-[10px] font-black uppercase">
                  <Award size={13} /> Destaque Cívico
                </span>
              )}
            </div>
          </div>
        </section>

        {/* Banner Destaque: APROVADO ou EM RECUPERAÇÃO */}
        {computedSummary && computedSummary.overallStatus !== 'PENDENTE' && (
          <section
            className={`rounded-[1.75rem] p-5 sm:p-6 border-2 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
              computedSummary.overallStatus === 'EM_RECUPERACAO'
                ? 'bg-rose-50 border-rose-200 text-rose-900'
                : 'bg-emerald-50 border-emerald-200 text-emerald-900'
            }`}
          >
            <div className="flex items-start gap-3.5">
              <div
                className={`p-3 rounded-2xl shrink-0 ${
                  computedSummary.overallStatus === 'EM_RECUPERACAO'
                    ? 'bg-rose-600 text-white'
                    : 'bg-emerald-600 text-white'
                }`}
              >
                {computedSummary.overallStatus === 'EM_RECUPERACAO' ? (
                  <AlertCircle size={24} />
                ) : (
                  <CheckCircle2 size={24} />
                )}
              </div>
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[10px] font-black uppercase tracking-widest opacity-70">
                    {computedSummary.has4thBimestre ? 'Resultado Final' : 'Situação Parcial'}
                  </span>
                  <span
                    className={`px-3 py-0.5 rounded-full text-xs font-black uppercase tracking-wider ${
                      computedSummary.overallStatus === 'EM_RECUPERACAO'
                        ? 'bg-rose-600 text-white'
                        : 'bg-emerald-600 text-white'
                    }`}
                  >
                    {computedSummary.overallLabel}
                  </span>
                </div>
                {computedSummary.overallStatus === 'EM_RECUPERACAO' ? (
                  <p className="text-xs sm:text-sm font-semibold leading-relaxed">
                    Disciplina(s) com Média Final (MF) abaixo de 6,0:{' '}
                    <strong className="uppercase">{computedSummary.recoverySubjects.join(', ')}</strong>.
                    Procure a Coordenação Pedagógica para orientações sobre a recuperação.
                  </p>
                ) : computedSummary.overallStatus === 'APROVADO' ? (
                  <p className="text-xs sm:text-sm font-semibold leading-relaxed">
                    Parabéns! O(a) estudante atingiu Média Final (MF) ≥ 6,0 em todas as disciplinas avaliadas no ano letivo.
                  </p>
                ) : (
                  <p className="text-xs sm:text-sm font-semibold leading-relaxed">
                    Todas as disciplinas avaliadas estão com Média Final (MF) ≥ 6,0 até o momento (aguardando fechamento do 4º bimestre).
                  </p>
                )}
              </div>
            </div>
          </section>
        )}

        {/* Cards de Resumo */}
        <section className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          <div className="bg-white rounded-2xl p-4 sm:p-5 border border-gray-100 shadow-sm">
            <p className="text-[10px] font-black text-gray-400 uppercase tracking-widest">Média Geral</p>
            <p className={`text-2xl sm:text-3xl font-black mt-1 ${getScoreColorClass(computedSummary?.generalAverage)}`}>
              {formatScore(computedSummary?.generalAverage)}
            </p>
            <p className="text-[10px] font-bold text-gray-400 mt-1">
              {computedSummary?.evaluatedCount || 0} disciplina(s) avaliada(s)
            </p>
          </div>

          <div className="bg-white rounded-2xl p-4 sm:p-5 border border-gray-100 shadow-sm">
            <p className="text-[10px] font-black text-gray-400 uppercase tracking-widest">
              {computedSummary?.has4thBimestre ? 'Resultado Final' : 'Situação'}
            </p>
            {!computedSummary || computedSummary.overallStatus === 'PENDENTE' ? (
              <>
                <p className="text-lg sm:text-xl font-black text-gray-500 mt-1.5">Em Lançamento</p>
                <p className="text-[10px] font-bold text-gray-400 mt-1">Aguardando notas</p>
              </>
            ) : computedSummary.overallStatus === 'EM_RECUPERACAO' ? (
              <>
                <p className="text-lg sm:text-xl font-black text-rose-600 mt-1.5 uppercase">
                  Em Recuperação
                </p>
                <p className="text-[10px] font-bold text-rose-500 mt-1">
                  {computedSummary.recoveryCount === 1
                    ? '1 disciplina com MF < 6,0'
                    : `${computedSummary.recoveryCount} disciplinas com MF < 6,0`}
                </p>
              </>
            ) : (
              <>
                <p className="text-lg sm:text-xl font-black text-emerald-700 mt-1.5 uppercase flex items-center gap-1.5">
                  <CheckCircle2 size={18} /> {computedSummary.overallStatus === 'APROVADO' ? 'Aprovado' : 'Aprovado*'}
                </p>
                <p className="text-[10px] font-bold text-emerald-600/80 mt-1">
                  {computedSummary.overallStatus === 'APROVADO'
                    ? 'Todas as médias finais ≥ 6,0'
                    : 'Parcial — médias ≥ 6,0'}
                </p>
              </>
            )}
          </div>

          <div className="bg-white rounded-2xl p-4 sm:p-5 border border-gray-100 shadow-sm">
            <p className="text-[10px] font-black text-gray-400 uppercase tracking-widest">Frequência Geral</p>
            <p className={`text-2xl sm:text-3xl font-black mt-1 ${
              bulletin.summary.overallFrequency === null
                ? 'text-gray-400'
                : bulletin.summary.overallFrequency >= 75
                  ? 'text-emerald-700'
                  : 'text-rose-600'
            }`}>
              {bulletin.summary.overallFrequency !== null ? `${bulletin.summary.overallFrequency}%` : '—'}
            </p>
            <p className="text-[10px] font-bold text-gray-400 mt-1">
              {bulletin.summary.totalClasses > 0
                ? `${bulletin.summary.totalAbsences} falta(s) em ${bulletin.summary.totalClasses} aulas`
                : 'Sem registros de chamada'}
            </p>
          </div>

          <div className="bg-white rounded-2xl p-4 sm:p-5 border border-gray-100 shadow-sm">
            <p className="text-[10px] font-black text-gray-400 uppercase tracking-widest">Comportamento</p>
            <p className={`text-2xl sm:text-3xl font-black mt-1 ${getBehaviorColorClass(bulletin.behavior.score)}`}>
              {formatScore(bulletin.behavior.score)}
            </p>
            <p className={`text-[10px] font-black uppercase mt-1 ${getBehaviorColorClass(bulletin.behavior.score)}`}>
              {bulletin.behavior.classification}
            </p>
          </div>
        </section>

        {/* Seletor de Período (Bimestres) */}
        <section className="bg-white rounded-[2rem] border border-gray-100 shadow-sm overflow-hidden">
          <div className="p-4 sm:p-6 border-b border-gray-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-sm sm:text-base font-black text-gray-900 uppercase tracking-tight">
                Desempenho por Componente Curricular
              </h3>
              <p className="text-[11px] font-semibold text-gray-400 mt-0.5">
                Média mínima para aprovação: 6,0 • Cálculo oficial SEDUC-MT
              </p>
            </div>

            <div className="flex flex-wrap gap-1.5 bg-gray-100 p-1 rounded-xl w-fit">
              {ALL_BIMESTRES.map((bim, idx) => (
                <button
                  key={bim}
                  type="button"
                  onClick={() => setMaxBimestreIndex(idx)}
                  className={`px-3 py-1.5 rounded-lg text-[10px] font-black uppercase transition-all ${
                    maxBimestreIndex === idx
                      ? 'bg-emerald-600 text-white shadow-sm'
                      : 'text-gray-500 hover:text-gray-800'
                  }`}
                >
                  Até {idx + 1}º Bim
                </button>
              ))}
            </div>
          </div>

          {/* VISÃO DESKTOP / TABLET: Tabela Completa */}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-gray-50 border-b border-gray-200 text-[10px] font-black text-gray-500 uppercase tracking-wider">
                  <th className="py-3.5 px-5">Componente Curricular</th>
                  {activeBimestres.map((bim) => (
                    <th key={bim} className="py-3.5 px-3 text-center w-20">
                      {bim.split(' ')[0]} Bim
                    </th>
                  ))}
                  <th className="py-3.5 px-3 text-center w-20 bg-indigo-50/60 text-indigo-700" title="Média Anual (aritmética)">
                    MA
                  </th>
                  <th className="py-3.5 px-3 text-center w-20 bg-emerald-50/60 text-emerald-800" title="Média Final com arredondamento oficial SEDUC">
                    MF SEDUC
                  </th>
                  <th className="py-3.5 px-3 text-center w-20">Faltas</th>
                  <th className="py-3.5 px-4 text-center w-36">Situação</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 text-xs">
                {computedSubjects.map((row) => {
                  const badge = getStatusBadge(row.status, row.mf);
                  return (
                    <tr key={row.subject} className="hover:bg-gray-50/70 transition-colors">
                      <td className="py-3.5 px-5 font-black text-gray-800 uppercase">
                        {row.subject}
                      </td>
                      {activeBimestres.map((bim) => {
                        const sc = row.bimestres[bim];
                        return (
                          <td key={bim} className={`py-3.5 px-3 text-center font-black ${getScoreColorClass(sc)}`}>
                            {formatScore(sc)}
                          </td>
                        );
                      })}
                      <td className={`py-3.5 px-3 text-center font-black bg-indigo-50/30 ${getScoreColorClass(row.ma)}`}>
                        {formatScore2(row.ma)}
                      </td>
                      <td className={`py-3.5 px-3 text-center font-black bg-emerald-50/30 ${getScoreColorClass(row.mf)}`}>
                        {formatScore(row.mf)}
                      </td>
                      <td className="py-3.5 px-3 text-center font-bold text-gray-600">
                        {row.absences}
                      </td>
                      <td className="py-3.5 px-4 text-center">
                        <span className={`inline-block px-2.5 py-1 rounded-full text-[10px] font-black uppercase border ${badge.className}`}>
                          {badge.label}
                        </span>
                      </td>
                    </tr>
                  );
                })}
                {/* Linha Comportamento */}
                <tr className="bg-slate-50/80 border-t-2 border-gray-200">
                  <td className="py-3.5 px-5 font-black text-slate-800 uppercase">
                    COMPORTAMENTO (CÍVICO-MILITAR)
                  </td>
                  {activeBimestres.map((bim) => (
                    <td key={bim} className={`py-3.5 px-3 text-center font-black ${getBehaviorColorClass(bulletin.behavior.score)}`}>
                      {formatScore(bulletin.behavior.score)}
                    </td>
                  ))}
                  <td className={`py-3.5 px-3 text-center font-black bg-indigo-50/30 ${getBehaviorColorClass(bulletin.behavior.score)}`}>
                    {formatScore(bulletin.behavior.score)}
                  </td>
                  <td className={`py-3.5 px-3 text-center font-black bg-emerald-50/30 ${getBehaviorColorClass(bulletin.behavior.score)}`}>
                    {formatScore(bulletin.behavior.score)}
                  </td>
                  <td className="py-3.5 px-3 text-center font-bold text-gray-400">—</td>
                  <td className="py-3.5 px-4 text-center">
                    <span className={`inline-block px-2.5 py-1 rounded-full text-[10px] font-black uppercase border bg-white ${getBehaviorColorClass(bulletin.behavior.score)} border-gray-200`}>
                      {bulletin.behavior.classification}
                    </span>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          {/* VISÃO MOBILE: Cartões por Disciplina */}
          <div className="md:hidden divide-y divide-gray-100">
            {computedSubjects.map((row) => {
              const badge = getStatusBadge(row.status, row.mf);
              return (
                <div key={row.subject} className="p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h4 className="text-xs font-black text-gray-900 uppercase leading-snug">
                      {row.subject}
                    </h4>
                    <span className={`shrink-0 px-2.5 py-0.5 rounded-full text-[9px] font-black uppercase border ${badge.className}`}>
                      {badge.label}
                    </span>
                  </div>

                  <div className="grid grid-cols-4 gap-1.5">
                    {activeBimestres.map((bim, i) => {
                      const sc = row.bimestres[bim];
                      return (
                        <div key={bim} className="bg-gray-50 rounded-xl p-2 text-center border border-gray-100">
                          <span className="block text-[9px] font-black text-gray-400 uppercase">{i + 1}º Bim</span>
                          <span className={`text-sm font-black ${getScoreColorClass(sc)}`}>
                            {formatScore(sc)}
                          </span>
                        </div>
                      );
                    })}
                  </div>

                  <div className="flex items-center justify-between text-[11px] bg-slate-50 rounded-xl px-3 py-2 border border-gray-100">
                    <span>
                      <span className="text-gray-400 font-bold">MA:</span>{' '}
                      <strong className={getScoreColorClass(row.ma)}>{formatScore2(row.ma)}</strong>
                    </span>
                    <span>
                      <span className="text-gray-400 font-bold">MF SEDUC:</span>{' '}
                      <strong className={getScoreColorClass(row.mf)}>{formatScore(row.mf)}</strong>
                    </span>
                    <span>
                      <span className="text-gray-400 font-bold">Faltas:</span>{' '}
                      <strong className="text-gray-700">{row.absences}</strong>
                    </span>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Rodapé Explicativo */}
          <div className="px-5 py-4 bg-gray-50 border-t border-gray-100 flex flex-col sm:flex-row justify-between gap-2 text-[10px] font-bold text-gray-500">
            <span>
              <strong>MA</strong> = Média Anual (aritmética dos bimestres lançados) • <strong>MF SEDUC</strong> = Média Final com arredondamento oficial SEDUC-MT.
            </span>
            <span className="shrink-0 text-gray-400">Consulta em {consultDateStr}</span>
          </div>
        </section>
      </main>

      {/* ===================================================================== */}
      {/* DOCUMENTO OFICIAL A4 PARA PDF / IMPRESSÃO                             */}
      {/* ===================================================================== */}
      <div
        ref={pdfAreaRef}
        className="student-bulletin-print-sheet hidden print:block bg-white text-black max-w-[210mm] mx-auto p-6"
      >
        {/* Cabeçalho Oficial com os 3 Logos */}
        <div className="flex justify-between items-center border-b-2 border-black pb-3 mb-4 gap-4">
          <div className="flex items-center justify-start flex-1">
            <img src="/logo-escola-oficial.png" alt="Escola Logo" className="h-14 w-auto object-contain" />
          </div>
          <div className="flex-[2] flex justify-center px-2">
            <img src="/dados escola.jpeg" alt="Dados da Escola" className="h-16 w-full object-contain" />
          </div>
          <div className="flex items-center justify-end flex-1">
            <img src="/SEDUC 2.jpg" alt="SEDUC MT" className="h-12 w-auto object-contain" />
          </div>
        </div>

        <div className="text-center bg-gray-900 text-white py-1.5 px-3 mb-4">
          <h2 className="text-xs font-black uppercase tracking-[0.2em]">
            Boletim Escolar Individual — Ano Letivo {bulletin.student.academicYear}
          </h2>
        </div>

        {/* Dados do Estudante */}
        <div className="grid grid-cols-3 gap-2 text-[9px] uppercase mb-4 border border-black p-2.5 bg-gray-50">
          <div className="col-span-2">
            <span className="text-[7px] font-black text-gray-500 block">Estudante</span>
            <span className="font-black text-[10px]">{bulletin.student.name}</span>
          </div>
          <div>
            <span className="text-[7px] font-black text-gray-500 block">Código Sigeduca</span>
            <span className="font-black text-[10px]">{bulletin.student.registrationNumber}</span>
          </div>
          <div>
            <span className="text-[7px] font-black text-gray-500 block">Turma / Turno</span>
            <span className="font-bold">{bulletin.student.classroomName} ({bulletin.student.shift})</span>
          </div>
          <div>
            <span className="text-[7px] font-black text-gray-500 block">Data de Nascimento</span>
            <span className="font-bold">{formatIsoDateToBr(bulletin.student.birthDate)}</span>
          </div>
          <div>
            <span className="text-[7px] font-black text-gray-500 block">Situação / Frequência</span>
            <span className="font-bold">
              {bulletin.student.status}
              {bulletin.summary.overallFrequency !== null ? ` • ${bulletin.summary.overallFrequency}%` : ''}
            </span>
          </div>
        </div>

        {/* Tabela Oficial de Notas */}
        <table className="w-full text-left border-collapse text-[9px] mb-4">
          <thead>
            <tr className="bg-gray-200 border border-black">
              <th className="p-1.5 uppercase font-black border border-black">Componente Curricular</th>
              {activeBimestres.map((bim) => (
                <th key={bim} className="p-1.5 text-center uppercase font-black w-12 border border-black">
                  {bim.split(' ')[0]}
                </th>
              ))}
              <th className="p-1.5 text-center uppercase font-black w-12 border border-black">MA</th>
              <th className="p-1.5 text-center uppercase font-black w-12 border border-black">MF</th>
              <th className="p-1.5 text-center uppercase font-black w-12 border border-black">Faltas</th>
              <th className="p-1.5 text-center uppercase font-black w-24 border border-black">Situação</th>
            </tr>
          </thead>
          <tbody>
            {computedSubjects.map((row) => {
              const badge = getStatusBadge(row.status, row.mf);
              return (
                <tr key={row.subject}>
                  <td className="p-1.5 font-bold uppercase border border-black">{row.subject}</td>
                  {activeBimestres.map((bim) => (
                    <td key={bim} className="p-1.5 text-center font-bold border border-black">
                      {formatScore(row.bimestres[bim])}
                    </td>
                  ))}
                  <td className="p-1.5 text-center font-black border border-black">{formatScore2(row.ma)}</td>
                  <td className="p-1.5 text-center font-black border border-black">{formatScore(row.mf)}</td>
                  <td className="p-1.5 text-center font-bold border border-black">{row.absences}</td>
                  <td className="p-1.5 text-center font-black uppercase border border-black">{badge.label}</td>
                </tr>
              );
            })}
            <tr className="bg-gray-100">
              <td className="p-1.5 font-black uppercase border border-black">COMPORTAMENTO (CÍVICO-MILITAR)</td>
              {activeBimestres.map((bim) => (
                <td key={bim} className="p-1.5 text-center font-black border border-black">
                  {formatScore(bulletin.behavior.score)}
                </td>
              ))}
              <td className="p-1.5 text-center font-black border border-black">{formatScore(bulletin.behavior.score)}</td>
              <td className="p-1.5 text-center font-black border border-black">{formatScore(bulletin.behavior.score)}</td>
              <td className="p-1.5 text-center border border-black">—</td>
              <td className="p-1.5 text-center font-black uppercase border border-black">{bulletin.behavior.classification}</td>
            </tr>
          </tbody>
        </table>

        {/* Resultado Final Oficial */}
        <div className="border-2 border-black p-2.5 mb-3 bg-gray-100 flex justify-between items-center text-[9px] uppercase">
          <div>
            <span className="font-black">
              {computedSummary?.has4thBimestre ? 'Resultado Final:' : 'Situação Parcial:'}{' '}
            </span>
            <span className="font-black text-[10px]">
              {computedSummary?.overallLabel || 'Em Lançamento'}
            </span>
            {computedSummary && computedSummary.recoverySubjects.length > 0 && (
              <span className="ml-2 font-bold">
                ({computedSummary.recoverySubjects.join(', ')})
              </span>
            )}
          </div>
          <div className="font-bold">Critério SEDUC-MT: MF ≥ 6,0</div>
        </div>

        {/* Resumo e Rodapé */}
        <div className="grid grid-cols-3 gap-2 text-[8px] border border-black p-2 bg-gray-50 mb-6">
          <div>
            <strong>Média Geral:</strong> {formatScore(computedSummary?.generalAverage)}
          </div>
          <div>
            <strong>Frequência Geral:</strong>{' '}
            {bulletin.summary.overallFrequency !== null
              ? `${bulletin.summary.overallFrequency}% (${bulletin.summary.totalAbsences} faltas)`
              : 'Sem registros'}
          </div>
          <div>
            <strong>Emitido via Portal Família:</strong> {consultDateStr}
          </div>
        </div>

        <div className="pt-6 grid grid-cols-2 gap-10 text-center text-[8px]">
          <div className="border-t border-black pt-1">
            <p className="font-black uppercase">Secretaria / Direção Escolar</p>
            <p className="text-[7px] text-gray-500">E.E. André Antônio Maggi — Colíder/MT</p>
          </div>
          <div className="border-t border-black pt-1">
            <p className="font-black uppercase">Ciente do Responsável</p>
            <p className="text-[7px] text-gray-500">Data: ____/____/{bulletin.student.academicYear}</p>
          </div>
        </div>
      </div>

      <style>{`
        @media print {
          @page { size: A4 portrait; margin: 10mm; }
          .no-print { display: none !important; }
          .student-bulletin-print-sheet { display: block !important; width: 100% !important; margin: 0 !important; padding: 0 !important; }
        }
      `}</style>
    </div>
  );
};

export default StudentParentPortal;
