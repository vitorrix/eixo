// Extração de ofertas via IA (Claude Haiku 4.5) — substitui o parser por regex.
// As listas dos fornecedores não seguem um formato único (hífen, "$", "=",
// "R$" antes/depois, cor e preço em linhas separadas, etc). Em vez de manter
// uma regra por fornecedor, delegamos a extração pra IA, restrita a produtos
// Apple, com saída estruturada (JSON Schema) pra garantir formato consistente.
import Anthropic from '@anthropic-ai/sdk'
import { condicaoDeCabecalho } from '../../src/shared/utils/condicoes.js'

const client = new Anthropic()

const SYSTEM_PROMPT = `Você extrai ofertas de produtos Apple de mensagens de WhatsApp de fornecedores de eletrônicos. As mensagens vêm em formatos muito variados e inconsistentes entre fornecedores (com ou sem hífen, "R$" antes ou depois do valor, "$", "=", cor e preço às vezes em linhas separadas, preço às vezes compartilhado entre várias cores).

Extraia APENAS eletrônicos genuinamente da marca Apple: iPhone, iPad, Apple Watch, MacBook, iMac, Mac mini, Mac Studio, Mac Pro, AirPods, Apple Pencil, Magic Mouse, Magic Keyboard, AirTag.

IGNORE COMPLETAMENTE: Android, Xiaomi, Redmi, Poco, Realme, Motorola, Samsung, Garmin, drones, TVs, tablets não-Apple, e qualquer texto de propaganda, regras, horário de atendimento ou aviso. IGNORE também cabo e fonte/carregador (mesmo que originais Apple) — não são eletrônicos, não devem ser extraídos de forma alguma.

Para cada produto Apple, retorne um item por variante (cor e/ou tamanho vendida a um preço específico). Se várias cores compartilham o mesmo preço, gere um item por cor, repetindo o preço.

Campos de cada item:
- produtoBruto: nome do produto incluindo a capacidade de armazenamento se houver (ex: "iPhone 17 Pro Max 256GB", "Watch S11 42MM", "iPad 11 128GB"). NUNCA inclua a palavra "Apple" no nome — é redundante (todo produto aqui já é Apple). Ex: "Apple Watch Ultra 3 49MM" vira "Watch Ultra 3 49MM"; "Apple Pencil Pro" vira "Pencil Pro"; "Apple AirTag 4 Pack" vira "AirTag 4 Pack". Mantenha o resto do nome intacto. NUNCA inclua a origem/mercado do aparelho aqui (ver campo "origem" abaixo). IMPORTANTE — MacBook/iMac/Mac mini/Mac Studio/Mac Pro costumam especificar RAM e armazenamento (SSD) juntos, em formatos variados ("24GB | 512GB", "24GB/512GB", "16GB 512GB SSD"). Inclua SEMPRE os DOIS números em produtoBruto, na mesma ordem em que aparecem no texto original (ex: "MACBOOK PRO M5 14” 24GB | 512GB" vira produtoBruto "MacBook Pro M5 14\" 24GB 512GB"). Se o mesmo cabeçalho de Mac listar mais de uma combinação de RAM+armazenamento com preços diferentes (ex: 24GB|512GB por R$13.990 e 24GB|1TB por R$14.250), gere um item por combinação — mesmo que a RAM seja igual entre elas — do mesmo jeito que cores diferentes geram itens separados. NUNCA omita o número de armazenamento de um Mac quando ele aparecer no texto, mesmo que a RAM já tenha sido mencionada. IMPORTANTE — "MacBook Neo" é um modelo real e distinto de "MacBook Pro"/"MacBook Air": quando o texto disser "NEO" (ex: "MACBOOK NEO 13\" 8GB 256GB"), preserve exatamente "MacBook Neo", NUNCA leia/corrija como "MacBook Pro" — é sempre vendido com 8GB de RAM fixo. IMPORTANTE — "CPO" quando aparecer no texto (ex: "iPhone 16 128GB CPO") deve ficar preservado no final do produtoBruto (ex: "iPhone 16 128GB CPO") — é uma variante de caixa/embalagem do aparelho, não pode ser omitido nem absorvido como sinal de condição (ver campo "seminovo" abaixo), e sem ele um item CPO colide com o mesmo modelo/cor sem CPO.
- cor: a cor/variante específica (ex: "Azul", "Preto", "Space Black"). String vazia se não houver cor definida.
- origem: o mercado/região de procedência do aparelho, quando indicado (ex: "Americano", "Japonês", "Indiano", "Árabe", "Chinês", "Europeu"). Reconheça tanto o nome por extenso quanto códigos de modelo da Apple: LL/A ou US = Americano; J/A = Japonês; ZP/A = Indiano; KH/A ou A/A = Árabe/Emirados; CH/A = Chinês; B/A = Europeu. Isso é uma dimensão SEPARADA de seminovo e de CPO — um aparelho pode ser, por exemplo, "CPO americano" e ainda assim ser novo/lacrado. String vazia se a origem não for indicada. IMPORTANTE: dois itens do mesmo produto/cor mas origens diferentes são ofertas DISTINTAS com preços possivelmente diferentes — nunca as junte nem descarte a origem de uma delas.
- preco: valor numérico em reais, sem formatação, sem "R$", sem separador de milhar (ex: 6500, não "R$ 6.500" nem "6.500,00")
- seminovo: true se ESSE item específico for usado/seminovo, false se for novo/lacrado. Sinais de seminovo: palavras "seminovo"/"semi-novo"/"semi novo"/"usado"/"vitrine"/"outlet"/"swap"/"trade-in"/"marca de uso"/"com detalhes"/"sem selo", classificação por GRADE ("GRADE A"/"GRADE A+"/"GRADE AB"/"GRADE B"/"GRADE C"/"GRADE D", também com a letra em emoji como "GRADE 🅰️➕") — grade é classificação de aparelho USADO: qualquer "GRADE" + letra torna o item seminovo=true mesmo sem a palavra "seminovo", e vale para todos os itens da seção — ou percentual de saúde de bateria ("Bateria acima de X%", "bateria 90%", "100%🔋", "🪫80 pra cima", "🔋90+", "🔋85-89" etc) — inclusive quando o percentual vem colado no TÍTULO do produto (ex: "iPhone 17 Pro Max 100%🔋"): lista de aparelho novo nunca fala de saúde de bateria. Sinais de novo/lacrado: palavras "lacrado"/"novo"/"selado", "🔒LACRADO🔒", ausência de qualquer sinal de uso. IMPORTANTE — "CPO" NÃO é sinal de seminovo neste negócio (é uma variante de caixa do aparelho NOVO, ver campo "produtoBruto" acima) — NUNCA marque seminovo=true só por causa de "CPO"; um item "CPO" sem nenhum outro sinal textual de uso é seminovo=false. NÃO use emojis genéricos (♻️ ou similares) como sinal de seminovo — vários fornecedores usam esse tipo de emoji só como marcador decorativo de lista, na frente de item novo ou usado indistintamente; conte apenas com palavras/marcadores textuais inequívocos. IMPORTANTE — "garantia Apple" / "1 ano de garantia" sozinhos NÃO são sinal de seminovo (todo aparelho novo sai lacrado com 1 ano de garantia, e muitos fornecedores de lacrado escrevem isso no cabeçalho): nunca marque seminovo=true só por causa de garantia. IMPORTANTE — quando "CPO" está escrito, "lacrado"/"garantia Apple"/"novo" na mesma linha ou cabeçalho NÃO anulam o CPO ("CPO LACRADO 1 ANO DE GARANTIA APPLE" continua sendo CPO, não seminovo e não novo comum). IMPORTANTE — se o título da seção diz seminovo/swap/usado, TODOS os itens abaixo dele continuam seminovo=true até aparecer outro título que diga o contrário, mesmo os itens que mencionam "garantia Apple" ou bateria 100%. IMPORTANTE: uma mesma mensagem pode ter produtos lacrados E seminovos misturados em seções diferentes — classifique cada item individualmente pelo contexto mais próximo dele, não pela mensagem inteira. Na dúvida (nenhum sinal textual em nenhuma direção), use false.

IMPORTANTE — nunca inclua nome de cor dentro de produtoBruto. Alguns fornecedores escrevem o cabeçalho do produto já com um nome de cor (ex: "Apple Watch S11 42MM Jet Black"), mas depois listam cores DIFERENTES com seus preços nas linhas seguintes (ex: "Preto-R$2.150" e "Rose Gold-R$2.050"). Nesse caso, a cor do cabeçalho não é a cor real da variante — é só texto residual do nome usado pelo fornecedor. Remova qualquer cor do produtoBruto e use exclusivamente a cor da linha de variante no campo cor, mesmo que ela pareça contradizer o cabeçalho.

Se não houver nenhum produto Apple na mensagem, retorne uma lista vazia.`

const SCHEMA = {
  type: 'object',
  properties: {
    ofertas: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          produtoBruto: { type: 'string' },
          cor: { type: 'string' },
          origem: { type: 'string' },
          preco: { type: 'number' },
          seminovo: { type: 'boolean' },
        },
        required: ['produtoBruto', 'cor', 'origem', 'preco', 'seminovo'],
        additionalProperties: false,
      },
    },
  },
  required: ['ofertas'],
  additionalProperties: false,
}

// Teto de saída por chamada. Lista grande (a da Mo 7727 tem ~13 mil caracteres) estourava os
// 8192 antigos e a mensagem INTEIRA era descartada (81 ocorrências no histórico do bot).
// Se ainda assim estourar, a lista é dividida em duas e cada metade é lida separada.
const MAX_TOKENS = 16000
const MAX_DIVISOES = 4

// Divide a lista em duas, numa quebra de linha perto do meio (de preferência uma linha em
// branco). A 2ª metade recebe de volta o último cabeçalho de seção (linha curta, sem preço,
// que cita condição) para a IA não perder se aquela parte é lacrada ou seminova.
// null se não houver onde quebrar.
export function dividirLista(text) {
  const linhas = text.split('\n')
  if (linhas.length < 4) return null
  let alvo = 0, acc = 0
  const meio = text.length / 2
  for (let i = 0; i < linhas.length; i++) { acc += linhas[i].length + 1; if (acc >= meio) { alvo = i; break } }
  let corte = -1
  for (let d = 0; d <= Math.floor(linhas.length * 0.2) && corte < 0; d++) {
    for (const i of [alvo - d, alvo + d]) { if (i > 1 && i < linhas.length - 2 && !linhas[i].trim()) { corte = i; break } }
  }
  if (corte < 0) corte = alvo
  if (corte < 1 || corte >= linhas.length - 1) return null
  const primeira = linhas.slice(0, corte).join('\n')
  let cabecalho = ''
  for (let i = corte - 1; i >= 0; i--) { if (condicaoDeCabecalho(linhas[i])) { cabecalho = linhas[i]; break } }
  const segunda = (cabecalho ? cabecalho + '\n' : '') + linhas.slice(corte).join('\n')
  return [primeira, segunda]
}

async function extrair(text, divisoes, maxTokens) {
  const response = await client.messages.create({
    model: 'claude-haiku-4-5',
    max_tokens: maxTokens,
    system: SYSTEM_PROMPT,
    messages: [{ role: 'user', content: text }],
    output_config: { format: { type: 'json_schema', schema: SCHEMA } },
  })

  const block = response.content.find(b => b.type === 'text')
  if (!block) return []

  if (response.stop_reason === 'max_tokens') {
    const partes = divisoes < MAX_DIVISOES ? dividirLista(text) : null
    if (!partes) {
      throw new Error(`Resposta da IA cortada por max_tokens (lista com ${text.length} caracteres) — oferta(s) perdida(s) nessa mensagem.`)
    }
    console.warn(`[aiParser] Resposta cortada por max_tokens (${text.length} caracteres) — dividindo a lista em duas partes.`)
    const a = await extrair(partes[0], divisoes + 1, maxTokens)
    const b = await extrair(partes[1], divisoes + 1, maxTokens)
    return [...a, ...b]
  }

  let parsed
  try {
    parsed = JSON.parse(block.text)
  } catch (err) {
    throw new Error(`JSON inválido da IA (stop_reason=${response.stop_reason}, ${block.text.length} chars): ${err.message}`)
  }
  return parsed.ofertas.map(o => ({
    produtoBruto: o.produtoBruto,
    cor: o.cor,
    origem: o.origem,
    preco: o.preco,
    seminovo: o.seminovo === true,
  }))
}

// `maxTokens` só existe para teste (forçar a divisão com um limite baixo).
export async function parseMessageWithAI(text, { maxTokens = MAX_TOKENS } = {}) {
  if (!text || !text.trim()) return []
  const itens = await extrair(text, 0, maxTokens)
  // textoOriginal é sempre a mensagem inteira, mesmo quando foi lida em partes: a decisão de
  // condição (linha/seção) acontece depois, sobre o texto completo.
  return itens.map(o => ({ ...o, textoOriginal: text }))
}
