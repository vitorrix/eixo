import { el, svgEl, mount } from '../../shared/utils/dom.js'
import { getCurrentProfile, can } from '../../auth/session.js'
import { maskPhone, brl, relativeTime, toNumero, shortDate } from '../../shared/utils/formatters.js'
import { whatsappLink, whatsappIcon } from '../../shared/utils/whatsapp.js'
import { abrirDetalhesModal, tornarLinhaClicavel } from '../../shared/components/DetalhesModal.js'
import { subscribeAniversariantes } from '../clientes/service.js'
import { subscribeBotStatus } from '../configuracoes/service.js'
import { subscribeFinanceiro } from '../financeiro/service.js'
import { subscribeTarefas } from '../tarefas/service.js'
import { subscribeDesejos, subscribeEstoque } from '../desejos/service.js'
import { compararDesejo, rotuloDesejo, rotuloUnidade, mensagemAviso } from '../../shared/utils/desejos.js'
import { subscribeVendasEntregues, marcarPosVendaFeito, reabrirPosVenda, registrarPosVendaWhatsapp } from '../vendas/service.js'
import { openModal } from '../../shared/components/Modal.js'
import { toastError } from '../../shared/components/Toast.js'
import { buildTarefasWidget } from './tarefasWidget.js'
import { subscribeApplecare } from '../applecare/service.js'
import { situacao as situacaoApplecare, diasAteVencimento, usdPorMes, brlDeUsd, usd } from '../applecare/regras.js'
import { abrirCobrancaModal, linkCobranca } from '../applecare/cobranca.js'
import { buscarCotacaoDolar } from '../../shared/utils/cotacao.js'
import { nowMonth, monthKey, monthLabel, shiftMonth } from '../../shared/utils/month.js'
import { isoLocal } from '../../shared/utils/periodo.js'
import { collection, query, where, getCountFromServer, getDocs, getDoc, doc, onSnapshot } from 'firebase/firestore'
import { comContatoVivo } from '../../shared/utils/nomeVivo.js'
import { db } from '../../firebase.js'

const MODULE_CARDS = [
  { label: 'Busca',        sub: 'Preços dos fornecedores', path: '/busca',         color: '#8b5cf6', icon: 'busca'        },
  { label: 'Pedidos',      sub: 'Gerenciar pedidos',       path: '/pedidos',       color: '#6366f1', icon: 'pedidos'      },
  { label: 'Clientes',     sub: 'Cadastro de clientes',    path: '/clientes',      color: '#10B981', icon: 'clientes'     },
  { label: 'Fornecedores', sub: 'Cadastro de fornecedores',path: '/fornecedores',  color: '#f59e0b', icon: 'fornecedores' },
  { label: 'Financeiro',   sub: 'Receitas e despesas',     path: '/financeiro',    color: '#3b82f6', icon: 'financeiro'   },
  { label: 'Produtos',     sub: 'Catálogo de produtos',    path: '/produtos',      color: '#ec4899', icon: 'produtos'     },
]

// A tela de Busca abre com o filtro de Data já preenchido com o dia da
// oferta mais recente (mostRecentDateValue em busca/list.js) — o badge "1024"
// de lá é a contagem JÁ com esse filtro aplicado, não o total da coleção.
// Reproduz a mesma conta aqui pra bater o número certinho.
function contarOfertasDoUltimoDia(docs) {
  const dataDe = o => {
    const q = o.quotedAt
    if (!q) return null
    return typeof q.toDate === 'function' ? q.toDate() : new Date(q)
  }
  let maisRecente = null
  docs.forEach(o => {
    const d = dataDe(o)
    if (d && (!maisRecente || d > maisRecente)) maisRecente = d
  })
  if (!maisRecente) return docs.length
  const inicioDoDia = new Date(maisRecente.getFullYear(), maisRecente.getMonth(), maisRecente.getDate())
  return docs.filter(o => { const d = dataDe(o); return d && d >= inicioDoDia }).length
}

const STAT_CARDS = [
  { label: 'Clientes', collection: 'clientes', color: '#10B981', path: '/clientes', sub: 'registros'  },
  { label: 'Pedidos',  collection: 'pedidos',  color: '#6366f1', path: '/pedidos',  sub: 'este mês'   },
  // ofertas não aceita getCountFromServer (a regra de leitura usa get(), que
  // agregação não suporta) — busca os documentos uma vez só, igual ao número
  // que já aparece no menu Busca, sem manter um listener aberto no Dashboard.
  { label: 'Busca', color: '#8b5cf6', path: '/busca', sub: 'ofertas da última lista',
    count: () => getDocs(collection(db, 'ofertas')).then(snap => contarOfertasDoUltimoDia(snap.docs.map(d => d.data()))) },
]

const ICON_PATHS = {
  pedidos:      ['M21 16V8a2 2 0 00-1-1.73l-7-4a2 2 0 00-2 0l-7 4A2 2 0 003 8v8a2 2 0 001 1.73l7 4a2 2 0 002 0l7-4A2 2 0 0021 16z','M3.27 6.96L12 12.01l8.73-5.05M12 22.08V12'],
  clientes:     ['M20 21v-2a4 4 0 00-4-4H8a4 4 0 00-4 4v2','M12 11a4 4 0 100-8 4 4 0 000 8z'],
  fornecedores: ['M3 9l9-7 9 7v11a2 2 0 01-2 2H5a2 2 0 01-2-2z','M9 22V12h6v10'],
  financeiro:   ['M12 2v20M17 5H9.5a3.5 3.5 0 100 7h5a3.5 3.5 0 110 7H6'],
  produtos:     ['M20.59 13.41l-7.17 7.17a2 2 0 01-2.83 0L2 12V2h10l8.59 8.59a2 2 0 010 2.82z','M7 7h.01'],
  busca:        ['M11 19a8 8 0 100-16 8 8 0 000 16z','M21 21l-4.35-4.35'],
}

function buildIcon(key, color) {
  const paths = ICON_PATHS[key] || []
  const svg = svgEl('svg', {
    viewBox: '0 0 24 24', fill: 'none', stroke: color,
    'stroke-width': '1.75', 'stroke-linecap': 'round', 'stroke-linejoin': 'round',
    width: '22', height: '22',
  })
  for (const d of paths) svg.appendChild(svgEl('path', { d }))
  return svg
}

// ── Mural de Recados ──────────────────────────────────────────────────
// Feed único de avisos do dia — hoje só aniversariantes (dados reais), mas
// já preparado para os próximos tipos que vão vir do módulo Financeiro
// quando ele existir de verdade (contas a pagar/receber). Cada tipo tem
// sua cor+ícone; a estrutura do card é sempre a mesma pra ficar uniforme
// com o resto do dashboard, em vez do quadro amarelo isolado que existia.
const RECADO_TIPOS = {
  aniversario: { color: '#f59e0b', paths: ['M20 12v10H4V12', 'M2 7h20v5H2z', 'M12 22V7', 'M12 7H7.5a2.5 2.5 0 010-5C11 2 12 7 12 7z', 'M12 7h4.5a2.5 2.5 0 000-5C13 2 12 7 12 7z'] },
  recebimento: { color: '#10B981', paths: ['M12 22a10 10 0 100-20 10 10 0 000 20z', 'M8 12l4 4 4-4', 'M12 8v8'] },
  pagamento:   { color: '#d93025', paths: ['M12 22a10 10 0 100-20 10 10 0 000 20z', 'M16 12l-4-4-4 4', 'M12 16V8'] },
  aviso:       { color: '#3b82f6', paths: ['M18 8A6 6 0 006 8c0 7-3 9-3 9h18s-3-2-3-9', 'M13.73 21a2 2 0 01-3.46 0'] },
  alerta:      { color: '#d93025', paths: ['M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z', 'M12 9v4', 'M12 17h.01'] },
  desejo:      { color: '#ec4899', paths: ['M20.84 4.61a5.5 5.5 0 00-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 00-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 000-7.78z'] },
  applecare:   { color: '#0ea5e9', paths: ['M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z', 'M9 12l2 2 4-4'] },
  posvenda:    { color: '#8b5cf6', paths: ['M21 16V8a2 2 0 00-1-1.73l-7-4a2 2 0 00-2 0l-7 4A2 2 0 003 8v8a2 2 0 001 1.73l7 4a2 2 0 002 0l7-4A2 2 0 0021 16z', 'M3.27 6.96L12 12.01l8.73-5.05M12 22.08V12'] },
}

function buildRecadoIcon(tipo) {
  const cfg = RECADO_TIPOS[tipo] || RECADO_TIPOS.aviso
  const svg = svgEl('svg', {
    viewBox: '0 0 24 24', fill: 'none', stroke: cfg.color,
    'stroke-width': '1.75', 'stroke-linecap': 'round', 'stroke-linejoin': 'round',
    width: '18', height: '18',
  })
  for (const d of cfg.paths) svg.appendChild(svgEl('path', { d }))
  return svg
}

// onClick (hoje só usado pelo recado de pós-venda) abre um card de consulta
// com mais detalhes — tornarLinhaClicavel já ignora clique em botão/link
// dentro do item, então não conflita com o "Feito ✓" ao lado.
function muralItem({ tipo, titulo, detalhe, action, onClick }) {
  const cfg = RECADO_TIPOS[tipo] || RECADO_TIPOS.aviso
  const row = el('div', { class: 'mural-item' },
    el('div', { class: 'mural-item-icon', style: `background:${cfg.color}1a` }, buildRecadoIcon(tipo)),
    el('div', { class: 'mural-item-body' },
      el('div', { class: 'mural-item-title' }, titulo),
      detalhe ? el('div', { class: 'mural-item-detalhe' }, detalhe) : null,
    ),
    action,
  )
  if (onClick) tornarLinhaClicavel(row, onClick)
  return row
}

function buildMuralEmptyIcon() {
  const svg = svgEl('svg', {
    viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
    'stroke-width': '1.5', 'stroke-linecap': 'round', 'stroke-linejoin': 'round',
    width: '28', height: '28',
  })
  svg.appendChild(svgEl('path', { d: 'M22 11.08V12a10 10 0 11-5.93-9.14' }))
  svg.appendChild(svgEl('path', { d: 'M22 4L12 14.01l-3-3' }))
  return svg
}

// O bot grava um "estou vivo" a cada 5min. Passou de 15min sem sinal, tratamos
// como fora do ar — cobre os casos em que ele não conseguiria avisar nada
// (processo morto, máquina desligada, internet caída).
const BOT_SEM_SINAL_MS = 15 * 60 * 1000

// Vira um recado de alerta, ou null quando está tudo certo. Status ausente
// (bot nunca gravou) também não alerta — evita alarme falso antes do primeiro
// deploy do heartbeat.
function recadoBotStatus(status) {
  if (!status) return null

  const atualizadoEm = status.atualizadoEm?.toDate?.()

  if (status.conectado === false) {
    return {
      tipo: 'alerta',
      titulo: 'Bot do WhatsApp fora do ar',
      detalhe: status.motivo || 'Precisa parear de novo pelo QR code.',
    }
  }

  if (atualizadoEm && Date.now() - atualizadoEm.getTime() > BOT_SEM_SINAL_MS) {
    return {
      tipo: 'alerta',
      titulo: 'Bot do WhatsApp sem sinal',
      detalhe: `Último sinal ${relativeTime(atualizadoEm)}. As listas dos fornecedores podem não estar entrando.`,
    }
  }

  // Conectado e pulsando, mas caindo demais. É o caso que passou despercebido
  // até 21/07/26: pelos dois testes acima o bot parecia saudável enquanto
  // reconectava sem parar e perdia lista.
  if (status.instavel) {
    return {
      tipo: 'alerta',
      titulo: 'Bot do WhatsApp instável',
      detalhe: `${status.quedasRecentes} quedas na última hora. Está conectado, mas as listas podem estar entrando pela metade.`,
    }
  }

  return null
}

// tipo: 'pagar' | 'receber' — aba do Financeiro que deve abrir. O router é
// hash puro (sem query string), então a escolha vai por sessionStorage e o
// Financeiro lê e limpa no início (ver FINANCEIRO_TIPO_KEY em financeiro/list.js).
function detalharAction(tipo) {
  const link = el('a', { href: '#/financeiro', class: 'mural-item-action mural-item-action-text' }, 'Detalhar')
  link.addEventListener('click', () => {
    try { sessionStorage.setItem('eixo:financeiroTipo', tipo) } catch { /* sem sessionStorage: abre na aba padrão */ }
  })
  return link
}

// Domingo da semana corrente (segunda como início), pra somar "o que vence
// essa semana" olhando pra frente a partir de hoje — diferente do preset
// "Esta semana" dos relatórios, que olha pra trás (do início da semana até
// hoje). Aqui é o oposto: de hoje até o fim da semana.
function fimDaSemana(hoje = new Date()) {
  const dow = (hoje.getDay() + 6) % 7 // 0 = segunda
  const d = new Date(hoje)
  d.setDate(d.getDate() + (6 - dow))
  return d
}

// Pagamentos/recebimentos ainda não liquidados com vencimento hoje ou nesta
// semana (de hoje até domingo) — o que realmente precisa de atenção agora,
// não o histórico do mês inteiro.
function recadosFinanceiro(lancamentos) {
  const hoje = new Date()
  const hojeISO = isoLocal(hoje)
  const fimSemanaISO = isoLocal(fimDaSemana(hoje))

  let pagarHoje = 0, receberHoje = 0, pagarSemana = 0, receberSemana = 0
  lancamentos.forEach(l => {
    if (l.liquidado) return
    const venc = l.dataVencimento
    if (!venc || venc > fimSemanaISO) return
    const valor = toNumero(l.valor)
    if (venc === hojeISO) {
      if (l.tipo === 'pagar') pagarHoje += valor
      else if (l.tipo === 'receber') receberHoje += valor
    }
    if (venc >= hojeISO) {
      if (l.tipo === 'pagar') pagarSemana += valor
      else if (l.tipo === 'receber') receberSemana += valor
    }
  })

  const recados = []
  if (pagarHoje > 0) {
    recados.push({ tipo: 'pagamento', titulo: `Você tem ${brl(pagarHoje)} em pagamentos para hoje`, detalhe: 'Vencimento hoje, ainda não pago.', action: detalharAction('pagar') })
  }
  if (receberHoje > 0) {
    recados.push({ tipo: 'recebimento', titulo: `Você tem ${brl(receberHoje)} para receber hoje`, detalhe: 'Vencimento hoje, ainda não recebido.', action: detalharAction('receber') })
  }
  if (pagarSemana > pagarHoje) {
    recados.push({ tipo: 'pagamento', titulo: `${brl(pagarSemana)} em pagamentos essa semana`, detalhe: 'Total a pagar até domingo (inclui o de hoje).', action: detalharAction('pagar') })
  }
  if (receberSemana > receberHoje) {
    recados.push({ tipo: 'recebimento', titulo: `${brl(receberSemana)} a receber essa semana`, detalhe: 'Total a receber até domingo (inclui o de hoje).', action: detalharAction('receber') })
  }
  return recados
}

function diasDesde(timestamp) {
  const date = timestamp?.toDate ? timestamp.toDate() : null
  if (!date) return null
  return Math.floor((Date.now() - date.getTime()) / 86400000)
}

function posVendaAction(vendaId) {
  const btn = el('button', { type: 'button', class: 'mural-item-action mural-item-action-text' }, 'Feito ✓')
  btn.addEventListener('click', async () => {
    btn.disabled = true
    try {
      await marcarPosVendaFeito(vendaId)
    } catch (err) {
      console.error('Erro ao marcar pós-venda como feito:', err)
      btn.disabled = false
    }
  })
  return btn
}

const ENTREGA_LABELS_POSVENDA = {
  aguardando: 'Aguardando',
  retirada:   '🏠 Retirada',
  motoboy:    '🏍️ Motoboy',
  correio:    '✈️ Correio',
  entregue:   '✅ Entregue',
}

// Card de consulta (só leitura) por trás do recado de pós-venda no Mural —
// mesmo componente de detalhes usado em Vendas/Pedidos/Compras
// (shared/components/DetalhesModal.js), sem os botões de ação (editar/
// recibo), que dependem de catálogo/cliente carregados que o Dashboard não
// tem em memória — pra isso, "Ver em Vendas" no módulo de verdade.
function abrirDetalhesVendaPosVenda(v) {
  const itens = Array.isArray(v.itens) && v.itens.length
    ? v.itens
    : (v.produto ? [{ produto: v.produto, valor: toNumero(v.valorVenda) }] : [])
  const produtoValor = itens.length > 1
    ? el('div', {}, ...itens.map(it => el('div', {}, `${it.produto} — ${brl(toNumero(it.valor))}`)))
    : (itens[0]?.produto || '—')
  const dataVenda    = v.criadoEm?.toDate    ? shortDate(isoLocal(v.criadoEm.toDate()))    : '—'
  const dataEntrega  = v.dataEntrega?.toDate ? shortDate(isoLocal(v.dataEntrega.toDate())) : '—'

  abrirDetalhesModal({
    title: 'Detalhes da Venda',
    campos: [
      ['Cliente', v.cliente || '—'],
      ['Data da venda', dataVenda],
      ['Produto', produtoValor],
      ['Valor', brl(toNumero(v.valorVenda))],
      ['Forma de pagamento', v.formaPagamento || '—'],
      ['Entrega', ENTREGA_LABELS_POSVENDA[v.statusEntrega] || v.statusEntrega || '—'],
      ['Data de entrega', dataEntrega],
      ['Recibo', v.reciboEmitido ? 'Enviado' : 'Não enviado'],
    ],
  })
}

// Nome do aparelho pro texto da mensagem: só os aparelhos da venda (nunca
// acessório/serviço), sem cor ("iPhone 17 Pro Max 256GB · azul" -> "iPhone 17
// Pro Max 256GB") e sem "S/N". Venda avulsa não tem itens[], usa v.produto.
function aparelhosDaVenda(v) {
  const nomes = (v.itens || [])
    .filter(it => (it.tipo || 'produto') === 'produto')
    .map(it => it.produto)
  if (!nomes.length && v.produto) nomes.push(v.produto)
  return nomes
    .map(n => (n || '').split(' · ')[0].replace(/\s*S\/N\b/i, '').trim())
    .filter(Boolean)
}

// Mensagem-padrão de pós-venda — abre a conversa no WhatsApp com o texto já
// escrito (wa.me); quem revisa/edita e envia é o Vitor, no WhatsApp dele.
function mensagemPosVenda(nomeCliente, aparelhos, nomeRemetente, generoRemetente) {
  const cliente = (nomeCliente || '').trim().split(' ')[0]
  const remetente = (nomeRemetente || '').trim().split(' ')[0]
  // Artigo vem do campo "Gênero" do cadastro de usuário; sem ele, frase neutra
  // (não adivinha pelo nome).
  const artigo = generoRemetente === 'f' ? 'a' : generoRemetente === 'm' ? 'o' : ''
  const quem = !remetente ? 'Aqui é da Baruk.'
    : artigo ? `Aqui é ${artigo} ${remetente}, da Baruk.`
    : `Meu nome é ${remetente}, da Baruk.`
  const objeto = aparelhos.length ? `com o seu ${aparelhos.join(' e o seu ')}` : 'com a sua compra'
  return `Olá${cliente ? ', ' + cliente : ''}! Tudo bem? ${quem} `
    + `Passando para saber como está a sua experiência ${objeto}. `
    + 'Está tudo certo? Se precisar de qualquer coisa, é só chamar por aqui. Um abraço!'
}

function posVendaWhatsappLink(v, cliente) {
  if (!cliente?.phone) return null
  return whatsappLink(cliente.phone, cliente.phoneCountry, mensagemPosVenda(v.cliente, aparelhosDaVenda(v), getCurrentProfile()?.name, getCurrentProfile()?.genero))
}

function posVendaWhatsappBtn(v, cliente, title = 'Enviar mensagem de pós-venda no WhatsApp') {
  const link = posVendaWhatsappLink(v, cliente)
  if (!link) return null
  const a = el('a', { href: link, target: '_blank', rel: 'noopener', class: 'mural-item-action', title }, whatsappIcon())
  // Só registra que a conversa foi aberta (não dá pra saber se foi enviada).
  a.addEventListener('click', () => {
    registrarPosVendaWhatsapp(v.id).catch(err => console.error('Erro ao registrar abertura do WhatsApp:', err))
  })
  return a
}

function posVendaActions(v, cliente) {
  return el('div', { class: 'mural-item-actions' }, posVendaWhatsappBtn(v, cliente), posVendaAction(v.id))
}

function tsDia(ts) {
  return ts?.toDate ? shortDate(isoLocal(ts.toDate())) : null
}

// Lista dos pós-vendas já marcados como feitos (últimos 60 dias): dá pra
// desfazer um "Feito" clicado sem querer (Reabrir) e mandar/reenviar a mensagem
// quando quiser. "WhatsApp aberto" = o botão foi clicado; o sistema não sabe se
// a mensagem foi realmente enviada depois.
function abrirPosVendaConcluidos({ getVendas, getClientes, buscarClientes }) {
  const limite = Date.now() - 60 * 24 * 60 * 60 * 1000
  const lista = () => getVendas()
    .filter(v => v.posVendaFeito)
    .filter(v => (v.posVendaFeitoEm?.toDate?.() ?? v.dataEntrega?.toDate?.() ?? new Date(0)).getTime() >= limite)
    .sort((a, b) => (b.posVendaFeitoEm?.toDate?.() ?? 0) - (a.posVendaFeitoEm?.toDate?.() ?? 0))

  openModal({
    title: 'Pós-venda concluídos',
    size: 'lg',
    renderBody: (body, close) => {
      const removidos = new Set()
      const listEl = el('div', { class: 'mural-list', style: 'max-height:none' })

      function desenhar() {
        const vendas = lista().filter(v => !removidos.has(v.id))
        if (!vendas.length) {
          listEl.replaceChildren(el('p', { class: 'text-muted' }, 'Nenhum pós-venda concluído nos últimos 60 dias.'))
          return
        }
        listEl.replaceChildren(...vendas.map(v => {
          const aparelhos = aparelhosDaVenda(v).join(' + ')
          const feitoEm = tsDia(v.posVendaFeitoEm)
          const abertoEm = tsDia(v.posVendaWhatsappEm)
          const status = abertoEm
            ? el('span', { class: 'badge badge-pago' }, `WhatsApp aberto em ${abertoEm}`)
            : el('span', { class: 'badge badge-pendente' }, 'Mensagem não enviada')

          const reabrirBtn = el('button', { type: 'button', class: 'mural-item-action mural-item-action-text' }, 'Reabrir')
          reabrirBtn.addEventListener('click', async () => {
            reabrirBtn.disabled = true
            try {
              await reabrirPosVenda(v.id)
              removidos.add(v.id)
              desenhar()
            } catch (err) {
              console.error('Erro ao reabrir pós-venda:', err)
              toastError('Erro ao reabrir.')
              reabrirBtn.disabled = false
            }
          })

          const wa = posVendaWhatsappBtn(v, getClientes()[v.clienteId], abertoEm ? 'Reenviar mensagem no WhatsApp' : 'Enviar mensagem no WhatsApp')
          return el('div', { class: 'mural-item' },
            el('div', { class: 'mural-item-body' },
              el('div', { class: 'mural-item-title' }, v.cliente || 'Cliente'),
              el('div', { class: 'mural-item-detalhe' }, `${feitoEm ? 'Feito em ' + feitoEm : 'Feito'}${aparelhos ? ' · ' + aparelhos : ''}`),
              el('div', { style: 'margin-top:4px' }, status),
            ),
            el('div', { class: 'mural-item-actions' }, wa, reabrirBtn),
          )
        }))
      }

      desenhar()
      buscarClientes(lista()).then(desenhar)
      const fechar = el('button', { type: 'button', class: 'btn btn-ghost' }, 'Fechar')
      fechar.addEventListener('click', close)
      mount(body, listEl, el('div', { class: 'modal-footer' }, fechar))
    },
  })
}

// Vendas entregues há 3 dias ou mais que ainda não tiveram o pós-venda
// marcado como feito — fica no mural até alguém clicar "Feito", não some
// sozinho. dataEntrega só existe em vendas entregues depois dessa mudança
// (histórico antigo não retroage, pra não inundar o mural de recados velhos).
function recadosPosVenda(vendas, clientesPorId = {}) {
  return vendas
    .filter(v => !v.posVendaFeito && (diasDesde(v.dataEntrega) ?? -1) >= 3)
    .sort((a, b) => (a.dataEntrega?.toDate?.() ?? 0) - (b.dataEntrega?.toDate?.() ?? 0))
    .map(v => {
      const dias = diasDesde(v.dataEntrega)
      const produto = v.produto || v.itens?.[0]?.produto || ''
      return {
        tipo: 'posvenda',
        titulo: `Pós-venda: ${v.cliente || 'Cliente'}`,
        detalhe: `Entregue há ${dias} dia${dias === 1 ? '' : 's'}${produto ? ' · ' + produto : ''} — hora de dar um retorno.`,
        action: posVendaActions(v, clientesPorId[v.clienteId]),
        onClick: () => abrirDetalhesVendaPosVenda(v),
      }
    })
}

// Desejos em aberto que já têm aparelho no estoque: idêntico primeiro, depois
// semelhante. Clicar abre a Lista de Desejos; o ícone do WhatsApp avisa o cliente.
function recadosDesejos(desejos, unidades) {  // desejos já com o contato vivo (comContatoVivo)
  return desejos
    .filter(d => (d.status || 'aberto') === 'aberto')
    .map(d => ({ d, r: compararDesejo(d, unidades) }))
    .filter(({ r }) => r.identicos.length || r.semelhantes.length)
    .sort((a, b) => (b.r.identicos.length ? 1 : 0) - (a.r.identicos.length ? 1 : 0))
    .map(({ d, r }) => {
      const ident = r.identicos.length > 0
      const u = (ident ? r.identicos : r.semelhantes)[0]
      const link = whatsappLink(d.telefone, d.telefonePais, mensagemAviso(d, r))
      return {
        tipo: 'desejo',
        titulo: `Desejo: ${d.cliente || 'Cliente'}`,
        detalhe: `${ident ? 'Chegou' : 'Parecido no estoque'}: ${rotuloUnidade(u)} — queria ${rotuloDesejo(d)}.`,
        action: link ? el('a', { href: link, target: '_blank', rel: 'noopener', class: 'mural-item-action', title: 'Avisar no WhatsApp' }, whatsappIcon()) : null,
        onClick: () => { window.location.hash = '/desejos' },
      }
    })
}

// Apple Care+: contratos de cliente com cobrança vencendo em até 3 dias (ou já
// vencida sem baixa) viram recado de cobrança, com WhatsApp pronto e "Recebi";
// contratos sem responsável viram um alerta único (dinheiro saindo do cartão
// sem ninguém reembolsando). Contrato próprio (Baruk) nunca cobra ninguém.
function recadosApplecare(contratos, cotacao) {
  const recados = []
  const semDono = contratos.filter(c => situacaoApplecare(c) === 'sem-responsavel')
  if (semDono.length) {
    const total = semDono.reduce((s, c) => s + usdPorMes(c), 0)
    recados.push({
      tipo: 'alerta',
      titulo: `Apple Care sem responsável (${semDono.length})`,
      detalhe: `${semDono.map(c => c.aparelho).join(', ')} — ${usd(total)}/mês saindo do cartão sem ninguém pagando.`,
      onClick: () => { window.location.hash = '/applecare' },
    })
  }
  contratos
    .filter(c => ['a-cobrar', 'atrasado'].includes(situacaoApplecare(c)))
    .sort((a, b) => diasAteVencimento(a) - diasAteVencimento(b))
    .forEach(c => {
      const dias = diasAteVencimento(c)
      const quando = dias < 0 ? `atrasado há ${-dias} dia${dias === -1 ? '' : 's'}` : dias === 0 ? 'vence hoje' : `vence em ${dias} dia${dias === 1 ? '' : 's'}`
      const valor = cotacao ? ` ≈ ${brl(brlDeUsd(c.valorUsd, cotacao))}` : ''
      const link = cotacao ? linkCobranca(c, cotacao) : null
      const recebi = el('button', { type: 'button', class: 'mural-item-action mural-item-action-text' }, 'Recebi ✓')
      recebi.addEventListener('click', () => abrirCobrancaModal(c))
      recados.push({
        tipo: dias < 0 ? 'alerta' : 'applecare',
        titulo: `Cobrar Apple Care: ${c.responsavel || 'cliente'}`,
        detalhe: `${c.aparelho} · ${quando} (${shortDate(c.proximaCobranca)}) · ${usd(c.valorUsd)}${valor}`,
        action: el('div', { class: 'mural-item-actions' },
          link ? el('a', { href: link, target: '_blank', rel: 'noopener', class: 'mural-item-action', title: 'Cobrar no WhatsApp' }, whatsappIcon()) : null,
          recebi),
        onClick: () => abrirCobrancaModal(c),
      })
    })
  return recados
}

function concluidosBtn(onClick) {
  const btn = el('button', { type: 'button', class: 'btn-link mural-header-link' }, 'Pós-venda concluídos')
  btn.addEventListener('click', onClick)
  return btn
}

function buildMural(recados, onConcluidos) {
  const body = recados.length
    ? el('div', { class: 'mural-list' }, ...recados.map(muralItem))
    : el('div', { class: 'mural-empty' }, buildMuralEmptyIcon(), el('p', {}, 'Tudo em dia — nenhum recado por aqui.'))

  return el('div', { class: 'mural-card' },
    el('div', { class: 'mural-header' },
      el('span', { class: 'mural-title' }, 'Mural de Recados'),
      recados.length ? el('span', { class: 'count-badge' }, String(recados.length)) : null,
      onConcluidos ? concluidosBtn(onConcluidos) : null,
    ),
    body,
  )
}

// Faturamento real dos últimos 6 meses: soma dos Recebimentos já liquidados
// (regime de caixa) por mês da data de liquidação. Mesma convenção dos
// relatórios financeiros.
function calcularFaturamento(lancamentos) {
  const meses = []
  for (let i = 5; i >= 0; i--) {
    const ym = shiftMonth(nowMonth(), -i)
    meses.push({ ym, label: monthLabel(ym).split(' ')[0], value: 0 })
  }
  const porMes = new Map(meses.map(m => [m.ym, m]))
  lancamentos.forEach(l => {
    if (l.tipo !== 'receber' || !l.liquidado) return
    const m = porMes.get(monthKey(l.dataLiquidacao))
    if (m) m.value += toNumero(l.valor)
  })
  return meses
}

function buildRevenueChart(lancamentos) {
  const dados = calcularFaturamento(lancamentos)
  const max = Math.max(...dados.map(d => d.value), 1)
  const temDados = dados.some(d => d.value > 0)

  const lastIdx = dados.length - 1

  // Variação sempre contra o mês IMEDIATAMENTE anterior ao que está em
  // destaque (não contra o mês mais recente fixo) — Abril não tem
  // comparação (fora da janela de 6 meses), por isso null.
  function calcDelta(idx) {
    if (idx <= 0) return null
    const cur = dados[idx], prev = dados[idx - 1]
    if (!(prev.value > 0)) return null
    return Math.round(((cur.value - prev.value) / prev.value) * 100)
  }

  const headlineValue = el('span', { class: 'chart-headline-value' }, brl(dados[lastIdx].value))
  const headlineDelta = el('span', { class: 'chart-headline-delta' })
  const headlineLabel = el('span', { class: 'chart-headline-label' }, dados[lastIdx].label)

  function renderDelta(pct) {
    if (pct === null) { headlineDelta.className = 'chart-headline-delta'; headlineDelta.textContent = ''; return }
    headlineDelta.className = `chart-headline-delta ${pct >= 0 ? 'up' : 'down'}`
    headlineDelta.textContent = `${pct >= 0 ? '▲' : '▼'} ${Math.abs(pct)}%`
  }

  function showMonth(idx) {
    const d = dados[idx]
    headlineValue.textContent = brl(d.value)
    headlineLabel.textContent = d.label
    renderDelta(calcDelta(idx))
  }
  function resetHeadline() { showMonth(lastIdx) }
  renderDelta(calcDelta(lastIdx))

  const barCols = dados.map((d, idx) => {
    const fill = el('div', { class: 'chart-bar-fill' })
    fill.style.height = `${Math.round((d.value / max) * 100)}%`
    const bar = el('div', { class: 'chart-bar' }, fill)
    const col = el('div', { class: 'chart-bar-col' }, bar)
    col.addEventListener('mouseenter', () => showMonth(idx))
    col.addEventListener('mouseleave', resetHeadline)
    return col
  })

  const axisLabels = dados.map(d => el('span', { class: 'chart-axis-label' }, d.label))

  return el('div', { class: 'chart-card' },
    el('div', { class: 'chart-header' },
      el('span', { class: 'chart-title' }, 'Faturamento'),
      el('span', { class: 'chart-subtitle' }, 'últimos 6 meses')
    ),
    el('div', { class: 'chart-headline' }, headlineValue, headlineDelta, headlineLabel),
    el('div', { class: 'chart-plot' }, ...barCols),
    el('div', { class: 'chart-axis-row' }, ...axisLabels),
    temDados
      ? null
      : el('p', { class: 'chart-note' }, 'Nenhum recebimento liquidado nos últimos 6 meses.')
  )
}

export function render(container) {
  const profile = getCurrentProfile()
  const name = (profile?.name || profile?.email || '').split(' ')[0]

  const greeting = el('h2', {})
  greeting.textContent = `Olá, ${name}!`
  const sub = el('p', { class: 'text-muted' }, 'Bem-vindo ao Eixo. Selecione um módulo para começar.')

  // Stat cards
  const today = new Date()
  const yy = today.getFullYear()
  const mm = String(today.getMonth() + 1).padStart(2, '0')
  const mesStart = `${yy}-${mm}-01`
  const mesEnd   = `${yy}-${mm}-31`

  const statCards = STAT_CARDS.map(s => {
    const valueEl = el('div', { class: 'stat-card-value' }, '—')
    const card = el('div', { class: 'stat-card' },
      el('div', { class: 'stat-card-accent', style: `background:${s.color}` }),
      el('div', { class: 'stat-card-body' },
        el('div', { class: 'stat-card-label' }, s.label),
        valueEl,
        el('div', { class: 'stat-card-sub' }, s.sub)
      )
    )
    card.addEventListener('click', () => { window.location.hash = s.path })

    if (s.count) {
      s.count().then(n => { valueEl.textContent = n }).catch(() => { valueEl.textContent = '?' })
      return card
    }

    const col = collection(db, s.collection)
    const q = s.collection === 'pedidos'
      ? query(col, where('dataContato', '>=', mesStart), where('dataContato', '<=', mesEnd))
      : col

    getCountFromServer(q)
      .then(snap => { valueEl.textContent = snap.data().count })
      .catch(() => { valueEl.textContent = '?' })

    return card
  })

  const muralWrap = el('div', { class: 'mural-wrap' })

  // Module shortcut cards
  const moduleCards = MODULE_CARDS.map(m => {
    const wrap = el('div', { class: 'dash-card-icon-wrap', style: `background:${m.color}1a` },
      buildIcon(m.icon, m.color)
    )
    const card = el('div', { class: 'dash-card' },
      wrap,
      el('div', {},
        el('div', { class: 'dash-card-label' }, m.label),
        el('div', { class: 'dash-card-sub' }, m.sub)
      )
    )
    card.addEventListener('click', () => { window.location.hash = m.path })
    return card
  })

  const chartWrap = el('div', { class: 'chart-wrap' })
  const tarefasWrap = el('div', { class: 'tarefa-widget-wrap' })

  mount(container,
    el('div', { class: 'page-header' }, greeting, sub),
    el('div', { class: 'dashboard-section' },
      el('p', { class: 'section-label' }, 'Acesso rápido'),
      el('div', { class: 'dashboard-cards' }, ...moduleCards),
    ),
    el('div', { class: 'dashboard-section' }, tarefasWrap),
    el('div', { class: 'dashboard-section stat-cards' }, ...statCards),
    el('div', { class: 'dashboard-section dashboard-row' }, muralWrap, chartWrap)
  )

  let lancamentos = []

  const unsubFinanceiro = subscribeFinanceiro(
    list => { lancamentos = list; mount(chartWrap, buildRevenueChart(list)); renderMural() },
    () => mount(chartWrap, buildRevenueChart([]))
  )

  // O Mural junta quatro fontes assíncronas (financeiro + pós-venda +
  // aniversariantes + status do bot); cada uma guarda seu estado e redesenha
  // o conjunto quando muda. Ordem: alerta do bot (operacional, urgente) →
  // pagamentos/recebimentos (dinheiro, prazo curto) → pós-venda (relacionamento,
  // sem prazo rígido) → aniversário (não urgente). Tarefas tem bloco próprio
  // no Dashboard (tarefasWrap), não entra mais aqui.
  let aniversariantes = []
  let botStatus = null
  let vendasEntregues = []
  let desejos = []
  let estoque = []
  let applecare = []
  let cotacaoDolar = null
  // Telefone do cliente pro botão de WhatsApp do pós-venda — buscado só dos
  // clientes com pós-venda pendente, uma vez por id (falha de permissão/rede
  // só deixa o recado sem o botão).
  const clientesPorId = {}
  const clientesBuscados = new Set()

  function buscarClientes(vendas) {
    const promessas = vendas
      .filter(v => v.clienteId && !clientesBuscados.has(v.clienteId))
      .map(v => {
        clientesBuscados.add(v.clienteId)
        return getDoc(doc(db, 'clientes', v.clienteId))
          .then(snap => { if (snap.exists()) clientesPorId[v.clienteId] = snap.data() })
          .catch(err => console.error('Erro ao buscar cliente do pós-venda:', err))
      })
    return Promise.all(promessas)
  }

  // Contato vivo de Desejos e Apple Care: nome/telefone do cadastro do cliente
  // (um listener por cliente envolvido), não a cópia gravada no desejo/contrato.
  const contatosVivos = new Map()
  const contatosUnsub = new Map()
  function acompanharContatos(registros) {
    registros.forEach(r => {
      if (!r.clienteId || contatosUnsub.has(r.clienteId)) return
      contatosUnsub.set(r.clienteId, onSnapshot(doc(db, 'clientes', r.clienteId),
        snap => {
          if (snap.exists()) contatosVivos.set(r.clienteId, snap.data()); else contatosVivos.delete(r.clienteId)
          renderMural()
        },
        err => console.error('Erro ao acompanhar o cliente do recado:', err)))
    })
  }

  function carregarClientesPosVenda() {
    buscarClientes(vendasEntregues.filter(v => !v.posVendaFeito)).then(renderMural)
  }

  function renderMural() {
    const recados = []
    const alertaBot = recadoBotStatus(botStatus)
    if (alertaBot) recados.push(alertaBot)

    recados.push(...recadosFinanceiro(lancamentos))
    recados.push(...recadosDesejos(desejos.map(d => comContatoVivo(d, contatosVivos)), estoque))
    recados.push(...recadosApplecare(applecare.map(c => comContatoVivo(c, contatosVivos, 'responsavel')), cotacaoDolar))
    recados.push(...recadosPosVenda(vendasEntregues, clientesPorId))

    aniversariantes.forEach(c => {
      const phone = c.phone || ''
      const primeiroNome = (c.name || '').split(' ')[0]
      // Data de nascimento é opcional (cliente pode ter só o dia/mês salvo,
      // sem ano) — sem ela não dá pra calcular idade, só mostra "Aniversário hoje".
      const anoNascimento = c.birthdate ? parseInt(c.birthdate.slice(0, 4), 10) : null
      const idade = anoNascimento ? new Date().getFullYear() - anoNascimento : null
      const link = whatsappLink(phone, c.phoneCountry, `Feliz aniversário, ${primeiroNome}! 🎉 Um abraço da equipe Baruk Technology.`)
      const action = link
        ? el('a', { href: link, target: '_blank', rel: 'noopener', class: 'mural-item-action', title: 'Parabenizar no WhatsApp' }, whatsappIcon())
        : null
      recados.push({
        tipo: 'aniversario',
        titulo: c.name,
        detalhe: `${idade ? `Faz ${idade} anos hoje` : 'Aniversário hoje'}${phone ? ' · ' + maskPhone(phone) : ''}`,
        action,
      })
    })

    mount(muralWrap, buildMural(recados, () => abrirPosVendaConcluidos({
      getVendas: () => vendasEntregues,
      getClientes: () => clientesPorId,
      buscarClientes,
    })))
  }

  const unsubBirthday = subscribeAniversariantes(lista => {
    aniversariantes = lista
    renderMural()
  })

  const unsubBotStatus = subscribeBotStatus(
    status => { botStatus = status; renderMural() },
    err => console.error('Erro ao acompanhar o status do bot:', err)
  )

  const unsubTarefas = subscribeTarefas(
    lista => { mount(tarefasWrap, buildTarefasWidget(lista, profile?.uid)) },
    err => console.error('Erro ao acompanhar tarefas:', err)
  )

  const unsubVendasEntregues = subscribeVendasEntregues(
    lista => { vendasEntregues = lista; renderMural(); carregarClientesPosVenda() },
    err => console.error('Erro ao acompanhar vendas entregues:', err)
  )

  // Desejos x estoque: só pra quem pode ver Clientes (de onde vêm os desejos);
  // sem permissão de Compras o estoque vem vazio e nenhum aviso aparece.
  const podeDesejos = can('clientes', 'view')
  const unsubDesejos = podeDesejos ? subscribeDesejos(
    lista => { desejos = lista; acompanharContatos(lista.filter(d => (d.status || 'aberto') === 'aberto')); renderMural() },
    err => console.error('Erro ao acompanhar desejos:', err)
  ) : null
  const unsubEstoque = podeDesejos ? subscribeEstoque(
    lista => { estoque = lista; renderMural() },
    err => console.error('Erro ao acompanhar o estoque:', err)
  ) : null

  // Apple Care+: só o master (dado financeiro do dono). A cotação do dólar é
  // renovada junto com a revisão por tempo abaixo.
  const podeApplecare = can('applecare', 'view')
  const unsubApplecare = podeApplecare ? subscribeApplecare(
    lista => { applecare = lista; acompanharContatos(lista.filter(c => c.responsavelTipo === 'cliente' && c.status !== 'cancelado')); renderMural() },
    err => console.error('Erro ao acompanhar o Apple Care:', err)
  ) : null
  const atualizarCotacao = () => buscarCotacaoDolar().then(v => { if (v !== cotacaoDolar) { cotacaoDolar = v; renderMural() } })
  if (podeApplecare) atualizarCotacao()

  // O alerta é por tempo decorrido ("sem sinal há 15min"), então precisa ser
  // reavaliado mesmo sem evento novo do Firestore — senão a tela fica dizendo
  // que está tudo bem enquanto o sinal envelhece.
  const revisaoStatus = setInterval(() => { renderMural(); if (podeApplecare) atualizarCotacao() }, 60 * 1000)

  return () => {
    unsubBirthday?.()
    unsubFinanceiro?.()
    unsubBotStatus?.()
    unsubTarefas?.()
    unsubVendasEntregues?.()
    unsubDesejos?.()
    unsubEstoque?.()
    unsubApplecare?.()
    contatosUnsub.forEach(u => u())
    clearInterval(revisaoStatus)
  }
}
