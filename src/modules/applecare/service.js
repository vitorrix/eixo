import { collection, doc, addDoc, updateDoc, deleteDoc, onSnapshot, serverTimestamp } from 'firebase/firestore'
import { db } from '../../firebase.js'
import { getCurrentProfile } from '../../auth/session.js'
import { isoLocal } from '../../shared/utils/periodo.js'

const COL = 'applecare'

// Controle dos contratos Apple Care+ pagos no cartão do Vitor (cobrados em
// dólar). Não gera nada no Financeiro — é só controle de quem deve o quê.
//
// Contrato:
//   aparelho, serial, contrato (nº Apple), valorUsd, periodo 'mensal'|'anual',
//   proximaCobranca (YYYY-MM-DD), diaCobranca (dia do mês original, evita
//   deriva em 31→28), status 'ativo'|'cancelado', canceladoEm,
//   responsavelTipo 'baruk'|'cliente'|'nenhum', clienteId, responsavel (nome),
//   telefone, observacoes,
//   historico[]: { vencimento, pagoEm, valorUsd, cotacao, valorBrl }

export function subscribeApplecare(callback, onError) {
  return onSnapshot(collection(db, COL), snap => {
    callback(snap.docs.map(d => ({ id: d.id, ...d.data() })))
  }, onError)
}

const limpar = d => ({
  aparelho:        (d.aparelho || '').trim(),
  serial:          (d.serial || '').trim().toUpperCase(),
  contrato:        (d.contrato || '').replace(/\D/g, ''),
  valorUsd:        Number(d.valorUsd) || 0,
  periodo:         d.periodo === 'anual' ? 'anual' : 'mensal',
  proximaCobranca: d.proximaCobranca,
  diaCobranca:     parseInt((d.proximaCobranca || '').slice(8, 10), 10) || 1,
  responsavelTipo: ['baruk', 'cliente', 'nenhum'].includes(d.responsavelTipo) ? d.responsavelTipo : 'nenhum',
  clienteId:       d.responsavelTipo === 'cliente' ? (d.clienteId || null) : null,
  responsavel:     d.responsavelTipo === 'cliente' ? (d.responsavel || '').trim()
                  : d.responsavelTipo === 'baruk' ? 'Baruk' : '',
  telefone:        d.responsavelTipo === 'cliente' ? (d.telefone || '').replace(/\D/g, '') : '',
  observacoes:     (d.observacoes || '').trim(),
})

export async function createApplecare(data) {
  const { uid } = getCurrentProfile()
  return addDoc(collection(db, COL), {
    ...limpar(data), status: 'ativo', canceladoEm: null, historico: [],
    criadoPor: uid, criadoEm: serverTimestamp(),
  })
}

export const updateApplecare = (id, data) =>
  updateDoc(doc(db, COL, id), { ...limpar(data), atualizadoEm: serverTimestamp() })

export const deleteApplecare = id => deleteDoc(doc(db, COL, id))

export const cancelarApplecare = (id, dataISO) =>
  updateDoc(doc(db, COL, id), { status: 'cancelado', canceladoEm: dataISO, atualizadoEm: serverTimestamp() })

export const reativarApplecare = id =>
  updateDoc(doc(db, COL, id), { status: 'ativo', canceladoEm: null, atualizadoEm: serverTimestamp() })

// ── Datas ───────────────────────────────────────────────────────────────────
// Soma n meses mantendo o dia original (diaCobranca); em mês curto cai no
// último dia (31/01 → 28/02) sem "arrastar" o dia nos meses seguintes.
export function somarMeses(iso, n, dia) {
  const [y, m] = iso.split('-').map(Number)
  const alvo = new Date(y, m - 1 + n, 1)
  const ultimo = new Date(alvo.getFullYear(), alvo.getMonth() + 1, 0).getDate()
  const d = Math.min(dia || parseInt(iso.slice(8, 10), 10), ultimo)
  return isoLocal(new Date(alvo.getFullYear(), alvo.getMonth(), d))
}

export function proximoVencimento(c) {
  return somarMeses(c.proximaCobranca, c.periodo === 'anual' ? 12 : 1, c.diaCobranca)
}

// Registra o recebimento do ciclo atual e avança a próxima cobrança.
export async function registrarRecebimento(c, { cotacao, valorBrl, pagoEm }) {
  const entrada = {
    vencimento: c.proximaCobranca,
    pagoEm,
    valorUsd: Number(c.valorUsd) || 0,
    cotacao: Number(cotacao) || 0,
    valorBrl: Number(valorBrl) || 0,
  }
  return updateDoc(doc(db, COL, c.id), {
    historico: [...(c.historico || []), entrada],
    proximaCobranca: proximoVencimento(c),
    atualizadoEm: serverTimestamp(),
  })
}

// Desfaz o último recebimento (volta a próxima cobrança pro vencimento dele).
export async function desfazerUltimoRecebimento(c) {
  const hist = [...(c.historico || [])]
  const ultimo = hist.pop()
  if (!ultimo) return
  return updateDoc(doc(db, COL, c.id), {
    historico: hist, proximaCobranca: ultimo.vencimento, atualizadoEm: serverTimestamp(),
  })
}
