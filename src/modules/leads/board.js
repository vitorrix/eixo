import { el, mount } from '../../shared/utils/dom.js'
import { openModal, openConfirm } from '../../shared/components/Modal.js'
import { toastSuccess, toastError } from '../../shared/components/Toast.js'
import {
  COLUNAS, SOURCE_META, nomeExibicao, textoUrgencia, canalDoLead, canalIcon,
  temChamadaPerdida, textoChamadaPerdida, contarTentativas, telefoneLocalDigits,
  contatoLocalizavel, resumoAnuncio, instagramSemNome, INTERESSE_META, criarSeletorInteresse,
  linkContatoDireto, formatarTelefone,
} from './constants.js'
import {
  renomearLead, iniciarFollowUp, marcarContatado, marcarSemResposta,
  marcarConvertidoSemCliente, vincularClienteConvertido,
  removerLead, marcarChamadaPerdida, desmarcarChamadaPerdida, atualizarTelefoneLead,
} from './service.js'
import { abrirFollowUpFormModal } from './followUpForm.js'
import { abrirDescartarModal } from './descartarForm.js'
import { buildKpisPorCanal } from './kpisPorCanal.js'
import { buscarClientePorTelefone } from '../clientes/service.js'
import { renderClienteForm } from '../clientes/form.js'
import { abrirHistoricoLead } from './historicoLeadModal.js'

function toDate(ts) {
  if (!ts) return null
  return typeof ts.toDate === 'function' ? ts.toDate() : new Date(ts)
}

function relativo(ts) {
  const d = toDate(ts)
  if (!d) return '—'
  const dias = Math.round((new Date() - d) / 86400000)
  if (dias <= 0) return 'hoje'
  if (dias === 1) return 'há 1 dia'
  return `há ${dias} dias`
}

// Nome clicável: vira campo de texto no lugar, salva ao sair do campo ou
// Enter. "Vamos nomear o lead também, não deixar só o número" — cai pro
// telefone formatado enquanto não for renomeado, nunca o número cru.
function nomeEditavelEl(lead) {
  const wrap = el('span', { class: 'lead-card-nome-wrap' })

  function mostrar() {
    wrap.replaceChildren()
    const txt = el('span', { class: 'lead-card-nome', title: 'Clique para renomear' }, nomeExibicao(lead))
    txt.addEventListener('click', (e) => { e.stopPropagation(); editar() })
    wrap.appendChild(txt)
  }

  function editar() {
    wrap.replaceChildren()
    const inp = el('input', { type: 'text', class: 'lead-card-nome-inp', value: lead.name || '' })
    inp.placeholder = nomeExibicao(lead)
    const salvar = async () => {
      const novo = inp.value.trim()
      wrap.replaceChildren()
      wrap.appendChild(el('span', { class: 'lead-card-nome' }, novo || nomeExibicao(lead)))
      if (novo !== (lead.name || '')) {
        try { await renomearLead(lead.id, novo) }
        catch (err) { console.error(err); toastError('Erro ao renomear.') }
      }
    }
    inp.addEventListener('keydown', e => {
      if (e.key === 'Enter') inp.blur()
      if (e.key === 'Escape') { inp.value = lead.name || ''; inp.blur() }
    })
    inp.addEventListener('blur', salvar, { once: true })
    inp.addEventListener('click', e => e.stopPropagation())
    wrap.appendChild(inp)
    inp.focus()
    inp.select()
  }

  mostrar()
  return wrap
}

// Telefone clicável — só pra lead do WhatsApp (Instagram não tem telefone,
// usa igsid). Corrige na mão quando a captura vem torta: mensagens que
// chegam endereçadas por "@lid" (identificador opaco do WhatsApp, não o
// número de verdade) geravam um "telefone" sem sentido antes da correção em
// whatsapp-bot/src/leads.js — leads já capturados assim não se autocorrigem
// sozinhos, só editando aqui.
function contatoEditavelEl(lead) {
  const editavel = canalDoLead(lead) === 'whatsapp'
  const wrap = el('span', { class: 'lead-card-contato' })

  function mostrar() {
    wrap.replaceChildren()
    const txt = el('span', editavel ? { class: 'lead-card-contato-txt', title: 'Clique pra corrigir o telefone' } : {}, contatoLocalizavel(lead))
    if (editavel) txt.addEventListener('click', (e) => { e.stopPropagation(); editar() })
    wrap.appendChild(txt)
  }

  function editar() {
    wrap.replaceChildren()
    const inp = el('input', { type: 'tel', class: 'lead-card-contato-inp', value: lead.phone || '', placeholder: 'Ex: 5511999998888' })
    const salvar = async () => {
      const digits = inp.value.replace(/\D/g, '')
      wrap.replaceChildren()
      wrap.appendChild(el('span', { class: 'lead-card-contato-txt' }, digits ? formatarTelefone(digits) : contatoLocalizavel(lead)))
      if (digits !== (lead.phone || '')) {
        try { await atualizarTelefoneLead(lead.id, digits) }
        catch (err) { console.error(err); toastError('Erro ao salvar telefone.') }
      }
    }
    inp.addEventListener('keydown', e => {
      if (e.key === 'Enter') inp.blur()
      if (e.key === 'Escape') { inp.value = lead.phone || ''; inp.blur() }
    })
    inp.addEventListener('blur', salvar, { once: true })
    inp.addEventListener('click', e => e.stopPropagation())
    wrap.appendChild(inp)
    inp.focus()
    inp.select()
  }

  mostrar()
  return wrap
}

// "Marcar Contatado" não muda de coluna por si só (registra nota, e
// opcionalmente já agenda o próximo retorno) — só faz sentido em
// Em Follow-up, por isso não vira um alvo de arrastar.
function botaoNota(lead) {
  const btn = el('button', { type: 'button', class: 'lead-card-nota-btn', title: 'Registrar contato' }, '🗒️ Nota')
  btn.addEventListener('click', (e) => {
    e.stopPropagation()
    openModal({
      title: `Contato — ${nomeExibicao(lead)}`,
      size: 'sm',
      renderBody: (body) => {
        const notaInp = el('textarea', { rows: '3', class: 'field-textarea', placeholder: 'O que foi conversado...' })
        // Mantém o nível de interesse já marcado (se tiver) — a equipe só
        // troca se o interesse do cliente mudou desde o último contato.
        const seletor = criarSeletorInteresse(lead.interesse || null)
        const reagendarChk = el('input', { type: 'checkbox' })
        reagendarChk.checked = true
        const dtInp = el('input', { type: 'datetime-local', class: 'field-input' })

        mount(body,
          el('div', { class: 'field' }, el('label', {}, 'Nota'), notaInp),
          el('div', { class: 'field', style: 'margin-top:14px' }, el('label', {}, 'Nível de interesse'), seletor.el),
          el('div', { class: 'field', style: 'margin-top:14px' },
            el('label', { class: 'perm-label' }, reagendarChk, 'Reagendar novo retorno'),
            dtInp,
          ),
        )
        body._getPayload = () => ({
          nota: notaInp.value,
          proximoRetorno: reagendarChk.checked && dtInp.value ? new Date(dtInp.value) : null,
          interesse: seletor.getValue(),
        })
        notaInp.focus()
      },
      footer: (close, footerEl) => {
        const cancelBtn = el('button', { class: 'btn btn-ghost', type: 'button' }, 'Cancelar')
        const saveBtn   = el('button', { class: 'btn btn-primary', type: 'button' }, 'Salvar')
        cancelBtn.addEventListener('click', close)
        saveBtn.addEventListener('click', async () => {
          const body = document.querySelector('.modal-body')
          const payload = body?._getPayload?.()
          if (!payload?.nota?.trim()) return toastError('Descreva o que foi conversado.')
          saveBtn.disabled = true
          try {
            await marcarContatado(lead.id, payload)
            toastSuccess('Contato registrado.')
            close()
          } catch (err) {
            console.error(err)
            toastError('Erro ao salvar.')
            saveBtn.disabled = false
          }
        })
        footerEl.append(cancelBtn, saveBtn)
      },
    })
  })
  return btn
}

// Descartar via botão pede motivo (openModal); remover é pra lixo mesmo —
// mensagem vazia, teste, engano — sem passar por triagem nenhuma. Só existe
// na coluna Novo (é aí que esse tipo de contato aparece antes de qualquer
// avaliação); o resto do fluxo (Follow-up em diante) já foi triado, não faz
// sentido "remover sem motivo" depois disso.
function botaoRemover(lead) {
  const btn = el('button', { type: 'button', class: 'lead-card-del-btn', title: 'Remover (não registra em lugar nenhum)' }, '🗑️')
  btn.addEventListener('click', (e) => {
    e.stopPropagation()
    openConfirm({
      title: 'Remover lead?',
      message: `"${nomeExibicao(lead)}" some do quadro e não entra no Histórico — use só pra contato que não vale nem triar (mensagem vazia, teste, engano).`,
      confirmLabel: 'Remover',
      danger: true,
      focarConfirmar: true, // lixeira + Enter já remove
      onConfirm: async () => {
        try { await removerLead(lead.id) }
        catch (err) { console.error(err); toastError('Erro ao remover.') }
      },
    })
  })
  return btn
}

// Botão liga/desliga — clicar de novo com o selo já ativo desmarca (evita
// ficar preso num falso positivo). Fica disponível em qualquer status ainda
// "vivo" (novo/follow-up/sem resposta); depois de convertido ou descartado
// o lead já foi resolvido, não faz sentido mais sinalizar urgência nele.
function botaoChamadaPerdida(lead) {
  const ativo = temChamadaPerdida(lead)
  const btn = el('button', {
    type: 'button',
    class: `lead-card-call-btn${ativo ? ' ativo' : ''}`,
    title: ativo ? 'Desmarcar chamada perdida' : 'Marcar chamada perdida',
  }, ativo ? '📞 Marcado' : '📞 Chamada perdida')
  btn.addEventListener('click', async (e) => {
    e.stopPropagation()
    btn.disabled = true
    try {
      if (ativo) await desmarcarChamadaPerdida(lead.id)
      else await marcarChamadaPerdida(lead.id)
    } catch (err) {
      console.error(err)
      toastError('Erro ao atualizar.')
      btn.disabled = false
    }
  })
  return btn
}

function leadCard(lead) {
  const sourceMeta = SOURCE_META[lead.source] || SOURCE_META.whatsapp_direto
  const urgente = temChamadaPerdida(lead)

  const card = el('div', { class: `lead-card${urgente ? ' lead-card--urgente' : ''}`, draggable: 'true' })
  card.addEventListener('dragstart', (e) => {
    e.dataTransfer.setData('text/plain', lead.id)
    e.dataTransfer.effectAllowed = 'move'
    requestAnimationFrame(() => card.classList.add('lead-card-dragging'))
  })
  card.addEventListener('dragend', () => card.classList.remove('lead-card-dragging'))
  // Qualquer clique que não seja num botão/campo do card (todos eles já dão
  // stopPropagation) abre o histórico completo de contatos do lead.
  card.addEventListener('click', () => abrirHistoricoLead(lead))

  // Ícone do canal vira link quando dá. WhatsApp abre a conversa certa
  // direto (telefone real). Instagram ainda não tem como confirmar o id
  // da thread certa (ver linkContatoDireto) — leva só pro Direct geral,
  // por isso o texto avisa que não é direto na conversa.
  const linkDireto = linkContatoDireto(lead)
  const tituloLink = canalDoLead(lead) === 'whatsapp'
    ? `Abrir conversa — ${sourceMeta.label}`
    : lead.igUsername
      ? `Abrir perfil @${lead.igUsername} no Instagram`
      : `Abrir Direct (geral) — procure "${nomeExibicao(lead)}"`
  const canalEl = linkDireto
    ? el('a', {
        class: 'lead-card-canal lead-card-canal--link',
        title: tituloLink,
        href: linkDireto, target: '_blank', rel: 'noopener',
      }, canalIcon(canalDoLead(lead)))
    : el('span', { class: 'lead-card-canal', title: sourceMeta.label }, canalIcon(canalDoLead(lead)))
  if (linkDireto) canalEl.addEventListener('click', e => e.stopPropagation())
  const cabecalhoDireita = [canalEl]
  if (lead.status === 'novo') cabecalhoDireita.push(botaoRemover(lead))
  const head = el('div', { class: 'lead-card-head' }, nomeEditavelEl(lead), ...cabecalhoDireita)

  // Telefone (WhatsApp, editável) ou @ aproximado (Instagram) sempre
  // visível — é o que dá pra usar de verdade pra localizar o contato fora
  // do Eixo.
  const linhas = [head, contatoEditavelEl(lead)]

  // Nº da tentativa de contato atual, em destaque no canto — só faz sentido
  // depois que o follow-up começou (ver contarTentativas em constants.js).
  // Verde na 1ª, azul na 2ª, vermelho da 3ª em diante (mesma leitura de
  // "esquentando" que as cores de urgência já usam no resto do quadro).
  if (['em_followup', 'sem_resposta'].includes(lead.status)) {
    const tentativa = contarTentativas(lead)
    const cor = tentativa >= 3 ? 'vermelho' : tentativa === 2 ? 'azul' : 'verde'
    linhas.push(el('span', {
      class: `lead-card-tentativa-badge lead-card-tentativa-badge--${cor}`,
      title: 'Tentativa de contato nº',
    }, String(tentativa)))
  }

  // Nível de interesse — mesma visibilidade do nº de tentativa, pra
  // identificar rápido no quadro quem está mais quente.
  if (['em_followup', 'sem_resposta'].includes(lead.status) && lead.interesse) {
    linhas.push(el('span', { class: 'lead-card-interesse', title: INTERESSE_META[lead.interesse].label }, INTERESSE_META[lead.interesse].estrelas))
  }

  if (urgente) linhas.push(el('span', { class: 'lead-card-urgente-badge' }, textoChamadaPerdida(lead)))

  if (lead.status === 'novo') {
    // Chip minimalista com resumo do anúncio (não o card inteiro em blocão
    // maiúsculo) — passa o mouse pra ver o texto completo, dá pra saber de
    // qual produto/anúncio veio sem atropelar o resto do card.
    if (lead.adContext) linhas.push(el('span', { class: 'lead-ad-chip', title: lead.adContext }, `📢 ${resumoAnuncio(lead.adContext, 46)}`))
    linhas.push(el('p', { class: 'lead-card-msg' }, lead.firstMessageText || '—'))
    linhas.push(el('span', { class: 'lead-card-hora' }, relativo(lead.firstMessageAt)))
  } else if (lead.status === 'em_followup') {
    const { meta, texto } = textoUrgencia(lead.nextFollowUpAt)
    linhas.push(el('span', { class: 'lead-urgencia', style: `color:${meta.cor}` }, `${meta.icone} ${texto}`))
  } else {
    linhas.push(el('span', { class: 'lead-card-hora' }, `atualizado ${relativo(lead.updatedAt)}`))
    if (lead.discardReason) linhas.push(el('span', { class: 'lead-card-hora' }, lead.discardReason))
  }

  // Uma linha de ações só, juntando o que existir pro status — evita duas
  // faixas de botão empilhadas no mesmo card.
  const acoes = []
  if (lead.status === 'em_followup') acoes.push(botaoNota(lead))
  if (['novo', 'em_followup', 'sem_resposta'].includes(lead.status)) acoes.push(botaoChamadaPerdida(lead))
  if (acoes.length) linhas.push(el('div', { class: 'lead-card-actions' }, ...acoes))

  mount(card, ...linhas)
  return card
}

// Arrastar pra Convertido = venda concretizada — mas o lead pode já ser
// cliente cadastrado (não precisa duplicar) ou a loja pode nem querer
// registrar esse contato como cliente. Pergunta antes de decidir sozinho.
function perguntarConversaoCliente(lead) {
  openModal({
    title: 'Venda concretizada 🎉',
    size: 'sm',
    renderBody: (body) => {
      body.appendChild(el('p', { class: 'confirm-message' },
        `"${nomeExibicao(lead)}" virou venda. Quer vincular esse contato a um cadastro de cliente?`))
    },
    footer: (close, footerEl) => {
      const naoBtn = el('button', { class: 'btn btn-ghost', type: 'button' }, 'Não, só marcar convertido')
      const simBtn = el('button', { class: 'btn btn-primary', type: 'button' }, 'Sim, abrir cadastro')
      naoBtn.addEventListener('click', async () => {
        naoBtn.disabled = true
        try { await marcarConvertidoSemCliente(lead.id); toastSuccess('Lead marcado como convertido.') }
        catch (err) { console.error(err); toastError('Erro ao atualizar.'); naoBtn.disabled = false; return }
        close()
      })
      simBtn.addEventListener('click', () => { close(); abrirCadastroClienteDoLead(lead) })
      footerEl.append(naoBtn, simBtn)
    },
  })
}

// "Sim" do alerta acima — se o telefone do lead já bate com um cliente
// cadastrado, abre em EDIÇÃO (não duplica, só reaproveita/atualiza); senão
// abre em criação já com nome/telefone preenchidos. Só depois que o form
// salva de verdade (onSaved) o lead vira 'convertido' e fica vinculado —
// se a equipe cancelar o cadastro, o lead nem muda de coluna.
async function abrirCadastroClienteDoLead(lead) {
  let clienteExistente = null
  if (lead.phone) {
    try { clienteExistente = await buscarClientePorTelefone(telefoneLocalDigits(lead.phone)) }
    catch (err) { console.error(err) }
  }

  openModal({
    title: clienteExistente ? 'Cliente já cadastrado — revisar' : 'Novo Cliente',
    size: 'lg',
    renderBody: (body, close) => {
      renderClienteForm(body, close, clienteExistente, {
        prefillName: lead.name,
        prefillPhone: telefoneLocalDigits(lead.phone),
        onSaved: async (clienteId) => {
          try { await vincularClienteConvertido(lead.id, clienteId); toastSuccess('Lead convertido e vinculado ao cliente.') }
          catch (err) { console.error(err); toastError('Cliente salvo, mas houve erro ao vincular o lead.') }
        },
      })
    },
  })
}

function handleDrop(lead, targetStatus) {
  if (lead.status === targetStatus) return

  if (targetStatus === 'em_followup') {
    abrirFollowUpFormModal({
      titulo: `Follow-up — ${nomeExibicao(lead)}`,
      confirmLabel: lead.status === 'novo' ? 'Iniciar' : 'Reagendar',
      interesseInicial: lead.interesse || null,
      onConfirm: async (data) => {
        await iniciarFollowUp(lead.id, data)
        toastSuccess('Follow-up definido.')
      },
    })
    return
  }

  if (targetStatus === 'sem_resposta') {
    openConfirm({
      title: 'Marcar sem resposta?',
      message: `"${nomeExibicao(lead)}" sai da fila de follow-up ativa.`,
      confirmLabel: 'Confirmar',
      onConfirm: async () => {
        try { await marcarSemResposta(lead.id); toastSuccess('Atualizado.') }
        catch (err) { console.error(err); toastError('Erro ao atualizar.') }
      },
    })
    return
  }

  if (targetStatus === 'convertido') {
    perguntarConversaoCliente(lead)
    return
  }

  if (targetStatus === 'descartado') {
    abrirDescartarModal(lead)
  }
}

// WhatsApp e Instagram misturados nas mesmas colunas — o ícone de canal em
// cada card (ver leadCard) já resolve a identificação. Os números separados
// por canal ficam na aba Histórico, não aqui.
export function renderLeadsBoard(container, leads, { onVerHistorico, canaisAtivos } = {}) {
  const bodies = {}
  const counts = {}

  const colEls = COLUNAS.map(c => {
    counts[c.status] = el('span', { class: 'lead-col-count' })
    bodies[c.status] = el('div', { class: 'lead-col-body' })
    const colEl = el('div', { class: `lead-col lead-col--${c.status}` },
      el('div', { class: 'lead-col-head' }, el('span', {}, c.titulo), counts[c.status]),
      bodies[c.status],
    )

    if (c.aceitaDrop) {
      bodies[c.status].addEventListener('dragover', (e) => { e.preventDefault(); colEl.classList.add('lead-col-over') })
      bodies[c.status].addEventListener('dragleave', () => colEl.classList.remove('lead-col-over'))
      bodies[c.status].addEventListener('drop', (e) => {
        e.preventDefault()
        colEl.classList.remove('lead-col-over')
        const leadId = e.dataTransfer.getData('text/plain')
        const lead = leads.find(l => l.id === leadId)
        if (lead) handleDrop(lead, c.status)
      })
    }
    return colEl
  })

  function refresh() {
    // Chamada perdida passa na frente de tudo na coluna, não importa o
    // critério normal (mais recente, prazo mais próximo etc.) — é o sinal
    // de intenção de compra mais forte que existe, não pode ficar escondido
    // esperando a vez.
    const prioridade = l => (temChamadaPerdida(l) ? 0 : 1)

    COLUNAS.forEach(c => {
      let doStatus = leads.filter(l => l.status === c.status)
      if (c.status === 'novo') doStatus.sort((a, b) => prioridade(a) - prioridade(b) || (toDate(b.firstMessageAt)?.getTime() || 0) - (toDate(a.firstMessageAt)?.getTime() || 0))
      else if (c.status === 'em_followup') doStatus.sort((a, b) => {
        const p = prioridade(a) - prioridade(b)
        if (p) return p
        const da = toDate(a.nextFollowUpAt)?.getTime(); const db_ = toDate(b.nextFollowUpAt)?.getTime()
        if (da == null) return 1; if (db_ == null) return -1; return da - db_
      })
      else doStatus.sort((a, b) => prioridade(a) - prioridade(b) || (toDate(b.updatedAt)?.getTime() || 0) - (toDate(a.updatedAt)?.getTime() || 0))

      counts[c.status].textContent = String(doStatus.length)
      const limitado = c.limite ? doStatus.slice(0, c.limite) : doStatus
      const filhos = limitado.map(leadCard)
      if (c.limite && doStatus.length > c.limite) {
        const verMais = el('a', { href: '#/leads', class: 'lead-col-vertodos' }, `+${doStatus.length - c.limite} no Histórico →`)
        verMais.addEventListener('click', e => { e.preventDefault(); onVerHistorico?.(c.status) })
        filhos.push(verMais)
      }
      bodies[c.status].replaceChildren(...filhos)
    })
  }

  const kpisWrap = el('div', {})
  const kpis = buildKpisPorCanal(kpisWrap, leads, { canaisAtivos })

  // Avisa quando a Meta não entregou o nome de lead do Instagram — quase
  // sempre é o token de acesso vencido (dura 60 dias).
  const aviso = el('div', { class: 'lead-aviso-ig' })
  function atualizarAviso() {
    const n = leads.filter(l => instagramSemNome(l) && ['novo', 'em_followup', 'sem_resposta'].includes(l.status)).length
    aviso.style.display = n ? '' : 'none'
    aviso.textContent = n
      ? `⚠️ ${n} lead${n === 1 ? '' : 's'} do Instagram sem nome. A Meta não está entregando o nome — provavelmente o token de acesso venceu e precisa ser renovado.`
      : ''
  }

  mount(container, aviso, kpisWrap, el('div', { class: 'lead-board' }, ...colEls))
  atualizarAviso()
  refresh()

  return {
    update(newLeads) {
      leads = newLeads
      atualizarAviso()
      refresh()
      kpis.update(leads)
    },
  }
}
