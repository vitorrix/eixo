import { el, mount } from '../../shared/utils/dom.js'
import { brl, shortDate, fullDate } from '../../shared/utils/formatters.js'
import { openModal } from '../../shared/components/Modal.js'
import { toastSuccess, toastError } from '../../shared/components/Toast.js'
import { whatsappLink, whatsappIcon } from '../../shared/utils/whatsapp.js'
import { buscarCotacaoDolar } from '../../shared/utils/cotacao.js'
import { getCurrentProfile } from '../../auth/session.js'
import { registrarRecebimento } from './service.js'
import { brlDeUsd, usd, hojeISO } from './regras.js'

const num = v => parseFloat(String(v).replace(',', '.')) || 0
const fmtCot = v => (Number(v) || 0).toFixed(4).replace('.', ',')

// Mensagem de cobrança — abre no WhatsApp já escrita; quem revisa e envia é o
// Vitor. Mesma regra do pós-venda: artigo "o/a" só se o gênero do usuário
// estiver cadastrado (não adivinha pelo nome).
export function mensagemCobranca(c, cotacao) {
  const cliente = (c.responsavel || '').trim().split(' ')[0]
  const perfil = getCurrentProfile()
  const remetente = (perfil?.name || '').trim().split(' ')[0]
  const artigo = perfil?.genero === 'f' ? 'a' : perfil?.genero === 'm' ? 'o' : ''
  const quem = !remetente ? 'Aqui é da Baruk.'
    : artigo ? `Aqui é ${artigo} ${remetente}, da Baruk.`
    : `Meu nome é ${remetente}, da Baruk.`
  const periodo = c.periodo === 'anual' ? 'anuidade' : 'mensalidade'
  const total = brlDeUsd(c.valorUsd, cotacao)
  return `Olá${cliente ? ', ' + cliente : ''}! Tudo bem? ${quem} `
    + `Passando para lembrar da ${periodo} do Apple Care+ do seu ${c.aparelho}, com vencimento em ${shortDate(c.proximaCobranca)}. `
    + `O valor é ${usd(c.valorUsd)}, que na cotação de hoje (R$ ${fmtCot(cotacao)}) fica ${brl(total)}. `
    + 'Pode me enviar por Pix? Obrigado e um abraço!'
}

export function linkCobranca(c, cotacao) {
  return whatsappLink(c.telefone, c.telefonePais, mensagemCobranca(c, cotacao))
}

// Janela "Cobrar": mostra US$ × cotação = R$ (cotação editável — o Nomad
// converte por um valor um pouco diferente do mercado), abre o WhatsApp com a
// mensagem pronta e registra o recebimento quando o cliente pagar.
export async function abrirCobrancaModal(c, { onDone } = {}) {
  const cotacaoMercado = await buscarCotacaoDolar()
  openModal({
    title: `💬 Cobrar Apple Care — ${c.responsavel || 'cliente'}`,
    renderBody: (body, close) => {
      const cotInp = el('input', { type: 'text', inputmode: 'decimal', class: 'field-input', value: cotacaoMercado ? fmtCot(cotacaoMercado) : '' })
      const brlInp = el('input', { type: 'text', inputmode: 'decimal', class: 'field-input' })
      const wa = el('a', { class: 'btn btn-outline', target: '_blank', rel: 'noopener' }, whatsappIcon(), ' Abrir WhatsApp')
      let brlEditado = false

      const recalcular = () => {
        if (!brlEditado) brlInp.value = brlDeUsd(c.valorUsd, num(cotInp.value)).toFixed(2).replace('.', ',')
        const link = linkCobranca(c, num(cotInp.value))
        if (link) { wa.href = link; wa.style.display = '' } else wa.style.display = 'none'
      }
      cotInp.addEventListener('input', () => { brlEditado = false; recalcular() })
      brlInp.addEventListener('input', () => { brlEditado = true })
      recalcular()

      const cancelar = el('button', { type: 'button', class: 'btn btn-ghost' }, 'Fechar')
      cancelar.addEventListener('click', close)
      const recebi = el('button', { type: 'button', class: 'btn btn-primary' }, '✓ Recebi — registrar pagamento')
      recebi.addEventListener('click', async () => {
        const cot = num(cotInp.value), valor = num(brlInp.value)
        if (!(cot > 0) || !(valor > 0)) return toastError('Informe a cotação e o valor recebido.')
        recebi.disabled = true
        try {
          await registrarRecebimento(c, { cotacao: cot, valorBrl: valor, pagoEm: hojeISO() })
          toastSuccess('Recebimento registrado. Próxima cobrança atualizada.')
          close(); onDone?.()
        } catch (err) {
          console.error(err); toastError('Erro ao registrar o recebimento.'); recebi.disabled = false
        }
      })

      mount(body,
        el('div', { class: 'detalhes-grid' },
          linhaInfo('Aparelho', `${c.aparelho}${c.serial ? ' · ' + c.serial : ''}`),
          linhaInfo('Vencimento', fullDate(c.proximaCobranca)),
          linhaInfo('Valor Apple', `${usd(c.valorUsd)} / ${c.periodo === 'anual' ? 'ano' : 'mês'}`),
        ),
        el('div', { class: 'field' }, el('label', {}, 'Cotação do dólar (R$) — ajuste para a do Nomad'), cotInp),
        el('div', { class: 'field' }, el('label', {}, 'Valor a cobrar / recebido (R$)'), brlInp),
        !c.telefone ? el('p', { class: 'text-muted', style: 'font-size:13px' }, 'Sem telefone: edite o contrato (ou o cadastro do cliente) para abrir o WhatsApp.') : null,
        el('div', { class: 'modal-footer' }, cancelar, wa, recebi),
      )
    },
  })
}

function linhaInfo(label, valor) {
  return el('div', { class: 'detalhes-linha' },
    el('span', { class: 'detalhes-label' }, label), el('span', { class: 'detalhes-valor' }, valor))
}
