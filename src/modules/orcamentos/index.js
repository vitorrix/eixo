import { el, mount } from '../../shared/utils/dom.js'
import { createSortableHead } from '../../shared/components/SortableHead.js'
import { db } from '../../firebase.js'
import { collection, getDocs, query, orderBy } from 'firebase/firestore'
import { createAutocomplete } from '../../shared/components/Autocomplete.js'
import { openModal } from '../../shared/components/Modal.js'
import { toolbarCard, searchWithIcon } from '../../shared/components/ToolbarCard.js'
import { createOrcamento, subscribeOrcamentos, updateMensagemOrcamento } from './service.js'
import { can } from '../../auth/session.js'
import { maskCPF, maskCNPJ, fullDate } from '../../shared/utils/formatters.js'
import { validateCPF, validateCNPJ } from '../../shared/utils/validators.js'
import { montarEmpresa, criarBotaoImprimir } from '../../shared/components/Recibo.js'
import { montarDadosOrcamentoPdf, renderOrcamentoPdfPreview } from '../../shared/components/OrcamentoPdf.js'
import { getEmpresa, getTabelaTroca } from '../configuracoes/service.js'
import { toastError, toastSuccess } from '../../shared/components/Toast.js'
import { isoLocal } from '../../shared/utils/periodo.js'

function R(v) {
  if (!v || isNaN(v)) return 'R$ 0,00'
  return v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

const TX = [null,
  {v:3.17,p:0},    {v:2.75,p:1.70}, {v:2.75,p:2.55},
  {v:2.75,p:3.40}, {v:2.75,p:4.25}, {v:2.75,p:5.10},
  {v:2.59,p:5.95}, {v:2.59,p:6.80}, {v:2.59,p:7.65},
  {v:2.59,p:8.50}, {v:2.59,p:9.35}, {v:2.59,p:10.20},
  {v:2.89,p:11.05}, {v:2.89,p:11.90}, {v:2.89,p:12.75},
  {v:2.89,p:13.60}, {v:2.89,p:14.45}, {v:2.89,p:15.30},
]
const MAX_PARCELAS = TX.length - 1 // 18x — confirmado com a taxa real da adquirente (13x-18x sobem pra 2,89% "na hora")

function cobrar(liq, n) {
  const t = TX[n]
  return liq / (1 - (t.v + t.p) / 100)
}

// Leque completo 1x-18x pro PDF (quem recebe quer ver todas as opções, não
// só a selecionada na tela).
function todasOpcoesParcelamento(base) {
  const opcoes = []
  for (let n = 1; n <= MAX_PARCELAS; n++) {
    const valorTotal = cobrar(base, n)
    opcoes.push({ n, valorTotal, valorParcela: valorTotal / n })
  }
  return opcoes
}

// ── Product data ──────────────────────────────────────────────────
const NOVOS = [
  { group: 'iPhone 17', items: [
    { label: 'iPhone 17 256GB', price: 5590 },
    { label: 'iPhone 17 512GB', price: 0 },
    { label: 'iPhone 17 Air 256GB', price: 6190 },
    { label: 'iPhone 17 Air 512GB', price: 6790 },
    { label: 'iPhone 17 Pro 256GB', price: 7550 },
    { label: 'iPhone 17 Pro 512GB', price: 9090 },
    { label: 'iPhone 17 Pro 1TB', price: 10290 },
    { label: 'iPhone 17 Pro Max 256GB', price: 8190 },
    { label: 'iPhone 17 Pro Max 512GB', price: 9590 },
    { label: 'iPhone 17 Pro Max 1TB', price: 11290 },
    { label: 'iPhone 17 Pro Max 2TB', price: 13290 },
  ]},
  { group: 'iPhone 16', items: [
    { label: 'iPhone 16e 128GB', price: 4150 },
    { label: 'iPhone 16e 256GB', price: 4700 },
    { label: 'iPhone 16e 512GB', price: 0 },
    { label: 'iPhone 16 128GB', price: 4890 },
    { label: 'iPhone 16 256GB', price: 5250 },
    { label: 'iPhone 16 512GB', price: 0 },
    { label: 'iPhone 16 Pro 128GB', price: 6150 },
    { label: 'iPhone 16 Pro 256GB', price: 0 },
    { label: 'iPhone 16 Pro 512GB', price: 7150 },
    { label: 'iPhone 16 Pro Max 256GB', price: 7690 },
    { label: 'iPhone 16 Pro Max 512GB', price: 8190 },
    { label: 'iPhone 16 Pro Max 1TB', price: 0 },
  ]},
  { group: 'iPhone 15', items: [
    { label: 'iPhone 15 128GB', price: 4650 },
    { label: 'iPhone 15 256GB', price: 0 },
    { label: 'iPhone 15 512GB', price: 0 },
  ]},
  { group: 'Apple Watch', items: [
    { label: 'Apple Watch Series 11 42MM', price: 2890 },
    { label: 'Apple Watch Series 11 46MM', price: 2990 },
    { label: 'Apple Watch Series 10 42MM', price: 0 },
    { label: 'Apple Watch Series 10 46MM', price: 2900 },
    { label: 'Apple Watch SE 3 40MM', price: 2390 },
    { label: 'Apple Watch SE 3 44MM', price: 2600 },
    { label: 'Apple Watch Ultra 2 2023 49MM', price: 4890 },
    { label: 'Apple Watch Ultra 3 Natural 49MM', price: 6290 },
    { label: 'Apple Watch Ultra 3 Black 49MM', price: 5380 },
  ]},
  { group: 'MacBook Air M1/M2', items: [
    { label: 'MacBook Neo 256GB', price: 5190 },
    { label: 'MacBook Neo 512GB', price: 5790 },
    { label: 'MacBook Air M2 256GB', price: 0 },
    { label: 'MacBook Air M2 512GB', price: 6390 },
  ]},
  { group: 'MacBook Air M3', items: [
    { label: 'MacBook Air M3 512GB 13,6"', price: 6990 },
    { label: 'MacBook Air M3 256GB 15,3"', price: 0 },
    { label: 'MacBook Air M3 512GB 15,3"', price: 7550 },
  ]},
  { group: 'MacBook Air M4', items: [
    { label: 'MacBook Air M4 256GB 13,6"', price: 7050 },
    { label: 'MacBook Air M4 512GB 13,6"', price: 7790 },
    { label: 'MacBook Air M4 256GB 15,3"', price: 7990 },
    { label: 'MacBook Air M4 512GB 15,3"', price: 8990 },
  ]},
  { group: 'MacBook Pro M5', items: [
    { label: 'MacBook Pro M5 512GB 14,2"', price: 11950 },
    { label: 'MacBook Pro M5 1TB 14,2"', price: 12390 },
    { label: 'MacBook Pro M5 1TB 16,2"', price: 19790 },
  ]},
  { group: 'iPad', items: [
    { label: 'iPad Mini 7 128GB', price: 3850 },
    { label: 'iPad Mini 7 256GB', price: 4650 },
    { label: 'iPad 11 128GB', price: 2990 },
    { label: 'iPad 11 256GB', price: 3690 },
    { label: 'iPad Air M3 128GB', price: 4350 },
    { label: 'iPad Air M3 256GB', price: 5100 },
    { label: 'iPad Air M4 128GB', price: 4390 },
    { label: 'iPad Air M4 256GB', price: 5590 },
    { label: 'iPad Pro M5 256GB', price: 7100 },
    { label: 'iPad Pro M5 512GB', price: 7890 },
  ]},
  { group: 'AirPods', items: [
    { label: 'AirPods Pro 3', price: 1990 },
    { label: 'AirPods Pro 2', price: 1890 },
    { label: 'AirPods 4 (com ruído)', price: 1890 },
    { label: 'AirPods 4 (sem ruído)', price: 1450 },
    { label: 'AirPods 3', price: 1550 },
    { label: 'AirPods Max 2', price: 4890 },
  ]},
  { group: 'AirTag', items: [
    { label: 'AirTag Pack 1', price: 450 },
    { label: 'AirTag Pack 4', price: 890 },
  ]},
  { group: 'Acessórios', items: [
    { label: 'Apple Pencil USB-C', price: 1090 },
    { label: 'Apple Pencil 1 (c/ adaptador)', price: 990 },
    { label: 'Apple Pencil 2', price: 990 },
    { label: 'Apple Pencil Pro', price: 1250 },
    { label: 'Magic Mouse Preto', price: 1190 },
    { label: 'Magic Mouse Branco', price: 1190 },
  ]},
]

const USADOS = [
  { group: 'iPhone 17', items: [
    { label: 'iPhone 17 Air 128GB', price: 3800 },
    { label: 'iPhone 17 Air 256GB', price: 4000 },
    { label: 'iPhone 17 128GB', price: 4600 },
    { label: 'iPhone 17 256GB', price: 4800 },
    { label: 'iPhone 17 Pro 128GB', price: 5800 },
    { label: 'iPhone 17 Pro 256GB', price: 6000 },
    { label: 'iPhone 17 Pro Max 256GB', price: 6500 },
    { label: 'iPhone 17 Pro Max 512GB', price: 6800 },
  ]},
  { group: 'iPhone 16', items: [
    { label: 'iPhone 16e 128GB', price: 2500 },
    { label: 'iPhone 16e 256GB', price: 2600 },
    { label: 'iPhone 16 128GB', price: 4000 },
    { label: 'iPhone 16 256GB', price: 4100 },
    { label: 'iPhone 16 Pro 128GB', price: 5000 },
    { label: 'iPhone 16 Pro 256GB', price: 5100 },
    { label: 'iPhone 16 Pro Max 256GB', price: 5300 },
    { label: 'iPhone 16 Pro Max 512GB', price: 5800 },
  ]},
  { group: 'iPhone 15', items: [
    { label: 'iPhone 15 128GB', price: 2300 },
    { label: 'iPhone 15 256GB', price: 2400 },
    { label: 'iPhone 15 Plus 128GB', price: 2500 },
    { label: 'iPhone 15 Plus 256GB', price: 2600 },
    { label: 'iPhone 15 Pro 128GB', price: 3200 },
    { label: 'iPhone 15 Pro 256GB', price: 3400 },
    { label: 'iPhone 15 Pro 512GB', price: 3600 },
    { label: 'iPhone 15 Pro Max 256GB', price: 4500 },
    { label: 'iPhone 15 Pro Max 512GB', price: 4600 },
  ]},
  { group: 'iPhone 14', items: [
    { label: 'iPhone 14 128GB', price: 2000 },
    { label: 'iPhone 14 256GB', price: 2100 },
    { label: 'iPhone 14 Plus 128GB', price: 2500 },
    { label: 'iPhone 14 Plus 256GB', price: 2700 },
    { label: 'iPhone 14 Pro 128GB', price: 2500 },
    { label: 'iPhone 14 Pro 256GB', price: 2600 },
    { label: 'iPhone 14 Pro 512GB', price: 2700 },
    { label: 'iPhone 14 Pro Max 128GB', price: 3000 },
    { label: 'iPhone 14 Pro Max 256GB', price: 3100 },
    { label: 'iPhone 14 Pro Max 512GB', price: 3200 },
  ]},
  { group: 'iPhone 13', items: [
    { label: 'iPhone 13 Mini 128GB', price: 900 },
    { label: 'iPhone 13 Mini 256GB', price: 950 },
    { label: 'iPhone 13 128GB', price: 1600 },
    { label: 'iPhone 13 256GB', price: 1800 },
    { label: 'iPhone 13 512GB', price: 1900 },
    { label: 'iPhone 13 Pro 128GB', price: 2200 },
    { label: 'iPhone 13 Pro 256GB', price: 2300 },
    { label: 'iPhone 13 Pro 512GB', price: 2400 },
    { label: 'iPhone 13 Pro Max 128GB', price: 2500 },
    { label: 'iPhone 13 Pro Max 256GB', price: 2600 },
    { label: 'iPhone 13 Pro Max 512GB', price: 2700 },
  ]},
  { group: 'iPhone 12', items: [
    { label: 'iPhone 12 Mini 64GB', price: 700 },
    { label: 'iPhone 12 Mini 128GB', price: 750 },
    { label: 'iPhone 12 64GB', price: 1100 },
    { label: 'iPhone 12 128GB', price: 1100 },
    { label: 'iPhone 12 256GB', price: 1200 },
    { label: 'iPhone 12 Pro 128GB', price: 1300 },
    { label: 'iPhone 12 Pro 256GB', price: 1400 },
    { label: 'iPhone 12 Pro 512GB', price: 1500 },
    { label: 'iPhone 12 Pro Max 128GB', price: 1600 },
    { label: 'iPhone 12 Pro Max 256GB', price: 1700 },
    { label: 'iPhone 12 Pro Max 512GB', price: 1800 },
  ]},
  { group: 'iPhone 11', items: [
    { label: 'iPhone 11 64GB', price: 500 },
    { label: 'iPhone 11 128GB', price: 550 },
    { label: 'iPhone 11 256GB', price: 600 },
    { label: 'iPhone 11 Pro 64GB', price: 700 },
    { label: 'iPhone 11 Pro 256GB', price: 750 },
    { label: 'iPhone 11 Pro Max 64GB', price: 800 },
    { label: 'iPhone 11 Pro Max 256GB', price: 850 },
  ]},
  { group: 'Apple Watch', items: [
    { label: 'Apple Watch Series 4', price: 500 },
    { label: 'Apple Watch Series 5', price: 600 },
    { label: 'Apple Watch Series 6', price: 900 },
    { label: 'Apple Watch Series 7', price: 1000 },
    { label: 'Apple Watch Series 8', price: 1100 },
    { label: 'Apple Watch Series 9', price: 1200 },
    { label: 'Apple Watch Series 10 42MM', price: 1400 },
    { label: 'Apple Watch Series 10 46MM', price: 1500 },
    { label: 'Apple Watch Series 11 42MM', price: 1600 },
    { label: 'Apple Watch Series 11 46MM', price: 1700 },
    { label: 'Apple Watch SE 1ª Geração', price: 600 },
    { label: 'Apple Watch SE 2ª Geração', price: 700 },
    { label: 'Apple Watch SE 3ª Geração', price: 800 },
    { label: 'Apple Watch Ultra 1ª Geração', price: 2000 },
    { label: 'Apple Watch Ultra 2ª Geração', price: 2100 },
    { label: 'Apple Watch Ultra 3ª Geração', price: 2200 },
  ]},
  { group: 'iPad', items: [
    { label: 'iPad 9ª Geração 64GB', price: 800 },
    { label: 'iPad 9ª Geração 256GB', price: 900 },
    { label: 'iPad 10ª Geração 64GB', price: 1000 },
    { label: 'iPad 10ª Geração 256GB', price: 1100 },
    { label: 'iPad Air M1 64GB', price: 1200 },
    { label: 'iPad Air M1 256GB', price: 1400 },
    { label: 'iPad Air M2 128GB', price: 1600 },
    { label: 'iPad Air M2 256GB', price: 1800 },
    { label: 'iPad Air M3 128GB', price: 2000 },
    { label: 'iPad Air M3 256GB', price: 2200 },
    { label: 'iPad Pro M2 128GB', price: 2500 },
    { label: 'iPad Pro M2 256GB', price: 2700 },
    { label: 'iPad Pro M4 256GB', price: 3500 },
    { label: 'iPad Pro M4 512GB', price: 3800 },
  ]},
  { group: 'MacBook', items: [
    { label: 'MacBook Air M1 256GB', price: 2800 },
    { label: 'MacBook Air M1 512GB', price: 3200 },
    { label: 'MacBook Air M2 256GB', price: 3600 },
    { label: 'MacBook Air M2 512GB', price: 4000 },
    { label: 'MacBook Air M3 256GB', price: 4500 },
    { label: 'MacBook Air M3 512GB', price: 5000 },
    { label: 'MacBook Air M4 256GB', price: 5500 },
    { label: 'MacBook Air M4 512GB', price: 6000 },
    { label: 'MacBook Pro M3 512GB', price: 6500 },
    { label: 'MacBook Pro M3 1TB', price: 7000 },
    { label: 'MacBook Pro M4 512GB', price: 7500 },
    { label: 'MacBook Pro M4 1TB', price: 8000 },
  ]},
]

const AVARIA_DEFS = [
  { key: 'bat',  label: '🔋 Bateria',            def: 490 },
  { key: 'tel',  label: '📱 Tela',               def: 0   },
  { key: 'tam',  label: '🔲 Tampa Traseira',      def: 450 },
  { key: 'carc', label: '🛡️ Carcaça',             def: 200 },
  { key: 'face', label: '👁️ Face ID / Touch ID',  def: 300 },
  { key: 'cam',  label: '📷 Câmera',              def: 250 },
  { key: 'out',  label: '⚠️ Outro defeito',        def: 0   },
]


// ── DOM helpers ───────────────────────────────────────────────────
function makeSelect(groups, placeholder) {
  const sel = el('select', { class: 'orc-select' })
  sel.appendChild(el('option', { value: '' }, placeholder || 'Selecione ou digite abaixo'))
  for (const g of groups) {
    const og = document.createElement('optgroup')
    og.label = `── ${g.group} ──`
    for (const item of g.items) {
      const txt = item.price > 0
        ? `${item.label} — R$ ${item.price.toLocaleString('pt-BR')}`
        : `${item.label} — Indisponível`
      og.appendChild(el('option', { value: `${item.label}|${item.price}` }, txt))
    }
    sel.appendChild(og)
  }
  sel.appendChild(el('option', { value: '__custom__' }, 'Digitar manualmente...'))
  return sel
}

function makePfxWrap(inp) {
  return el('div', { class: 'orc-pfx-wrap' }, el('span', { class: 'orc-pfx' }, 'R$'), inp)
}

function makeSRow(ico, lbl, val, cls) {
  const valEl = el('div', { class: 'orc-sval' })
  valEl.textContent = val
  if (cls === 'orc-srow-green') valEl.classList.add('green')
  if (cls === 'orc-srow-red') valEl.classList.add('red')
  if (cls === 'orc-srow-troco') valEl.classList.add('troco')
  return el('div', { class: `orc-srow${cls ? ' ' + cls : ''}` },
    el('div', { class: 'orc-sico' }, ico),
    el('div', { class: 'orc-sinf' }, el('div', { class: 'orc-slbl' }, lbl), valEl),
  )
}

function copyText(text, btn) {
  const orig = btn.textContent
  const ok = () => {
    btn.textContent = 'Copiado ✓'
    btn.style.background = '#16a34a'
    setTimeout(() => { btn.textContent = orig; btn.style.background = '' }, 2200)
  }
  if (navigator.clipboard?.writeText) {
    navigator.clipboard.writeText(text).then(ok).catch(fallback)
  } else { fallback() }
  function fallback() {
    const ta = document.createElement('textarea')
    ta.value = text
    ta.style.cssText = 'position:fixed;top:-9999px;opacity:0'
    document.body.appendChild(ta); ta.focus(); ta.select()
    try { document.execCommand('copy'); ok() } catch {}
    document.body.removeChild(ta)
  }
}

// ── Result panel builder (shared) ─────────────────────────────────
function buildResultCol(bigLbl) {
  const summWrap = el('div', { class: 'orc-summ' })
  const bigEl   = el('div', { class: 'orc-pblk-big' }, 'R$ 0,00')
  const vistaEl = el('div', { class: 'orc-pblk-vista-val' }, 'R$ 0,00')
  const plblEl  = el('div', { class: 'orc-pblk-plbl' })
  const pnumEl  = el('div', { class: 'orc-pblk-pnum' })
  const ptotEl  = el('div', { class: 'orc-pblk-ptot' })

  const lblEl = el('div', { class: 'orc-pblk-lbl' }, bigLbl)
  const pblk = el('div', { class: 'orc-pblk' },
    lblEl,
    bigEl,
    el('div', { class: 'orc-pblk-acc' }),
    el('div', { class: 'orc-pblk-vista-lbl' }, 'À vista (cartão)'),
    vistaEl,
    el('div', { class: 'orc-pblk-acc2' }),
    plblEl, pnumEl, ptotEl,
  )

  const pillsWrap = el('div', { class: 'orc-pills' })
  const pillc = el('div', { class: 'orc-pillc' },
    el('div', { class: 'orc-pilll' }, 'Selecione o parcelamento'),
    pillsWrap,
  )

  const tbody = document.createElement('tbody')
  const tbli  = el('div', { class: 'orc-tbli' },
    el('table', { class: 'orc-tbl' },
      el('thead', {}, el('tr', {},
        el('th', {}, 'Parc.'), el('th', {}, 'Cobrar'), el('th', {}, 'Parcela'),
        el('th', {}, 'Taxa'), el('th', {}, 'Líquido'),
      )),
      tbody,
    )
  )
  const tblBtn = el('button', { type: 'button', class: 'orc-tblt' }, 'Ver tabela completa ▼')
  tblBtn.addEventListener('click', () => {
    tbli.classList.toggle('open')
    tblBtn.textContent = tbli.classList.contains('open') ? 'Ocultar tabela ▲' : 'Ver tabela completa ▼'
  })
  const tblc = el('div', { class: 'orc-tblc' }, tblBtn, tbli)

  const msgBody = el('div', { class: 'orc-msgb' })
  const copyBtn = el('button', { type: 'button', class: 'orc-copy-btn' }, 'Copiar')
  copyBtn.addEventListener('click', () => copyText(msgBody.textContent, copyBtn))
  const wppBtn = el('button', { type: 'button', class: 'orc-wpp-btn' }, '📲 Enviar')
  wppBtn.addEventListener('click', () => window.open(`https://wa.me/?text=${encodeURIComponent(msgBody.textContent)}`, '_blank'))
  // Só aparece quando o toggle "Documento formal (PDF)" está ligado — quem
  // controla isso é buildParc/buildTroca, aqui é só o botão.
  const pdfBtn = el('button', { type: 'button', class: 'orc-pdf-btn', style: 'display:none' }, '📄 Gerar PDF')

  const msgc = el('div', { class: 'orc-msgc' },
    el('div', { class: 'orc-msgh' },
      el('span', { class: 'orc-msght' }, '📲 Mensagem pronta'),
      el('div', { class: 'orc-msga' }, copyBtn, wppBtn, pdfBtn),
    ),
    msgBody,
  )

  const resultBlock = el('div', { class: 'orc-result' }, summWrap, pblk, pillc, tblc)
  const disc = el('div', { class: 'orc-disc' })
  const col  = el('div', { class: 'orc-col-r' }, resultBlock, disc, msgc)

  return { col, summWrap, bigEl, lblEl, vistaEl, plblEl, pnumEl, ptotEl, pillsWrap, tbody, resultBlock, disc, msgc, msgBody, pdfBtn }
}

// ── Documento formal (PDF) — CPF/CNPJ do cliente ───────────────────
// Reaproveitado por Parcelamento e Troca: um checkbox que revela o toggle
// PF/PJ + campo de documento, só usados quando o cliente pediu um PDF formal
// pra apresentar numa empresa (a Baruk entra sozinha, via getEmpresa()).
function buildPdfFields() {
  let tipo = 'pf'
  let onToggle = null

  const chk = el('input', { type: 'checkbox' })
  const btnPF = el('button', { type: 'button', class: 'type-btn type-btn-sm active' }, 'Pessoa Física')
  const btnPJ = el('button', { type: 'button', class: 'type-btn type-btn-sm' }, 'Pessoa Jurídica')
  const toggle = el('div', { class: 'type-toggle type-toggle-sm' }, btnPF, btnPJ)
  const docLabel = el('label', {}, 'CPF')
  const docInp = el('input', { type: 'text', class: 'orc-input', placeholder: '000.000.000-00' })

  function applyMask() { docInp.value = tipo === 'pf' ? maskCPF(docInp.value) : maskCNPJ(docInp.value) }
  btnPF.addEventListener('click', () => {
    tipo = 'pf'; btnPF.classList.add('active'); btnPJ.classList.remove('active')
    docLabel.textContent = 'CPF'; docInp.placeholder = '000.000.000-00'; applyMask()
  })
  btnPJ.addEventListener('click', () => {
    tipo = 'pj'; btnPJ.classList.add('active'); btnPF.classList.remove('active')
    docLabel.textContent = 'CNPJ'; docInp.placeholder = '00.000.000/0000-00'; applyMask()
  })
  docInp.addEventListener('input', applyMask)

  const fieldsWrap = el('div', { class: 'orc-pdf-fields', style: 'display:none' },
    el('div', { class: 'field' }, el('label', {}, 'Tipo'), toggle),
    el('div', { class: 'field' }, docLabel, docInp),
  )

  chk.addEventListener('change', () => {
    fieldsWrap.style.display = chk.checked ? '' : 'none'
    if (onToggle) onToggle()
  })

  const wrap = el('div', {},
    el('label', { class: 'troca-toggle-row' }, chk, el('span', {}, '📄 Documento formal (PDF)')),
    fieldsWrap,
  )

  return {
    wrap,
    isChecked: () => chk.checked,
    getTipo:   () => tipo,
    getDoc:    () => docInp.value,
    onChange:  fn => { onToggle = fn },
  }
}

function updPblk(refs, liq, n, bigVal) {
  refs.bigEl.textContent = R(bigVal !== undefined ? bigVal : liq)
  const vista = cobrar(liq, 1)
  const sel   = cobrar(liq, n)
  const par   = sel / n
  refs.vistaEl.textContent = R(vista)
  if (n === 1) {
    refs.plblEl.textContent = ''
    refs.pnumEl.textContent = ''
    refs.ptotEl.textContent = ''
  } else {
    refs.plblEl.textContent = `Ou em ${n}x de`
    refs.pnumEl.textContent = R(par)
    refs.ptotEl.textContent = `Total parcelado: ${R(sel)}`
  }
}

function updPills(pillsWrap, liq, selN, onSelect) {
  pillsWrap.replaceChildren()
  for (let n = 1; n <= MAX_PARCELAS; n++) {
    const c   = cobrar(liq, n)
    const par = c / n
    const sub = el('span', { class: 'orc-pill-sub' }, n === 1 ? '1x à vista' : `${n}x`)
    const val = el('span', { class: 'orc-pill-val' }, n === 1 ? R(c) : R(par))
    const btn = el('button', { type: 'button', class: n === selN ? 'orc-pill active' : 'orc-pill' })
    btn.append(sub, val)
    ;((nn) => btn.addEventListener('click', () => onSelect(nn)))(n)
    pillsWrap.appendChild(btn)
  }
}

function updTbl(tbody, liq, selN) {
  tbody.replaceChildren()
  for (let n = 1; n <= MAX_PARCELAS; n++) {
    const c   = cobrar(liq, n)
    const t   = TX[n]
    const tax = (t.v + t.p).toFixed(2).replace('.', ',')
    const par = c / n
    tbody.appendChild(el('tr', { class: n === selN ? 'hl' : '' },
      el('td', {}, `${n}x`),
      el('td', { class: 'col-cobrar' }, R(c)),
      el('td', { class: 'col-parc' }, n === 1 ? '—' : R(par)),
      el('td', { class: 'col-parc' }, `${tax}%`),
      el('td', { class: 'col-liq' }, R(liq)),
    ))
  }
}

// ── Product row builder (shared) ──────────────────────────────────
function makeItemList(items, prodData, placeholder, totLabel) {
  const listWrap = el('div', { class: 'orc-list' })
  const totValEl = el('span', { class: 'orc-total-v' }, 'R$ 0,00')
  const totRow   = el('div', { class: 'orc-total-row', style: 'display:none' },
    el('span', { class: 'orc-total-l' }, totLabel), totValEl,
  )

  function updateTot() {
    const tot = items.reduce((s, i) => s + i.val, 0)
    if (items.length > 1) { totValEl.textContent = R(tot); totRow.style.display = 'flex' }
    else totRow.style.display = 'none'
  }

  function renderList() {
    listWrap.replaceChildren()
    const prodNomes = prodData.map(p => p.nome)
    items.forEach((item, i) => {
      const valInp = el('input', { type: 'number', class: 'orc-input', placeholder: '0,00', step: '50' })
      valInp.value = item.val > 0 ? item.val : ''

      const ac = createAutocomplete({
        placeholder,
        items:        prodNomes,
        initialValue: item.nome || '',
        onSelect: v => {
          const match = prodData.find(p => p.nome === v)
          items[i].nome = v
          if (match?.precoVenda > 0) {
            items[i].val  = match.precoVenda
            valInp.value  = match.precoVenda
            updateTot()
          }
        },
      })
      ac.el.classList.add('orc-input')
      ac.el.style.width = '100%'
      ac.el.addEventListener('input', () => { items[i].nome = ac.getValue() })
      valInp.addEventListener('input', () => { items[i].val = parseFloat(valInp.value) || 0; updateTot() })

      const rmBtn = el('button', { type: 'button', class: 'orc-prow-rm' }, '×')
      rmBtn.addEventListener('click', () => {
        if (items.length === 1) return
        items.splice(i, 1); renderList(); updateTot()
      })

      listWrap.appendChild(el('div', { class: 'orc-prow' },
        el('div', { class: 'orc-prow-s' }, ac.el),
        el('div', { class: 'orc-prow-v' }, el('span', { class: 'orc-prow-pfx' }, 'R$'), valInp),
        rmBtn,
      ))
    })
    updateTot()
  }

  renderList()
  return { listWrap, totRow, renderList }
}

// ── Message builders ──────────────────────────────────────────────
function msgParc(items, desc, liq, entrada, rest, cli, frete = 0, seguro = 0) {
  const nome = cli || 'Baruker'
  const NL = '\n', L = '───────────────────'
  let m = `Olá, ${nome}! 😊${NL}${NL}*Orçamento — Baruk Store*${NL}${L}${NL}${NL}`
  if (items.length === 1) {
    m += `📦  ${items[0].nome}${NL}     Valor:  *${R(items[0].val)}*${NL}`
  } else {
    for (const it of items) m += `📦  ${it.nome}${NL}     *${R(it.val)}*${NL}`
  }
  if (desc > 0) m += `🏷️  Desconto:  *− ${R(desc)}*${NL}`
  if (frete > 0) m += `🚚  Frete:  *${R(frete)}*${NL}`
  if (seguro > 0) m += `🛡️  Seguro:  *${R(seguro)}*${NL}`
  m += `${NL}${L}${NL}${NL}*Formas de pagamento*${NL}${NL}`
  m += `💸  Pix / Dinheiro${NL}     *${R(liq)}*${NL}${NL}`
  if (entrada > 0) {
    m += `💵  Entrada${NL}     *${R(entrada)}*${NL}${NL}`
    if (rest > 0) m += `💳  Diferença${NL}     *${R(rest)}*${NL}${NL}`
  }
  const base = rest > 0 ? rest : liq
  if (base > 0) {
    m += (entrada > 0 ? '*Parcelamento:*' : '*Cartão de crédito:*') + `${NL}${NL}`
    for (let n = 1; n <= MAX_PARCELAS; n++) {
      const c = cobrar(base, n), p = c / n
      m += (n === 1 ? `1x  *${R(c)}*  (à vista)` : `${n}x  *${R(p)}*  — total ${R(c)}`) + NL
    }
  }
  return m + `${NL}${L}${NL}_Válido por 48h  ·  Baruk Store_${NL}_barukstore.com.br_`
}

function msgTroc(novos, usados, uvLiq, dc, dif, ent, rest, cli, avItems = [], troco = 0, frete = 0, seguro = 0) {
  const nome = cli || 'Baruker'
  const NL = '\n', L = '───────────────────'
  let m = `Olá, ${nome}! 😊${NL}${NL}*Orçamento de Troca — Baruk Store*${NL}${L}${NL}${NL}`
  for (const it of usados) m += `🔄  Aparelho do cliente${NL}     ${it.nome}${NL}     Valor:  *${R(it.val)}*${NL}${NL}`
  if (avItems.length > 0) {
    m += `🔧  Manutenção identificada${NL}`
    for (const it of avItems) m += `     • ${it.nome}  *− ${R(it.val)}*${NL}`
    m += NL
  }
  for (const it of novos)  m += `📦  Aparelho desejado${NL}     ${it.nome}${NL}     Valor:  *${R(it.val)}*${NL}`
  if (dc > 0) m += `🏷️  Desconto:  *− ${R(dc)}*${NL}`
  if (frete > 0) m += `🚚  Frete:  *${R(frete)}*${NL}`
  if (seguro > 0) m += `🛡️  Seguro:  *${R(seguro)}*${NL}`

  // Downgrade: o aparelho do cliente vale mais que o desejado — em vez de
  // cobrar diferença, é a loja quem devolve. Não faz sentido oferecer
  // parcelamento de um valor que vai pro cliente, então a mensagem termina aqui.
  if (troco > 0) {
    m += `${NL}${L}${NL}${NL}💰  Troco a devolver:  *${R(troco)}*${NL}${NL}`
    m += `O valor do seu aparelho na troca superou o valor do aparelho escolhido${(frete > 0 || seguro > 0) ? ' (já descontando frete/seguro)' : ''} — vamos te devolver essa diferença. 😊${NL}`
    return m + `${NL}${L}${NL}_Válido por 48h  ·  Baruk Store_${NL}_barukstore.com.br_`
  }

  m += `${NL}${L}${NL}${NL}💳  Diferença a pagar:  *${R(dif)}*${NL}${NL}${L}${NL}${NL}`
  m += `*Formas de pagamento*${NL}${NL}`
  m += `💸  Pix / Dinheiro${NL}     *${R(dif)}*${NL}${NL}`
  if (ent > 0) {
    m += `💵  Entrada${NL}     *${R(ent)}*${NL}${NL}`
    if (rest > 0) m += `💳  Diferença${NL}     *${R(rest)}*${NL}${NL}`
  }
  const base = rest > 0 ? rest : dif
  m += (ent > 0 ? '*Parcelamento:*' : '*Cartão de crédito:*') + `${NL}${NL}`
  for (let n = 1; n <= MAX_PARCELAS; n++) {
    const c = cobrar(base, n), p = c / n
    m += (n === 1 ? `1x  *${R(c)}*  (à vista)` : `${n}x  *${R(p)}*  — total ${R(c)}`) + NL
  }
  return m + `${NL}${L}${NL}_Válido por 48h  ·  Baruk Store_${NL}_barukstore.com.br_`
}

// ── Parcelamento section ──────────────────────────────────────────
function buildParc(prodData, empresa) {
  let pItems = [{ nome: '', val: 0 }]
  let pNparc = 12
  let ultimoCalc = null // snapshot do último "Gerar Orçamento" — o PDF usa ele, não os inputs ao vivo

  const cliInp    = el('input', { type: 'text',   class: 'orc-input', placeholder: 'Nome do cliente' })
  const descInp   = el('input', { type: 'number', class: 'orc-input orc-inp-money', placeholder: '0', value: '0', step: '50' })
  const entInp    = el('input', { type: 'number', class: 'orc-input orc-inp-money', placeholder: '0', value: '0', step: '50' })
  // Opcionais — só quando o cliente pede envio (frete) e/ou seguro da
  // mercadoria; ficam em 0 e somem da mensagem/PDF se não preenchidos.
  const freteInp  = el('input', { type: 'number', class: 'orc-input orc-inp-money', placeholder: '0', value: '0', step: '10' })
  const seguroInp = el('input', { type: 'number', class: 'orc-input orc-inp-money', placeholder: '0', value: '0', step: '10' })

  const { listWrap, totRow, renderList } = makeItemList(pItems, prodData, 'Buscar produto...', 'Total líquido')
  const refs = buildResultCol('Valor Líquido a Receber')
  refs.disc.textContent = 'Orçamento válido por 48h · Sujeito à disponibilidade de estoque'

  const addBtn = el('button', { type: 'button', class: 'orc-add-btn' }, '+ Adicionar produto')
  addBtn.addEventListener('click', () => { pItems.push({ nome: '', val: 0 }); renderList() })

  const pdf = buildPdfFields()
  function atualizarPdfBtn() {
    refs.pdfBtn.style.display = (pdf.isChecked() && ultimoCalc) ? '' : 'none'
  }
  pdf.onChange(atualizarPdfBtn)
  refs.pdfBtn.addEventListener('click', () => {
    if (!ultimoCalc) return
    const tipo = pdf.getTipo()
    const doc  = pdf.getDoc()
    const valido = tipo === 'pf' ? validateCPF(doc) : validateCNPJ(doc)
    if (!valido) { toastError(`${tipo === 'pf' ? 'CPF' : 'CNPJ'} inválido.`); return }

    const dados = montarDadosOrcamentoPdf({
      empresa: montarEmpresa(empresa),
      data: fullDate(isoLocal(new Date())),
      tipo: 'parcelamento',
      clienteNome: ultimoCalc.cli || 'Cliente',
      clienteDocLabel: tipo === 'pf' ? 'CPF' : 'CNPJ',
      clienteDoc: doc,
      itens: ultimoCalc.itens,
      desconto: ultimoCalc.desc,
      liquido: ultimoCalc.liq,
      entrada: ultimoCalc.entrada,
      restante: ultimoCalc.rest,
      frete: ultimoCalc.frete,
      seguro: ultimoCalc.seguro,
      opcoesParcelamento: todasOpcoesParcelamento(ultimoCalc.base),
    })
    openModal({
      title: 'Orçamento em PDF',
      size: 'lg',
      renderBody: body => renderOrcamentoPdfPreview(body, dados),
      footer: (close, footerEl) => {
        const fecharBtn = el('button', { type: 'button', class: 'btn btn-ghost' }, 'Fechar')
        fecharBtn.addEventListener('click', close)
        footerEl.append(fecharBtn, criarBotaoImprimir())
      },
    })
  })

  const calcBtn = el('button', { type: 'button', class: 'orc-calc-btn' }, 'Gerar Orçamento →')
  calcBtn.addEventListener('click', () => {
    const bruto   = pItems.reduce((s, i) => s + i.val, 0)
    const desc    = parseFloat(descInp.value)   || 0
    const entrada = parseFloat(entInp.value)    || 0
    // Frete e seguro são opcionais — só o cliente que pediu — e somam por
    // cima do líquido já com desconto (não entram no desconto em si).
    const frete   = parseFloat(freteInp.value)  || 0
    const seguro  = parseFloat(seguroInp.value) || 0
    const liq     = Math.max(0, bruto - desc) + frete + seguro
    const rest    = Math.max(0, liq - entrada)
    const cli     = cliInp.value.trim()
    const base    = rest > 0 ? rest : liq

    pNparc = 12
    refs.summWrap.replaceChildren()
    for (const it of pItems) {
      refs.summWrap.appendChild(makeSRow('📦', 'Produto',
        pItems.length > 1 ? `${it.nome} — ${R(it.val)}` : it.nome))
    }
    if (desc > 0)    refs.summWrap.appendChild(makeSRow('🏷️', 'Desconto',           `− ${R(desc)}`,  'orc-srow-red'))
    if (frete > 0)   refs.summWrap.appendChild(makeSRow('🚚', 'Frete',              R(frete)))
    if (seguro > 0)  refs.summWrap.appendChild(makeSRow('🛡️', 'Seguro',             R(seguro)))
    refs.summWrap.appendChild(              makeSRow('💸', 'Pix / Dinheiro',       R(liq),           'orc-srow-green'))
    if (entrada > 0) refs.summWrap.appendChild(makeSRow('💵', 'Entrada',            R(entrada),       'orc-srow-green'))
    if (rest > 0 && entrada > 0) refs.summWrap.appendChild(makeSRow('💳', 'Restante no cartão', R(rest)))

    updPblk(refs, base, pNparc, liq)

    let onPill
    onPill = (n) => {
      pNparc = n
      updPblk(refs, base, n, liq)
      updPills(refs.pillsWrap, base, n, onPill)
      updTbl(refs.tbody, base, n)
    }
    updPills(refs.pillsWrap, base, pNparc, onPill)
    updTbl(refs.tbody, base, pNparc)
    refs.msgBody.textContent = msgParc(pItems, desc, liq, entrada, rest, cli, frete, seguro)
    refs.resultBlock.classList.add('visible')
    refs.disc.classList.add('visible')
    refs.msgc.classList.add('visible')

    // Guarda no histórico pra poder visualizar/copiar de novo depois — a
    // mensagem fica congelada como foi gerada, não recalculada (preço da
    // tabela pode mudar, o orçamento já enviado não).
    createOrcamento({
      tipo:     'parcelamento',
      cliente:  cli || 'Baruker',
      itens:    pItems.filter(i => i.nome).map(i => ({ nome: i.nome, val: i.val })),
      valor:    liq,
      mensagem: refs.msgBody.textContent,
    }).catch(err => console.error('Erro ao salvar histórico do orçamento:', err))

    ultimoCalc = {
      cli, desc, entrada, liq, rest, base, frete, seguro,
      itens: pItems.filter(i => i.nome).map(i => ({ descricao: i.nome, valor: i.val })),
    }
    atualizarPdfBtn()
  })

  const colL = el('div', { class: 'orc-col-l' },
    el('div', { class: 'orc-card' },
      el('div', { class: 'field' }, el('label', {}, 'Cliente'), cliInp),
      el('div', { class: 'orc-sep' }),
      el('div', { class: 'orc-card-label' }, 'Produtos'),
      listWrap, addBtn, totRow,
    ),
    el('div', { class: 'orc-card' },
      el('div', { class: 'orc-row-2' },
        el('div', { class: 'field' }, el('label', {}, '💵 Entrada'), makePfxWrap(entInp)),
        el('div', { class: 'field' }, el('label', {}, '🏷️ Desconto'), makePfxWrap(descInp)),
      ),
      el('div', { class: 'orc-row-2' },
        el('div', { class: 'field' }, el('label', {}, '🚚 Frete (opcional)'), makePfxWrap(freteInp)),
        el('div', { class: 'field' }, el('label', {}, '🛡️ Seguro (opcional)'), makePfxWrap(seguroInp)),
      ),
      pdf.wrap,
    ),
    calcBtn,
  )

  const sec = el('div', { class: 'orc-section active' }, el('div', { class: 'orc-cols' }, colL, refs.col))
  return { sec, cliInp, getItems: () => pItems, syncItems: (src) => { pItems.splice(0, pItems.length, ...src.map(i => ({ ...i }))); renderList() } }
}

// ── Troca section ─────────────────────────────────────────────────
function buildTroca(prodData, empresa) {
  let tUsados = [{ nome: '', val: 0 }]
  let tNovos  = [{ nome: '', val: 0 }]
  let tNparc  = 12
  let ultimoCalc = null

  const avState = Object.fromEntries(AVARIA_DEFS.map(a => [a.key, { checked: false, val: a.def }]))

  const cliInp    = el('input', { type: 'text',   class: 'orc-input', placeholder: 'Nome do cliente' })
  const dcInp     = el('input', { type: 'number', class: 'orc-input orc-inp-money', placeholder: '0', value: '0', step: '50' })
  const entInp    = el('input', { type: 'number', class: 'orc-input orc-inp-money', placeholder: '0', value: '0', step: '50' })
  // Opcionais — só quando o cliente pede envio (frete) e/ou seguro da
  // mercadoria; somam na diferença a pagar (ou abatem o troco a devolver,
  // se for downgrade — ver cálculo em calcBtn).
  const freteInp  = el('input', { type: 'number', class: 'orc-input orc-inp-money', placeholder: '0', value: '0', step: '10' })
  const seguroInp = el('input', { type: 'number', class: 'orc-input orc-inp-money', placeholder: '0', value: '0', step: '10' })

  const { listWrap: usadoList, totRow: usadoTot, renderList: renderUsados } =
    makeItemList(tUsados, prodData, 'Buscar modelo...', 'Total na troca')
  const { listWrap: novoList,  totRow: novoTot,  renderList: renderNovos  } =
    makeItemList(tNovos,  prodData, 'Buscar produto...', 'Total desejado')

  const addUsadoBtn = el('button', { type: 'button', class: 'orc-add-btn orc-add-btn--trade' }, '+ Adicionar aparelho')
  addUsadoBtn.addEventListener('click', () => { tUsados.push({ nome: '', val: 0 }); renderUsados() })
  const addNovoBtn = el('button', { type: 'button', class: 'orc-add-btn' }, '+ Adicionar aparelho')
  addNovoBtn.addEventListener('click', () => { tNovos.push({ nome: '', val: 0 }); renderNovos() })

  // Avaria UI
  const avTotEl = el('span', { class: 'orc-avtotv' }, 'R$ 0,00')

  function calcAv() {
    let tot = 0
    for (const a of AVARIA_DEFS) { if (avState[a.key].checked) tot += avState[a.key].val }
    avTotEl.textContent = R(tot)
    return tot
  }

  const avRows = AVARIA_DEFS.map(a => {
    const chk    = el('input', { type: 'checkbox', class: 'orc-avchk' })
    const valInp = el('input', { type: 'number', value: String(a.def), step: '10', class: 'orc-avval-inp' })
    chk.addEventListener('change', () => { avState[a.key].checked = chk.checked; calcAv() })
    valInp.addEventListener('input', () => { avState[a.key].val = parseFloat(valInp.value) || 0; calcAv() })
    const lbl = el('label', { class: 'orc-avnm' }, a.label)
    lbl.addEventListener('click', () => { chk.checked = !chk.checked; avState[a.key].checked = chk.checked; calcAv() })
    return el('div', { class: 'orc-avrow' },
      chk, lbl,
      el('div', { class: 'orc-avvw' }, el('span', { class: 'orc-avvw-pfx' }, 'R$'), valInp),
    )
  })

  const refs = buildResultCol('Diferença a Pagar')
  refs.disc.textContent = 'Orçamento válido por 48h · Sujeito à análise do aparelho usado'

  const pdf = buildPdfFields()
  function atualizarPdfBtn() {
    refs.pdfBtn.style.display = (pdf.isChecked() && ultimoCalc) ? '' : 'none'
  }
  pdf.onChange(atualizarPdfBtn)
  refs.pdfBtn.addEventListener('click', () => {
    if (!ultimoCalc) return
    const tipo = pdf.getTipo()
    const doc  = pdf.getDoc()
    const valido = tipo === 'pf' ? validateCPF(doc) : validateCNPJ(doc)
    if (!valido) { toastError(`${tipo === 'pf' ? 'CPF' : 'CNPJ'} inválido.`); return }

    const dados = montarDadosOrcamentoPdf({
      empresa: montarEmpresa(empresa),
      data: fullDate(isoLocal(new Date())),
      tipo: 'troca',
      clienteNome: ultimoCalc.cli || 'Cliente',
      clienteDocLabel: tipo === 'pf' ? 'CPF' : 'CNPJ',
      clienteDoc: doc,
      usados: ultimoCalc.usados,
      novos: ultimoCalc.novos,
      avarias: ultimoCalc.avItems,
      desconto: ultimoCalc.dc,
      diferenca: ultimoCalc.dif,
      troco: ultimoCalc.troco,
      entrada: ultimoCalc.ent,
      restante: ultimoCalc.rest,
      frete: ultimoCalc.frete,
      seguro: ultimoCalc.seguro,
      opcoesParcelamento: ultimoCalc.troco > 0 ? [] : todasOpcoesParcelamento(ultimoCalc.base),
    })
    openModal({
      title: 'Orçamento de Troca em PDF',
      size: 'lg',
      renderBody: body => renderOrcamentoPdfPreview(body, dados),
      footer: (close, footerEl) => {
        const fecharBtn = el('button', { type: 'button', class: 'btn btn-ghost' }, 'Fechar')
        fecharBtn.addEventListener('click', close)
        footerEl.append(fecharBtn, criarBotaoImprimir())
      },
    })
  })

  const calcBtn = el('button', { type: 'button', class: 'orc-calc-btn' }, 'Gerar Orçamento de Troca →')
  calcBtn.addEventListener('click', () => {
    const uvTot  = tUsados.reduce((s, i) => s + i.val, 0)
    const nvTot  = tNovos.reduce( (s, i) => s + i.val, 0)
    const dc     = parseFloat(dcInp.value)      || 0
    const ent    = parseFloat(entInp.value)     || 0
    const frete  = parseFloat(freteInp.value)   || 0
    const seguro = parseFloat(seguroInp.value)  || 0
    const av     = calcAv()
    const cli    = cliInp.value.trim()

    const uvLiq  = Math.max(0, uvTot - av)
    // Downgrade: cliente troca por algo mais barato — o valor líquido do
    // aparelho dele supera o desejado (mesmo já descontando o desconto extra).
    // Nesse caso não sobra diferença a cobrar, sobra troco a devolver. Frete
    // e seguro somam em cima do bruto antes desse sinal decidir: se ainda
    // sobra troco, eles abatem o troco (o cliente "paga" o frete com o
    // crédito da troca); se vira diferença a pagar, somam nela.
    const bruto  = nvTot - dc - uvLiq + frete + seguro
    const dif    = Math.max(0, bruto)
    const troco  = Math.max(0, -bruto)
    const rest   = Math.max(0, dif - ent)
    const base   = rest > 0 ? rest : dif

    tNparc = 12
    refs.summWrap.replaceChildren()
    for (const it of tUsados) refs.summWrap.appendChild(makeSRow('🔄', 'Aparelho na troca', `${it.nome} — ${R(it.val)}`))
    if (av > 0) refs.summWrap.appendChild(makeSRow('🔧', 'Avarias (desc. interno)', `− ${R(av)}`, 'orc-srow-red'))
    for (const it of tNovos) refs.summWrap.appendChild(makeSRow('📦', 'Aparelho desejado', `${it.nome} — ${R(it.val)}`))
    if (frete > 0)  refs.summWrap.appendChild(makeSRow('🚚', 'Frete',  R(frete)))
    if (seguro > 0) refs.summWrap.appendChild(makeSRow('🛡️', 'Seguro', R(seguro)))
    if (dc > 0)  refs.summWrap.appendChild(makeSRow('🏷️', 'Desconto extra',        `− ${R(dc)}`,  'orc-srow-red'))
    if (troco > 0) {
      refs.summWrap.appendChild(makeSRow('💰', 'Troco a devolver ao cliente', R(troco), 'orc-srow-troco'))
    } else {
      refs.summWrap.appendChild(             makeSRow('💸', 'Diferença — Pix / Dinheiro', R(dif),  'orc-srow-green'))
      if (ent > 0) refs.summWrap.appendChild(makeSRow('💵', 'Entrada',               R(ent),          'orc-srow-green'))
      if (rest > 0 && ent > 0) refs.summWrap.appendChild(makeSRow('💳', 'Restante no cartão', R(rest)))
    }

    refs.resultBlock.classList.toggle('orc-troco-mode', troco > 0)
    refs.lblEl.textContent = troco > 0 ? 'Troco a Devolver ao Cliente' : 'Diferença a Pagar'

    if (troco > 0) {
      refs.bigEl.textContent = R(troco)
      refs.pillsWrap.replaceChildren()
      refs.tbody.replaceChildren()
    } else {
      updPblk(refs, base, tNparc, dif)

      let onPill
      onPill = (n) => {
        tNparc = n
        updPblk(refs, base, n, dif)
        updPills(refs.pillsWrap, base, n, onPill)
        updTbl(refs.tbody, base, n)
      }
      updPills(refs.pillsWrap, base, tNparc, onPill)
      updTbl(refs.tbody, base, tNparc)
    }

    const avItems = []
    for (const a of AVARIA_DEFS) {
      if (avState[a.key].checked) avItems.push({ nome: a.label.replace(/^\S+\s+/, ''), val: avState[a.key].val })
    }
    refs.msgBody.textContent = msgTroc(tNovos, tUsados, uvLiq, dc, dif, ent, rest, cli, avItems, troco, frete, seguro)
    refs.resultBlock.classList.add('visible')
    refs.disc.classList.add('visible')
    refs.msgc.classList.add('visible')

    createOrcamento({
      tipo:     'troca',
      cliente:  cli || 'Baruker',
      usados:   tUsados.filter(i => i.nome).map(i => ({ nome: i.nome, val: i.val })),
      novos:    tNovos.filter(i => i.nome).map(i => ({ nome: i.nome, val: i.val })),
      valor:    troco > 0 ? troco : dif,
      ehTroco:  troco > 0,
      mensagem: refs.msgBody.textContent,
    }).catch(err => console.error('Erro ao salvar histórico do orçamento:', err))

    ultimoCalc = {
      cli, dc, ent, dif, troco, rest, base, frete, seguro,
      usados: tUsados.filter(i => i.nome).map(i => ({ descricao: i.nome, valor: i.val })),
      novos:  tNovos.filter(i => i.nome).map(i => ({ descricao: i.nome, valor: i.val })),
      avItems: avItems.map(a => ({ nome: a.nome, val: a.val })),
    }
    atualizarPdfBtn()
  })

  const colL = el('div', { class: 'orc-col-l' },
    el('div', { class: 'orc-card' },
      el('div', { class: 'field' }, el('label', {}, 'Cliente'), cliInp),
    ),
    el('div', { class: 'orc-card orc-card--trade' },
      el('div', { class: 'orc-card-label' }, '📤 Aparelho do Cliente'),
      usadoList, addUsadoBtn, usadoTot,
    ),
    el('div', { class: 'orc-card orc-card--novo' },
      el('div', { class: 'orc-card-label' }, '✨ Aparelho Desejado'),
      novoList, addNovoBtn, novoTot,
    ),
    el('div', { class: 'orc-card' },
      el('div', { class: 'orc-row-2' },
        el('div', { class: 'field' }, el('label', {}, '💵 Entrada'), makePfxWrap(entInp)),
        el('div', { class: 'field' }, el('label', {}, '🏷️ Desconto'), makePfxWrap(dcInp)),
      ),
      el('div', { class: 'orc-row-2' },
        el('div', { class: 'field' }, el('label', {}, '🚚 Frete (opcional)'), makePfxWrap(freteInp)),
        el('div', { class: 'field' }, el('label', {}, '🛡️ Seguro (opcional)'), makePfxWrap(seguroInp)),
      ),
      pdf.wrap,
    ),
    el('div', { class: 'orc-avc' },
      el('div', { class: 'orc-avlbl' }, '🔧 Análise Interna'),
      el('div', { class: 'orc-avnota' }, '⚠️ Uso interno — descontos subtraídos do valor da troca. Problemas marcados aparecem na mensagem ao cliente.'),
      ...avRows,
      el('div', { class: 'orc-avtot' },
        el('span', { class: 'orc-avtotl' }, 'Total descontos internos'),
        avTotEl,
      ),
    ),
    calcBtn,
  )

  const sec = el('div', { class: 'orc-section' }, el('div', { class: 'orc-cols' }, colL, refs.col))
  return {
    sec, cliInp,
    getNovos:   () => tNovos,
    syncNovos:  (src) => { tNovos.splice(0, tNovos.length, ...src.map(i => ({ ...i }))); renderNovos() },
    syncUsados: (src) => { tUsados.splice(0, tUsados.length, ...src.map(i => ({ ...i }))); renderUsados() },
  }
}

// Painel flutuante com a tabela completa de valores de troca (a mesma de
// Configurações > Tabela de Troca) — pra consultar "quanto pago nesse aparelho"
// e fazer a conta rápida sem precisar abrir o dropdown nem gerar orçamento.
// Não é modal: fica aberto ao lado enquanto se marcam as avarias.
function buildPainelTabela(tabelaTroca, onEscolher) {
  const rotulo = i => (i.capacidade ? `${i.modelo} ${i.capacidade}` : i.modelo)

  const buscaInp = el('input', { type: 'text', class: 'search-input', placeholder: 'Buscar modelo...' })
  const lista = el('div', { class: 'orc-tabela-lista' })
  const fecharBtn = el('button', { type: 'button', class: 'orc-tabela-fechar', title: 'Fechar' }, '×')
  const painel = el('aside', { class: 'orc-tabela-painel' },
    el('div', { class: 'orc-tabela-head' }, el('strong', {}, '📋 Tabela de valores'), fecharBtn),
    buscaInp,
    lista,
  )
  const abrirBtn = el('button', { type: 'button', class: 'orc-tabela-fab' }, '📋 Tabela de valores')

  function render() {
    const q = buscaInp.value.trim().toLowerCase()
    const grupos = [...new Set(tabelaTroca.map(i => i.linha || 'Outros'))]
    const blocos = []
    for (const g of grupos) {
      const itens = tabelaTroca.filter(i => (i.linha || 'Outros') === g && (!q || rotulo(i).toLowerCase().includes(q)))
      if (!itens.length) continue
      blocos.push(el('div', { class: 'orc-tabela-grupo' }, g))
      for (const i of itens) {
        const linha = el('button', { type: 'button', class: 'orc-tabela-item' },
          el('span', {}, rotulo(i)),
          el('strong', { class: i.valor > 0 ? '' : 'orc-tabela-sem' }, i.valor > 0 ? R(i.valor) : 'sem valor'),
        )
        linha.addEventListener('click', () => onEscolher(rotulo(i), i))
        blocos.push(linha)
      }
    }
    if (!blocos.length) {
      blocos.push(el('p', { class: 'orc-tabela-vazia' }, tabelaTroca.length
        ? 'Nada encontrado.'
        : 'Nenhum valor cadastrado ainda — preencha em Configurações > Tabela de Troca.'))
    }
    lista.replaceChildren(...blocos)
  }

  function abrir() { painel.classList.add('aberto'); abrirBtn.style.display = 'none'; buscaInp.focus() }
  function fechar() { painel.classList.remove('aberto'); abrirBtn.style.display = '' }
  abrirBtn.addEventListener('click', abrir)
  fecharBtn.addEventListener('click', fechar)
  buscaInp.addEventListener('input', render)
  render()

  return { painel, abrirBtn }
}

// ── Upgrade section ────────────────────────────────────────────────
// Avalia o aparelho usado isoladamente (mesma lógica de avarias da Troca),
// sem ainda saber qual será o aparelho novo. O resultado final é levado
// automaticamente pro "Aparelho do Cliente" quando a aba Troca é aberta.
function buildUpgrade(tabelaTroca) {
  let selNome = ''
  let selVal  = 0
  let ultimoResultado = null

  const avState = Object.fromEntries(AVARIA_DEFS.map(a => [a.key, { checked: false, val: a.def }]))

  // Rótulo de busca: "iPhone 15 Pro 256GB" ou, sem capacidade, só "Apple
  // Watch Series 8" — vem da Tabela de Troca (Configurações), não do
  // catálogo geral de produtos (que é dos aparelhos novos à venda).
  const tabelaPorLabel = new Map(tabelaTroca.map(i => {
    const label = i.capacidade ? `${i.modelo} ${i.capacidade}` : i.modelo
    return [label, i]
  }))

  const cliInp = el('input', { type: 'text', class: 'orc-input', placeholder: 'Nome do cliente' })
  const valInp = el('input', { type: 'number', class: 'orc-input', placeholder: '0,00', step: '50' })

  const ac = createAutocomplete({
    placeholder: 'Buscar modelo do aparelho...',
    items: [...tabelaPorLabel.keys()],
    onSelect: v => {
      const match = tabelaPorLabel.get(v)
      selNome = v
      if (match?.valor > 0) { selVal = match.valor; valInp.value = match.valor }
    },
  })
  // Escolha pelo painel da tabela: mesmo efeito de selecionar no autocomplete.
  const { painel: painelTabela, abrirBtn: abrirTabelaBtn } = buildPainelTabela(tabelaTroca, (label, item) => {
    ac.setValue(label)
    selNome = label
    if (item.valor > 0) { selVal = item.valor; valInp.value = item.valor }
  })
  ac.el.classList.add('orc-input')
  ac.el.style.width = '100%'
  ac.el.addEventListener('input', () => { selNome = ac.getValue() })
  valInp.addEventListener('input', () => { selVal = parseFloat(valInp.value) || 0 })

  const avTotEl = el('span', { class: 'orc-avtotv' }, 'R$ 0,00')
  function calcAv() {
    let tot = 0
    for (const a of AVARIA_DEFS) { if (avState[a.key].checked) tot += avState[a.key].val }
    avTotEl.textContent = R(tot)
    return tot
  }
  const avRows = AVARIA_DEFS.map(a => {
    const chk     = el('input', { type: 'checkbox', class: 'orc-avchk' })
    const avValInp = el('input', { type: 'number', value: String(a.def), step: '10', class: 'orc-avval-inp' })
    chk.addEventListener('change', () => { avState[a.key].checked = chk.checked; calcAv() })
    avValInp.addEventListener('input', () => { avState[a.key].val = parseFloat(avValInp.value) || 0; calcAv() })
    const lbl = el('label', { class: 'orc-avnm' }, a.label)
    lbl.addEventListener('click', () => { chk.checked = !chk.checked; avState[a.key].checked = chk.checked; calcAv() })
    return el('div', { class: 'orc-avrow' },
      chk, lbl,
      el('div', { class: 'orc-avvw' }, el('span', { class: 'orc-avvw-pfx' }, 'R$'), avValInp),
    )
  })

  const refs = buildResultCol('Valor Final do Aparelho')
  refs.resultBlock.classList.add('orc-upgrade-mode')
  refs.disc.textContent = 'Esse valor é levado automaticamente pra aba Troca, em "Aparelho do Cliente".'

  const calcBtn = el('button', { type: 'button', class: 'orc-calc-btn' }, 'Avaliar Aparelho →')
  calcBtn.addEventListener('click', () => {
    if (!selNome) { toastError('Selecione o aparelho do cliente.'); return }
    const av    = calcAv()
    const final = Math.max(0, selVal - av)
    const cli   = cliInp.value.trim()

    refs.summWrap.replaceChildren()
    refs.summWrap.appendChild(makeSRow('📱', 'Aparelho', selNome))
    refs.summWrap.appendChild(makeSRow('💰', 'Valor base', R(selVal)))
    const avItems = []
    for (const a of AVARIA_DEFS) {
      if (avState[a.key].checked) {
        const nome = a.label.replace(/^\S+\s+/, '')
        avItems.push({ nome, val: avState[a.key].val })
        refs.summWrap.appendChild(makeSRow('🔧', nome, `− ${R(avState[a.key].val)}`, 'orc-srow-red'))
      }
    }
    refs.summWrap.appendChild(makeSRow('💵', 'Valor final', R(final), 'orc-srow-green'))
    refs.bigEl.textContent = R(final)
    refs.resultBlock.classList.add('visible')
    refs.disc.classList.add('visible')

    const NL = '\n', L = '───────────────────'
    let msg = `Avaliação de Aparelho — Upgrade${NL}${L}${NL}${NL}📱  ${selNome}${NL}💰  Valor base:  ${R(selVal)}${NL}`
    if (avItems.length) {
      msg += `${NL}🔧  Avarias identificadas:${NL}`
      for (const it of avItems) msg += `     • ${it.nome}  − ${R(it.val)}${NL}`
    }
    msg += `${NL}💵  Valor final do aparelho:  *${R(final)}*${NL}${L}`
    refs.msgBody.textContent = msg
    refs.msgc.classList.add('visible')

    createOrcamento({
      tipo:     'upgrade',
      cliente:  cli || 'Baruker',
      aparelho: { nome: selNome, val: selVal },
      avarias:  avItems,
      valor:    final,
      mensagem: msg,
    }).catch(err => console.error('Erro ao salvar histórico de upgrade:', err))

    ultimoResultado = { nome: selNome, val: final }
  })

  const colL = el('div', { class: 'orc-col-l' },
    el('div', { class: 'orc-card' },
      el('div', { class: 'field' }, el('label', {}, 'Cliente'), cliInp),
      el('div', { class: 'orc-sep' }),
      el('div', { class: 'orc-card-label' }, '📱 Aparelho do Cliente'),
      el('div', { class: 'field' }, ac.el),
      el('div', { class: 'field', style: 'margin-top:8px' }, el('label', {}, 'Valor base (prévia)'), makePfxWrap(valInp)),
    ),
    el('div', { class: 'orc-avc' },
      el('div', { class: 'orc-avlbl' }, '🔧 Condição do Aparelho'),
      el('div', { class: 'orc-avnota' }, '⚠️ Marque os problemas encontrados — o valor é abatido do valor base.'),
      ...avRows,
      el('div', { class: 'orc-avtot' },
        el('span', { class: 'orc-avtotl' }, 'Total de descontos'),
        avTotEl,
      ),
    ),
    calcBtn,
  )

  const sec = el('div', { class: 'orc-section' }, abrirTabelaBtn, painelTabela, el('div', { class: 'orc-cols' }, colL, refs.col))
  return { sec, cliInp, getResultado: () => ultimoResultado }
}

// ── Histórico ──────────────────────────────────────────────────────
function resumoOrcamento(o) {
  if (o.tipo === 'troca') {
    const usados = (o.usados || []).map(i => i.nome).filter(Boolean).join(', ') || '—'
    const novos  = (o.novos  || []).map(i => i.nome).filter(Boolean).join(', ') || '—'
    return `${usados} → ${novos}`
  }
  if (o.tipo === 'upgrade') return o.aparelho?.nome || '—'
  return (o.itens || []).map(i => i.nome).filter(Boolean).join(', ') || '—'
}

function tipoOrcamentoLabel(tipo) {
  if (tipo === 'troca')   return 'Troca'
  if (tipo === 'upgrade') return 'Upgrade'
  return 'Parcelamento'
}
function tipoOrcamentoBadgeClass(tipo) {
  if (tipo === 'troca')   return 'badge-orc-troca'
  if (tipo === 'upgrade') return 'badge-orc-upgrade'
  return 'badge-orc-parc'
}

function dataHoraOrcamento(ts) {
  const d = ts?.toDate ? ts.toDate() : null
  if (!d) return '—'
  return `${d.toLocaleDateString('pt-BR')} ${d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`
}

// Reaproveita o mesmo visual do cartão "Mensagem pronta" da tela de cálculo,
// já que é literalmente a mesma mensagem — só congelada de quando foi gerada.
function abrirHistoricoModal(o) {
  let mensagem = o.mensagem || ''
  const msgBody = el('div', { class: 'orc-msgb' })
  const msgTitulo = el('span', { class: 'orc-msght' }, '📲 Mensagem enviada')
  const msgCard = el('div', { class: 'orc-msgc visible' }, el('div', { class: 'orc-msgh' }, msgTitulo), msgBody)
  openModal({
    title: `${o.tipo === 'troca' ? 'Orçamento de Troca' : o.tipo === 'upgrade' ? 'Avaliação de Upgrade' : 'Orçamento'} — ${o.cliente || 'Baruker'}`,
    size: 'md',
    renderBody: (body) => {
      mount(body, msgCard)
    },
    footer: (close, footerEl) => {
      const fecharBtn = el('button', { type: 'button', class: 'btn btn-ghost' }, 'Fechar')
      fecharBtn.addEventListener('click', close)
      const copyBtn = el('button', { type: 'button', class: 'orc-copy-btn' }, 'Copiar')
      copyBtn.addEventListener('click', () => copyText(mensagem, copyBtn))
      const editarBtn = el('button', { type: 'button', class: 'btn btn-ghost' }, '✏️ Editar roteiro')
      const cancelarBtn = el('button', { type: 'button', class: 'btn btn-ghost' }, 'Cancelar')
      const salvarBtn = el('button', { type: 'button', class: 'btn btn-primary' }, 'Salvar')

      let textarea = null

      function modoLeitura() {
        textarea = null
        msgBody.style.display = ''
        msgCard.querySelector('.orc-msg-edit')?.remove()
        msgTitulo.textContent = '📲 Mensagem enviada'
        msgBody.textContent = mensagem
        footerEl.replaceChildren(...(can('orcamentos', 'edit') ? [fecharBtn, editarBtn, copyBtn] : [fecharBtn, copyBtn]))
      }

      function modoEdicao() {
        textarea = el('textarea', { class: 'orc-msg-edit', rows: '16' })
        textarea.value = mensagem
        msgBody.style.display = 'none'
        msgTitulo.textContent = '✏️ Editando o roteiro'
        msgCard.appendChild(textarea)
        footerEl.replaceChildren(cancelarBtn, salvarBtn)
        textarea.focus()
      }

      editarBtn.addEventListener('click', modoEdicao)
      cancelarBtn.addEventListener('click', modoLeitura)
      salvarBtn.addEventListener('click', async () => {
        const novo = textarea.value
        if (!novo.trim()) { toastError('O roteiro não pode ficar vazio.'); return }
        salvarBtn.disabled = true
        salvarBtn.textContent = 'Salvando...'
        try {
          await updateMensagemOrcamento(o.id, novo)
          mensagem = novo
          o.mensagem = novo
          toastSuccess('Roteiro atualizado.')
          modoLeitura()
        } catch (e) {
          console.error('Erro ao salvar roteiro do orçamento:', e)
          toastError('Não foi possível salvar o roteiro.')
          salvarBtn.disabled = false
          salvarBtn.textContent = 'Salvar'
        }
      })

      modoLeitura()
    },
  })
}

function buildHistorico() {
  let lista = []
  let busca = ''

  const searchInp = el('input', { type: 'text', class: 'search-input', placeholder: 'Buscar por cliente ou aparelho...' })
  searchInp.addEventListener('input', () => { busca = searchInp.value.trim().toLowerCase(); renderList() })

  const sortHead = createSortableHead([
    { key: 'data',      label: 'Data' },
    { key: 'cliente',   label: 'Cliente' },
    { key: 'tipo',      label: 'Tipo' },
    { key: 'aparelhos', label: 'Aparelhos' },
    { key: 'valor',     label: 'Valor', cls: 'th-money' },
  ], {
    initialCol: 'data',
    initialDir: 'desc',
    sortValue: (o, key) => {
      switch (key) {
        case 'data':      return o.criadoEm?.toMillis?.() || 0
        case 'cliente':   return o.cliente || ''
        case 'tipo':      return tipoOrcamentoLabel(o.tipo)
        case 'aparelhos': return resumoOrcamento(o)
        case 'valor':     return Number(o.valor) || 0
        default:          return ''
      }
    },
    onSort: () => renderList(),
  })

  const tbody = document.createElement('tbody')
  const emptyState = el('div', { class: 'empty-state' }, el('p', {}, 'Nenhum orçamento gerado ainda.'))
  const tableWrap = el('div', { class: 'table-wrapper' },
    el('table', { class: 'data-table' },
      el('thead', {}, el('tr', {}, ...sortHead.ths)),
      tbody,
    )
  )

  function renderList() {
    tbody.replaceChildren()
    const filtrada = busca
      ? lista.filter(o => (o.cliente || '').toLowerCase().includes(busca) || resumoOrcamento(o).toLowerCase().includes(busca))
      : lista
    tableWrap.style.display = filtrada.length ? '' : 'none'
    emptyState.style.display = filtrada.length ? 'none' : ''
    sortHead.sort(filtrada).forEach(o => {
      const resumo = resumoOrcamento(o)
      const row = el('tr', { class: 'row-clicavel' },
        el('td', { class: 'td-date' }, dataHoraOrcamento(o.criadoEm)),
        el('td', {}, o.cliente || '—'),
        el('td', {}, el('span', { class: `badge ${tipoOrcamentoBadgeClass(o.tipo)}` }, tipoOrcamentoLabel(o.tipo))),
        el('td', { class: 'td-name', title: resumo }, resumo),
        el('td', { class: 'td-money' }, `${o.tipo === 'troca' && o.ehTroco ? '↩ ' : ''}${R(o.valor)}`),
      )
      row.addEventListener('click', () => abrirHistoricoModal(o))
      tbody.appendChild(row)
    })
  }

  const toolbar = toolbarCard(searchWithIcon(searchInp))
  const sec = el('div', { class: 'orc-section' }, toolbar, tableWrap, emptyState)
  renderList() // estado inicial (vazio) antes do primeiro snapshot chegar

  const unsubscribe = subscribeOrcamentos(
    list => { lista = list; renderList() },
    err => {
      console.error('Erro ao carregar histórico de orçamentos:', err)
      mount(tableWrap, el('p', { class: 'text-muted' }, 'Erro ao carregar histórico.'))
    }
  )

  return { sec, unsubscribe }
}

// ── Main ──────────────────────────────────────────────────────────
export async function render(container) {
  let prodData = []
  try {
    const snap = await getDocs(query(collection(db, 'produtos'), orderBy('nameLower')))
    prodData = snap.docs.map(d => ({ nome: d.data().nome, precoVenda: d.data().precoVenda || 0 }))
  } catch (e) {
    console.error('Erro ao carregar produtos para orçamento:', e)
  }

  // Dados da Baruk pro cabeçalho do PDF — entra sozinha, não precisa digitar.
  let empresa = {}
  try {
    empresa = await getEmpresa()
  } catch (e) {
    console.error('Erro ao carregar dados da empresa para orçamento em PDF:', e)
  }

  // Valores-base de avaliação — cadastrados em Configurações > Tabela de Troca.
  let tabelaTroca = []
  try {
    tabelaTroca = await getTabelaTroca()
  } catch (e) {
    console.error('Erro ao carregar tabela de troca para o Upgrade:', e)
  }

  const { sec: parcSec, cliInp: parcCli, getItems: parcGetItems, syncItems: parcSyncItems } = buildParc(prodData, empresa)
  const { sec: trocaSec, cliInp: trocaCli, getNovos: trocaGetNovos, syncNovos: trocaSyncNovos, syncUsados: trocaSyncUsados } = buildTroca(prodData, empresa)
  const { sec: upgSec, cliInp: upgCli, getResultado: upgGetResultado } = buildUpgrade(tabelaTroca)
  const { sec: histSec, unsubscribe: unsubHistorico } = buildHistorico()

  // Nome do cliente acompanha a navegação entre as 4 abas — pega o primeiro
  // valor não-vazio disponível nas outras, na ordem abaixo.
  function syncCliente(destino) {
    const fonte = [trocaCli, upgCli, parcCli].find(i => i !== destino && i.value.trim())
    if (fonte) destino.value = fonte.value
  }

  const tabParc = el('button', { type: 'button', class: 'orc-tab-btn active' }, el('span', { class: 'orc-tab-ico' }, '💳'), 'Parcelamento')
  const tabTroc = el('button', { type: 'button', class: 'orc-tab-btn' }, el('span', { class: 'orc-tab-ico' }, '🔄'), 'Troca')
  const tabUpg  = el('button', { type: 'button', class: 'orc-tab-btn' }, el('span', { class: 'orc-tab-ico' }, '⬆️'), 'Upgrade')
  const tabHist = el('button', { type: 'button', class: 'orc-tab-btn' }, el('span', { class: 'orc-tab-ico' }, '🕓'), 'Histórico')
  const allTabs = [[tabParc, parcSec], [tabTroc, trocaSec], [tabUpg, upgSec], [tabHist, histSec]]

  function activate(tab, sec) {
    for (const [t, s] of allTabs) {
      t.classList.toggle('active', t === tab)
      s.classList.toggle('active', s === sec)
    }
  }

  tabParc.addEventListener('click', () => {
    syncCliente(parcCli)
    parcSyncItems(trocaGetNovos())
    activate(tabParc, parcSec)
  })
  tabTroc.addEventListener('click', () => {
    syncCliente(trocaCli)
    trocaSyncNovos(parcGetItems())
    // Aparelho avaliado no Upgrade vira automaticamente o "Aparelho do
    // Cliente" na Troca — só se já existir uma avaliação gerada.
    const resultado = upgGetResultado()
    if (resultado) trocaSyncUsados([{ nome: resultado.nome, val: resultado.val }])
    activate(tabTroc, trocaSec)
  })
  tabUpg.addEventListener('click', () => {
    syncCliente(upgCli)
    activate(tabUpg, upgSec)
  })
  tabHist.addEventListener('click', () => activate(tabHist, histSec))

  mount(container,
    el('div', { class: 'orc-wrap' },
      el('div', { class: 'orc-tabs-center' }, el('div', { class: 'orc-tab-bar' }, tabParc, tabTroc, tabUpg, tabHist)),
      parcSec,
      trocaSec,
      upgSec,
      histSec,
    )
  )

  return () => { unsubHistorico?.() }
}
