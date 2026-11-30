import { collection, getDocs } from 'firebase/firestore'
import { createSortableHead } from '../../shared/components/SortableHead.js'
import { db } from '../../firebase.js'
import { el, mount } from '../../shared/utils/dom.js'
import { brl, fullDate } from '../../shared/utils/formatters.js'
import { toastError } from '../../shared/components/Toast.js'
import { abrirReciboHistorico } from '../../shared/components/ReciboModais.js'
import { getEmpresa } from '../configuracoes/service.js'
import { subscribeClientes } from '../clientes/service.js'

const PAGE_SIZE_OPTIONS = [20, 50, 100]

function filterGroup(labelText, widgetEl) {
  return el('div', { class: 'busca-filter-group' },
    el('span', { class: 'busca-filter-label' }, labelText),
    widgetEl
  )
}

function kpiCard(label, value, cls) {
  return el('div', { class: 'pedido-stat' },
    el('div', { class: 'pedido-stat-label' }, label),
    el('div', { class: `pedido-stat-value ${cls || ''}` }, value),
  )
}

// Histórico de vendas importado do sistema anterior (E-gestor) — só consulta
// e emissão de recibo pra cliente antigo que liga pedindo o comprovante.
// Não alimenta DRE/Fluxo de Caixa nem nenhum relatório atual: é um arquivo
// morto, à parte de Vendas/Financeiro. Coleção só leitura (ver firestore.rules) —
// importada uma vez via script com firebase-admin, nunca escrita pelo app.
export function renderEgestor(container) {
  mount(container, el('div', { class: 'loading' }, 'Carregando histórico...'))
  return _init(container)
}

function _init(container) {
  let vendas = []
  let clientes = []
  let empresa = {}
  let currentPage = 1
  let pageSize = PAGE_SIZE_OPTIONS[0]

  const buscaInp = el('input', {
    type: 'search', class: 'busca-search-input', autocomplete: 'off',
    placeholder: 'Buscar por cliente ou produto... ex: Ricardo Bayona, iPhone 15',
  })
  const deInp  = el('input', { type: 'date', class: 'field-select', autocomplete: 'off' })
  const ateInp = el('input', { type: 'date', class: 'field-select', autocomplete: 'off' })
  const filtersRow = el('div', { class: 'busca-filters-row' },
    filterGroup('De', deInp),
    filterGroup('Até', ateInp),
  )

  const statsRow = el('div', { class: 'pedidos-stats hidden' })

  // "Mais recentes" (data desc) é o padrão — é como o relatório do sistema
  // anterior já vinha ordenado, mantendo a leitura que o Vitor já conhece.
  const sortHead = createSortableHead([
    { key: 'data',      label: 'Data' },
    { key: 'cliente',   label: 'Cliente' },
    { key: 'produtos',  label: 'Produtos' },
    { key: 'pagamento', label: 'Pagamento' },
    { key: 'valor',     label: 'Valor', cls: 'th-money' },
    { key: null,        label: '', cls: 'col-actions' },
  ], {
    initialCol: 'data',
    initialDir: 'desc',
    sortValue: (v, key) => {
      switch (key) {
        case 'data':      return v.dataConfirmacao || v.dataCriacao || ''
        case 'cliente':   return v.cliente || ''
        case 'produtos':  return (v.itens || []).map(it => it.produto).filter(Boolean).join(', ')
        case 'pagamento': return v.formaPagamento || ''
        case 'valor':     return v.totalVenda || 0
        default:          return ''
      }
    },
    onSort: () => resetPageAndRefresh(),
  })

  const tbody = document.createElement('tbody')
  const table = el('table', { class: 'data-table' },
    el('thead', {}, el('tr', {}, ...sortHead.ths)),
    tbody
  )
  const tableWrap = el('div', { class: 'table-wrapper hidden' }, table)
  const emptyMsg = el('p', {}, 'Busque por cliente, produto, ou selecione um período pra ver as vendas do sistema anterior.')
  const emptyState = el('div', { class: 'empty-state' }, emptyMsg)

  const pageInfo = el('span', { class: 'busca-page-info' })
  const prevBtn = el('button', { type: 'button', class: 'btn-link' }, '‹ Anterior')
  const nextBtn = el('button', { type: 'button', class: 'btn-link' }, 'Próxima ›')
  prevBtn.addEventListener('click', () => { if (currentPage > 1) { currentPage--; refresh() } })
  nextBtn.addEventListener('click', () => { currentPage++; refresh() })
  const pageSizeSelect = el('select', { class: 'field-select busca-page-size' },
    ...PAGE_SIZE_OPTIONS.map(n => el('option', { value: n }, `${n} por página`)))
  pageSizeSelect.addEventListener('change', () => {
    pageSize = Number(pageSizeSelect.value)
    currentPage = 1
    refresh()
  })
  const paginationRow = el('div', { class: 'busca-pagination hidden' }, pageSizeSelect, pageInfo, prevBtn, nextBtn)

  function filteredList() {
    const q = buscaInp.value.trim().toLowerCase()
    const de = deInp.value
    const ate = ateInp.value
    if (!q && !de && !ate) return null // nenhum filtro ativo ainda
    const list = vendas.filter(v => {
      if (q) {
        const noCliente = (v.clienteBusca || '').includes(q)
        const noProduto = (v.produtosBusca || '').includes(q)
        if (!noCliente && !noProduto) return false
      }
      if (de && v.dataConfirmacao < de) return false
      if (ate && v.dataConfirmacao > ate) return false
      return true
    })
    return sortHead.sort(list)
  }

  function resetPageAndRefresh() { currentPage = 1; refresh() }

  function refresh() {
    const list = filteredList()

    if (list === null) {
      tableWrap.classList.add('hidden')
      paginationRow.classList.add('hidden')
      statsRow.classList.add('hidden')
      emptyState.classList.remove('hidden')
      emptyMsg.textContent = 'Busque por cliente, produto, ou selecione um período pra ver as vendas do sistema anterior.'
      return
    }
    if (!list.length) {
      tableWrap.classList.add('hidden')
      paginationRow.classList.add('hidden')
      statsRow.classList.add('hidden')
      emptyState.classList.remove('hidden')
      emptyMsg.textContent = 'Nenhuma venda encontrada.'
      return
    }
    tableWrap.classList.remove('hidden')
    emptyState.classList.add('hidden')

    const totalValor = list.reduce((s, v) => s + (v.totalVenda || 0), 0)
    statsRow.replaceChildren(
      kpiCard('Vendas encontradas', String(list.length)),
      kpiCard('Valor total', brl(totalValor), 'green'),
      kpiCard('Ticket médio', brl(totalValor / list.length)),
    )
    statsRow.classList.remove('hidden')

    const totalPages = Math.max(1, Math.ceil(list.length / pageSize))
    if (currentPage > totalPages) currentPage = totalPages
    if (currentPage < 1) currentPage = 1
    const pageSlice = list.slice((currentPage - 1) * pageSize, currentPage * pageSize)

    pageInfo.textContent = `Página ${currentPage} de ${totalPages}`
    prevBtn.disabled = currentPage <= 1
    nextBtn.disabled = currentPage >= totalPages
    paginationRow.classList.remove('hidden')

    tbody.replaceChildren()
    pageSlice.forEach(v => {
      const produtosTxt = (v.itens || []).map(it => it.produto).filter(Boolean).join(', ') || '—'
      const reciboBtn = el('button', { type: 'button', class: 'btn btn-sm btn-outline' }, 'Recibo')
      reciboBtn.addEventListener('click', () => abrirReciboModal(v))

      const clienteCell = el('td', { class: 'td-name', title: v.cliente || '' },
        el('div', {}, v.cliente || '—'),
        el('div', { class: 'egestor-codigo' }, `Nº E-${v.codigoOriginal}`),
      )
      const pagamentoCell = v.formaPagamento
        ? el('td', {}, el('span', { class: 'egestor-pagamento' }, v.formaPagamento))
        : el('td', { class: 'text-muted' }, '—')

      tbody.appendChild(el('tr', {},
        el('td', { class: 'td-date' }, fullDate(v.dataConfirmacao || v.dataCriacao)),
        clienteCell,
        el('td', {}, produtosTxt),
        pagamentoCell,
        el('td', { class: 'td-money' }, brl(v.totalVenda)),
        el('td', { class: 'col-actions' }, reciboBtn),
      ))
    })
  }

  function abrirReciboModal(venda) {
    abrirReciboHistorico(venda, { empresa, cliente: clientes.find(c => c.name === venda.cliente) })
  }

  buscaInp.addEventListener('input', resetPageAndRefresh)
  deInp.addEventListener('change', resetPageAndRefresh)
  ateInp.addEventListener('change', resetPageAndRefresh)

  async function carregar() {
    try {
      const snap = await getDocs(collection(db, 'vendasHistoricas'))
      // produtosBusca: string de busca com a descrição de todos os itens da
      // venda, em minúsculo — dá pra achar "quem já comprou X" digitando o
      // nome do produto, igual já funciona pra nome de cliente (clienteBusca,
      // que já vem pronto do import). Calculado uma vez aqui, não fica salvo
      // no Firestore (coleção é só leitura, ver comentário de renderEgestor).
      vendas = snap.docs.map(d => {
        const v = { id: d.id, ...d.data() }
        v.produtosBusca = (v.itens || []).map(it => it.produto).filter(Boolean).join(' ').toLowerCase()
        return v
      })

      mount(container,
        buscaInp,
        filtersRow,
        statsRow,
        tableWrap,
        emptyState,
        paginationRow,
      )
      refresh()
    } catch (err) {
      console.error(err)
      mount(container, el('p', { class: 'text-muted' }, 'Erro ao carregar histórico.'))
      toastError('Falha na conexão com o banco de dados.')
    }
  }

  const unsubClientes = subscribeClientes(list => { clientes = list }, () => {})
  getEmpresa().then(e => { empresa = e }).catch(() => {})
  carregar()

  return () => { unsubClientes?.() }
}
