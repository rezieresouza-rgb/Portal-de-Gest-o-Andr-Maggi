import { OFFICIAL_MENUS } from '../constants/menus';

interface AcademicMenuCycleConfig {
  /** Segunda-feira de início da 1ª Semana do cardápio no ano letivo (YYYY-MM-DD). */
  firstMonday: string;
  /** Segundas-feiras de semanas completas de férias/recesso que pausam a rotação do cardápio. */
  pausedWeekMondays: string[];
  /** Intervalos contínuos de férias/recesso letivo (inclusive) para pular simulações diárias. */
  recessRanges: { start: string; end: string }[];
}

const ACADEMIC_MENU_CYCLES: Record<number, AcademicMenuCycleConfig> = {
  2026: {
    firstMonday: '2026-02-02',
    // Férias de julho: 06/07 a 20/07 (duas semanas completas sem aulas: 06/07 e 13/07).
    // Ao retornar em 21/07 (semana de 20/07), o ciclo retoma na 3ª Semana após encerrar 03/07 na 2ª Semana.
    pausedWeekMondays: ['2026-07-06', '2026-07-13'],
    recessRanges: [
      { start: '2026-07-06', end: '2026-07-20' },
      { start: '2026-12-20', end: '2026-12-31' },
    ],
  },
  2027: {
    firstMonday: '2027-02-01',
    // Recesso escolar de julho: 05/07 a 19/07 (retorno em 20/07).
    pausedWeekMondays: ['2027-07-05', '2027-07-12'],
    recessRanges: [
      { start: '2027-07-05', end: '2027-07-19' },
      { start: '2027-12-20', end: '2027-12-31' },
    ],
  },
};

const MS_PER_DAY = 86_400_000;
const MS_PER_WEEK = 7 * MS_PER_DAY;
const WEEKDAY_NAMES = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];

const parseDateOnlyToUtcMs = (dateStr: string): number | null => {
  const dateOnly = (dateStr || '').split('T')[0];
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateOnly);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  return Date.UTC(year, month - 1, day);
};

const getMondayUtcMs = (utcMs: number): number => {
  const dow = new Date(utcMs).getUTCDay(); // 0 = Domingo, 1 = Segunda ... 6 = Sábado
  const daysSinceMonday = dow === 0 ? 6 : dow - 1;
  return utcMs - daysSinceMonday * MS_PER_DAY;
};

const getFirstMondayOfFebruaryUtcMs = (year: number): number => {
  const feb1 = Date.UTC(year, 1, 1);
  const dow = new Date(feb1).getUTCDay();
  const offset = dow === 1 ? 0 : dow === 0 ? 1 : 8 - dow;
  return feb1 + offset * MS_PER_DAY;
};

/**
 * Calcula qual semana do ciclo oficial de 5 semanas (1 a 5) corresponde a uma data (YYYY-MM-DD),
 * respeitando o início do ano letivo e pausando a rotação nas semanas completas de férias.
 */
export const getMenuWeekForDate = (dateStr: string): number => {
  const utcMs = parseDateOnlyToUtcMs(dateStr);
  if (utcMs === null) return 1;

  const year = new Date(utcMs).getUTCFullYear();
  const config = ACADEMIC_MENU_CYCLES[year];

  const startMondayUtc = config
    ? parseDateOnlyToUtcMs(config.firstMonday)!
    : getFirstMondayOfFebruaryUtcMs(year);

  const targetMondayUtc = getMondayUtcMs(utcMs);
  const rawWeeksDiff = Math.round((targetMondayUtc - startMondayUtc) / MS_PER_WEEK);

  if (rawWeeksDiff < 0) return 1;

  const pausedBefore = config
    ? config.pausedWeekMondays.filter((pausedStr) => {
        const pausedUtc = parseDateOnlyToUtcMs(pausedStr);
        return pausedUtc !== null && pausedUtc < targetMondayUtc;
      }).length
    : 0;

  const activeWeeksElapsed = Math.max(0, rawWeeksDiff - pausedBefore);
  return (activeWeeksElapsed % OFFICIAL_MENUS.length) + 1;
};

export const getWeekdayNameForDate = (dateStr: string): string => {
  const utcMs = parseDateOnlyToUtcMs(dateStr);
  if (utcMs === null) return 'Segunda';
  return WEEKDAY_NAMES[new Date(utcMs).getUTCDay()];
};

export const isSchoolRecessDate = (dateStr: string): boolean => {
  const dateOnly = (dateStr || '').split('T')[0];
  const utcMs = parseDateOnlyToUtcMs(dateOnly);
  if (utcMs === null) return false;
  const year = new Date(utcMs).getUTCFullYear();
  const config = ACADEMIC_MENU_CYCLES[year];
  if (!config) return false;
  return config.recessRanges.some((r) => dateOnly >= r.start && dateOnly <= r.end);
};

const normalizeDishText = (text?: string): string =>
  (text || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase();

/**
 * Tenta identificar a semana oficial (1 a 5) a partir do nome do prato principal salvo no registro.
 */
export const detectMenuWeekFromDish = (dishName?: string): number | null => {
  const target = normalizeDishText(dishName);
  if (!target) return null;

  for (const menu of OFFICIAL_MENUS) {
    if (menu.days.some((d) => normalizeDishText(d.dish) === target)) {
      return menu.week;
    }
  }
  return null;
};

/**
 * Normaliza nomes de ingredientes para preservar quantidades de itens equivalentes
 * quando o cardápio de um registro é trocado.
 */
export const normalizeIngredientKey = (name?: string): string => {
  const cleaned = (name || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\d+[\d.,]*$/g, '')
    .replace(/[^A-Z0-9\s-]/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase();

  if (
    cleaned === 'QUEIJO MUSSARELA' ||
    cleaned === 'QUEIJO MUCARELA' ||
    cleaned === 'MUSSARELA'
  ) {
    return 'QUEIJO MUCARELA';
  }
  if (cleaned === 'PAO FRANCES' || cleaned === 'PAO') {
    return 'PAO';
  }
  if (cleaned === 'BROCOLI') {
    return 'BROCOLIS';
  }
  return cleaned;
};

export interface MenuIngredientEntry {
  name: string;
  quantity: string;
  checked: boolean;
}

/**
 * Monta a nova lista de ingredientes de um cardápio preservando as quantidades
 * já lançadas para ingredientes em comum e deixando os novos itens em branco.
 */
export const mergeMenuIngredients = (
  newIngredientNames: string[],
  existingIngredients?: MenuIngredientEntry[]
): MenuIngredientEntry[] => {
  const qtyByKey = new Map<string, { quantity: string; checked: boolean }>();

  (existingIngredients || []).forEach((item) => {
    const key = normalizeIngredientKey(item?.name);
    if (!key) return;
    const existingQty = (item?.quantity || '').trim();
    if (!qtyByKey.has(key) || (existingQty && !qtyByKey.get(key)!.quantity)) {
      qtyByKey.set(key, {
        quantity: item?.quantity ?? '',
        checked: Boolean(item?.checked),
      });
    }
  });

  return newIngredientNames.map((ingName) => {
    const match = qtyByKey.get(normalizeIngredientKey(ingName));
    return {
      name: ingName,
      quantity: match ? match.quantity : '',
      checked: match ? match.checked : false,
    };
  });
};
