/** O que cada fonte de preço devolve, já normalizado. */

export interface DailyClose {
  /** Dia local da bolsa. */
  date: string
  /** Fechamento REAL do dia (sem ajuste de desdobramento), na moeda da série. */
  close: number
}

export interface SplitEvent {
  /** Primeiro pregão na proporção nova. */
  date: string
  numerator: number
  denominator: number
}

export interface PriceSeries {
  providerSymbol: string
  /** Moeda "inteira" (GBp/centavos de libra viram GBP; o preço já vem dividido). */
  currency: string
  /** 1, ou 0,01 quando a fonte cotava em centavos. Só informativo: os preços já vêm convertidos. */
  unitScale: number
  closes: DailyClose[]
  splits: SplitEvent[]
  source: 'yahoo' | 'brapi'
}

export interface RatePoint {
  date: string
  value: number
}
