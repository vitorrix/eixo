import { isoLocal } from '../../shared/utils/periodo.js'

// Quantos dias antes do vencimento o contrato entra no Mural do Dashboard.
export const DIAS_ANTECEDENCIA = 3

export function diasAteVencimento(c, hoje = new Date()) {
  const [y, m, d] = c.proximaCobranca.split('-').map(Number)
  const venc = new Date(y, m - 1, d)
  const h0 = new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate())
  return Math.round((venc - h0) / 86400000)
}

// Situação pra exibir e filtrar:
//   cancelado | sem-responsavel | proprio | atrasado | a-cobrar | em-dia
// "proprio" (Baruk) nunca cobra ninguém; "sem-responsavel" tem prioridade
// sobre os demais porque é dinheiro saindo do cartão sem ninguém reembolsar.
export function situacao(c, hoje = new Date()) {
  if (c.status === 'cancelado') return 'cancelado'
  if (c.responsavelTipo === 'nenhum') return 'sem-responsavel'
  if (c.responsavelTipo === 'baruk') return 'proprio'
  const dias = diasAteVencimento(c, hoje)
  if (dias < 0) return 'atrasado'
  if (dias <= DIAS_ANTECEDENCIA) return 'a-cobrar'
  return 'em-dia'
}

export const SITUACAO_META = {
  'cancelado':       { label: 'Cancelado',        badge: 'badge-validation-never',   ordem: 6 },
  'sem-responsavel': { label: '⚠️ Sem responsável', badge: 'badge-validation-expired', ordem: 0 },
  'atrasado':        { label: '🔴 Atrasado',      badge: 'badge-validation-expired', ordem: 1 },
  'a-cobrar':        { label: '🟡 A cobrar',      badge: 'badge-negociando',         ordem: 2 },
  'em-dia':          { label: 'Em dia',           badge: 'badge-pago',               ordem: 4 },
  'proprio':         { label: 'Próprio (Baruk)',  badge: 'badge-retirada',           ordem: 5 },
}

// Valor mensal equivalente em US$ (anual / 12) — pros totais.
export const usdPorMes = c => (c.periodo === 'anual' ? c.valorUsd / 12 : c.valorUsd)

export const hojeISO = () => isoLocal(new Date())

export function brlDeUsd(usd, cotacao) {
  return Math.round((Number(usd) || 0) * (Number(cotacao) || 0) * 100) / 100
}

export const usd = v => `US$ ${(Number(v) || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
