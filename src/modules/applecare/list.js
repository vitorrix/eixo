import { el, mount } from '../../shared/utils/dom.js'
import { fullDate, shortDate } from '../../shared/utils/formatters.js'
import { openModal, openConfirm } from '../../shared/components/Modal.js'
import { toolbarCard, searchWithIcon, toolbarMeta } from '../../shared/components/ToolbarCard.js'
import { renderRowActions } from '../../shared/components/RowActions.js'
import { createSortableHead } from '../../shared/components/SortableHead.js'
import { createAutocomplete } from '../../shared/components/Autocomplete.js'
import { toastSuccess, toastError } from '../../shared/components/Toast.js'
import { normalizarTexto } from '../../shared/utils/dicionarioCores.js'
import { buildNomeMap, comContatoVivo } from '../../shared/utils/nomeVivo.js'
import {
  createApplecare, updateApplecare, deleteApplecare, cancelarApplecare, reativarApplecare, desfazerUltimoRecebimento,
} from './service.js'
import { situacao, SITUACAO_META, diasAteVencimento, usdPorMes, usd, hojeISO } from './regras.js'
import { abrirCobrancaModal } from './cobranca.js'

const num = v => parseFloat(String(v).replace(',', '.')) || 0

export function renderApplecare(container, contratos, clientes = []) {
  // Nome e telefone do responsável vêm do CADASTRO do cliente (pelo clienteId),
  // não da cópia gravada no contrato — editar o telefone em Clientes vale aqui
  // (inclusive na mensagem de cobrança).
  let clientesLista = clientes
  let clientesMapa = buildNomeMap(clientes, e => e)
  const vivo = lista => lista.map(c => comContatoVivo(c, clientesMapa, 'responsavel'))
  let todos = vivo(contratos)

  // ── Filtros ───────────────────────────────────────────────────────────────
  const buscaInp = el('input', { type: 'search', class: 'field-input', placeholder: 'Buscar aparelho, serial, contrato ou responsável...' })
  const filtroSel = el('select', { class: 'field-select' },
    el('option', { value: 'ativos' }, 'Ativos'),
    el('option', { value: 'cobrar' }, 'A cobrar / atrasados'),
    el('option', { value: 'sem-responsavel' }, 'Sem responsável'),
    el('option', { value: 'proprio' }, 'Próprios (Baruk)'),
    el('option', { value: 'cancelados' }, 'Cancelados'),
    el('option', { value: 'todos' }, 'Todos'),
  )
  buscaInp.addEventListener('input', renderRows)
  filtroSel.addEventListener('change', renderRows)

  // ── Tabela (toda coluna de dados é ordenável) ─────────────────────────────
  // Padrão: o que pede atenção primeiro (sem dono → atrasado → a cobrar), e
  // dentro de cada grupo o vencimento mais próximo.
  const sortHead = createSortableHead([
    { key: 'aparelho',    label: 'Aparelho' },
    { key: 'serial',      label: 'Nº de série' },
    { key: 'contrato',    label: 'Contrato' },
    { key: 'responsavel', label: 'Responsável' },
    { key: 'valor',       label: 'Valor Apple' },
    { key: 'venc',        label: 'Próx. cobrança' },
    { key: 'situacao',    label: 'Situação' },
    { key: null,          label: '', cls: 'col-actions' },
  ], {
    initialCol: 'situacao',
    initialDir: 'asc',
    sortValue: (c, key) => {
      switch (key) {
        case 'aparelho':    return c.aparelho || ''
        case 'serial':      return c.serial || ''
        case 'contrato':    return c.contrato || ''
        case 'responsavel': return c.responsavel || '~'
        case 'valor':       return c.periodo === 'anual' ? c.valorUsd / 12 : c.valorUsd
        case 'venc':        return c.proximaCobranca || ''
        case 'situacao':    return (SITUACAO_META[situacao(c)]?.ordem ?? 9) * 100000 + (diasAteVencimento(c) + 50000)
        default:            return ''
      }
    },
    onSort: () => renderRows(),
  })

  const tbody = document.createElement('tbody')
  const tableWrap = el('div', { class: 'table-wrapper' }, el('table', { class: 'data-table' },
    el('thead', {}, el('tr', {}, ...sortHead.ths)), tbody))
  const vazio = el('div', { class: 'empty-state' })
  const statsWrap = el('div', { class: 'pedidos-stats' })
  const countBadge = el('span', { class: 'count-badge' }, '0')

  function stat(label, valor, sub, cor) {
    return el('div', { class: 'pedido-stat' },
      el('div', { class: 'pedido-stat-label' }, label),
      el('div', { class: `pedido-stat-value ${cor || ''}` }, valor),
      sub ? el('div', { class: 'pedido-stat-sub' }, sub) : null)
  }

  function renderStats() {
    const ativos = todos.filter(c => c.status !== 'cancelado')
    const soma = fn => ativos.filter(fn).reduce((s, c) => s + usdPorMes(c), 0)
    const clientes = ativos.filter(c => c.responsavelTipo === 'cliente')
    const atrasados = ativos.filter(c => situacao(c) === 'atrasado')
    const semDono = ativos.filter(c => c.responsavelTipo === 'nenhum')
    statsWrap.replaceChildren(
      stat('Contratos ativos', String(ativos.length), `${todos.length - ativos.length} cancelado(s)`),
      stat('Clientes pagam / mês', usd(soma(c => c.responsavelTipo === 'cliente')), `${clientes.length} contrato(s)`),
      stat('Custo Baruk / mês', usd(soma(c => c.responsavelTipo === 'baruk')), 'aparelhos próprios'),
      stat('Atrasados', String(atrasados.length), atrasados.length ? 'cobrança vencida sem baixa' : 'tudo em dia', atrasados.length ? 'red' : ''),
      stat('Sem responsável', String(semDono.length),
        semDono.length ? `${usd(semDono.reduce((s, c) => s + usdPorMes(c), 0))}/mês sem reembolso` : 'nenhum', semDono.length ? 'red' : ''),
    )
  }

  function renderRows() {
    const q = normalizarTexto(buscaInp.value)
    const f = filtroSel.value
    const lista = sortHead.sort(todos
      .filter(c => {
        const s = situacao(c)
        if (f === 'ativos') return s !== 'cancelado'
        if (f === 'cobrar') return s === 'a-cobrar' || s === 'atrasado'
        if (f === 'sem-responsavel') return s === 'sem-responsavel'
        if (f === 'proprio') return s === 'proprio'
        if (f === 'cancelados') return s === 'cancelado'
        return true
      })
      .filter(c => !q || normalizarTexto(`${c.aparelho} ${c.serial} ${c.contrato} ${c.responsavel}`).includes(q)))

    countBadge.textContent = String(lista.length)
    tableWrap.style.display = lista.length ? '' : 'none'
    vazio.style.display = lista.length ? 'none' : ''
    vazio.replaceChildren(el('p', {}, todos.length ? 'Nenhum contrato neste filtro.' : 'Nenhum contrato cadastrado. Clique em "+ Novo contrato".'))
    renderStats()

    tbody.replaceChildren(...lista.map(c => {
      const s = situacao(c)
      const meta = SITUACAO_META[s]
      const dias = diasAteVencimento(c)
      const vencTxt = c.status === 'cancelado'
        ? `cancelado em ${fullDate(c.canceladoEm)}`
        : fullDate(c.proximaCobranca)
      const vencSub = c.status === 'cancelado' || s === 'proprio' || s === 'sem-responsavel' ? null
        : dias < 0 ? `atrasado há ${-dias} dia${dias === -1 ? '' : 's'}` : dias === 0 ? 'vence hoje' : `em ${dias} dia${dias === 1 ? '' : 's'}`
      return el('tr', {},
        el('td', {}, c.aparelho || '—'),
        el('td', { class: 'td-date' }, c.serial || '—'),
        el('td', { class: 'td-date' }, c.contrato || '—'),
        el('td', {}, c.responsavel || el('span', { class: 'text-muted' }, '—')),
        el('td', { class: 'td-money' }, `${usd(c.valorUsd)}/${c.periodo === 'anual' ? 'ano' : 'mês'}`),
        el('td', { class: 'td-date' }, vencTxt, vencSub ? el('div', { style: `font-size:11px;${dias < 0 ? 'color:var(--color-danger)' : ''}` }, vencSub) : null),
        el('td', {}, el('span', { class: `status-badge ${meta.badge}` }, meta.label)),
        el('td', {}, acoes(c, s)),
      )
    }))
  }

  function acoes(c, s) {
    const wrap = el('div', { class: 'row-actions' })
    if (c.status !== 'cancelado' && c.responsavelTipo === 'cliente') {
      const b = el('button', { type: 'button', class: `btn btn-sm ${s === 'atrasado' || s === 'a-cobrar' ? 'btn-primary' : 'btn-outline'}` }, 'Cobrar')
      b.addEventListener('click', () => abrirCobrancaModal(c))
      wrap.appendChild(b)
    }
    const hist = el('button', { type: 'button', class: 'btn btn-sm btn-ghost', title: 'Histórico de recebimentos' }, `Histórico (${(c.historico || []).length})`)
    hist.addEventListener('click', () => abrirHistorico(c))
    wrap.appendChild(hist)
    const cancel = el('button', { type: 'button', class: 'btn btn-sm btn-ghost' }, c.status === 'cancelado' ? 'Reativar' : 'Cancelar')
    cancel.addEventListener('click', () => c.status === 'cancelado' ? reativar(c) : cancelar(c))
    wrap.appendChild(cancel)
    wrap.appendChild(renderRowActions({ canEdit: true, canDelete: true, onEdit: () => abrirForm(c), onDelete: () => excluir(c) }))
    return wrap
  }

  // ── Ações ─────────────────────────────────────────────────────────────────
  function cancelar(c) {
    openConfirm({
      title: 'Cancelar Apple Care',
      message: `Marcar "${c.aparelho}"${c.responsavel ? ' de ' + c.responsavel : ''} como cancelado? Lembre de cancelar também na Apple — o histórico fica guardado.`,
      confirmLabel: 'Marcar como cancelado',
      danger: true,
      onConfirm: async () => {
        try { await cancelarApplecare(c.id, hojeISO()); toastSuccess('Contrato cancelado.') }
        catch (err) { console.error(err); toastError('Erro ao cancelar.') }
      },
    })
  }
  async function reativar(c) {
    try { await reativarApplecare(c.id); toastSuccess('Contrato reativado.') }
    catch (err) { console.error(err); toastError('Erro ao reativar.') }
  }
  function excluir(c) {
    openConfirm({
      title: 'Excluir contrato',
      message: `Excluir "${c.aparelho}"${c.responsavel ? ' de ' + c.responsavel : ''} e todo o histórico de recebimentos? Isso não pode ser desfeito — se o cliente só parou de pagar, prefira "Cancelar".`,
      confirmLabel: 'Excluir', danger: true,
      onConfirm: async () => {
        try { await deleteApplecare(c.id); toastSuccess('Contrato excluído.') }
        catch (err) { console.error(err); toastError('Erro ao excluir.') }
      },
    })
  }

  function abrirHistorico(c) {
    openModal({
      title: `🕓 Histórico — ${c.aparelho}${c.responsavel ? ' · ' + c.responsavel : ''}`,
      size: 'lg',
      renderBody: (body, close) => {
        const hist = [...(c.historico || [])].reverse()
        const tb = el('tbody', {}, ...hist.map(h => el('tr', {},
          el('td', { class: 'td-date' }, fullDate(h.vencimento)),
          el('td', { class: 'td-date' }, fullDate(h.pagoEm)),
          el('td', { class: 'td-money' }, usd(h.valorUsd)),
          el('td', { class: 'td-money' }, `R$ ${(h.cotacao || 0).toFixed(4).replace('.', ',')}`),
          el('td', { class: 'td-money' }, `R$ ${(h.valorBrl || 0).toFixed(2).replace('.', ',')}`),
        )))
        const desfazer = el('button', { type: 'button', class: 'btn btn-ghost' }, 'Desfazer último recebimento')
        desfazer.style.display = hist.length ? '' : 'none'
        desfazer.addEventListener('click', () => {
          openConfirm({
            title: 'Desfazer recebimento',
            message: `Apagar o recebimento do vencimento ${fullDate(c.historico.at(-1).vencimento)} e voltar a cobrança para essa data?`,
            confirmLabel: 'Desfazer', danger: true,
            onConfirm: async () => {
              try { await desfazerUltimoRecebimento(c); toastSuccess('Recebimento desfeito.'); close() }
              catch (err) { console.error(err); toastError('Erro ao desfazer.') }
            },
          })
        })
        const fechar = el('button', { type: 'button', class: 'btn btn-ghost' }, 'Fechar')
        fechar.addEventListener('click', close)
        mount(body,
          hist.length
            ? el('div', { class: 'table-wrapper' }, el('table', { class: 'data-table' },
                el('thead', {}, el('tr', {}, ...['Vencimento', 'Pago em', 'Valor Apple', 'Cotação', 'Recebido (R$)'].map(t => el('th', {}, t)))), tb))
            : el('p', { class: 'text-muted' }, 'Nenhum recebimento registrado ainda.'),
          el('div', { class: 'modal-footer' }, desfazer, fechar))
      },
    })
  }

  // ── Formulário ────────────────────────────────────────────────────────────
  function abrirForm(c = null) {
    const clientes = clientesLista
    const editando = !!c
    openModal({
      title: editando ? '✏️ Editar contrato Apple Care' : '🛡️ Novo contrato Apple Care',
      renderBody: (body, close) => {
        let clienteSel = editando && c.clienteId ? clientes.find(x => x.id === c.clienteId) || null : null
        const inp = (v, ph, extra = {}) => el('input', { type: 'text', class: 'field-input', placeholder: ph || '', value: v ?? '', ...extra })
        const aparelhoInp = inp(c?.aparelho, 'Ex: iPhone 17 Pro Max')
        const serialInp = inp(c?.serial, 'Número de série')
        const contratoInp = inp(c?.contrato, 'Nº do contrato Apple')
        const valorInp = inp(c ? String(c.valorUsd).replace('.', ',') : '', 'Ex: 13,99', { inputmode: 'decimal' })
        const periodoSel = el('select', { class: 'field-select' },
          el('option', { value: 'mensal' }, 'Mensal'), el('option', { value: 'anual' }, 'Anual'))
        periodoSel.value = c?.periodo || 'mensal'
        const vencInp = el('input', { type: 'date', class: 'field-input', value: c?.proximaCobranca || '' })
        const tipoSel = el('select', { class: 'field-select' },
          el('option', { value: 'cliente' }, 'Cliente (me paga)'),
          el('option', { value: 'baruk' }, 'Baruk (aparelho próprio)'),
          el('option', { value: 'nenhum' }, 'Sem responsável'))
        tipoSel.value = c?.responsavelTipo || 'cliente'
        const telInp = inp(c?.telefone, 'DDD + número (WhatsApp)')
        const telAjuda = el('small', { class: 'text-muted' })
        // Cliente cadastrado com telefone: o número vem do cadastro e não se edita
        // aqui (muda em Clientes). Sem cadastro ou sem telefone nele: digita à mão.
        const aplicarCliente = x => {
          const doCadastro = !!(x && (x.phone || '').trim())
          if (doCadastro) telInp.value = x.phone
          telInp.disabled = doCadastro
          telAjuda.textContent = doCadastro ? 'Vem do cadastro do cliente — para mudar, edite em Clientes.' : ''
        }
        const cliAc = createAutocomplete({
          placeholder: 'Buscar cliente...', items: clientes.map(x => x.name), initialValue: c?.responsavel && c.responsavelTipo === 'cliente' ? c.responsavel : '',
          onSelect: v => {
            const x = clientes.find(k => k.name === v)
            clienteSel = x || null
            aplicarCliente(x)
          },
        })
        cliAc.el.addEventListener('input', () => {
          const x = clientes.find(k => k.name === cliAc.getValue().trim()) || null
          clienteSel = x
          aplicarCliente(x)
        })
        aplicarCliente(clienteSel)
        const clienteBox = el('div', {},
          el('div', { class: 'field' }, el('label', {}, 'Cliente responsável'), cliAc.el),
          el('div', { class: 'field' }, el('label', {}, 'Telefone (para cobrar)'), telInp, telAjuda))
        const mostrar = () => { clienteBox.style.display = tipoSel.value === 'cliente' ? '' : 'none' }
        tipoSel.addEventListener('change', mostrar); mostrar()
        const obsInp = el('textarea', { class: 'field-input', rows: '2', placeholder: 'Observações' })
        obsInp.value = c?.observacoes || ''

        const cancelar = el('button', { type: 'button', class: 'btn btn-ghost' }, 'Cancelar')
        cancelar.addEventListener('click', close)
        const salvar = el('button', { type: 'button', class: 'btn btn-primary' }, editando ? 'Salvar alterações' : 'Salvar contrato')
        salvar.addEventListener('click', async () => {
          if (!aparelhoInp.value.trim()) return toastError('Informe o aparelho.')
          if (!(num(valorInp.value) > 0)) return toastError('Informe o valor em dólar.')
          if (!vencInp.value) return toastError('Informe a data da próxima cobrança.')
          const nome = cliAc.getValue().trim()
          if (tipoSel.value === 'cliente' && !nome) return toastError('Informe o cliente — ou escolha "Sem responsável".')
          const x = clienteSel && clienteSel.name === nome ? clienteSel : clientes.find(k => k.name === nome) || null
          const dados = {
            aparelho: aparelhoInp.value, serial: serialInp.value, contrato: contratoInp.value,
            valorUsd: num(valorInp.value), periodo: periodoSel.value, proximaCobranca: vencInp.value,
            responsavelTipo: tipoSel.value, clienteId: x?.id || null, responsavel: nome, telefone: telInp.value,
            observacoes: obsInp.value,
          }
          salvar.disabled = true
          try {
            if (editando) await updateApplecare(c.id, dados); else await createApplecare(dados)
            toastSuccess(editando ? 'Contrato atualizado.' : 'Contrato cadastrado.')
            close()
          } catch (err) {
            console.error(err); toastError('Erro ao salvar o contrato.'); salvar.disabled = false
          }
        })

        const campo = (label, node) => el('div', { class: 'field' }, el('label', {}, label), node)
        mount(body,
          campo('Aparelho', aparelhoInp), campo('Número de série', serialInp), campo('Nº do contrato', contratoInp),
          campo('Valor cobrado pela Apple (US$)', valorInp), campo('Período', periodoSel),
          campo('Próxima cobrança', vencInp),
          campo('Quem paga', tipoSel), clienteBox, campo('Observações', obsInp),
          el('div', { class: 'modal-footer' }, cancelar, salvar))
      },
    })
  }

  const novoBtn = el('button', { type: 'button', class: 'btn btn-primary' }, '+ Novo contrato')
  novoBtn.addEventListener('click', () => abrirForm())

  mount(container,
    toolbarCard(novoBtn, searchWithIcon(buscaInp), filtroSel, toolbarMeta(countBadge)),
    statsWrap, tableWrap, vazio)
  renderRows()

  return {
    update(novos, clientesNovos = clientesLista) {
      clientesLista = clientesNovos
      clientesMapa = buildNomeMap(clientesNovos, e => e)
      todos = vivo(novos)
      renderRows()
    },
  }
}
