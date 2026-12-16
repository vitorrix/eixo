// Sincroniza config/groups.json com os fornecedores cadastrados no Eixo que
// têm comunidade: true — casando pelo telefone do fornecedor com o admin/dono
// de cada canal de avisos (isCommunityAnnounce) real do WhatsApp.
// syncGroupsWithFornecedores() é chamada automaticamente pelo bot (index.js)
// usando o socket já conectado; rodar este arquivo direto (npm run
// match-fornecedores) continua funcionando como checagem manual avulsa.
import { readFileSync, writeFileSync } from 'fs'

const GROUPS_PATH = new URL('../config/groups.json', import.meta.url)

const VALIDADE_DIAS = 90
function isValidado(lastValidatedAt) {
  if (!lastValidatedAt) return false
  const dueDate = lastValidatedAt.toDate()
  dueDate.setDate(dueDate.getDate() + VALIDADE_DIAS)
  return dueDate > new Date()
}

function normPhone(country, phone) {
  return `${(country || '55').replace(/\D/g, '')}${(phone || '').replace(/\D/g, '')}`
}

// Baileys 7.x endereça participantes por LID (id = '...@lid'); o telefone vem em
// `phoneNumber` ('...@s.whatsapp.net'). A 6.x usava `jid`. Aceita todas as formas e,
// se só houver o LID, tenta o mapeamento LID→telefone que a lib mantém.
export async function telefonesDoParticipante(sock, p) {
  const candidatos = [p.phoneNumber, p.jid, p.id].filter(Boolean)
  const numeros = new Set()
  for (const c of candidatos) {
    if (c.endsWith('@s.whatsapp.net')) numeros.add(c.split('@')[0].split(':')[0])
  }
  if (numeros.size === 0) {
    const lid = p.lid || [p.id, p.jid].find(c => c?.endsWith('@lid'))
    try {
      const pn = lid && (await sock.signalRepository?.lidMapping?.getPNForLID?.(lid))
      if (pn) numeros.add(pn.split('@')[0].split(':')[0])
    } catch {
      // sem mapeamento conhecido — esse participante não casa com ninguém
    }
  }
  return numeros
}

const canaisOrfaosJaLogados = new Set()

export async function syncGroupsWithFornecedores(sock, db, { log = console.log } = {}) {
  const snap = await db.collection('fornecedores').where('comunidade', '==', true).get()
  const fornecedores = snap.docs.map(d => ({ id: d.id, ...d.data() }))

  const groups = await sock.groupFetchAllParticipating()
  const announceGroups = Object.values(groups).filter(g => g.isCommunityAnnounce)

  const groupsJson = JSON.parse(readFileSync(GROUPS_PATH))
  let atualizados = 0

  log(`[match-fornecedores] ${fornecedores.length} fornecedor(es) com comunidade=true. ${announceGroups.length} canal(is) de avisos encontrados.`)

  for (const f of fornecedores) {
    const alvo = normPhone(f.phoneCountry, f.phone)
    // Só o admin/dono do canal conta: num canal de comunidade os outros fornecedores
    // também aparecem como participantes, e casar por qualquer participante fazia o
    // último a casar sobrescrever o dono (Phoenix Tech virou America Mobile etc.).
    let grupo = null
    for (const g of announceGroups) {
      const admins = g.participants.filter(p => p.admin || p.isAdmin || p.isSuperAdmin)
      const lista = await Promise.all(admins.map(p => telefonesDoParticipante(sock, p)))
      if (lista.some(nums => nums.has(alvo))) { grupo = g; break }
    }

    if (!grupo) {
      log(`[match-fornecedores] ❌ ${f.name}  (tel ${alvo})  — não encontrado em nenhum canal de avisos`)
      continue
    }

    let fotoUrl = ''
    try {
      fotoUrl = await sock.profilePictureUrl(`${alvo}@s.whatsapp.net`, 'image')
    } catch {
      // fornecedor sem foto de perfil pública — fica sem avatar (fallback no front)
    }

    const entry = {
      fornecedorId: f.id,
      fornecedorNome: f.name,
      phone: (f.phone || '').replace(/\D/g, ''),
      phoneCountry: f.phoneCountry || '55',
      categorias: f.categorias || [],
      condicao: f.condicao || 'misto',
      verified: isValidado(f.lastValidatedAt),
      box: f.box || '',
      fotoUrl,
    }
    // Nunca troca o dono de um grupo já mapeado: vínculo existente só é atualizado
    // (foto, caixa, categorias) se continuar sendo o mesmo fornecedor.
    const atual = groupsJson[grupo.id]
    if (atual?.fornecedorId && atual.fornecedorId !== f.id) {
      log(`[match-fornecedores] ⚠️ ${f.name} também aparece como admin de ${grupo.id} (${grupo.subject}), já vinculado a ${atual.fornecedorNome} — mantido o existente.`)
      continue
    }
    const jaExistia = JSON.stringify(groupsJson[grupo.id]) === JSON.stringify(entry)
    groupsJson[grupo.id] = entry
    if (!jaExistia) {
      atualizados++
      log(`[match-fornecedores] ✅ ${f.name}  →  ${grupo.id}  (${grupo.subject})${fotoUrl ? ' [com foto]' : ''}`)
    }
  }

  // Diagnóstico: canais de avisos que ainda não pertencem a nenhum fornecedor do groups.json
  // (lista chega e o bot ignora em silêncio). Logado uma vez por canal a cada subida do bot.
  for (const g of announceGroups) {
    if (groupsJson[g.id] || canaisOrfaosJaLogados.has(g.id)) continue
    canaisOrfaosJaLogados.add(g.id)
    const admins = await Promise.all(g.participants.filter(p => p.admin || p.isAdmin || p.isSuperAdmin).map(p => telefonesDoParticipante(sock, p)))
    log(`[match-fornecedores] 📭 canal sem fornecedor vinculado: "${g.subject}" (${g.id}) — admins: ${admins.flatMap(s => [...s]).join(', ') || '(telefone não resolvido)'}`)
  }

  if (atualizados > 0) {
    writeFileSync(GROUPS_PATH, JSON.stringify(groupsJson, null, 2) + '\n')
    log(`[match-fornecedores] ${atualizados} entrada(s) atualizada(s) em config/groups.json.`)
  }
  return atualizados
}

// Execução direta via `npm run match-fornecedores` — checagem manual avulsa.
if (import.meta.url === `file://${process.argv[1]}`) {
  const { initializeApp, cert } = await import('firebase-admin/app')
  const { getFirestore } = await import('firebase-admin/firestore')
  const { connect } = await import('./connection.js')

  const sa = JSON.parse(readFileSync(new URL('../serviceAccountKey.json', import.meta.url)))
  initializeApp({ credential: cert(sa) })
  const db = getFirestore()

  await connect(null, async (sock) => {
    await syncGroupsWithFornecedores(sock, db)
    process.exit(0)
  })
}
