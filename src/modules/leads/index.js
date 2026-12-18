import { el, mount } from '../../shared/utils/dom.js'
import { toastError } from '../../shared/components/Toast.js'
import { subscribeLeads } from './service.js'
import { renderLeadsBoard } from './board.js'
import { renderLeadsHistorico } from './historico.js'
import { canalDoLead, canalIcon } from './constants.js'

// TODO: fase 2 - Instagram DM (mais uma origem entrando no mesmo quadro)

// Canais que aparecem na tela (Quadro e Histórico). É só um filtro de visão —
// as mensagens continuam chegando e sendo gravadas de todos os canais. A escolha
// fica salva neste navegador.
const CHAVE_CANAIS = 'eixo.leads.canais'
const CANAIS = [
  { key: 'whatsapp',  label: 'WhatsApp' },
  { key: 'instagram', label: 'Instagram' },
]

function lerCanais() {
  try {
    const salvo = JSON.parse(localStorage.getItem(CHAVE_CANAIS))
    if (Array.isArray(salvo)) return new Set(salvo.filter(c => CANAIS.some(x => x.key === c)))
  } catch { /* sem preferência salva ou inválida: mostra todos */ }
  return new Set(CANAIS.map(c => c.key))
}

export function render(container) {
  mount(container, el('div', { class: 'loading' }, 'Carregando leads...'))

  const canais = lerCanais()
  let todosLeads = []
  const visiveis = () => todosLeads.filter(l => canais.has(canalDoLead(l)))

  const filtroCanal = el('div', { class: 'lead-canal-filtro' }, el('span', { class: 'lead-canal-filtro-lbl' }, 'Mostrar:'))
  for (const c of CANAIS) {
    const chk = el('input', { type: 'checkbox' })
    chk.checked = canais.has(c.key)
    chk.addEventListener('change', () => {
      if (chk.checked) canais.add(c.key); else canais.delete(c.key)
      try { localStorage.setItem(CHAVE_CANAIS, JSON.stringify([...canais])) } catch { /* sem localStorage: vale só nesta visita */ }
      lbl.classList.toggle('ativo', chk.checked)
      const lista = visiveis()
      controllers?.quadro.update(lista)
      controllers?.historico.update(lista)
    })
    const lbl = el('label', { class: `lead-canal-chip${chk.checked ? ' ativo' : ''}` }, chk, canalIcon(c.key), el('span', {}, c.label))
    filtroCanal.appendChild(lbl)
  }

  let controllers = null
  let firstLoad = true

  const secQuadro = el('div', { class: 'orc-section active' })
  const secHistorico = el('div', { class: 'orc-section' })

  const tabQuadro = el('button', { type: 'button', class: 'config-tab-btn active' }, 'Quadro')
  const tabHistorico = el('button', { type: 'button', class: 'config-tab-btn' }, 'Histórico')
  const abas = [[tabQuadro, secQuadro], [tabHistorico, secHistorico]]
  function ativar(tab, sec) {
    for (const [t, s] of abas) { t.classList.toggle('active', t === tab); s.classList.toggle('active', s === sec) }
  }
  tabQuadro.addEventListener('click', () => ativar(tabQuadro, secQuadro))
  tabHistorico.addEventListener('click', () => ativar(tabHistorico, secHistorico))

  const unsubscribe = subscribeLeads(
    leadsDoBanco => {
      todosLeads = leadsDoBanco
      const leads = visiveis()
      if (firstLoad) {
        firstLoad = false
        mount(container,
          el('div', { class: 'page-header' }, el('h2', {}, 'Leads')),
          el('div', { class: 'orc-tabs-center' }, el('div', { class: 'config-tab-bar' }, tabQuadro, tabHistorico)),
          filtroCanal,
          secQuadro, secHistorico,
        )
        const historico = renderLeadsHistorico(secHistorico, leads, { canaisAtivos: () => canais })
        controllers = {
          quadro: renderLeadsBoard(secQuadro, leads, {
            onVerHistorico: status => { historico.mostrar(status); ativar(tabHistorico, secHistorico) },
            canaisAtivos: () => canais,
          }),
          historico,
        }
      } else {
        controllers?.quadro.update(leads)
        controllers?.historico.update(leads)
      }
    },
    err => {
      console.error(err)
      mount(container, el('p', { class: 'text-muted' }, 'Erro ao carregar leads.'))
      toastError('Falha na conexão com o banco de dados.')
    }
  )

  return unsubscribe
}
