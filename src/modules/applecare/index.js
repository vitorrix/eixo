import { el, mount } from '../../shared/utils/dom.js'
import { toastError } from '../../shared/components/Toast.js'
import { subscribeApplecare } from './service.js'
import { renderApplecare } from './list.js'

export function render(container) {
  mount(container, el('div', { class: 'loading' }, 'Carregando contratos...'))
  let controller = null
  const unsub = subscribeApplecare(
    lista => {
      if (!controller) controller = renderApplecare(container, lista)
      else controller.update(lista)
    },
    err => {
      console.error(err)
      mount(container, el('p', { class: 'text-muted' }, 'Erro ao carregar o Apple Care.'))
      toastError('Falha na conexão com o banco de dados.')
    }
  )
  return () => unsub()
}
