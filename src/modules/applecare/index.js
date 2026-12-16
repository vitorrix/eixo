import { el, mount } from '../../shared/utils/dom.js'
import { toastError } from '../../shared/components/Toast.js'
import { subscribeApplecare } from './service.js'
import { subscribeClientes } from '../clientes/service.js'
import { renderApplecare } from './list.js'

export function render(container) {
  mount(container, el('div', { class: 'loading' }, 'Carregando contratos...'))
  let controller = null
  let contratos = null
  let clientes = []
  const atualizar = () => {
    if (contratos === null) return
    if (!controller) controller = renderApplecare(container, contratos, clientes)
    else controller.update(contratos, clientes)
  }
  const unsub = subscribeApplecare(
    lista => { contratos = lista; atualizar() },
    err => {
      console.error(err)
      mount(container, el('p', { class: 'text-muted' }, 'Erro ao carregar o Apple Care.'))
      toastError('Falha na conexão com o banco de dados.')
    }
  )
  // Telefone e nome do responsável vêm do cadastro do cliente (ao vivo).
  const unsubClientes = subscribeClientes(
    lista => { clientes = lista; atualizar() },
    err => console.error('Clientes indisponíveis:', err)
  )
  return () => { unsub(); unsubClientes() }
}
