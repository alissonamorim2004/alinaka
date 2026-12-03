# Alinaka — loja online

Loja da **Alinaka**, negócio de impressão 3D personalizada de Vilhena/RO (sócios: Alisson e Nakamura).
Slogan: **"Afeto que ganha forma."** Instagram: @alinaka3d. WhatsApp de pedidos: 55 69 99269-5898.

Produtos principais: miniatura de caminhão personalizada (carro-chefe, R$ 300, vendida em grupos de caminhoneiros),
peças religiosas (católicas e evangélicas), chaveiros com nome, brindes B2B (empresas, escolas, igrejas) com preço por faixa de quantidade,
Páscoa, pets, decoração. Impressora: Bambu Lab A1 + AMS Lite. Filamentos em estoque: Branco, Preto, Marmorizado.

## Stack

- React 19 + Vite 6 + TypeScript (strict) + Tailwind CSS v4 (`@theme` e `@utility` em `src/index.css`)
- react-router-dom v7 (modo declarativo: `BrowserRouter` + `Routes`)
- zustand (carrinho persistido no localStorage)
- Supabase (Postgres + RLS + Auth + Edge Functions em Deno)
- Ícones: lucide-react. Fonte: Nunito (Google Fonts)

## Comandos

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # tsc + vite build — rodar antes de commitar
node --experimental-strip-types scripts/gen-seed.ts   # regenera supabase/migrations/002_seed_products.sql
node --experimental-strip-types scripts/gen-caminhao-glb.ts <caminhao_montado.stl>   # public/models/caminhao-6x2.glb
```

## Dois modos de funcionamento

- **Modo local** (sem `VITE_SUPABASE_URL`/`VITE_SUPABASE_ANON_KEY`): catálogo vem de `src/data/catalog.ts`,
  pedidos ficam no localStorage, `/painel` abre sem login. Serve para desenvolver e demonstrar.
- **Modo Supabase**: catálogo da tabela `products`, pedidos criados pela função SQL `create_order`,
  `/painel` exige login de um usuário presente na tabela `admins`.

Toda a troca de modo fica em `src/lib/api.ts` — as páginas não sabem qual backend está ativo. Manter assim.

## Estrutura

```
src/
  types.ts              tipos do domínio (Product, Order, CartItem...)
  data/catalog.ts       categorias, produtos de exemplo, opções de entrega
  lib/flags.ts          liga/desliga recursos (SHOW_3D_VIEWER)
  lib/api.ts            acesso a dados (Supabase ou local), inclusive CRUD de produtos e upload de arquivos
  lib/files.ts          arquivos no modo local (IndexedDB, refs "local-file:") e redução de fotos
  lib/modelConvert.ts   .3mf/.stl/.glb -> .glb simplificado (só o painel carrega)
  lib/format.ts         BRL, faixa de preço por quantidade, telefone
  lib/whatsapp.ts       links wa.me e mensagens de pedido/orçamento
  lib/useProducts.ts    hook do catálogo (cache em memória)
  store/cart.ts         carrinho (zustand + persist)
  components/Model3D    visualizador 3D (three.js, lazy). Peça "cabine"/"cor" segue a cor escolhida; "cabine" ganha o nome na porta
  pages/admin/          ProductsAdmin (lista) e ProductEditor (/painel/produtos/:id)
  components/           Layout (header vermelho com busca + barra de categorias + footer), HeroCarousel,
                        ProductCard (1 selo: DESTAQUE ou ATACADO), ProductImage, categoryIcons
  pages/                Home (banners, categorias, prateleiras), Catalog (busca ?q, categoria ?c, ?ordem, ?atacado),
                        ProductPage (imagem | personalização | caixa de compra), Cart, Checkout, OrderDone, Empresas, Admin
supabase/
  migrations/001_init.sql          tabelas, RLS, is_admin(), create_order()
  migrations/002_seed_products.sql gerado a partir do catalog.ts (só insere; não sobrescreve edições do painel)
  migrations/003_storage_produtos.sql bucket público "produtos" (escrita só admin)
  functions/criar-cobranca         cria cobrança Pix no Asaas (ainda não ligada ao front)
  functions/asaas-webhook          marca pedido como pago e avisa o n8n
```

## Visual

Cara de marketplace (referência: Mercado Livre / Shopee), com a identidade da Alinaka (Instagram e panfleto): vermelho `#D7392B` no header,
fundo creme `#fcf2e8` (`page`/`cream`), cartões brancos puros (`surface`) com borda sutil (`ring-1 ring-ink/5`) em vez de sombra pesada,
preço grande em preto, parcelamento e prazo em verde (`deal`). O fundo atrás das fotos de produto é o mesmo creme, para casar com as fotos reais.

- **Selos**: no máximo 1 por card (`productBadges`): "DESTAQUE" (featured) > "ATACADO" (tem faixas). Nada de "PERSONALIZÁVEL" (todo produto é).
  `featured` em no máximo 3 produtos (hoje: caminhão, chaveiro com nome, cruz "Ele vive").
- **Sem prova social inventada**: nada de "MAIS PEDIDO", "mais vendido", avaliações, estrelas, "X vendidos" ou depoimentos sem dados reais.
- **Sem promessa que ainda não cumprimos**: nada de "nota fiscal" (vendemos no CPF) nem bandeiras de cartão no rodapé antes do pagamento
  com cartão estar integrado (há um TODO no `Layout.tsx`).
- **3D desligado**: `SHOW_3D_VIEWER = false` em `src/lib/flags.ts` até termos o modelo final do caminhão. O `Model3D` continua
  carregado só por import dinâmico (o painel usa para a prévia).
- A faixa amarela "Modo local" só aparece em desenvolvimento (`import.meta.env.DEV`).

## Regras de negócio que não podem quebrar

- **Preço é sempre calculado no servidor** (`create_order`). O front mostra preço, mas o banco ignora qualquer valor vindo do cliente.
- **Faixas de preço** (`tiers`): vale a maior faixa cujo `min` ≤ quantidade. A mesma regra está em `unitPriceFor` (front) e em `create_order` (SQL).
- **Taxas de entrega** estão duplicadas em `DELIVERY_OPTIONS` (catalog.ts) e no `case` de `create_order`. Se mudar uma, mude a outra
  (ou mova para uma tabela `settings`).
- **Modelos 3D publicados** ficam baixáveis por qualquer visitante: só modelos próprios ou com licença comercial
  (a licença padrão do MakerWorld/Printables não permite).
- **Propriedade intelectual**: nada de personagens licenciados (Disney, anime, Pernalonga...) nem logos de montadoras (Scania, Volvo...)
  em produtos, imagens ou textos. O caminhão é "estilo europeu", genérico, com o nome do cliente.
- Pedidos de Páscoa e outras datas B2B têm data limite e produção limitada — a capacidade é de ~300 h de máquina por impressora por mês.
- Textos em português do Brasil, tom próximo e direto. Moeda sempre com `formatBRL`.

## Status atual (MVP)

Funciona ponta a ponta: catálogo → personalização (texto, cor, observações) → carrinho → checkout → pedido salvo →
cliente envia o pedido pronto no WhatsApp para combinar o pagamento → admin acompanha e muda o status em `/painel`.
Orçamento B2B em `/empresas` salva em `quote_requests` e oferece envio pelo WhatsApp.

## Próximos passos (em ordem de prioridade)

1. **Configurar Supabase**: criar projeto, rodar `001_init.sql` e `002_seed_products.sql`, criar usuário admin
   e inserir em `admins`, preencher `.env`.
2. **Fotos reais**: subir pelo `/painel → Produtos` (já funciona). Hoje as imagens em `public/img` são ilustrações em SVG
   (e o render do caminhão feito no Meshy) — trocar por fotos reais das peças impressas, que convertem muito mais.
3. **Aba de orçamentos B2B no `/painel`** (`quote_requests`, com status novo/em_contato/fechado/perdido).
   O CRUD de produtos (fotos, galeria, modelo 3D, faixas, personalização) já está pronto.
4. **Pix automático (Asaas)**: adicionar campo CPF no checkout (`customer.document`), chamar a edge function `criar-cobranca`
   na página `/pedido/:code`, mostrar QR Code + copia e cola, e fazer polling do status. Webhook já pronto em `asaas-webhook`.
5. **Cartão em até 2x** para produtos com `max_installments > 1` (Asaas `billingType: CREDIT_CARD` + `installmentCount`,
   ou link de pagamento).
6. **Aviso de novo pedido** no WhatsApp dos sócios: Database Webhook do Supabase em `orders` (insert) → n8n → Evolution API.
7. **Prévia ao compartilhar no WhatsApp**: como é SPA, todas as páginas têm a mesma prévia. Para os links de produto
   aparecerem com foto e preço nos grupos de caminhoneiros, gerar páginas estáticas por produto no build (prerender)
   ou servir as meta tags OG por uma função no host.
8. **Frete** para outras cidades (Melhor Envio ou Correios) — hoje é "a combinar".
9. **Pixel Meta e TikTok** para o tráfego pago (eventos ViewContent, AddToCart, Purchase).
10. Anti-spam no formulário B2B (Cloudflare Turnstile), página de política de privacidade (LGPD) e trocas/devoluções.

## Deploy

SPA: o host precisa redirecionar todas as rotas para `index.html` (`vercel.json` e `public/_redirects` já incluídos).
Variáveis de ambiente: as do `.env.example`.
