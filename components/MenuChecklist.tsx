
import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  ClipboardCheck,
  Calendar,
  Clock,
  Printer,
  Loader2,
  CheckCircle2,
  Plus,
  History,
  ArrowLeft,
  Search,
  Trash2,
  FileText,
  Lock,
  ShieldCheck,
  Save,
  Edit,
  Eye,
  X
} from 'lucide-react';
import { OFFICIAL_MENUS } from '../constants/menus';
import { supabase } from '../supabaseClient';
import {
  getMenuWeekForDate,
  detectMenuWeekFromDish,
  mergeMenuIngredients
} from '../utils/menuWeek';

interface StaffMember {
  id: string;
  name: string;
  role: string;
  job_function: string;
  status: string;
}

interface MealRecord {
  id?: string;
  responsible: string;
  shift: string;
  dishName: string;
  mealsServed: string;
  repeats: string;
  wasteResto: string;
  sobraLimpa: string;
  observations: string;
  ingredients: { name: string; quantity: string; checked: boolean }[];
}

interface SavedMealRecord {
  id: string;
  date: string;
  shift: string;
  entrada: MealRecord;
  principal: MealRecord;
  timestamp: number;
}

const INITIAL_MEAL: MealRecord = {
  responsible: '',
  shift: 'MATUTINO',
  dishName: '',
  mealsServed: '',
  repeats: '',
  wasteResto: '',
  sobraLimpa: '',
  observations: '',
  ingredients: []
};

const ENTRADA_KEYWORDS = [
  'ABACAXI', 'BANANA', 'MAMÃO', 'MELÃO', 'MELANCIA', 'LARANJA', 'PONCÃ', 'MAÇÃ',
  'PÃO', 'BOLO', 'LEITE', 'BEBIDA LÁCTEA', 'QUEIJO', 'REQUEIJÃO', 'CAFÉ',
  'BOLACHA', 'BISCOITO', 'IOGURTE', 'MANTEIGA', 'FRUTA', 'SUCO', 'MARACUJÁ', 'ACEROLA',
  'AÇÚCAR', 'CHÁ', 'ACHOCOLATADO', 'AVEIA', 'MEL'
];

const normalizeText = (text?: string) =>
  (text || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();

const formatRecordDate = (dateStr?: string) => {
  if (!dateStr) return '';
  const dateOnly = dateStr.split('T')[0];
  const dateObj = new Date(dateOnly + 'T12:00:00');
  return isNaN(dateObj.getTime()) ? dateStr : dateObj.toLocaleDateString('pt-BR');
};

const MenuChecklist: React.FC = () => {
  const [viewMode, setViewMode] = useState<'form' | 'history'>('form');
  const [currentRecordId, setCurrentRecordId] = useState<string | null>(null);
  const [isLocked, setIsLocked] = useState(false); // NOVO: Bloqueia edição de históricos
  const [history, setHistory] = useState<SavedMealRecord[]>(() => {
    try {
      const saved = localStorage.getItem('merenda_meal_records_v1');
      return saved ? JSON.parse(saved) : [];
    } catch (e) {
      console.error("Erro ao carregar histórico diário", e);
      return [];
    }
  });

  const [historySearchTerm, setHistorySearchTerm] = useState('');
  const [historyDateFilter, setHistoryDateFilter] = useState('');

  const hasActiveHistoryFilter = Boolean(historySearchTerm.trim() || historyDateFilter);

  const sortedHistory = useMemo(() => {
    let list = [...history];

    if (historyDateFilter) {
      list = list.filter(r => (r.date || '').split('T')[0] === historyDateFilter);
    }

    if (historySearchTerm.trim()) {
      const tokens = normalizeText(historySearchTerm).split(/\s+/).filter(Boolean);
      list = list.filter(r => {
        const formattedDate = formatRecordDate(r.date);
        const shortYearDate = formattedDate.replace(/\/(\d{2})(\d{2})$/, '/$2');
        const detectedWeek = detectMenuWeekFromDish(r.principal?.dishName);
        const searchableText = normalizeText([
          r.date,
          formattedDate,
          shortYearDate,
          formattedDate.replace(/\//g, '-'),
          r.shift,
          detectedWeek ? `${detectedWeek}a semana ${detectedWeek}º semana sem ${detectedWeek}` : '',
          r.principal?.dishName,
          r.entrada?.dishName
        ].filter(Boolean).join(' '));

        return tokens.every(token => searchableText.includes(token));
      });
    }

    return list.sort((a, b) => {
      // 1. Data em ordem decrescente (dia mais recente primeiro)
      const dateCompare = (b.date || '').localeCompare(a.date || '');
      if (dateCompare !== 0) return dateCompare;

      // 2. Turno (Matutino antes de Vespertino no mesmo dia)
      const shiftOrder: Record<string, number> = { 'MATUTINO': 1, 'VESPERTINO': 2, 'INTEGRAL': 3, 'NOTURNO': 4 };
      const orderA = shiftOrder[(a.shift || '').toUpperCase()] || 99;
      const orderB = shiftOrder[(b.shift || '').toUpperCase()] || 99;
      if (orderA !== orderB) return orderA - orderB;

      // 3. Timestamp de criação decrescente
      return (b.timestamp || 0) - (a.timestamp || 0);
    });
  }, [history, historySearchTerm, historyDateFilter]);

  const [nutricaoStaff, setNutricaoStaff] = useState<StaffMember[]>([]);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    const fetchStaff = async () => {
      try {
        const { data: staffData, error } = await supabase
          .from('staff')
          .select('*')
          .or('role.eq.AEE_NUTRICAO,job_function.ilike.%NUTRI%');
         
        if (error) throw error;
        if (staffData) setNutricaoStaff(staffData);
      } catch (err) {
        console.error("Erro ao buscar funcionários:", err);
      }
    };
    fetchStaff();
  }, []);

  useEffect(() => {
    const fetchRecords = async () => {
      try {
        const { data, error } = await supabase
          .from('merenda_meal_records')
          .select('*')
          .order('timestamp', { ascending: false });

        if (!error && data) {
          const loadedHistory = data.map((row: any) => ({
            id: row.id,
            date: row.date,
            shift: row.shift,
            entrada: typeof row.entrada === 'string' ? JSON.parse(row.entrada) : row.entrada,
            principal: typeof row.principal === 'string' ? JSON.parse(row.principal) : row.principal,
            timestamp: row.timestamp
          }));
          
          // Sync: Tenta subir registros locais que não estão na nuvem
          const localSaved = localStorage.getItem('merenda_meal_records_v1');
          if (localSaved) {
            const parsedLocal: SavedMealRecord[] = JSON.parse(localSaved);
            const cloudIds = new Set(loadedHistory.map(r => r.id));
            const missingLocally = parsedLocal.filter(r => !cloudIds.has(r.id));

            // Upload missing local records to Supabase
            if (missingLocally.length > 0) {
              await supabase.from('merenda_meal_records').upsert(missingLocally.map(r => ({
                id: r.id,
                date: r.date,
                shift: r.shift,
                entrada: r.entrada,
                principal: r.principal,
                timestamp: r.timestamp
              })));
              
              // Recarrega tudo para garantir que temos a lista completa e atualizada
              const { data: refreshedData } = await supabase
                .from('merenda_meal_records')
                .select('*')
                .order('timestamp', { ascending: false });
              
              if (refreshedData) {
                const syncedHistory = refreshedData.map((row: any) => ({
                  id: row.id,
                  date: row.date,
                  shift: row.shift,
                  entrada: typeof row.entrada === 'string' ? JSON.parse(row.entrada) : row.entrada,
                  principal: typeof row.principal === 'string' ? JSON.parse(row.principal) : row.principal,
                  timestamp: row.timestamp
                }));
                setHistory(syncedHistory);
                try {
                  localStorage.setItem('merenda_meal_records_v1', JSON.stringify(syncedHistory));
                } catch {}
                return;
              }
            }
          }
          
          setHistory(loadedHistory);
          try {
            localStorage.setItem('merenda_meal_records_v1', JSON.stringify(loadedHistory));
          } catch {}
        }
      } catch (e) {
        console.error("Erro ao buscar histórico do Supabase:", e);
      }
    };
    fetchRecords();
  }, []);

  const getLocalDateString = () => {
    let today = new Date();
    const offset = today.getTimezoneOffset();
    today = new Date(today.getTime() - (offset*60*1000));
    return today.toISOString().split('T')[0];
  };

  const getDayName = (dateStr: string) => {
    const dateObj = new Date(dateStr + 'T12:00:00');
    const days = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];
    return days[dateObj.getDay()];
  };

  const [serviceDate, setServiceDate] = useState(getLocalDateString);
  const [selectedWeek, setSelectedWeek] = useState<number>(() => getMenuWeekForDate(getLocalDateString()));
  const [selectedDay, setSelectedDay] = useState<string>(() => {
    const d = getDayName(getLocalDateString());
    return d === 'Sábado' || d === 'Domingo' ? 'Segunda' : d;
  });
  const [selectedShift, setSelectedShift] = useState<string>('MATUTINO');

  // Sync selectedDay (and selectedWeek for new records) when serviceDate changes
  useEffect(() => {
    const dayName = getDayName(serviceDate);
    if (dayName !== 'Sábado' && dayName !== 'Domingo') {
      setSelectedDay(dayName);
    }
    if (!currentRecordId && !isLocked) {
      setSelectedWeek(getMenuWeekForDate(serviceDate));
    }
  }, [serviceDate]);
  const [isGenerating, setIsGenerating] = useState(false);
  const [showSuccess, setShowSuccess] = useState(false);

  const printRef = useRef<HTMLDivElement>(null);

  const [entrada, setEntrada] = useState<MealRecord>({ ...INITIAL_MEAL });
  const [principal, setPrincipal] = useState<MealRecord>({ ...INITIAL_MEAL });

  const applyMenuTemplate = (week: number, day: string, preserveCommonQuantities: boolean) => {
    const weekMenu = OFFICIAL_MENUS.find(m => m.week === week);
    const dayMenu = weekMenu?.days.find(d => d.day === day);

    if (!dayMenu) return;

    let entradaIngs: string[] = [];
    let principalIngs: string[] = [];
    let entradaDishName = '';

    if (dayMenu.entradaIngredients && dayMenu.entradaIngredients.length > 0) {
      // New explicit format
      entradaIngs = dayMenu.entradaIngredients;
      principalIngs = dayMenu.ingredients;
      entradaDishName = dayMenu.entradaDish || (entradaIngs.length > 0 ? entradaIngs.join(' + ') : '');
    } else {
      // Legacy/Fallback automatic filtering
      const allIngredients = dayMenu.ingredients;
      entradaIngs = allIngredients.filter(ing =>
        ENTRADA_KEYWORDS.some(key => ing.toUpperCase().includes(key))
      );
      principalIngs = allIngredients.filter(ing =>
        !ENTRADA_KEYWORDS.some(key => ing.toUpperCase().includes(key))
      );
      entradaDishName = entradaIngs.join(' + ') || (entradaIngs.length > 0 ? 'Lanche / Complemento' : '');
    }

    setEntrada(prev => ({
      ...prev,
      shift: selectedShift,
      dishName: entradaDishName,
      ingredients: preserveCommonQuantities
        ? mergeMenuIngredients(entradaIngs, prev.ingredients)
        : entradaIngs.map(ing => ({ name: ing, quantity: '', checked: false }))
    }));

    setPrincipal(prev => ({
      ...prev,
      shift: selectedShift,
      dishName: dayMenu.dish,
      ingredients: preserveCommonQuantities
        ? mergeMenuIngredients(principalIngs, prev.ingredients)
        : principalIngs.map(ing => ({ name: ing, quantity: '', checked: false }))
    }));
  };

  const handleSelectWeek = (week: number) => {
    setSelectedWeek(week);
    if (currentRecordId && !isLocked) {
      applyMenuTemplate(week, selectedDay, true);
    }
  };

  const handleSelectDay = (day: string) => {
    setSelectedDay(day);
    if (currentRecordId && !isLocked) {
      applyMenuTemplate(selectedWeek, day, true);
    }
  };

  useEffect(() => {
    if (viewMode === 'form' && !isLocked && !currentRecordId) {
      applyMenuTemplate(selectedWeek, selectedDay, false);
    }
  }, [selectedWeek, selectedDay, viewMode, selectedShift, isLocked, currentRecordId]);

  const saveToHistory = async () => {
    // Validação mínima
    if (!serviceDate || !selectedShift) {
      throw new Error("Data e turno são obrigatórios.");
    }

    // Usar ID determinístico baseado em data e turno garante que turnos diferentes não se sobrescrevam
    // caso o usuário altere o turno sem clicar em "Novo Registro".
    const recordId = `meal-${serviceDate}-${selectedShift.replace(/\s+/g, '_')}`;
    const newRecord: SavedMealRecord = {
      id: recordId,
      date: serviceDate,
      shift: selectedShift,
      entrada: { ...entrada, shift: selectedShift },
      principal: { ...principal, shift: selectedShift },
      timestamp: Date.now()
    };
    
    // Salva na Nuvem (Supabase) - Tentar primeiro antes de atualizar local para garantir consistência
    const { error: supabaseError } = await supabase.from('merenda_meal_records').upsert({
      id: newRecord.id,
      date: newRecord.date,
      shift: newRecord.shift,
      entrada: newRecord.entrada,
      principal: newRecord.principal,
      timestamp: newRecord.timestamp
    });

    if (supabaseError) {
      throw supabaseError;
    }

    // Se salvou no banco, atualiza local
    let updatedHistory = history.filter(r => r.id !== recordId);
    updatedHistory = [newRecord, ...updatedHistory];
    
    setHistory(updatedHistory);
    localStorage.setItem('merenda_meal_records_v1', JSON.stringify(updatedHistory));
    setCurrentRecordId(recordId);
  };

  const advanceToNextTurn = (): string => {
    if (selectedShift === 'MATUTINO') {
      setSelectedShift('VESPERTINO');
      return serviceDate;
    } else {
      setSelectedShift('MATUTINO');
      // Incrementa a data
      const current = new Date(serviceDate + 'T12:00:00');
      current.setDate(current.getDate() + 1);
      
      // Pula final de semana se necessário
      if (current.getDay() === 6) current.setDate(current.getDate() + 2); // Sábado -> Segunda
      else if (current.getDay() === 0) current.setDate(current.getDate() + 1); // Domingo -> Segunda

      const nextDateStr = current.toISOString().split('T')[0];
      setServiceDate(nextDateStr);
      return nextDateStr;
    }
    // Nota: startNewRecord será chamado após isso no handleManualSave
  };

  const deleteFromHistory = async (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (window.confirm("ATENÇÃO: Deseja excluir permanentemente este registro oficial? Esta ação será auditada.")) {
      const updated = history.filter(r => r.id !== id);
      setHistory(updated);
      localStorage.setItem('merenda_meal_records_v1', JSON.stringify(updated));

      // Deleta da Nuvem (Supabase)
      try {
        await supabase.from('merenda_meal_records').delete().eq('id', id);
      } catch (err) {
        console.error("Falha ao remover do banco:", err);
      }
    }
  };

  const loadFromHistory = (record: SavedMealRecord, isEdit: boolean = false) => {
    setCurrentRecordId(record.id);
    setServiceDate(record.date);
    setSelectedShift(record.shift || 'MATUTINO');
    const detectedWeek = detectMenuWeekFromDish(record.principal?.dishName) ?? getMenuWeekForDate(record.date);
    setSelectedWeek(detectedWeek);
    const dayName = getDayName(record.date);
    if (dayName !== 'Sábado' && dayName !== 'Domingo') {
      setSelectedDay(dayName);
    }
    setEntrada(record.entrada);
    setPrincipal(record.principal);
    setIsLocked(!isEdit); // Se isEdit for true, abre no modo de edição; se false, abre no modo somente leitura (blindado)
    setViewMode('form');
  };

  const startNewRecord = (targetDate?: string) => {
    const effectiveDate = typeof targetDate === 'string' && targetDate ? targetDate : serviceDate;
    setCurrentRecordId(null);
    setIsLocked(false);
    setSelectedWeek(getMenuWeekForDate(effectiveDate));
    const dayName = getDayName(effectiveDate);
    if (dayName !== 'Sábado' && dayName !== 'Domingo') {
      setSelectedDay(dayName);
    }
    setEntrada({ ...INITIAL_MEAL });
    setPrincipal({ ...INITIAL_MEAL });
    setViewMode('form');
  };

  const updateMealField = (setter: React.Dispatch<React.SetStateAction<MealRecord>>, field: keyof MealRecord, value: any) => {
    if (isLocked) return;
    setter(prev => ({ ...prev, [field]: value }));
  };

  const updateIngredientQty = (setter: React.Dispatch<React.SetStateAction<MealRecord>>, index: number, qty: string) => {
    if (isLocked) return;
    setter(prev => {
      const newIngs = [...prev.ingredients];
      newIngs[index].quantity = qty;
      return { ...prev, ingredients: newIngs };
    });
  };

  const addIngredient = (setter: React.Dispatch<React.SetStateAction<MealRecord>>) => {
    if (isLocked) return;
    setter(prev => ({
      ...prev,
      ingredients: [...prev.ingredients, { name: '', quantity: '', checked: false }]
    }));
  };

  const handleGeneratePDF = async (recordToPrint?: SavedMealRecord) => {
    // Se passarem um record, carregamos ele temporariamente para impressão se necessário, 
    // mas aqui o componente já está exibindo o estado correto (seja locked ou editando).
    setIsGenerating(true);
    const element = printRef.current;
    if (!element) return;

    try {
      const fileNameDate = recordToPrint ? recordToPrint.date : serviceDate;
      const fileNameShift = recordToPrint ? recordToPrint.shift : selectedShift;

      const opt = {
        margin: [5, 5, 5, 5],
        filename: `Registro_Alimentacao_${fileNameDate}_${fileNameShift.replace(/[^a-z0-9]/gi, '_')}.pdf`,
        image: { type: 'jpeg', quality: 0.98 },
        html2canvas: { scale: 3, useCORS: true, letterRendering: true },
        jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait' }
      };

      // @ts-ignore
      await window.html2pdf().set(opt).from(element).save();

      setShowSuccess(true);
      setTimeout(() => setShowSuccess(false), 3000);
    } catch (error) {
      console.error("Erro ao gerar PDF:", error);
      alert("Erro ao gerar o PDF.");
    } finally {
      setIsGenerating(false);
    }
  };

  const handleManualSave = async () => {
    setIsSaving(true);
    try {
      await saveToHistory();
      setShowSuccess(true);
      
      // Avança para o próximo turno/dia após um breve delay para o usuário ver o feedback de sucesso
      setTimeout(() => {
        const nextDate = advanceToNextTurn();
        startNewRecord(nextDate);
        setShowSuccess(false);
      }, 1500);
      
    } catch (error: any) {
      console.error("Erro ao salvar:", error);
      alert(`Erro ao salvar no banco de dados: ${error.message || "Tente novamente."}`);
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-500 pb-20">

      {/* PAINEL DE CONTROLE - APENAS NA TELA */}
      <div className="bg-white p-8 rounded-[2.5rem] border border-gray-100 shadow-sm space-y-6 no-print">
        <div className="flex flex-col lg:flex-row justify-between items-start lg:items-center gap-6">
          <div className="flex items-center gap-4">
            <div className="p-4 bg-emerald-600 text-white rounded-3xl shadow-lg">
              <ClipboardCheck size={32} />
            </div>
            <div>
              <h2 className="text-2xl font-black text-gray-900 uppercase tracking-tight">Registro de Alimentação</h2>
              <p className="text-gray-500 font-bold text-xs uppercase tracking-widest">Documento Oficial PNAE | SEDUC-MT</p>
            </div>
          </div>

          <div className="flex flex-wrap gap-3">
            {viewMode === 'form' ? (
              <>
                <button
                  onClick={() => setViewMode('history')}
                  className="px-6 py-2 rounded-2xl text-[10px] font-black uppercase flex items-center gap-2 bg-gray-100 text-gray-600 hover:bg-gray-200 transition-all"
                >
                  <History size={16} /> Histórico
                </button>

                {!isLocked ? (
                  <>
                    <div className="bg-gray-50 p-2 rounded-2xl border border-gray-100 flex gap-1">
                      {[1, 2, 3, 4, 5].map(w => (
                        <button key={w} onClick={() => handleSelectWeek(w)} className={`px-4 py-2 rounded-xl text-[10px] font-black uppercase transition-all ${selectedWeek === w ? 'bg-emerald-600 text-white' : 'text-gray-400 hover:text-emerald-600'}`}>Sem {w}</button>
                      ))}
                    </div>
                    <select value={selectedDay} onChange={(e) => handleSelectDay(e.target.value)} className="bg-gray-50 border border-gray-100 rounded-2xl px-4 py-2 text-xs font-black uppercase outline-none focus:border-emerald-500">
                      {['Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta'].map(d => <option key={d}>{d}</option>)}
                    </select>
                    <select
                      value={selectedShift}
                      onChange={(e) => setSelectedShift(e.target.value)}
                      className="bg-gray-50 border border-gray-100 rounded-2xl px-4 py-2 text-xs font-black uppercase outline-none focus:border-emerald-500"
                    >
                      <option value="MATUTINO">Matutino</option>
                      <option value="VESPERTINO">Vespertino</option>
                    </select>
                  </>
                ) : (
                  <div className="flex items-center gap-2 px-6 py-2 bg-emerald-50 text-emerald-700 rounded-2xl border border-emerald-100">
                    <Lock size={14} />
                    <span className="text-[10px] font-black uppercase">Modo de Leitura Blindado</span>
                  </div>
                )}

                <input type="date" value={serviceDate} onChange={(e) => setServiceDate(e.target.value)} disabled={isLocked} className="bg-gray-50 border border-gray-100 rounded-2xl px-4 py-2 text-xs font-black outline-none focus:border-emerald-500 disabled:opacity-50" />

                {!isLocked ? (
                  <button onClick={handleManualSave} disabled={isSaving} className={`px-6 py-2 rounded-2xl text-[10px] font-black uppercase flex items-center gap-2 transition-all shadow-lg ${showSuccess ? 'bg-emerald-100 text-emerald-700' : 'bg-emerald-600 text-white hover:bg-emerald-700'}`}>
                    {isSaving ? <Loader2 size={16} className="animate-spin" /> : showSuccess ? <CheckCircle2 size={16} /> : <Save size={16} />}
                    {isSaving ? "Salvando..." : showSuccess ? "Salvo com Sucesso!" : "Salvar Registro"}
                  </button>
                ) : (
                  <button onClick={() => handleGeneratePDF()} disabled={isGenerating} className="px-6 py-2 rounded-2xl text-[10px] font-black uppercase flex items-center gap-2 transition-all shadow-lg bg-emerald-900 text-white hover:bg-black">
                    {isGenerating ? <Loader2 size={16} className="animate-spin" /> : <Printer size={16} />}
                    {isGenerating ? "Gerando..." : "Reimprimir Documento"}
                  </button>
                )}

                {isLocked && (
                  <>
                    <button onClick={() => setIsLocked(false)} className="px-6 py-2 bg-yellow-500 text-white rounded-2xl text-[10px] font-black uppercase hover:bg-yellow-600 transition-all shadow-lg">
                      Editar Registro
                    </button>
                    <button onClick={() => startNewRecord()} className="px-6 py-2 bg-emerald-600 text-white rounded-2xl text-[10px] font-black uppercase hover:bg-emerald-700 transition-all shadow-lg">
                      Novo Registro
                    </button>
                  </>
                )}
              </>
            ) : (
              <button
                onClick={() => setViewMode('form')}
                className="px-6 py-2 rounded-2xl text-[10px] font-black uppercase flex items-center gap-2 bg-emerald-600 text-white shadow-lg"
              >
                <ArrowLeft size={16} /> Voltar ao Registro
              </button>
            )}
          </div>
        </div>
      </div>

      {viewMode === 'form' ? (
        <div ref={printRef} className="max-w-[210mm] mx-auto bg-white p-6 pdf-document border border-gray-200 relative">

          {/* SELO DE INTEGRIDADE NO PDF */}
          <div className="hidden pdf-show absolute top-2 right-6 opacity-40">
            <div className="flex flex-col items-center border border-black p-1 rounded">
              <ShieldCheck size={16} />
              <span className="text-[6px] font-bold uppercase">Autenticado SEDUC</span>
            </div>
          </div>

          <div className="border-2 border-black p-4 mb-4 flex justify-between items-center bg-gray-50">
            <div className="flex-1">
              <h1 className="text-sm font-black uppercase leading-tight text-center">Registro Diário da Alimentação</h1>
            </div>
            <div className="text-right flex-1 border-l-2 border-black pl-4">
              <h3 className="text-xs font-black uppercase leading-tight">Registro Diário da Alimentação</h3>
              <p className="text-[9px] font-bold uppercase mt-1">Data: {new Date(serviceDate + 'T12:00:00').toLocaleDateString('pt-BR')}</p>
              <p className="text-[9px] font-bold uppercase">Turno: {selectedShift}</p>
            </div>
          </div>

          {[
            { title: '1. LANCHE DE ENTRADA / COMPLEMENTAR', state: entrada, setter: setEntrada },
            { title: '2. REFEIÇÃO PRINCIPAL', state: principal, setter: setPrincipal }
          ].map((section, idx) => (
            <div key={idx} className="mb-4 border-2 border-black overflow-hidden page-break-avoid">
              <div className="bg-black text-white px-3 py-1 font-black text-[10px] uppercase tracking-widest flex justify-between">
                <span>{section.title}</span>
              </div>

              <div className="p-3 space-y-3">
                <div className="grid grid-cols-2 gap-4">
                  <div className="border-b border-black">
                    <p className="text-[8px] font-black uppercase text-gray-500">Merendeira(o) Responsável</p>
                    <div className="relative">
                      <select 
                        value={section.state.responsible} 
                        onChange={(e) => updateMealField(section.setter, 'responsible', e.target.value)} 
                        disabled={isLocked} 
                        className="w-full bg-transparent text-[11px] font-bold uppercase outline-none py-1 no-print appearance-none"
                      >
                        <option value="">Selecione...</option>
                        {nutricaoStaff.map(s => <option key={s.id} value={s.name}>{s.name}</option>)}
                      </select>
                      <div className="hidden pdf-show text-[11px] font-bold h-6 uppercase">{section.state.responsible || '________________________'}</div>
                    </div>
                  </div>
                  <div className="border-b border-black">
                    <p className="text-[8px] font-black uppercase text-gray-500">Cardápio do Dia</p>
                    <input type="text" value={section.state.dishName} onChange={(e) => updateMealField(section.setter, 'dishName', e.target.value)} disabled={isLocked} placeholder="Descrição..." className="w-full bg-transparent text-[11px] font-bold uppercase outline-none py-1 no-print" />
                    <div className="hidden pdf-show text-[11px] font-bold h-6 uppercase">{section.state.dishName || '________________________'}</div>
                  </div>
                </div>

                <div className="space-y-1">
                  <div className="flex justify-between items-center no-print">
                    <p className="text-[8px] font-black uppercase text-gray-500">Alimentos Utilizados</p>
                    {!isLocked && <button onClick={() => addIngredient(section.setter)} className="text-[8px] font-black uppercase text-emerald-600 hover:underline">+ Item</button>}
                  </div>
                  <div className="border border-black">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="bg-gray-100 border-b border-black">
                          <th className="px-3 py-1 text-[8px] font-black uppercase">Descrição do Alimento</th>
                          <th className="px-3 py-1 text-[8px] font-black uppercase w-28 text-right">Qtd Consumida</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-black">
                        {section.state.ingredients.map((ing, iIdx) => (
                          <tr key={iIdx} className={`${ing.quantity ? 'qty-filled' : 'qty-empty'} transition-all`}>
                            <td className="px-3 py-1 text-[10px] font-bold uppercase group relative">
                              <input 
                                value={ing.name} 
                                onChange={(e) => {
                                  const n = [...section.state.ingredients]; n[iIdx].name = e.target.value.toUpperCase();
                                  updateMealField(section.setter, 'ingredients', n);
                                }} 
                                disabled={isLocked} 
                                className="w-full bg-transparent outline-none no-print border-none focus:ring-0" 
                              />
                               <span className="hidden pdf-show">{ing.name}</span>
                            </td>
                            <td className="px-3 py-1 relative">
                              <div className="flex flex-col items-end">
                                <input 
                                  id={`qty-${idx}-${iIdx}`}
                                  value={ing.quantity} 
                                  onChange={(e) => updateIngredientQty(section.setter, iIdx, e.target.value)} 
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') {
                                      e.preventDefault();
                                      const nextId = `qty-${idx}-${iIdx + 1}`;
                                      const nextEl = document.getElementById(nextId);
                                      if (nextEl) {
                                        nextEl.focus();
                                      } else if (idx === 0) {
                                        // End of snack list -> jump to first of main list
                                        const firstMain = document.getElementById(`qty-1-0`);
                                        if (firstMain) firstMain.focus();
                                      }
                                    }
                                  }}
                                  disabled={isLocked} 
                                  placeholder="0" 
                                  className="w-full bg-transparent text-right outline-none text-[10px] font-black no-print qty-input transition-all rounded px-1" 
                                />
                                <span className="hidden pdf-show font-black text-[10px]">{ing.quantity || '____'}</span>
                                
                                {/* Sugestões de Unidade (Floating small tags) */}
                                {!isLocked && !ing.quantity.includes(' ') && ing.quantity.length > 0 && (
                                  <div className="flex gap-1 mt-1 no-print">
                                    {['KG', 'L', 'UN', 'MAÇO'].map(unit => (
                                      <button 
                                        key={unit}
                                        onClick={() => updateIngredientQty(section.setter, iIdx, `${ing.quantity} ${unit}`)}
                                        className="text-[7px] font-black bg-emerald-50 text-emerald-600 px-1 rounded hover:bg-emerald-600 hover:text-white border border-emerald-100 transition-colors"
                                      >
                                        +{unit}
                                      </button>
                                    ))}
                                  </div>
                                )}
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                <div className="grid grid-cols-4 gap-0 border border-black divide-x divide-black bg-gray-50">
                  <div className="p-1.5 text-center">
                    <p className="text-[7px] font-black uppercase leading-none mb-1">Refeições Servidas</p>
                    <input type="number" value={section.state.mealsServed} onChange={(e) => updateMealField(section.setter, 'mealsServed', e.target.value)} disabled={isLocked} className="w-full bg-transparent text-center font-black text-[11px] outline-none no-print" />
                    <span className="hidden pdf-show font-black text-[11px]">{section.state.mealsServed || '0'}</span>
                  </div>
                  <div className="p-1.5 text-center">
                    <p className="text-[7px] font-black uppercase leading-none mb-1">Repetições</p>
                    <input type="number" value={section.state.repeats} onChange={(e) => updateMealField(section.setter, 'repeats', e.target.value)} disabled={isLocked} className="w-full bg-transparent text-center font-black text-[11px] outline-none no-print" />
                    <span className="hidden pdf-show font-black text-[11px]">{section.state.repeats || '0'}</span>
                  </div>
                  <div className="p-1.5 text-center">
                    <p className="text-[7px] font-black uppercase leading-none mb-1">Peso Resto (KG)</p>
                    <input type="text" value={section.state.wasteResto} onChange={(e) => updateMealField(section.setter, 'wasteResto', e.target.value)} disabled={isLocked} className="w-full bg-transparent text-center font-black text-[11px] outline-none no-print" />
                    <span className="hidden pdf-show font-black text-[11px]">{section.state.wasteResto || '0.0'}</span>
                  </div>
                  <div className="p-1.5 text-center">
                    <p className="text-[7px] font-black uppercase leading-none mb-1">Sobra Limpa (KG)</p>
                    <input type="text" value={section.state.sobraLimpa} onChange={(e) => updateMealField(section.setter, 'sobraLimpa', e.target.value)} disabled={isLocked} className="w-full bg-transparent text-center font-black text-[11px] outline-none no-print" />
                    <span className="hidden pdf-show font-black text-[11px]">{section.state.sobraLimpa || '0.0'}</span>
                  </div>
                </div>
              </div>
            </div>
          ))}

          <div className="mt-8 grid grid-cols-2 gap-12 px-6 no-print">
            <div className="text-center">
              <div className="border-t-2 border-black pt-1">
                <p className="text-[9px] font-black uppercase">Responsável pela Merenda</p>
              </div>
            </div>
            <div className="text-center">
              <div className="border-t-2 border-black pt-1">
                <p className="text-[9px] font-black uppercase">Direção / CDCE</p>
              </div>
            </div>
          </div>
        </div>
      ) : (
        <div className="space-y-6">
          <div className="bg-white p-6 rounded-[2rem] border border-gray-100 shadow-sm">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 mb-8">
              <div>
                <h3 className="text-lg font-black uppercase tracking-tight flex items-center gap-2">
                  <History className="text-emerald-600" /> Histórico de Registros Auditados
                </h3>
                {hasActiveHistoryFilter && (
                  <p className="text-[11px] font-bold text-emerald-700 mt-1">
                    {sortedHistory.length === 1
                      ? '1 registro encontrado'
                      : `${sortedHistory.length} registros encontrados`}
                    {' '}de {history.length}
                  </p>
                )}
              </div>

              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
                <div className="relative flex-1 sm:w-72 md:w-80">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" size={16} />
                  <input
                    type="text"
                    placeholder="Buscar por cardápio, data ou turno..."
                    value={historySearchTerm}
                    onChange={(e) => setHistorySearchTerm(e.target.value)}
                    className="w-full pl-10 pr-9 py-2.5 bg-gray-50 border border-gray-100 rounded-xl text-sm outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 transition-all"
                  />
                  {historySearchTerm && (
                    <button
                      type="button"
                      onClick={() => setHistorySearchTerm('')}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-gray-400 hover:text-gray-600 rounded-lg"
                      title="Limpar texto da busca"
                    >
                      <X size={14} />
                    </button>
                  )}
                </div>

                <div className="relative flex items-center">
                  <Calendar className="absolute left-3 text-emerald-600 pointer-events-none" size={15} />
                  <input
                    type="date"
                    value={historyDateFilter}
                    onChange={(e) => setHistoryDateFilter(e.target.value)}
                    aria-label="Filtrar por data"
                    title="Filtrar por data"
                    className="w-full sm:w-auto pl-9 pr-3 py-2.5 bg-gray-50 border border-gray-100 rounded-xl text-xs font-bold text-gray-700 outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 transition-all"
                  />
                </div>

                {hasActiveHistoryFilter && (
                  <button
                    type="button"
                    onClick={() => {
                      setHistorySearchTerm('');
                      setHistoryDateFilter('');
                    }}
                    className="px-3.5 py-2.5 bg-gray-100 hover:bg-gray-200 text-gray-600 rounded-xl text-[10px] font-black uppercase tracking-wider flex items-center justify-center gap-1.5 transition-all shrink-0"
                  >
                    <X size={14} /> Limpar
                  </button>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {sortedHistory.length > 0 ? sortedHistory.map(record => {
                const recordWeek = detectMenuWeekFromDish(record.principal?.dishName);
                return (
                <div
                  key={record.id}
                  className="bg-white p-6 rounded-[2rem] border border-gray-100 hover:border-emerald-300 hover:shadow-lg transition-all group relative overflow-hidden flex flex-col justify-between"
                >
                  <div>
                    <div className="absolute -top-1 -right-1 w-12 h-12 bg-emerald-500/10 rotate-45 flex items-end justify-center pb-1">
                      <Lock size={12} className="text-emerald-600 -rotate-45" />
                    </div>

                    <div className="flex items-center gap-3 mb-4">
                      <div className="p-2.5 bg-emerald-100 text-emerald-600 rounded-xl">
                        <Calendar size={20} />
                      </div>
                      <div>
                        <p className="text-[10px] font-black text-emerald-600 uppercase tracking-widest">Documento Registrado</p>
                        <div className="flex items-center gap-2">
                          <p className="text-sm font-black text-gray-900">{formatRecordDate(record.date)}</p>
                          {recordWeek && (
                            <span className="px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 border border-emerald-100 text-[9px] font-black uppercase">
                              {recordWeek}ª Sem
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    {(record.principal?.dishName || record.entrada?.dishName) && (
                      <div className="mb-4 p-3 bg-gray-50 rounded-2xl border border-gray-100 space-y-1.5">
                        {record.principal?.dishName && (
                          <div>
                            <span className="text-[8px] font-black text-emerald-600 uppercase tracking-wider block">Cardápio Principal</span>
                            <p
                              className="text-[11px] font-black text-gray-800 uppercase leading-snug line-clamp-2"
                              title={record.principal.dishName}
                            >
                              {record.principal.dishName}
                            </p>
                          </div>
                        )}
                        {record.entrada?.dishName && (
                          <div>
                            <span className="text-[8px] font-black text-gray-400 uppercase tracking-wider block">Lanche / Entrada</span>
                            <p
                              className="text-[10px] font-bold text-gray-600 uppercase leading-snug line-clamp-1"
                              title={record.entrada.dishName}
                            >
                              {record.entrada.dishName}
                            </p>
                          </div>
                        )}
                      </div>
                    )}

                    <div className="space-y-2 mb-4">
                      <div className="flex justify-between items-center text-[10px] font-bold uppercase">
                        <span className="text-gray-400">Turno:</span>
                        <span className="text-gray-900 font-black">{record.shift || 'N/A'}</span>
                      </div>
                      <div className="flex justify-between items-center text-[10px] font-bold uppercase">
                        <span className="text-gray-400">Volume Tot.:</span>
                        <span className="text-gray-700 font-black">{((Number(record.entrada?.mealsServed) || 0) + (Number(record.principal?.mealsServed) || 0))} Refeições</span>
                      </div>
                      <div className="flex justify-between items-center text-[10px] font-bold uppercase">
                        <span className="text-gray-400">Repetições:</span>
                        <span className="text-emerald-700 font-black">{((Number(record.entrada?.repeats) || 0) + (Number(record.principal?.repeats) || 0))} Repetições</span>
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 mt-4">
                    <button
                      onClick={() => loadFromHistory(record, false)}
                      className="flex items-center justify-center gap-1 text-[9px] font-black text-purple-700 uppercase tracking-wider bg-purple-50 py-2.5 px-1 rounded-xl border border-purple-100 hover:bg-purple-100 transition-all"
                      title="Visualizar registro (Somente Leitura)"
                    >
                      <Eye size={13} /> Visualizar
                    </button>
                    <button
                      onClick={() => loadFromHistory(record, true)}
                      className="flex items-center justify-center gap-1 text-[9px] font-black text-blue-700 uppercase tracking-wider bg-blue-50 py-2.5 px-1 rounded-xl border border-blue-100 hover:bg-blue-100 transition-all"
                      title="Editar registro"
                    >
                      <Edit size={13} /> Editar
                    </button>
                    <button
                      onClick={async () => {
                        loadFromHistory(record, false);
                        // Pequeno delay para garantir que o DOM atualizou com o registro carregado antes de imprimir
                        setTimeout(() => handleGeneratePDF(record), 500);
                      }}
                      className="flex items-center justify-center gap-1 text-[9px] font-black text-emerald-700 uppercase tracking-wider bg-emerald-50 py-2.5 px-1 rounded-xl border border-emerald-100 hover:bg-emerald-100 transition-all"
                      title="Imprimir registro"
                    >
                      <Printer size={13} /> Imprimir
                    </button>
                    <button
                      onClick={(e) => deleteFromHistory(record.id, e)}
                      className="flex items-center justify-center gap-1 text-[9px] font-black text-red-700 uppercase tracking-wider bg-red-50 py-2.5 px-1 rounded-xl border border-red-100 hover:bg-red-100 transition-all"
                      title="Excluir registro"
                    >
                      <Trash2 size={13} /> Excluir
                    </button>
                  </div>
                </div>
                );
              }) : (
                <div className="col-span-full py-20 text-center flex flex-col items-center gap-4">
                  <div className="p-6 bg-gray-50 rounded-full text-gray-200">
                    <History size={48} />
                  </div>
                  <p className="text-gray-400 font-bold uppercase text-xs">
                    {hasActiveHistoryFilter
                      ? 'Nenhum registro encontrado para a data ou cardápio informado.'
                      : 'Nenhum registro oficial encontrado no banco de dados.'}
                  </p>
                  {hasActiveHistoryFilter && (
                    <button
                      type="button"
                      onClick={() => {
                        setHistorySearchTerm('');
                        setHistoryDateFilter('');
                      }}
                      className="px-4 py-2 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 rounded-xl text-[10px] font-black uppercase tracking-wider transition-all"
                    >
                      Limpar filtros
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      <style>{`
        .pdf-document { font-family: 'Arial', sans-serif !important; }
        .pdf-show { display: none; }
        .page-break-avoid { page-break-inside: avoid; }
        .qty-input:focus { background-color: #f0fdf4; border-color: #10b981; }
        .qty-filled { border-left: 3px solid #10b981 !important; }
        .qty-empty { border-left: 3px solid #f3f4f6 !important; }
        @media print, .pdf-mode {
          .no-print { display: none !important; }
          .pdf-show { display: block !important; }
          .pdf-document { border: none !important; width: 100% !important; margin: 0 !important; padding: 0 !important; }
        }
      `}</style>
    </div>
  );
};

export default MenuChecklist;
