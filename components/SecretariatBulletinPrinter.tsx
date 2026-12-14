
import React, { useState, useEffect, useMemo } from 'react';
import {
   Printer,
   Download,
   Search,
   Filter,
   Users,
   GraduationCap,
   ShieldCheck,
   CheckCircle2,
   FileDown,
   X,
   Loader2,
   AlertCircle,
   QrCode,
   Copy,
   Check,
   ExternalLink,
   MessageCircle
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { supabase } from '../supabaseClient';
import { computeSubjectAverages } from '../utils/seducGrades';

const SecretariatBulletinPrinter: React.FC = () => {
   const [selectedClass, setSelectedClass] = useState('');
   const [selectedBimestre, setSelectedBimestre] = useState('1º BIMESTRE');
   const [recoveryFilter, setRecoveryFilter] = useState<'ALL' | 'RECOVERY_MA' | 'RECOVERY_MF'>('ALL');
   const [showParentPortalModal, setShowParentPortalModal] = useState(false);
   const [copiedPortalLink, setCopiedPortalLink] = useState(false);
   const parentPortalUrl = `${typeof window !== 'undefined' ? window.location.origin : 'https://portal-de-gest-o-andr-maggi.vercel.app'}/aluno`;
   const [isGenerating, setIsGenerating] = useState(false);
   const [isLoading, setIsLoading] = useState(false);
   const [availableClassrooms, setAvailableClassrooms] = useState<any[]>([]);
   const [students, setStudents] = useState<any[]>([]);
   const [absences, setAbsences] = useState<Record<string, number>>(() => {
      try {
         return JSON.parse(localStorage.getItem('bulletin_absences_v1') || '{}');
      } catch {
         return {};
      }
   });

   useEffect(() => {
      localStorage.setItem('bulletin_absences_v1', JSON.stringify(absences));
   }, [absences]);

   // Carregar turmas do Supabase
   const fetchClassrooms = async () => {
      try {
         const { data, error } = await supabase
            .from('classrooms')
            .select('id, name')
            .order('name');
         if (error) throw error;
         setAvailableClassrooms(data || []);
         if (data && data.length > 0 && !selectedClass) {
            setSelectedClass(data[0].name);
         }
      } catch (error) {
         console.error("Erro ao buscar turmas:", error);
      }
   };

   const fetchBulletinData = async () => {
      if (!selectedClass) return;
      setIsLoading(true);
      try {
         // 1. Buscar Alunos da Turma
         const { data: classData } = await supabase
            .from('classrooms')
            .select('id')
            .eq('name', selectedClass)
            .single();

         if (!classData) throw new Error("Turma não encontrada");

         const { data: enrollments } = await supabase
            .from('enrollments')
            .select(`
          students (
            id,
            name,
            registration_number
          )
        `)
            .eq('classroom_id', classData.id);

         if (!enrollments) {
            setStudents([]);
            return;
         }

         const studentCodes = enrollments.map((e: any) => e.students.registration_number);

         // 2. Definir Bimestres para busca (Acumulado)
         const BIMESTRES = ['1º BIMESTRE', '2º BIMESTRE', '3º BIMESTRE', '4º BIMESTRE'];
         const targetIdx = BIMESTRES.indexOf(selectedBimestre);
         const activeBimestres = BIMESTRES.slice(0, targetIdx + 1);

         // 3. Buscar Notas Oficiais (AVALIACAO_BIMESTRAL) para os bimestres selecionados
         const { data: assessments } = await supabase
            .from('assessments')
            .select('id, subject, bimestre, type')
            .eq('classroom_id', classData.id)
            .eq('type', 'AVALIACAO_BIMESTRAL')
            .in('bimestre', activeBimestres);

         let allGrades: any[] = [];
         if (assessments && assessments.length > 0) {
            const assessmentIds = assessments.map(a => a.id);
            const { data: gradeRecords } = await supabase
               .from('grades')
               .select('id, assessment_id, student_id, student_code, student_name, score')
               .in('assessment_id', assessmentIds);
            allGrades = gradeRecords || [];
         }

         // 4. Buscar Frequência (Attendance)
         // Nota: Poderia ser filtrado por data do bimestre se tivéssemos essa info clara, 
         // mas vamos usar a frequência total do aluno até o momento como padrão.
         const { data: attendanceData } = await supabase
            .from('class_attendance_students')
            .select(`
               is_present,
               student_id,
               class_attendance_records!inner (
                  subject,
                  date
               )
            `)
            .in('student_id', studentCodes);

         const behaviorData = JSON.parse(localStorage.getItem('civicomilitar_students_v1') || '[]');

         // Mapear dados para o formato do BulletinCard (CUMULATIVO)
         const baseSubjects = [
            'LÍNGUA PORTUGUESA',
            'MATEMÁTICA',
            'CIÊNCIAS',
            'HISTÓRIA',
            'GEOGRAFIA',
            'LÍNGUA INGLESA',
            'EDUCAÇÃO FÍSICA',
            'ARTE',
            'COMPORTAMENTO'
         ];
         const assessmentSubjects = assessments?.map(a => a.subject) || [];
         const subjects = Array.from(new Set([...baseSubjects, ...assessmentSubjects]));

         const mappedStudents = enrollments.map((e: any) => {
            const student = e.students;
            const studentBehavior = behaviorData.find((b: any) => b.id === student.id);
            const behaviorScore = studentBehavior ? studentBehavior.score : 8.0;

            // Estrutura: { 'Matemática': { '1º BIMESTRE': 8.5, '2º BIMESTRE': 7.0 }, ... }
            const studentGrades: Record<string, Record<string, number>> = {};
            const studentAbsencesBySubject: Record<string, number> = {};

            subjects.forEach(subj => {
               studentGrades[subj] = {};
               
               if (subj === 'COMPORTAMENTO') {
                  studentAbsencesBySubject[subj] = 0;
                  activeBimestres.forEach(bim => {
                     studentGrades[subj][bim] = behaviorScore;
                  });
               } else {
                  // Calcular faltas (ausências) extraídas do diário do professor na disciplina
                  const subjAtt = attendanceData?.filter((a: any) => {
                     if (a.student_id !== student.registration_number) return false;
                     const recSubj = a.class_attendance_records?.subject || '';
                     return recSubj === subj || recSubj.startsWith(subj + ' -');
                  }) || [];
                  const absencesCount = subjAtt.filter((a: any) => !a.is_present).length;
                  studentAbsencesBySubject[subj] = absencesCount;

                  activeBimestres.forEach(bim => {
                     const ass = assessments?.find(a => a.subject === subj && a.bimestre === bim);
                     if (ass) {
                        const g = allGrades.find(gr =>
                           gr.assessment_id === ass.id && (
                              (gr.student_id && gr.student_id === student.id) ||
                              (gr.student_code && student.registration_number && gr.student_code === student.registration_number) ||
                              (gr.student_name && student.name && gr.student_name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase() === student.name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase())
                           )
                        );
                        studentGrades[subj][bim] = (g !== undefined && g.score !== null) ? g.score : null;
                     } else {
                        studentGrades[subj][bim] = null;
                     }
                  });
               }
            });

            // Cálculo de frequência
            const studentAtt = attendanceData?.filter((a: any) => a.student_id === student.registration_number) || [];
            const totalClasses = studentAtt.length || 1;
            const presences = studentAtt.filter((a: any) => a.is_present).length;
            const frequency = Math.round((presences / totalClasses) * 100);

            // Verificar recuperação (MA < 6,0 e Prova Final SEDUC MF < 6,0), ignorando COMPORTAMENTO
            let hasRecoveryMA = false;
            let hasRecoveryMF = false;
            Object.entries(studentGrades).forEach(([subj, bims]) => {
               if (subj === 'COMPORTAMENTO') return;
               const res = computeSubjectAverages(Object.values(bims));
               if (res.isRecoveryMA) hasRecoveryMA = true;
               if (res.isFinalExamMF) hasRecoveryMF = true;
            });

            return {
               id: student.id,
               name: student.name,
               grades: studentGrades,
               frequency: frequency,
               absencesBySubject: studentAbsencesBySubject,
               hasRecoveryMA,
               hasRecoveryMF
            };
         });

         mappedStudents.sort((a: any, b: any) => (a.name || '').trim().localeCompare((b.name || '').trim(), 'pt-BR'));
         setStudents(mappedStudents);
      } catch (error) {
         console.error("Erro ao carregar dados dos boletins:", error);
      } finally {
         setIsLoading(false);
      }
   };

   const recoveryStats = useMemo(() => ({
      maCount: students.filter(s => s.hasRecoveryMA).length,
      mfCount: students.filter(s => s.hasRecoveryMF).length,
   }), [students]);

   const displayedStudents = useMemo(() => {
      if (recoveryFilter === 'RECOVERY_MA') return students.filter(s => s.hasRecoveryMA);
      if (recoveryFilter === 'RECOVERY_MF') return students.filter(s => s.hasRecoveryMF);
      return students;
   }, [students, recoveryFilter]);

   useEffect(() => {
      fetchClassrooms();
   }, []);

   useEffect(() => {
      fetchBulletinData();
   }, [selectedClass, selectedBimestre]);

   const handlePrint = async () => {
      setIsGenerating(true);
      // Simula tempo de processamento para renderizar o layout de impressão
      setTimeout(() => {
         window.print();
         setIsGenerating(false);
      }, 800);
   };

   const BulletinCard = ({ student }: { student: any }) => {
      const BIMESTRES = ['1º BIMESTRE', '2º BIMESTRE', '3º BIMESTRE', '4º BIMESTRE'];
      const targetIdx = BIMESTRES.indexOf(selectedBimestre);
      const activeBimestres = BIMESTRES.slice(0, targetIdx + 1);

      return (
         <div className="bulletin-card p-3 border border-black bg-white space-y-1">
            <div className="flex justify-between items-center border-b border-black pb-1 gap-4">
               <div className="flex items-center justify-start flex-1">
                  <img src="/logo-escola-oficial.png" alt="Escola Logo" className="h-12 w-auto object-contain" />
               </div>

               <div className="flex-[2] flex justify-center px-4">
                  <img src="/dados escola.jpeg" alt="Dados da Escola" className="h-14 w-full object-contain" />
               </div>

               <div className="flex items-center justify-end flex-1">
                  <img src="/SEDUC 2.jpg" alt="SEDUC MT" className="h-10 w-auto object-contain" />
               </div>
            </div>
            <div className="text-center text-[5px] text-gray-300 font-black uppercase tracking-widest no-print">
               Bulletin V3.0 - Stabilization Active
            </div>
            <div className="grid grid-cols-2 gap-2 text-[7px] font-black uppercase">
               <div className="p-1 bg-gray-50 border border-gray-200 rounded">
                  <p className="text-gray-400 text-[5px] mb-0.5">Aluno(a):</p>
                  <p className="truncate">{student.name}</p>
               </div>
               <div className="p-1 bg-gray-50 border border-gray-200 rounded">
                  <p className="text-gray-400 text-[5px] mb-0.5">Turma:</p>
                  <p>{selectedClass}</p>
               </div>
            </div>

            <table className="w-full text-left border-collapse text-[7px]">
               <thead>
                  <tr className="bg-gray-100 border border-black">
                     <th className="p-1 uppercase font-black">Componente Curricular</th>
                     {activeBimestres.map(bim => (
                        <th key={bim} className="p-1 text-center uppercase font-black w-10 border-l border-black">{bim.split(' ')[0]}</th>
                     ))}
                     <th className="p-1 text-center uppercase font-black w-10 border-l border-black bg-indigo-50/50">Média</th>
                     <th className="p-1 text-center uppercase font-black w-10 border-l border-black bg-orange-50">Faltas</th>
                     <th className="p-1 text-center uppercase font-black w-12 border-l border-black">Freq. (%)</th>
                     <th className="p-1 text-center uppercase font-black w-16 border-l border-black">Situação</th>
                  </tr>
               </thead>
               <tbody className="border border-black">
                  {Object.entries(student.grades).map(([subj, bims]: [any, any]) => {
                     const avgRes = computeSubjectAverages(Object.values(bims), false);
                     const hasGrades = avgRes.count > 0 && avgRes.ma !== null;
                     const average = avgRes.ma ?? 0;
                     
                     const absenceKey = `${student.id}_${subj}`;
                     const dbAbsences = student.absencesBySubject?.[subj] || 0;
                     const manualOverride = absences[absenceKey];
                     const displayAbsences = manualOverride !== undefined ? manualOverride : dbAbsences;

                     return (
                        <tr key={subj} className="border-b border-gray-200">
                           <td className="p-1 font-bold uppercase">{subj}</td>
                           {activeBimestres.map(bim => (
                              <td key={bim} className="p-1 text-center font-black border-l border-black/10">
                                 {typeof bims[bim] === 'number' ? bims[bim].toFixed(1) : '-'}
                              </td>
                           ))}
                           <td className="p-1 text-center font-black border-l border-black bg-indigo-50/50">
                              {hasGrades ? average.toFixed(1) : '-'}
                           </td>
                           <td className="p-0 text-center font-black border-l border-black bg-orange-50/50">
                              <input 
                                type="number" 
                                min="0"
                                value={displayAbsences === 0 ? '' : displayAbsences}
                                onChange={e => setAbsences({...absences, [absenceKey]: parseInt(e.target.value) || 0})}
                                placeholder="0"
                                className="w-full text-center bg-transparent border-none outline-none font-black text-[7px] p-1 print:appearance-none print:p-0 no-spinners"
                              />
                           </td>
                           <td className="p-1 text-center font-bold border-l border-black">{student.frequency}%</td>
                           <td className="p-1 text-center border-l border-black">
                              {subj === 'COMPORTAMENTO' ? (
                                 <span className={`font-black uppercase ${
                                    average >= 9.0 ? 'text-emerald-700' :
                                    average >= 7.0 ? 'text-blue-700' :
                                    average >= 5.0 ? 'text-amber-600' : 'text-red-700'
                                 }`}>
                                    {average >= 10 ? 'Excepcional' :
                                     average >= 9.0 ? 'Ótimo' :
                                     average >= 7.0 ? 'Bom' :
                                     average >= 5.0 ? 'Regular' :
                                     average >= 2.0 ? 'Insuficiente' : 'Incompatível'}
                                 </span>
                              ) : !hasGrades ? (
                                 <span className="font-black text-gray-400">Pendente</span>
                              ) : (
                                 <span className={`font-black ${average >= 6 ? 'text-emerald-700' : 'text-red-700'}`}>
                                    {average >= 6 ? 'Apto' : 'Recuperação'}
                                 </span>
                              )}
                           </td>
                        </tr>
                     );
                  })}
               </tbody>
            </table>

            <div className="pt-2 grid grid-cols-2 gap-4 text-center">
               <div className="border-t border-black pt-1">
                  <p className="text-[6px] font-black uppercase">Direção / Secretaria</p>
                  <p className="text-[5px] text-gray-400">Assinatura Digital Auditada</p>
               </div>
               <div className="border-t border-black pt-1">
                  <p className="text-[6px] font-black uppercase">Responsável (Ciente)</p>
                  <p className="text-[5px] text-gray-400">____/____/2026</p>
               </div>
            </div>
         </div>
      );
   };

   return (
      <div className="space-y-8 animate-in fade-in duration-500 pb-20">

         {/* Opções de Impressão */}
         <div className="bg-white p-8 rounded-[2.5rem] border border-gray-100 shadow-sm flex flex-col md:flex-row justify-between items-center gap-6 no-print">
            <div className="flex items-center gap-6">
               <div className="p-4 bg-indigo-50 text-indigo-600 rounded-3xl">
                  <Printer size={32} />
               </div>
               <div>
                  <h3 className="text-xl font-black text-gray-900 uppercase tracking-tight leading-none">Emissão de Boletins</h3>
                  <p className="text-gray-400 font-bold text-[10px] uppercase tracking-widest mt-2">Configurado para 2 unidades por folha (A4)</p>
               </div>
            </div>
            <div className="flex flex-wrap gap-4 w-full md:w-auto">
               <select
                  value={selectedClass}
                  onChange={e => setSelectedClass(e.target.value)}
                  className="px-4 py-3 bg-gray-50 border border-gray-100 rounded-2xl font-black text-[10px] uppercase outline-none focus:ring-4 focus:ring-indigo-500/5 transition-all"
               >
                  <option value="">Selecionar Turma...</option>
                  {availableClassrooms.map(c => (
                     <option key={c.id} value={c.name}>{c.name}</option>
                  ))}
               </select>
               <select
                  value={selectedBimestre}
                  onChange={e => setSelectedBimestre(e.target.value)}
                  className="px-4 py-3 bg-gray-50 border border-gray-100 rounded-2xl font-black text-[10px] uppercase outline-none focus:ring-4 focus:ring-indigo-500/5 transition-all"
               >
                  <option>1º BIMESTRE</option>
                  <option>2º BIMESTRE</option>
                  <option>3º BIMESTRE</option>
                  <option>4º BIMESTRE</option>
               </select>
               <select
                  value={recoveryFilter}
                  onChange={e => setRecoveryFilter(e.target.value as 'ALL' | 'RECOVERY_MA' | 'RECOVERY_MF')}
                  className={`px-4 py-3 border rounded-2xl font-black text-[10px] uppercase outline-none focus:ring-4 transition-all ${
                     recoveryFilter !== 'ALL'
                        ? 'bg-rose-50 border-rose-200 text-rose-800 focus:ring-rose-500/10'
                        : 'bg-gray-50 border-gray-100 text-gray-800 focus:ring-indigo-500/5'
                  }`}
               >
                  <option value="ALL">👥 Todos os Alunos ({students.length})</option>
                  <option value="RECOVERY_MA">🚨 Em Recuperação — MA &lt; 6,0 ({recoveryStats.maCount})</option>
                  <option value="RECOVERY_MF">📋 Prova Final SEDUC — MF &lt; 6,0 ({recoveryStats.mfCount})</option>
               </select>
               <button
                  type="button"
                  onClick={() => setShowParentPortalModal(true)}
                  className="px-5 py-4 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 rounded-2xl font-black uppercase text-[10px] tracking-widest transition-all flex items-center gap-2"
                  title="Compartilhar link e QR Code do Portal do Aluno para pais"
               >
                  <QrCode size={16} />
                  Portal Pais (Link / QR)
               </button>
               <button
                  onClick={handlePrint}
                  disabled={isGenerating || displayedStudents.length === 0}
                  className="px-8 py-4 bg-indigo-600 text-white rounded-2xl font-black uppercase text-[10px] tracking-widest shadow-xl hover:bg-indigo-700 active:scale-95 transition-all flex items-center gap-2 disabled:opacity-40"
               >
                  {isGenerating ? <Loader2 size={16} className="animate-spin" /> : <Printer size={16} />}
                  Gerar Lote ({displayedStudents.length})
               </button>
            </div>
         </div>

         {/* Visualização de Pré-impressão */}
         <div className="relative min-h-[400px]">
            {isLoading && (
               <div className="absolute inset-0 bg-white/60 backdrop-blur-sm z-20 flex flex-col items-center justify-center rounded-[3rem]">
                  <Loader2 size={48} className="text-indigo-600 animate-spin mb-4" />
                  <p className="text-xs font-black uppercase text-indigo-950 tracking-widest">Processando Notas e Médias...</p>
               </div>
            )}

            {displayedStudents.length > 0 ? (
               <div className="grid grid-cols-1 md:grid-cols-2 gap-8 no-print">
                  {displayedStudents.map(student => (
                     <div key={student.id} className="opacity-80 hover:opacity-100 transition-opacity">
                        <BulletinCard student={student} />
                     </div>
                  ))}
               </div>
            ) : (
               !isLoading && (
                  <div className="flex flex-col items-center justify-center py-20 text-gray-300 bg-white rounded-[3rem] border-2 border-dashed border-gray-100 no-print">
                     <GraduationCap size={64} className="mb-4 opacity-20" />
                     <p className="font-black uppercase text-xs tracking-widest">
                        {recoveryFilter !== 'ALL'
                           ? 'Nenhum estudante em recuperação para o critério selecionado nesta turma'
                           : 'Nenhum dado encontrado para esta turma/bimestre'}
                     </p>
                  </div>
               )
            )}
         </div>

         {/* ÁREA DE IMPRESSÃO (ESTILIZADA PARA 2 POR PÁGINA) */}
         <div className="print-area hidden">
            <div className="bulletin-print-layout">
               {Array.from({ length: Math.ceil(displayedStudents.length / 2) }).map((_, pageIdx) => (
                  <div key={pageIdx} className="print-page flex flex-col justify-start bg-white">
                     <BulletinCard student={displayedStudents[pageIdx * 2]} />
                     {displayedStudents[pageIdx * 2 + 1] && (
                        <BulletinCard student={displayedStudents[pageIdx * 2 + 1]} />
                     )}
                  </div>
               ))}
            </div>
         </div>

         {/* MODAL DE COMPARTILHAMENTO DO PORTAL DO ALUNO / FAMÍLIA */}
         {showParentPortalModal && (
            <div className="fixed inset-0 z-[100] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4 no-print">
               <div className="bg-white rounded-[2rem] w-full max-w-md p-6 sm:p-8 shadow-2xl space-y-5 relative animate-in zoom-in-95 duration-200">
                  <button
                     type="button"
                     onClick={() => setShowParentPortalModal(false)}
                     className="absolute top-5 right-5 p-2 text-gray-400 hover:text-gray-700 hover:bg-gray-100 rounded-xl transition-all"
                  >
                     <X size={18} />
                  </button>

                  <div className="text-center space-y-2">
                     <div className="inline-flex p-3 bg-emerald-50 text-emerald-600 rounded-2xl">
                        <GraduationCap size={28} />
                     </div>
                     <h4 className="text-lg font-black text-gray-900 uppercase tracking-tight">
                        Portal do Aluno / Família
                     </h4>
                     <p className="text-xs text-gray-500 font-medium">
                        Envie o link ou QR Code aos pais. Eles consultam o boletim usando o <strong>Código do Aluno (Sigeduca)</strong> e a <strong>Data de Nascimento</strong>.
                     </p>
                  </div>

                  <div className="flex justify-center p-5 bg-gray-50 rounded-2xl border border-gray-200">
                     <QRCodeSVG value={parentPortalUrl} size={180} level="M" includeMargin />
                  </div>

                  <div className="flex items-center gap-2 bg-gray-50 border border-gray-200 rounded-xl p-2.5">
                     <input
                        type="text"
                        readOnly
                        value={parentPortalUrl}
                        className="flex-1 bg-transparent text-xs font-bold text-gray-700 outline-none truncate"
                     />
                     <button
                        type="button"
                        onClick={() => {
                           navigator.clipboard?.writeText(parentPortalUrl);
                           setCopiedPortalLink(true);
                           setTimeout(() => setCopiedPortalLink(false), 2500);
                        }}
                        className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-[10px] font-black uppercase flex items-center gap-1 shrink-0 transition-all"
                     >
                        {copiedPortalLink ? <Check size={13} /> : <Copy size={13} />}
                        {copiedPortalLink ? 'Copiado!' : 'Copiar'}
                     </button>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5">
                     <a
                        href={`https://wa.me/?text=${encodeURIComponent(
                           `📚 *E.E. André Antônio Maggi — Boletim Escolar Online*\n\nSenhores pais e responsáveis, já está disponível o Portal do Aluno e da Família para consulta do boletim escolar!\n\n🔗 Acesse: ${parentPortalUrl}\n\nPara entrar, informe o *Código do Aluno (Sigeduca)* e a *Data de Nascimento* do estudante.`
                        )}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="py-3 px-4 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-[10px] font-black uppercase tracking-wider flex items-center justify-center gap-1.5 transition-all"
                     >
                        <MessageCircle size={15} /> Enviar WhatsApp
                     </a>
                     <a
                        href={parentPortalUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="py-3 px-4 bg-gray-100 hover:bg-gray-200 text-gray-800 rounded-xl text-[10px] font-black uppercase tracking-wider flex items-center justify-center gap-1.5 transition-all"
                     >
                        <ExternalLink size={15} /> Abrir Portal
                     </a>
                  </div>
               </div>
            </div>
         )}

         <style>{`
         .no-spinners::-webkit-outer-spin-button,
         .no-spinners::-webkit-inner-spin-button {
            -webkit-appearance: none;
            margin: 0;
         }
         .no-spinners {
            -moz-appearance: textfield;
         }
         @media print {
           @page { 
             size: A4; 
             margin: 0; 
           }
           
           /* Reset high-level layout containers for clean printing */
           html, body, #root, .flex.h-screen, main, header, aside, .overflow-y-auto {
             height: auto !important;
             min-height: 0 !important;
             max-height: none !important;
             overflow: visible !important;
             margin: 0 !important;
             padding: 0 !important;
             border: none !important;
             box-shadow: none !important;
             display: block !important;
             position: static !important;
             background: white !important;
           }

           body {
             -webkit-print-color-adjust: exact !important;
             print-color-adjust: exact !important;
           }

           .no-print { 
             display: none !important; 
           }
           
           .print-area { 
             display: block !important; 
             position: absolute !important;
             top: 0 !important;
             left: 0 !important;
             width: 210mm !important;
             margin: 0 !important;
             padding: 0 !important;
             background: white !important;
             z-index: 99999 !important;
           }
           
           .print-page { 
             page-break-after: always !important; 
             page-break-inside: avoid !important;
             break-after: page !important;
             box-sizing: border-box !important;
             width: 210mm !important;
             height: 297mm !important; /* Exact A4 height */
             padding: 15mm 15mm !important;
             margin: 0 auto !important;
             background: white !important;
             overflow: hidden !important;
             display: flex !important;
             flex-direction: column !important;
             justify-content: flex-start !important;
             gap: 10mm !important;
           }
           
           .bulletin-card {
             height: 125mm !important; /* Balanced height to perfectly fit two per page */
             border: 1.5px solid black !important;
             margin: 0 !important;
             box-shadow: none !important;
             overflow: hidden !important;
             display: flex !important;
             flex-direction: column !important;
             justify-content: space-between !important;
             padding: 5mm !important;
             box-sizing: border-box !important;
             background: white !important;
           }
         }
      `}</style>

      </div>
   );
};

export default SecretariatBulletinPrinter;
