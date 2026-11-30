import { logout, isMaster, can } from '../auth/session.js'
import { navigate } from '../router/index.js'
import { el, svgEl, mount } from '../shared/utils/dom.js'
import { createCotacaoWidget } from '../shared/components/CotacaoDolar.js'
import { openHelp } from '../shared/components/HelpPanel.js'
import { valoresOcultosAtivos, alternarValoresOcultos } from '../shared/utils/valoresOcultos.js'
import { temaEscuroAtivo, alternarTema } from '../shared/utils/tema.js'

const PAGE_LABELS = {
  '/':              'Painel Inicial',
  '/pedidos':       'Pedidos',
  '/compras':       'Compras',
  '/vendas':        'Vendas',
  '/clientes':      'Clientes',
  '/leads':         'Leads',
  '/desejos':       'Lista de Desejos',
  '/fornecedores':  'Fornecedores',
  '/produtos':      'Produtos',
  '/busca':         'Busca',
  '/orcamentos':    'Orçamentos',
  '/relatorios':    'Relatórios',
  '/financeiro':    'Financeiro',
  '/motoboy':       'Roteiro do Motoboy',
  '/applecare':     'Apple Care+',
  '/tarefas':       'Tarefas',
  '/configuracoes': 'Configurações',
  '/usuarios':      'Usuários',
  '/ajuda':         'Ajuda & Tutorial',
}

const NAV_ICONS = {
  dashboard: [
    'M3 3h8v8H3V3zm0 10h8v8H3v-8zm10 0h8v8h-8v-8zm0-10h8v8h-8V3z'
  ],
  pedidos: [
    'M21 16V8a2 2 0 00-1-1.73l-7-4a2 2 0 00-2 0l-7 4A2 2 0 003 8v8a2 2 0 001 1.73l7 4a2 2 0 002 0l7-4A2 2 0 0021 16z',
    'M3.27 6.96L12 12.01l8.73-5.05M12 22.08V12'
  ],
  clientes: [
    'M20 21v-2a4 4 0 00-4-4H8a4 4 0 00-4 4v2',
    'M12 11a4 4 0 100-8 4 4 0 000 8z'
  ],
  desejos: [
    'M20.84 4.61a5.5 5.5 0 00-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 00-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 000-7.78z'
  ],
  leads: [
    'M21 11.5a8.38 8.38 0 01-.9 3.8 8.5 8.5 0 01-7.6 4.7 8.38 8.38 0 01-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 01-.9-3.8 8.5 8.5 0 014.7-7.6 8.38 8.38 0 013.8-.9h.5a8.48 8.48 0 018 8v.5z'
  ],
  compras: [
    'M6 2L3 6v14a2 2 0 002 2h14a2 2 0 002-2V6l-3-4z',
    'M3 6h18',
    'M16 10a4 4 0 01-8 0',
  ],
  vendas: [
    'M23 6l-9.5 9.5-5-5L1 18',
    'M17 6h6v6',
  ],
  orcamentos: [
    'M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2',
    'M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2',
    'M12 11v6M9 14h6',
  ],
  relatorios: [
    'M18 20V10M12 20V4M6 20v-6'
  ],
  financeiro: [
    'M12 2v20M17 5H9.5a3.5 3.5 0 000 7h5a3.5 3.5 0 010 7H6'
  ],
  motoboy: [
    'M5 18a3 3 0 100-6 3 3 0 000 6zM19 18a3 3 0 100-6 3 3 0 000 6z',
    'M12 17.5h-4.5M15 6h-3l-2 5.5 5 6M12 11.5H7M16.5 6H19',
  ],
  applecare: [
    'M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z',
    'M9 12l2 2 4-4',
  ],
  tarefas: [
    'M9 11l3 3L22 4',
    'M21 12v7a2 2 0 01-2 2H5a2 2 0 01-2-2V5a2 2 0 012-2h11'
  ],
  fornecedores: [
    'M3 9l9-7 9 7v11a2 2 0 01-2 2H5a2 2 0 01-2-2z',
    'M9 22V12h6v10'
  ],
  produtos: [
    'M20.59 13.41l-7.17 7.17a2 2 0 01-2.83 0L2 12V2h10l8.59 8.59a2 2 0 010 2.82z',
    'M7 7h.01'
  ],
  busca: [
    'M19 11a8 8 0 11-16 0 8 8 0 0116 0z',
    'M21 21l-4.35-4.35'
  ],
  configuracoes: [
    'M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3',
    'M1 14h6M9 8h6M17 16h6'
  ],
  usuarios: [
    'M12 15a3 3 0 100-6 3 3 0 000 6z',
    'M19.4 15a1.65 1.65 0 00.33 1.82l.06.06a2 2 0 010 2.83 2 2 0 01-2.83 0l-.06-.06a1.65 1.65 0 00-1.82-.33 1.65 1.65 0 00-1 1.51V21a2 2 0 01-4 0v-.09A1.65 1.65 0 009 19.4a1.65 1.65 0 00-1.82.33l-.06.06a2 2 0 01-2.83-2.83l.06-.06A1.65 1.65 0 004.68 15a1.65 1.65 0 00-1.51-1H3a2 2 0 010-4h.09A1.65 1.65 0 004.6 9a1.65 1.65 0 00-.33-1.82l-.06-.06a2 2 0 012.83-2.83l.06.06A1.65 1.65 0 009 4.68a1.65 1.65 0 001-1.51V3a2 2 0 014 0v.09a1.65 1.65 0 001 1.51 1.65 1.65 0 001.82-.33l.06-.06a2 2 0 012.83 2.83l-.06.06A1.65 1.65 0 0019.4 9a1.65 1.65 0 001.51 1H21a2 2 0 010 4h-.09a1.65 1.65 0 00-1.51 1z'
  ],
  ajuda: [
    'M12 22c5.523 0 10-4.477 10-10S17.523 2 12 2 2 6.477 2 12s4.477 10 10 10z',
    'M9.09 9a3 3 0 015.83 1c0 2-3 3-3 3M12 17h.01',
  ],
}

const NAV_ITEMS = [
  { path: '/',              label: 'Dashboard',      module: null,            iconKey: 'dashboard'     },
  { path: '/financeiro',    label: 'Financeiro',     module: 'financeiro',    iconKey: 'financeiro' },
  { path: '/orcamentos',    label: 'Orçamentos',     module: null,            iconKey: 'orcamentos'    },
  { path: '/motoboy',       label: 'Motoboy',        module: 'financeiro',    iconKey: 'motoboy'       },
  { path: '/applecare',     label: 'Apple Care+',    module: 'applecare',     iconKey: 'applecare'     },
  { path: '/pedidos',       label: 'Pedidos',        module: 'pedidos',       iconKey: 'pedidos'       },
  { path: '/compras',       label: 'Compras',        module: 'compras',       iconKey: 'compras'       },
  { path: '/vendas',        label: 'Vendas',         module: 'vendas',        iconKey: 'vendas'        },
  { path: '/busca',         label: 'Busca',          module: 'busca',         iconKey: 'busca' },
  { path: '/clientes',      label: 'Clientes',       module: 'clientes',      iconKey: 'clientes'      },
  { path: '/leads',         label: 'Leads',          module: 'leads',         iconKey: 'leads'         },
  { path: '/desejos',       label: 'Desejos',        module: 'clientes',      iconKey: 'desejos'       },
  { path: '/fornecedores',  label: 'Fornecedores',   module: 'fornecedores',  iconKey: 'fornecedores' },
  { path: '/produtos',      label: 'Produtos',       module: 'produtos',      iconKey: 'produtos' },
  { path: '/relatorios',    label: 'Relatórios',     module: 'relatorios',    iconKey: 'relatorios' },
  { path: '/configuracoes', label: 'Configurações',  module: 'configuracoes', iconKey: 'configuracoes' },
  { path: '/usuarios',      label: 'Usuários',       module: 'usuarios',      iconKey: 'usuarios' },
  { path: '/ajuda',         label: 'Ajuda',          module: null,            iconKey: 'ajuda' },
]

const SIDEBAR_COLLAPSED_KEY = 'eixo:sidebarCollapsed'

function isSidebarCollapsed() {
  return localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === '1'
}

function buildIcon(key) {
  const paths = NAV_ICONS[key] || []
  const svg = svgEl('svg', {
    viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
    'stroke-width': '1.75', 'stroke-linecap': 'round', 'stroke-linejoin': 'round',
    width: '18', height: '18', class: 'nav-svg-icon',
  })
  for (const d of paths) svg.appendChild(svgEl('path', { d }))
  return svg
}

export function renderLayout(container, profile) {
  const currentPath = window.location.hash.replace('#', '') || '/'
  const pageTitle = PAGE_LABELS[currentPath] || 'Eixo'

  const visibleItems = NAV_ITEMS.filter(item =>
    item.module === null || isMaster() || can(item.module, 'view')
  )

  // Contador de leads atrasados/vencendo hoje no próprio item do menu — "algo
  // visível assim que o usuário abre o sistema, sem precisar entrar no
  // módulo". Busca pontual (não onSnapshot): o layout é remontado em toda
  // navegação, um listener aqui ficaria aberto pra sempre sem nunca ser
  // fechado.
  let leadsBadgeEl = null
  let desejosBadgeEl = null

  const navLinks = visibleItems.map(item => {
    if (item.wip) {
      const link = el('div', { class: 'nav-link nav-link--wip', title: item.label },
        buildIcon(item.iconKey),
        el('span', { class: 'nav-label' }, item.label),
        el('span', { class: 'nav-wip-badge' }, 'Em breve'),
      )
      return link
    }
    const link = el('a', { class: 'nav-link', href: `#${item.path}`, title: item.label },
      buildIcon(item.iconKey),
      el('span', { class: 'nav-label' }, item.label)
    )
    if (item.path === '/leads') {
      leadsBadgeEl = el('span', { class: 'nav-lead-badge' })
      leadsBadgeEl.style.display = 'none'
      link.appendChild(leadsBadgeEl)
    }
    if (item.path === '/desejos') {
      desejosBadgeEl = el('span', { class: 'nav-lead-badge', title: 'Desejos com algo no estoque' })
      desejosBadgeEl.style.display = 'none'
      link.appendChild(desejosBadgeEl)
    }
    if (currentPath === item.path) link.classList.add('active')
    return link
  })

  if (desejosBadgeEl) {
    import('../modules/desejos/service.js')
      .then(({ contarDesejosComEstoque }) => contarDesejosComEstoque())
      .then(n => {
        if (n > 0) { desejosBadgeEl.textContent = String(n); desejosBadgeEl.style.display = '' }
      })
      .catch(err => console.error('Erro ao contar desejos com estoque:', err))
  }

  if (leadsBadgeEl) {
    import('../modules/leads/service.js')
      .then(({ contarLeadsUrgentes }) => contarLeadsUrgentes())
      .then(n => {
        if (n > 0) { leadsBadgeEl.textContent = String(n); leadsBadgeEl.style.display = '' }
      })
      .catch(err => console.error('Erro ao contar leads urgentes:', err))
  }

  const logoImg = el('img', {
    src: `${import.meta.env.BASE_URL}logo.png`,
    alt: 'EIXO',
    class: 'sidebar-logo-img',
  })
  const logoIcon = el('img', {
    src: `${import.meta.env.BASE_URL}apple-touch-icon.png`,
    alt: 'EIXO',
    class: 'sidebar-logo-icon',
  })

  const toggleIcon = svgEl('svg', {
    viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
    'stroke-width': '2', 'stroke-linecap': 'round', 'stroke-linejoin': 'round',
    width: '13', height: '13',
  })
  toggleIcon.appendChild(svgEl('path', { d: 'M15 18l-6-6 6-6' }))
  const toggleBtn = el('button', {
    type: 'button', class: 'sidebar-toggle',
    title: isSidebarCollapsed() ? 'Expandir menu' : 'Encolher menu',
  }, toggleIcon)
  toggleBtn.addEventListener('click', () => {
    const collapsed = container.classList.toggle('sidebar-collapsed')
    localStorage.setItem(SIDEBAR_COLLAPSED_KEY, collapsed ? '1' : '0')
    toggleBtn.title = collapsed ? 'Expandir menu' : 'Encolher menu'
  })

  const buildTime = (() => {
    const iso = __BUILD_TIME__
    const d = new Date(iso)
    const dd  = String(d.getDate()).padStart(2, '0')
    const mm  = String(d.getMonth() + 1).padStart(2, '0')
    const yy  = String(d.getFullYear()).slice(2)
    const hh  = String(d.getHours()).padStart(2, '0')
    const min = String(d.getMinutes()).padStart(2, '0')
    return `${dd}/${mm}/${yy} ${hh}:${min}`
  })()

  const sidebar = el('aside', { class: 'sidebar' },
    el('div', { class: 'sidebar-header' },
      el('div', { class: 'sidebar-logo-wrap' }, logoImg, logoIcon),
      toggleBtn,
    ),
    el('nav', { class: 'sidebar-nav' }, ...navLinks),
    el('div', { class: 'sidebar-footer' }, createCotacaoWidget())
  )

  container.classList.toggle('sidebar-collapsed', isSidebarCollapsed())

  const logoutBtn = el('button', { class: 'btn btn-ghost header-logout' }, 'Sair')
  logoutBtn.addEventListener('click', async () => {
    await logout()
    navigate('/')
    window.location.reload()
  })

  // Ocultar valores: borra todo "R$ ..." da tela (compartilhamento de tela,
  // computador visível a terceiros etc.) — vale pra qualquer módulo, já que a
  // varredura roda no DOM inteiro, não só na tela atual.
  function eyeIconPaths(off) {
    return off
      ? ['M17.94 17.94A10.94 10.94 0 0112 20c-7 0-11-8-11-8a19.16 19.16 0 015.06-5.94M9.9 4.24A9.12 9.12 0 0112 4c7 0 11 8 11 8a19.2 19.2 0 01-2.16 3.19',
         'M14.12 14.12a3 3 0 11-4.24-4.24', 'M1 1l22 22']
      : ['M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z', 'M15 12a3 3 0 11-6 0 3 3 0 016 0z']
  }
  function buildEyeIcon(off) {
    const svg = svgEl('svg', {
      viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
      'stroke-width': '2', 'stroke-linecap': 'round', 'stroke-linejoin': 'round',
      width: '17', height: '17',
    })
    for (const d of eyeIconPaths(off)) svg.appendChild(svgEl('path', { d }))
    return svg
  }
  const valoresBtn = el('button', {
    type: 'button', class: 'icon-btn icon-btn-edit header-valores-toggle',
    title: valoresOcultosAtivos() ? 'Mostrar valores' : 'Ocultar valores',
  }, buildEyeIcon(valoresOcultosAtivos()))
  valoresBtn.addEventListener('click', () => {
    const ativos = alternarValoresOcultos()
    valoresBtn.replaceChildren(buildEyeIcon(ativos))
    valoresBtn.title = ativos ? 'Mostrar valores' : 'Ocultar valores'
    valoresBtn.classList.toggle('active', ativos)
  })
  valoresBtn.classList.toggle('active', valoresOcultosAtivos())

  function temaIconPaths(escuro) {
    return escuro
      ? ['M21 12.79A9 9 0 1111.21 3 7 7 0 0021 12.79z'] // lua
      : ['M12 1v2M12 21v2M4.22 4.22l1.42 1.42M18.36 18.36l1.42 1.42M1 12h2M21 12h2M4.22 19.78l1.42-1.42M18.36 5.64l1.42-1.42',
         'M12 17a5 5 0 100-10 5 5 0 000 10z'] // sol
  }
  function buildTemaIcon(escuro) {
    const svg = svgEl('svg', {
      viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
      'stroke-width': '2', 'stroke-linecap': 'round', 'stroke-linejoin': 'round',
      width: '17', height: '17',
    })
    for (const d of temaIconPaths(escuro)) svg.appendChild(svgEl('path', { d }))
    return svg
  }
  const temaBtn = el('button', {
    type: 'button', class: 'icon-btn icon-btn-edit header-tema-toggle',
    title: temaEscuroAtivo() ? 'Tema claro' : 'Tema escuro',
  }, buildTemaIcon(temaEscuroAtivo()))
  temaBtn.addEventListener('click', () => {
    const escuro = alternarTema()
    temaBtn.replaceChildren(buildTemaIcon(escuro))
    temaBtn.title = escuro ? 'Tema claro' : 'Tema escuro'
  })

  const topHeader = el('header', { class: 'top-header' },
    el('h1', { class: 'top-header-title' }, pageTitle),
    el('div', { class: 'top-header-user' },
      el('div', { class: 'top-header-user-info' },
        el('span', { class: 'top-header-name' }, `Olá, ${(profile.name || profile.email).split(' ')[0]}!`),
        el('span', { class: 'top-header-company' }, 'Baruk Technology & Consulting')
      ),
      temaBtn,
      valoresBtn,
      logoutBtn
    )
  )

  const moduleContent = el('div', { id: 'module-content', class: 'module-content' })

  const helpFab = el('button', { class: 'help-fab', title: 'Dicas rápidas' }, '?')
  helpFab.addEventListener('click', openHelp)

  // Disponível em qualquer tela — não precisa navegar até Tarefas pra
  // registrar uma. Import dinâmico: o form de tarefa só pesa no bundle de
  // quem realmente clica, igual o lazy-load das rotas do router.
  const tarefaFabIcon = svgEl('svg', {
    viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
    'stroke-width': '2.5', 'stroke-linecap': 'round', 'stroke-linejoin': 'round',
    width: '20', height: '20',
  })
  tarefaFabIcon.append(svgEl('path', { d: 'M12 5v14M5 12h14' }))
  const tarefaFab = el('button', { class: 'tarefa-fab', title: 'Nova tarefa' }, tarefaFabIcon)
  tarefaFab.addEventListener('click', async () => {
    const { abrirTarefaFormModal } = await import('../modules/tarefas/form.js')
    abrirTarefaFormModal()
  })

  const main = el('main', { class: 'main-area' },
    topHeader,
    el('div', { class: 'main-content' }, moduleContent),
    tarefaFab,
    helpFab,
  )

  mount(container, sidebar, main)
}
