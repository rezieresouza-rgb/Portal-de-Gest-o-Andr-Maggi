/**
 * Utilitários oficiais de cálculo de médias SEDUC-MT / SIGEDUCA.
 *
 * Regra oficial de arredondamento da Média Anual (MA) para Média Final (MF):
 *  - Parte decimal <  0,30 -> mantém o inteiro (ex.: 5,25 -> 5,0 | 7,28 -> 7,0)
 *  - Parte decimal <= 0,60 -> arredonda para +0,5 (ex.: 5,30 -> 5,5 | 5,60 -> 5,5)
 *  - Parte decimal >  0,60 -> arredonda para o próximo inteiro (ex.: 5,63 -> 6,0)
 */

export const roundHalfUp2 = (value: number): number => {
  return Math.floor(value * 100 + 0.5 + 1e-9) / 100;
};

export const calcSeducMF = (ma: number): number => {
  const roundedMa = roundHalfUp2(ma);
  const floor = Math.floor(roundedMa);
  const frac = Number((roundedMa - floor).toFixed(2));
  if (frac < 0.30) return floor;
  if (frac <= 0.60) return floor + 0.5;
  return floor + 1.0;
};

export interface SubjectAverageResult {
  ma: number | null;
  mf: number | null;
  count: number;
  isRecoveryMA: boolean;
  isFinalExamMF: boolean;
}

export const computeSubjectAverages = (
  scores: Array<number | null | undefined>,
  ignoreZero = true
): SubjectAverageResult => {
  const valid = scores.filter((v): v is number => typeof v === 'number' && !isNaN(v));
  if (valid.length === 0) {
    return {
      ma: null,
      mf: null,
      count: 0,
      isRecoveryMA: false,
      isFinalExamMF: false,
    };
  }

  const rawAvg = valid.reduce((acc, cur) => acc + cur, 0) / valid.length;
  const ma = roundHalfUp2(rawAvg);
  const mf = calcSeducMF(rawAvg);

  const hasValidPositive = ignoreZero ? ma > 0 : true;
  return {
    ma,
    mf,
    count: valid.length,
    isRecoveryMA: hasValidPositive && ma < 6.0,
    isFinalExamMF: hasValidPositive && mf < 6.0,
  };
};
