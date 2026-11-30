import React, { useState, useMemo, useEffect } from 'react';
import {
  Award,
  Trophy,
  Printer,
  Download,
  CheckSquare,
  Square,
  Users,
  ChevronDown,
  ChevronUp,
  RotateCcw,
  Eye,
  X,
  FileText,
  Sparkles,
  AlertCircle,
  Search
} from 'lucide-react';
import * as XLSX from 'xlsx';
import {
  StudentScore,
  GamificationFilters,
  GamificationSortBy,
  normalizeText
} from '../hooks/useGamificationData';
import { renderBadgePill } from './GamificationHistoryModals';

interface GamificationAwardReportProps {
  students: StudentScore[];
  allStudents: StudentScore[];
  filters: GamificationFilters;
  periodLabel: string;
  userName?: string;
  onResetClassFilter: () => void;
  onOpenStudentModal: (studentKey: string) => void;
}

type PaginationMode = 'compact' | 'by_shift' | 'one_per_page';
type OrderMode = 'grade' | 'shift';
type SelectionPreset =
  | { type: 'top'; n: number }
  | { type: 'all' }
  | { type: 'none' }
  | { type: 'custom' };

interface RankedClassStudent extends StudentScore {
  classPosition: number;
  isTied: boolean;
  metricValue: number;
}

interface GroupedClass {
  className: string;
  shift: string;
  gradeLevel: string;
  students: RankedClassStudent[];
}

const SORT_BY_META: Record<GamificationSortBy, { label: string; unit: string }> = {
  totalPoints: { label: 'Pontuação Total', unit: 'pts' },
  grades: { label: 'Pilar: Notas', unit: 'pts' },
  attendance: { label: 'Pilar: Frequência', unit: 'pts' },
  library: { label: 'Biblioteca (Empréstimos)', unit: 'emp.' },
  civicBehavior: { label: 'Pilar: Cívico-Militar', unit: 'pts' },
  praises: { label: 'Pilar: Elogios', unit: 'pts' },
  occurrences: { label: 'Menos Ocorrências', unit: 'pts' },
  extraPoints: { label: 'Pilar: Pontos Extras', unit: 'pts' }
};

const getMetricValue = (s: StudentScore, sortBy: GamificationSortBy): number => {
  if (sortBy === 'totalPoints') return s.totalPoints;
  if (sortBy === 'occurrences') return s.breakdown.occurrences;
  return s.breakdown[sortBy] ?? 0;
};

const SHIFT_ORDER: Record<string, number> = {
  MATUTINO: 1,
  VESPERTINO: 2,
  INTEGRAL: 3,
  NOTURNO: 4
};

const GamificationAwardReport: React.FC<GamificationAwardReportProps> = ({
  students,
  allStudents,
  filters,
  periodLabel,
  userName,
  onResetClassFilter,
  onOpenStudentModal
}) => {
  const [selectionPreset, setSelectionPreset] = useState<SelectionPreset>({ type: 'top', n: 3 });
  const [customTopN, setCustomTopN] = useState<number>(3);
  const [includeTies, setIncludeTies] = useState<boolean>(true);
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(new Set());
  const [expandedClasses, setExpandedClasses] = useState<Set<string>>(new Set());
  const [localSearch, setLocalSearch] = useState<string>('');
  const [showOnlyWithSelection, setShowOnlyWithSelection] = useState<boolean>(false);

  // Configurações do Relatório Impresso
  const [reportTitle, setReportTitle] = useState<string>('Relação Oficial de Alunos Premiados — Liga Maggi');
  const [reportSubtitle, setReportSubtitle] = useState<string>('Premiação dos Destaques por Turma');
  const [paginationMode, setPaginationMode] = useState<PaginationMode>('compact');
  const [orderMode, setOrderMode] = useState<OrderMode>('grade');
  const [showPointsCol, setShowPointsCol] = useState<boolean>(true);
  const [showCodeCol, setShowCodeCol] = useState<boolean>(false);
  const [showBadgesCol, setShowBadgesCol] = useState<boolean>(false);
  const [showSignatureCol, setShowSignatureCol] = useState<boolean>(true);
  const [showFooterSignatures, setShowFooterSignatures] = useState<boolean>(true);
  const [isPreviewOpen, setIsPreviewOpen] = useState<boolean>(false);

  const metricMeta = SORT_BY_META[filters.sortBy] || SORT_BY_META.totalPoints;

  // Total de turmas disponíveis no banco completo (para detectar se usuário veio com 1 turma filtrada)
  const totalAvailableClassesCount = useMemo(() => {
    const set = new Set<string>();
    allStudents.forEach(s => set.add(s.className));
    return set.size;
  }, [allStudents]);

  // Agrupa os alunos do recorte atual por turma, ordenando internamente pelo pilar ativo
  const groupedClasses = useMemo<GroupedClass[]>(() => {
    const byClass = new Map<string, { shift: string; gradeLevel: string; list: StudentScore[] }>();
    students.forEach(s => {
      if (!byClass.has(s.className)) {
        byClass.set(s.className, { shift: s.shift, gradeLevel: s.gradeLevel, list: [] });
      }
      byClass.get(s.className)!.list.push(s);
    });

    const groups: GroupedClass[] = Array.from(byClass.entries()).map(([className, info]) => {
      const sorted = [...info.list].sort((a, b) => {
        const diff = getMetricValue(b, filters.sortBy) - getMetricValue(a, filters.sortBy);
        if (diff !== 0) return diff;
        if (b.totalPoints !== a.totalPoints) return b.totalPoints - a.totalPoints;
        return a.studentName.localeCompare(b.studentName, 'pt-BR');
      });

      const ranked: RankedClassStudent[] = sorted.map((st, idx) => {
        const val = getMetricValue(st, filters.sortBy);
        let classPosition = idx + 1;
        if (idx > 0 && getMetricValue(sorted[idx - 1], filters.sortBy) === val) {
          // Mesma colocação em caso de empate exato na pontuação
          let firstSame = idx - 1;
          while (firstSame > 0 && getMetricValue(sorted[firstSame - 1], filters.sortBy) === val) {
            firstSame--;
          }
          classPosition = firstSame + 1;
        }
        const prevSame = idx > 0 && getMetricValue(sorted[idx - 1], filters.sortBy) === val;
        const nextSame = idx < sorted.length - 1 && getMetricValue(sorted[idx + 1], filters.sortBy) === val;
        return {
          ...st,
          classPosition,
          isTied: prevSame || nextSame,
          metricValue: val
        };
      });

      return {
        className,
        shift: info.shift,
        gradeLevel: info.gradeLevel,
        students: ranked
      };
    });

    const effectiveOrder: OrderMode = paginationMode === 'by_shift' ? 'shift' : orderMode;
    return groups.sort((a, b) => {
      if (effectiveOrder === 'shift') {
        const sA = SHIFT_ORDER[(a.shift || '').toUpperCase()] ?? 99;
        const sB = SHIFT_ORDER[(b.shift || '').toUpperCase()] ?? 99;
        if (sA !== sB) return sA - sB;
      }
      return a.className.localeCompare(b.className, 'pt-BR', { numeric: true });
    });
  }, [students, filters.sortBy, orderMode, paginationMode]);

  // Helper para selecionar Top N de uma turma respeitando a opção de empates
  const pickTopKeysForClass = (group: GroupedClass, n: number, allowTies: boolean): string[] => {
    if (n <= 0 || group.students.length === 0) return [];
    if (group.students.length <= n) return group.students.map(s => s.studentKey);
    if (!allowTies) return group.students.slice(0, n).map(s => s.studentKey);

    const cutoffScore = group.students[n - 1].metricValue;
    return group.students.filter(s => s.metricValue >= cutoffScore).map(s => s.studentKey);
  };

  // Mantém a seleção sincronizada quando um preset automático está ativo (ou limpa chaves fora do recorte em modo custom)
  useEffect(() => {
    const validKeys = new Set(students.map(s => s.studentKey));

    if (selectionPreset.type === 'top') {
      const next = new Set<string>();
      groupedClasses.forEach(group => {
        pickTopKeysForClass(group, selectionPreset.n, includeTies).forEach(k => next.add(k));
      });
      setSelectedKeys(next);
    } else if (selectionPreset.type === 'all') {
      setSelectedKeys(validKeys);
    } else if (selectionPreset.type === 'none') {
      setSelectedKeys(new Set());
    } else {
      // Modo custom: preserva marcações manuais removendo apenas alunos fora do recorte atual
      setSelectedKeys(prev => {
        const next = new Set<string>();
        prev.forEach(k => {
          if (validKeys.has(k)) next.add(k);
        });
        return next;
      });
    }
  }, [groupedClasses, selectionPreset, includeTies, students]);

  // Ações globais de seleção
  const applyTopN = (n: number) => {
    const safeN = Math.max(1, Math.min(50, Math.floor(n) || 1));
    setCustomTopN(safeN);
    setSelectionPreset({ type: 'top', n: safeN });
  };

  const applySelectAll = () => setSelectionPreset({ type: 'all' });
  const applyClearAll = () => setSelectionPreset({ type: 'none' });

  // Ações individuais / por turma (passam para modo custom preservando demais turmas)
  const toggleStudent = (studentKey: string) => {
    setSelectionPreset({ type: 'custom' });
    setSelectedKeys(prev => {
      const next = new Set(prev);
      if (next.has(studentKey)) next.delete(studentKey);
      else next.add(studentKey);
      return next;
    });
  };

  const applyTopNForSingleClass = (group: GroupedClass, n: number) => {
    const classKeys = new Set(group.students.map(s => s.studentKey));
    const topKeys = pickTopKeysForClass(group, n, includeTies);
    setSelectionPreset({ type: 'custom' });
    setSelectedKeys(prev => {
      const next = new Set(prev);
      classKeys.forEach(k => next.delete(k));
      topKeys.forEach(k => next.add(k));
      return next;
    });
  };

  const clearSingleClass = (group: GroupedClass) => {
    const classKeys = new Set(group.students.map(s => s.studentKey));
    setSelectionPreset({ type: 'custom' });
    setSelectedKeys(prev => {
      const next = new Set(prev);
      classKeys.forEach(k => next.delete(k));
      return next;
    });
  };

  const toggleExpandClass = (className: string) => {
    setExpandedClasses(prev => {
      const next = new Set(prev);
      if (next.has(className)) next.delete(className);
      else next.add(className);
      return next;
    });
  };

  const expandAllClasses = () => setExpandedClasses(new Set(groupedClasses.map(g => g.className)));
  const collapseAllClasses = () => setExpandedClasses(new Set());

  // Estrutura final apenas com turmas e alunos selecionados (para impressão, prévia e Excel)
  const selectedGroupedClasses = useMemo<GroupedClass[]>(() => {
    return groupedClasses
      .map(group => ({
        ...group,
        students: group.students.filter(s => selectedKeys.has(s.studentKey))
      }))
      .filter(group => group.students.length > 0);
  }, [groupedClasses, selectedKeys]);

  const totalSelectedStudents = useMemo(
    () => selectedGroupedClasses.reduce((acc, g) => acc + g.students.length, 0),
    [selectedGroupedClasses]
  );

  // Agrupamento por turno para o modo 'by_shift'
  const selectedByShift = useMemo(() => {
    const map = new Map<string, GroupedClass[]>();
    selectedGroupedClasses.forEach(g => {
      const sh = (g.shift || 'OUTROS').toUpperCase();
      if (!map.has(sh)) map.set(sh, []);
      map.get(sh)!.push(g);
    });
    return Array.from(map.entries()).sort((a, b) => {
      const sA = SHIFT_ORDER[a[0]] ?? 99;
      const sB = SHIFT_ORDER[b[0]] ?? 99;
      return sA - sB;
    });
  }, [selectedGroupedClasses]);

  // Filtro visual local na tela de seleção
  const normLocalSearch = normalizeText(localSearch);
  const visibleBuilderClasses = useMemo(() => {
    return groupedClasses.filter(group => {
      if (showOnlyWithSelection && !group.students.some(s => selectedKeys.has(s.studentKey))) {
        return false;
      }
      if (!normLocalSearch) return true;
      if (normalizeText(group.className).includes(normLocalSearch)) return true;
      return group.students.some(
        s =>
          normalizeText(s.studentName).includes(normLocalSearch) ||
          normalizeText(s.studentCode).includes(normLocalSearch)
      );
    });
  }, [groupedClasses, normLocalSearch, showOnlyWithSelection, selectedKeys]);

  const handlePrintReport = () => {
    if (totalSelectedStudents === 0) {
      alert('Selecione ao menos 1 aluno antes de imprimir o relatório.');
      return;
    }
    window.print();
  };

  const handleExportSelectedExcel = () => {
    if (totalSelectedStudents === 0) {
      alert('Selecione ao menos 1 aluno antes de exportar para Excel.');
      return;
    }

    const wb = XLSX.utils.book_new();
    const rows: Record<string, any>[] = [];

    selectedGroupedClasses.forEach(group => {
      group.students.forEach(st => {
        rows.push({
          Turno: group.shift,
          Turma: group.className,
          Colocacao_Turma: `${st.classPosition}º${st.isTied ? ' (Empate)' : ''}`,
          Aluno: st.studentName,
          Codigo_SEDUC: st.studentCode,
          Critério: metricMeta.label,
          Pontuacao_Criterio: st.metricValue,
          Total_Geral_Pts: st.totalPoints,
          Selos: st.badges.join(', '),
          Status: st.status
        });
      });
    });

    const wsStudents = XLSX.utils.json_to_sheet(rows);
    XLSX.utils.book_append_sheet(wb, wsStudents, 'Alunos Selecionados');

    const summaryRows = selectedGroupedClasses.map(group => ({
      Turno: group.shift,
      Turma: group.className,
      Selecionados: group.students.length,
      Nomes: group.students.map(s => `${s.classPosition}º ${s.studentName}`).join(' | ')
    }));
    const wsSummary = XLSX.utils.json_to_sheet(summaryRows);
    XLSX.utils.book_append_sheet(wb, wsSummary, 'Resumo por Turma');

    const safePeriod = filters.period.replace(/\s+/g, '_').replace(/[^\w]/g, '');
    XLSX.writeFile(wb, `Liga_Maggi_Premiacao_${safePeriod}.xlsx`);
  };

  const todayBr = new Date().toLocaleDateString('pt-BR');

  // Renderizador reutilizável da tabela de uma turma na folha A4
  const renderPrintClassBlock = (group: GroupedClass, forcePageBreakBefore: boolean) => (
    <div
      key={group.className}
      className={`award-class-block mb-4 ${forcePageBreakBefore ? 'award-page-break' : ''}`}
    >
      <div className="award-class-header flex items-center justify-between bg-slate-100 border border-slate-400 border-b-0 px-3 py-1.5 rounded-t-md">
        <div className="flex items-center gap-2">
          <span className="font-black text-slate-900 text-xs uppercase tracking-wide">
            {group.className}
          </span>
          <span className="text-[10px] font-bold uppercase text-slate-600 px-1.5 py-0.5 bg-white border border-slate-300 rounded">
            {group.shift}
          </span>
        </div>
        <span className="text-[10px] font-bold uppercase text-slate-600">
          {group.students.length} {group.students.length === 1 ? 'aluno selecionado' : 'alunos selecionados'}
        </span>
      </div>

      <table className="w-full border-collapse text-left">
        <thead>
          <tr className="bg-slate-100 text-[10px] font-extrabold uppercase text-slate-800">
            <th className="w-16 text-center border border-slate-400 px-2 py-1.5">Coloc.</th>
            <th className="border border-slate-400 px-2.5 py-1.5">Nome Completo do Aluno</th>
            {showCodeCol && (
              <th className="w-24 text-center border border-slate-400 px-2 py-1.5">Cód. SEDUC</th>
            )}
            {showPointsCol && (
              <th className="w-24 text-right border border-slate-400 px-2 py-1.5">
                {filters.sortBy === 'totalPoints' ? 'Pontos' : metricMeta.label.replace('Pilar: ', '')}
              </th>
            )}
            {showBadgesCol && (
              <th className="w-40 border border-slate-400 px-2 py-1.5">Selos / Medalhas</th>
            )}
            {showSignatureCol && (
              <th className="w-48 text-center border border-slate-400 px-2 py-1.5">Assinatura / Recebido</th>
            )}
          </tr>
        </thead>
        <tbody>
          {group.students.map(st => (
            <tr key={st.studentKey} className="text-[11px] text-slate-900">
              <td className="text-center font-black border border-slate-300 px-2 py-1.5">
                {st.classPosition}º{st.isTied ? '*' : ''}
              </td>
              <td className="font-bold uppercase border border-slate-300 px-2.5 py-1.5">
                {st.studentName}
                {!st.isActive && (
                  <span className="ml-1.5 text-[9px] font-bold uppercase text-slate-500">
                    ({st.status})
                  </span>
                )}
              </td>
              {showCodeCol && (
                <td className="text-center font-mono border border-slate-300 px-2 py-1.5">
                  {st.studentCode}
                </td>
              )}
              {showPointsCol && (
                <td className="text-right font-black border border-slate-300 px-2 py-1.5 whitespace-nowrap">
                  {st.metricValue} {metricMeta.unit}
                </td>
              )}
              {showBadgesCol && (
                <td className="border border-slate-300 px-2 py-1.5 text-[10px]">
                  {st.badges.length > 0 ? st.badges.join(', ') : '—'}
                </td>
              )}
              {showSignatureCol && (
                <td className="border border-slate-300 px-2 py-1.5 h-7">&nbsp;</td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );

  // Documento Oficial A4 (usado tanto na pré-visualização quanto na impressão real)
  const renderOfficialDocument = () => {
    const hasAnyTie = selectedGroupedClasses.some(g => g.students.some(s => s.isTied));

    return (
      <div className="award-print-root bg-white text-slate-900 font-sans">
        {/* Cabeçalho Institucional SEDUC-MT / Escola Cívico-Militar */}
        <div className="flex items-center justify-between border-b-2 border-slate-900 pb-3 mb-4 gap-3">
          <img
            src="/brasao_mt.png"
            alt="Brasão do Estado de Mato Grosso"
            className="h-16 w-auto object-contain shrink-0"
            onError={e => (e.currentTarget.src = '/SEDUC 2.jpg')}
          />
          <div className="text-center flex-1 space-y-0.5">
            <p className="text-[10px] font-bold uppercase tracking-wide text-slate-700 leading-tight">
              Governo do Estado de Mato Grosso • Secretaria de Estado de Educação • DRE Sinop
            </p>
            <p className="text-xs font-black uppercase text-slate-900 leading-tight">
              Escola Estadual Cívico-Militar André Antônio Maggi
            </p>
            <h1 className="text-sm sm:text-base font-black uppercase text-slate-950 tracking-tight pt-1">
              {reportTitle.trim() || 'Relação Oficial de Alunos Premiados — Liga Maggi'}
            </h1>
            {reportSubtitle.trim() && (
              <p className="text-[11px] font-bold text-slate-600">{reportSubtitle.trim()}</p>
            )}
          </div>
          <img
            src="/logo-escola-oficial.png"
            alt="Logo Escola Cívico-Militar"
            className="h-16 w-auto object-contain shrink-0"
            onError={e => (e.currentTarget.src = '/logo-escola.png')}
          />
        </div>

        {/* Faixa de Metadados do Recorte */}
        <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-50 border border-slate-300 rounded-md px-3 py-2 mb-4 text-[10px] font-bold text-slate-700 uppercase">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span>Período: <strong className="text-slate-950">{periodLabel}</strong></span>
            <span>• Critério: <strong className="text-slate-950">{metricMeta.label}</strong></span>
            {filters.shift !== 'TODOS' && (
              <span>• Turno: <strong className="text-slate-950">{filters.shift}</strong></span>
            )}
            {filters.gradeLevel !== 'TODAS' && (
              <span>• Série: <strong className="text-slate-950">{filters.gradeLevel}</strong></span>
            )}
          </div>
          <div className="flex items-center gap-3">
            <span>
              Total: <strong className="text-slate-950">{totalSelectedStudents} aluno(s)</strong> em{' '}
              <strong className="text-slate-950">{selectedGroupedClasses.length} turma(s)</strong>
            </span>
            <span>• Emissão: {todayBr}</span>
          </div>
        </div>

        {/* Corpo Agrupado por Turma conforme modo de paginação */}
        {selectedGroupedClasses.length === 0 ? (
          <div className="py-12 text-center border border-dashed border-slate-300 rounded-xl text-xs font-bold text-slate-500 uppercase">
            Nenhum aluno selecionado para constar no relatório.
          </div>
        ) : paginationMode === 'by_shift' ? (
          <div>
            {selectedByShift.map(([shiftName, shiftGroups], shiftIdx) => {
              const shiftTotal = shiftGroups.reduce((acc, g) => acc + g.students.length, 0);
              return (
                <div key={shiftName} className={shiftIdx > 0 ? 'award-page-break' : ''}>
                  <div className="flex items-center justify-between border-b-2 border-slate-800 pb-1 mb-3 mt-1">
                    <h2 className="text-xs font-black uppercase tracking-widest text-slate-900">
                      Turno {shiftName}
                    </h2>
                    <span className="text-[10px] font-bold uppercase text-slate-600">
                      {shiftGroups.length} turma(s) • {shiftTotal} aluno(s)
                    </span>
                  </div>
                  {shiftGroups.map(group => renderPrintClassBlock(group, false))}
                </div>
              );
            })}
          </div>
        ) : (
          <div>
            {selectedGroupedClasses.map((group, idx) =>
              renderPrintClassBlock(group, paginationMode === 'one_per_page' && idx > 0)
            )}
          </div>
        )}

        {hasAnyTie && (
          <p className="text-[9.5px] font-semibold text-slate-500 mt-1 mb-3">
            * Alunos com a mesma pontuação no critério selecionado compartilham a colocação na turma.
          </p>
        )}

        {/* Rodapé com Assinaturas Institucionais */}
        {showFooterSignatures && selectedGroupedClasses.length > 0 && (
          <div className="award-class-block mt-10 pt-4">
            <p className="text-[10px] font-semibold text-slate-600 text-right mb-10">
              Colíder — MT, {new Date().toLocaleDateString('pt-BR', { day: 'numeric', month: 'long', year: 'numeric' })}.
            </p>
            <div className="grid grid-cols-2 gap-12 px-6 text-center">
              <div>
                <div className="border-t border-slate-900 pt-1.5">
                  <p className="text-[10px] font-black uppercase text-slate-900">
                    {userName || 'Direção Escolar'}
                  </p>
                  <p className="text-[9px] font-bold uppercase text-slate-500">
                    Direção Escolar • E.E. Cívico-Militar André Antônio Maggi
                  </p>
                </div>
              </div>
              <div>
                <div className="border-t border-slate-900 pt-1.5">
                  <p className="text-[10px] font-black uppercase text-slate-900">
                    Coordenação Pedagógica / Gestão Cívico-Militar
                  </p>
                  <p className="text-[9px] font-bold uppercase text-slate-500">
                    Responsável pela Premiação — Liga Maggi
                  </p>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Rodapé de Endereço */}
        <div className="mt-8 pt-2 border-t border-slate-300 flex flex-wrap justify-between gap-2 text-[8.5px] text-slate-500">
          <span>E.E. Cívico-Militar André Antônio Maggi • Rua Borba Gato, nº 80, Bairro Torre • Colíder-MT</span>
          <span>Relatório Gerado pelo Portal de Gestão Escolar • Liga Maggi</span>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-5 animate-in fade-in slide-in-from-bottom-4 duration-300">
      {/* ================================================================= */}
      {/* INTERFACE INTERATIVA DE SELEÇÃO E CONFIGURAÇÃO (APENAS TELA)      */}
      {/* ================================================================= */}
      <div className="space-y-5 print:hidden">
        {/* Aviso caso apenas 1 turma esteja filtrada na barra superior */}
        {(filters.className !== 'TODAS' || filters.searchQuery.trim() !== '') && totalAvailableClassesCount > 1 && (
          <div className="bg-amber-50 border border-amber-200 rounded-2xl px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 text-amber-900 text-xs font-bold">
              <AlertCircle size={18} className="text-amber-600 shrink-0" />
              <span>
                O filtro superior está restringindo o recorte
                {filters.className !== 'TODAS' ? ` para a turma ${filters.className}` : ''}
                {filters.searchQuery.trim() ? ` (busca: "${filters.searchQuery}")` : ''}. Para listar todas as turmas no relatório de premiação, limpe esse filtro.
              </span>
            </div>
            <button
              type="button"
              onClick={onResetClassFilter}
              className="px-3.5 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-[11px] font-black uppercase tracking-wider shrink-0 transition-all"
            >
              Exibir Todas as Turmas
            </button>
          </div>
        )}

        {/* Painel Superior: Seleção Rápida + Resumo + Botões de Emissão */}
        <div className="bg-white rounded-3xl border border-slate-200/80 shadow-sm p-5 space-y-5">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-slate-100 pb-4">
            <div className="flex items-start gap-3">
              <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-amber-500 to-orange-600 text-white flex items-center justify-center shadow-lg shadow-amber-500/20 shrink-0">
                <Award size={24} />
              </div>
              <div>
                <h2 className="text-base sm:text-lg font-black text-slate-900 uppercase tracking-tight">
                  Relatório de Premiação e Seleção por Turma
                </h2>
                <p className="text-xs text-slate-500 font-medium mt-0.5">
                  Selecione os melhores colocados de cada turma com 1 clique ou marque/desmarque alunos manualmente para imprimir o relatório completo.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="px-3.5 py-2 bg-indigo-50 border border-indigo-200 rounded-xl text-xs font-black text-indigo-800 flex items-center gap-1.5">
                <Users size={14} className="text-indigo-600" />
                <span>{totalSelectedStudents} aluno(s)</span>
                <span className="text-indigo-400">•</span>
                <span>{selectedGroupedClasses.length} turma(s)</span>
              </div>

              <button
                type="button"
                onClick={() => setIsPreviewOpen(true)}
                disabled={totalSelectedStudents === 0}
                className="px-3.5 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-xl text-xs font-black uppercase tracking-wider flex items-center gap-1.5 transition-all disabled:opacity-40"
              >
                <Eye size={14} /> Pré-visualizar A4
              </button>

              <button
                type="button"
                onClick={handleExportSelectedExcel}
                disabled={totalSelectedStudents === 0}
                className="px-3.5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-black uppercase tracking-wider flex items-center gap-1.5 shadow-sm transition-all disabled:opacity-40"
              >
                <Download size={14} /> Excel Seleção
              </button>

              <button
                type="button"
                onClick={handlePrintReport}
                disabled={totalSelectedStudents === 0}
                className="px-4 py-2.5 bg-gradient-to-r from-amber-500 to-orange-600 hover:from-amber-600 hover:to-orange-700 text-white rounded-xl text-xs font-black uppercase tracking-wider flex items-center gap-1.5 shadow-md shadow-amber-500/20 transition-all disabled:opacity-40"
              >
                <Printer size={14} /> Imprimir Relatório (A4 / PDF)
              </button>
            </div>
          </div>

          {/* Linha de Seleção Rápida em Massa */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[10px] font-black uppercase tracking-wider text-slate-400 mr-1 flex items-center gap-1">
                <Sparkles size={12} className="text-amber-500" /> Seleção Rápida por Turma:
              </span>

              {[1, 3, 5].map(n => {
                const isActive = selectionPreset.type === 'top' && selectionPreset.n === n;
                return (
                  <button
                    key={n}
                    type="button"
                    onClick={() => applyTopN(n)}
                    className={`px-3.5 py-2 rounded-xl text-xs font-black uppercase tracking-wider transition-all border ${
                      isActive
                        ? 'bg-amber-500 text-white border-amber-600 shadow-sm'
                        : 'bg-slate-50 hover:bg-amber-50 text-slate-700 hover:text-amber-800 border-slate-200'
                    }`}
                  >
                    Top {n} / turma
                  </button>
                );
              })}

              {/* Campo Top N personalizado */}
              <div className="inline-flex items-center gap-1.5 bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-1">
                <span className="text-[10px] font-black uppercase text-slate-500">Top</span>
                <input
                  type="number"
                  min={1}
                  max={50}
                  value={customTopN}
                  onChange={e => setCustomTopN(Math.max(1, Number(e.target.value) || 1))}
                  className="w-12 text-center bg-white border border-slate-200 rounded-lg py-1 text-xs font-black text-slate-900 outline-none focus:border-amber-500"
                />
                <button
                  type="button"
                  onClick={() => applyTopN(customTopN)}
                  className="px-2.5 py-1 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-[10px] font-black uppercase transition-colors"
                >
                  Aplicar
                </button>
              </div>

              <button
                type="button"
                onClick={applySelectAll}
                className={`px-3 py-2 rounded-xl text-[11px] font-black uppercase border transition-all ${
                  selectionPreset.type === 'all'
                    ? 'bg-indigo-600 text-white border-indigo-700'
                    : 'bg-slate-50 hover:bg-slate-100 text-slate-600 border-slate-200'
                }`}
              >
                Selecionar Todos
              </button>

              <button
                type="button"
                onClick={applyClearAll}
                className="px-3 py-2 rounded-xl text-[11px] font-black uppercase bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 flex items-center gap-1 transition-all"
              >
                <RotateCcw size={12} /> Limpar
              </button>

              {selectionPreset.type === 'custom' && (
                <span className="px-2.5 py-1 rounded-lg bg-purple-50 border border-purple-200 text-purple-700 text-[10px] font-black uppercase">
                  Seleção Manual Ativa
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs font-bold text-slate-600">
              <label className="inline-flex items-center gap-2 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={includeTies}
                  onChange={e => setIncludeTies(e.target.checked)}
                  className="rounded border-slate-300 text-amber-600 focus:ring-amber-500"
                />
                <span>Incluir alunos empatados na última colocação (ex.: empate em 3º lugar)</span>
              </label>

              <span className="text-[11px] text-slate-400">
                Critério ativo: <strong className="text-slate-700">{metricMeta.label}</strong> • Período:{' '}
                <strong className="text-slate-700">{periodLabel}</strong>
              </span>
            </div>
          </div>

          {/* Configurações do Documento Impresso */}
          <div className="bg-slate-50/90 border border-slate-200/80 rounded-2xl p-4 space-y-3.5">
            <div className="flex items-center gap-2 text-[11px] font-black uppercase tracking-wider text-slate-700">
              <FileText size={14} className="text-indigo-600" /> Personalização do Relatório Impresso (A4)
            </div>

            <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
              <div className="md:col-span-5">
                <label className="text-[10px] font-black uppercase text-slate-400 block mb-1">
                  Título do Relatório
                </label>
                <input
                  type="text"
                  value={reportTitle}
                  onChange={e => setReportTitle(e.target.value)}
                  placeholder="Ex: Relação Oficial de Alunos Premiados — Liga Maggi"
                  className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-800 outline-none focus:border-indigo-400"
                />
              </div>

              <div className="md:col-span-4">
                <label className="text-[10px] font-black uppercase text-slate-400 block mb-1">
                  Subtítulo / Observação (opcional)
                </label>
                <input
                  type="text"
                  value={reportSubtitle}
                  onChange={e => setReportSubtitle(e.target.value)}
                  placeholder="Ex: Entrega de Medalhas — 3º Bimestre"
                  className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-semibold text-slate-700 outline-none focus:border-indigo-400"
                />
              </div>

              <div className="md:col-span-3">
                <label className="text-[10px] font-black uppercase text-slate-400 block mb-1">
                  Paginação na Impressão A4
                </label>
                <select
                  value={paginationMode}
                  onChange={e => setPaginationMode(e.target.value as PaginationMode)}
                  className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-800 outline-none focus:border-indigo-400"
                >
                  <option value="compact">Compacto (várias turmas/folha)</option>
                  <option value="by_shift">Separado por Turno (Mat. / Vesp.)</option>
                  <option value="one_per_page">1 Turma por Página</option>
                </select>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-[11px] font-bold text-slate-600">
                <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={showPointsCol}
                    onChange={e => setShowPointsCol(e.target.checked)}
                    className="rounded border-slate-300 text-indigo-600"
                  />
                  Exibir Pontuação
                </label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={showCodeCol}
                    onChange={e => setShowCodeCol(e.target.checked)}
                    className="rounded border-slate-300 text-indigo-600"
                  />
                  Código SEDUC
                </label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={showBadgesCol}
                    onChange={e => setShowBadgesCol(e.target.checked)}
                    className="rounded border-slate-300 text-indigo-600"
                  />
                  Selos / Medalhas
                </label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={showSignatureCol}
                    onChange={e => setShowSignatureCol(e.target.checked)}
                    className="rounded border-slate-300 text-indigo-600"
                  />
                  Coluna Assinatura / Recebido
                </label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={showFooterSignatures}
                    onChange={e => setShowFooterSignatures(e.target.checked)}
                    className="rounded border-slate-300 text-indigo-600"
                  />
                  Assinaturas da Gestão no Rodapé
                </label>
              </div>

              {paginationMode !== 'by_shift' && (
                <div className="flex items-center gap-1.5 text-[11px] font-bold text-slate-600">
                  <span className="text-[10px] font-black uppercase text-slate-400">Ordem:</span>
                  <select
                    value={orderMode}
                    onChange={e => setOrderMode(e.target.value as OrderMode)}
                    className="px-2.5 py-1 bg-white border border-slate-200 rounded-lg text-[11px] font-bold text-slate-700 outline-none"
                  >
                    <option value="grade">Por Série (6º → 9º)</option>
                    <option value="shift">Por Turno (Matutino → Vespertino)</option>
                  </select>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Barra de Navegação/Filtro dos Cartões de Turmas */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <Search size={14} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={localSearch}
              onChange={e => setLocalSearch(e.target.value)}
              placeholder="Localizar turma ou aluno nesta lista..."
              className="w-full pl-9 pr-8 py-2 bg-white border border-slate-200 rounded-xl text-xs font-semibold outline-none focus:border-indigo-400"
            />
            {localSearch && (
              <button
                type="button"
                onClick={() => setLocalSearch('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
              >
                <X size={13} />
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-1.5 text-[11px] font-bold text-slate-600 bg-white border border-slate-200 px-3 py-1.5 rounded-xl cursor-pointer select-none">
              <input
                type="checkbox"
                checked={showOnlyWithSelection}
                onChange={e => setShowOnlyWithSelection(e.target.checked)}
                className="rounded border-slate-300 text-indigo-600"
              />
              Só turmas com selecionados
            </label>

            <button
              type="button"
              onClick={expandAllClasses}
              className="px-3 py-1.5 bg-white hover:bg-slate-100 border border-slate-200 rounded-xl text-[10px] font-black uppercase text-slate-600 transition-colors"
            >
              Expandir Todas
            </button>
            <button
              type="button"
              onClick={collapseAllClasses}
              className="px-3 py-1.5 bg-white hover:bg-slate-100 border border-slate-200 rounded-xl text-[10px] font-black uppercase text-slate-600 transition-colors"
            >
              Recolher
            </button>
          </div>
        </div>

        {/* Grid de Turmas com Checkboxes Individuais */}
        {visibleBuilderClasses.length === 0 ? (
          <div className="bg-white rounded-3xl border border-slate-200/80 p-14 text-center space-y-2">
            <Trophy size={40} className="mx-auto text-slate-300" />
            <p className="text-sm font-bold text-slate-500">
              Nenhuma turma ou aluno encontrado para os filtros aplicados.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {visibleBuilderClasses.map(group => {
              const selectedInClass = group.students.filter(s => selectedKeys.has(s.studentKey));
              const isExpanded = expandedClasses.has(group.className) || Boolean(normLocalSearch);

              // Quando recolhido, mostra selecionados + top 5 (para fácil ajuste de 4º/5º ou empates)
              const studentsToRender = isExpanded
                ? group.students.filter(s =>
                    !normLocalSearch ||
                    normalizeText(group.className).includes(normLocalSearch) ||
                    normalizeText(s.studentName).includes(normLocalSearch) ||
                    normalizeText(s.studentCode).includes(normLocalSearch)
                  )
                : group.students.filter((s, idx) => idx < 5 || selectedKeys.has(s.studentKey));

              const hiddenCount = group.students.length - studentsToRender.length;

              return (
                <div
                  key={group.className}
                  className={`bg-white rounded-3xl border shadow-sm overflow-hidden flex flex-col transition-all ${
                    selectedInClass.length > 0 ? 'border-amber-300/90' : 'border-slate-200/80'
                  }`}
                >
                  {/* Cabeçalho do Cartão da Turma */}
                  <div className="px-4 py-3.5 bg-slate-50/90 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <h3 className="font-black text-slate-900 text-sm uppercase">{group.className}</h3>
                      <span className="px-2 py-0.5 rounded-md text-[9px] font-black uppercase bg-slate-200/70 text-slate-600">
                        {group.shift}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-md text-[10px] font-black uppercase ${
                          selectedInClass.length > 0
                            ? 'bg-amber-100 text-amber-800 border border-amber-200'
                            : 'bg-slate-100 text-slate-400'
                        }`}
                      >
                        {selectedInClass.length} selecionad{selectedInClass.length === 1 ? 'o' : 'os'}
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => applyTopNForSingleClass(group, 3)}
                        className="px-2.5 py-1 bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 rounded-lg text-[10px] font-black uppercase transition-colors"
                        title="Marcar Top 3 desta turma"
                      >
                        Top 3
                      </button>
                      {selectedInClass.length > 0 && (
                        <button
                          type="button"
                          onClick={() => clearSingleClass(group)}
                          className="px-2 py-1 bg-white hover:bg-rose-50 text-slate-500 hover:text-rose-700 border border-slate-200 rounded-lg text-[10px] font-black uppercase transition-colors"
                          title="Desmarcar alunos desta turma"
                        >
                          Limpar
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Lista de Alunos da Turma */}
                  <div className="divide-y divide-slate-100 flex-1">
                    {studentsToRender.map(st => {
                      const isChecked = selectedKeys.has(st.studentKey);
                      return (
                        <div
                          key={st.studentKey}
                          onClick={() => toggleStudent(st.studentKey)}
                          className={`px-4 py-2.5 flex items-center justify-between gap-2.5 cursor-pointer transition-colors ${
                            isChecked ? 'bg-amber-50/60 hover:bg-amber-50' : 'hover:bg-slate-50'
                          }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span className={isChecked ? 'text-amber-600 shrink-0' : 'text-slate-300 shrink-0'}>
                              {isChecked ? <CheckSquare size={18} /> : <Square size={18} />}
                            </span>

                            <span
                              className={`w-7 h-7 rounded-lg flex items-center justify-center font-black text-[11px] shrink-0 ${
                                st.classPosition === 1
                                  ? 'bg-amber-100 text-amber-800'
                                  : st.classPosition === 2
                                    ? 'bg-slate-200 text-slate-700'
                                    : st.classPosition === 3
                                      ? 'bg-orange-100 text-orange-800'
                                      : 'bg-slate-100 text-slate-500'
                              }`}
                            >
                              {st.classPosition}º
                            </span>

                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="text-xs font-black text-slate-900 uppercase truncate">
                                  {st.studentName}
                                </span>
                                {st.isTied && (
                                  <span className="px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 text-[8px] font-black uppercase">
                                    Empate
                                  </span>
                                )}
                                {!st.isActive && (
                                  <span className="px-1.5 py-0.5 rounded bg-rose-100 text-rose-700 text-[8px] font-black uppercase">
                                    {st.status}
                                  </span>
                                )}
                              </div>
                              <div className="flex items-center gap-2 text-[10px] font-semibold text-slate-400">
                                <span className="font-mono">Cód: {st.studentCode}</span>
                                {st.badges.length > 0 && (
                                  <span className="hidden sm:inline-flex gap-1">
                                    {st.badges.slice(0, 2).map(b => renderBadgePill(b))}
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            <span className="text-xs font-black text-indigo-700">
                              {st.metricValue}{' '}
                              <span className="text-[9px] font-bold text-indigo-400 uppercase">
                                {metricMeta.unit}
                              </span>
                            </span>
                            <button
                              type="button"
                              onClick={e => {
                                e.stopPropagation();
                                onOpenStudentModal(st.studentKey);
                              }}
                              className="p-1.5 text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 rounded-lg transition-colors"
                              title="Ver extrato individual de pontos"
                            >
                              <Eye size={13} />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Rodapé Expansível do Cartão */}
                  {(hiddenCount > 0 || (expandedClasses.has(group.className) && group.students.length > 5)) && !normLocalSearch && (
                    <button
                      type="button"
                      onClick={() => toggleExpandClass(group.className)}
                      className="w-full py-2.5 bg-slate-50 hover:bg-slate-100 border-t border-slate-100 text-[10px] font-black uppercase tracking-wider text-indigo-600 flex items-center justify-center gap-1 transition-colors"
                    >
                      {expandedClasses.has(group.className) ? (
                        <>
                          <ChevronUp size={13} /> Recolher lista ({group.students.length} alunos)
                        </>
                      ) : (
                        <>
                          <ChevronDown size={13} /> Ver todos os alunos da turma (+{hiddenCount} ocultos)
                        </>
                      )}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* ================================================================= */}
      {/* MODAL DE PRÉ-VISUALIZAÇÃO A4 EM TELA                              */}
      {/* ================================================================= */}
      {isPreviewOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-sm overflow-y-auto p-4 sm:p-6 flex justify-center items-start print:hidden">
          <div className="bg-white rounded-3xl shadow-2xl w-full max-w-4xl overflow-hidden my-4 animate-in zoom-in-95 duration-200">
            <div className="px-6 py-4 bg-slate-900 text-white flex flex-wrap items-center justify-between gap-3 sticky top-0 z-10">
              <div className="flex items-center gap-2.5">
                <Award className="text-amber-400" size={20} />
                <div>
                  <h3 className="text-sm font-black uppercase tracking-tight">
                    Pré-visualização do Relatório Oficial (A4)
                  </h3>
                  <p className="text-[11px] text-slate-300">
                    {totalSelectedStudents} aluno(s) em {selectedGroupedClasses.length} turma(s) •{' '}
                    {paginationMode === 'compact'
                      ? 'Modo Compacto'
                      : paginationMode === 'by_shift'
                        ? 'Separado por Turno'
                        : '1 Turma por Página'}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handlePrintReport}
                  className="px-4 py-2 bg-amber-500 hover:bg-amber-400 text-slate-950 rounded-xl text-xs font-black uppercase tracking-wider flex items-center gap-1.5 transition-colors"
                >
                  <Printer size={14} /> Imprimir / Salvar PDF
                </button>
                <button
                  type="button"
                  onClick={() => setIsPreviewOpen(false)}
                  className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-white transition-colors"
                  title="Fechar pré-visualização"
                >
                  <X size={18} />
                </button>
              </div>
            </div>

            <div className="p-6 sm:p-10 bg-slate-100 max-h-[80vh] overflow-y-auto custom-scrollbar">
              <div className="bg-white shadow-lg border border-slate-200 p-6 sm:p-10 mx-auto max-w-[210mm]">
                {renderOfficialDocument()}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* ÁREA EXCLUSIVA DE IMPRESSÃO A4                                    */}
      {/* ================================================================= */}
      <div className="hidden print:block">{renderOfficialDocument()}</div>

      {/* Estilos dedicados de impressão (sobrescreve regras globais de 8px do index.html apenas neste relatório) */}
      <style>{`
        @media print {
          @page {
            size: A4 portrait;
            margin: 10mm 12mm;
          }
          .award-print-root {
            color: #0f172a !important;
            background: #ffffff !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
          .award-print-root table {
            width: 100% !important;
            border-collapse: collapse !important;
            margin-top: 0 !important;
          }
          .award-print-root th {
            font-size: 9.5px !important;
            padding: 5px 8px !important;
            border: 1px solid #94a3b8 !important;
            background-color: #f1f5f9 !important;
            color: #0f172a !important;
            font-weight: 800 !important;
            text-transform: uppercase !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
          .award-print-root td {
            font-size: 10.5px !important;
            padding: 5px 8px !important;
            border: 1px solid #cbd5e1 !important;
            color: #0f172a !important;
            line-height: 1.3 !important;
          }
          #root .award-print-root .award-class-header {
            background-color: #f1f5f9 !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
          .award-class-block {
            break-inside: avoid !important;
            page-break-inside: avoid !important;
          }
          .award-page-break {
            break-before: page !important;
            page-break-before: always !important;
          }
        }
      `}</style>
    </div>
  );
};

export default GamificationAwardReport;
