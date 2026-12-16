// Nome de cliente/fornecedor "vivo" — resolve pelo id salvo no documento
// contra a lista atual do cadastro, em vez de usar só o texto copiado na
// hora da criação (que ficava desatualizado quando alguém editava o nome
// depois). Registro sem id salvo (lançado antes dessa mudança) ou cujo
// cadastro foi excluído cai de volta pro texto congelado.
// getLabel deixa customizar o texto (ex: fornecedor mostra "Nome - Box").
export function buildNomeMap(lista, getLabel = e => e.name) {
  return new Map((lista || []).map(e => [e.id, getLabel(e)]))
}

export function nomeVivo(id, textoSalvo, mapa) {
  return (id && mapa.get(id)) || textoSalvo || ''
}

// Contato "vivo" — nome e telefone do cliente vêm do CADASTRO (pelo id salvo no
// registro), não da cópia gravada quando o registro foi criado. Sem isso, editar
// o telefone em Clientes deixava o aviso/cobrança saindo pro número antigo
// (Lista de Desejos, Apple Care, mural do Dashboard).
//   registro   — doc com { clienteId, <campoNome>, telefone }
//   clientes   — Map id → cliente (buildNomeMap(lista, e => e)) ou objeto { id: cliente }
//   campoNome  — nome do campo de texto do cliente no registro ('cliente' | 'responsavel')
// Devolve uma cópia com nome, telefone e telefonePais (DDI) atualizados. Sem
// vínculo, com o cadastro excluído ou ainda não carregado, mantém o que está
// salvo; cadastro sem telefone também cai pro telefone salvo no registro.
export function comContatoVivo(registro, clientes, campoNome = 'cliente') {
  const c = registro?.clienteId
    ? (clientes instanceof Map ? clientes.get(registro.clienteId) : clientes?.[registro.clienteId])
    : null
  if (!c) return { ...registro, telefonePais: '55' }
  const phone = (c.phone || '').trim()
  return {
    ...registro,
    [campoNome]: (c.name || '').trim() || registro[campoNome],
    telefone: phone || registro.telefone,
    telefonePais: phone ? (c.phoneCountry || '55') : '55',
  }
}
