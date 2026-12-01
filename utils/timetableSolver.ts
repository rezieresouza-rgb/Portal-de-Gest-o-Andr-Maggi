export type WeekdayId = 'SEGUNDA' | 'TERCA' | 'QUARTA' | 'QUINTA' | 'SEXTA';

export const CRONOS_WEEKDAYS: Array<{ id: WeekdayId; label: string; short: string }> = [
  { id: 'SEGUNDA', label: 'Segunda-Feira', short: 'SEG' },
  { id: 'TERCA', label: 'Terça-Feira', short: 'TER' },
  { id: 'QUARTA', label: 'Quarta-Feira', short: 'QUA' },
  { id: 'QUINTA', label: 'Quinta-Feira', short: 'QUI' },
  { id: 'SEXTA', label: 'Sexta-Feira', short: 'SEX' }
];

export const CRONOS_SUBJECTS: string[] = [
  'LÍNGUA PORTUGUESA',
  'MATEMÁTICA',
  'CIÊNCIAS',
  'HISTÓRIA',
  'GEOGRAFIA',
  'ARTE',
  'EDUCAÇÃO FÍSICA',
  'LÍNGUA INGLESA',
  'PROJETO DE VIDA',
  'TECNOLOGIA E ROBÓTICA',
  'ELETIVA'
];

export const DEFAULT_WEEKLY_HOURS_BY_SUBJECT: Record<string, number> = {
  'LÍNGUA PORTUGUESA': 6,
  'MATEMÁTICA': 6,
  'CIÊNCIAS': 3,
  'EDUCAÇÃO FÍSICA': 2,
  'LÍNGUA INGLESA': 2,
  'ARTE': 2,
  'GEOGRAFIA': 2,
  'HISTÓRIA': 2
};

export interface ClassroomScheduleSettings {
  allSlots: string[];
  teachingSlots: string[]; // exatamente 5 aulas por dia
  breakIndex: number;      // índice do recreio em allSlots
}

export const getCronosScheduleSettings = (className: string, shift: string): ClassroomScheduleSettings => {
  const nameUpper = String(className || '').toUpperCase();
  const is6or7 =
    nameUpper.includes('6º') ||
    nameUpper.includes('7º') ||
    /\b[67][º°]?\b/.test(nameUpper);
  const isMorning = String(shift || 'MATUTINO').toUpperCase() === 'MATUTINO';

  let allSlots: string[];
  if (is6or7) {
    allSlots = isMorning
      ? ['07:00 - 07:45', '07:45 - 08:30', '08:30 - 08:50 (Recreio)', '08:50 - 09:35', '09:35 - 10:20', '10:20 - 11:10']
      : ['13:00 - 13:45', '13:45 - 14:30', '14:30 - 14:50 (Recreio)', '14:50 - 15:35', '15:35 - 16:20', '16:20 - 17:10'];
  } else {
    allSlots = isMorning
      ? ['07:00 - 07:55', '07:55 - 08:55', '08:55 - 09:15 (Recreio)', '09:15 - 09:55', '09:55 - 10:35', '10:35 - 11:10']
      : ['13:00 - 13:55', '13:55 - 14:55', '14:55 - 15:15 (Recreio)', '15:15 - 15:55', '15:55 - 16:35', '16:35 - 17:10'];
  }

  const breakIndex = 2;
  const teachingSlots = allSlots.filter((_, idx) => idx !== breakIndex);
  return { allSlots, teachingSlots, breakIndex };
};

/**
 * Converte um rótulo time_slot (ex: '07:00 - 07:45' no 6º/7º ou '07:00 - 07:55' no 8º/9º)
 * no índice canônico de aula do turno (0 a 4). Isso garante detecção de choques entre
 * 6º/7º e 8º/9º mesmo quando os rótulos de horário diferem em minutos.
 */
export const getCanonicalPeriodIndex = (className: string, shift: string, timeSlot: string): number => {
  const { teachingSlots } = getCronosScheduleSettings(className, shift);
  const directIdx = teachingSlots.indexOf(timeSlot);
  if (directIdx >= 0) return directIdx;

  // Fallback por hora de início caso o rótulo tenha variação de formatação
  const startMatch = String(timeSlot || '').match(/^(\d{2}):(\d{2})/);
  if (!startMatch) return -1;
  const mins = Number(startMatch[1]) * 60 + Number(startMatch[2]);

  // Matutino (420..670) vs Vespertino (780..1030)
  const isMorning = mins < 750;
  const refStarts = isMorning ? [420, 470, 540, 585, 625] : [780, 830, 900, 945, 985];
  let bestIdx = 0;
  let bestDist = Infinity;
  refStarts.forEach((ref, idx) => {
    const d = Math.abs(mins - ref);
    if (d < bestDist) {
      bestDist = d;
      bestIdx = idx;
    }
  });
  return bestIdx;
};

export interface ScheduleSlotRecord {
  id?: string;
  classroom_id: string;
  weekday: string;
  time_slot: string;
  subject: string;
  teacher_id?: string | null;
}

export interface TimetableClassroomMeta {
  id: string;
  name: string;
  shift: string;
}

export interface TeacherConflict {
  teacherId: string;
  shift: string;
  weekday: string;
  periodIndex: number;
  entries: Array<{
    classroomId: string;
    classroomName: string;
    subject: string;
    timeSlot: string;
  }>;
}

/**
 * Detecta TODOS os choques de professores no mesmo (turno, dia, período canônico 0..4).
 */
export const detectTeacherConflicts = (
  allSchedules: ScheduleSlotRecord[],
  classrooms: TimetableClassroomMeta[]
): TeacherConflict[] => {
  const classMap = new Map(classrooms.map(c => [c.id, c]));
  const buckets = new Map<string, TeacherConflict>();

  for (const row of allSchedules) {
    if (!row.teacher_id || !row.weekday || !row.time_slot) continue;
    const cls = classMap.get(row.classroom_id);
    if (!cls) continue;
    const shift = String(cls.shift || 'MATUTINO').toUpperCase();
    const periodIndex = getCanonicalPeriodIndex(cls.name, shift, row.time_slot);
    if (periodIndex < 0) continue;

    const key = `${row.teacher_id}::${shift}::${row.weekday}::${periodIndex}`;
    if (!buckets.has(key)) {
      buckets.set(key, {
        teacherId: row.teacher_id,
        shift,
        weekday: row.weekday,
        periodIndex,
        entries: []
      });
    }
    buckets.get(key)!.entries.push({
      classroomId: cls.id,
      classroomName: cls.name,
      subject: row.subject || '(Sem disciplina)',
      timeSlot: row.time_slot
    });
  }

  return Array.from(buckets.values()).filter(b => b.entries.length > 1);
};

export interface LessonRequirement {
  classroomId: string;
  classroomName: string;
  shift: string;
  subject: string;
  teacherId: string;
  teacherName: string;
  weeklyCount: number;
}

export interface LockedSlotSpec {
  classroomId: string;
  weekday: WeekdayId;
  periodIndex: number;
  subject: string;
  teacherId: string;
}

export interface TimetableSolverOptions {
  /** Máximo de aulas da mesma disciplina por dia na mesma turma (padrão: 2) */
  maxSameSubjectPerDay?: number;
  /** Preferir aulas geminadas (duplas seguidas) para disciplinas >= 2h/sem */
  preferDoubleLessons?: boolean;
  /** Minimizar janelas (horários vagos entre aulas) dos professores */
  minimizeTeacherGaps?: boolean;
  /** Número de tentativas com embaralhamento para encontrar a melhor grade */
  attempts?: number;
  /** Semente opcional para gerar variações sob demanda */
  seed?: number;
}

export interface TimetableSolverResult {
  success: boolean;
  entries: ScheduleSlotRecord[];
  unplaced: Array<{
    classroomId: string;
    classroomName: string;
    subject: string;
    teacherId: string;
    teacherName: string;
    reason: string;
  }>;
  conflicts: TeacherConflict[];
  diagnostics: string[];
  stats: {
    totalRequired: number;
    totalPlaced: number;
    conflictCount: number;
    totalTeacherGaps: number;
    doubleLessonPairs: number;
    durationMs: number;
  };
}

interface InternalLesson {
  id: number;
  classroomId: string;
  classroomName: string;
  shift: string;
  subject: string;
  teacherId: string;
  teacherName: string;
  reqWeeklyCount: number;
  isLocked?: boolean;
}

// PRNG determinístico rápido (Mulberry32) para multi-start reproduzível e variações sob demanda
const createRng = (seed: number) => {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

const DAYS_COUNT = 5;
const PERIODS_COUNT = 5;
const SLOTS_PER_WEEK = DAYS_COUNT * PERIODS_COUNT; // 25

const slotKey = (dayIdx: number, periodIdx: number) => dayIdx * PERIODS_COUNT + periodIdx;
const dayFromSlot = (s: number) => Math.floor(s / PERIODS_COUNT);
const periodFromSlot = (s: number) => s % PERIODS_COUNT;

const blockKey = (weekday: WeekdayId, periodIdx: number) => `${weekday}::${periodIdx}`;

/**
 * Resolve o quadro de horários completo de um turno (todas as turmas simultaneamente)
 * garantindo ZERO choques de professores e respeitando bloqueios de disponibilidade,
 * aulas fixas e critérios pedagógicos.
 */
export const solveShiftTimetable = (
  classrooms: TimetableClassroomMeta[],
  requirements: LessonRequirement[],
  teacherBlockedSlots: Record<string, string[]>, // teacherId -> ['SEGUNDA::0', ...]
  lockedSlots: LockedSlotSpec[] = [],
  options: TimetableSolverOptions = {}
): TimetableSolverResult => {
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const maxSamePerDay = options.maxSameSubjectPerDay ?? 2;
  const preferDoubles = options.preferDoubleLessons ?? true;
  const minimizeGaps = options.minimizeTeacherGaps ?? true;
  const attempts = Math.max(1, options.attempts ?? 24);
  const baseSeed = options.seed ?? Date.now();

  const diagnostics: string[] = [];
  const classMap = new Map(classrooms.map(c => [c.id, c]));

  // Converte bloqueios de professores para Set<slotIndex 0..24>
  const blockedMap = new Map<string, Set<number>>();
  Object.entries(teacherBlockedSlots || {}).forEach(([tid, keys]) => {
    const s = new Set<number>();
    (keys || []).forEach(k => {
      const [wd, pStr] = String(k).split('::');
      const dIdx = CRONOS_WEEKDAYS.findIndex(w => w.id === wd);
      const pIdx = Number(pStr);
      if (dIdx >= 0 && pIdx >= 0 && pIdx < PERIODS_COUNT) {
        s.add(slotKey(dIdx, pIdx));
      }
    });
    blockedMap.set(tid, s);
  });

  // 1. Validação matemática prévia (detecta inviabilidades óbvias antes do solver)
  const classTotals = new Map<string, number>();
  const teacherTotals = new Map<string, { name: string; count: number }>();

  for (const req of requirements) {
    if (req.weeklyCount <= 0) continue;
    classTotals.set(req.classroomId, (classTotals.get(req.classroomId) || 0) + req.weeklyCount);
    if (req.teacherId) {
      const curr = teacherTotals.get(req.teacherId) || { name: req.teacherName, count: 0 };
      curr.count += req.weeklyCount;
      teacherTotals.set(req.teacherId, curr);
    }
  }

  classTotals.forEach((total, cid) => {
    if (total > SLOTS_PER_WEEK) {
      const cname = classMap.get(cid)?.name || cid;
      diagnostics.push(
        `Turma ${cname} tem ${total} aulas semanais atribuídas, mas o turno comporta no máximo ${SLOTS_PER_WEEK} horários.`
      );
    }
  });

  teacherTotals.forEach((info, tid) => {
    const blockedCount = blockedMap.get(tid)?.size || 0;
    const available = SLOTS_PER_WEEK - blockedCount;
    if (info.count > available) {
      diagnostics.push(
        `Professor(a) ${info.name} tem ${info.count} aulas no turno, mas apenas ${available} horários disponíveis (${blockedCount} bloqueados).`
      );
    }
  });

  // Mapa de aulas fixas válidas (removendo possíveis conflitos entre fixas e avisando)
  const validLocked: Array<LockedSlotSpec & { sIdx: number }> = [];
  const lockedTeacherUsed = new Set<string>();
  const lockedClassUsed = new Set<string>();

  for (const lk of lockedSlots) {
    const dIdx = CRONOS_WEEKDAYS.findIndex(w => w.id === lk.weekday);
    if (dIdx < 0 || lk.periodIndex < 0 || lk.periodIndex >= PERIODS_COUNT) continue;
    const sIdx = slotKey(dIdx, lk.periodIndex);
    const cKey = `${lk.classroomId}::${sIdx}`;
    if (lockedClassUsed.has(cKey)) continue;
    if (lk.teacherId) {
      const tKey = `${lk.teacherId}::${sIdx}`;
      if (lockedTeacherUsed.has(tKey)) {
        diagnostics.push(
          `Conflito entre duas aulas travadas do mesmo professor em ${lk.weekday} (${lk.periodIndex + 1}ª aula).`
        );
        continue;
      }
      lockedTeacherUsed.add(tKey);
    }
    lockedClassUsed.add(cKey);
    validLocked.push({ ...lk, sIdx });
  }

  // Constrói lista de aulas individuais a alocar (descontando aulas já fixas)
  const remainingLockedPool = [...validLocked];
  const freeLessons: InternalLesson[] = [];
  const preplacedLessons: Array<{ lesson: InternalLesson; sIdx: number }> = [];
  let nextLessonId = 1;

  for (const req of requirements) {
    if (req.weeklyCount <= 0) continue;
    let remaining = req.weeklyCount;

    // Consome aulas fixas compatíveis com este requisito
    for (let i = remainingLockedPool.length - 1; i >= 0 && remaining > 0; i--) {
      const lk = remainingLockedPool[i];
      if (
        lk.classroomId === req.classroomId &&
        lk.subject === req.subject &&
        (!lk.teacherId || !req.teacherId || lk.teacherId === req.teacherId)
      ) {
        preplacedLessons.push({
          sIdx: lk.sIdx,
          lesson: {
            id: nextLessonId++,
            classroomId: req.classroomId,
            classroomName: req.classroomName,
            shift: req.shift,
            subject: req.subject,
            teacherId: lk.teacherId || req.teacherId,
            teacherName: req.teacherName,
            reqWeeklyCount: req.weeklyCount,
            isLocked: true
          }
        });
        remainingLockedPool.splice(i, 1);
        remaining--;
      }
    }

    for (let k = 0; k < remaining; k++) {
      freeLessons.push({
        id: nextLessonId++,
        classroomId: req.classroomId,
        classroomName: req.classroomName,
        shift: req.shift,
        subject: req.subject,
        teacherId: req.teacherId,
        teacherName: req.teacherName,
        reqWeeklyCount: req.weeklyCount,
        isLocked: false
      });
    }
  }

  // Mantém quaisquer aulas fixas extras que não estavam em requirements
  for (const lk of remainingLockedPool) {
    const cls = classMap.get(lk.classroomId);
    if (!cls) continue;
    preplacedLessons.push({
      sIdx: lk.sIdx,
      lesson: {
        id: nextLessonId++,
        classroomId: cls.id,
        classroomName: cls.name,
        shift: cls.shift,
        subject: lk.subject,
        teacherId: lk.teacherId,
        teacherName: '',
        reqWeeklyCount: 1,
        isLocked: true
      }
    });
  }

  const totalRequired = preplacedLessons.length + freeLessons.length;

  // Avaliador de qualidade de uma grade completa/parcial
  const evaluateSolution = (
    classGrid: Map<string, (InternalLesson | null)[]>,
    teacherGrid: Map<string, (string | null)[]>
  ) => {
    let totalGaps = 0;
    teacherGrid.forEach(slots => {
      for (let d = 0; d < DAYS_COUNT; d++) {
        let first = -1;
        let last = -1;
        let count = 0;
        for (let p = 0; p < PERIODS_COUNT; p++) {
          if (slots[slotKey(d, p)] !== null) {
            if (first === -1) first = p;
            last = p;
            count++;
          }
        }
        if (count >= 2) {
          totalGaps += last - first + 1 - count;
        }
      }
    });

    let doublePairs = 0;
    let sameDayPenalty = 0;
    classGrid.forEach(slots => {
      for (let d = 0; d < DAYS_COUNT; d++) {
        const subjCount = new Map<string, number>();
        for (let p = 0; p < PERIODS_COUNT; p++) {
          const l = slots[slotKey(d, p)];
          if (!l) continue;
          subjCount.set(l.subject, (subjCount.get(l.subject) || 0) + 1);
          if (p > 0) {
            const prev = slots[slotKey(d, p - 1)];
            if (prev && prev.subject === l.subject) {
              doublePairs++;
              // Penaliza 3 aulas seguidas da mesma disciplina
              if (p > 1) {
                const prev2 = slots[slotKey(d, p - 2)];
                if (prev2 && prev2.subject === l.subject) sameDayPenalty += 10;
              }
            }
          }
        }
        subjCount.forEach(cnt => {
          if (cnt > maxSamePerDay) sameDayPenalty += (cnt - maxSamePerDay) * 8;
        });
      }
    });

    return { totalGaps, doublePairs, sameDayPenalty };
  };

  // Executa 1 tentativa completa (MRV + Reparo por Swaps + Otimização Local)
  const runSingleAttempt = (rng: () => number) => {
    const classGrid = new Map<string, (InternalLesson | null)[]>();
    const teacherGrid = new Map<string, (string | null)[]>(); // teacherId -> classroomId | null

    classrooms.forEach(c => classGrid.set(c.id, Array(SLOTS_PER_WEEK).fill(null)));
    const ensureTeacherGrid = (tid: string) => {
      if (!tid) return null;
      if (!teacherGrid.has(tid)) teacherGrid.set(tid, Array(SLOTS_PER_WEEK).fill(null));
      return teacherGrid.get(tid)!;
    };

    // Coloca aulas travadas
    for (const item of preplacedLessons) {
      const cSlots = classGrid.get(item.lesson.classroomId);
      if (!cSlots) continue;
      cSlots[item.sIdx] = item.lesson;
      if (item.lesson.teacherId) {
        const tSlots = ensureTeacherGrid(item.lesson.teacherId)!;
        tSlots[item.sIdx] = item.lesson.classroomId;
      }
    }

    const isTeacherFree = (tid: string, sIdx: number) => {
      if (!tid) return true;
      if (blockedMap.get(tid)?.has(sIdx)) return false;
      const tSlots = teacherGrid.get(tid);
      return !tSlots || tSlots[sIdx] === null;
    };

    const countSubjectOnDay = (cid: string, subject: string, dayIdx: number, ignoreSlot = -1) => {
      const cSlots = classGrid.get(cid);
      if (!cSlots) return 0;
      let count = 0;
      for (let p = 0; p < PERIODS_COUNT; p++) {
        const idx = slotKey(dayIdx, p);
        if (idx === ignoreSlot) continue;
        if (cSlots[idx]?.subject === subject) count++;
      }
      return count;
    };

    const scorePlacement = (lesson: InternalLesson, sIdx: number): number => {
      const d = dayFromSlot(sIdx);
      const p = periodFromSlot(sIdx);
      const cSlots = classGrid.get(lesson.classroomId)!;
      let score = rng() * 0.6; // leve jitter para diversificar multi-start

      const sameDayCount = countSubjectOnDay(lesson.classroomId, lesson.subject, d);
      if (sameDayCount >= maxSamePerDay) {
        score += 120 * (sameDayCount - maxSamePerDay + 1);
      } else if (sameDayCount === 1) {
        // Verifica se é adjacente (geminada)
        const prevSame = p > 0 && cSlots[slotKey(d, p - 1)]?.subject === lesson.subject;
        const nextSame = p < PERIODS_COUNT - 1 && cSlots[slotKey(d, p + 1)]?.subject === lesson.subject;
        if (preferDoubles && lesson.reqWeeklyCount >= 2 && (prevSame || nextSame)) {
          // Evita quebrar o recreio entre p=1 (2ª aula) e p=2 (3ª aula) se possível
          const crossesBreak = (p === 2 && prevSame) || (p === 1 && nextSame);
          score -= crossesBreak ? 1.5 : 8;
        } else if (lesson.reqWeeklyCount <= 2 && !preferDoubles) {
          score += 18;
        } else {
          // Mesma disciplina no mesmo dia mas separada (não geminada)
          score += 10;
        }
      }

      // Redução de janelas para o professor
      if (minimizeGaps && lesson.teacherId) {
        const tSlots = teacherGrid.get(lesson.teacherId);
        if (tSlots) {
          let hasAnyToday = false;
          let adjacentTeacher = false;
          for (let q = 0; q < PERIODS_COUNT; q++) {
            if (tSlots[slotKey(d, q)] !== null) {
              hasAnyToday = true;
              if (Math.abs(q - p) === 1) adjacentTeacher = true;
            }
          }
          if (hasAnyToday) {
            score += adjacentTeacher ? -6 : 9;
          }
        }
      }

      return score;
    };

    const placeLesson = (lesson: InternalLesson, sIdx: number) => {
      classGrid.get(lesson.classroomId)![sIdx] = lesson;
      if (lesson.teacherId) {
        ensureTeacherGrid(lesson.teacherId)![sIdx] = lesson.classroomId;
      }
    };

    const removeLesson = (lesson: InternalLesson, sIdx: number) => {
      classGrid.get(lesson.classroomId)![sIdx] = null;
      if (lesson.teacherId) {
        const tSlots = teacherGrid.get(lesson.teacherId);
        if (tSlots && tSlots[sIdx] === lesson.classroomId) tSlots[sIdx] = null;
      }
    };

    // Ordenação MRV: professores com menos folga (mais aulas + bloqueios) e disciplinas de maior carga primeiro
    const teacherTightness = (tid: string) => {
      if (!tid) return 0;
      const tot = teacherTotals.get(tid)?.count || 0;
      const blk = blockedMap.get(tid)?.size || 0;
      return tot + blk * 1.1;
    };

    const ordered = [...freeLessons].sort((a, b) => {
      const ta = teacherTightness(a.teacherId);
      const tb = teacherTightness(b.teacherId);
      if (Math.abs(tb - ta) > 0.5) return tb - ta;
      if (b.reqWeeklyCount !== a.reqWeeklyCount) return b.reqWeeklyCount - a.reqWeeklyCount;
      return rng() - 0.5;
    });

    const unplaced: InternalLesson[] = [];

    // Fase 1: Alocação construtiva com MRV dinâmico simples + reparo de 1 passo
    const tryPlaceWithRepair = (lesson: InternalLesson): boolean => {
      const cSlots = classGrid.get(lesson.classroomId);
      if (!cSlots) return false;

      // 1A. Tenta alocação direta em slot livre da turma onde o professor está livre
      let bestSlot = -1;
      let bestScore = Infinity;
      for (let s = 0; s < SLOTS_PER_WEEK; s++) {
        if (cSlots[s] !== null) continue;
        if (!isTeacherFree(lesson.teacherId, s)) continue;
        const sc = scorePlacement(lesson, s);
        if (sc < bestScore) {
          bestScore = sc;
          bestSlot = s;
        }
      }
      if (bestSlot >= 0) {
        placeLesson(lesson, bestSlot);
        return true;
      }

      // 1B. Reparo de 1 passo na mesma turma:
      // Procura um slot s1 ocupado por outra aula `other` (não travada) onde `lesson.teacher` está livre,
      // e um slot s2 vazio na mesma turma onde `other.teacher` está livre.
      const emptyClassSlots: number[] = [];
      for (let s = 0; s < SLOTS_PER_WEEK; s++) {
        if (cSlots[s] === null) emptyClassSlots.push(s);
      }

      for (let s1 = 0; s1 < SLOTS_PER_WEEK; s1++) {
        const other = cSlots[s1];
        if (!other || other.isLocked) continue;
        if (!isTeacherFree(lesson.teacherId, s1)) continue;

        for (const s2 of emptyClassSlots) {
          if (isTeacherFree(other.teacherId, s2)) {
            removeLesson(other, s1);
            placeLesson(other, s2);
            placeLesson(lesson, s1);
            return true;
          }
        }
      }

      // 1C. Reparo cruzado entre turmas (Kempe 1-step):
      // Em um slot sEmpty vazio na turma de `lesson`, `lesson.teacher` está ocupado na turma `otherClassId` com `blockingLesson`.
      // Se pudermos mover `blockingLesson` em `otherClassId` para outro slot livre sAlt (ou trocar com uma aula livre), liberamos sEmpty!
      if (lesson.teacherId) {
        const tSlots = teacherGrid.get(lesson.teacherId);
        if (tSlots) {
          for (const sEmpty of emptyClassSlots) {
            if (blockedMap.get(lesson.teacherId)?.has(sEmpty)) continue;
            const otherClassId = tSlots[sEmpty];
            if (!otherClassId || otherClassId === lesson.classroomId) continue;
            const otherSlots = classGrid.get(otherClassId);
            if (!otherSlots) continue;
            const blockingLesson = otherSlots[sEmpty];
            if (!blockingLesson || blockingLesson.isLocked) continue;

            // Tenta mover blockingLesson para um slot vazio sAlt na outra turma
            for (let sAlt = 0; sAlt < SLOTS_PER_WEEK; sAlt++) {
              if (sAlt === sEmpty) continue;
              if (otherSlots[sAlt] === null && isTeacherFree(blockingLesson.teacherId, sAlt)) {
                removeLesson(blockingLesson, sEmpty);
                placeLesson(blockingLesson, sAlt);
                placeLesson(lesson, sEmpty);
                return true;
              }
            }

            // Tenta trocar blockingLesson (em sEmpty) com outra aula swapLesson (em sAlt) na mesma `otherClassId`
            for (let sAlt = 0; sAlt < SLOTS_PER_WEEK; sAlt++) {
              if (sAlt === sEmpty) continue;
              const swapLesson = otherSlots[sAlt];
              if (!swapLesson || swapLesson.isLocked) continue;
              if (swapLesson.teacherId === blockingLesson.teacherId) continue;

              // Verifica se blockingLesson cabe em sAlt e swapLesson cabe em sEmpty
              if (isTeacherFree(blockingLesson.teacherId, sAlt) && isTeacherFree(swapLesson.teacherId, sEmpty)) {
                removeLesson(blockingLesson, sEmpty);
                removeLesson(swapLesson, sAlt);
                placeLesson(blockingLesson, sAlt);
                placeLesson(swapLesson, sEmpty);
                placeLesson(lesson, sEmpty);
                return true;
              }
            }
          }
        }
      }

      return false;
    };

    for (const lesson of ordered) {
      if (!tryPlaceWithRepair(lesson)) {
        unplaced.push(lesson);
      }
    }

    // Segunda passada nos não alocados (pois novas trocas podem ter liberado caminhos)
    if (unplaced.length > 0) {
      for (let pass = 0; pass < 3 && unplaced.length > 0; pass++) {
        for (let i = unplaced.length - 1; i >= 0; i--) {
          if (tryPlaceWithRepair(unplaced[i])) {
            unplaced.splice(i, 1);
          }
        }
      }
    }

    // Fase 3: Polimento local (melhora distribuição pedagógica e reduz janelas sem criar nenhum choque)
    if (unplaced.length === 0 && (minimizeGaps || preferDoubles)) {
      let currentEval = evaluateSolution(classGrid, teacherGrid);
      let currentObjective =
        currentEval.sameDayPenalty * 10 +
        (minimizeGaps ? currentEval.totalGaps * 3 : 0) -
        (preferDoubles ? currentEval.doublePairs * 1.5 : 0);

      for (let iter = 0; iter < 160; iter++) {
        const cls = classrooms[Math.floor(rng() * classrooms.length)];
        if (!cls) break;
        const cSlots = classGrid.get(cls.id)!;
        const s1 = Math.floor(rng() * SLOTS_PER_WEEK);
        const s2 = Math.floor(rng() * SLOTS_PER_WEEK);
        if (s1 === s2) continue;

        const l1 = cSlots[s1];
        const l2 = cSlots[s2];
        if (!l1 && !l2) continue;
        if (l1?.isLocked || l2?.isLocked) continue;
        if (l1 && l2 && l1.subject === l2.subject && l1.teacherId === l2.teacherId) continue;

        // Testa swap válido (zero choques)
        if (l1) removeLesson(l1, s1);
        if (l2) removeLesson(l2, s2);

        const can1 = !l1 || isTeacherFree(l1.teacherId, s2);
        const can2 = !l2 || isTeacherFree(l2.teacherId, s1);

        if (can1 && can2) {
          if (l1) placeLesson(l1, s2);
          if (l2) placeLesson(l2, s1);

          const nextEval = evaluateSolution(classGrid, teacherGrid);
          const nextObjective =
            nextEval.sameDayPenalty * 10 +
            (minimizeGaps ? nextEval.totalGaps * 3 : 0) -
            (preferDoubles ? nextEval.doublePairs * 1.5 : 0);

          if (nextObjective < currentObjective) {
            currentEval = nextEval;
            currentObjective = nextObjective;
          } else {
            // Reverte
            if (l1) removeLesson(l1, s2);
            if (l2) removeLesson(l2, s1);
            if (l1) placeLesson(l1, s1);
            if (l2) placeLesson(l2, s2);
          }
        } else {
          // Restaura
          if (l1) placeLesson(l1, s1);
          if (l2) placeLesson(l2, s2);
        }
      }
    }

    const metrics = evaluateSolution(classGrid, teacherGrid);
    const totalScore =
      unplaced.length * 10000 +
      metrics.sameDayPenalty * 10 +
      (minimizeGaps ? metrics.totalGaps * 3 : 0) -
      (preferDoubles ? metrics.doublePairs * 1.5 : 0);

    return { classGrid, teacherGrid, unplaced, metrics, totalScore };
  };

  let bestAttempt: ReturnType<typeof runSingleAttempt> | null = null;
  for (let a = 0; a < attempts; a++) {
    const rng = createRng(baseSeed + a * 7919);
    const res = runSingleAttempt(rng);
    if (!bestAttempt || res.totalScore < bestAttempt.totalScore) {
      bestAttempt = res;
    }
    // Encerra mais cedo se encontrou grade perfeita (0 pendentes, 0 penalidades, poucas janelas)
    if (res.unplaced.length === 0 && res.metrics.sameDayPenalty === 0 && res.metrics.totalGaps <= 2 && a >= 6) {
      break;
    }
  }

  const finalEntries: ScheduleSlotRecord[] = [];
  if (bestAttempt) {
    bestAttempt.classGrid.forEach((slots, cid) => {
      const cls = classMap.get(cid);
      if (!cls) return;
      const { teachingSlots } = getCronosScheduleSettings(cls.name, cls.shift);

      slots.forEach((lesson, sIdx) => {
        if (!lesson) return;
        const dIdx = dayFromSlot(sIdx);
        const pIdx = periodFromSlot(sIdx);
        const weekday = CRONOS_WEEKDAYS[dIdx].id;
        const timeSlot = teachingSlots[pIdx];
        finalEntries.push({
          classroom_id: cid,
          weekday,
          time_slot: timeSlot,
          subject: lesson.subject,
          teacher_id: lesson.teacherId || null
        });
      });
    });
  }

  const conflicts = detectTeacherConflicts(finalEntries, classrooms);
  const unplacedList = (bestAttempt?.unplaced || []).map(l => ({
    classroomId: l.classroomId,
    classroomName: l.classroomName,
    subject: l.subject,
    teacherId: l.teacherId,
    teacherName: l.teacherName || 'Sem professor',
    reason: 'Sem horário livre simultâneo para a turma e o professor (verifique bloqueios ou carga do docente no turno).'
  }));

  const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now();

  return {
    success: unplacedList.length === 0 && conflicts.length === 0,
    entries: finalEntries,
    unplaced: unplacedList,
    conflicts,
    diagnostics,
    stats: {
      totalRequired,
      totalPlaced: finalEntries.length,
      conflictCount: conflicts.length,
      totalTeacherGaps: bestAttempt?.metrics.totalGaps || 0,
      doubleLessonPairs: bestAttempt?.metrics.doublePairs || 0,
      durationMs: Math.round(t1 - t0)
    }
  };
};

export const mapDisciplineNameToCronosSubject = (name: string): string => {
  const n = String(name || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .trim();

  if (n.includes('PORT')) return 'LÍNGUA PORTUGUESA';
  if (n.includes('MATEM')) return 'MATEMÁTICA';
  if (n.includes('CIENC')) return 'CIÊNCIAS';
  if (n.includes('HIST')) return 'HISTÓRIA';
  if (n.includes('GEO')) return 'GEOGRAFIA';
  if (n.includes('ART')) return 'ARTE';
  if (n.includes('FISIC') || n.includes('ED. F')) return 'EDUCAÇÃO FÍSICA';
  if (n.includes('INGL')) return 'LÍNGUA INGLESA';
  if (n.includes('PROJETO')) return 'PROJETO DE VIDA';
  if (n.includes('TECNOL') || n.includes('ROBOT')) return 'TECNOLOGIA E ROBÓTICA';
  if (n.includes('ELETIV')) return 'ELETIVA';
  return String(name || '').toUpperCase().trim();
};

export const makeTeacherBlockKey = blockKey;
