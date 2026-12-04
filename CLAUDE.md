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
- Ícones: lucide-react. Fonte: Nunito (Google Fonts). Gráficos: Recharts (só no financeiro, carregado sob demanda)

## Comandos

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # tsc + vite build — rodar antes de commitar
npm test           # node --test: fórmula de preço e baixa de estoque (tests/*.test.ts)
node --experimental-strip-types scripts/gen-seed.ts   # regenera supabase/migrations/002_seed_products.sql
node --experimental-strip-types scripts/gen-caminhao-glb.ts <caminhao_montado.stl>   # public/models/caminhao-6x2.glb
```

## Dois modos de funcionamento

- **Modo local** (sem `VITE_SUPABASE_URL`/`VITE_SUPABASE_ANON_KEY`): catálogo vem de `src/data/catalog.ts`,
  pedidos ficam no localStorage, `/painel` abre sem login. Serve para desenvolver e demonstrar.
- **Modo Supabase**: catálogo da tabela `products`, pedidos criados pela função SQL `create_order`,
  `/painel` exige login de um usuário presente na tabela `admins`.

Toda a troca de modo fica em `src/lib/api.ts` (loja e pedidos) e em `src/lib/finance/api.ts` (financeiro) —
as páginas não sabem qual backend está ativo. Manter assim.

## Estrutura

```
src/
  types.ts              tipos do domínio (Product, Order, CartItem...)
  data/catalog.ts       categorias, produtos de exemplo, opções de entrega
  lib/flags.ts          liga/desliga recursos (SHOW_3D_VIEWER)
  lib/limits.ts         limites de tamanho dos campos do pedido (espelho da create_order da 008)
  lib/api.ts            acesso a dados (Supabase ou local): produtos, pedidos, pagamento (createPaymentLink), acompanhar
                        (trackOrder), fotos de referência, uploads. Flags onlinePaymentAvailable / referencePhotosEnabled.
                        rememberOrder/recallOrder: pedido completo no sessionStorage + cópia enxuta 24 h no localStorage
                        (sem nome/endereço/e-mail/obs.) para a volta do MP em outra aba
  lib/files.ts          arquivos no modo local (IndexedDB, refs "local-file:") e redução de fotos
  lib/modelConvert.ts   .3mf/.stl/.glb -> .glb simplificado (só o painel carrega)
  lib/format.ts         BRL, faixa de preço por quantidade, telefone, photosLabel
  lib/whatsapp.ts       links wa.me e mensagens de pedido/orçamento (fotos só como contagem; link de /acompanhar no fim)
  lib/useProducts.ts    hook do catálogo (cache em memória)
  lib/finance/          financeiro: types (centavos!), money (centavos, datas America/Porto_Velho), calc (mesmas contas das views
                        da 011), api (Supabase ou local), local (localStorage + espelho dos triggers), csv (importar/exportar)
  lib/connectors/       interface dos conectores de canais (NormalizedSale -> recordSale -> channel_sales). ML via edge functions; Shopee/TikTok por CSV
  lib/costs/            pricing (custo/preço/taxas/B2B/modo rápido — puro, testado), stock (plano de baixa e ficha — puro, testado),
                        types, api (Supabase ou local), local (localStorage + espelho dos triggers da 013)
  lib/optin.ts          registro de peça (/registro): registerOptin, loadOptins, origens, CONSENT_TEXT, boughtAfter (cruza pelo WhatsApp)
  lib/useAvailableColors.ts cores com carretel em estoque (available_colors) — a página do produto só mostra essas
  lib/orders/           central de pedidos: types (etapas, nextFulfillment), api (admin_orders ou espelho local, ML), marketplaceCsv
  store/cart.ts         carrinho (zustand + persist)
  components/Model3D    visualizador 3D (three.js, lazy). Peça "cabine"/"cor" segue a cor escolhida; "cabine" ganha o nome na porta
  pages/admin/          ProductsAdmin (lista) e ProductEditor (/painel/produtos/:id)
  pages/admin/finance/  /painel/financeiro/* (lazy, com Recharts): Overview, Transactions + TxForm, Due, Partners, Settings, ImportCsv
  pages/admin/stock/    /painel/estoque (lazy): carretéis (barra de peso, filtro), insumos, entrada/ajuste/perda, histórico
  pages/admin/quote/    /painel/orcamento (lazy): Calculator, orçamentos salvos, custos e taxas
  pages/admin/CostSheetCard.tsx ficha de custo no ProductEditor (custo por peça e margem do preço atual)
  pages/admin/customers/ /painel/clientes (lazy): opt-ins do /registro, filtro por origem, comprou depois, exportar CSV
  pages/admin/orders/   /painel (lazy): OrdersCentral (quadro kanban + filtros + números), Board, OrderDetail, ManualSale, ImportOrders, MlPanel
  components/           Layout (header vermelho com busca + barra de categorias + footer), HeroCarousel,
                        ProductCard (1 selo: DESTAQUE ou ATACADO), ProductImage, categoryIcons,
                        ReferencePhotos (upload das fotos de referência), OrderTimeline (linha do tempo do pedido)
  pages/                Home (banners, categorias, prateleiras), Catalog (busca ?q, categoria ?c, ?ordem, ?atacado),
                        ProductPage (imagem | personalização | caixa de compra), Cart, Checkout, Registro (/registro, fora do Layout: sem carrinho/preço), OrderDone (/pedido/:code: pagar,
                        volta do MP, status do banco), Acompanhar (/acompanhar?code=), Empresas, Admin
supabase/
  migrations/001_init.sql          tabelas, RLS, is_admin()
  migrations/002_seed_products.sql gerado a partir do catalog.ts (só insere; não sobrescreve edições do painel)
  migrations/003_storage_produtos.sql bucket público "produtos" (escrita só admin)
  migrations/004_orcamento_imagens.sql bucket público "orcamentos" (imagens do B2B)
  migrations/005_referencias.sql   bucket PRIVADO "referencias" (+ create_order antiga, substituída pela 008)
  migrations/006_acompanhar_pedido.sql get_order_public(code, phone) para anon
  migrations/007_avisos_n8n.sql    tabela settings (só service role) + trigger pg_net "pedido_novo" -> n8n
  migrations/008_limites_pedido.sql create_order() ATUAL (limites, chaves conhecidas, foto precisa existir) + orders.cancel_reason
  migrations/009_limpeza_referencias.sql orphan_reference_photos() (só service_role) + pg_cron semanal -> limpar-referencias
  migrations/010_permissoes_api.sql grants da API nas tabelas (anon/authenticated/service_role); RLS continua filtrando as linhas
  migrations/011_financeiro.sql    partners, fin_accounts, fin_categories, fin_recurrences, fin_transactions, channel_sales (só admin),
                                   triggers venda paga -> lançamentos e pedido pago -> channel_sales, fin_generate_recurrences(),
                                   views de saldo/resultado/fluxo/a pagar/acerto, bucket privado "comprovantes", orders.payment_fee
  migrations/012_central_pedidos.sql channel_sales.fulfillment_status/tracking_code/ship_deadline/notes/customization, sincronia
                                   orders <-> channel_sales (site), view admin_orders, n8n venda_nova, ml_tokens (só service role),
                                   view ml_connection, cron ml-refresh-token a cada 5 h
  migrations/013_custos_estoque.sql cost_settings, channel_fees, filament_spools, supplies, stock_movements (trigger de saldo),
                                   product_costs, quotes, stock_alerts, available_colors() (anon), apply_production(),
                                   channel_sales.production_cost/production_detail/stock_issue/stock_deducted_at, n8n estoque_baixo
  migrations/014_registro_clientes.sql customers_optin (aceite LGPD; leitura só admin), register_optin() anon com limite por IP,
                                   channel_sales.customer_origin (+ admin_orders)
tests/                  testes Node (pricing, stock)
  functions/_shared/mercadopago.ts buildPreference, verifySignature, paymentMatchesOrder (testável no Node)
  functions/mp-criar-preferencia   { code } -> preferência Checkout Pro -> { init_point }
  functions/mp-webhook             assinatura x-signature -> GET /v1/payments/{id} -> "pago" (n8n pedido_pago) ou estorno/chargeback
                                   -> "cancelado" + cancel_reason (n8n pedido_estornado)
  functions/limpar-referencias     cron semanal: apaga fotos de referência órfãs com mais de 7 dias (header x-cron-secret)
  functions/_shared/mercadolivre.ts funções puras do ML (estado OAuth assinado, normalizeMlOrder, status) — testável no Node
  functions/_shared/ml-api.ts      tokens (troca/renovação), syncOrder (pedido ML -> channel_sales)
  functions/ml-*                   oauth-start (admin), oauth-callback, webhook (orders_v2, 200 na hora), refresh-token (cron), backfill (admin)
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
- **Modo escuro só no painel** (`src/lib/adminTheme.ts`, botão sol/lua ao lado do "Sair", salvo no localStorage; sem escolha, segue o
  sistema): a classe `painel-escuro` vai no `<html>` enquanto o `/painel` está aberto e troca as variáveis de cor em `index.css`
  (inclusive amber/emerald/sky/violet/indigo dos selos). A loja pública é sempre clara. Texto sobre `bg-ink` usa `text-on-ink`
  (nunca `text-white`); gráficos pegam as cores do tema em `Charts.tsx`.

## Regras de negócio que não podem quebrar

- **Preço é sempre calculado no servidor** (`create_order`). O front mostra preço, mas o banco ignora qualquer valor vindo do cliente.
- **Faixas de preço** (`tiers`): vale a maior faixa cujo `min` ≤ quantidade. A mesma regra está em `unitPriceFor` (front) e em `create_order` (SQL).
- **Taxas de entrega** estão duplicadas em `DELIVERY_OPTIONS` (catalog.ts) e no `case` de `create_order` (008_limites_pedido.sql). Se mudar uma, mude a outra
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
- **Grants**: projetos novos do Supabase não dão acesso automático da API às tabelas criadas por SQL. Toda tabela nova precisa
  de `grant` explícito (numa migration nova, como a 010) para anon/authenticated/service_role, além das políticas de RLS.
- **Limites do pedido** (create_order da 008, espelhados em `src/lib/limits.ts`): texto 60, obs. do item 300, obs. do pedido 500,
  nome 120, e-mail 160, endereço 250, cidade 80, telefone 10–13 dígitos (salvo sem o 55), cor tem que estar nas cores do produto.
  Só as chaves text/color/notes/images (e name/phone/email/document/address/city no cliente) são salvas; o resto é descartado.
  Mudar limite = migration nova + `limits.ts`. Nunca editar migration já rodada.
- **Estorno/chargeback** (refunded, charged_back, cancelled do MESMO pagamento em `orders.payment_id`): pago/em produção -> "cancelado"
  com `cancel_reason`; pronto/enviado/entregue não muda, só grava o motivo e avisa o n8n. Evento `pedido_estornado` sai uma vez só.
- **Fotos de referência** são dados pessoais: bucket `referencias` é privado (anon só envia; admin vê por URL assinada de 1 h).
  No pedido guardamos só o caminho `referencias/<uuid>.jpg` (máx. 3 por item, validado na `create_order`). Nunca gerar link público
  nem colocar URL de foto na mensagem de WhatsApp. Órfãs (sem pedido) são apagadas pelo cron semanal depois de 7 dias.
- **Acompanhar pedido** é sem login: `get_order_public` só responde com o WhatsApp certo e devolve só código, status, datas,
  entrega, total e itens (nome e quantidade). Nada de endereço, e-mail, telefone ou fotos.
- **WhatsApp automático** nunca sai do site: eventos `pedido_novo` (trigger pg_net, URL em `settings.n8n_webhook_url`) e
  `pedido_pago` (mp-webhook, secret `N8N_WEBHOOK_URL`) vão para o n8n, que envia pela Evolution API. Formato no README.
  O trigger nunca pode bloquear o insert do pedido.
- **Modo local**: pagamento online e upload de fotos ficam escondidos (WhatsApp no lugar); /acompanhar procura no localStorage.
- **Financeiro** (011 + `src/lib/finance/`):
  - Dinheiro em **centavos inteiros** no front (`amountCents`); reais só na borda da API. Exibir com `formatCents`/`formatBRL`.
    Datas "dia" em YYYY-MM-DD no fuso America/Porto_Velho (`todayPV`, `fin_today()`).
  - `amount` sempre positivo; o `type` dá o sinal. **Resultado** = receitas − custo do produto − despesas operacionais − impostos;
    **investimento fica fora do resultado** (aparece só em "Investido até agora"). Despesa sem categoria conta como operacional.
  - **Caixa** = saldos de banco/carteira_mp/dinheiro/outro. Saldos de marketplace são "a receber" até liberar.
  - **Acerto de sócios**: contribuição = aportes + pago do bolso − retiradas; deveria = total × share / soma dos shares.
    "Pago do bolso" = despesa com `paid_by_partner_personal`, sócio e SEM conta (não mexe no caixa).
  - **channel_sales é a porta de entrada de vendas de qualquer canal** (site via trigger em `orders`; conectores futuros via
    `recordSale`). Venda "paga" gera receita/taxa/frete idempotentes por (source, external_id); reenvio só atualiza valor e data
    (categoria e descrição editadas ficam); cancelada/reembolsada apaga esses lançamentos. O trigger em `orders` nunca bloqueia o pedido.
  - Taxa do site = `orders.payment_fee` (fee_details do MP, gravada pela mp-webhook). Sem ela entra 0 e o painel avisa.
  - Lançamento importado/automático (`source != manual` ou com `external_id`): só categoria, descrição e comprovante mudam.
    Apagar só manual e importado de planilha.
  - As contas das views (011) estão repetidas em `calc.ts` e as regras dos triggers em `finance/local.ts`. Mudou um, mude os outros.
  - Importação CSV: `source = import_csv`, `external_id` = SHA-256(conta + linha + nº da repetição).
- **Central de pedidos** (012 + `src/lib/orders/`):
  - Etapa de produção mora em `channel_sales.fulfillment_status`. Pedido do site sincroniza com `orders.status` nos dois sentidos
    (cada lado só atualiza o outro se o valor mudar; nunca marca "pago" um pedido aguardando pagamento a partir do quadro).
  - Atualização vinda do canal (ML, CSV) só **avança** a etapa (`nextFulfillment`), nunca desfaz o que foi feito no quadro;
    pagamento cancelado/estornado leva para "cancelado". Upsert de venda nunca apaga campo que não veio.
  - Token do Mercado Livre só em `ml_tokens` (sem acesso pela API pública); o navegador vê só `ml_connection` (nickname/validade).
  - A sincronia do modo local está repetida em `orders/api.ts` e `finance/local.ts`. Mudou o trigger, mude lá.
- **Custos, estoque e orçamentos** (013 + `src/lib/costs/`):
  - Nada fixo no código: parâmetros em `cost_settings` (1 linha) e taxas em `channel_fees` (com faixa de preço opcional [min, max)).
  - Custo por peça = filamento + energia + máquina + falha% (sobre os três) + mão de obra (acabamento/peça) + insumos (por peça);
    peso/tempo/purga são da impressão inteira ÷ peças. Preço sugerido = custo / (1 − taxa% − margem%) + tarifa fixa.
    A conta está em `pricing.ts` e em `apply_production` (SQL). Mudou um, mude o outro (e os testes).
  - Saldo de carretel/insumo só muda por `stock_movements` (trigger confere antes e dá erro claro; nunca negativo).
    Movimento não se edita: corrige com ajuste. Entrada com custo = despesa automática (Filamento / Insumos, `external_id = estoque:<id>`).
  - Alerta: carretel < `alerta_carretel_g` ou insumo < mínimo → `stock_alerts` (barra no topo do painel) + n8n `estoque_baixo` ao cruzar o limite.
  - Loja: cores = cores do produto ∩ carretéis ativos acima do alerta (`available_colors`, só nome e hex). Sem carretel cadastrado, todas.
  - Venda entra em "em_producao" → `apply_production`: baixa pela ficha (`product_costs`) ou pelo orçamento de origem (`raw.quote_id`),
    grava `production_cost`. Faltou material: não baixa nada, custo estimado + `stock_issue`, pedido segue (botão "Baixar estoque de novo").
    Sem ficha: custo null (não zero) e aviso. Idempotente por `stock_deducted_at`. Cancelar depois não devolve material.
  - Lucro real = líquido do canal − custo de produção. É outra lente: o resultado do financeiro conta a compra do filamento.
  - Ficha fica em `product_costs` (só admin), nunca em `products` (pública).

- **Registro de peça** (014 + `src/lib/optin.ts` + `pages/Registro.tsx`):
  - /registro é o destino do QR dos cartões: sem carrinho, preço ou vitrine. O QR impresso usa `/qr` ou `/qr/<canal>` (redirect permanente
    em `vercel.json` e `public/_redirects`). Nunca remover essas rotas nem o domínio impresso.
  - Garantia de **90 dias contra defeito de fabricação (CDC), independente do registro** — o registro é só o aceite de contato.
  - Entrada só por `register_optin` (anon, security definer, limite por IP). Guarda o texto exato aceito (`CONSENT_TEXT`), data, IP e navegador.
    Cancelado só volta com novo registro (nada de "reativar" pelo painel). Leitura só admin.
  - "Comprou depois" = pedido pago do site/direto/B2B com o mesmo WhatsApp depois do registro.

## Status atual (MVP)

Estoque em `/painel/estoque`, orçamento em `/painel/orcamento` (calculadora, salvos, custos e taxas), ficha de custo no editor de produto
e custo/lucro real por pedido (central e financeiro).
Central de pedidos em `/painel` (quadro de todos os canais, venda manual, importação Shopee/TikTok, Mercado Livre).
Financeiro em `/painel/financeiro` (visão geral com gráficos, lançamentos, a pagar/receber, sócios, configurações, importar CSV).

Fluxo: catálogo → personalização (texto, cor, observações, fotos de referência) → carrinho → checkout → pedido salvo →
pagamento Pix/cartão no Mercado Pago (ou WhatsApp) → webhook marca "pago" → cliente acompanha em `/acompanhar` →
admin muda o status em `/painel` (com as fotos de referência). Orçamento B2B em `/empresas` salva em `quote_requests`.
Pagamento, fotos, acompanhamento e avisos dependem das migrations 004–010, das edge functions publicadas e dos secrets (ver README); o financeiro, da 011; a central de pedidos e o Mercado Livre, da 012 + funções ml-* + secrets ML_*; custos/estoque/orçamentos, da 013.

## Próximos passos (em ordem de prioridade)

1. **Configurar Supabase**: criar projeto, rodar `001_init.sql` e `002_seed_products.sql`, criar usuário admin
   e inserir em `admins`, preencher `.env`.
2. **Fotos reais**: subir pelo `/painel → Produtos` (já funciona). Hoje as imagens em `public/img` são ilustrações em SVG
   (e o render do caminhão feito no Meshy) — trocar por fotos reais das peças impressas, que convertem muito mais.
3. **Cadastrar o estoque e as fichas**: carretéis e insumos em `/painel/estoque`, ficha de custo de cada produto (peso/tempo do Bambu Studio),
   conferir as taxas em Orçamento → Custos e taxas. Depois: pedidos B2B do `/empresas` (`quote_requests`) virarem orçamento na calculadora.
   O CRUD de produtos (fotos, galeria, modelo 3D, faixas, personalização) já está pronto.
4. **Ligar o pagamento e os avisos**: rodar 004–009, publicar `mp-criar-preferencia`, `mp-webhook` e `limpar-referencias`, configurar secrets e o webhook
   no Mercado Pago, testar com credenciais de teste, montar os fluxos `pedido_novo`/`pedido_pago` no n8n (passo a passo no README).
5. **Prévia ao compartilhar no WhatsApp**: como é SPA, todas as páginas têm a mesma prévia (tags OG no `index.html`,
   imagem `public/og-alinaka.png` 1200×630, URL absoluta em `alinaka.vercel.app` — trocar pelo domínio próprio quando houver). Para os links de produto
   aparecerem com foto e preço nos grupos de caminhoneiros, gerar páginas estáticas por produto no build (prerender)
   ou servir as meta tags OG por uma função no host.
6. **Frete** para outras cidades (Melhor Envio ou Correios) — hoje é "a combinar".
7. **Mercado Livre**: criar o app no DevCenter e configurar ML_CLIENT_ID/ML_CLIENT_SECRET (passo a passo no README).
   Shopee/TikTok Shop por API (hoje por CSV) quando houver volume.
8. **Pixel Meta e TikTok** para o tráfego pago (eventos ViewContent, AddToCart, Purchase).
9. Anti-spam no formulário B2B e no upload de fotos (Cloudflare Turnstile), página de política de privacidade (LGPD) e trocas/devoluções.

## Deploy

SPA: o host precisa redirecionar todas as rotas para `index.html` (`vercel.json` e `public/_redirects` já incluídos).
Variáveis de ambiente: as do `.env.example`.
