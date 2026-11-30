// Cotação USD→BRL (mesma API da sidebar). Cache de 5 min pra não bater na API
// a cada abertura de tela; devolve null se estiver indisponível.
const API_URL = 'https://economia.awesomeapi.com.br/json/last/USD-BRL'
const TTL_MS = 5 * 60 * 1000
let cache = null // { valor, em }

export async function buscarCotacaoDolar() {
  if (cache && Date.now() - cache.em < TTL_MS) return cache.valor
  try {
    const res = await fetch(API_URL)
    const bid = parseFloat((await res.json()).USDBRL?.bid)
    if (!(bid > 0)) return cache?.valor ?? null
    cache = { valor: bid, em: Date.now() }
    return bid
  } catch {
    return cache?.valor ?? null
  }
}
