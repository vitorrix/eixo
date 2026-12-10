import { makeWASocket, useMultiFileAuthState, DisconnectReason, fetchLatestBaileysVersion, Browsers } from '@whiskeysockets/baileys'
import { Boom } from '@hapi/boom'
import pino from 'pino'
import qrcode from 'qrcode-terminal'
import QRCode from 'qrcode'
import { fileURLToPath } from 'url'

const AUTH_DIR = new URL('../auth', import.meta.url).pathname
const logger = pino({ level: 'silent' })

// O Baileys não reconecta sozinho: cada queda exige um socket novo. Feito sem
// controle isso vira loop — o socket morto continua emitindo 'close', cada
// 'close' chama connect() de novo e as conexões se multiplicam em vez de se
// substituírem (chegamos a 597 mil reconexões numa madrugada, com o bot vivo
// e sem ingerir nada). Três travas contra isso: guard de reentrada, backoff
// exponencial e descarte explícito dos listeners do socket morto.
let reconnecting = false
let attempt = 0

// Mensagens que o bot enviou, guardadas em memória pro Baileys poder reenviar.
// Quando um aparelho de quem recebeu — ou os SEUS próprios aparelhos (celular,
// WhatsApp Web), que também recebem uma cópia de tudo que o bot manda — não
// consegue descriptografar uma mensagem, ele pede um reenvio ("retry"). O
// Baileys só atende esse pedido se `getMessage` devolver o conteúdo original.
// Sem isso o cliente recebia normal, mas no nosso WhatsApp a mensagem ficava
// pra sempre em "Aguardando mensagem. Essa ação pode levar alguns instantes".
// Fica fora do connect() pra sobreviver às reconexões (cada uma cria um socket
// novo); limitado pra não crescer sem fim.
const MAX_MENSAGENS_ENVIADAS = 1000
const mensagensEnviadas = new Map()
function guardarMensagemEnviada(sent) {
  const id = sent?.key?.id
  if (!id || !sent.message) return
  mensagensEnviadas.set(id, sent.message)
  if (mensagensEnviadas.size > MAX_MENSAGENS_ENVIADAS) {
    mensagensEnviadas.delete(mensagensEnviadas.keys().next().value)
  }
}
const BASE_DELAY_MS = 2_000
const MAX_DELAY_MS = 5 * 60 * 1000

function nextDelayMs() {
  const base = Math.min(BASE_DELAY_MS * 2 ** attempt, MAX_DELAY_MS)
  attempt++
  // Jitter: sem ele, várias quedas em sequência voltam a bater no servidor
  // sempre no mesmo instante do ciclo.
  return Math.round(base * (0.5 + Math.random() * 0.5))
}

// onOpen(sock) é chamado toda vez que a conexão abre — inclusive após os
// restarts que o WhatsApp força logo depois do pareamento (statusCode 515),
// quando o `sock` antigo é descartado e um novo é criado internamente.
// Por isso quem precisa do socket ativo deve usar esse callback, nunca
// guardar a referência retornada por connect() direto.
// onClose({ statusCode, shouldReconnect }) dispara a cada queda — quem quiser
// reagir (registrar status, alertar) passa esse callback, mantendo o
// connection.js sem saber nada de Firestore.
export async function connect(onMessages, onOpen, onClose) {
  const { state, saveCreds } = await useMultiFileAuthState(AUTH_DIR)
  const { version } = await fetchLatestBaileysVersion()

  const sock = makeWASocket({
    version,
    auth: state,
    logger,
    // Sem isso o Baileys usa o default da lib (Browsers.ubuntu('Chrome')), que aparece
    // nas notificações do WhatsApp como "Google Chrome (Ubuntu)" — confuso, parece
    // dispositivo desconhecido/suspeito. Identifica como o bot que realmente é.
    browser: Browsers.appropriate('EIXO Bot'),
    // Ping a cada 15s (default 30s): quedas 408 no meio do dia, com rede boa,
    // são típicas de NAT/roteador esquecendo conexão ociosa. Pings mais
    // frequentes mantêm a entrada viva e detectam a queda mais cedo.
    keepAliveIntervalMs: 15_000,
    getMessage: async (key) => mensagensEnviadas.get(key.id),
  })

  const enviarOriginal = sock.sendMessage.bind(sock)
  sock.sendMessage = async (...args) => {
    const sent = await enviarOriginal(...args)
    guardarMensagemEnviada(sent)
    return sent
  }

  sock.ev.on('creds.update', saveCreds)

  // Diagnóstico: conta os eventos que o socket realmente recebe e imprime a cada
  // 60s. Distingue "conectado mas o WhatsApp não entrega nada" de "entrega e o
  // bot descarta".
  const contagemEventos = {}
  sock.ev.process((events) => {
    for (const [nome, dados] of Object.entries(events)) {
      const n = Array.isArray(dados?.messages) ? dados.messages.length : Array.isArray(dados) ? dados.length : 1
      contagemEventos[nome] = (contagemEventos[nome] || 0) + n
    }
  })
  const timerEventos = setInterval(() => {
    const resumo = Object.entries(contagemEventos).map(([k, v]) => `${k}=${v}`).join(' ')
    if (resumo) console.log(`[eventos 60s] ${resumo}`)
    for (const k of Object.keys(contagemEventos)) delete contagemEventos[k]
  }, 60_000)
  sock.ws?.on?.('close', () => clearInterval(timerEventos))

  sock.ev.on('connection.update', (update) => {
    const { connection, lastDisconnect, qr } = update
    if (qr) {
      console.log('\nEscaneie este QR code em WhatsApp > Aparelhos conectados > Conectar aparelho:\n')
      qrcode.generate(qr, { small: true })
      const qrPngPath = fileURLToPath(new URL('../qr.png', import.meta.url))
      QRCode.toFile(qrPngPath, qr, { width: 400 }).catch(() => {})
    }
    if (connection === 'close') {
      const statusCode = lastDisconnect?.error instanceof Boom
        ? lastDisconnect.error.output?.statusCode
        : null
      const shouldReconnect = statusCode !== DisconnectReason.loggedOut
      console.log('Conexão encerrada.', { statusCode, shouldReconnect, motivo: lastDisconnect?.error?.message })
      onClose?.({ statusCode, shouldReconnect })
      if (!shouldReconnect) return
      // Um socket anterior já agendou a volta — este 'close' é eco de um
      // socket que ficou pra trás, não um evento novo.
      if (reconnecting) return
      reconnecting = true
      // A partir daqui este socket está morto: sem isso ele segue emitindo
      // 'close' e cada eco vira uma reconexão paralela.
      sock.ev.removeAllListeners()
      const delay = nextDelayMs()
      console.log(`Reconectando em ${Math.round(delay / 1000)}s (tentativa ${attempt}).`)
      setTimeout(() => {
        reconnecting = false
        connect(onMessages, onOpen, onClose)
      }, delay)
    } else if (connection === 'open') {
      console.log('Conectado ao WhatsApp.')
      // Conexão de pé: o próximo problema recomeça o backoff do início.
      attempt = 0
      onOpen?.(sock)
    }
  })

  if (onMessages) {
    // type:'notify' é mensagem nova de verdade. Qualquer outro tipo ('append',
    // 'replace' etc.) é replay de histórico/sincronização — acontece a cada
    // reconexão e, principalmente, depois de um re-pareamento (401 seguido de
    // QR novo), que dispara um backfill de mensagens recentes. Sem esse
    // filtro, cada reconexão fazia o bot reprocessar mensagens antigas como
    // se fossem novas — causou lançamentos e lembretes duplicados em rajada
    // (uma sessão instável com milhares de reconexões numa única madrugada
    // virou dezenas de duplicatas reais no Firestore).
    sock.ev.on('messages.upsert', ({ messages, type }) => {
      if (type !== 'notify') return
      onMessages(sock, messages)
    })
  }

  return sock
}
