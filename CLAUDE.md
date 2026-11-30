# EIXO — Plataforma Baruk

Sistema de gestão interno da Baruk Technology & Consulting (Grupo Baruk).
Idealizador: Vitor (`vitor.rix@icloud.com`), usuário com role `master`.
Firebase project ID: `eixo-ac8e0`.

## Stack

- **Vite** — bundler, sem framework (vanilla JS modular)
- **Firebase Auth** — autenticação por e-mail/senha
- **Firestore** — banco de dados; segurança real em `firestore.rules`
- **GitHub Pages** — deploy automático via GitHub Actions (push para `main`); **não usar `npm run deploy`**

## Deploy

Push para `main` → GitHub Actions builda e publica. Verificar timestamp `v DD/MM/YY HH:MM` na sidebar para confirmar que o novo código está no ar.

Para publicar regras do Firestore:
```
cd /Users/baruk/Developer/eixo && npx firebase-tools deploy --only firestore:rules,firestore:indexes --project eixo-ac8e0
```

## Arquitetura

### Boot
`src/main.js` → `onSessionReady()` → `initRouter()`

### Router (`src/router/index.js`)
Hash-based (`#/pedidos`, `#/clientes`, etc.). Cada rota define um módulo e faz lazy-load. O router verifica `can(module, 'view')` antes de renderizar. Módulos podem retornar uma função `cleanup()` para cancelar listeners do Firestore.

### Módulos (`src/modules/<nome>/index.js`)
Contrato obrigatório: exportar `render(container)`. O container é `#module-content` dentro do `MainLayout`. Não misturar lógica entre módulos.

### Módulos existentes
| Módulo | Rota | Status |
|---|---|---|
| dashboard | `#/` | Funcional — stat cards de Clientes e Pedidos |
| pedidos | `#/pedidos` | Funcional — confirmar pagamento gera Compra+Venda+Financeiro (ou só marca pago, com "Efetuar Compra" pra depois) |
| compras | `#/compras` | Funcional — uma Compra por aparelho |
| vendas | `#/vendas` | Funcional — uma Venda por pedido (todos os itens dentro), avulsa continua item único |
| clientes | `#/clientes` | Completo — form, list, service |
| fornecedores | `#/fornecedores` | Completo |
| produtos | `#/produtos` | Completo — cadastro, list com busca, estoque; sem imagem |
| configuracoes | `#/configuracoes` | Funcional — abas Empresa, Formas de Pagamento, Contas, Categorias |
| usuarios | `#/usuarios` | Funcional |
| relatorios | `#/relatorios` | Funcional — DRE (regime de caixa, categorias com Grupo/Subgrupo, indicadores de margem) |
| financeiro | `#/financeiro` | Funcional — Recebimentos/Pagamentos manuais + gerados automaticamente pelo Pedido; recorrência simples (data inicial/final) |

### Auth & Permissões (`src/auth/session.js`)
- `onSessionReady(cb)` — observador de boot; carrega perfil do Firestore
- `getCurrentProfile()` — perfil em memória durante a sessão
- `can(module, action)` — verifica permissão; `master` sempre retorna `true`
- Role `master`: acesso total
- Role `employee`: acesso por `permissions.{modulo}.{view|create|edit|delete}`
- Usuários **nunca são deletados** — campo `active: false` desativa

### Layouts
- `AuthLayout.js` — tela de login (sem sidebar)
- `MainLayout.js` — sidebar + header + `#module-content` + build timestamp abaixo do logo

## Regras de segurança críticas

### DOM — nunca usar innerHTML com dados externos
Usar exclusivamente o helper `el()` de `src/shared/utils/dom.js`:
```js
import { el, mount } from '../../shared/utils/dom.js'
mount(container, el('h2', {}, 'Título'), el('p', {}, dadoDoUsuario))
```
Para SVG: `svgEl()`. Para limpar/repopular: `mount(container, ...nodes)` ou `container.replaceChildren()`.
O hook de segurança do projeto flagga ativamente qualquer `innerHTML` com template literals.

### Firestore Security Rules (`firestore.rules`)
Segurança declarada no servidor — não confiar só no JS. Toda coleção tem regras explícitas. A regra final bloqueia tudo que não foi explicitamente permitido.

**Atenção:** Regras com `get()` no `hasPermission()` são **incompatíveis** com `getCountFromServer` (aggregation queries) — usar apenas `onSnapshot` com `query`.

## Regra de UI — toda tabela/lista nasce ordenável
Toda tela, aba, relatório ou modal novo que mostre **tabela de registros** deve usar `createSortableHead` (`src/shared/components/SortableHead.js`), com **todas as colunas de dados clicáveis** (texto, data, valor, status). Só a coluna de Ações fica sem ordenação (`key: null`). Defina `initialCol`/`initialDir` com o padrão que faz sentido (data mais recente, nome A–Z…) e converta datas e valores para número/ISO em `sortValue` (nunca ordenar texto "DD/MM" ou "R$ 1.000,00"). Exceções: demonstrativos de estrutura fixa (DRE, Fluxo de Caixa) — as linhas têm ordem própria.

## Paleta de cores
| Token | Hex | Uso |
|---|---|---|
| Verde Petróleo | `#123C43` | Sidebar, fundo escuro |
| Verde Esmeralda | `#10B981` | Accent, botões primários |
| Cinza Claro | `#E5EEF0` | Fundo de página |

## Utilitários compartilhados (`src/shared/`)
- `utils/dom.js` — `el()`, `svgEl()`, `text()`, `mount()`
- `utils/formatters.js` — `brl()` (moeda), `shortDate()` (DD/MM), etc.
- `utils/validators.js` — validações de formulário
- `utils/cep.js` — consulta de CEP via API
- `components/SortableHead.js` — `createSortableHead(defs, { sortValue, initialCol, initialDir, onSort })`: cabeçalho com colunas clicáveis (▲/▼) + `sort(lista)`. Exemplo de uso: `modules/tarefas/list.js`
- `components/Modal.js` — modal genérico (`openModal`, `openConfirm`)
- `components/Toast.js` — `toastSuccess()`, `toastError()`
- `components/CotacaoDolar.js` — cotação do dólar em tempo real (sidebar footer)

## Estrutura Firestore
```
/users/{uid}
/clientes/{id}
/fornecedores/{id}
/produtos/{id}         ← catálogo de produtos com preços e estoque
/pedidos/{id}
/compras/{id}          ← uma por aparelho, origem.pedidoId liga ao Pedido
/vendas/{id}           ← uma por pedido (itens[] dentro) ou avulsa (produto único)
/orcamentos/{id}
/relatorios/{id}
/financeiro/{id}        ← tipo: 'receber'|'pagar'; origem.pedidoId liga ao Pedido quando automático
/configuracoes/{docId} ← operacoes: formasPagamento[], contas[], categorias[]
```

## Decisões arquiteturais

- **Firebase Storage desabilitado** — plano Spark (gratuito) não inclui; upload de imagem removido do módulo Produtos. Reativar quando migrar para plano pago.
- **Pedidos sem campo de custo** — custo vem do cadastro do Produto (e futuramente da Compra). O form de Pedidos precisa selecionar produto do catálogo, não digitar custo manualmente.
- **Próximos módulos na fila:** Compras (Compra vincula produto → atualiza estoque), revisão do form de Pedidos, Tarefas, Financeiro.
- **`subscribePedidos`** usa apenas `orderBy('data', 'desc')` — dois orderBy exigiriam índice composto.

## Histórico de decisões
- **2026-06-20** — Projeto renomeado de `baruk-sistema` para `eixo`. Nome oficial: EIXO. `vite.config.js` base atualizado para `/eixo/`.
- **2026-06-20** — Módulos Produtos e Pedidos (list+form inicial) implementados. Storage removido.
