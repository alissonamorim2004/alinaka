# Alinaka — loja online

Loja de personalizados em impressão 3D. React + Vite + Tailwind + Supabase.

## Rodar agora (sem configurar nada)

```bash
npm install
npm run dev
```

Abra http://localhost:5173. Sem Supabase, a loja roda em **modo local**: catálogo de exemplo e pedidos salvos só no navegador.
O painel de pedidos fica em `/painel`.

## Ligar o Supabase

1. Crie um projeto em supabase.com.
2. No **SQL Editor**, rode as migrations **em ordem**, uma de cada vez:
   | Arquivo | O que faz |
   |---|---|
   | `001_init.sql` | tabelas, RLS, `is_admin()` |
   | `002_seed_products.sql` | produtos iniciais (não sobrescreve os que já existem) |
   | `003_storage_produtos.sql` | bucket público `produtos` (fotos e modelos 3D do painel) |
   | `004_orcamento_imagens.sql` | bucket público `orcamentos` (imagens do formulário B2B) |
   | `005_referencias.sql` | bucket **privado** `referencias` (fotos dos clientes) e a função `create_order` |
   | `006_acompanhar_pedido.sql` | função `get_order_public` da página /acompanhar |
   | `007_avisos_n8n.sql` | tabela `settings` e aviso de pedido novo para o n8n (`pg_net`) |
   | `008_limites_pedido.sql` | versão atual da `create_order` (limites de tamanho, só chaves conhecidas) e coluna `cancel_reason` |
   | `009_limpeza_referencias.sql` | limpeza semanal das fotos de referência órfãs (`pg_cron`) |
   | `010_permissoes_api.sql` | permissões da API nas tabelas (projetos novos do Supabase não liberam sozinhos) |
   | `011_financeiro.sql` | módulo financeiro (sócios, contas, categorias, lançamentos, recorrências, vendas por canal), bucket **privado** `comprovantes` e coluna `orders.payment_fee` |
   | `013_custos_estoque.sql` | custos e taxas editáveis, estoque de filamento/insumos (saldo por movimento, compra vira despesa, alerta), fichas de custo, orçamentos, custo real ao entrar em produção, cores da loja pelo estoque |
   | `012_central_pedidos.sql` | central de pedidos: etapa de produção/rastreio/prazo em `channel_sales`, sincronia com `orders`, view `admin_orders`, evento `venda_nova` para o n8n, tokens do Mercado Livre (`ml_tokens`, só service role) e cron de renovação |
   | `014_registro_clientes.sql` | página /registro (QR do cartão das embalagens): `customers_optin` com aceite LGPD, `register_optin()` pública com limite por IP, e origem do cliente nos pedidos (`channel_sales.customer_origin`) |

   Sem a `005` o site não consegue criar pedidos (é ela que cria a `create_order`; a `008` substitui pela versão atual).
3. Em **Authentication → Users**, crie o usuário de vocês (e-mail e senha). Copie o UUID e rode:
   ```sql
   insert into admins (user_id) values ('UUID-DO-USUARIO');
   ```
4. Copie `.env.example` para `.env` e preencha `VITE_SUPABASE_URL` e `VITE_SUPABASE_ANON_KEY`
   (Project Settings → API).
5. `npm run dev` de novo. A faixa "Modo local" some.

## Editar produtos

Pelo painel: **/painel → Produtos**. Dá para criar, editar, ocultar e excluir produtos, subir fotos
(reduzidas automaticamente) e o modelo 3D (`.3mf` do Bambu Studio, `.stl` ou `.glb` — o painel simplifica
e converte para `.glb`). No modo local tudo fica salvo só no navegador.

`002_seed_products.sql` é só a carga inicial: ele não sobrescreve produtos que já existem no banco.

## Pagamento (Mercado Pago Checkout Pro)

Depois do pedido, a página `/pedido/:code` mostra **"Pagar agora — Pix ou cartão"**. O site manda só o código do pedido para a
edge function `mp-criar-preferencia`, que lê o pedido salvo pela `create_order` (o valor nunca vem do navegador), cria a
preferência e devolve o link do Mercado Pago. Quando o pagamento é aprovado, o Mercado Pago chama a `mp-webhook`, que confere
a assinatura, busca o pagamento na API do MP e marca o pedido como **pago**. Pedido com "envio para outra cidade" (frete a combinar)
não tem pagamento online: o cliente manda no WhatsApp e vocês respondem com o link.

### 1. Credenciais no Mercado Pago

1. Entre em https://www.mercadopago.com.br/developers com a conta da Alinaka → **Suas integrações → Criar aplicação**.
   Escolha pagamentos online / **Checkout Pro**.
2. Na aplicação, abra **Credenciais de teste** e copie o **Access Token** (para testar). Depois, em **Credenciais de produção**,
   copie o Access Token de produção (`APP_USR-...`). Esse token é secreto: só vai nos secrets do Supabase, nunca no front.
3. **Cadastre o webhook no painel (obrigatório).** Em **Suas integrações → (sua aplicação) → Webhooks → Configurar notificações**:
   - URL: `https://SEU-PROJETO.supabase.co/functions/v1/mp-webhook` (preencha a de teste e a de produção com a mesma URL);
   - evento: **Pagamentos**;
   - salve. A **assinatura secreta** aparece nessa mesma tela, e é ela o `MP_WEBHOOK_SECRET`. Ela só existe depois
     de cadastrar o webhook aqui; sem ela, a `mp-webhook` recusa todas as notificações.

   A preferência também manda essa URL em `notification_url`, mas é o cadastro no painel que gera a assinatura e ativa os
   avisos de estorno e chargeback. Na mesma tela, **Simular notificação** manda um teste.
4. Parcelamento: a preferência limita as parcelas ao maior `max_installments` dos produtos do pedido. Se as parcelas devem sair
   **sem juros** para o cliente, configure o parcelamento sem juros na conta do Mercado Pago (senão o MP cobra juros do comprador).

### 2. Secrets e deploy das funções

```bash
supabase login
supabase link --project-ref SEU-PROJETO
supabase secrets set MP_ACCESS_TOKEN=APP_USR-... MP_WEBHOOK_SECRET=... SITE_URL=https://seu-dominio.com.br
# opcional (aviso de pedido pago no WhatsApp via n8n):
supabase secrets set N8N_WEBHOOK_URL=https://seu-n8n/webhook/alinaka N8N_WEBHOOK_SECRET=um-segredo-longo
supabase functions deploy mp-criar-preferencia --no-verify-jwt
supabase functions deploy mp-webhook --no-verify-jwt
```

`--no-verify-jwt` nas duas: a chave publishable do site não é um JWT, e o Mercado Pago não manda token do Supabase.
A segurança está dentro delas (a `mp-criar-preferencia` só aceita um código e lê tudo do banco; a `mp-webhook` exige a assinatura).
`SUPABASE_URL` e `SUPABASE_SERVICE_ROLE_KEY` já existem nas funções, não precisa criar.

`SITE_URL` é para onde o cliente volta depois de pagar (`SITE_URL/pedido/CODIGO`). Use o endereço publicado do site.

### 3. Testar

Com o Access Token **de teste**, faça um pedido, clique em pagar e use um comprador de teste (crie em **Contas de teste**
no painel de desenvolvedor). Ao aprovar, o pedido deve mudar para "Pago" no `/painel` em poucos segundos. Os logs ficam em
Supabase → Edge Functions → `mp-webhook` → Logs. Depois troque `MP_ACCESS_TOKEN` pelo de produção.

Se o pedido não virar "Pago", procure nos logs por `mp-webhook: assinatura recusada`. A linha mostra o motivo
(`MP_WEBHOOK_SECRET não configurado`, `sem header x-signature`, `assinatura não confere…`), o `type`, o `data.id` e o
`x-request-id`, sem nenhum dado do cliente. "Assinatura não confere" quase sempre é `MP_WEBHOOK_SECRET` errado, ou de outra aplicação.

### Estorno e chargeback

Quando um pagamento que já tinha pagado um pedido volta como `refunded` (estorno), `charged_back` (contestação no cartão) ou
`cancelled`:
- pedido **pago** ou **em produção** → vira **cancelado**, o motivo vai para `orders.cancel_reason` (aparece no card do `/painel`)
  e o n8n recebe `pedido_estornado`;
- pedido **pronto**, **enviado** ou **entregue** → o status **não muda**; o motivo é gravado e o n8n recebe `pedido_estornado`
  (com `status_changed: false`) para vocês tratarem à mão.

Só conta o pagamento que pagou o pedido (`orders.payment_id`). Um Pix antigo que expirou não cancela um pedido já pago por outro pagamento.
O aviso sai uma vez só, mesmo que o Mercado Pago reenvie a notificação.

## Limpeza das fotos órfãs

Foto enviada na página do produto que nunca entrou num pedido (o cliente desistiu) é apagada depois de 7 dias.
Toda segunda às 06:00 UTC (02:00 em Vilhena), o `pg_cron` chama a edge function `limpar-referencias`. Ela pergunta ao banco
(`orphan_reference_photos`) quais arquivos têm mais de 7 dias e não aparecem em nenhum pedido, e apaga pela API do Storage.

```bash
supabase secrets set CRON_SECRET=um-segredo-longo-e-aleatorio
supabase functions deploy limpar-referencias --no-verify-jwt
```

```sql
-- no SQL Editor, depois de rodar a 009
insert into settings (key, value) values
  ('limpeza_referencias_url', 'https://SEU-PROJETO.supabase.co/functions/v1/limpar-referencias'),
  ('cron_secret', 'o-mesmo-valor-do-CRON_SECRET')
on conflict (key) do update set value = excluded.value;
```

Para ver o que seria apagado sem apagar nada: `POST .../limpar-referencias?dry=1` com o header `x-cron-secret`.
Se a foto de um carrinho antigo já tiver sido apagada, a `create_order` recusa com "Uma foto de referência expirou. Remova o item
do carrinho e adicione de novo com as fotos."

## Fotos de referência

Em produtos com "pede foto de referência" (caminhão, pet), o cliente envia até 3 fotos na página do produto. Elas são reduzidas no
navegador (2000 px, JPEG) e vão para o bucket **privado** `referencias`: ninguém de fora consegue ver nem listar. No `/painel`,
o card do pedido mostra as miniaturas por URL assinada (vale 1 hora; clique em "Atualizar" para renovar). A mensagem de WhatsApp
diz só quantas fotos foram enviadas, sem link. No modo local, o upload some e fica o aviso para mandar as fotos no WhatsApp.

## Acompanhar pedido

`/acompanhar` (link no header, no rodapé, na página do pedido e no fim da mensagem de WhatsApp): o cliente informa o número do
pedido e o WhatsApp da compra e vê a linha do tempo (Aguardando pagamento → Pago → Em produção → Pronto → Enviado/Entregue).
Sem login: a função `get_order_public` só responde quando o telefone bate e nunca devolve endereço, e-mail nem fotos.

## Avisos no WhatsApp (n8n + Evolution API)

O site não manda WhatsApp. Ele manda eventos para um webhook do n8n, e o fluxo do n8n envia a mensagem pela Evolution API.

| Evento | Quem dispara | Quando |
|---|---|---|
| `pedido_novo` | trigger no banco (`007_avisos_n8n.sql`, via `pg_net`) | logo depois de inserir o pedido |
| `pedido_pago` | edge function `mp-webhook` | quando o Mercado Pago aprova o pagamento |
| `pedido_estornado` | edge function `mp-webhook` | estorno, chargeback ou cancelamento de um pagamento que já tinha pagado o pedido |
| `estoque_baixo` | trigger em `filament_spools`/`supplies` (013) | carretel cruzou o alerta (padrão 150 g) ou insumo ficou abaixo do mínimo. Payload: `{ type, item: { tipo, id, nome, restante, unidade, limite } }` |
| `venda_nova` | trigger em `channel_sales` (012) | venda nova de canal que não é o site (Mercado Livre, Shopee, TikTok, manual). Payload: `{ type, sale }` (sem o `raw`) |

Configurar a URL do `pedido_novo` (SQL Editor). Sem ela, o trigger não faz nada e nunca atrapalha o pedido:

```sql
insert into settings (key, value) values ('n8n_webhook_url', 'https://seu-n8n/webhook/alinaka')
  on conflict (key) do update set value = excluded.value;
-- opcional: o n8n confere o header x-alinaka-secret
insert into settings (key, value) values ('n8n_webhook_secret', 'um-segredo-longo')
  on conflict (key) do update set value = excluded.value;
```

O `pedido_pago` usa os secrets `N8N_WEBHOOK_URL` / `N8N_WEBHOOK_SECRET` da edge function (pode ser a mesma URL; separe pelo `type`).

**Formato** (POST, `Content-Type: application/json`, header `x-alinaka-secret` se configurado). Os dois eventos mandam a
linha inteira da tabela `orders`:

```json
{
  "type": "pedido_novo",
  "order": {
    "id": "6f1c…",
    "code": "ALN-261202-1001",
    "created_at": "2026-12-02T14:03:11.52+00:00",
    "updated_at": "2026-12-02T14:03:11.52+00:00",
    "status": "aguardando_pagamento",
    "customer": { "name": "Ana Souza", "phone": "69992695898", "email": "ana@exemplo.com", "address": "Rua X, 100", "city": "Vilhena/RO" },
    "delivery": "entrega_vilhena",
    "delivery_fee": 10,
    "items": [
      {
        "product_id": "p-caminhao-6x2",
        "name": "Miniatura do seu caminhão",
        "quantity": 1,
        "unit_price": 300,
        "customization": { "text": "Ana", "color": "Branco", "notes": "cabine vermelha", "images": ["referencias/0f8f….jpg"] }
      }
    ],
    "subtotal": 300,
    "total": 310,
    "notes": null,
    "payment_provider": null,
    "payment_id": null,
    "paid_at": null
  }
}
```

No `pedido_pago`, `type` é `"pedido_pago"` e o `order` já vem com `status: "pago"`, `payment_provider: "mercadopago"`,
`payment_id` e `paid_at`. `customer.phone` vem só com dígitos, normalmente DDD + número sem o 55 (no n8n, acrescente o `55` se faltar).
`images` são caminhos no bucket privado (não abrem no navegador): para mandar as fotos, o n8n precisa gerar URL assinada
com a service role (`POST /storage/v1/object/sign/referencias/<arquivo>`).

No `pedido_estornado`, além de `type` e `order`, vêm `reason` (o mesmo texto de `order.cancel_reason`) e `status_changed`:
`true` quando o pedido foi para "cancelado", `false` quando estava pronto, enviado ou entregue e precisa de decisão manual.

## Financeiro (/painel → Financeiro)

Precisa da `011_financeiro.sql` (tudo só para admin) e da `mp-webhook` publicada de novo (ela grava a taxa real do MP).
No modo local funciona igual, com os dados no navegador.

- **Primeiro uso**: em *Configurações*, ajuste a conta "Caixa Alinaka" (saldo inicial e data) e crie as outras
  (banco, a carteira do Mercado Pago que recebe as vendas do site, saldos de marketplace). Confira os percentuais dos sócios.
- **Lançamentos**: receita, despesa, transferência, aporte e retirada. "Paguei do meu bolso" não sai de conta nenhuma e
  vira crédito do sócio no acerto. Comprovante por foto (câmera do celular) ou PDF, no bucket privado `comprovantes`.
- **Vendas do site entram sozinhas**: pedido pago → `channel_sales` → receita bruta + despesa da taxa do MP.
  Se o MP não mandar a taxa (ou o pedido for marcado como pago à mão), a visão geral mostra um aviso para informar a taxa
  ou marcar "sem taxa".
- **Resultado** = receitas − custo do produto − despesas operacionais − impostos. **Investimento** (impressora, móveis) aparece
  em "Investido até agora", mas fica fora do resultado.
- **Recorrências**: contas fixas; o botão "Gerar previstos" cria os próximos 3 meses sem duplicar. Em *A pagar/receber*,
  "Marcar como pago" vira realizado com a data de hoje.
- **Sócios**: contribuição = aportes + pago do bolso − retiradas; cada um deveria ter posto o total × percentual.
  "Registrar acerto": pagamento direto entre sócios (aporte + retirada, sem conta) ou a empresa devolve ao sócio (retirada de uma conta).
- **Importar planilha**: CSV do banco/MP/planilha antiga, com prévia e escolha das colunas. Reimportar o mesmo arquivo não duplica.
- **Exportar CSV**: em *Lançamentos*, do período e filtros da tela (abre direto no Excel).
- Vendas de outros canais entram pela **Central de pedidos** (abaixo): Mercado Livre automático, Shopee/TikTok por planilha.

## Estoque, orçamento e custo real (/painel → Estoque / Orçamento)

Depende da migration `013_custos_estoque.sql`. Tudo só para admin.

- **Estoque**: cadastre cada carretel (cor, cor na tela, material, peso, valor pago, quem pagou). A compra entra sozinha no financeiro
  (categoria Filamento; insumos em Insumos). O peso só muda por movimento: **Entrada**, **Ajuste** (pese o carretel e informe o que tem)
  e **Perda**. Abaixo de 150 g (configurável) aparece o alerta no topo do painel, o n8n recebe `estoque_baixo` e a cor some da loja.
- **Ficha de custo** (editor de produto): peso, tempo e purga do Bambu Studio, peças por impressão, acabamento, partes em cor fixa e insumos.
  Mostra o custo por peça e a margem do preço atual.
- **Orçamento**: modo preciso (dados do fatiador) ou rápido (medidas + preenchimento, estimativa). Mostra o custo detalhado, o preço sugerido
  por canal (custo ÷ (1 − taxa − margem) + tarifa fixa), o lucro no preço que você vai cobrar e as faixas B2B (10/50/100/200+).
  Salvar (validade de 7 dias), copiar o resumo para o WhatsApp (sem custo interno) e converter em pedido (venda manual na central).
- **Custo real**: quando um pedido entra em *Em produção*, o estoque baixa pela ficha do produto (ou pelos carretéis do orçamento) e o custo
  fica gravado no pedido; a central e o financeiro mostram o lucro real (líquido do canal − custo). Se faltar material, nada é baixado,
  o pedido mostra “SEM BAIXA DE ESTOQUE” e dá para tentar de novo depois de repor.
- **Custos e taxas** (aba do Orçamento): energia, impressora, manutenção, mão de obra, falhas, margem, alerta e as taxas de cada canal
  (valores de referência — confira nos painéis da Shopee, Mercado Livre e TikTok).

## Registro de peça e clientes (/registro e /painel → Clientes)

Depende da migration `014_registro_clientes.sql`.

- **/registro** é o destino do QR do cartão de agradecimento que vai nas embalagens da Shopee, Mercado Livre e TikTok. Sem cara de loja:
  agradecimento, cuidados com a peça, **garantia de 90 dias contra defeito de fabricação (CDC), que vale com ou sem registro**, botão do WhatsApp
  e o formulário opcional "Registre sua peça" (nome, WhatsApp, onde comprou, o que comprou e o aceite obrigatório de contato pelo WhatsApp).
- **QR impresso**: use os endereços curtos com redirect permanente (`vercel.json` e `public/_redirects`):
  `/qr` → `/registro`, e `/qr/shopee`, `/qr/mercadolivre`, `/qr/tiktok` (já marcam onde comprou).
  O QR continua funcionando enquanto o **domínio impresso** apontar para o site: imprima com um domínio que vocês vão manter
  (`alinaka.vercel.app` continua existindo mesmo com domínio próprio). Se trocar de domínio, mantenha o antigo no projeto da Vercel
  com redirect para o novo — nunca solte o domínio que está nos cartões.
- O registro entra só pela função `register_optin` (5 por IP por hora, 300 no total por hora), que grava o texto exato aceito, a data,
  IP e navegador. Registrar de novo o mesmo WhatsApp renova o aceite.
- **Clientes** (painel): lista com filtro por origem, busca, "comprou depois" (cruza o WhatsApp com pedidos pagos do site/direto/B2B
  feitos depois do registro) e exportar CSV. "Pediu para sair" marca o cancelamento (só volta se a pessoa registrar de novo);
  a lixeira apaga os dados (pedido de exclusão da LGPD).
- **Origem do cliente**: campo nos detalhes do pedido e na venda manual (Instagram, grupo de WhatsApp, indicação, QR do cartão...).
- A central mostra no topo quantos se registraram pelo QR, por origem, e quantos já compraram depois.

## Central de pedidos (/painel → Pedidos)

Quadro com todas as vendas (site, Mercado Livre, Shopee, TikTok, direto/WhatsApp, B2B) em colunas
Novo → Em produção → Pronto → Enviado → Entregue (+ Cancelado). Arraste o card ou use o botão de avançar.
Depende da migration `012_central_pedidos.sql`.

- Pedido do site e venda do site ficam sincronizados nos dois sentidos (status do pedido ↔ etapa de produção).
- **Venda manual**: direto/WhatsApp, B2B ou outro; com preço por faixa do catálogo. "Pago" lança no financeiro na hora;
  "A receber" só quando você clicar em "Marcar como pago".
- **Importar Shopee/TikTok**: relatório de pedidos em CSV, com prévia. Reimportar o mesmo arquivo só atualiza (não duplica)
  e não desfaz etapas já avançadas no quadro.
- Venda nova de qualquer canal que não seja o site manda o evento `venda_nova` para o n8n.

### Mercado Livre

1. Crie um app em <https://developers.mercadolivre.com.br/devcenter> com:
   - **URI de redirect**: `https://<ref>.supabase.co/functions/v1/ml-oauth-callback`
   - **URL de notificações**: `https://<ref>.supabase.co/functions/v1/ml-webhook`, tópico **orders_v2** (opcional: shipments)
2. Secrets:
   ```bash
   supabase secrets set ML_CLIENT_ID=... ML_CLIENT_SECRET=... ML_REDIRECT_URI=https://<ref>.supabase.co/functions/v1/ml-oauth-callback
   ```
3. Publique as funções (todas com `--no-verify-jwt`; as de admin conferem o login por dentro):
   `ml-oauth-start`, `ml-oauth-callback`, `ml-webhook`, `ml-refresh-token`, `ml-backfill`.
4. Renovação do token (cron a cada 5 h, usa o mesmo `cron_secret` da limpeza):
   ```sql
   insert into public.settings (key, value) values ('ml_refresh_url', 'https://<ref>.supabase.co/functions/v1/ml-refresh-token')
   on conflict (key) do update set value = excluded.value;
   ```
5. No painel: **Pedidos → Conectar Mercado Livre**, autorize, e clique em **Importar últimos 60 dias**.

Como funciona: o token fica só na tabela `ml_tokens` (sem acesso pela API pública); o webhook responde 200 na hora e
busca o pedido na API do ML em segundo plano. Taxa = `sale_fee` × quantidade; frete do vendedor pelo envio (uma vez por pacote).
Envio "shipped"/"delivered" avança a etapa; pagamento estornado/cancelado leva para Cancelado.

## Deploy

Vercel ou Netlify, com as variáveis do `.env`. O redirecionamento de SPA já está configurado.
