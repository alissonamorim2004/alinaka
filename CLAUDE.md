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
  lib/api.ts            acesso a dados (Supabase ou local): produtos, pedidos, pagamento (createPaymentLink), acompanhar
                        (trackOrder), fotos de referência, uploads. Flags onlinePaymentAvailable / referencePhotosEnabled
  lib/files.ts          arquivos no modo local (IndexedDB, refs "local-file:") e redução de fotos
  lib/modelConvert.ts   .3mf/.stl/.glb -> .glb simplificado (só o painel carrega)
  lib/format.ts         BRL, faixa de preço por quantidade, telefone, photosLabel
  lib/whatsapp.ts       links wa.me e mensagens de pedido/orçamento (fotos só como contagem; link de /acompanhar no fim)
  lib/useProducts.ts    hook do catálogo (cache em memória)
  store/cart.ts         carrinho (zustand + persist)
  components/Model3D    visualizador 3D (three.js, lazy). Peça "cabine"/"cor" segue a cor escolhida; "cabine" ganha o nome na porta
  pages/admin/          ProductsAdmin (lista) e ProductEditor (/painel/produtos/:id)
  components/           Layout (header vermelho com busca + barra de categorias + footer), HeroCarousel,
                        ProductCard (1 selo: DESTAQUE ou ATACADO), ProductImage, categoryIcons,
                        ReferencePhotos (upload das fotos de referência), OrderTimeline (linha do tempo do pedido)
  pages/                Home (banners, categorias, prateleiras), Catalog (busca ?q, categoria ?c, ?ordem, ?atacado),
                        ProductPage (imagem | personalização | caixa de compra), Cart, Checkout, OrderDone (/pedido/:code: pagar,
                        volta do MP, status do banco), Acompanhar (/acompanhar?code=), Empresas, Admin
supabase/
  migrations/001_init.sql          tabelas, RLS, is_admin()
  migrations/002_seed_products.sql gerado a partir do catalog.ts (só insere; não sobrescreve edições do painel)
  migrations/003_storage_produtos.sql bucket público "produtos" (escrita só admin)
  migrations/004_orcamento_imagens.sql bucket público "orcamentos" (imagens do B2B)
  migrations/005_referencias.sql   bucket PRIVADO "referencias" + create_order() (versão atual, valida customization.images)
  migrations/006_acompanhar_pedido.sql get_order_public(code, phone) para anon
  migrations/007_avisos_n8n.sql    tabela settings (só service role) + trigger pg_net "pedido_novo" -> n8n
  functions/_shared/mercadopago.ts buildPreference, verifySignature, paymentMatchesOrder (testável no Node)
  functions/mp-criar-preferencia   { code } -> preferência Checkout Pro -> { init_point }
  functions/mp-webhook             assinatura x-signature -> GET /v1/payments/{id} -> pedido "pago" -> n8n "pedido_pago"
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
- **Taxas de entrega** estão duplicadas em `DELIVERY_OPTIONS` (catalog.ts) e no `case` de `create_order` (005_referencias.sql). Se mudar uma, mude a outra
  (ou mova para uma tabela `settings`).
- **Modelos 3D publicados** ficam baixáveis por qualquer visitante: só modelos próprios ou com licença comercial
  (a licença padrão do MakerWorld/Printables não permite).
- **Propriedade intelectual**: nada de personagens licenciados (Disney, anime, Pernalonga...) nem logos de montadoras (Scania, Volvo...)
  em produtos, imagens ou textos. O caminhão é "estilo europeu", genérico, com o nome do cliente.
- Pedidos de Páscoa e outras datas B2B têm data limite e produção limitada — a capacidade é de ~300 h de máquina por impressora por mês.
- Textos em português do Brasil, tom próximo e direto. Moeda sempre com `formatBRL`.
- **Pagamento (Mercado Pago Checkout Pro)**: o navegador manda só o `code`; a `mp-criar-preferencia` monta itens, frete e parcelas
  a partir do pedido salvo (e confere que a soma bate com `orders.total`). Parcelas = maior `max_installments` dos produtos; boleto excluído.
  O status "pago" só vem da `mp-webhook` (assinatura válida + pagamento consultado na API do MP + valor/moeda/referência batendo,
  update idempotente só se ainda `aguardando_pagamento`). O `?status=` da volta do MP é só mensagem; o status oficial vem de `get_order_public`.
  Pedido com `delivery = "envio"` (frete a combinar) não tem pagamento online: o link vai pelo WhatsApp.
- **Fotos de referência** são dados pessoais: bucket `referencias` é privado (anon só envia; admin vê por URL assinada de 1 h).
  No pedido guardamos só o caminho `referencias/<uuid>.jpg` (máx. 3 por item, validado na `create_order`). Nunca gerar link público
  nem colocar URL de foto na mensagem de WhatsApp.
- **Acompanhar pedido** é sem login: `get_order_public` só responde com o WhatsApp certo e devolve só código, status, datas,
  entrega, total e itens (nome e quantidade). Nada de endereço, e-mail, telefone ou fotos.
- **WhatsApp automático** nunca sai do site: eventos `pedido_novo` (trigger pg_net, URL em `settings.n8n_webhook_url`) e
  `pedido_pago` (mp-webhook, secret `N8N_WEBHOOK_URL`) vão para o n8n, que envia pela Evolution API. Formato no README.
  O trigger nunca pode bloquear o insert do pedido.
- **Modo local**: pagamento online e upload de fotos ficam escondidos (WhatsApp no lugar); /acompanhar procura no localStorage.

## Status atual (MVP)

Fluxo: catálogo → personalização (texto, cor, observações, fotos de referência) → carrinho → checkout → pedido salvo →
pagamento Pix/cartão no Mercado Pago (ou WhatsApp) → webhook marca "pago" → cliente acompanha em `/acompanhar` →
admin muda o status em `/painel` (com as fotos de referência). Orçamento B2B em `/empresas` salva em `quote_requests`.
Pagamento, fotos, acompanhamento e avisos dependem das migrations 004–007, das edge functions publicadas e dos secrets (ver README).

## Próximos passos (em ordem de prioridade)

1. **Configurar Supabase**: criar projeto, rodar `001_init.sql` e `002_seed_products.sql`, criar usuário admin
   e inserir em `admins`, preencher `.env`.
2. **Fotos reais**: subir pelo `/painel → Produtos` (já funciona). Hoje as imagens em `public/img` são ilustrações em SVG
   (e o render do caminhão feito no Meshy) — trocar por fotos reais das peças impressas, que convertem muito mais.
3. **Aba de orçamentos B2B no `/painel`** (`quote_requests`, com status novo/em_contato/fechado/perdido).
   O CRUD de produtos (fotos, galeria, modelo 3D, faixas, personalização) já está pronto.
4. **Ligar o pagamento e os avisos**: rodar 004–007, publicar `mp-criar-preferencia` e `mp-webhook`, configurar secrets e o webhook
   no Mercado Pago, testar com credenciais de teste, montar os fluxos `pedido_novo`/`pedido_pago` no n8n (passo a passo no README).
5. **Pagamentos recusados/estornados**: hoje a `mp-webhook` só trata `approved`. Estorno e chargeback precisam ser tratados à mão
   no Mercado Pago e no `/painel`.
6. **Prévia ao compartilhar no WhatsApp**: como é SPA, todas as páginas têm a mesma prévia. Para os links de produto
   aparecerem com foto e preço nos grupos de caminhoneiros, gerar páginas estáticas por produto no build (prerender)
   ou servir as meta tags OG por uma função no host.
7. **Frete** para outras cidades (Melhor Envio ou Correios) — hoje é "a combinar".
8. **Pixel Meta e TikTok** para o tráfego pago (eventos ViewContent, AddToCart, Purchase).
9. Anti-spam no formulário B2B e no upload de fotos (Cloudflare Turnstile), página de política de privacidade (LGPD) e trocas/devoluções.

## Deploy

SPA: o host precisa redirecionar todas as rotas para `index.html` (`vercel.json` e `public/_redirects` já incluídos).
Variáveis de ambiente: as do `.env.example`.
