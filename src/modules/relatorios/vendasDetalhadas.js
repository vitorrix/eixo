import { el, mount } from '../../shared/utils/dom.js'
import { brl, fullDate, toNumero } from '../../shared/utils/formatters.js'
import { subscribeVendas } from '../vendas/service.js'
import { subscribeCompras } from '../compras/service.js'
import { subscribeProdutos } from '../produtos/service.js'
import { toastError } from '../../shared/components/Toast.js'
import { createPeriodoPicker } from '../../shared/components/PeriodoPicker.js'
import { presetRange } from '../../shared/utils/periodo.js'
import { dataVenda, vendasNoPeriodo, indexComprasPorPedido, itensComCusto } from './vendasCalc.js'

const ORDENS = [
  { key: 'data-asc',     label: 'Ordem: data (mais antigas)' },
  { key: 'data-desc',    label: 'Ordem: data (mais recentes)' },
  { key: 'cliente',      label: 'Ordem: cliente A–Z' },
  { key: 'venda-desc',   label: 'Ordem: maior venda' },
  { key: 'lucro-desc',   label: 'Ordem: maior lucro' },
  { key: 'lucro-asc',    label: 'Ordem: menor lucro' },
]

function ordenarVendas(entradas, ordem) {
  const cmp = {
    'data-asc':   (a, b) => (dataVenda(a.v) || '').localeCompare(dataVenda(b.v) || ''),
    'data-desc':  (a, b) => (dataVenda(b.v) || '').localeCompare(dataVenda(a.v) || ''),
    'cliente':    (a, b) => (a.v.cliente || '').localeCompare(b.v.cliente || '', 'pt-BR', { sensitivity: 'base' }),
    'venda-desc': (a, b) => b.valorVenda - a.valorVenda,
    'lucro-desc': (a, b) => b.lucroVenda - a.lucroVenda,
    'lucro-asc':  (a, b) => a.lucroVenda - b.lucroVenda,
  }[ordem]
  return cmp ? [...entradas].sort(cmp) : entradas
}

export function renderVendasDetalhadas(container) {
  mount(container, el('div', { class: 'loading' }, 'Carregando vendas...'))
  return _init(container)
}

function _init(container) {
  let vendas = []
  let compras = []
  let produtos = []
  let periodo = presetRange('este-mes')
  let rendered = false
  let ordem = 'data-asc'

  const picker = createPeriodoPicker({
    initialPreset: 'este-mes',
    onChange: p => { periodo = p; update() },
  })

  const reportWrap = el('div', {})

  function update() {
    if (!rendered) return
    reportWrap.replaceChildren(buildRelatorio(vendas, compras, produtos, periodo, ordem))
  }

  // Cada venda é um bloco (não uma linha), então a ordenação fica aqui na
  // barra de cima — que não vai pra impressão — em vez de cabeçalho de coluna.
  const ordemSel = el('select', { class: 'field-select', title: 'Ordenar vendas por' },
    ...ORDENS.map(o => el('option', { value: o.key }, o.label)))
  ordemSel.addEventListener('change', () => { ordem = ordemSel.value; update() })

  function renderScreen() {
    if (rendered) return
    rendered = true
    mount(container,
      el('div', { class: 'relatorio-toolbar' }, picker.el, ordemSel),
      reportWrap
    )
    update()
  }

  const onErr = err => {
    console.error(err)
    mount(container, el('p', { class: 'text-muted' }, 'Erro ao carregar dados.'))
    toastError('Falha na conexão com o banco de dados.')
  }

  // Três coleções em tempo real: vendas é a base; compras dão o custo real por
  // item das vendas de pedido; produtos dão o custo (best-effort) das avulsas.
  // Só renderiza depois que a primeira leva das três chegou, pra não mostrar
  // custo zerado antes das compras carregarem.
  let vLoaded = false, cLoaded = false, pLoaded = false
  const tryRender = () => { if (vLoaded && cLoaded && pLoaded) renderScreen(); else update() }

  const unsubVendas = subscribeVendas(list => { vendas = list; vLoaded = true; tryRender() }, onErr)
  const unsubCompras = subscribeCompras(list => { compras = list; cLoaded = true; tryRender() }, onErr)
  const unsubProdutos = subscribeProdutos(list => { produtos = list; pLoaded = true; tryRender() }, onErr)

  return () => { unsubVendas?.(); unsubCompras?.(); unsubProdutos?.() }
}

function buildRelatorio(vendas, compras, produtos, periodo, ordem) {
  const comprasPorPedido = indexComprasPorPedido(compras)
  const produtosPorId = new Map(produtos.map(p => [p.id, p]))
  const vendasMes = vendasNoPeriodo(vendas, periodo.de, periodo.ate)

  let totUnidades = 0, totCusto = 0, totVenda = 0
  const cards = []

  const entradas = vendasMes.map(v => {
    const itens = itensComCusto(v, comprasPorPedido, produtosPorId)
    const custoVenda = itens.reduce((s, it) => s + toNumero(it.custo), 0)
    const valorVenda = itens.reduce((s, it) => s + toNumero(it.venda), 0)
    return { v, itens, custoVenda, valorVenda, lucroVenda: valorVenda - custoVenda }
  })

  ordenarVendas(entradas, ordem).forEach(({ v, itens, custoVenda, valorVenda, lucroVenda }) => {
    totUnidades += itens.reduce((s, it) => s + (it.quantidade || 1), 0)
    totCusto += custoVenda
    totVenda += valorVenda

    const tbody = document.createElement('tbody')
    itens.forEach(it => {
      tbody.appendChild(el('tr', {},
        el('td', { class: 'td-name', title: it.nome || '' }, it.nome),
        el('td', { class: 'td-money' }, brl(it.custo)),
        el('td', { class: 'td-money' }, brl(it.venda)),
        el('td', { class: 'td-money' }, brl(it.venda - it.custo)),
      ))
    })
    tbody.appendChild(el('tr', { class: 'dre-row-total' },
      el('td', {}, 'Total da venda'),
      el('td', { class: 'td-money' }, brl(custoVenda)),
      el('td', { class: 'td-money' }, brl(valorVenda)),
      el('td', { class: 'td-money' }, brl(lucroVenda)),
    ))

    const pag = v.formaPagamento || '—'
    cards.push(el('div', { class: 'venda-det-card' },
      el('div', { class: 'venda-det-head' },
        el('span', { class: 'venda-det-cliente' }, v.cliente || '—'),
        el('span', { class: 'venda-det-meta' }, `${fullDate(dataVenda(v))} · ${pag}`),
      ),
      el('div', { class: 'table-wrapper' },
        el('table', { class: 'data-table venda-det-table' },
          el('thead', {}, el('tr', {},
            el('th', {}, 'Produto'),
            el('th', { class: 'th-money' }, 'Custo'),
            el('th', { class: 'th-money' }, 'Venda'),
            el('th', { class: 'th-money' }, 'Lucro'),
          )),
          tbody
        )
      )
    ))
  })

  const totLucro = totVenda - totCusto
  const margem = totVenda ? (totLucro / totVenda) * 100 : 0

  const kpis = el('div', { class: 'pedidos-stats' },
    kpiCard('Vendas', String(vendasMes.length), ''),
    kpiCard('Venda Total', brl(totVenda), 'green'),
    kpiCard('Custo Total', brl(totCusto), ''),
    kpiCard('Lucro Total', brl(totLucro), totLucro >= 0 ? 'green' : 'red'),
    kpiCard('Margem', `${margem.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`, ''),
  )

  if (!vendasMes.length) {
    return el('div', {}, kpis, el('div', { class: 'empty-state' }, el('p', {}, 'Nenhuma venda no período.')))
  }

  // Total geral do período — mesmo fechamento do rodapé do relatório impresso.
  const totalGeral = el('div', { class: 'table-wrapper venda-det-total-geral' },
    el('table', { class: 'data-table venda-det-table' },
      el('tbody', {},
        el('tr', { class: 'dre-row-final' },
          el('td', {}, `TOTAL GERAL (${vendasMes.length} ${vendasMes.length === 1 ? 'venda' : 'vendas'}, ${totUnidades} ${totUnidades === 1 ? 'item' : 'itens'})`),
          el('td', { class: 'td-money' }, brl(totCusto)),
          el('td', { class: 'td-money' }, brl(totVenda)),
          el('td', { class: 'td-money' }, brl(totLucro)),
        )
      )
    )
  )

  return el('div', {}, kpis, el('div', { class: 'venda-det-list' }, ...cards), totalGeral)
}

function kpiCard(label, value, cls) {
  return el('div', { class: 'pedido-stat' },
    el('div', { class: 'pedido-stat-label' }, label),
    el('div', { class: `pedido-stat-value ${cls}` }, value),
  )
}
