// Reaplica a regra de condição ATUAL (src/shared/utils/condicoes.js) às ofertas já gravadas e
// corrige as que estavam como LACRADO mas a regra nova decide SEMINOVO (bateria na linha,
// cabeçalho de acessório que vazava para os iPhones, palavras novas de seminovo).
//   node --env-file=.env reprocessar-regras-condicao.js            -> TESTE (nada é gravado)
//   node --env-file=.env reprocessar-regras-condicao.js --apply    -> backup JSON + grava
// A condição faz parte do docId (cauda NOVO/SEMINOVO/CPO): a oferta corrigida ganha docId novo.
// Se já existir uma com o mesmo docId, fica a de cotação mais recente.
// Só mexe em lacrado -> seminovo; qualquer outra divergência é apenas listada, nunca gravada.
import { mkdirSync, writeFileSync } from 'fs'
import { buildDocId } from './src/mapper.js'
import { db } from './src/firestoreWriter.js'
import { decidirCondicao } from '../src/shared/utils/condicoes.js'

const APPLY = process.argv.includes('--apply')
const millis = o => o.quotedAt?.toMillis?.() || 0

const [snap, fSnap] = await Promise.all([db.collection('ofertas').get(), db.collection('fornecedores').get()])
const forn = new Map(fSnap.docs.map(d => [d.id, d.data()]))
const docs = snap.docs.map(d => ({ id: d.id, ref: d.ref, data: d.data() }))
console.log(`${docs.length} ofertas lidas. Modo: ${APPLY ? 'APLICAR' : 'TESTE (nada será gravado)'}\n`)

const alvo = [], outras = []
for (const d of docs) {
  const o = d.data
  if (!o.sourceText) continue
  const f = forn.get(o.fornecedorId) || {}
  const dec = decidirCondicao({
    texto: o.sourceText, produtoBruto: o.condicao === 'cpo' ? `${o.produtoNome} CPO` : o.produtoNome, produtoNome: o.produtoNome,
    capacidade: o.capacidade, preco: o.preco, padraoAprendido: f.condicaoPadraoLista, padraoCadastro: f.condicao, seminovoIA: o.seminovo === true,
  })
  if ((dec.condicao || null) === (o.condicao || null)) continue
  if (o.condicao === 'lacrado' && dec.condicao === 'seminovo') alvo.push({ ...d, dec })
  else outras.push({ ...d, dec })
}

// docId novo + colisões (já existe uma oferta com o docId de destino?)
const porId = new Map(docs.map(d => [d.id, d]))
const ops = []
let renomeados = 0, descartadas = 0
const destinos = new Map()
for (const it of alvo) {
  const o = it.data
  const fornecedorKey = o.fornecedorId || `raw:${o.fornecedorPhone || 'desconhecido'}`
  const novoId = buildDocId({ fornecedorKey, produtoNome: o.produtoNome, variante: o.variante, condicao: 'seminovo' })
  const novo = { ...o, condicao: 'seminovo', seminovo: true, condicaoOrigem: it.dec.origem }
  const existente = porId.get(novoId) || destinos.get(novoId)
  if (existente && millis(existente.data) >= millis(o)) { descartadas++; ops.push({ tipo: 'delete', ref: it.ref }); continue }
  if (existente && porId.has(novoId)) ops.push({ tipo: 'delete', ref: porId.get(novoId).ref })
  renomeados++
  ops.push({ tipo: 'set', ref: db.collection('ofertas').doc(novoId), data: novo }, { tipo: 'delete', ref: it.ref })
  destinos.set(novoId, { data: novo })
}

const porForn = {}; alvo.forEach(i => { porForn[i.data.fornecedorNome] = (porForn[i.data.fornecedorNome] || 0) + 1 })
console.log(`Lacrado -> seminovo pela regra atual: ${alvo.length} ofertas`)
console.log('  por fornecedor:', JSON.stringify(porForn))
console.log(`  docId novo: ${renomeados} · descartadas por colisão (já havia cotação mais recente): ${descartadas}`)
console.log(`Outras divergências (NÃO serão gravadas): ${outras.length}`)
const t = {}; outras.forEach(i => { const k = `${i.data.condicao || 'sem'} -> ${i.dec.condicao || 'sem'}`; t[k] = (t[k] || 0) + 1 }); console.log('  ', JSON.stringify(t))

if (!APPLY) { console.log('\nTESTE concluído — nada foi gravado. Rode com --apply para aplicar (faz backup antes).'); process.exit(0) }

mkdirSync('backups', { recursive: true })
const arq = `backups/ofertas-antes-regras-condicao-${new Date().toISOString().replace(/[:.]/g, '-')}.json`
const afetadas = alvo.map(i => ({ id: i.id, ...i.data }))
writeFileSync(arq, JSON.stringify(afetadas, (k, v) => (v && typeof v.toDate === 'function' ? v.toDate().toISOString() : v)))
console.log(`\nBackup das ${afetadas.length} ofertas afetadas: ${arq}`)
let batch = db.batch(), n = 0, total = 0
const flush = async () => { if (n) { await batch.commit(); total += n; batch = db.batch(); n = 0 } }
for (const op of ops) {
  if (op.tipo === 'delete') batch.delete(op.ref); else batch.set(op.ref, op.data)
  if (++n >= 400) await flush()
}
await flush()
console.log(`${total} operações gravadas.`)
process.exit(0)
