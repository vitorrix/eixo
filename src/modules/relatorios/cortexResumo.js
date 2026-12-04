// CÓRTEX · resumo mensal do Eixo (DRE simplificado)
// ----------------------------------------------------------------------------
// ONDE FICA: src/modules/relatorios/cortexResumo.js  (arquivo NOVO)
// COMO LIGAR: em src/main.js, adicionar o import e a chamada (ver eixo-patch/LEIA-ME.md).
//
// O QUE FAZ: para o usuário MASTER, calcula o DRE do mês atual e do mês anterior com as
// mesmas funções da tela Relatórios > DRE (regime de caixa: só o que foi liquidado, pela
// data de liquidação) e grava UM documento por mês em
//     relatorios/cortex-AAAA-MM
// A coleção "relatorios" já existe nas regras do Eixo: leitura para quem tem permissão de
// relatórios e escrita só para master. Nenhuma regra precisa mudar.
//
// O QUE NÃO FAZ: não escreve em nenhuma outra coleção, não mexe em tela nenhuma, não mostra
// toast. Se falhar, só avisa no console.
import { collection, query, where, getDocs, doc, setDoc, serverTimestamp } from 'firebase/firestore'
import { db } from '../../firebase.js'
import { getOperacoes } from '../configuracoes/service.js'
import { GRUPOS_DRE } from '../configuracoes/tabCategorias.js'
import { lancamentosNoPeriodo, somaCategoria, categoriasDoGrupo, totalGrupo } from './financeiroCalc.js'

const INTERVALO_MS = 60 * 60 * 1000   // recalcula a cada 1 hora, e uma vez ao abrir o Eixo
const ESPERA_INICIAL_MS = 8000        // deixa o app terminar de carregar antes

const pad = n => String(n).padStart(2, '0')
const iso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
const r2 = n => Math.round((Number(n) || 0) * 100) / 100
const frac = n => Math.round((Number(n) || 0) * 10000) / 10000

export function limitesDoMes(ref) {
  const ini = new Date(ref.getFullYear(), ref.getMonth(), 1)
  const fim = new Date(ref.getFullYear(), ref.getMonth() + 1, 0)
  return { mes: `${ini.getFullYear()}-${pad(ini.getMonth() + 1)}`, de: iso(ini), ate: iso(fim) }
}

// Mesma conta de buildDRE() em relatorios/dre.js, sem a parte de tela.
export function calcularDRE(lancamentos, categorias, de, ate) {
  const mes = lancamentosNoPeriodo(lancamentos, de, ate)

  const receitaBruta = totalGrupo(mes, categorias, 'Receita Bruta')
  const impostos = totalGrupo(mes, categorias, 'Impostos')
  const receitaLiquida = receitaBruta - impostos
  const cmv = totalGrupo(mes, categorias, 'Custo dos Produtos Vendidos (CMV)')
  const lucroBruto = receitaLiquida - cmv

  const grupoDespOp = GRUPOS_DRE.find(g => g.grupo === 'Despesas Operacionais')
  const despesasOperacionais = (grupoDespOp?.subgrupos || [])
    .reduce((s, sg) => s + totalGrupo(mes, categorias, 'Despesas Operacionais', sg), 0)
  const despesasVendas = totalGrupo(mes, categorias, 'Despesas de Vendas')
  const lucroOperacional = lucroBruto - despesasOperacionais - despesasVendas

  const resultadoFinanceiro = categoriasDoGrupo(categorias, 'Resultado Financeiro').reduce((s, c) => {
    const v = somaCategoria(mes, c)
    return s + (c.tipo === 'receber' ? v : -v)
  }, 0)
  const resultadoLiquido = lucroOperacional + resultadoFinanceiro

  return {
    receitaBruta: r2(receitaBruta), impostos: r2(impostos), receitaLiquida: r2(receitaLiquida),
    cmv: r2(cmv), lucroBruto: r2(lucroBruto),
    despesasOperacionais: r2(despesasOperacionais), despesasVendas: r2(despesasVendas),
    lucroOperacional: r2(lucroOperacional), resultadoFinanceiro: r2(resultadoFinanceiro),
    resultadoLiquido: r2(resultadoLiquido),
    margemBruta: frac(receitaLiquida ? lucroBruto / receitaLiquida : 0),
    margemOperacional: frac(receitaLiquida ? lucroOperacional / receitaLiquida : 0),
    margemLiquida: frac(receitaLiquida ? resultadoLiquido / receitaLiquida : 0),
    qtdLancamentos: mes.length,
  }
}

async function lancamentosEntre(de, ate) {
  // Filtro só por data de liquidação (índice automático de campo único); "liquidado" é
  // conferido em memória por lancamentosNoPeriodo.
  const q = query(collection(db, 'financeiro'), where('dataLiquidacao', '>=', de), where('dataLiquidacao', '<=', ate))
  const snap = await getDocs(q)
  return snap.docs.map(d => ({ id: d.id, ...d.data() }))
}

let ultimaAssinatura = ''

export async function gravarResumoCortex() {
  try {
    const hoje = new Date()
    const atual = limitesDoMes(hoje)
    const anterior = limitesDoMes(new Date(hoje.getFullYear(), hoje.getMonth() - 1, 1))
    const operacoes = await getOperacoes()
    const categorias = operacoes.categorias || []
    const [lancAtual, lancAnt] = await Promise.all([
      lancamentosEntre(atual.de, atual.ate),
      lancamentosEntre(anterior.de, anterior.ate),
    ])
    const dre = calcularDRE(lancAtual, categorias, atual.de, atual.ate)
    const dreAnt = calcularDRE(lancAnt, categorias, anterior.de, anterior.ate)

    const resumo = {
      mes: atual.mes, de: atual.de, ate: atual.ate, regime: 'caixa',
      ...dre,
      anterior: { mes: anterior.mes, receitaBruta: dreAnt.receitaBruta, receitaLiquida: dreAnt.receitaLiquida,
                  lucroBruto: dreAnt.lucroBruto, resultadoLiquido: dreAnt.resultadoLiquido, margemLiquida: dreAnt.margemLiquida },
      origem: 'eixo',
    }
    const assinatura = JSON.stringify(resumo)
    if (assinatura === ultimaAssinatura) return        // nada mudou: não grava de novo
    await setDoc(doc(db, 'relatorios', `cortex-${atual.mes}`), { ...resumo, geradoEm: serverTimestamp() })
    ultimaAssinatura = assinatura
  } catch (e) {
    console.warn('[Córtex] resumo não gravado:', e?.code || e?.message)
  }
}

let iniciado = false

// Chamar uma vez, quando a sessão estiver pronta. Só o master grava (é quem a regra permite).
export function iniciarResumoCortex(perfil) {
  if (iniciado || perfil?.role !== 'master') return
  iniciado = true
  setTimeout(gravarResumoCortex, ESPERA_INICIAL_MS)
  setInterval(gravarResumoCortex, INTERVALO_MS)
}
